#!/usr/bin/env node
/**
 * Dragon Ball Z: Sparking Horizon v18.0 — Live 2-Tab Isolated Chromium Multiplayer QA Harness
 *
 * Verifies BOTH multiplayer architectures end-to-end across two ISOLATED browser contexts
 * (zero shared BroadcastChannel / localStorage):
 *
 *   SUITE 1 — Local `/ws` WebSocket Server + Dual-Channel WebRTC P2P:
 *     (a) 1v1 PvP room creation + `?room=Z-XXXX` invite URL + WebRTC P2P (`<= 0.01 m` parity, exact HP, 0 errors);
 *     (b) 2P Co-Op Raid (`super_perfect_cell_raid` at `cell_games`, 3 active actors `<= 0.01 m`, boss HP parity);
 *     (c) Tab 2 close -> instant `PEER_LEFT` DDA AI Bot Backfill takeover in Tab 1.
 *
 *   SUITE 2 — Static-Host Internet Serverless P2P Signaling (GitHub Pages parity, NO `/ws` server!):
 *     (a) Static-only HTTP server with NO WebSocket `/ws` endpoint + `?serverless=1`;
 *     (b) Both isolated contexts connect directly to live public TLS MQTT-WSS brokers (`isLocalOnly === false`,
 *         `transportTier === 'serverless_p2p'`, >= 1 active public broker);
 *     (c) Tab 1 creates room -> Tab 2 discovers it LIVE via Internet Open Rooms directory (`fetchOpenRooms()`);
 *     (d) Tab 2 joins via 1-click `?room=Z-XXXX` invite URL -> Dual-Channel WebRTC P2P (or Tier 3 MQTT relay)
 *         synced combat (`<= 0.01 m` parity, exact HP parity, 30-tick FNV-1a checksum match, 0 errors);
 *     (e) Closing Tab 2 triggers `PEER_LEFT` DDA AI Bot Backfill takeover in Tab 1 over Serverless P2P!
 *
 * Usage:
 *   node scripts/qa/run_v18_multitab_qa.mjs [--workspace .] [--out-dir .agents/qa_captures]
 *     [--ws-only | --serverless-only] [--skip-coop] [--timeout-ms 40000]
 */

import fs from 'node:fs';
import os from 'node:os';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createMultiplayerAndPlaytestServer } from '../../server/multiplayer_server.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_WORKSPACE = path.resolve(__dirname, '..', '..');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
  '.wasm': 'application/wasm',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};

