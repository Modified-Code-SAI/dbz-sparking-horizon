/**
 * Step 1: Bold FighterZ / Persona 5 Main Mode Hub (v18.0).
 * Keeps right >= 60% of the live 3D arena showcase wide open and unobstructed.
 * Zero-scroll desktop hierarchy: 5 primary action cards + compact 3-button utility bar +
 * dynamic hover description banner + animated FIGHT! CTA + full Arrows/WASD/Gamepad navigation.
 * Zero Unicode emojis anywhere.
 */

import { FIGHTERS_DATA, FIGHTER_IDS, ZONES_DATA, ZONE_IDS } from '../sim/fightersData.mjs';
import { CAMPAIGN_CHAPTERS } from '../modes/campaignData.mjs';
import { getMasteryRank } from '../modes/progressionSystem.mjs';
import { getSkillTierLabel } from '../sim/dynamicDifficulty.mjs';

export const FALLBACK_CELL_DEF = Object.freeze({
  id: 'cell',
  name: 'PERFECT CELL',
  subtitle: 'Ultimate Bio-Android',
  awakenedName: 'SUPER PERFECT CELL',
  portraitPath: './assets/ui/portrait_cell.png',
  accentHex: '#22c55e',
  auraHex: '#4ade80',
  awakenedAuraHex: '#fde047',
  beamName: 'SOLAR KAMEHAMEHA',
  awakenedBeamName: 'SUPER SOLAR KAMEHAMEHA',
  specialName: 'PERFECT BARRIER',
  altCostumes: ['BIO-EMERALD CARAPACE', 'CRIMSON-GOLD CELL MAX'],
  transformTiers: ['PERFECT', 'FULL POWER', 'SUPER PERFECT'],
  stats: { power: 95, speed: 92, ki: 96, defense: 90 },
});

export const DEFAULT_TRANSFORM_TIERS = Object.freeze({
  goku: ['BASE', 'SUPER SAIYAN', 'SSJ2 OVERDRIVE'],
  vegeta: ['BASE', 'SUPER SAIYAN', 'SUPER VEGETA'],
  piccolo: ['WEIGHTED', 'SUPER NAMEKIAN', 'AWAKENED'],
  frieza: ['FINAL FORM', '100% FULL POWER', 'GOLDEN'],
  trunks: ['BASE', 'SUPER SAIYAN', 'SUPER TRUNKS'],
  gohan: ['BASE', 'SUPER SAIYAN', 'SSJ2 UNLEASHED'],
  cell: ['PERFECT', 'FULL POWER', 'SUPER PERFECT'],
});

export const PORTRAIT_OBJECT_POS = Object.freeze({
  goku: '50% 24%',
  vegeta: '50% 60%',
  piccolo: '50% 20%',
  frieza: '46% 68%',
  trunks: '50% 42%',
  gohan: '50% 46%',
  cell: '50% 43%',
});

export const STAGE_THUMB_PATHS = Object.freeze({
  wasteland: './assets/ui/stage_wasteland.png',
  namek: './assets/ui/stage_namek.png',
  tournament: './assets/ui/stage_tournament.png',
  time_chamber: './assets/ui/stage_time_chamber.png',
  cell_games: './assets/ui/stage_cell_games.png',
  west_city: './assets/ui/stage_west_city.png',
});

export function getPortraitObjectPosition(fighterId) {
  return PORTRAIT_OBJECT_POS[fighterId] || '50% 35%';
}

export function getStageThumbnailPath(zoneId) {
  return STAGE_THUMB_PATHS[zoneId] || STAGE_THUMB_PATHS.wasteland;
}

export const FALLBACK_V17_ZONES = Object.freeze({
  cell_games: {
    id: 'cell_games',
    name: 'CELL GAMES RING',
    shortName: 'CELL GAMES',
    accentHex: '#22c55e',
    tag: 'MARBLE RING',
    subtitle: 'Elevated Marble Tournament Ring & Jagged Spires',
    hazardSummary: '16 Shatterable Marble Ring Tiles & Spire Shockwaves',
  },
  west_city: {
    id: 'west_city',
    name: 'RUINED WEST CITY',
    shortName: 'WEST CITY',
    accentHex: '#ef4444',
    tag: 'STORM RUINS',
    subtitle: 'Shattered Capsule Corp Skyline & Electric Storm',
    hazardSummary: 'Falling Debris Beams & Electrical Conduit Surges',
  },
});

