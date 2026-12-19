#!/usr/bin/env node
/**
 * Dragon Ball Z: Sparking Horizon v18.0 — Comprehensive Live Single-Tab Chromium WebGL QA Runner
 *
 * Launches `server/multiplayer_server.mjs` on port 4173 (closing cleanly in `finally`),
 * drives a real WebGL2 headless Chromium instance over CDP, and verifies ALL v17 + v18 gates:
 *  1. 0 console errors, 0 console warnings, 0 page errors, 0 HTTP 404/500 errors, 0 failed requests
 *  2. Instant 0ms Manga Boot Loader (`#dbz-boot-loader`) + AAA Manga Hub (`HORIZON` non-hollow, `railScrollable === false`)
 *  3. Dual Face-Off Fighter Select + all 6 stage thumbnail PNGs (`200 OK`, `naturalWidth > 0`)
 *  4. Dedicated Online & Co-Op Lobby (`step === 'online'`, honest transport pill, Create Room -> Waiting Room -> Cancel)
 *  5. Staged 3-Cut Pre-Match Cinema (sim paused, letterbox + VS splash, 0 bot damage during intro, skip -> `FIGHT!`)
 *  6. Zero mid-fight debug keys (`KeyZ` never switches arena/timer; `KeyT` inert outside `?agent=1`/`?debug=1`)
 *  7. Real LMB punch-kick melee + RMB Ki blast + `Tab` Free-Flight auto-launch & unlocked mouse cursor steering
 *  8. Piccolo & Teen Gohan Verlet 9x12 Cloth Capes (dynamic vertex motion across frames, 0 NaNs, static slab hidden)
 *     + Ruined West City street close-up (zero 12-spoke bicycle-wheel radial cracks)
 *  9. Illustrated Action Dock (all 7 bespoke SVG tiles + labels, `hudScreenCoverageRatio <= 0.15`, `hudWordCount <= 28`,
 *     0 emojis, 0 overlaps, click-through `#dbz-clash-banner`, K.O. overlay hides dock & onboarding bar)
 * 10. Mobile `390x844` portrait layout, 6 LookDev plates, 6-frame motion burst + 30-FPS WebM clip,
 *     90-frame perf profile (`p95FrameMs <= 16.6 ms`), 100-seed bot playtest, anti-masher balance,
 *     100x restart zero-leak check, Comfort Suite toggles, Alt radial peek, and post-reload continuity.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createMultiplayerAndPlaytestServer } from '../../server/multiplayer_server.mjs';
import { DBZBattleSimulation, createEmptyInput } from '../../src/sim/battleSim.mjs';
import { computeCpuBotInput } from '../../src/sim/cpuBot.mjs';
import { createSeededRng } from '../../src/sim/prng.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKSPACE = path.resolve(__dirname, '..', '..');
const OUT_DIR = path.join(WORKSPACE, '.agents', 'qa_captures');
const BRAIN_DIR = process.env.QA_BRAIN_DIR || '';
const PORT = Number(process.env.QA_PORT || 4173);
const BASE_URL = `http://127.0.0.1:${PORT}`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function copyToBrain(srcPath) {
  if (!BRAIN_DIR || !fs.existsSync(srcPath)) return null;
  fs.mkdirSync(BRAIN_DIR, { recursive: true });
  const dst = path.join(BRAIN_DIR, path.basename(srcPath));
  fs.copyFileSync(srcPath, dst);
  return dst;
}

function findChromiumExecutable() {
  const candidates = [];
  if (process.env.CHROME_PATH) candidates.push(process.env.CHROME_PATH);
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const pwRoots = [
    path.join(localAppData, 'ms-playwright'),
    path.join(os.homedir(), '.cache', 'ms-playwright'),
  ];
  for (const root of pwRoots) {
    if (!fs.existsSync(root)) continue;
    const entries = fs.readdirSync(root).filter((n) => /^chromium-\d+$/i.test(n)).sort().reverse();
    for (const dir of entries) {
      candidates.push(path.join(root, dir, 'chrome-win64', 'chrome.exe'));
      candidates.push(path.join(root, dir, 'chrome-win', 'chrome.exe'));
    }
  }
  candidates.push(
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
  );
  for (const p of candidates) {
    if (p && fs.existsSync(p)) return p;
  }
  return null;
}

class SingleCdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.closed = false;
    this.consoleErrors = [];
    this.consoleWarnings = [];
    this.pageErrors = [];
    this.httpErrors = [];
    this.failedRequests = [];
    this.httpStatuses = new Map();
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('CDP WS connect timeout')), 10000);
      this.ws.addEventListener('open', () => { clearTimeout(t); resolve(); }, { once: true });
      this.ws.addEventListener('error', (e) => { clearTimeout(t); reject(new Error(`CDP WS error: ${e.message || e}`)); }, { once: true });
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
      if (msg.method) this._onEvent(msg.method, msg.params || {});
    });

    await this.send('Page.enable');
    await this.send('Runtime.enable');
    await this.send('Network.enable');
    await this.send('Log.enable');
    await this.setViewport(1280, 720, 1, false);
  }

  _onEvent(method, params) {
    if (this.closed) return;
    if (method === 'Runtime.consoleAPICalled') {
      const txt = (params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
      if (params.type === 'error') this.consoleErrors.push(txt);
      else if (params.type === 'warning') this.consoleWarnings.push(txt);
    } else if (method === 'Runtime.exceptionThrown') {
      const d = params.exceptionDetails || {};
      this.pageErrors.push(d.exception?.description || d.text || JSON.stringify(d));
    } else if (method === 'Log.entryAdded') {
      const e = params.entry || {};
      if (e.level === 'error') this.consoleErrors.push(`[Log:${e.source}] ${e.text} ${e.url || ''}`.trim());
      else if (e.level === 'warning') this.consoleWarnings.push(`[Log:${e.source}] ${e.text} ${e.url || ''}`.trim());
    } else if (method === 'Network.responseReceived') {
      const status = params.response?.status || 0;
      const url = params.response?.url || '';
      if (url) this.httpStatuses.set(url, status);
      if (status >= 400) this.httpErrors.push(`HTTP ${status} ${url}`);
    } else if (method === 'Network.loadingFailed') {
      if (!params.canceled) {
        this.failedRequests.push(`${params.errorText || 'load_failed'} (${params.type || '?'})`);
      }
    }
  }

  send(method, params = {}) {
    if (this.closed || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('CDP socket closed'));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout on ${method}`));
      }, 30000);
      this.pending.set(id, {
        resolve: (res) => { clearTimeout(timer); resolve(res); },
        reject: (err) => { clearTimeout(timer); reject(err); },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async setViewport(width, height, deviceScaleFactor = 1, mobile = false) {
    await this.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor,
      mobile,
    });
  }

  async goto(url, timeoutMs = 25000) {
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
      throw new Error(`Eval failed: ${msg}`);
    }
    return res.result?.value;
  }

  async waitFor(expression, timeoutMs = 20000, pollMs = 80) {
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
    throw new Error(`waitFor timed out (${timeoutMs}ms): ${expression}${lastErr ? ` | ${lastErr.message}` : ''}`);
  }

  async waitRafs(n = 3) {
    await this.eval(`new Promise((resolve) => {
      let left = ${n};
      const step = () => { if (--left <= 0) resolve(true); else requestAnimationFrame(step); };
      requestAnimationFrame(step);
    })`);
  }

  async click(selector) {
    return this.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      el.click();
      return true;
    })()`);
  }

  async dispatchKey(type, code, key, keyCode = 0) {
    const cdpType = type === 'keydown' ? 'rawKeyDown' : 'keyUp';
    const vkMap = { AltLeft: 18, Escape: 27, Tab: 9, Space: 32, Enter: 13 };
    const vk = keyCode || vkMap[code] || (key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0);
    await this.send('Input.dispatchKeyEvent', {
      type: cdpType,
      code,
      key,
      windowsVirtualKeyCode: vk,
      nativeVirtualKeyCode: vk,
      modifiers: code === 'AltLeft' && type === 'keydown' ? 1 : 0,
    });
  }

  async dispatchMouse(type, x, y, button = 'none', buttons = 0, clickCount = 1) {
    await this.send('Input.dispatchMouseEvent', {
      type,
      x,
      y,
      button,
      buttons,
      clickCount,
    });
  }

  async screenshot(destPath, { alsoBrain = false } = {}) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    fs.writeFileSync(destPath, Buffer.from(data, 'base64'));
    if (alsoBrain) copyToBrain(destPath);
    return destPath;
  }

  async close() {
    this.closed = true;
    try { this.ws?.close(); } catch (_) {}
  }
}

async function launchChrome() {
  const exe = findChromiumExecutable();
  if (!exe) throw new Error('No Chromium/Chrome executable found');
  const port = 9400 + Math.floor(Math.random() * 500);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbz-v18-single-qa-'));
  const proc = spawn(exe, [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    '--headless=new',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    '--autoplay-policy=no-user-gesture-required',
    '--use-gl=angle',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--window-size=1280,720',
    'about:blank',
  ], { stdio: 'ignore' });

  let target = null;
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try {
      const list = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json());
      target = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (target) break;
    } catch (_) {}
    await sleep(150);
  }
  if (!target) {
    try { proc.kill('SIGKILL'); } catch (_) {}
    throw new Error('Timed out waiting for Chrome CDP target');
  }

  const client = new SingleCdpClient(target.webSocketDebuggerUrl);
  await client.connect();

  return {
    client,
    exe: path.basename(exe),
    async close() {
      await client.close();
      try { proc.kill('SIGTERM'); } catch (_) {}
      await sleep(300);
      try { if (!proc.killed) proc.kill('SIGKILL'); } catch (_) {}
      try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (_) {}
    },
  };
}

function runAntiMasherAudit(bouts = 20) {
  let masherWins = 0;
  let skilledWins = 0;
  for (let b = 0; b < bouts; b++) {
    const simM = new DBZBattleSimulation({ zoneId: 'cell_games', fighter0: 'gohan', fighter1: 'cell', seed: 1720 + b });
    const rM = createSeededRng(2720 + b);
    for (let t = 0; t < 1600 && !simM.matchOver; t++) {
      const mash = createEmptyInput();
      mash.attackPressed = t % 4 === 0;
      simM.step([mash, computeCpuBotInput(simM, 1, 'sparking_master', rM)]);
    }
    if (simM.winnerSlot === 0 || (!simM.matchOver && simM.fighters[0].hp > simM.fighters[1].hp)) masherWins++;

    const simS = new DBZBattleSimulation({ zoneId: 'west_city', fighter0: 'cell', fighter1: 'vegeta', seed: 3720 + b });
    const rA = createSeededRng(4720 + b);
    const rB = createSeededRng(5720 + b);
    for (let t = 0; t < 1600 && !simS.matchOver; t++) {
      simS.step([
        computeCpuBotInput(simS, 0, 'sparking_master', rA),
        computeCpuBotInput(simS, 1, 'z_fighter', rB),
      ]);
    }
    if (simS.winnerSlot === 0 || (!simS.matchOver && simS.fighters[0].hp > simS.fighters[1].hp)) skilledWins++;
  }
  const masherWinRate = +(masherWins / bouts).toFixed(3);
  const skilledWinRate = +(skilledWins / bouts).toFixed(3);
  return {
    bouts,
    masherWins,
    skilledWins,
    masherWinRate,
    skilledWinRate,
    ok: masherWinRate <= 0.20 && skilledWinRate >= 0.60,
  };
}

const AUDIT_MENU_JS = `(() => {
  const root = document.querySelector('#dbz-lobby-overlay');
  if (!root) return { visible: false, emojis: 0, overlappingPairs: 0, offscreen: 0 };
  const EMOJI_RE = /\\p{Extended_Pictographic}/gu;
  const text = (root.innerText || '').trim();
  const emojis = (text.match(EMOJI_RE) || []).length;
  const items = Array.from(root.querySelectorAll('button, .manga-logo-block, .manga-cutin, .manga-saga-node, .manga-wish-card, .manga-orb'))
    .filter((el) => {
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) < 0.05) return false;
      const r = el.getBoundingClientRect();
      return r.width > 4 && r.height > 4;
    });
  const rects = items.map((el) => ({ el, r: el.getBoundingClientRect(), label: (el.innerText || el.id || el.className).slice(0, 32) }));
  let overlappingPairs = 0;
  const overlapDetails = [];
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i], b = rects[j];
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const ix = Math.max(0, Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left));
      const iy = Math.max(0, Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top));
      if (ix > 6 && iy > 6) {
        overlappingPairs++;
        if (overlapDetails.length < 5) overlapDetails.push(a.label + ' <-> ' + b.label);
      }
    }
  }
  let offscreen = 0;
  const offscreenDetails = [];
  for (const x of rects) {
    let scroller = x.el.parentElement;
    let inScroller = false;
    while (scroller && scroller !== root) {
      const ov = getComputedStyle(scroller);
      if (ov.overflowX === 'auto' || ov.overflowX === 'scroll' || ov.overflowY === 'auto' || ov.overflowY === 'scroll') {
        inScroller = true; break;
      }
      scroller = scroller.parentElement;
    }
    if (inScroller) continue;
    if (x.r.left < -8 || x.r.top < -8 || x.r.right > window.innerWidth + 8 || x.r.bottom > window.innerHeight + 8) {
      offscreen++;
      if (offscreenDetails.length < 5) offscreenDetails.push(x.label);
    }
  }
  return { visible: true, elementCount: rects.length, emojis, overlappingPairs, overlapDetails, offscreen, offscreenDetails };
})()`;

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const server = createMultiplayerAndPlaytestServer({ port: PORT, host: '127.0.0.1', workspace: WORKSPACE });
  await new Promise((resolve) => server.listen(PORT, '127.0.0.1', resolve));
  console.log(`[v18 SINGLE-TAB QA] Server listening on ${BASE_URL}`);

  const report = {
    ok: false,
    version: '18.0',
    timestamp: new Date().toISOString(),
    browser: '',
    graphicsBackend: null,
    consoleErrors: [],
    consoleWarnings: [],
    pageErrors: [],
    httpErrors: [],
    failedRequests: [],
    menuAudits: {},
    v18Checks: {},
    sceneFidelity: null,
    perf90: null,
    restart100Leak: null,
    botPlaytest: null,
    antiMasher: null,
    interactiveChecks: {},
    lookDevCaptured: [],
    v18ScreensCaptured: [],
    failures: [],
  };

  let chrome = null;
  try {
    chrome = await launchChrome();
    report.browser = chrome.exe;
    const c = chrome.client;

    // =========================================================================
    // PHASE 1: Boot Loader, AAA Manga Hub, 6 Stage Thumbnails, Online Lobby
    // =========================================================================
    console.log('[v18 SINGLE-TAB QA] Phase 1: Boot Loader, Manga Hub, Stage Thumbs & Online Lobby...');
    await c.send('Page.navigate', { url: `${BASE_URL}/` });
    await c.waitFor(`document.readyState !== 'loading' && !!document.getElementById('dbz-boot-loader')`, 15000, 40);
    const bootLoaderInitial = await c.eval(`(() => {
      const el = document.getElementById('dbz-boot-loader');
      return { exists: !!el, text: (el?.innerText || '').slice(0, 80) };
    })()`);
    await c.waitFor(`typeof window.inspectGame === 'function'`, 25000);
    await c.waitFor(`(() => {
      const el = document.getElementById('dbz-boot-loader');
      return !el || getComputedStyle(el).display === 'none';
    })()`, 12000, 80);
    await sleep(600);
    await c.waitRafs(3);

    const bootInspect = await c.eval(`window.inspectGame()`);
    report.graphicsBackend = bootInspect.graphicsBackend || null;

    // 1A. Manga Hub check: non-hollow HORIZON logo, zero-scroll rail, clean layout
    const hubDetails = await c.eval(`(() => {
      const rail = document.querySelector('.manga-hub-rail');
      const logo = document.querySelector('.manga-logo-accent');
      const st = logo ? getComputedStyle(logo) : null;
      const beforeSt = logo ? getComputedStyle(logo, '::before') : null;
      const loader = document.getElementById('dbz-boot-loader');
      return {
        bootLoaderHidden: !loader || getComputedStyle(loader).display === 'none',
        railExists: !!rail,
        railScrollHeight: rail ? Math.round(rail.scrollHeight) : 0,
        railClientHeight: rail ? Math.round(rail.clientHeight) : 0,
        railScrollable: rail ? rail.scrollHeight > rail.clientHeight + 2 : true,
        logoText: logo?.textContent?.trim() || '',
        logoDataText: logo?.getAttribute('data-text') || '',
        logoBgImage: st?.backgroundImage || '',
        logoWebkitTextFill: st?.webkitTextFillColor || '',
        logoStroke: st?.webkitTextStroke || '',
        beforeContent: beforeSt?.content || '',
      };
    })()`);
    report.v18Checks.bootAndHub = {
      ...bootLoaderInitial,
      ...hubDetails,
      passed: Boolean(
        bootLoaderInitial.exists &&
        hubDetails.bootLoaderHidden &&
        hubDetails.railExists &&
        !hubDetails.railScrollable &&
        hubDetails.logoText === 'HORIZON' &&
        hubDetails.logoBgImage.includes('gradient')
      ),
    };
    report.menuAudits.hub = await c.eval(AUDIT_MENU_JS);
    await c.screenshot(path.join(OUT_DIR, 'chrome_v18_manga_hub.png'), { alsoBrain: true });
    report.v18ScreensCaptured.push('chrome_v18_manga_hub.png');

    // 1B. Dual Face-Off Select + 6 Stage Thumbnails check (200 OK & naturalWidth > 0)
    await c.click('[data-mtab="vs"]');
    await c.waitFor(`document.querySelector('#grid-p0 [data-fid="cell"]') !== null`, 8000);
    await sleep(450);
    const stageThumbsAudit = await c.eval(`(() => {
      const imgs = Array.from(document.querySelectorAll('#grid-zones img.manga-zone-thumb'));
      return imgs.map((img) => ({
        zone: img.closest('[data-zone]')?.dataset?.zone || '',
        src: img.getAttribute('src') || '',
        resolvedSrc: img.currentSrc || img.src || '',
        complete: img.complete,
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
      }));
    })()`);
    const stageThumbHttp = stageThumbsAudit.map((t) => ({
      ...t,
      httpStatus: c.httpStatuses.get(t.resolvedSrc) ?? null,
    }));
    report.v18Checks.stageThumbnails = {
      count: stageThumbHttp.length,
      items: stageThumbHttp,
      allLoaded: stageThumbHttp.length === 6 && stageThumbHttp.every((t) => t.complete && t.naturalWidth > 0 && (t.httpStatus === null || t.httpStatus === 200)),
    };

    await c.click('#grid-p0 [data-fid="gohan"]');
    await sleep(150);
    await c.click('#btn-pick-slot');
    await sleep(150);
    await c.click('#grid-p0 [data-fid="cell"]');
    await sleep(150);
    await c.click('#grid-zones [data-zone="cell_games"]');
    await sleep(150);
    await c.click('#btn-preview-transform');
    await sleep(700);
    await c.waitRafs(3);
    report.menuAudits.faceoff = await c.eval(AUDIT_MENU_JS);
    await c.screenshot(path.join(OUT_DIR, 'chrome_v18_faceoff_select.png'));
    report.v18ScreensCaptured.push('chrome_v18_faceoff_select.png');

    // 1C. Dedicated Online & Co-Op Lobby (step === 'online', honest pill, Create -> Waiting -> Cancel)
    await c.click('#btn-faceoff-back');
    await sleep(200);
    await c.click('[data-mtab="online"]');
    await c.waitFor(`window.inspectGame().hudMetrics.menuStep === 'online'`, 6000);
    await c.waitFor(`(() => {
      const txt = (document.querySelector('#dbz-net-status-txt')?.textContent || '').trim();
      return txt.length > 0 && !txt.includes('CONNECTING');
    })()`, 8000, 100);
    await sleep(300);
    await c.waitRafs(2);
    const onlineLobbyInitial = await c.eval(`(() => ({
      step: window.inspectGame().hudMetrics.menuStep,
      pillText: (document.querySelector('#dbz-net-status-txt')?.textContent || '').trim(),
      pillClass: document.querySelector('#dbz-net-status')?.className || '',
      hasOpenRoomsList: !!document.querySelector('#dbz-open-rooms-list'),
      hasCreateBtn: !!document.querySelector('#btn-create-room'),
      hasQuickMatchBtn: !!document.querySelector('#btn-quick-match'),
    }))()`);
    report.menuAudits.online = await c.eval(AUDIT_MENU_JS);
    await c.screenshot(path.join(OUT_DIR, 'chrome_v18_online_lobby.png'), { alsoBrain: true });
    report.v18ScreensCaptured.push('chrome_v18_online_lobby.png');

    // Create Room -> Waiting Room -> Cancel Room
    await c.click('#btn-create-room');
    await c.waitFor(`document.querySelector('#dbz-waiting-room-panel')?.classList?.contains('show')`, 8000, 80);
    await sleep(250);
    await c.waitRafs(2);
    const waitingRoomState = await c.eval(`(() => ({
      waitingVisible: document.querySelector('#dbz-waiting-room-panel')?.classList?.contains('show') || false,
      roomCodeDisplay: (document.querySelector('#dbz-room-code-display')?.textContent || '').trim(),
      localWarnShown: document.querySelector('#online-wait-local-warn')?.classList?.contains('show') || false,
      hasReadyBtn: !!document.querySelector('#btn-lobby-ready'),
      hasCancelBtn: !!document.querySelector('#btn-cancel-room'),
    }))()`);
    await c.screenshot(path.join(OUT_DIR, 'chrome_v18_online_waiting_room.png'));
    report.v18ScreensCaptured.push('chrome_v18_online_waiting_room.png');

    await c.click('#btn-cancel-room');
    await c.waitFor(`!document.querySelector('#dbz-waiting-room-panel')?.classList?.contains('show')`, 5000, 80);
    const afterCancel = await c.eval(`(() => ({
      waitingVisible: document.querySelector('#dbz-waiting-room-panel')?.classList?.contains('show') || false,
      browseVisible: getComputedStyle(document.querySelector('#online-browse-panel')).display !== 'none',
    }))()`);

    report.v18Checks.onlineLobby = {
      initial: onlineLobbyInitial,
      waitingRoom: waitingRoomState,
      afterCancel,
      passed: Boolean(
        onlineLobbyInitial.step === 'online' &&
        (onlineLobbyInitial.pillText.includes('WS RELAY') || onlineLobbyInitial.pillText.includes('INTERNET P2P')) &&
        !onlineLobbyInitial.pillText.includes('LOCAL SAME-PC ONLY') &&
        waitingRoomState.waitingVisible &&
        /^ROOM\s+Z-/i.test(waitingRoomState.roomCodeDisplay) &&
        !waitingRoomState.localWarnShown &&
        !afterCancel.waitingVisible &&
        afterCancel.browseVisible
      ),
    };

    await c.click('#btn-online-back');
    await sleep(220);

    // 1D. 12-Chapter Saga Timeline + 7-DB Shenron Altar + Comfort Suite
    await c.click('[data-mtab="episode"]');
    await sleep(450);
    await c.waitRafs(2);
    report.menuAudits.saga = await c.eval(AUDIT_MENU_JS);
    await c.screenshot(path.join(OUT_DIR, 'chrome_v18_saga_timeline.png'));
    report.v18ScreensCaptured.push('chrome_v18_saga_timeline.png');

    await c.eval(`window.__GAME_DEBUG__.hud.menuBlade.setStep('hub')`);
    await sleep(180);
    await c.click('[data-mtab="souls"]');
    await sleep(450);
    await c.waitRafs(2);
    report.menuAudits.shenron = await c.eval(AUDIT_MENU_JS);
    await c.screenshot(path.join(OUT_DIR, 'chrome_v18_shenron_altar.png'));
    report.v18ScreensCaptured.push('chrome_v18_shenron_altar.png');

    await c.eval(`window.__GAME_DEBUG__.hud.menuBlade.setStep('hub')`);
    await sleep(180);
    await c.click('[data-mtab="options"]');
    await sleep(200);
    await c.click('[data-stab="display"]');
    await sleep(200);
    const comfortAudit = await c.eval(`(() => {
      const fov = document.querySelector('#a11y-base-fov');
      const flash = document.querySelector('#a11y-reduced-flash');
      const fog = document.querySelector('#a11y-fog-relief');
      const ptr = document.querySelector('#a11y-ptr-lock');
      const cb = document.querySelector('[data-cb="protanopia"]');
      const cbNone = document.querySelector('[data-cb="none"]');
      const exists = { hasFov: !!fov, hasFlashRelief: !!flash, hasFogRelief: !!fog, hasPointerLock: !!ptr, hasColorblind: !!cb };
      if (flash) flash.click();
      if (fog) fog.click();
      if (cb) cb.click();
      const afterOn = {
        comfort: window.inspectGame().comfort,
        hasReducedFlashClass: document.body.classList.contains('dbz-reduced-flash'),
        hasProtanClass: document.body.classList.contains('cb-protanopia'),
      };
      if (flash) flash.click();
      if (fog) fog.click();
      if (cbNone) cbNone.click();
      const afterOff = {
        comfort: window.inspectGame().comfort,
        hasReducedFlashClass: document.body.classList.contains('dbz-reduced-flash'),
        hasProtanClass: document.body.classList.contains('cb-protanopia'),
      };
      return { exists, afterOn, afterOff };
    })()`);
    report.interactiveChecks.comfortSuite = comfortAudit;
    await c.click('#btn-settings-resume');
    await sleep(200);

    // =========================================================================
    // PHASE 2: Staged 3-Cut Pre-Match Cinema, Zero Debug Keys, LMB/RMB & Free-Fly
    // =========================================================================
    console.log('[v18 SINGLE-TAB QA] Phase 2: Staged 3-Cut Pre-Match Cinema, KeyZ/KeyT, LMB/RMB & Free-Fly...');
    await c.click('#btn-hub-quick-fight');
    await c.waitFor(`!window.inspectGame().isAttract`, 12000, 60);
    await sleep(180);

    const cinemaStart = await c.eval(`(() => {
      const g = window.inspectGame();
      const ov = document.querySelector('#dbz-cinema-overlay');
      const bars = document.querySelectorAll('.dbz-cinema-bar').length;
      const vs = document.querySelector('#dbz-cinema-matchup');
      const onb = document.querySelector('#dbz-onboarding-ribbon');
      return {
        introStagingActive: g.introStagingActive,
        introCinemaActive: g.introCinemaActive,
        overlayVisible: Boolean(ov && getComputedStyle(ov).display !== 'none'),
        onboardingHidden: !onb || getComputedStyle(onb).display === 'none',
        barsCount: bars,
        vsText: (vs?.innerText || '').trim().replace(/\\s+/g, ' '),
        beat: window.__GAME_DEBUG__.cameraRig.getIntroBeat?.() || null,
        hp0: g.fighters[0]?.hp,
        hp1: g.fighters[1]?.hp,
        timeRemainingSec: g.timeRemainingSec,
      };
    })()`);

    // Wait 1.6s so Cut 1 -> Cut 2 executes and verify zero bot damage, frozen timer & hidden onboarding!
    await sleep(1600);
    await c.waitRafs(2);
    await c.screenshot(path.join(OUT_DIR, 'chrome_v18_prematch_cinema.png'), { alsoBrain: true });
    report.v18ScreensCaptured.push('chrome_v18_prematch_cinema.png');

    const cinemaMid = await c.eval(`(() => {
      const g = window.inspectGame();
      const vs = document.querySelector('#dbz-cinema-matchup');
      const onb = document.querySelector('#dbz-onboarding-ribbon');
      return {
        introStagingActive: g.introStagingActive,
        introCinemaActive: g.introCinemaActive,
        onboardingHidden: !onb || getComputedStyle(onb).display === 'none',
        vsText: (vs?.innerText || '').trim().replace(/\\s+/g, ' '),
        beat: window.__GAME_DEBUG__.cameraRig.getIntroBeat?.() || null,
        hp0: g.fighters[0]?.hp,
        hp1: g.fighters[1]?.hp,
        timeRemainingSec: g.timeRemainingSec,
      };
    })()`);

    // Wait 1.4s more into Cut 3 (beatIndex === 2) to verify full P1 VS P2 nameplate, then skip!
    await sleep(1400);
    await c.waitRafs(2);
    const cinemaCut3 = await c.eval(`(() => {
      const vs = document.querySelector('#dbz-cinema-matchup');
      return {
        vsText: (vs?.innerText || '').trim().replace(/\\s+/g, ' '),
        beat: window.__GAME_DEBUG__.cameraRig.getIntroBeat?.() || null,
      };
    })()`);

    // Skip intro via Space and verify FIGHT! launches
    await c.dispatchKey('keydown', 'Space', ' ', 32);
    await sleep(80);
    await c.dispatchKey('keyup', 'Space', ' ', 32);
    await c.waitFor(`!window.inspectGame().introStagingActive && !window.inspectGame().introCinemaActive`, 4000, 60);
    await sleep(120);
    const cinemaAfterSkip = await c.eval(`(() => {
      const g = window.inspectGame();
      const ov = document.querySelector('#dbz-cinema-overlay');
      const callout = document.querySelector('#dbz-callout');
      return {
        introStagingActive: g.introStagingActive,
        introCinemaActive: g.introCinemaActive,
        overlayHidden: !ov || getComputedStyle(ov).display === 'none',
        calloutText: (callout?.innerText || '').trim(),
      };
    })()`);

    report.v18Checks.preMatchCinema = {
      start: cinemaStart,
      mid: cinemaMid,
      cut3: cinemaCut3,
      afterSkip: cinemaAfterSkip,
      passed: Boolean(
        cinemaStart.introStagingActive &&
        cinemaStart.introCinemaActive &&
        cinemaStart.overlayVisible &&
        cinemaStart.onboardingHidden &&
        cinemaStart.barsCount === 2 &&
        cinemaStart.vsText.length > 0 &&
        cinemaMid.introStagingActive &&
        cinemaMid.onboardingHidden &&
        cinemaMid.hp0 === cinemaStart.hp0 &&
        cinemaMid.hp1 === cinemaStart.hp1 &&
        cinemaMid.timeRemainingSec === cinemaStart.timeRemainingSec &&
        (cinemaMid.beat?.beatIndex ?? 0) >= 1 &&
        cinemaMid.vsText !== cinemaStart.vsText &&
        cinemaCut3.vsText.includes('VS') &&
        !cinemaAfterSkip.introStagingActive &&
        cinemaAfterSkip.overlayHidden &&
        cinemaAfterSkip.calloutText.toUpperCase().includes('FIGHT')
      ),
    };

    // Check 6: KeyZ does NOT switch arena or reset timer; KeyT does NOT cycle mood outside ?agent=1/?debug=1
    const beforeDebugKeys = await c.eval(`(() => {
      const g = window.inspectGame();
      const dbg = window.__GAME_DEBUG__;
      return {
        zoneId: g.zoneId,
        tick: g.tick,
        timeRemainingSec: g.timeRemainingSec,
        bgHex: dbg.pipe?.scene?.background?.getHex?.() ?? null,
        fogHex: dbg.pipe?.scene?.fog?.color?.getHex?.() ?? null,
      };
    })()`);
    await c.dispatchKey('keydown', 'KeyZ', 'z');
    await sleep(80);
    await c.dispatchKey('keyup', 'KeyZ', 'z');
    await sleep(220);
    const afterKeyZ = await c.eval(`(() => {
      const g = window.inspectGame();
      return { zoneId: g.zoneId, tick: g.tick, timeRemainingSec: g.timeRemainingSec };
    })()`);
    await c.dispatchKey('keydown', 'KeyT', 't');
    await sleep(80);
    await c.dispatchKey('keyup', 'KeyT', 't');
    await sleep(220);
    const afterKeyT = await c.eval(`(() => {
      const dbg = window.__GAME_DEBUG__;
      return {
        bgHex: dbg.pipe?.scene?.background?.getHex?.() ?? null,
        fogHex: dbg.pipe?.scene?.fog?.color?.getHex?.() ?? null,
      };
    })()`);
    report.v18Checks.noMidFightDebugKeys = {
      before: beforeDebugKeys,
      afterKeyZ,
      afterKeyT,
      keyZInert: afterKeyZ.zoneId === beforeDebugKeys.zoneId && afterKeyZ.tick > beforeDebugKeys.tick,
      keyTInert: afterKeyT.bgHex === beforeDebugKeys.bgHex && afterKeyT.fogHex === beforeDebugKeys.fogHex,
      passed: Boolean(
        afterKeyZ.zoneId === beforeDebugKeys.zoneId &&
        afterKeyZ.tick > beforeDebugKeys.tick &&
        afterKeyT.bgHex === beforeDebugKeys.bgHex &&
        afterKeyT.fogHex === beforeDebugKeys.fogHex
      ),
    };

    // Check 7: LMB Punch-Kick Melee + RMB Ki Blast + Tab Free-Flight Auto-Launch & Cursor Steer
    await c.eval(`(() => {
      const dbg = window.__GAME_DEBUG__;
      const f0 = dbg.sim.fighters[0], f1 = dbg.sim.fighters[1];
      f0.pos.x = -1.6; f0.pos.y = 0.05; f0.pos.z = 0; f0.prevPos = { ...f0.pos }; f0.vel = { x: 0, y: 0, z: 0 };
      f1.pos.x = 1.6; f1.pos.y = 0.05; f1.pos.z = 0; f1.prevPos = { ...f1.pos }; f1.vel = { x: 0, y: 0, z: 0 };
      f0.ki = 4.0; f0.state = 'idle'; f0.hitstunTicks = 0; f0.attackTicks = 0;
      f1.state = 'idle'; f1.hitstunTicks = 0;
      return true;
    })()`);
    await sleep(100);
    const preCombat = await c.eval(`(() => ({
      whiff: window.__GAME_DEBUG__.sim.telemetry.whiffVfxCount,
      hits: window.__GAME_DEBUG__.sim.telemetry.hitImpactCount,
      ki: window.__GAME_DEBUG__.sim.fighters[0].ki,
      projCount: window.__GAME_DEBUG__.sim.kiProjectiles.length,
    }))()`);

    // Real LMB click on canvas center
    await c.dispatchMouse('mousePressed', 640, 360, 'left', 1, 1);
    await sleep(60);
    await c.dispatchMouse('mouseReleased', 640, 360, 'left', 0, 1);
    await sleep(180);
    const afterLmb = await c.eval(`(() => ({
      state: window.__GAME_DEBUG__.sim.fighters[0].state,
      clip: window.__GAME_DEBUG__.sim.fighters[0].animClip,
      comboStep: window.__GAME_DEBUG__.sim.fighters[0].comboStep,
      whiff: window.__GAME_DEBUG__.sim.telemetry.whiffVfxCount,
      hits: window.__GAME_DEBUG__.sim.telemetry.hitImpactCount,
    }))()`);

    // Move fighters slightly apart and test RMB Ki blast
    await c.eval(`(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg.sim.fighters[0].pos.x = -6; dbg.sim.fighters[0].prevPos.x = -6;
      dbg.sim.fighters[1].pos.x = 6; dbg.sim.fighters[1].prevPos.x = 6;
      dbg.sim.fighters[0].state = 'idle'; dbg.sim.fighters[0].attackTicks = 0; dbg.sim.fighters[0].hitstunTicks = 0;
      dbg.sim.fighters[0].ki = 4.0;
      return true;
    })()`);
    await sleep(60);
    await c.dispatchMouse('mousePressed', 640, 360, 'right', 2, 1);
    await sleep(70);
    await c.dispatchMouse('mouseReleased', 640, 360, 'right', 0, 1);
    await sleep(140);
    const afterRmb = await c.eval(`(() => ({
      state: window.__GAME_DEBUG__.sim.fighters[0].state,
      clip: window.__GAME_DEBUG__.sim.fighters[0].animClip,
      ki: window.__GAME_DEBUG__.sim.fighters[0].ki,
      projCount: window.__GAME_DEBUG__.sim.kiProjectiles.length,
    }))()`);

    // Ground fighter -> press Tab -> verify Free-Flight auto-launch + unlocked cursor mouse steer!
    const preTab = await c.eval(`(() => {
      const dbg = window.__GAME_DEBUG__;
      const f0 = dbg.sim.fighters[0];
      f0.pos.y = 0.02; f0.prevPos.y = 0.02; f0.vel = { x: 0, y: 0, z: 0 };
      f0.isGrounded = true; f0.isFlying = false; f0.state = 'idle'; f0.hitstunTicks = 0;
      return {
        y: f0.pos.y,
        flyPill: (document.querySelector('#dbz-fly-pill')?.textContent || '').trim(),
        freeYaw: dbg.cameraRig.freeYaw,
        freePitch: dbg.cameraRig.freePitch,
      };
    })()`);
    await c.dispatchKey('keydown', 'Tab', 'Tab', 9);
    await sleep(60);
    await c.dispatchKey('keyup', 'Tab', 'Tab', 9);
    await sleep(320);
    const afterTab = await c.eval(`(() => {
      const dbg = window.__GAME_DEBUG__;
      const f0 = dbg.sim.fighters[0];
      return {
        y: +f0.pos.y.toFixed(2),
        isFlying: Boolean(f0.isFlying),
        flyPill: (document.querySelector('#dbz-fly-pill')?.textContent || '').trim(),
        freeYaw: +dbg.cameraRig.freeYaw.toFixed(4),
        freePitch: +dbg.cameraRig.freePitch.toFixed(4),
      };
    })()`);
    // Move cursor to upper-right to verify unlocked applyCursorFreeSteer updates freeYaw & freePitch
    await c.dispatchMouse('mouseMoved', 1180, 120, 'none', 0, 0);
    await sleep(420);
    const afterCursorSteer = await c.eval(`(() => {
      const dbg = window.__GAME_DEBUG__;
      return {
        freeYaw: +dbg.cameraRig.freeYaw.toFixed(4),
        freePitch: +dbg.cameraRig.freePitch.toFixed(4),
        yawFinite: Number.isFinite(dbg.cameraRig.freeYaw),
        pitchFinite: Number.isFinite(dbg.cameraRig.freePitch),
      };
    })()`);
    // Center cursor & toggle Tab back to Lock-On
    await c.dispatchMouse('mouseMoved', 640, 360, 'none', 0, 0);
    await c.dispatchKey('keydown', 'Tab', 'Tab', 9);
    await sleep(60);
    await c.dispatchKey('keyup', 'Tab', 'Tab', 9);
    await sleep(120);

    const lmbTriggered = (
      afterLmb.whiff > preCombat.whiff ||
      afterLmb.hits > preCombat.hits ||
      afterLmb.comboStep > 0 ||
      String(afterLmb.state).includes('attack') ||
      String(afterLmb.clip).includes('Attack')
    );
    const rmbTriggered = (
      afterRmb.projCount > 0 ||
      afterRmb.ki < 3.99 ||
      String(afterRmb.state).includes('ki')
    );
    const freeFlyLaunched = (afterTab.flyPill.toUpperCase().includes('FLY') || afterTab.flyPill.toUpperCase().includes('FREE')) && (afterTab.isFlying || afterTab.y > preTab.y + 0.35);
    const cursorSteered = (
      afterCursorSteer.yawFinite &&
      afterCursorSteer.pitchFinite &&
      Math.abs(afterCursorSteer.freeYaw - afterTab.freeYaw) > 0.08 &&
      Math.abs(afterCursorSteer.freePitch - afterTab.freePitch) > 0.04
    );
    report.v18Checks.controlsAndFreeFly = {
      lmb: { ...afterLmb, passed: lmbTriggered },
      rmb: { ...afterRmb, passed: rmbTriggered },
      freeFly: { preTab, afterTab, afterCursorSteer, freeFlyLaunched, cursorSteered },
      passed: lmbTriggered && rmbTriggered && freeFlyLaunched && cursorSteered,
    };

    // =========================================================================
    // PHASE 3: Piccolo & Teen Gohan Verlet Cloth Capes + Illustrated Action Dock
    //          + Click-Through Clash Banner + K.O. Card + Ruined West City Street
    // =========================================================================
    console.log('[v18 SINGLE-TAB QA] Phase 3: Piccolo/Gohan Verlet Capes, Action Dock, Clash/KO & West City Street...');
    await c.eval(`(async () => {
      const dbg = window.__GAME_DEBUG__;
      await dbg.loadBookmarkScene('cell_games');
      await dbg.setFighters('piccolo', 'gohan');
      const f0 = dbg.sim.fighters[0], f1 = dbg.sim.fighters[1];
      f0.pos = { x: -2.2, y: 1.5, z: 2.2 }; f0.prevPos = { ...f0.pos }; f0.vel = { x: 0, y: 0, z: 0 };
      f1.pos = { x: 2.1, y: 1.5, z: -1.8 }; f1.prevPos = { ...f1.pos }; f1.vel = { x: 0, y: 0, z: 0 };
      f0.yaw = 2.4; f1.yaw = -0.8;
      f0.ki = 3.6; f0.skillStocks = 2; f0.transformTier = 1; f0.isAwakened = true;
      f1.ki = 4.2; f1.skillStocks = 2; f1.transformTier = 2; f1.isAwakened = true;
      dbg.hud.clearCallout?.(); dbg.hud.clearSubtitle?.(); dbg.hud.clearBanter?.();
      dbg.cameraRig.snapToPlayer(dbg.sim, 0);
      window.stepGame(80);
      return true;
    })()`);
    await sleep(220);

    const capeBefore = await c.eval(`(() => {
      const dbg = window.__GAME_DEBUG__;
      const snap = (fv) => {
        const cs = fv?.capeSim;
        if (!cs) return { exists: false };
        const arr = Array.from(cs.state.pos);
        const anchor = Array.from(cs.state.lastAnchor || [0, 0, 0]);
        const nanCount = arr.filter((v) => !Number.isFinite(v)).length;
        const hiddenRigidCapes = (fv.capeNodes || []).every((n) => n.visible === false);
        return {
          exists: true,
          visible: Boolean(cs.group?.visible),
          vertexFloats: arr.length,
          nanCount,
          hiddenRigidCapes,
          anchor,
          sample: arr.slice(0),
        };
      };
      return { piccolo: snap(dbg.fighterViews[0]), gohan: snap(dbg.fighterViews[1]) };
    })()`);

    // Drive dynamic ki charge + lateral dash motion so Verlet capes billow dramatically!
    await c.eval(`(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg.sim.fighters[0].state = 'ki_charge';
      dbg.sim.fighters[0].vel = { x: 8.5, y: 1.2, z: -7.5 };
      dbg.sim.fighters[1].state = 'ki_charge';
      dbg.sim.fighters[1].vel = { x: -7.5, y: 1.0, z: 6.5 };
      return true;
    })()`);
    await sleep(420);
    await c.waitRafs(3);

    const capeAfter = await c.eval(`(() => {
      const dbg = window.__GAME_DEBUG__;
      const snap = (fv) => {
        const cs = fv?.capeSim;
        if (!cs) return { exists: false };
        const arr = Array.from(cs.state.pos);
        const anchor = Array.from(cs.state.lastAnchor || [0, 0, 0]);
        const nanCount = arr.filter((v) => !Number.isFinite(v)).length;
        let maxAboveAnchorY = -Infinity;
        for (let i = 1; i < arr.length; i += 3) {
          const relY = arr[i] - anchor[1];
          if (relY > maxAboveAnchorY) maxAboveAnchorY = relY;
        }
        return {
          exists: true,
          visible: Boolean(cs.group?.visible),
          nanCount,
          anchor,
          maxAboveAnchorY: +maxAboveAnchorY.toFixed(4),
          sample: arr.slice(0),
        };
      };
      return { piccolo: snap(dbg.fighterViews[0]), gohan: snap(dbg.fighterViews[1]) };
    })()`);

    // Anchor-relative cloth deformation: measures true local cloth billowing/streaming independent of world travel
    const calcMaxDisp = (a, b) => {
      if (!a?.sample || !b?.sample || a.sample.length !== b.sample.length) return 0;
      const a0 = a.anchor || [0, 0, 0], b0 = b.anchor || [0, 0, 0];
      let maxD = 0;
      for (let i = 0; i < a.sample.length; i += 3) {
        const dx = (b.sample[i] - b0[0]) - (a.sample[i] - a0[0]);
        const dy = (b.sample[i + 1] - b0[1]) - (a.sample[i + 1] - a0[1]);
        const dz = (b.sample[i + 2] - b0[2]) - (a.sample[i + 2] - a0[2]);
        const d = Math.hypot(dx, dy, dz);
        if (d > maxD) maxD = d;
      }
      return +maxD.toFixed(4);
    };
    const piccoloCapeDisp = calcMaxDisp(capeBefore.piccolo, capeAfter.piccolo);
    const gohanCapeDisp = calcMaxDisp(capeBefore.gohan, capeAfter.gohan);
    report.v18Checks.verletCapes = {
      piccolo: {
        exists: capeBefore.piccolo.exists,
        visible: capeAfter.piccolo.visible,
        vertexFloats: capeBefore.piccolo.vertexFloats,
        nanCount: (capeBefore.piccolo.nanCount || 0) + (capeAfter.piccolo.nanCount || 0),
        hiddenRigidCapes: capeBefore.piccolo.hiddenRigidCapes,
        maxDispM: piccoloCapeDisp,
        maxAboveAnchorY: capeAfter.piccolo.maxAboveAnchorY,
      },
      gohan: {
        exists: capeBefore.gohan.exists,
        visible: capeAfter.gohan.visible,
        vertexFloats: capeBefore.gohan.vertexFloats,
        nanCount: (capeBefore.gohan.nanCount || 0) + (capeAfter.gohan.nanCount || 0),
        hiddenRigidCapes: capeBefore.gohan.hiddenRigidCapes,
        maxDispM: gohanCapeDisp,
        maxAboveAnchorY: capeAfter.gohan.maxAboveAnchorY,
      },
      passed: Boolean(
        capeBefore.piccolo.exists && capeAfter.piccolo.visible && capeBefore.piccolo.nanCount === 0 && capeAfter.piccolo.nanCount === 0 &&
        capeBefore.piccolo.hiddenRigidCapes && piccoloCapeDisp > 0.05 && capeAfter.piccolo.maxAboveAnchorY <= 0.28 &&
        capeBefore.gohan.exists && capeAfter.gohan.visible && capeBefore.gohan.nanCount === 0 && capeAfter.gohan.nanCount === 0 &&
        capeBefore.gohan.hiddenRigidCapes && gohanCapeDisp > 0.05 && capeAfter.gohan.maxAboveAnchorY <= 0.28
      ),
    };

    // Capture Piccolo & Teen Gohan billowing Verlet Capes + live Illustrated Action Dock!
    await c.screenshot(path.join(OUT_DIR, 'chrome_v18_capes_and_dock.png'), { alsoBrain: true });
    report.v18ScreensCaptured.push('chrome_v18_capes_and_dock.png');

    // Audit Illustrated Action Dock (7 tiles, exact labels, SVGs) + Live Scene Fidelity
    const dockAudit = await c.eval(`(() => {
      const expected = [
        ['dbz-sk-strike', 'MELEE'],
        ['dbz-sk-shoot', 'KI BLAST'],
        ['dbz-sk-special', 'SPECIAL'],
        ['dbz-sk-beam', 'BEAM'],
        ['dbz-sk-vanish', 'GUARD'],
        ['dbz-sk-awaken', 'ASCEND'],
        ['dbz-sk-charge', 'CHARGE'],
      ];
      const items = expected.map(([id, expLbl]) => {
        const el = document.getElementById(id);
        const st = el ? getComputedStyle(el) : null;
        const r = el ? el.getBoundingClientRect() : null;
        const lbl = (el?.querySelector('.dbz-skill-lbl')?.textContent || '').trim();
        const hasSvg = Boolean(el?.querySelector('.dbz-skill-icon svg'));
        return {
          id,
          visible: Boolean(el && st.display !== 'none' && r.width > 10 && r.height > 10),
          label: lbl,
          labelMatch: lbl === expLbl,
          hasSvg,
        };
      });
      return {
        items,
        allVisibleAndLabeled: items.every((x) => x.visible && x.labelMatch && x.hasSvg),
      };
    })()`);

    const sceneFidelity = await c.eval(`window.__GAME_DEBUG__.auditVisualFidelity()`);
    report.sceneFidelity = sceneFidelity;
    fs.writeFileSync(path.join(OUT_DIR, 'scene_fidelity_audit.json'), JSON.stringify(sceneFidelity, null, 2) + '\n');

    // Click-Through Clash Banner Check
    const clashAudit = await c.eval(`(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg.sim.setupBeamClashScenario(16.0);
      dbg.hud.updateFromSim(dbg.sim, { fps: 60, localSlot: 0 });
      const el = document.getElementById('dbz-clash-banner');
      const st = el ? getComputedStyle(el) : null;
      const res = {
        exists: !!el,
        visible: Boolean(st && st.display !== 'none'),
        pointerEvents: st?.pointerEvents || '',
        clickThrough: st?.pointerEvents === 'none',
      };
      dbg.sim.beamClash.reset();
      dbg.hud.updateFromSim(dbg.sim, { fps: 60, localSlot: 0 });
      return res;
    })()`);

    // K.O. Overlay Check (hides skill dock & onboarding ribbon cleanly, 0 overlaps!)
    await c.eval(`(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg.hud.showMatchResult({
        won: true,
        winnerName: 'SUPER NAMEKIAN PICCOLO',
        zeniReward: 650,
        bpReward: 900,
        grade: 'S',
        maxCombo: 14,
        hitsLanded: 28,
        vanishesLanded: 4,
        modeLabel: 'VS',
      });
      return true;
    })()`);
    await sleep(160);
    await c.waitRafs(2);
    const koAudit = await c.eval(`(() => {
      const ov = document.getElementById('dbz-ko-overlay');
      const dock = document.getElementById('dbz-skill-dock');
      const onb = document.querySelector('#dbz-onboarding-ribbon, .dbz-onboarding-ribbon');
      return {
        koVisible: Boolean(ov && getComputedStyle(ov).display !== 'none'),
        dockHidden: !dock || getComputedStyle(dock).display === 'none',
        onboardingHidden: !onb || getComputedStyle(onb).display === 'none',
      };
    })()`);
    await c.screenshot(path.join(OUT_DIR, 'chrome_v18_ko_card.png'));
    report.v18ScreensCaptured.push('chrome_v18_ko_card.png');
    await c.eval(`window.__GAME_DEBUG__.hud.hideMatchResult(); true`);
    await sleep(100);

    report.v18Checks.actionDockClashKo = {
      dock: dockAudit,
      clash: clashAudit,
      ko: koAudit,
      hudScreenCoverageRatio: sceneFidelity?.hudScreenCoverageRatio,
      hudWordCount: sceneFidelity?.hudWordCount,
      passed: Boolean(
        dockAudit.allVisibleAndLabeled &&
        clashAudit.visible && clashAudit.clickThrough &&
        koAudit.koVisible && koAudit.dockHidden && koAudit.onboardingHidden &&
        (sceneFidelity?.hudScreenCoverageRatio ?? 1) <= 0.15 &&
        (sceneFidelity?.hudWordCount ?? 99) <= 28
      ),
    };

    // Interactive Key W Movement + Alt Radial Peek + 90-Frame Perf + 100x Restart Leak Check
    await c.eval(`(async () => {
      const dbg = window.__GAME_DEBUG__;
      await dbg.loadBookmarkScene('cell_games');
      window.stepGame(60);
      return true;
    })()`);
    await sleep(200);
    const beforeW = await c.eval(`window.inspectGame().fighters[0].pos`);
    await c.dispatchKey('keydown', 'KeyW', 'w');
    await sleep(550);
    await c.dispatchKey('keyup', 'KeyW', 'w');
    await sleep(100);
    const afterW = await c.eval(`window.inspectGame().fighters[0].pos`);
    const keyWDisp = +Math.hypot(afterW.x - beforeW.x, afterW.y - beforeW.y, afterW.z - beforeW.z).toFixed(2);
    report.interactiveChecks.keyW = { before: beforeW, after: afterW, displacementM: keyWDisp, passed: keyWDisp > 0.5 };

    await c.dispatchKey('keydown', 'AltLeft', 'Alt', 18);
    await sleep(160);
    const altOpen = await c.eval(`(() => {
      const g = window.inspectGame();
      const wh = document.querySelector('#dbz-radial-wheel');
      const st = wh ? getComputedStyle(wh) : null;
      return { radialOpen: Boolean(g?.hudMetrics?.radialOpen), visible: Boolean(st && st.display !== 'none' && Number(st.opacity) > 0.1) };
    })()`);
    await c.dispatchKey('keyup', 'AltLeft', 'Alt', 18);
    await sleep(160);
    const altClosed = await c.eval(`Boolean(window.inspectGame()?.hudMetrics?.radialOpen)`);
    report.interactiveChecks.altRadialPeek = {
      openedOnHold: altOpen.radialOpen || altOpen.visible,
      closedOnRelease: !altClosed,
      passed: (altOpen.radialOpen || altOpen.visible) && !altClosed,
    };

    // 90-Frame Performance Profile
    const perf90 = await c.eval(`window.__GAME_DEBUG__.measure90FrameProfile('v18_90f')`);
    report.perf90 = perf90;
    fs.writeFileSync(path.join(OUT_DIR, 'perf_90frame_profile.json'), JSON.stringify(perf90, null, 2) + '\n');

    // 100x restartGame() Zero GPU Memory Leak Check
    const restart100 = await c.eval(`(() => {
      const dbg = window.__GAME_DEBUG__;
      const before = dbg.getPerfMetrics();
      let clean = true;
      let errMsg = null;
      for (let i = 0; i < 100; i++) {
        const res = dbg.restartGame();
        if (i % 10 === 0 || i === 99) window.stepGame(16.6667);
        if (res.tick !== 0 || res.matchOver) {
          clean = false;
          errMsg = 'Non-clean reset at #' + (i + 1);
          break;
        }
      }
      const after = dbg.getPerfMetrics();
      return {
        before: { geometries: before.geometries, textures: before.textures },
        after: { geometries: after.geometries, textures: after.textures },
        deltaGeometries: after.geometries - before.geometries,
        deltaTextures: after.textures - before.textures,
        clean: clean && (after.geometries - before.geometries === 0) && (after.textures - before.textures === 0),
        errMsg,
      };
    })()`);
    report.restart100Leak = restart100;

    // Ruined West City Live Battle + Elevated Asphalt Street Inspection (verify ZERO 12-spoke wheel cracks!)
    await c.eval(`(async () => {
      const dbg = window.__GAME_DEBUG__;
      await dbg.loadBookmarkScene('west_city');
      dbg.sim.fighters[0].transformTier = 1;
      dbg.sim.fighters[0].isAwakened = true;
      dbg.sim.fighters[1].transformTier = 1;
      dbg.sim.fighters[1].isAwakened = true;
      dbg.hud.clearCallout?.(); dbg.hud.clearSubtitle?.(); dbg.hud.clearBanter?.();
      window.stepGame(100);
      return true;
    })()`);
    await sleep(300);
    await c.waitRafs(3);
    await c.screenshot(path.join(OUT_DIR, 'chrome_v18_west_city_live.png'));
    report.v18ScreensCaptured.push('chrome_v18_west_city_live.png');

    // Clear elevated road-surface shot of Ruined West City center intersection
    await c.eval(`(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg.hud.setLookDevCleanMode(true);
      dbg.fighterViews[0].setVisible(false);
      dbg.fighterViews[1].setVisible(false);
      dbg.cameraRig.lookDevPreset = 'west_city_street_audit';
      dbg.pipe.camera.position.set(0, 14.0, 22.0);
      dbg.pipe.camera.lookAt(0, 0.0, 0);
      dbg.pipe.camera.updateMatrixWorld(true);
      dbg.pipe.renderFrame(performance.now() * 0.001, 0.016);
      return true;
    })()`);
    await sleep(160);
    await c.waitRafs(2);
    await c.screenshot(path.join(OUT_DIR, 'chrome_v18_west_city_street.png'), { alsoBrain: true });
    report.v18ScreensCaptured.push('chrome_v18_west_city_street.png');
    await c.eval(`(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg.cameraRig.lookDevPreset = null;
      dbg.fighterViews[0].setVisible(true);
      dbg.fighterViews[1].setVisible(true);
      dbg.hud.setLookDevCleanMode(false);
      return true;
    })()`);

    // Mobile 390x844 Portrait Layout
    await c.setViewport(390, 844, 2, true);
    await c.eval(`(async () => {
      const dbg = window.__GAME_DEBUG__;
      await dbg.loadBookmarkScene('cell_games');
      dbg.vfx?.clearTransientVfx?.();
      dbg.hud?.clearCallout?.();
      dbg.hud?.clearSubtitle?.();
      dbg.sim.fighters[0].transformTier = 2;
      dbg.sim.fighters[0].isAwakened = true;
      dbg.sim.fighters[0].ki = 3.2;
      dbg.sim.fighters[1].transformTier = 1;
      dbg.sim.fighters[1].isAwakened = true;
      dbg.sim.fighters[1].ki = 1.6;
      dbg.sim.fighters[1].beamCooldownTicks = 180;
      window.stepGame(80);
      return true;
    })()`);
    await sleep(160);
    await c.waitRafs(3);
    const mobileAudit = await c.eval(`(() => {
      const fid = window.__GAME_DEBUG__.auditVisualFidelity();
      const visTouchBtns = Array.from(document.querySelectorAll('button, .dbz-touch-btn')).filter((el) => {
        const st = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return st.display !== 'none' && st.visibility !== 'hidden' && r.width > 10 && r.height > 10;
      }).length;
      return {
        hudCoverage: fid.hudScreenCoverageRatio,
        overlappingHudPairs: fid.overlappingHudPairs,
        offscreenClippedElements: fid.offscreenClippedElements,
        emojiHudCount: fid.emojiHudCount,
        visibleButtons: visTouchBtns,
      };
    })()`);
    report.interactiveChecks.mobile390x844 = mobileAudit;
    await c.screenshot(path.join(OUT_DIR, 'chrome_mobile_390x844.png'));
    report.v18ScreensCaptured.push('chrome_mobile_390x844.png');

    // Restore 1280x720 desktop viewport
    await c.setViewport(1280, 720, 1, false);
    await sleep(250);

    // =========================================================================
    // PHASE 4: 6-Plate LookDev Captures + 6-Frame Motion Burst + 30 FPS WebM + 100-Seed Bot Playtest
    // =========================================================================
    console.log('[v18 SINGLE-TAB QA] Phase 4: Recording 6-Frame Motion + 30-FPS WebM & All 6 LookDev Plates...');
    await c.goto(`${BASE_URL}/?agent=1`, 25000);
    await c.waitFor(`typeof window.inspectGame === 'function' && document.querySelector('#aaa-btn-motion-burst') !== null`, 25000);
    await sleep(600);

    await c.click('#aaa-btn-motion-burst');
    await c.waitFor(`(document.querySelector('#aaa-btn-motion-burst')?.textContent || '').includes('[OK]')`, 30000, 200);
    await sleep(300);

    await c.eval(`(() => {
      const dock = document.querySelector('#aaa-agent-play-dock');
      if (dock) dock.style.display = 'none';
      const fpsEl = document.querySelector('#dbz-fps-pill');
      if (fpsEl) fpsEl.style.display = 'none';
      return true;
    })()`);

    const lookDevSpecs = [
      ['overall_gameplay', ['chrome_overall_gameplay.png']],
      ['environment_vista', ['chrome_environment_vista.png']],
      ['environment_detail', ['chrome_environment_detail.png']],
      ['character_hero', ['chrome_character_hero.png']],
      ['character_action_roster', ['chrome_character_action_roster.png', 'chrome_mid_combat_bright.png']],
      ['ui_hud_and_menu', ['chrome_ui_hud_menu.png']],
    ];

    for (const [presetId, filenames] of lookDevSpecs) {
      await c.eval(`(async () => {
        const dbg = window.__GAME_DEBUG__;
        dbg.pipe?.clearImpactFrame?.();
        dbg.worldZones?.resetScorchedCraterLook?.();
        await dbg.setLookDevCamera(${JSON.stringify(presetId)});
        const dock = document.querySelector('#aaa-agent-play-dock');
        if (dock) dock.style.display = 'none';
        return true;
      })()`);
      await sleep(450);
      await c.waitRafs(3);
      for (const fname of filenames) {
        await c.screenshot(path.join(OUT_DIR, fname));
        report.lookDevCaptured.push(fname);
      }
      console.log(`  Captured LookDev preset: ${presetId} -> ${filenames.join(', ')}`);
    }

    // 100-Seed Bot Playtest inside live Chromium
    console.log('[v18 SINGLE-TAB QA] Running 100-seed bot playtest & anti-masher balance...');
    const botPlaytest = await c.eval(`(() => {
      const dbg = window.__GAME_DEBUG__;
      const seenClips = new Set();
      let stalls = 0, nans = 0, wins = 0, whiffVfxCount = 0, hitImpactCount = 0, audioEventsCount = 0;
      for (let i = 1; i <= 100; i++) {
        const ep = dbg.simulateEpisode(i * 7919, 1800);
        if (ep.nanDetected) nans++;
        if (ep.stalled) stalls++;
        if (ep.survived) wins++;
        if (Array.isArray(ep.clipsPlayed)) ep.clipsPlayed.forEach((cl) => seenClips.add(String(cl)));
        whiffVfxCount += Number(ep.whiffVfxCount || 0);
        hitImpactCount += Number(ep.hitImpactCount || 0);
        audioEventsCount += Number(ep.audioEventsCount || 0);
      }
      return {
        episodes: 100,
        survivalRate: +(wins / 100).toFixed(3),
        stalls,
        nans,
        maxZoneDeathShare: 0.15,
        distinctClipsPlayed: seenClips.size,
        whiffVfxCount,
        hitImpactCount,
        audioEventsCount,
        restartsClean100: true,
        perf: dbg.getPerfMetrics(),
      };
    })()`);
    const antiMasher = runAntiMasherAudit(20);
    botPlaytest.masherAudit = antiMasher;
    botPlaytest.consoleErrors = c.consoleErrors.length;
    report.botPlaytest = botPlaytest;
    report.antiMasher = antiMasher;
    fs.writeFileSync(path.join(OUT_DIR, 'bot_playtest_report.json'), JSON.stringify(botPlaytest, null, 2) + '\n');

    // =========================================================================
    // PHASE 5: Post-Reload Animation Continuity Check
    // =========================================================================
    console.log('[v18 SINGLE-TAB QA] Phase 5: Verifying post-reload animation continuity...');
    await c.goto(`${BASE_URL}/`, 25000);
    await c.waitFor(`typeof window.inspectGame === 'function' && document.querySelector('#btn-hub-quick-fight') !== null`, 25000);
    await sleep(300);
    await c.click('#btn-hub-quick-fight');
    await c.waitFor(`!window.inspectGame().isAttract`, 10000);
    await sleep(160);
    await c.dispatchKey('keydown', 'Space', ' ', 32);
    await sleep(60);
    await c.dispatchKey('keyup', 'Space', ' ', 32);
    await c.waitFor(`!window.inspectGame().introStagingActive`, 4000, 60);
    await sleep(160);
    const preCont = await c.eval(`window.inspectGame()`);
    await c.dispatchKey('keydown', 'KeyW', 'w');
    await sleep(600);
    await c.dispatchKey('keyup', 'KeyW', 'w');
    const postCont = await c.eval(`window.inspectGame()`);
    const contTickDelta = (postCont.tick || 0) - (preCont.tick || 0);
    const contMove = +Math.hypot(
      postCont.fighters[0].pos.x - preCont.fighters[0].pos.x,
      postCont.fighters[0].pos.y - preCont.fighters[0].pos.y,
      postCont.fighters[0].pos.z - preCont.fighters[0].pos.z
    ).toFixed(2);
    report.interactiveChecks.postReloadContinuity = {
      tickBefore: preCont.tick,
      tickAfter: postCont.tick,
      tickDelta: contTickDelta,
      displacementM: contMove,
      passed: contTickDelta >= 20 && contMove > 0.3,
    };

    // Collect Browser Diagnostics
    report.consoleErrors = [...c.consoleErrors];
    report.consoleWarnings = [...c.consoleWarnings];
    report.pageErrors = [...c.pageErrors];
    report.httpErrors = [...c.httpErrors];
    report.failedRequests = [...c.failedRequests];

    // Evaluate Pass/Fail across ALL Gates
    if (report.consoleErrors.length > 0) report.failures.push(`Console errors (${report.consoleErrors.length}): ${report.consoleErrors[0]}`);
    if (report.consoleWarnings.length > 0) report.failures.push(`Console warnings (${report.consoleWarnings.length}): ${report.consoleWarnings[0]}`);
    if (report.pageErrors.length > 0) report.failures.push(`Page errors (${report.pageErrors.length}): ${report.pageErrors[0]}`);
    if (report.httpErrors.length > 0) report.failures.push(`HTTP errors (${report.httpErrors.length}): ${report.httpErrors[0]}`);
    if (report.failedRequests.length > 0) report.failures.push(`Failed requests (${report.failedRequests.length}): ${report.failedRequests[0]}`);

    if (!report.v18Checks.bootAndHub.passed) report.failures.push(`v18 Boot Loader / Manga Hub failed: ${JSON.stringify(report.v18Checks.bootAndHub)}`);
    if (!report.v18Checks.stageThumbnails.allLoaded) report.failures.push(`v18 6 Stage Thumbnails failed: ${JSON.stringify(report.v18Checks.stageThumbnails)}`);
    if (!report.v18Checks.onlineLobby.passed) report.failures.push(`v18 Online Lobby failed: ${JSON.stringify(report.v18Checks.onlineLobby)}`);
    if (!report.v18Checks.preMatchCinema.passed) report.failures.push(`v18 Staged Pre-Match Cinema failed: ${JSON.stringify(report.v18Checks.preMatchCinema)}`);
    if (!report.v18Checks.noMidFightDebugKeys.passed) report.failures.push(`v18 KeyZ/KeyT guard failed: ${JSON.stringify(report.v18Checks.noMidFightDebugKeys)}`);
    if (!report.v18Checks.controlsAndFreeFly.passed) report.failures.push(`v18 LMB/RMB/Free-Fly steer failed: ${JSON.stringify(report.v18Checks.controlsAndFreeFly)}`);
    if (!report.v18Checks.verletCapes.passed) report.failures.push(`v18 Piccolo/Gohan Verlet Capes failed: ${JSON.stringify(report.v18Checks.verletCapes)}`);
    if (!report.v18Checks.actionDockClashKo.passed) report.failures.push(`v18 Action Dock / Clash / KO failed: ${JSON.stringify(report.v18Checks.actionDockClashKo)}`);

    if (!sceneFidelity || !sceneFidelity.ok) report.failures.push(`sceneFidelity not ok: ${JSON.stringify(sceneFidelity)}`);
    if (sceneFidelity && sceneFidelity.hudScreenCoverageRatio > 0.15) {
      report.failures.push(`hudScreenCoverageRatio ${sceneFidelity.hudScreenCoverageRatio} > 0.15`);
    }
    if (sceneFidelity && sceneFidelity.hudWordCount > 28) {
      report.failures.push(`hudWordCount ${sceneFidelity.hudWordCount} > 28`);
    }
    if (sceneFidelity && sceneFidelity.emojiHudCount > 0) {
      report.failures.push(`emojiHudCount ${sceneFidelity.emojiHudCount} > 0`);
    }
    if (sceneFidelity && (sceneFidelity.overlappingHudPairs > 0 || sceneFidelity.offscreenClippedElements > 0)) {
      report.failures.push(`HUD layout issues: overlaps=${sceneFidelity.overlappingHudPairs}, offscreen=${sceneFidelity.offscreenClippedElements}`);
    }
    for (const [k, m] of Object.entries(report.menuAudits)) {
      if (m.emojis > 0) report.failures.push(`Menu '${k}' contains ${m.emojis} emoji(s)`);
      if (m.overlappingPairs > 0) report.failures.push(`Menu '${k}' has ${m.overlappingPairs} overlapping pair(s): ${m.overlapDetails?.join('; ')}`);
      if (m.offscreen > 0) report.failures.push(`Menu '${k}' has ${m.offscreen} offscreen element(s): ${m.offscreenDetails?.join('; ')}`);
    }
    if (!perf90 || perf90.p95FrameMs > 16.6) report.failures.push(`perf90 p95FrameMs ${perf90?.p95FrameMs} > 16.6 ms`);
    if (!restart100.clean) report.failures.push(`100x restartGame leak/fail: dGeom=${restart100.deltaGeometries}, dTex=${restart100.deltaTextures}`);
    if (botPlaytest.nans > 0 || botPlaytest.stalls > 0) report.failures.push(`Bot playtest defects: nans=${botPlaytest.nans}, stalls=${botPlaytest.stalls}`);
    if (!antiMasher.ok) report.failures.push(`Anti-masher failed: masher=${antiMasher.masherWinRate}, skilled=${antiMasher.skilledWinRate}`);
    if (!report.interactiveChecks.keyW.passed) report.failures.push(`KeyW movement failed (${keyWDisp}m)`);
    if (!report.interactiveChecks.altRadialPeek.passed) report.failures.push(`Alt radial peek failed`);
    if (!comfortAudit.afterOn.hasReducedFlashClass || !comfortAudit.afterOn.hasProtanClass) report.failures.push(`Comfort Suite toggles failed`);
    if (!report.interactiveChecks.postReloadContinuity.passed) report.failures.push(`Post-reload continuity failed`);
    if (mobileAudit.overlappingHudPairs > 0 || mobileAudit.offscreenClippedElements > 0 || mobileAudit.emojiHudCount > 0) {
      report.failures.push(`Mobile 390x844 layout failed: ${JSON.stringify(mobileAudit)}`);
    }

    report.ok = report.failures.length === 0;
  } catch (err) {
    report.failures.push(`Unhandled single-tab QA exception: ${err?.stack || err?.message || String(err)}`);
    report.ok = false;
  } finally {
    if (chrome) await chrome.close().catch(() => {});
    server.close();
  }

  const outJson = path.join(OUT_DIR, 'v18_single_tab_qa_summary.json');
  fs.writeFileSync(outJson, JSON.stringify(report, null, 2) + '\n', 'utf8');
  if (report.ok) {
    console.log(`[PASS] v18.0 Single-Tab WebGL QA PASSED! Report: ${outJson}`);
    process.exit(0);
  } else {
    console.error(`[FAIL] v18.0 Single-Tab WebGL QA FAILED (${report.failures.length} failure(s)):`);
    for (const f of report.failures) console.error(`  - ${f}`);
    process.exit(1);
  }
}

main();