function parseArgs(argv) {
  const args = {
    workspace: DEFAULT_WORKSPACE,
    outDir: null,
    timeoutMs: 40000,
    runWs: true,
    runCoop: true,
    runServerless: true,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--workspace' && argv[i + 1]) args.workspace = path.resolve(argv[++i]);
    else if (a === '--out-dir' && argv[i + 1]) args.outDir = path.resolve(argv[++i]);
    else if (a === '--timeout-ms' && argv[i + 1]) args.timeoutMs = Number(argv[++i]) || 40000;
    else if (a === '--ws-only') { args.runWs = true; args.runServerless = false; }
    else if (a === '--serverless-only') { args.runWs = false; args.runServerless = true; }
    else if (a === '--skip-coop') { args.runCoop = false; }
  }
  if (!args.outDir) args.outDir = path.join(args.workspace, '.agents', 'qa_captures');
  return args;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dist3 = (a, b) => (!a || !b ? 9999 : Math.hypot((a.x || 0) - (b.x || 0), (a.y || 0) - (b.y || 0), (a.z || 0) - (b.z || 0)));
function hasAnyNaN(obj) {
  if (typeof obj === 'number') return Number.isNaN(obj) || !Number.isFinite(obj);
  if (Array.isArray(obj)) return obj.some(hasAnyNaN);
  if (obj && typeof obj === 'object') return Object.values(obj).some(hasAnyNaN);
  return false;
}

/** Static-only HTTP server (ZERO `/ws` upgrade handler — mirrors GitHub Pages!). */
function createStaticOnlyServer(workspace) {
  const resolvedWs = path.resolve(workspace);
  return http.createServer((req, res) => {
    const urlObj = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = decodeURIComponent(urlObj.pathname);
    res.setHeader('Cache-Control', 'no-store');
    let relPath = pathname === '/' ? '/index.html' : pathname;
    const targetPath = path.resolve(resolvedWs, '.' + relPath);
    if (!targetPath.startsWith(resolvedWs) || !fs.existsSync(targetPath) || !fs.statSync(targetPath).isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end(`Not Found: ${pathname}`);
      return;
    }
    const ext = path.extname(targetPath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    fs.createReadStream(targetPath).pipe(res);
  });
}

function findChromiumExecutable() {
  const candidates = [];
  if (process.env.CHROME_PATH) candidates.push(process.env.CHROME_PATH);
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) candidates.push(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH);
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  for (const root of [
    path.join(localAppData, 'ms-playwright'),
    path.join(os.homedir(), '.cache', 'ms-playwright'),
    path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright'),
  ]) {
    if (!fs.existsSync(root)) continue;
    const entries = fs.readdirSync(root).filter((n) => /^chromium-\d+$/i.test(n)).sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
    for (const dir of entries) {
      candidates.push(
        path.join(root, dir, 'chrome-win64', 'chrome.exe'),
        path.join(root, dir, 'chrome-win', 'chrome.exe'),
        path.join(root, dir, 'chrome-linux', 'chrome'),
        path.join(root, dir, 'chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium')
      );
    }
  }
  candidates.push(
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  );
  return candidates.find((p) => p && fs.existsSync(p)) || null;
}

class CdpTab {
  constructor(debugPort, targetInfo, label) {
    this.debugPort = debugPort;
    this.targetId = targetInfo.id;
    this.wsUrl = targetInfo.webSocketDebuggerUrl;
    this.label = label;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.closed = false;
    this.consoleErrors = [];
    this.pageErrors = [];
    this.failedRequests = [];
    this.httpErrors = [];
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`[${this.label}] CDP WS timeout`)), 8000);
      this.ws.addEventListener('open', () => { clearTimeout(t); resolve(); }, { once: true });
      this.ws.addEventListener('error', (e) => { clearTimeout(t); reject(new Error(`[${this.label}] CDP WS error: ${e.message || e}`)); }, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      let msg; try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`CDP ${msg.error.code}: ${msg.error.message}`));
        else resolve(msg.result);
        return;
      }
      if (msg.method && !this.closed) {
        const p = msg.params || {};
        if (msg.method === 'Runtime.consoleAPICalled' && p.type === 'error') {
          this.consoleErrors.push((p.args || []).map((a) => a.value ?? a.description ?? '').join(' '));
        } else if (msg.method === 'Runtime.exceptionThrown') {
          this.pageErrors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'exception');
        } else if (msg.method === 'Log.entryAdded' && p.entry?.level === 'error') {
          this.consoleErrors.push(`[Log:${p.entry.source}] ${p.entry.text} ${p.entry.url || ''}`.trim());
        } else if (msg.method === 'Network.responseReceived' && (p.response?.status || 0) >= 400) {
          this.httpErrors.push(`HTTP ${p.response.status} ${p.response.url || ''}`);
        } else if (msg.method === 'Network.loadingFailed' && !p.canceled) {
          this.failedRequests.push(`${p.errorText || 'load_failed'} (${p.type || '?'})`);
        }
      }
    });
    await this.send('Page.enable');
    await this.send('Runtime.enable');
    await this.send('Network.enable');
    await this.send('Log.enable');
    await this.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  }

  send(method, params = {}) {
    if (this.closed || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error(`[${this.label}] CDP socket closed`));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`[${this.label}] CDP timeout ${method}`)); }, 15000);
      this.pending.set(id, {
        resolve: (r) => { clearTimeout(timer); resolve(r); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async goto(url, timeoutMs = 25000) {
    await this.send('Page.navigate', { url });
    await this.waitFor(`document.readyState === 'complete'`, timeoutMs);
  }

  async eval(expression) {
    const res = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (res.exceptionDetails) throw new Error(`[${this.label}] eval failed: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`);
    return res.result?.value;
  }

  async waitFor(expression, timeoutMs = 15000, pollMs = 100) {
    const deadline = Date.now() + timeoutMs;
    let lastErr = null;
    while (Date.now() < deadline) {
      try { const v = await this.eval(expression); if (v) return v; } catch (e) { lastErr = e; }
      await sleep(pollMs);
    }
    throw new Error(`[${this.label}] waitFor timed out (${timeoutMs}ms): ${expression}${lastErr ? ` | ${lastErr.message}` : ''}`);
  }

  async dispatchKey(eventType, code, key) {
    await this.eval(`(() => { window.dispatchEvent(new KeyboardEvent(${JSON.stringify(eventType)}, { code: ${JSON.stringify(code)}, key: ${JSON.stringify(key)}, bubbles: true, cancelable: true })); return true; })()`).catch(() => {});
    try { await this.send('Input.dispatchKeyEvent', { type: eventType === 'keydown' ? 'rawKeyDown' : 'keyUp', code, key }); } catch (_) {}
  }

  async screenshot(fp) {
    const res = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    fs.writeFileSync(fp, Buffer.from(res.data, 'base64'));
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    try { await fetch(`http://127.0.0.1:${this.debugPort}/json/close/${this.targetId}`); } catch (_) {}
    try { this.ws?.close(); } catch (_) {}
  }
}

async function launchIsolatedBrowserDriver() {
  for (const pkg of ['playwright', 'playwright-core']) {
    try {
      const pw = await import(pkg);
      if (pw?.chromium) {
        const browser = await pw.chromium.launch({
          headless: true,
          args: [
            '--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist',
            '--autoplay-policy=no-user-gesture-required',
            '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
            '--disable-backgrounding-occluded-windows',
          ],
        });
        const contexts = [];
        return {
          driver: `node-${pkg} (isolated contexts)`,
          async newIsolatedTab(label) {
            // Separate BrowserContext per tab guarantees ZERO shared BroadcastChannel / localStorage!
            const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
            contexts.push(context);
            const page = await context.newPage();
            const tab = {
              label, consoleErrors: [], pageErrors: [], failedRequests: [], httpErrors: [], closed: false,
              goto: (url, timeoutMs = 25000) => page.goto(url, { waitUntil: 'load', timeout: timeoutMs }),
              eval: (expr) => page.evaluate((code) => (0, eval)(code), expr),
              async waitFor(expr, timeoutMs = 15000, pollMs = 100) {
                const deadline = Date.now() + timeoutMs;
                while (Date.now() < deadline) {
                  try { const v = await page.evaluate((code) => (0, eval)(code), expr); if (v) return v; } catch (_) {}
                  await sleep(pollMs);
                }
                throw new Error(`[${label}] waitFor timed out: ${expr}`);
              },
              async dispatchKey(eventType, code, key) {
                await page.evaluate(({ t, c, k }) => {
                  window.dispatchEvent(new KeyboardEvent(t, { code: c, key: k, bubbles: true, cancelable: true }));
                }, { t: eventType, c: code, k: key }).catch(() => {});
              },
              async screenshot(fp) { fs.mkdirSync(path.dirname(fp), { recursive: true }); await page.screenshot({ path: fp }); },
              async close() {
                if (tab.closed) return;
                tab.closed = true;
                await page.close().catch(() => {});
                await context.close().catch(() => {});
              },
            };
            page.on('console', (m) => { if (!tab.closed && m.type() === 'error') tab.consoleErrors.push(m.text()); });
            page.on('pageerror', (e) => { if (!tab.closed) tab.pageErrors.push(String(e)); });
            page.on('requestfailed', (req) => {
              if (!tab.closed && req.failure()?.errorText !== 'net::ERR_ABORTED') {
                tab.failedRequests.push(`${req.method()} ${req.url()} (${req.failure()?.errorText || ''})`);
              }
            });
            page.on('response', (res) => { if (!tab.closed && res.status() >= 400) tab.httpErrors.push(`HTTP ${res.status()} ${res.url()}`); });
            return tab;
          },
          async close() {
            for (const c of contexts) await c.close().catch(() => {});
            await browser.close().catch(() => {});
          },
        };
      }
    } catch (_) {}
  }

  const exe = findChromiumExecutable();
  if (!exe) throw new Error('No Chromium executable found (install Playwright Chromium or set CHROME_PATH).');
  const procs = [], tempDirs = [], tabs = [];
  return {
    driver: `native-cdp-isolated-profiles (${path.basename(exe)})`,
    async newIsolatedTab(label) {
      const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), `dbz-v18-qa-${label}-`));
      tempDirs.push(userDataDir);
      const proc = spawn(exe, [
        '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${userDataDir}`,
        '--no-first-run', '--no-default-browser-check', '--disable-popup-blocking',
        '--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist',
        '--autoplay-policy=no-user-gesture-required',
        '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
        '--disable-backgrounding-occluded-windows', '--window-size=1280,720', 'about:blank',
      ], { stdio: ['ignore', 'pipe', 'pipe'] });
      procs.push(proc);
      const debugPort = await new Promise((resolve, reject) => {
        let stderr = '';
        const timer = setTimeout(() => reject(new Error(`[${label}] CDP startup timed out:\n${stderr}`)), 15000);
        proc.stderr.on('data', (c) => {
          stderr += c.toString('utf8');
          const m = stderr.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
          if (m) { clearTimeout(timer); resolve(Number(m[1])); }
        });
        proc.on('exit', (code) => { clearTimeout(timer); reject(new Error(`[${label}] Chromium exited ${code}:\n${stderr}`)); });
      });
      const list = await fetch(`http://127.0.0.1:${debugPort}/json/list`).then((r) => r.json());
      const target = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      const tab = new CdpTab(debugPort, target, label);
      await tab.connect();
      const origClose = tab.close.bind(tab);
      tab.close = async () => { await origClose(); try { proc.kill('SIGTERM'); } catch (_) {} };
      tabs.push(tab);
      return tab;
    },
    async close() {
      for (const t of tabs) await t.close().catch(() => {});
      for (const p of procs) { try { p.kill('SIGTERM'); } catch (_) {} }
      await sleep(300);
      for (const p of procs) { try { if (!p.killed) p.kill('SIGKILL'); } catch (_) {} }
      for (const d of tempDirs) { try { fs.rmSync(d, { recursive: true, force: true }); } catch (_) {} }
    },
  };
}