export const ZONE_UI_META = Object.freeze({
  wasteland: { shortName: 'WASTELAND', accentHex: '#f97316', tag: 'ROCKSLIDES', thumb: STAGE_THUMB_PATHS.wasteland },
  namek: { shortName: 'NAMEK', accentHex: '#14b8a6', tag: 'LAVA STORM', thumb: STAGE_THUMB_PATHS.namek },
  tournament: { shortName: 'TOURNAMENT', accentHex: '#eab308', tag: 'RING-OUT', thumb: STAGE_THUMB_PATHS.tournament },
  time_chamber: { shortName: 'TIME CHAMBER', accentHex: '#e2e8f0', tag: '4X GRAVITY', thumb: STAGE_THUMB_PATHS.time_chamber },
  cell_games: { shortName: 'CELL GAMES', accentHex: '#22c55e', tag: 'MARBLE RING', thumb: STAGE_THUMB_PATHS.cell_games },
  west_city: { shortName: 'WEST CITY', accentHex: '#ef4444', tag: 'STORM RUINS', thumb: STAGE_THUMB_PATHS.west_city },
});

export const RAID_BOSS_CATALOG = Object.freeze([
  { id: 'super_perfect_cell_raid', fighterId: 'cell', zoneId: 'cell_games', name: 'SUPER PERFECT CELL', tag: 'SOLAR CLASH' },
  { id: 'emperor_frieza_raid', fighterId: 'frieza', zoneId: 'namek', name: 'EMPEROR FRIEZA', tag: 'CRUMBLING NAMEK' },
  { id: 'saiyan_prince_raid', fighterId: 'vegeta', zoneId: 'wasteland', name: 'SAIYAN PRINCE VEGETA', tag: 'FINAL FLASH' },
  { id: 'ascended_gohan_raid', fighterId: 'gohan', zoneId: 'time_chamber', name: 'ASCENDED SSJ2 GOHAN', tag: '4X GRAVITY' },
]);

export function getResolvedRoster() {
  const ids = [...FIGHTER_IDS];
  if (!ids.includes('cell')) ids.push('cell');
  const map = { ...FIGHTERS_DATA };
  if (!map.cell) map.cell = FALLBACK_CELL_DEF;
  return { ids, map };
}

export function getResolvedZones() {
  const ids = [...ZONE_IDS];
  for (const extra of ['cell_games', 'west_city']) {
    if (!ids.includes(extra)) ids.push(extra);
  }
  const map = { ...ZONES_DATA };
  for (const [k, v] of Object.entries(FALLBACK_V17_ZONES)) {
    if (!map[k]) map[k] = v;
  }
  return { ids, map };
}

export function getDragonBallCount(progression) {
  if (!progression) return 0;
  if (Number.isFinite(progression.dragonBalls)) return Math.max(0, Math.min(7, progression.dragonBalls));
  if (Number.isFinite(progression.shenronBalls)) return Math.max(0, Math.min(7, progression.shenronBalls));
  if (Number.isFinite(progression.shenron?.balls)) return Math.max(0, Math.min(7, progression.shenron.balls));
  if (Array.isArray(progression.collectedDragonBalls)) return Math.min(7, progression.collectedDragonBalls.length);
  return 0;
}

export function getTransformTierNames(fighterId, fighterDef) {
  if (Array.isArray(fighterDef?.transformTiers) && fighterDef.transformTiers.length >= 2) {
    return fighterDef.transformTiers.map((t) => (typeof t === 'string' ? t : t?.shortName || t?.label || t?.name || 'ASCENDED'));
  }
  return DEFAULT_TRANSFORM_TIERS[fighterId] || ['BASE', 'SUPER', 'OVERDRIVE'];
}

