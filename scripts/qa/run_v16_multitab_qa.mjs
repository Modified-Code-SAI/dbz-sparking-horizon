#!/usr/bin/env node
/**
 * Dragon Ball Z: Sparking Horizon v16.0 — Live 2-Tab Chromium Multiplayer Sync & AI Bot Backfill QA
 *
 * Verifies end-to-end live multiplayer in two real WebGL2 Chromium tabs against
 * `server/multiplayer_server.mjs`:
 *   1. Boot Tab 1 & Tab 2 (`1280x720`, `?agent=1`) with 0 console/page/HTTP errors.
 *   2. Tab 1 opens Online VS -> Create Room (`Z-XXXX`) -> verified via `GET /api/rooms`.
 *   3. Tab 2 selects rival fighter -> joins exact room code -> both tabs enter synced `online` match.
 *   4. Simultaneous 60 Hz input exchange on both tabs -> verifies live tick progression,
 *      bidirectional fighter displacement, cross-tab state sync parity, and zero NaNs.
 *   5. Closes Tab 2 -> verifies Tab 1 detects `PEER_LEFT` and seamlessly triggers DDA AI Bot Backfill
 *      takeover without crashing, freezing, or throwing errors.
 *
 * Supports Node `playwright` if installed, or falls back automatically to a zero-dependency
 * native Chromium CDP driver (Node 24 built-in WebSocket + fetch).
 *
 * Usage:
 *   node scripts/qa/run_v16_multitab_qa.mjs [--workspace .] [--out-dir .agents/qa_captures] [--timeout-ms 30000]
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createMultiplayerAndPlaytestServer } from '../../server/multiplayer_server.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_WORKSPACE = path.resolve(__dirname, '..', '..');

function parseArgs(argv) {
  const args = {
    workspace: DEFAULT_WORKSPACE,
    outDir: null,
    url: null,
    timeoutMs: 30000,
    keepScreenshots: true,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--workspace' && argv[i + 1]) args.workspace = path.resolve(argv[++i]);
    else if (a === '--out-dir' && argv[i + 1]) args.outDir = path.resolve(argv[++i]);
    else if (a === '--url' && argv[i + 1]) args.url = argv[++i];
    else if (a === '--timeout-ms' && argv[i + 1]) args.timeoutMs = Number(argv[++i]) || 30000;
  }
  if (!args.outDir) args.outDir = path.join(args.workspace, '.agents', 'qa_captures');
  return args;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function dist3(a, b) {
  if (!a || !b) return 9999;
  return Math.hypot((a.x || 0) - (b.x || 0), (a.y || 0) - (b.y || 0), (a.z || 0) - (b.z || 0));
}

function hasAnyNaN(obj) {
  if (typeof obj === 'number') return Number.isNaN(obj) || !Number.isFinite(obj);
  if (Array.isArray(obj)) return obj.some(hasAnyNaN);
  if (obj && typeof obj === 'object') return Object.values(obj).some(hasAnyNaN);
  return false;
}

function findChromiumExecutable() {
  const candidates = [];
  if (process.env.CHROME_PATH) candidates.push(process.env.CHROME_PATH);
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
    candidates.push(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH);
  }

  // Discover Playwright-managed Chromium installations (newest revision first)
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const pwRoots = [
    path.join(localAppData, 'ms-playwright'),
    path.join(os.homedir(), '.cache', 'ms-playwright'),
    path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright'),
  ];
  for (const root of pwRoots) {
    if (!fs.existsSync(root)) continue;
    const entries = fs
      .readdirSync(root)
      .filter((n) => /^chromium-\d+$/i.test(n))
      .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
    for (const dir of entries) {
      candidates.push(
        path.join(root, dir, 'chrome-win64', 'chrome.exe'),
        path.join(root, dir, 'chrome-win', 'chrome.exe'),
        path.join(root, dir, 'chrome-linux', 'chrome'),
        path.join(root, dir, 'chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium')
      );
    }
  }

  // System Chrome / Edge fallbacks
  candidates.push(
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  );

  for (const p of candidates) {
    if (p && fs.existsSync(p)) return p;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Zero-Dependency Native CDP Browser Driver (Fallback when Node playwright absent)
// ---------------------------------------------------------------------------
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
    this.consoleWarnings = [];
    this.pageErrors = [];
    this.failedRequests = [];
    this.httpErrors = [];
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`[${this.label}] CDP WS connect timeout`)), 8000);
      this.ws.addEventListener('open', () => { clearTimeout(t); resolve(); }, { once: true });
      this.ws.addEventListener('error', (e) => { clearTimeout(t); reject(new Error(`[${this.label}] CDP WS error: ${e.message || e}`)); }, { once: true });
    });

    this.ws.addEventListener('message', (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`CDP ${msg.error.code}: ${msg.error.message}`));
        else resolve(msg.result);
        return;
      }
      if (msg.method) this._handleEvent(msg.method, msg.params || {});
    });

    await this.send('Page.enable');
    await this.send('Runtime.enable');
    await this.send('Network.enable');
    await this.send('Log.enable');
    await this.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 720,
      deviceScaleFactor: 1,
      mobile: false,
    });
  }

  _handleEvent(method, params) {
    if (this.closed) return;
    if (method === 'Runtime.consoleAPICalled') {
      const text = (params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
      if (params.type === 'error') this.consoleErrors.push(text);
      else if (params.type === 'warning') this.consoleWarnings.push(text);
    } else if (method === 'Runtime.exceptionThrown') {
      const det = params.exceptionDetails || {};
      const txt = det.exception?.description || det.text || JSON.stringify(det);
      this.pageErrors.push(txt);
    } else if (method === 'Log.entryAdded') {
      const entry = params.entry || {};
      if (entry.level === 'error') {
        this.consoleErrors.push(`[Log:${entry.source}] ${entry.text} ${entry.url || ''}`.trim());
      }
    } else if (method === 'Network.responseReceived') {
      const status = params.response?.status || 0;
      const url = params.response?.url || '';
      if (status >= 400) this.httpErrors.push(`HTTP ${status} ${url}`);
    } else if (method === 'Network.loadingFailed') {
      if (!params.canceled) {
        this.failedRequests.push(`${params.errorText || 'load_failed'} (type=${params.type || '?'})`);
      }
    }
  }

  send(method, params = {}) {
    if (this.closed || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error(`[${this.label}] CDP socket closed`));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`[${this.label}] CDP timeout on ${method}`));
      }, 15000);
      this.pending.set(id, {
        resolve: (res) => { clearTimeout(timer); resolve(res); },
        reject: (err) => { clearTimeout(timer); reject(err); },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async goto(url, timeoutMs = 20000) {
    await this.send('Page.navigate', { url });
    await this.waitFor(`document.readyState === 'complete'`, timeoutMs);
  }

  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      const msg = res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Eval exception';
      throw new Error(`[${this.label}] eval failed: ${msg}`);
    }
    return res.result?.value;
  }

  async waitFor(expression, timeoutMs = 15000, pollMs = 100) {
    const deadline = Date.now() + timeoutMs;
    let lastErr = null;
    while (Date.now() < deadline) {
      try {
        const val = await this.eval(expression);
        if (val) return val;
      } catch (err) {
        lastErr = err;
      }
      await sleep(pollMs);
    }
    throw new Error(`[${this.label}] waitFor timed out (${timeoutMs}ms): ${expression}${lastErr ? ` | lastErr=${lastErr.message}` : ''}`);
  }

  async clickSelector(selector, timeoutMs = 10000) {
    await this.waitFor(`Boolean(document.querySelector(${JSON.stringify(selector)}))`, timeoutMs);
    const ok = await this.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      el.scrollIntoView?.({ block: 'center' });
      el.click();
      return true;
    })()`);
    if (!ok) throw new Error(`[${this.label}] Failed to click ${selector}`);
  }

  async fillSelector(selector, value, timeoutMs = 10000) {
    await this.waitFor(`Boolean(document.querySelector(${JSON.stringify(selector)}))`, timeoutMs);
    await this.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      el.focus();
      el.value = ${JSON.stringify(value)};
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
  }

  async dispatchKey(eventType, code, key) {
    // Dispatch both CDP Input event and window KeyboardEvent fallback so unfocused tabs also receive input reliably
    const isDown = eventType === 'keydown';
    await this.eval(`(() => {
      const ev = new KeyboardEvent(${JSON.stringify(eventType)}, {
        code: ${JSON.stringify(code)},
        key: ${JSON.stringify(key)},
        bubbles: true,
        cancelable: true
      });
      window.dispatchEvent(ev);
      return true;
    })()`).catch(() => {});
    try {
      await this.send('Input.dispatchKeyEvent', {
        type: isDown ? 'rawKeyDown' : 'keyUp',
        code,
        key,
      });
    } catch (_) {}
  }

  async screenshot(filePath) {
    const res = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, Buffer.from(res.data, 'base64'));
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    try {
      await fetch(`http://127.0.0.1:${this.debugPort}/json/close/${this.targetId}`);
    } catch (_) {}
    try {
      this.ws?.close();
    } catch (_) {}
  }
}

async function launchBrowserDriver() {
  // 1. Prefer Node `playwright` if installed
  for (const pkg of ['playwright', 'playwright-core']) {
    try {
      const pw = await import(pkg);
      if (pw?.chromium) {
        const browser = await pw.chromium.launch({
          headless: true,
          args: [
            '--use-gl=angle',
            '--enable-webgl',
            '--ignore-gpu-blocklist',
            '--autoplay-policy=no-user-gesture-required',
            '--disable-background-timer-throttling',
            '--disable-renderer-backgrounding',
            '--disable-backgrounding-occluded-windows',
          ],
        });
        const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
        return {
          driver: `node-${pkg}`,
          async newTab(label) {
            const page = await context.newPage();
            const tab = {
              label,
              consoleErrors: [],
              consoleWarnings: [],
              pageErrors: [],
              failedRequests: [],
              httpErrors: [],
              closed: false,
              goto: (url, timeoutMs = 20000) => page.goto(url, { waitUntil: 'load', timeout: timeoutMs }),
              eval: (expr) => page.evaluate((code) => (0, eval)(code), expr),
              async waitFor(expr, timeoutMs = 15000, pollMs = 100) {
                const deadline = Date.now() + timeoutMs;
                while (Date.now() < deadline) {
                  try {
                    const v = await page.evaluate((code) => (0, eval)(code), expr);
                    if (v) return v;
                  } catch (_) {}
                  await sleep(pollMs);
                }
                throw new Error(`[${label}] waitFor timed out: ${expr}`);
              },
              async clickSelector(sel, timeoutMs = 10000) {
                await page.locator(sel).first().waitFor({ state: 'visible', timeout: timeoutMs });
                await page.locator(sel).first().click();
              },
              async fillSelector(sel, val, timeoutMs = 10000) {
                await page.locator(sel).first().waitFor({ state: 'visible', timeout: timeoutMs });
                await page.locator(sel).first().fill(val);
              },
              async dispatchKey(eventType, code, key) {
                await page.evaluate(({ t, c, k }) => {
                  window.dispatchEvent(new KeyboardEvent(t, { code: c, key: k, bubbles: true, cancelable: true }));
                }, { t: eventType, c: code, k: key }).catch(() => {});
              },
              async screenshot(fp) {
                fs.mkdirSync(path.dirname(fp), { recursive: true });
                await page.screenshot({ path: fp });
              },
              async close() {
                if (tab.closed) return;
                tab.closed = true;
                await page.close();
              },
            };
            page.on('console', (m) => {
              if (tab.closed) return;
              if (m.type() === 'error') tab.consoleErrors.push(m.text());
              else if (m.type() === 'warning') tab.consoleWarnings.push(m.text());
            });
            page.on('pageerror', (err) => { if (!tab.closed) tab.pageErrors.push(String(err)); });
            page.on('requestfailed', (req) => {
              if (!tab.closed && req.failure()?.errorText !== 'net::ERR_ABORTED') {
                tab.failedRequests.push(`${req.method()} ${req.url()} (${req.failure()?.errorText || ''})`);
              }
            });
            page.on('response', (res) => {
              if (!tab.closed && res.status() >= 400) tab.httpErrors.push(`HTTP ${res.status()} ${res.url()}`);
            });
            return tab;
          },
          async close() {
            await browser.close();
          },
        };
      }
    } catch (_) {}
  }

  // 2. Fallback: Native Chromium CDP Driver (spawns each tab in its own independent Chromium process
  //    so BOTH Tab 1 & Tab 2 stay foreground-visible and execute 60 Hz requestAnimationFrame concurrently!)
  const exe = findChromiumExecutable();
  if (!exe) {
    throw new Error('No Chromium/Chrome executable found (install Playwright Chromium or set CHROME_PATH).');
  }
  const procs = [];
  const tempDirs = [];
  const tabs = [];

  async function spawnDedicatedTab(label) {
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), `dbz-v16-multitab-${label}-`));
    tempDirs.push(userDataDir);
    const proc = spawn(
      exe,
      [
        '--headless=new',
        '--remote-debugging-port=0',
        `--user-data-dir=${userDataDir}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-popup-blocking',
        '--use-gl=angle',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--autoplay-policy=no-user-gesture-required',
        '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding',
        '--disable-backgrounding-occluded-windows',
        '--window-size=1280,720',
        'about:blank',
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );
    procs.push(proc);

    const debugPort = await new Promise((resolve, reject) => {
      let stderrBuf = '';
      const timer = setTimeout(() => reject(new Error(`[${label}] Chromium CDP startup timed out. stderr:\n${stderrBuf}`)), 15000);
      proc.stderr.on('data', (chunk) => {
        stderrBuf += chunk.toString('utf8');
        const m = stderrBuf.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
        if (m) {
          clearTimeout(timer);
          resolve(Number(m[1]));
        }
      });
      proc.on('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`[${label}] Chromium exited early with code ${code}. stderr:\n${stderrBuf}`));
      });
    });

    // Attach to the single active visible foreground tab in this dedicated window
    const listRes = await fetch(`http://127.0.0.1:${debugPort}/json/list`).then((r) => r.json());
    let target = listRes.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
    if (!target) {
      let res = await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: 'PUT' });
      if (!res.ok) res = await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`);
      target = await res.json();
    }
    const tab = new CdpTab(debugPort, target, label);
    await tab.connect();
    const origClose = tab.close.bind(tab);
    tab.close = async () => {
      await origClose();
      try { proc.kill('SIGTERM'); } catch (_) {}
    };
    tabs.push(tab);
    return tab;
  }

  return {
    driver: `native-cdp-dual-window (${path.basename(exe)})`,
    async newTab(label) {
      return spawnDedicatedTab(label);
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

async function main() {
  const args = parseArgs(process.argv);
  fs.mkdirSync(args.outDir, { recursive: true });

  let server = null;
  let baseUrl = args.url;
  if (!baseUrl) {
    server = createMultiplayerAndPlaytestServer({ port: 0, host: '127.0.0.1', workspace: args.workspace });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;
  }

  const gameUrl = `${baseUrl.replace(/\/$/, '')}/`;
  const report = {
    ok: false,
    timestamp: new Date().toISOString(),
    gameUrl,
    driver: '',
    roomCode: null,
    apiRoomListed: false,
    matchReadyBothTabs: false,
    tab1Slot: null,
    tab2Slot: null,
    zoneMatch: false,
    fightersMatch: false,
    syncMetrics: null,
    failoverMetrics: null,
    errors: {
      tab1ConsoleErrors: [],
      tab1PageErrors: [],
      tab1HttpErrors: [],
      tab1FailedRequests: [],
      tab2ConsoleErrors: [],
      tab2PageErrors: [],
      tab2HttpErrors: [],
      tab2FailedRequests: [],
    },
    failures: [],
    screenshots: {},
  };

  let browser = null;
  let tab1 = null;
  let tab2 = null;

  try {
    browser = await launchBrowserDriver();
    report.driver = browser.driver;
    console.log(`[MULTITAB QA] Launched ${browser.driver} against ${gameUrl}`);

    // Stage 1: Boot Tab 1 & Tab 2
    tab1 = await browser.newTab('Tab1-Host');
    tab2 = await browser.newTab('Tab2-Guest');

    await Promise.all([tab1.goto(gameUrl, args.timeoutMs), tab2.goto(gameUrl, args.timeoutMs)]);
    await Promise.all([
      tab1.waitFor(`typeof window.inspectGame === 'function' && Boolean(document.querySelector('#dbz-lobby-overlay')) && window.getComputedStyle(document.querySelector('#dbz-lobby-overlay')).display !== 'none'`, args.timeoutMs),
      tab2.waitFor(`typeof window.inspectGame === 'function' && Boolean(document.querySelector('#dbz-lobby-overlay')) && window.getComputedStyle(document.querySelector('#dbz-lobby-overlay')).display !== 'none'`, args.timeoutMs),
    ]);
    console.log('[MULTITAB QA] Stage 1 PASS: Both tabs booted and exposed window.inspectGame()');

    // Stage 2: Tab 1 Creates Online Room
    await tab1.clickSelector('[data-mtab="online"]');
    await tab1.clickSelector('#btn-create-room');
    const roomCode = await tab1.waitFor(`(() => {
      const rc = document.querySelector('#dbz-room-code-display')?.textContent || '';
      const st = document.querySelector('#dbz-online-status')?.textContent || '';
      const m = (rc + ' ' + st).match(/Z-\\d{4}/);
      return m ? m[0] : null;
    })()`, 12000);
    report.roomCode = roomCode;

    // Verify /api/rooms reports the open lobby
    const apiRes = await fetch(`${baseUrl.replace(/\/$/, '')}/api/rooms`).then((r) => r.json());
    report.apiRoomListed = Boolean(apiRes?.ok && Array.isArray(apiRes.rooms) && apiRes.rooms.some((r) => r.code === roomCode && r.open === true));
    if (!report.apiRoomListed) report.failures.push(`GET /api/rooms did not list open room ${roomCode}`);
    console.log(`[MULTITAB QA] Stage 2 PASS: Tab 1 created room ${roomCode} (apiListed=${report.apiRoomListed})`);

    // Stage 3: Tab 2 Joins Exact Room Code
    await tab2.clickSelector('[data-mtab="online"]');
    // Select Vegeta on Tab 2 for distinct fighter sync verification
    const hasVegetaBtn = await tab2.eval(`Boolean(document.querySelector('#grid-p0 [data-fid="vegeta"]'))`);
    if (hasVegetaBtn) {
      await tab2.clickSelector('#grid-p0 [data-fid="vegeta"]');
      await sleep(150);
    }
    await tab2.fillSelector('#input-room-code', roomCode);
    await tab2.clickSelector('#btn-join-room');

    // Wait for both tabs to enter active online match
    await Promise.all([
      tab1.waitFor(`(() => { const g = window.inspectGame(); return g && g.activeMode === 'online' && !g.isAttract; })()`, 15000),
      tab2.waitFor(`(() => { const g = window.inspectGame(); return g && g.activeMode === 'online' && !g.isAttract; })()`, 15000),
    ]);
    report.matchReadyBothTabs = true;

    // Skip any 4s pre-fight intro face-off cleanly if present so live combat inputs engage immediately
    await Promise.all([
      tab1.eval(`window.__GAME_DEBUG__?.cameraRig?.skipIntroFaceOff?.(); true`),
      tab2.eval(`window.__GAME_DEBUG__?.cameraRig?.skipIntroFaceOff?.(); true`),
    ]);
    await sleep(250);

    const p1Start = await tab1.eval(`window.inspectGame()`);
    const p2Start = await tab2.eval(`window.inspectGame()`);
    report.tab1Slot = p1Start.online?.localSlot ?? p1Start.localSlot ?? 0;
    report.tab2Slot = p2Start.online?.localSlot ?? p2Start.localSlot ?? 1;
    report.tab1Transport = p1Start.online?.transport || null;
    report.tab2Transport = p2Start.online?.transport || null;
    report.zoneMatch = p1Start.zoneId === p2Start.zoneId;
    report.fightersMatch =
      p1Start.fighters?.[0]?.fighterId === p2Start.fighters?.[0]?.fighterId &&
      p1Start.fighters?.[1]?.fighterId === p2Start.fighters?.[1]?.fighterId;

    if (!report.zoneMatch) report.failures.push(`Zone mismatch: Tab1=${p1Start.zoneId} vs Tab2=${p2Start.zoneId}`);
    if (!report.fightersMatch) {
      report.failures.push(`Fighters mismatch: Tab1=${JSON.stringify(p1Start.fighters?.map((f) => f.fighterId))} vs Tab2=${JSON.stringify(p2Start.fighters?.map((f) => f.fighterId))}`);
    }
    console.log(`[MULTITAB QA] Stage 3 PASS: Both tabs joined ${roomCode} (zone=${p1Start.zoneId}, fighters=${p1Start.fighters?.map((f) => f.fighterId).join(' vs ')})`);

    // Stage 4: Live 60 Hz Input Exchange & State Sync
    await tab1.dispatchKey('keydown', 'KeyW', 'w');
    await tab1.dispatchKey('keydown', 'KeyD', 'd');
    await tab2.dispatchKey('keydown', 'KeyW', 'w');
    await tab2.dispatchKey('keydown', 'KeyA', 'a');

    for (let burst = 0; burst < 6; burst++) {
      await sleep(260);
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
    await sleep(300); // Allow latest snapshot/rollback reconciliation frame to settle

    const [p1Mid, p2Mid] = await Promise.all([
      tab1.eval(`window.inspectGame()`),
      tab2.eval(`window.inspectGame()`),
    ]);

    const p1Shot = path.join(args.outDir, 'multitab_p1_synced.png');
    const p2Shot = path.join(args.outDir, 'multitab_p2_synced.png');
    await Promise.all([tab1.screenshot(p1Shot), tab2.screenshot(p2Shot)]);
    report.screenshots.p1Synced = p1Shot;
    report.screenshots.p2Synced = p2Shot;

    const p1TickDelta = (p1Mid.tick || 0) - (p1Start.tick || 0);
    const p2TickDelta = (p2Mid.tick || 0) - (p2Start.tick || 0);
    const p1MovedF0 = dist3(p1Start.fighters?.[0]?.pos, p1Mid.fighters?.[0]?.pos);
    const p1MovedF1 = dist3(p1Start.fighters?.[1]?.pos, p1Mid.fighters?.[1]?.pos);
    const p2MovedF0 = dist3(p2Start.fighters?.[0]?.pos, p2Mid.fighters?.[0]?.pos);
    const p2MovedF1 = dist3(p2Start.fighters?.[1]?.pos, p2Mid.fighters?.[1]?.pos);
    const syncDeltaF0 = dist3(p1Mid.fighters?.[0]?.pos, p2Mid.fighters?.[0]?.pos);
    const syncDeltaF1 = dist3(p1Mid.fighters?.[1]?.pos, p2Mid.fighters?.[1]?.pos);
    const nanInSync = hasAnyNaN(p1Mid.fighters) || hasAnyNaN(p2Mid.fighters);

    report.syncMetrics = {
      p1TickDelta,
      p2TickDelta,
      p1MovedF0: +p1MovedF0.toFixed(2),
      p1MovedF1: +p1MovedF1.toFixed(2),
      p2MovedF0: +p2MovedF0.toFixed(2),
      p2MovedF1: +p2MovedF1.toFixed(2),
      syncDeltaF0: +syncDeltaF0.toFixed(2),
      syncDeltaF1: +syncDeltaF1.toFixed(2),
      p1Hp: p1Mid.fighters?.map((f) => f.hp),
      p2Hp: p2Mid.fighters?.map((f) => f.hp),
      p1Rollback: p1Mid.online?.rollback || null,
      p2Rollback: p2Mid.online?.rollback || null,
      nanInSync,
    };

    if (p1TickDelta < 25) report.failures.push(`Tab 1 tick progression too low during online play: ${p1TickDelta}`);
    if (p2TickDelta < 25) report.failures.push(`Tab 2 tick progression too low during online play: ${p2TickDelta}`);
    if (nanInSync) report.failures.push('NaN/Infinity detected in synced fighter state');
    if (p1MovedF0 < 0.35 || p2MovedF0 < 0.35) {
      report.failures.push(`Slot 0 movement did not replicate across tabs (Tab1=${p1MovedF0.toFixed(2)}m, Tab2=${p2MovedF0.toFixed(2)}m)`);
    }
    if (p1MovedF1 < 0.35 || p2MovedF1 < 0.35) {
      report.failures.push(`Slot 1 movement did not replicate across tabs (Tab1=${p1MovedF1.toFixed(2)}m, Tab2=${p2MovedF1.toFixed(2)}m)`);
    }
    if (syncDeltaF0 > 12.0 || syncDeltaF1 > 12.0) {
      report.failures.push(`Cross-tab state divergence exceeded tolerance (F0=${syncDeltaF0.toFixed(2)}m, F1=${syncDeltaF1.toFixed(2)}m)`);
    }
    console.log(`[MULTITAB QA] Stage 4 metrics:`, JSON.stringify(report.syncMetrics));

    // Snapshot Tab 2 error lists before closing Tab 2
    report.errors.tab2ConsoleErrors = [...tab2.consoleErrors];
    report.errors.tab2PageErrors = [...tab2.pageErrors];
    report.errors.tab2HttpErrors = [...tab2.httpErrors];
    report.errors.tab2FailedRequests = [...tab2.failedRequests];

    // Stage 5: Close Tab 2 -> Verify Tab 1 Triggers AI Bot Backfill Takeover Cleanly
    console.log('[MULTITAB QA] Stage 5: Closing Tab 2 to verify PEER_LEFT -> AI Bot Backfill takeover...');
    await tab2.close();
    tab2 = null;

    const takeoverState = await tab1.waitFor(`(() => {
      const g = window.inspectGame();
      const bodyTxt = (document.body.innerText || '').toUpperCase();
      const bannerSeen = bodyTxt.includes('TAKEOVER') || bodyTxt.includes('DISCONNECTED') || bodyTxt.includes('BOT BACKFILL');
      const aiFlag = Boolean(g?.online?.peerDisconnectedTakeover || window.__GAME_DEBUG__?.isAiTakeoverActive?.() || g?.botBackfillActive || g?.aiTakeover);
      const modeSwitched = g && (g.activeMode !== 'online' || aiFlag);
      return (modeSwitched || bannerSeen) ? { activeMode: g?.activeMode, botBackfillActive: aiFlag, bannerSeen, tick: g?.tick } : null;
    })()`, 8000);

    const p1BeforeAi = await tab1.eval(`window.inspectGame()`);
    // Drive Tab 1 slightly while AI Bot Backfill controls Slot 1 for ~1.4 seconds
    await tab1.dispatchKey('keydown', 'KeyW', 'w');
    await sleep(1350);
    await tab1.dispatchKey('keyup', 'KeyW', 'w');
    const p1AfterAi = await tab1.eval(`window.inspectGame()`);

    const aiShot = path.join(args.outDir, 'multitab_p1_ai_takeover.png');
    await tab1.screenshot(aiShot);
    report.screenshots.p1AiTakeover = aiShot;

    const postFailoverTickDelta = (p1AfterAi.tick || 0) - (p1BeforeAi.tick || 0);
    const aiBotDisplacement = dist3(p1BeforeAi.fighters?.[1]?.pos, p1AfterAi.fighters?.[1]?.pos);
    const aiBotActed =
      aiBotDisplacement > 0.25 ||
      p1BeforeAi.fighters?.[1]?.state !== p1AfterAi.fighters?.[1]?.state ||
      p1BeforeAi.fighters?.[1]?.ki !== p1AfterAi.fighters?.[1]?.ki ||
      p1BeforeAi.fighters?.[0]?.hp !== p1AfterAi.fighters?.[0]?.hp;
    const nanAfterFailover = hasAnyNaN(p1AfterAi.fighters);

    report.failoverMetrics = {
      takeoverDetected: true,
      takeoverMode: takeoverState.activeMode,
      botBackfillFlag: takeoverState.botBackfillActive,
      bannerSeen: takeoverState.bannerSeen,
      postFailoverTickDelta,
      aiBotDisplacement: +aiBotDisplacement.toFixed(2),
      aiBotActed,
      nanAfterFailover,
    };

    if (postFailoverTickDelta < 25) {
      report.failures.push(`Tab 1 froze or stalled after peer disconnect (tickDelta=${postFailoverTickDelta})`);
    }
    if (!aiBotActed) {
      report.failures.push(`AI Bot Backfill rival did not move or act after takeover (disp=${aiBotDisplacement.toFixed(2)}m)`);
    }
    if (nanAfterFailover) {
      report.failures.push('NaN detected on Tab 1 after AI Bot Backfill takeover');
    }
    console.log(`[MULTITAB QA] Stage 5 metrics:`, JSON.stringify(report.failoverMetrics));

    // Collect Tab 1 errors
    report.errors.tab1ConsoleErrors = [...tab1.consoleErrors];
    report.errors.tab1PageErrors = [...tab1.pageErrors];
    report.errors.tab1HttpErrors = [...tab1.httpErrors];
    report.errors.tab1FailedRequests = [...tab1.failedRequests];

    const totalErrCount =
      report.errors.tab1ConsoleErrors.length +
      report.errors.tab1PageErrors.length +
      report.errors.tab1HttpErrors.length +
      report.errors.tab1FailedRequests.length +
      report.errors.tab2ConsoleErrors.length +
      report.errors.tab2PageErrors.length +
      report.errors.tab2HttpErrors.length +
      report.errors.tab2FailedRequests.length;

    if (totalErrCount > 0) {
      report.failures.push(`Browser errors detected across tabs (count=${totalErrCount})`);
    }

    report.ok = report.failures.length === 0;
  } catch (err) {
    report.failures.push(`Unhandled QA exception: ${err?.stack || err?.message || String(err)}`);
    report.ok = false;
  } finally {
    if (tab2) await tab2.close().catch(() => {});
    if (tab1) await tab1.close().catch(() => {});
    if (browser) await browser.close().catch(() => {});
    if (server) server.close();
  }

  const outJson = path.join(args.outDir, 'v16_multitab_qa_report.json');
  fs.writeFileSync(outJson, JSON.stringify(report, null, 2) + '\n', 'utf8');
  if (report.ok) {
    console.log(`[PASS] v16.0 Live 2-Tab Multiplayer Sync & AI Bot Backfill QA PASSED! Report: ${outJson}`);
    process.exit(0);
  } else {
    console.error(`[FAIL] v16.0 Live 2-Tab Multiplayer QA FAILED (${report.failures.length} failure(s)):`);
    for (const f of report.failures) console.error(`  - ${f}`);
    console.error(`Full report: ${outJson}`);
    process.exit(1);
  }
}

main();