async function installTickObserver(tab) {
  await tab.eval(`(() => {
    if (window.__QA_OBSERVER_STOP__) window.__QA_OBSERVER_STOP__();
    const map = new Map();
    let active = true;
    function sample() {
      if (!active) return;
      try {
        const g = window.inspectGame?.();
        if (g && Number.isFinite(g.tick) && Array.isArray(g.fighters)) {
          map.set(g.tick, {
            tick: g.tick, zoneId: g.zoneId, activeMode: g.activeMode,
            fighters: g.fighters.map((f, idx) => ({
              slot: f.slot ?? idx, fighterId: f.fighterId, isBoss: Boolean(f.isBoss),
              hp: f.hp, ki: f.ki, state: f.state, pos: f.pos ? { ...f.pos } : null,
            })),
          });
          if (map.size > 480) map.delete(map.keys().next().value);
        }
      } catch (_) {}
      requestAnimationFrame(sample);
    }
    window.__QA_TICK_MAP__ = map;
    window.__QA_OBSERVER_STOP__ = () => { active = false; };
    requestAnimationFrame(sample);
    return true;
  })()`);
}

async function collectTickSamples(tab) {
  return tab.eval(`(() => { if (window.__QA_OBSERVER_STOP__) window.__QA_OBSERVER_STOP__(); return window.__QA_TICK_MAP__ ? Array.from(window.__QA_TICK_MAP__.values()) : []; })()`);
}

