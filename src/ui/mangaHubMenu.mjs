/**
 * Step 1: Bold Manga-Panel & Comic-Burst Main Mode Hub (v17.0 — Plate 06 Parity).
 * Keeps right >= 60% of the live 3D arena showcase wide open and unobstructed.
 * Exports shared v17 fallback roster/zone/boss helpers so UI stays 100% resilient
 * across parallel lane merges (7 playable warriors, 6 destructible biomes, 4 Raid Bosses).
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

export function getPortraitObjectPosition(fighterId) {
  return PORTRAIT_OBJECT_POS[fighterId] || '50% 35%';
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
  wasteland: { shortName: 'WASTELAND', accentHex: '#f97316', tag: 'ROCKSLIDES' },
  namek: { shortName: 'NAMEK', accentHex: '#14b8a6', tag: 'LAVA STORM' },
  tournament: { shortName: 'TOURNAMENT', accentHex: '#eab308', tag: 'RING-OUT' },
  time_chamber: { shortName: 'TIME CHAMBER', accentHex: '#e2e8f0', tag: '4X GRAVITY' },
  cell_games: { shortName: 'CELL GAMES', accentHex: '#22c55e', tag: 'MARBLE RING' },
  west_city: { shortName: 'WEST CITY', accentHex: '#ef4444', tag: 'STORM RUINS' },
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
    return fighterDef.transformTiers.map((t) => (typeof t === 'string' ? t : t?.label || t?.name || 'ASCENDED'));
  }
  return DEFAULT_TRANSFORM_TIERS[fighterId] || ['BASE', 'SUPER', 'OVERDRIVE'];
}

const DBALL_ICON_SVG = '<svg viewBox="0 0 18 18" width="13" height="13" aria-hidden="true"><circle cx="9" cy="9" r="7.5" fill="#f97316" stroke="#080a10" stroke-width="1.6"/><polygon points="9,4.2 10.3,7.3 13.7,7.5 11.1,9.7 11.9,13 9,11.1 6.1,13 6.9,9.7 4.3,7.5 7.7,7.3" fill="#fef08a"/></svg>';

export const MANGA_MODE_DECK = Object.freeze([
  { id: 'episode', label: 'EPISODE SAGA', sub: '12 CH · WHAT-IF', accent: '' },
  { id: 'vs', label: 'BATTLE VS', sub: '1V1 · 3V3 · CO-OP', accent: '' },
  { id: 'online', label: 'ONLINE & CO-OP', sub: 'ROLLBACK · 2P RAID', accent: 'cyan' },
  { id: 'tournament', label: 'TOURNAMENT', sub: '8-WARRIOR CUP', accent: '' },
  { id: 'survival', label: 'SURVIVAL', sub: 'ZENKAI GAUNTLET', accent: '' },
  { id: 'training', label: 'TRAINING DOJO', sub: 'FREE & TRIALS', accent: 'cyan' },
  { id: 'souls', label: 'SHENRON & Z-SOULS', sub: '7 BALLS · PERKS', accent: '' },
  { id: 'options', label: 'OPTIONS', sub: 'CONTROLS · A11Y', accent: 'cyan' },
]);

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

export function renderMangaHubMenu(container, ctx) {
  const { progression, state, synth, onSelectMode, onQuickFight, onOpenOptions } = ctx;
  const balls = getDragonBallCount(progression);
  const deckHtml = MANGA_MODE_DECK.map((item) => {
    const sub = item.id === 'souls' ? `${balls}/7 BALLS · PERKS` : item.sub;
    return `
      <button class="manga-mode-btn ${item.accent}" type="button" data-mtab="${item.id}">
        <span>${item.label}</span>
        <span class="manga-mode-sub">${sub}</span>
      </button>
    `;
  }).join('');

  container.className = 'manga-overlay stage-hub aaa-blade-screen';
  container.innerHTML = `
    <aside class="manga-hub-rail" role="navigation" aria-label="Main Mode Hub">
      <div class="manga-logo-block">
        <div class="manga-logo-inner">
          <div class="manga-logo-kicker">
            <span>DRAGON BALL Z · 3D ARENA</span>
            <span class="manga-ver-tag">v17.0</span>
          </div>
          <div class="manga-logo-main">SPARKING <span>HORIZON</span></div>
        </div>
      </div>

      ${buildMangaHeaderHtml(progression)}

      <div class="manga-mode-deck" id="manga-mode-deck">
        ${deckHtml}
      </div>

      <button class="manga-cta" id="btn-hub-quick-fight" type="button">
        <span>FIGHT!</span>
      </button>

      <div style="margin-top:auto;font-size:9px;font-weight:800;letter-spacing:0.12em;color:#94a3b8;padding-top:2px;">
        [UP/DOWN] NAVIGATE · [ESC] OPTIONS · GAMEPAD READY
      </div>
    </aside>
  `;

  const btns = Array.from(container.querySelectorAll('.manga-mode-btn'));
  btns.forEach((btn, idx) => {
    btn.addEventListener('mouseenter', () => synth?.hover?.());
    btn.addEventListener('click', () => {
      const target = btn.dataset.mtab;
      if (target === 'options') {
        synth?.confirm?.();
        onOpenOptions?.();
        return;
      }
      synth?.confirm?.();
      onSelectMode?.(target);
    });
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        btns[(idx + 1) % btns.length]?.focus();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        btns[(idx - 1 + btns.length) % btns.length]?.focus();
      }
    });
  });

  const fightBtn = container.querySelector('#btn-hub-quick-fight');
  fightBtn?.addEventListener('mouseenter', () => synth?.hover?.());
  fightBtn?.addEventListener('click', () => {
    synth?.confirm?.();
    onQuickFight?.(state);
  });
}