const DBALL_ICON_SVG = '<svg viewBox="0 0 18 18" width="12" height="12" aria-hidden="true"><circle cx="9" cy="9" r="7.5" fill="#f97316" stroke="#080a10" stroke-width="1.6"/><polygon points="9,4.2 10.3,7.3 13.7,7.5 11.1,9.7 11.9,13 9,11.1 6.1,13 6.9,9.7 4.3,7.5 7.7,7.3" fill="#fef08a"/></svg>';
const LOGO_STARBURST_SVG = '<svg class="manga-logo-glint" viewBox="0 0 64 64" aria-hidden="true"><polygon points="32,2 37,25 60,32 37,39 32,62 27,39 4,32 27,25" fill="url(#dbzHubGlint)"/><defs><radialGradient id="dbzHubGlint"><stop offset="0%" stop-color="#fffbeb" stop-opacity="0.95"/><stop offset="55%" stop-color="#fde047" stop-opacity="0.55"/><stop offset="100%" stop-color="#f97316" stop-opacity="0"/></radialGradient></defs></svg>';

export const MANGA_PRIMARY_MODES = Object.freeze([
  { id: 'episode', label: 'EPISODE SAGA', sub: '12 CH · WHAT-IF', accent: '', desc: 'Saiyan to Cell Games story with What-If splits and Raid Bosses.' },
  { id: 'vs', label: 'BATTLE VS', sub: '1V1 · 3V3 · CO-OP', accent: '', desc: '7 Z-Fighters across 6 destructible stages in 1v1, 3v3, or Co-Op.' },
  { id: 'online', label: 'ONLINE & CO-OP', sub: 'INTERNET P2P · 2P RAID', accent: 'cyan', desc: 'Internet P2P Rollback Lobby with Live Open Rooms & 1-Click Invites.' },
  { id: 'tournament', label: 'TOURNAMENT', sub: '8-WARRIOR CUP', accent: '', desc: 'Tenkaichi Budokai 8-warrior knockout bracket with Ring-Out rules.' },
  { id: 'survival', label: 'SURVIVAL', sub: 'ZENKAI GAUNTLET', accent: '', desc: 'Endless 6-arena wave gauntlet with Raid Bosses every 3rd wave.' },
]);

export const MANGA_UTILITY_MODES = Object.freeze([
  { id: 'training', label: 'DOJO', sub: 'FREE & TRIALS', style: '', desc: 'Practice combos, pick any rival dummy, and clear 8 Mastery Trials.' },
  { id: 'souls', label: 'SHENRON', sub: 'WISHES · SOULS', style: 'gold', desc: 'Summon Shenron with 7 Dragon Balls and equip Z-Soul perks.' },
  { id: 'options', label: 'OPTIONS', sub: 'CTRL · AUDIO', style: '', desc: 'Switch control presets, remap binds, tune Voice Chatter & Comfort.' },
]);

export const MANGA_MODE_DECK = Object.freeze([...MANGA_PRIMARY_MODES, ...MANGA_UTILITY_MODES]);

export function buildMangaHeaderHtml(progression) {
  const rank = getMasteryRank(progression?.battlePower || 9001)?.rank || 'D';
  const bp = (progression?.battlePower || 9001).toLocaleString();
  const zeni = (progression?.zeni || 0).toLocaleString();
  const chCleared = Object.keys(progression?.campaignCleared || {}).length;
  const totalCh = Math.max(12, CAMPAIGN_CHAPTERS.length);
  const balls = getDragonBallCount(progression);
  const skill = getSkillTierLabel(progression?.playerSkill01);
  return `
    <div class="manga-meta-strip" id="dbz-bp-readout">
      <span class="manga-meta-chip rank">RANK ${rank}</span>
      <span class="manga-meta-chip">BP ${bp}</span>
      <span class="manga-meta-chip">ZENI ${zeni}</span>
      <span class="manga-meta-chip balls">${DBALL_ICON_SVG} ${balls}/7</span>
      <span class="manga-meta-chip">SAGA ${chCleared}/${totalCh}</span>
      <span class="manga-meta-chip">${skill}</span>
    </div>
  `;
}

/**
 * Shared 2D spatial Keyboard (Arrows / WASD / Escape) + W3C Gamepad focus navigator for all Manga menu screens.
 * Returns a `cleanup()` callback to remove listeners & stop Gamepad polling cleanly on step transition.
 */