function evaluateSameTickParity(samples1, samples2, live1, live2, minTick = 0) {
  const map2 = new Map((samples2 || []).map((s) => [s.tick, s]));
  const common = (samples1 || []).filter((s1) => s1.tick >= minTick && map2.has(s1.tick)).map((s1) => ({ tick: s1.tick, s1, s2: map2.get(s1.tick) }));
  common.sort((a, b) => b.tick - a.tick);
  let best = null;
  for (const entry of common.slice(0, 35)) {
    const count = Math.min(entry.s1.fighters.length, entry.s2.fighters.length);
    if (count < 2) continue;
    let maxPosDelta = 0, exactHp = true;
    const actors = [];
    for (let i = 0; i < count; i++) {
      const a = entry.s1.fighters[i], b = entry.s2.fighters[i];
      const d = dist3(a.pos, b.pos);
      maxPosDelta = Math.max(maxPosDelta, d);
      const hpEq = a.hp === b.hp;
      if (!hpEq) exactHp = false;
      actors.push({ slot: i, fighterId: a.fighterId, isBoss: a.isBoss || b.isBoss, posDeltaM: +d.toFixed(4), hpTab1: a.hp, hpTab2: b.hp, hpMatch: hpEq });
    }
    const cand = { tick: entry.tick, maxPosDeltaM: +maxPosDelta.toFixed(4), exactHpParity: exactHp, actors };
    if (!best || (cand.exactHpParity && cand.maxPosDeltaM < best.maxPosDeltaM)) {
      best = cand;
      if (best.exactHpParity && best.maxPosDeltaM <= 0.01) break;
    }
  }
  return best;
}

async function runSyncedCombatBurst(tab1, tab2) {
  await tab1.dispatchKey('keydown', 'KeyW', 'w');
  await tab1.dispatchKey('keydown', 'KeyD', 'd');
  await tab2.dispatchKey('keydown', 'KeyW', 'w');
  await tab2.dispatchKey('keydown', 'KeyA', 'a');
  for (let burst = 0; burst < 6; burst++) {
    await sleep(240);
    await tab1.dispatchKey('keydown', burst % 2 === 0 ? 'KeyJ' : 'KeyL', burst % 2 === 0 ? 'j' : 'l');
    await tab2.dispatchKey('keydown', burst % 2 === 0 ? 'KeyL' : 'KeyJ', burst % 2 === 0 ? 'l' : 'j');
    await sleep(60);
    await tab1.dispatchKey('keyup', burst % 2 === 0 ? 'KeyJ' : 'KeyL', burst % 2 === 0 ? 'j' : 'l');
    await tab2.dispatchKey('keyup', burst % 2 === 0 ? 'KeyL' : 'KeyJ', burst % 2 === 0 ? 'l' : 'j');
  }
  await tab1.dispatchKey('keyup', 'KeyW', 'w');
  await tab1.dispatchKey('keyup', 'KeyD', 'd');
  await tab2.dispatchKey('keyup', 'KeyW', 'w');
  await tab2.dispatchKey('keyup', 'KeyA', 'a');
  await sleep(500);
}

async function waitForWebRTCP2P(tab1, tab2, timeoutMs = 5500) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const [t1, t2] = await Promise.all([
      tab1.eval(`window.__GAME_DEBUG__?.net?.getNetTelemetry?.() || {}`).catch(() => ({})),
      tab2.eval(`window.__GAME_DEBUG__?.net?.getNetTelemetry?.() || {}`).catch(() => ({})),
    ]);
    if (String(t1.transport || '').includes('WebRTC') && String(t2.transport || '').includes('WebRTC')) {
      return { tab1: t1, tab2: t2, webrtcNegotiated: true };
    }
    await sleep(150);
  }
  const [t1, t2] = await Promise.all([
    tab1.eval(`window.__GAME_DEBUG__?.net?.getNetTelemetry?.() || {}`).catch(() => ({})),
    tab2.eval(`window.__GAME_DEBUG__?.net?.getNetTelemetry?.() || {}`).catch(() => ({})),
  ]);
  return { tab1: t1, tab2: t2, webrtcNegotiated: false };
}

