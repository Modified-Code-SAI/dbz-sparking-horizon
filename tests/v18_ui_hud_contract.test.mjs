/**
 * Dragon Ball Z: Sparking Horizon (v18.0) — UI, Manga Hub, Online Lobby & Illustrated Action Dock Contract Suite.
 * Pure Node headless tests verifying:
 *  - Instant 0ms manga boot loader & Google Fonts preconnect in index.html
 *  - Loading screen state machine & <= 220-line budget (`src/ui/loadingScreen.mjs`)
 *  - Dedicated Online & Co-Op Lobby transport badges, local-only warning, open rooms & <= 340-line budget (`src/ui/onlineLobbyUi.mjs`)
 *  - 6 crisp 320x180 stage preview thumbnails (`assets/ui/stage_*.png`)
 *  - Illustrated 7-slot Action Dock SVG icons, labels, RMB shoot readiness, Tier-2 Ascend readiness,
 *    radialPeek glyph, [B] Revenge Counter sync, K.O. overlap hiding, clash click-through & Pre-Match Cinema
 *  - 3v3 Squad selection clarity, PICK P2 in Training, Voice Chatter selector & STRICT ZERO EMOJIS across src/ui & index.html
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { createLoadingScreenController, createLoadingScreen } from '../src/ui/loadingScreen.mjs';
import { formatOnlineTransportBadge, normalizeOpenRooms } from '../src/ui/onlineLobbyUi.mjs';
import { STAGE_THUMB_PATHS, ZONE_UI_META, MANGA_PRIMARY_MODES, MANGA_UTILITY_MODES } from '../src/ui/mangaHubMenu.mjs';
import { updateSquadSelection } from '../src/ui/fighterSelectStage.mjs';
import { ACTION_DOCK_DEFS, ACTION_DOCK_SVGS, evaluateSkillDockReadiness, loadAudioSettings } from '../src/ui/dbzHud.mjs';
import { VOICE_CHATTER_OPTIONS } from '../src/ui/settingsBlade.mjs';

const EMOJI_RE = /\p{Extended_Pictographic}/gu;
const ROOT = process.cwd();

function readPngDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  // PNG magic header: 89 50 4E 47 0D 0A 1A 0A
  assert.equal(buf[0], 0x89);
  assert.equal(buf[1], 0x50);
  assert.equal(buf[2], 0x4e);
  assert.equal(buf[3], 0x47);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

test('V18-UI-01. Instant 0ms manga boot loader & Google Fonts preconnect in index.html', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(html.includes('rel="preconnect" href="https://fonts.googleapis.com"'), 'Must preconnect fonts.googleapis.com');
  assert.ok(html.includes('rel="preconnect" href="https://fonts.gstatic.com"'), 'Must preconnect fonts.gstatic.com');
  assert.ok(html.includes('Russo+One') && html.includes('Chakra+Petch'), 'Must load Russo One & Chakra Petch in <head>');
  assert.ok(html.includes('id="dbz-boot-loader"'), 'Must embed instant 0ms #dbz-boot-loader');
  assert.ok(html.includes('id="dbz-boot-bar-fill"'), 'Must embed diagonal progress bar fill');
  assert.ok(html.includes('id="dbz-boot-label"'), 'Must embed progress stage label');
  assert.ok(html.includes('id="dbz-battle-transition"'), 'Must embed battle transition overlay');
  assert.ok(html.includes('<svg') && html.includes('#dc2626'), 'Must embed 4-star Dragon Ball SVG emblem');
  assert.equal(EMOJI_RE.test(html), false, 'index.html must contain ZERO Unicode emojis');
});

test('V18-UI-02. loadingScreen.mjs state controller, clamping, wipe lifecycle & <= 220 line budget', async () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/ui/loadingScreen.mjs'), 'utf8');
  const lines = src.split(/\r?\n/).length;
  assert.ok(lines <= 220, `loadingScreen.mjs exceeded 220 line cap: ${lines}`);

  const ctrl = createLoadingScreenController();
  assert.equal(ctrl.getState().visible, true);
  assert.equal(ctrl.getState().hidden, false);

  const p1 = ctrl.setProgress(48.6, 'LOADING CELL GAMES RING...');
  assert.equal(p1.progressPct, 49);
  assert.equal(p1.label, 'LOADING CELL GAMES RING...');

  // Clamping & emoji stripping
  const pClamp = ctrl.setProgress(999, 'READY');
  assert.equal(pClamp.progressPct, 100);
  assert.equal(ctrl.setProgress(-20).progressPct, 0);

  // Wipe lifecycle
  const wiping = ctrl.beginHideWipe();
  assert.equal(wiping.wiping, true);
  assert.equal(wiping.progressPct, 100);
  const done = ctrl.completeHide();
  assert.equal(done.hidden, true);
  assert.equal(done.visible, false);

  // Battle transition lifecycle
  const bt = ctrl.beginBattleTransition('dramatic clash', 'cell games ring', 900);
  assert.equal(bt.transition.active, true);
  assert.equal(bt.transition.title, 'DRAMATIC CLASH');
  assert.equal(bt.transition.sub, 'CELL GAMES RING');
  assert.equal(ctrl.beginBattleTransitionWipe().transition.wiping, true);
  assert.equal(ctrl.endBattleTransition().transition.active, false);

  // Headless createLoadingScreen() must resolve cleanly without DOM
  const screen = createLoadingScreen({ singleton: false });
  screen.setProgress(75, 'PREWARMING SHADERS...');
  assert.equal(screen.getState().progressPct, 75);
  await screen.hideWithWipe();
  assert.equal(screen.getState().hidden, true);
  await screen.showBattleTransition('FIGHT!', 'WEST CITY', 400);
  assert.equal(screen.getState().transition.active, false);
});

test('V18-UI-03. All 6 crisp 320x180 stage preview thumbnails exist & match ZONE_UI_META', () => {
  const zones = ['wasteland', 'namek', 'tournament', 'time_chamber', 'cell_games', 'west_city'];
  for (const z of zones) {
    const rel = STAGE_THUMB_PATHS[z];
    assert.equal(rel, `./assets/ui/stage_${z}.png`, `STAGE_THUMB_PATHS.${z} mismatch`);
    assert.equal(ZONE_UI_META[z]?.thumb, rel, `ZONE_UI_META.${z}.thumb must reference stage thumbnail`);
    const abs = path.join(ROOT, 'assets', 'ui', `stage_${z}.png`);
    assert.ok(fs.existsSync(abs), `Missing stage thumbnail: ${abs}`);
    const dims = readPngDimensions(abs);
    assert.equal(dims.width, 320, `stage_${z}.png width must be 320`);
    assert.equal(dims.height, 180, `stage_${z}.png height must be 180`);
  }
});

test('V18-UI-04. Online Lobby transport status honesty, Open Rooms normalization, DOM IDs & <= 340 line budget', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/ui/onlineLobbyUi.mjs'), 'utf8');
  const lines = src.split(/\r?\n/).length;
  assert.ok(lines <= 340, `onlineLobbyUi.mjs exceeded 340 line cap: ${lines}`);

  // All preserved + new QA/UI DOM IDs must exist in onlineLobbyUi.mjs
  for (const id of [
    'btn-create-room',
    'btn-join-room',
    'btn-quick-match',
    'btn-refresh-rooms',
    'btn-copy-invite',
    'input-room-code',
    'input-relay-url',
    'dbz-net-status',
    'dbz-open-rooms-list',
    'dbz-waiting-room-panel',
    'dbz-room-code-display',
    'btn-lobby-ready',
    'btn-cancel-room',
    'btn-toggle-relay',
  ]) {
    assert.ok(src.includes(`id="${id}"`), `onlineLobbyUi.mjs missing required DOM id #${id}`);
  }

  // Honest transport badge formatting
  const internetReady = formatOnlineTransportBadge({ connected: true, transport: 'Internet P2P' });
  assert.equal(internetReady.tone, 'ready');
  assert.equal(internetReady.text, 'INTERNET P2P · READY');
  assert.equal(internetReady.isLocalOnly, false);

  const wsRelay = formatOnlineTransportBadge({ connected: true, transport: 'WebSocket Online', rttMs: 24 });
  assert.equal(wsRelay.tone, 'ready');
  assert.equal(wsRelay.text, 'WS RELAY · 24 MS');

  const connecting = formatOnlineTransportBadge({ connecting: true });
  assert.equal(connecting.tone, 'connecting');
  assert.equal(connecting.text, 'CONNECTING...');

  // CRITICAL: Local same-PC fallback MUST emit explicit warning and NEVER pretend to be online!
  const localWarn = formatOnlineTransportBadge({ connected: true, transport: 'Local Same-PC Only', isLocalOnly: true, roomCode: 'Z-1234', waiting: true });
  assert.equal(localWarn.tone, 'warn');
  assert.equal(localWarn.isLocalOnly, true);
  assert.ok(localWarn.text.includes('LOCAL SAME-PC ONLY'));
  assert.ok(localWarn.text.includes('REMOTE FRIENDS CANNOT JOIN'));

  const localByName = formatOnlineTransportBadge({ connected: true, transport: 'Local Tab P2P' });
  assert.equal(localByName.tone, 'warn');
  assert.equal(localByName.isLocalOnly, true);

  const errBadge = formatOnlineTransportBadge({ error: 'Room Z-9999 not found' });
  assert.equal(errBadge.tone, 'error');
  assert.equal(errBadge.errorText, 'Room Z-9999 not found');

  // Open rooms normalization
  const rooms = normalizeOpenRooms([
    { roomCode: 'z-4040', mode: 'coop_raid', zoneId: 'cell_games', hostFighter: 'gohan', players: 1, maxPlayers: 2 },
    { code: 'Z-7777', teamSize: 3, zoneId: 'namek' },
    null,
  ]);
  assert.equal(rooms.length, 2);
  assert.equal(rooms[0].code, 'Z-4040');
  assert.equal(rooms[0].modeTag, '2P CO-OP');
  assert.equal(rooms[1].modeTag, '3V3');
});

test('V18-UI-05. Illustrated Action Dock icons/labels & live readiness bug fixes (RMB shoot, Tier-2 Ascend, radialPeek, Revenge)', () => {
  assert.equal(ACTION_DOCK_DEFS.length, 7);
  const expectedLabels = ['MELEE', 'KI BLAST', 'SPECIAL', 'BEAM', 'GUARD', 'ASCEND', 'CHARGE'];
  assert.deepEqual(ACTION_DOCK_DEFS.map((d) => d.label), expectedLabels);

  for (const def of ACTION_DOCK_DEFS) {
    assert.ok(ACTION_DOCK_SVGS[def.key]?.startsWith('<svg'), `Missing bespoke inline SVG for ${def.key}`);
    assert.equal(EMOJI_RE.test(def.label), false, `Action dock label must contain 0 emojis: ${def.label}`);
  }

  // Bug Fix #1: #dbz-sk-shoot (RMB) readiness checks ki >= 0.18 && state !== 'hitstun'
  const lowKi = evaluateSkillDockReadiness({ ki: 0.10, skillStocks: 0, state: 'idle', specialCooldownTicks: 0, beamCooldownTicks: 0, transformTier: 0 });
  assert.equal(lowKi.shoot.ready, false, 'RMB KI BLAST must be dimmed when ki < 0.18');
  assert.equal(lowKi.strike.ready, true, 'LMB MELEE must be ready when idle');

  const okKi = evaluateSkillDockReadiness({ ki: 0.25, skillStocks: 0, state: 'idle', specialCooldownTicks: 0, beamCooldownTicks: 0, transformTier: 0 });
  assert.equal(okKi.shoot.ready, true, 'RMB KI BLAST must glow ready when ki >= 0.18 and idle');

  const hitstun = evaluateSkillDockReadiness({ ki: 4.0, skillStocks: 2, state: 'hitstun', specialCooldownTicks: 0, beamCooldownTicks: 0, transformTier: 0 });
  assert.equal(hitstun.shoot.ready, false, 'RMB KI BLAST must dim during hitstun');
  assert.equal(hitstun.strike.ready, false, 'LMB MELEE must dim during hitstun');

  // Bug Fix #2: #dbz-sk-awaken (R) Tier-1 vs Tier-2 check
  const t0Need = evaluateSkillDockReadiness({ ki: 1.5, skillStocks: 0, state: 'idle', transformTier: 0 });
  assert.equal(t0Need.awaken.ready, false);
  const t0ByStock = evaluateSkillDockReadiness({ ki: 0.5, skillStocks: 1, state: 'idle', transformTier: 0 });
  assert.equal(t0ByStock.awaken.ready, true, 'Tier 1 Ascend must be ready with 1 Skill Stock');
  const t0ByKi = evaluateSkillDockReadiness({ ki: 2.0, skillStocks: 0, state: 'idle', transformTier: 0 });
  assert.equal(t0ByKi.awaken.ready, true, 'Tier 1 Ascend must be ready with 2.0 Ki');

  // At Tier 1, 1 stock + 2.0 Ki is NOT enough for Tier 2 (needs 2 stocks OR 1 stock + 3.0 Ki!)
  const t1Short = evaluateSkillDockReadiness({ ki: 2.0, skillStocks: 1, state: 'idle', transformTier: 1, isAwakened: true });
  assert.equal(t1Short.awaken.ready, false, 'Tier 2 Ascend must NOT light up with only 1 stock + 2.0 Ki');
  const t1ByHybrid = evaluateSkillDockReadiness({ ki: 3.0, skillStocks: 1, state: 'idle', transformTier: 1, isAwakened: true });
  assert.equal(t1ByHybrid.awaken.ready, true, 'Tier 2 Ascend must light up with 1 stock + 3.0 Ki');
  const t1By2Stocks = evaluateSkillDockReadiness({ ki: 0.2, skillStocks: 2, state: 'idle', transformTier: 1, isAwakened: true });
  assert.equal(t1By2Stocks.awaken.ready, true, 'Tier 2 Ascend must light up with 2 Skill Stocks');

  // At Tier 2, maxed out
  const t2Max = evaluateSkillDockReadiness({ ki: 5.0, skillStocks: 5, state: 'idle', transformTier: 2, isAwakened: true });
  assert.equal(t2Max.awaken.ready, false);
  assert.equal(t2Max.awaken.maxed, true);

  // Cooldown curtain percentages
  const cd = evaluateSkillDockReadiness({ ki: 5.0, skillStocks: 2, state: 'idle', specialCooldownTicks: 45, beamCooldownTicks: 75 });
  assert.equal(cd.special.ready, false);
  assert.equal(cd.special.cooldownPct, 50);
  assert.equal(cd.beam.ready, false);
  assert.equal(cd.beam.cooldownPct, 50);

  // Bug Fix #3, K.O. overlap hiding, Clash click-through & Pre-Match Cinema checks
  const hudSrc = fs.readFileSync(path.join(ROOT, 'src/ui/dbzHud.mjs'), 'utf8');
  const cssSrc = fs.readFileSync(path.join(ROOT, 'src/ui/uiStyles.mjs'), 'utf8');
  assert.ok(hudSrc.includes('data-glyph="radialPeek"'), '#dbz-sk-radial must carry data-glyph="radialPeek"');
  assert.ok(hudSrc.includes("g('revengeCounter')"), 'Radial wheel must sync revengeCounter glyph ([B])');
  assert.ok(hudSrc.includes('setIntroCinemaOverlay('), 'DBZBattleHud must export setIntroCinemaOverlay');
  assert.ok(hudSrc.includes("if (dock) dock.style.display = 'none';"), 'showMatchResult must hide #dbz-skill-dock');
  assert.ok(cssSrc.includes('.dbz-clash-banner') && cssSrc.includes('pointer-events:none;'), '#dbz-clash-banner must be pointer-events: none');
  assert.ok(cssSrc.includes('.dbz-clash-banner button { pointer-events:auto; }'), 'Clash buttons must remain pointer-events: auto');
});

test('V18-UI-06. Manga Hub hierarchy, hollow logo fix, squad selection, Training PICK P2 & Voice Chatter selector', () => {
  assert.equal(MANGA_PRIMARY_MODES.length, 5);
  assert.equal(MANGA_UTILITY_MODES.length, 3);

  const squad1 = updateSquadSelection(['goku', 'trunks', 'gohan'], 'cell', 3);
  assert.deepEqual(squad1.slice(0, 3), ['cell', 'goku', 'trunks']);
  const squad2 = updateSquadSelection(squad1, 'trunks', 3);
  assert.deepEqual(squad2.slice(0, 3), ['trunks', 'cell', 'goku']);

  const foSrc = fs.readFileSync(path.join(ROOT, 'src/ui/fighterSelectStage.mjs'), 'utf8');
  assert.ok(foSrc.includes("state.subMode === 'training'"), 'PICK P2 must be enabled in Training mode');
  assert.ok(foSrc.includes('[1] LEAD'), '3v3 Squad must render [1] LEAD badge');

  const mangaCss = fs.readFileSync(path.join(ROOT, 'src/ui/mangaStyles.mjs'), 'utf8');
  assert.ok(mangaCss.includes('.manga-logo-accent::before') && mangaCss.includes('attr(data-text)'), 'Logo must separate black ink stroke from metallic gradient fill');
  assert.equal(mangaCss.includes('skewX(-2.6deg)'), false, 'Drifting skewX(-2.6deg) edge stripe must be removed in favor of geometry-locked clip-path');

  assert.deepEqual(VOICE_CHATTER_OPTIONS.map((o) => o.id), ['reduced', 'classic', 'minimal']);
  assert.equal(loadAudioSettings().voiceChatterLevel, 'reduced');
});

test('V18-UI-07. STRICT ZERO-EMOJI AUDIT across all files in src/ui/ and index.html', () => {
  const uiDir = path.join(ROOT, 'src', 'ui');
  const files = fs.readdirSync(uiDir).filter((f) => f.endsWith('.mjs')).map((f) => path.join(uiDir, f));
  files.push(path.join(ROOT, 'index.html'));

  for (const fp of files) {
    const content = fs.readFileSync(fp, 'utf8');
    const found = content.match(EMOJI_RE);
    assert.equal(found, null, `Forbidden Unicode emoji(s) found in ${path.relative(ROOT, fp)}: ${found?.join(', ')}`);
  }
});