export function bindMangaSpatialNav(container, { onBack = null, synth = null } = {}) {
  if (typeof window === 'undefined' || !container) return () => {};

  const getFocusables = () =>
    Array.from(container.querySelectorAll('button:not(:disabled), input:not(:disabled)'))
      .filter((el) => {
        if (el.offsetParent === null) return false;
        const r = el.getBoundingClientRect();
        return r.width > 4 && r.height > 4;
      });

  const moveFocus = (dx, dy) => {
    const items = getFocusables();
    if (!items.length) return;
    const cur = document.activeElement;
    if (!cur || !container.contains(cur)) {
      items[0].focus();
      synth?.hover?.();
      return;
    }
    const cr = cur.getBoundingClientRect();
    const cx = cr.left + cr.width * 0.5;
    const cy = cr.top + cr.height * 0.5;

    let best = null;
    let bestScore = Infinity;
    for (const el of items) {
      if (el === cur) continue;
      const r = el.getBoundingClientRect();
      const vx = (r.left + r.width * 0.5) - cx;
      const vy = (r.top + r.height * 0.5) - cy;
      const primary = dx !== 0 ? vx * dx : vy * dy;
      if (primary <= 6) continue;
      const ortho = dx !== 0 ? Math.abs(vy) : Math.abs(vx);
      const score = primary + ortho * 2.4;
      if (score < bestScore) {
        bestScore = score;
        best = el;
      }
    }
    if (!best) {
      // Wrap cleanly along logical DOM order when hitting an edge
      const idx = items.indexOf(cur);
      const step = (dx > 0 || dy > 0) ? 1 : -1;
      best = items[(idx + step + items.length) % items.length];
    }
    if (best) {
      best.focus();
      best.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      synth?.hover?.();
    }
  };

  const isMenuVisible = () => {
    if (!container.isConnected) return false;
    const st = window.getComputedStyle(container);
    if (st.display === 'none' || st.visibility === 'hidden') return false;
    const settingsEl = document.getElementById('dbz-settings-blade');
    if (settingsEl && window.getComputedStyle(settingsEl).display !== 'none') return false;
    return true;
  };

  const onKeyDown = (e) => {
    if (!isMenuVisible()) return;
    const tag = e.target?.tagName;
    const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    if (e.key === 'Escape') {
      if (onBack) {
        e.preventDefault();
        synth?.back?.();
        onBack();
      }
      return;
    }
    if (inInput) return;
    if (e.key === 'ArrowDown' || e.code === 'KeyS') { e.preventDefault(); moveFocus(0, 1); }
    else if (e.key === 'ArrowUp' || e.code === 'KeyW') { e.preventDefault(); moveFocus(0, -1); }
    else if (e.key === 'ArrowRight' || e.code === 'KeyD') { e.preventDefault(); moveFocus(1, 0); }
    else if (e.key === 'ArrowLeft' || e.code === 'KeyA') { e.preventDefault(); moveFocus(-1, 0); }
    else if (e.key === 'Backspace' && onBack) {
      e.preventDefault();
      synth?.back?.();
      onBack();
    }
  };

  window.addEventListener('keydown', onKeyDown);

  let rafId = 0;
  let lastMoveAt = 0;
  let prevA = false;
  let prevB = false;

  const pollPad = (now) => {
    rafId = requestAnimationFrame(pollPad);
    if (!isMenuVisible() || !navigator.getGamepads) return;
    const pad = Array.from(navigator.getGamepads()).find((g) => g && g.connected);
    if (!pad) return;
    const btns = pad.buttons || [];
    const ax0 = pad.axes?.[0] || 0;
    const ax1 = pad.axes?.[1] || 0;
    const held = (i) => Boolean(btns[i]?.pressed || (btns[i]?.value || 0) > 0.5);

    if (now - lastMoveAt > 175) {
      if (held(13) || ax1 > 0.55) { moveFocus(0, 1); lastMoveAt = now; }
      else if (held(12) || ax1 < -0.55) { moveFocus(0, -1); lastMoveAt = now; }
      else if (held(15) || ax0 > 0.55) { moveFocus(1, 0); lastMoveAt = now; }
      else if (held(14) || ax0 < -0.55) { moveFocus(-1, 0); lastMoveAt = now; }
    }
    const curA = held(0);
    const curB = held(1);
    if (curA && !prevA) {
      const act = document.activeElement;
      if (act && container.contains(act) && typeof act.click === 'function') act.click();
      else getFocusables()[0]?.focus();
    }
    if (curB && !prevB && onBack) {
      synth?.back?.();
      onBack();
    }
    prevA = curA;
    prevB = curB;
  };
  if (typeof requestAnimationFrame === 'function') rafId = requestAnimationFrame(pollPad);

  return () => {
    window.removeEventListener('keydown', onKeyDown);
    if (rafId && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
  };
}

export function renderMangaHubMenu(container, ctx) {
  const { progression, state, synth, onSelectMode, onQuickFight, onOpenOptions } = ctx;
  const balls = getDragonBallCount(progression);

  const primaryHtml = MANGA_PRIMARY_MODES.map((item, idx) => `
      <button class="manga-mode-btn ${item.accent}" type="button" data-mtab="${item.id}" style="--stagger:${idx};">
        <span>${item.label}</span>
        <span class="manga-mode-sub">${item.sub}</span>
      </button>
    `).join('');

  const utilHtml = MANGA_UTILITY_MODES.map((item) => {
    const sub = item.id === 'souls' ? `${balls}/7 BALLS` : item.sub;
    return `
      <button class="manga-util-btn ${item.style}" type="button" data-mtab="${item.id}">
        <span>${item.label}</span>
        <span class="manga-util-sub">${sub}</span>
      </button>
    `;
  }).join('');

  const descMap = new Map(MANGA_MODE_DECK.map((m) => [m.id, { title: m.label, body: m.desc }]));
  descMap.set('quick_fight', { title: 'INSTANT SHOWDOWN', body: 'Jump straight into 3D high-speed battle with your active warrior and arena.' });

  container.className = 'manga-overlay stage-hub aaa-blade-screen';
  container.innerHTML = `
    <aside class="manga-hub-rail manga-stage-enter" role="navigation" aria-label="Main Mode Hub">
      <div class="manga-logo-block">
        ${LOGO_STARBURST_SVG}
        <div class="manga-logo-inner">
          <div class="manga-logo-kicker">
            <span>DRAGON BALL Z · 3D ARENA</span>
            <span class="manga-ver-tag">v18.0</span>
          </div>
          <div class="manga-logo-main">
            <span class="manga-logo-top">SPARKING</span>
            <span class="manga-logo-accent" data-text="HORIZON">HORIZON</span>
          </div>
        </div>
      </div>

      ${buildMangaHeaderHtml(progression)}

      <div class="manga-mode-deck" id="manga-mode-deck">
        ${primaryHtml}
      </div>

      <div class="manga-util-bar" id="manga-util-bar">
        ${utilHtml}
      </div>

      <div class="manga-mode-desc" id="manga-mode-desc" aria-live="polite">
        <div class="manga-mode-desc-title" id="manga-desc-title">BATTLE VS</div>
        <div class="manga-mode-desc-body" id="manga-desc-body">${descMap.get('vs').body}</div>
      </div>

      <button class="manga-cta pulse" id="btn-hub-quick-fight" type="button">
        <span>FIGHT!</span>
      </button>

      <div class="manga-hub-foot">
        [ARROWS / WASD] NAVIGATE · [ENTER] SELECT · [ESC] OPTIONS
      </div>
    </aside>
  `;

  const descTitle = container.querySelector('#manga-desc-title');
  const descBody = container.querySelector('#manga-desc-body');
  const setDesc = (key) => {
    const info = descMap.get(key);
    if (!info) return;
    if (descTitle) descTitle.textContent = info.title;
    if (descBody) descBody.textContent = info.body;
  };

  container.querySelectorAll('[data-mtab]').forEach((btn) => {
    const target = btn.dataset.mtab;
    const onFocusOrHover = () => {
      synth?.hover?.();
      setDesc(target);
    };
    btn.addEventListener('mouseenter', onFocusOrHover);
    btn.addEventListener('focus', onFocusOrHover);
    btn.addEventListener('click', () => {
      if (target === 'options') {
        synth?.confirm?.();
        onOpenOptions?.();
        return;
      }
      synth?.confirm?.();
      onSelectMode?.(target);
    });
  });

  const fightBtn = container.querySelector('#btn-hub-quick-fight');
  fightBtn?.addEventListener('mouseenter', () => { synth?.hover?.(); setDesc('quick_fight'); });
  fightBtn?.addEventListener('focus', () => { synth?.hover?.(); setDesc('quick_fight'); });
  fightBtn?.addEventListener('click', () => {
    synth?.confirm?.();
    onQuickFight?.(state);
  });

  return bindMangaSpatialNav(container, { onBack: null, synth });
}