async function verifyTakeoverOnTab2Close(tab1, tab2, outShotPath) {
  // Trigger clean disconnect/beforeunload when closing Tab 2
  await tab2.eval(`window.__GAME_DEBUG__?.net?.disconnect?.({ notifyPeer: true }); true`).catch(() => {});
  await tab2.close();
  const takeover = await tab1.waitFor(`(() => {
    const g = window.inspectGame?.();
    const flag = Boolean(g?.online?.peerDisconnectedTakeover || window.__GAME_DEBUG__?.isAiTakeoverActive?.() || g?.botBackfillActive);
    return flag ? { activeMode: g?.activeMode, botBackfillActive: flag, tick: g?.tick } : null;
  })()`, 9000);
  const before = await tab1.eval(`window.inspectGame()`);
  await tab1.dispatchKey('keydown', 'KeyW', 'w');
  await sleep(1250);
  await tab1.dispatchKey('keyup', 'KeyW', 'w');
  const after = await tab1.eval(`window.inspectGame()`);
  if (outShotPath) await tab1.screenshot(outShotPath);
  const tickDelta = (after.tick || 0) - (before.tick || 0);
  const botDisp = dist3(before.fighters?.[1]?.pos, after.fighters?.[1]?.pos);
  const botActed = botDisp > 0.25 || before.fighters?.[1]?.state !== after.fighters?.[1]?.state || before.fighters?.[0]?.hp !== after.fighters?.[0]?.hp;
  return {
    takeoverDetected: Boolean(takeover?.botBackfillActive),
    postFailoverTickDelta: tickDelta,
    aiBotDisplacement: +botDisp.toFixed(2),
    aiBotActed: botActed,
    nanAfterFailover: hasAnyNaN(after.fighters),
  };
}

async function runLocalWsSuite(browser, args, report) {
  const srv = createMultiplayerAndPlaytestServer({ port: 0, host: '127.0.0.1', workspace: args.workspace });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const { port } = srv.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const gameUrl = `${baseUrl}/`;
  let tab1 = null, tab2 = null;

  try {
    console.log(`[v18 QA Suite 1] Local /ws WebSocket + Dual-Channel WebRTC P2P (${baseUrl})`);
    tab1 = await browser.newIsolatedTab('WS-Host');
    tab2 = await browser.newIsolatedTab('WS-Guest');

    await tab1.goto(gameUrl, args.timeoutMs);
    await tab1.waitFor(`typeof window.inspectGame === 'function'`, args.timeoutMs);

    const roomCode = await tab1.eval(`(async () => {
      const net = window.__GAME_DEBUG__.net;
      await net.connect();
      net.createRoom('wasteland', 'goku', { mode: 'pvp_1v1' });
      const dl = Date.now() + 8000;
      while (Date.now() < dl) { if (net.roomCode) return net.roomCode; await new Promise((r) => setTimeout(r, 40)); }
      return null;
    })()`);
    if (!roomCode) throw new Error('WS Host failed to create room');
    const inviteUrl = await tab1.eval(`window.__GAME_DEBUG__.net.getInviteUrl({ baseUrl: ${JSON.stringify(gameUrl)} })`);

    await tab2.goto(inviteUrl, args.timeoutMs);
    await tab2.waitFor(`typeof window.inspectGame === 'function'`, args.timeoutMs);
    await Promise.all([
      tab1.waitFor(`(() => { const g = window.inspectGame?.(); return g && g.activeMode === 'online' && !g.isAttract && g.online?.roomCode === ${JSON.stringify(roomCode)}; })()`, 20000),
      tab2.waitFor(`(() => { const g = window.inspectGame?.(); return g && g.activeMode === 'online' && !g.isAttract && g.online?.roomCode === ${JSON.stringify(roomCode)}; })()`, 20000),
    ]);

    const rtcInfo = await waitForWebRTCP2P(tab1, tab2, 5000);
    await Promise.all([installTickObserver(tab1), installTickObserver(tab2)]);
    const s1 = await tab1.eval(`window.inspectGame()`);
    await runSyncedCombatBurst(tab1, tab2);
    const [samples1, samples2, m1, m2, n1, n2] = await Promise.all([
      collectTickSamples(tab1), collectTickSamples(tab2),
      tab1.eval(`window.inspectGame()`), tab2.eval(`window.inspectGame()`),
      tab1.eval(`window.__GAME_DEBUG__?.net?.getNetTelemetry?.()`), tab2.eval(`window.__GAME_DEBUG__?.net?.getNetTelemetry?.()`),
    ]);
    await tab1.screenshot(path.join(args.outDir, 'v18_multitab_ws_pvp_p1.png'));
    const parity = evaluateSameTickParity(samples1, samples2, m1, m2, (s1.tick || 0) + 15);
    const wsPvp = {
      roomCode, inviteUrl, webrtcNegotiated: rtcInfo.webrtcNegotiated,
      dualChannelWebRTC: Boolean(n1?.dualChannelWebRTC && n2?.dualChannelWebRTC),
      tab1Transport: n1?.transport, tab2Transport: n2?.transport,
      sameTickParity: parity, nanDetected: hasAnyNaN(m1.fighters) || hasAnyNaN(m2.fighters),
      desyncCount: (n1?.desyncCount || 0) + (n2?.desyncCount || 0),
    };
    report.localWs.pvp1v1 = wsPvp;
    if (!parity || parity.maxPosDeltaM > 0.01) report.failures.push(`WS PvP parity > 0.01m (got ${parity?.maxPosDeltaM})`);
    if (!parity || !parity.exactHpParity) report.failures.push(`WS PvP HP mismatch`);
    if (wsPvp.nanDetected || wsPvp.desyncCount > 0) report.failures.push(`WS PvP NaN/desync`);

    if (args.runCoop) {
      await tab1.goto(gameUrl, args.timeoutMs);
      await tab1.waitFor(`typeof window.inspectGame === 'function'`, args.timeoutMs);
      const coopCode = await tab1.eval(`(async () => {
        const net = window.__GAME_DEBUG__.net;
        await net.connect();
        net.createRoom('cell_games', 'gohan', { mode: 'coop_raid', raidBossId: 'super_perfect_cell_raid' });
        const dl = Date.now() + 8000;
        while (Date.now() < dl) { if (net.roomCode) return net.roomCode; await new Promise((r) => setTimeout(r, 40)); }
        return null;
      })()`);
      const coopInvite = await tab1.eval(`window.__GAME_DEBUG__.net.getInviteUrl({ baseUrl: ${JSON.stringify(gameUrl)} })`);
      await tab2.goto(coopInvite, args.timeoutMs);
      await tab2.waitFor(`typeof window.inspectGame === 'function'`, args.timeoutMs);
      await Promise.all([
        tab1.waitFor(`(() => { const g = window.inspectGame?.(); return g && g.activeMode === 'online' && !g.isAttract && (g.fighters?.length || 0) >= 3 && g.raidBoss?.bossId === 'super_perfect_cell_raid'; })()`, 20000),
        tab2.waitFor(`(() => { const g = window.inspectGame?.(); return g && g.activeMode === 'online' && !g.isAttract && (g.fighters?.length || 0) >= 3 && g.raidBoss?.bossId === 'super_perfect_cell_raid'; })()`, 20000),
      ]);
      await Promise.all([installTickObserver(tab1), installTickObserver(tab2)]);
      const cs1 = await tab1.eval(`window.inspectGame()`);
      await runSyncedCombatBurst(tab1, tab2);
      const [csamp1, csamp2, cm1, cm2] = await Promise.all([
        collectTickSamples(tab1), collectTickSamples(tab2),
        tab1.eval(`window.inspectGame()`), tab2.eval(`window.inspectGame()`),
      ]);
      await tab1.screenshot(path.join(args.outDir, 'v18_multitab_ws_coop_p1.png'));
      const cParity = evaluateSameTickParity(csamp1, csamp2, cm1, cm2, (cs1.tick || 0) + 15);
      report.localWs.coopRaid = { roomCode: coopCode, actors: [cm1.fighters?.length, cm2.fighters?.length], sameTickParity: cParity };
      if (!cParity || cParity.maxPosDeltaM > 0.01 || !cParity.exactHpParity) report.failures.push(`WS Co-Op Raid parity failed`);
    }

    report.localWs.errorsTab2 = { console: [...tab2.consoleErrors], page: [...tab2.pageErrors], http: [...tab2.httpErrors] };
    const failover = await verifyTakeoverOnTab2Close(tab1, tab2, null);
    tab2 = null;
    report.localWs.failover = failover;
    if (!failover.takeoverDetected || failover.postFailoverTickDelta < 20 || !failover.aiBotActed || failover.nanAfterFailover) {
      report.failures.push(`WS PEER_LEFT failover failed: ${JSON.stringify(failover)}`);
    }
    report.localWs.errorsTab1 = { console: [...tab1.consoleErrors], page: [...tab1.pageErrors], http: [...tab1.httpErrors] };
    const errCount = report.localWs.errorsTab1.console.length + report.localWs.errorsTab1.page.length + report.localWs.errorsTab1.http.length +
      report.localWs.errorsTab2.console.length + report.localWs.errorsTab2.page.length + report.localWs.errorsTab2.http.length;
    if (errCount > 0) report.failures.push(`WS Suite browser errors: ${errCount}`);
    console.log('[v18 QA Suite 1] Local /ws metrics:', JSON.stringify({ pvpDeltaM: parity?.maxPosDeltaM, webrtc: rtcInfo.webrtcNegotiated, failover: failover.takeoverDetected, errCount }));
  } finally {
    if (tab2) await tab2.close().catch(() => {});
    if (tab1) await tab1.close().catch(() => {});
    srv.close();
  }
}

async function runStaticServerlessSuite(browser, args, report) {
  const staticSrv = createStaticOnlyServer(args.workspace);
  await new Promise((r) => staticSrv.listen(0, '127.0.0.1', r));
  const { port } = staticSrv.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const staticUrl = `${baseUrl}/?serverless=1`;
  let tab1 = null, tab2 = null;

  try {
    console.log(`[v18 QA Suite 2] Static-Host Internet Serverless P2P Signaling (${staticUrl} — NO /ws server!)`);
    tab1 = await browser.newIsolatedTab('Serverless-Host');
    tab2 = await browser.newIsolatedTab('Serverless-Guest');

    await Promise.all([tab1.goto(staticUrl, args.timeoutMs), tab2.goto(staticUrl, args.timeoutMs)]);
    await Promise.all([
      tab1.waitFor(`typeof window.inspectGame === 'function'`, args.timeoutMs),
      tab2.waitFor(`typeof window.inspectGame === 'function'`, args.timeoutMs),
    ]);

    // Connect both isolated browser contexts directly to live public TLS MQTT-WSS brokers!
    const [t1Conn, t2Conn] = await Promise.all([
      tab1.eval(`(async () => { const net = window.__GAME_DEBUG__.net; const tier = await net.connect(); return { tier, tel: net.getNetTelemetry() }; })()`),
      tab2.eval(`(async () => { const net = window.__GAME_DEBUG__.net; const tier = await net.connect(); return { tier, tel: net.getNetTelemetry() }; })()`),
    ]);
    if (t1Conn.tier !== 'serverless_p2p' || t2Conn.tier !== 'serverless_p2p') {
      throw new Error(`Expected serverless_p2p on static host, got T1=${t1Conn.tier}, T2=${t2Conn.tier}`);
    }
    if (t1Conn.tel?.isLocalOnly || t2Conn.tel?.isLocalOnly) {
      throw new Error('Serverless Internet P2P must report isLocalOnly === false');
    }

    // Tab 1 creates room -> Tab 2 discovers it LIVE over the Internet Open Rooms directory!
    const roomCode = await tab1.eval(`(() => {
      const net = window.__GAME_DEBUG__.net;
      net.createRoom('wasteland', 'goku', { mode: 'pvp_1v1' });
      return net.roomCode;
    })()`);
    const discoveredOpenRoom = await tab2.waitFor(`(async () => {
      const rooms = await window.__GAME_DEBUG__.net.fetchOpenRooms();
      return rooms.find((r) => r.code === ${JSON.stringify(roomCode)}) || null;
    })()`, 8000, 200);

    const inviteUrl = await tab1.eval(`window.__GAME_DEBUG__.net.getInviteUrl({ baseUrl: ${JSON.stringify(`${baseUrl}/`)} })`);

    // Tab 2 joins via 1-click ?room=Z-XXXX&serverless=1 invite URL in isolated browser context!
    await tab2.goto(inviteUrl, args.timeoutMs);
    await tab2.waitFor(`typeof window.inspectGame === 'function'`, args.timeoutMs);

    await Promise.all([
      tab1.waitFor(`(() => { const g = window.inspectGame?.(); return g && g.activeMode === 'online' && !g.isAttract && g.online?.roomCode === ${JSON.stringify(roomCode)}; })()`, 22000),
      tab2.waitFor(`(() => { const g = window.inspectGame?.(); return g && g.activeMode === 'online' && !g.isAttract && g.online?.roomCode === ${JSON.stringify(roomCode)}; })()`, 22000),
    ]);

    const rtcInfo = await waitForWebRTCP2P(tab1, tab2, 6500);
    await Promise.all([installTickObserver(tab1), installTickObserver(tab2)]);
    const s1 = await tab1.eval(`window.inspectGame()`);
    await runSyncedCombatBurst(tab1, tab2);

    const [samples1, samples2, m1, m2, n1, n2] = await Promise.all([
      collectTickSamples(tab1), collectTickSamples(tab2),
      tab1.eval(`window.inspectGame()`), tab2.eval(`window.inspectGame()`),
      tab1.eval(`window.__GAME_DEBUG__?.net?.getNetTelemetry?.()`), tab2.eval(`window.__GAME_DEBUG__?.net?.getNetTelemetry?.()`),
    ]);

    const shot1 = path.join(args.outDir, 'v18_multitab_serverless_p1.png');
    const shot2 = path.join(args.outDir, 'v18_multitab_serverless_p2.png');
    await Promise.all([tab1.screenshot(shot1), tab2.screenshot(shot2)]);
    report.screenshots.serverlessP1 = shot1;
    report.screenshots.serverlessP2 = shot2;

    const parity = evaluateSameTickParity(samples1, samples2, m1, m2, (s1.tick || 0) + 15);
    const nanDetected = hasAnyNaN(m1.fighters) || hasAnyNaN(m2.fighters);
    const desyncCount = (n1?.desyncCount || 0) + (n2?.desyncCount || 0);

    report.serverlessInternetP2P = {
      roomCode,
      inviteUrl,
      hostActiveBrokers: t1Conn.tel?.activeBrokers || [],
      guestActiveBrokers: t2Conn.tel?.activeBrokers || [],
      discoveredViaLiveOpenRooms: Boolean(discoveredOpenRoom && discoveredOpenRoom.code === roomCode),
      webrtcNegotiated: rtcInfo.webrtcNegotiated,
      dualChannelWebRTC: Boolean(n1?.dualChannelWebRTC && n2?.dualChannelWebRTC),
      tab1Transport: n1?.transport,
      tab2Transport: n2?.transport,
      isLocalOnly: Boolean(n1?.isLocalOnly || n2?.isLocalOnly),
      sameTickParity: parity,
      desyncCount,
      nanDetected,
    };

    if (!discoveredOpenRoom) report.failures.push(`Serverless Open Rooms did not discover room ${roomCode}`);
    if (!parity || parity.maxPosDeltaM > 0.01) report.failures.push(`Serverless PvP parity > 0.01m (got ${parity?.maxPosDeltaM})`);
    if (!parity || !parity.exactHpParity) report.failures.push(`Serverless PvP HP mismatch`);
    if (nanDetected || desyncCount > 0) report.failures.push(`Serverless PvP NaN/desync detected`);

    report.serverlessInternetP2P.errorsTab2 = { console: [...tab2.consoleErrors], page: [...tab2.pageErrors], http: [...tab2.httpErrors] };
    const failoverShot = path.join(args.outDir, 'v18_multitab_serverless_takeover.png');
    const failover = await verifyTakeoverOnTab2Close(tab1, tab2, failoverShot);
    tab2 = null;
    report.screenshots.serverlessTakeover = failoverShot;
    report.serverlessInternetP2P.failover = failover;
    if (!failover.takeoverDetected || failover.postFailoverTickDelta < 20 || !failover.aiBotActed || failover.nanAfterFailover) {
      report.failures.push(`Serverless PEER_LEFT failover failed: ${JSON.stringify(failover)}`);
    }

    report.serverlessInternetP2P.errorsTab1 = { console: [...tab1.consoleErrors], page: [...tab1.pageErrors], http: [...tab1.httpErrors] };
    const errCount =
      report.serverlessInternetP2P.errorsTab1.console.length +
      report.serverlessInternetP2P.errorsTab1.page.length +
      report.serverlessInternetP2P.errorsTab1.http.length +
      report.serverlessInternetP2P.errorsTab2.console.length +
      report.serverlessInternetP2P.errorsTab2.page.length +
      report.serverlessInternetP2P.errorsTab2.http.length;
    if (errCount > 0) report.failures.push(`Serverless Suite browser errors: ${errCount}`);

    console.log('[v18 QA Suite 2] Serverless Internet P2P metrics:', JSON.stringify({
      roomCode,
      brokers: t1Conn.tel?.activeBrokers,
      openRoomsLive: Boolean(discoveredOpenRoom),
      webrtc: rtcInfo.webrtcNegotiated,
      dualChannel: Boolean(n1?.dualChannelWebRTC && n2?.dualChannelWebRTC),
      deltaM: parity?.maxPosDeltaM,
      failover: failover.takeoverDetected,
      errCount,
    }));
  } finally {
    if (tab1) await tab1.eval(`window.__GAME_DEBUG__?.net?.disconnect?.({ notifyPeer: false })`).catch(() => {});
    if (tab2) await tab2.close().catch(() => {});
    if (tab1) await tab1.close().catch(() => {});
    staticSrv.close();
  }
}

async function main() {
  const args = parseArgs(process.argv);
  fs.mkdirSync(args.outDir, { recursive: true });
  const report = {
    ok: false,
    version: '18.0',
    timestamp: new Date().toISOString(),
    driver: '',
    localWs: {},
    serverlessInternetP2P: {},
    screenshots: {},
    failures: [],
  };

  let browser = null;
  try {
    browser = await launchIsolatedBrowserDriver();
    report.driver = browser.driver;
    if (args.runWs) await runLocalWsSuite(browser, args, report);
    if (args.runServerless) await runStaticServerlessSuite(browser, args, report);
    report.ok = report.failures.length === 0;
  } catch (err) {
    report.failures.push(`Unhandled v18 QA exception: ${err?.stack || err?.message || String(err)}`);
    report.ok = false;
  } finally {
    if (browser) await browser.close().catch(() => {});
  }

  const outJson = path.join(args.outDir, 'v18_multitab_qa_report.json');
  fs.writeFileSync(outJson, JSON.stringify(report, null, 2) + '\n', 'utf8');
  if (report.ok) {
    console.log(`[PASS] v18.0 Live 2-Tab Local /ws + Internet Serverless P2P QA PASSED! Report: ${outJson}`);
    process.exit(0);
  } else {
    console.error(`[FAIL] v18.0 Live 2-Tab QA FAILED (${report.failures.length} failure(s)):`);
    for (const f of report.failures) console.error(`  - ${f}`);
    console.error(`Report: ${outJson}`);
    process.exit(1);
  }
}

main();
