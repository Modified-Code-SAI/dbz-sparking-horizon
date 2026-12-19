/**
 * Step 3: 12-Chapter Branching Manga Saga Timeline DAG & 7-Dragon-Ball Shenron Wish Altar (v18.0).
 * Displays Saiyan -> Namek -> Ruined West City -> Cell Games chapters with glowing gold What-If
 * branch connectors, flicker-free chapter briefing updates, interactive 7-Star Shenron Orb Shrine,
 * Z-Souls, Achievements Profile & full Arrows/WASD/Gamepad navigation. Zero emojis.
 */

import { CAMPAIGN_CHAPTERS, getAllCampaignChapters, getUnlockedWhatIfChapters } from '../modes/campaignData.mjs';
import {
  Z_SOUL_CATALOG,
  ACHIEVEMENTS_CATALOG,
  buyOrToggleSoul,
  getMasteryRank,
} from '../modes/progressionSystem.mjs';
import { getDragonBallCount, bindMangaSpatialNav } from './mangaHubMenu.mjs';

export const SHENRON_WISH_CATALOG = Object.freeze([
  { id: 'wish_cell_carapace', title: 'CRIMSON BIO-CARAPACE', desc: 'Unlock Super Perfect Cell alt bio-carapace skin.', rewardTag: 'CELL ALT SKIN' },
  { id: 'wish_golden_frieza', title: 'GOLDEN EMPEROR ZENITH', desc: 'Unlock Golden Frieza alt transformation sheen.', rewardTag: 'FRIEZA FORM' },
  { id: 'wish_west_city_storm', title: 'WEST CITY APOCALYPSE', desc: 'Unlock Ruined West City electric storm sky variant.', rewardTag: 'ARENA VARIANT' },
  { id: 'wish_zeni_vault', title: 'CAPSULE ZENI VAULT', desc: 'Grant +5,000 Zeni & +2,500 Battle Power instantly.', rewardTag: '+5,000 ZENI' },
  { id: 'wish_zsoul_pack', title: 'Z-SOUL MASTERY PACK', desc: 'Unlock 2 S-Tier Z-Soul Capsules immediately.', rewardTag: '2 S-SOULS' },
  { id: 'wish_whatif_trial', title: 'SECRET WHAT-IF TRIAL', desc: 'Unlock hidden Super Perfect Cell What-If Boss Trial.', rewardTag: 'BOSS TRIAL' },
]);

const FALLBACK_V17_CHAPTERS = [
  {
    id: 'ch9_west_city_crisis', number: 9, saga: 'WEST CITY', title: 'SHADOW OVER WEST CITY',
    subtitle: 'Future Trunks defends Ruined West City from Cell\'s ambush.',
    briefing: 'Shattered Capsule Corp towers crackle with storm conduits as Perfect Cell stalks the ruined skyline.',
    playerFighter: 'trunks', rivalFighter: 'cell', zoneId: 'west_city', difficulty: 'sparking_master',
    whatIfGoal: 'Win with Super Trunks Tier 2 active', zeniReward: 2300, bpReward: 3800,
    sagaNode: { col: 5, row: 0, parentId: 'ch6_future_blade', branchType: 'main' },
  },
  {
    id: 'ch10_vegeta_final_flash', number: 10, saga: 'CELL GAMES', title: 'PRIDE OF FINAL FLASH',
    subtitle: 'Super Vegeta challenges Perfect Cell in the canyon arena.',
    briefing: 'Charge past 100% into Sparking! Mode and unleash Final Flash to shatter Cell\'s Perfect Barrier!',
    playerFighter: 'vegeta', rivalFighter: 'cell', zoneId: 'cell_games', difficulty: 'sparking_master',
    whatIfGoal: 'Land Final Flash during Sparking! Mode', zeniReward: 2500, bpReward: 4200,
    sagaNode: { col: 6, row: 0, parentId: 'ch9_west_city_crisis', branchType: 'main' },
  },
  {
    id: 'ch11_cell_games_sacrifice', number: 11, saga: 'CELL GAMES', title: 'CELL GAMES SHOWDOWN',
    subtitle: 'Goku tests Perfect Cell atop the marble tournament ring.',
    briefing: 'Trade high-speed Z-Vanishes across the 16 destructible marble ring slabs before passing the torch to Gohan!',
    playerFighter: 'goku', rivalFighter: 'cell', zoneId: 'cell_games', difficulty: 'sparking_master',
    whatIfGoal: 'Shatter 4+ marble tiles and trigger Sparking! Mode', zeniReward: 2700, bpReward: 4600,
    sagaNode: { col: 6, row: 1, parentId: 'ch7_time_chamber', branchType: 'whatif' },
  },
  {
    id: 'ch12_super_perfect_finale', number: 12, saga: 'CELL GAMES', title: 'SOLAR KAMEHAMEHA CLIMAX',
    subtitle: 'SSJ2 Teen Gohan vs 3-Phase Raid Boss Super Perfect Cell!',
    briefing: 'Survive the Cell Jr. swarm and overpower Super Perfect Cell in a canonical Father-Son Dramatic Finish!',
    playerFighter: 'gohan', rivalFighter: 'cell', zoneId: 'cell_games', difficulty: 'sparking_master',
    isRaidBoss: true, raidBossId: 'super_perfect_cell_raid',
    rules: { timeLimitSec: 180, raidBossId: 'super_perfect_cell_raid' },
    whatIfGoal: 'Trigger Dramatic Finish on Cell Games Ring', zeniReward: 3600, bpReward: 6200,
    sagaNode: { col: 7, row: 0, parentId: 'ch10_vegeta_final_flash', branchType: 'main' },
  },
];

function resolveSagaChapters(progression) {
  const live = getAllCampaignChapters(progression);
  const hasCellArc = live.some((c) => c.zoneId === 'cell_games' || c.rivalFighter === 'cell');
  const combined = hasCellArc ? live : [...live, ...FALLBACK_V17_CHAPTERS];
  return combined.map((ch, idx) => {
    if (ch.sagaNode && Number.isFinite(ch.sagaNode.col)) return ch;
    const isWhatIf = Boolean(ch.isWhatIfChapter);
    const col = isWhatIf ? Math.min(7, (idx % 4) + 2) : Math.min(7, Math.floor(idx / 2));
    const row = isWhatIf ? 2 : (idx % 2);
    const parentId = idx > 0 ? combined[idx - 1].id : null;
    return { ...ch, sagaNode: { col, row, parentId, branchType: isWhatIf ? 'whatif' : 'main' } };
  });
}

function buildStarOrbSvg(starCount, lit) {
  const fill = lit ? '#dc2626' : 'rgba(251,191,36,0.55)';
  const stroke = lit ? '#7f1d1d' : 'rgba(253,224,71,0.35)';
  const offsets = [
    [[22, 22]],
    [[15, 22], [29, 22]],
    [[22, 13], [14, 28], [30, 28]],
    [[15, 15], [29, 15], [15, 29], [29, 29]],
    [[22, 11], [12, 19], [32, 19], [16, 31], [28, 31]],
    [[22, 11], [13, 18], [31, 18], [13, 27], [31, 27], [22, 33]],
    [[22, 22], [22, 10], [12, 17], [32, 17], [13, 28], [31, 28], [22, 34]],
  ][Math.max(0, Math.min(6, starCount - 1))];
  const starPts = (cx, cy, r = 3.2) => {
    const pts = [];
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rad = i % 2 === 0 ? r : r * 0.44;
      pts.push(`${(cx + Math.cos(a) * rad).toFixed(1)},${(cy + Math.sin(a) * rad).toFixed(1)}`);
    }
    return pts.join(' ');
  };
  const stars = offsets.map(([cx, cy]) => `<polygon points="${starPts(cx, cy)}" fill="${fill}" stroke="${stroke}" stroke-width="0.6" />`).join('');
  return `<svg viewBox="0 0 44 44" width="40" height="40" aria-hidden="true">${stars}</svg>`;
}

export function renderSagaTimelineStage(container, ctx) {
  const { state, progression, synth, callbacks, onBack } = ctx;
  const chapters = resolveSagaChapters(progression);
  const unlockedWhatIfs = getUnlockedWhatIfChapters(progression);

  const cellW = 190;
  const cellH = 106;
  const byId = new Map(chapters.map((c) => [c.id, c]));
  const linesSvg = chapters.map((ch) => {
    const p = ch.sagaNode?.parentId ? byId.get(ch.sagaNode.parentId) : null;
    if (!p) return '';
    const x1 = (p.sagaNode.col || 0) * cellW + 86;
    const y1 = (p.sagaNode.row || 0) * cellH + 46;
    const x2 = (ch.sagaNode.col || 0) * cellW + 86;
    const y2 = (ch.sagaNode.row || 0) * cellH + 46;
    const isGold = ch.sagaNode.branchType === 'whatif' || ch.sagaNode.branchType === 'what_if' || ch.isWhatIfChapter;
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${isGold ? '#fde047' : '#38bdf8'}" stroke-width="${isGold ? 3.5 : 2.5}" stroke-dasharray="${isGold ? '8 4' : 'none'}" />`;
  }).join('');

  const nodesHtml = chapters.map((ch) => {
    const best = progression.campaignCleared?.[ch.id];
    const isBoss = Boolean(ch.isRaidBoss || ch.raidBossId || ch.rules?.raidBossId);
    const isWi = Boolean(ch.isWhatIfChapter || ch.sagaNode?.branchType === 'whatif' || ch.sagaNode?.branchType === 'what_if');
    const locked = Boolean(ch.isWhatIfChapter && !ch.unlocked);
    const col = (ch.sagaNode?.col || 0) + 1;
    const row = (ch.sagaNode?.row || 0) + 1;
    return `
      <button class="manga-node ${isWi ? 'whatif' : ''} ${isBoss ? 'boss' : ''} ${locked ? 'locked' : ''}"
        type="button" data-chid="${ch.id}" style="grid-column:${col};grid-row:${row};">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;font-size:8.5px;font-weight:800;color:var(--manga-cyan);">
          <span>CH.${ch.number} · ${ch.saga}</span>
          ${isBoss ? '<span class="dbz-badge boss">BOSS</span>' : isWi ? '<span class="dbz-badge whatif">WHAT-IF</span>' : ''}
        </div>
        <div style="font-family:var(--dbz-display);font-size:11px;line-height:1.15;color:#fff;">${ch.title}</div>
        <div style="display:flex;justify-content:space-between;font-size:8.5px;font-weight:800;color:var(--manga-gold);">
          <span>${(ch.zoneId || 'wasteland').replace('_', ' ').toUpperCase()}</span>
          <span>${locked ? 'LOCKED' : best ? `RANK ${best}` : 'READY'}</span>
        </div>
      </button>
    `;
  }).join('');

  container.className = 'manga-overlay stage-saga aaa-blade-screen';
  container.innerHTML = `
    <header class="manga-stage-bar manga-stage-enter">
      <div>
        <div class="manga-cutin-sub">BRANCHING SPARKING! TIMELINE · SAIYAN TO CELL GAMES</div>
        <div class="manga-cutin-name">EPISODE SAGA (${Math.max(12, CAMPAIGN_CHAPTERS.length)} CHAPTERS · WHAT-IF ${unlockedWhatIfs.length})</div>
      </div>
      <button class="manga-cta sec" id="btn-saga-back" type="button"><span>BACK TO HUB</span></button>
    </header>

    <section class="manga-stage-panel manga-stage-enter">
      <div class="manga-dag-scroll">
        <div class="manga-dag-grid">
          <svg class="manga-dag-svg" width="1560" height="330">${linesSvg}</svg>
          ${nodesHtml}
        </div>
      </div>

      <div class="manga-dock-row" id="saga-briefing-box" style="padding:10px 12px;background:#0d1326;border:3px solid var(--manga-ink);border-left:6px solid var(--manga-gold);">
        <div style="flex:1;min-width:240px;">
          <div id="saga-brief-title" style="font-family:var(--dbz-display);font-size:15px;color:var(--manga-gold);"></div>
          <div id="saga-brief-desc" style="font-size:11px;color:#e2e8f0;margin-top:3px;"></div>
          <div id="saga-brief-goal" style="font-size:10px;font-weight:800;margin-top:4px;"></div>
        </div>
        <button class="manga-cta sm" id="btn-launch-episode" type="button">
          <span id="saga-launch-lbl">PLAY!</span>
        </button>
      </div>
    </section>
  `;

  let activeCh = chapters.find((c) => c.id === state.chapterId) || chapters[0];
  let activeLocked = false;

  const patchSagaBriefing = () => {
    activeCh = chapters.find((c) => c.id === state.chapterId) || chapters[0];
    const activeBoss = Boolean(activeCh.isRaidBoss || activeCh.raidBossId || activeCh.rules?.raidBossId);
    const activeWhatIf = Boolean(progression.campaignWhatIf?.[activeCh.id]);
    activeLocked = Boolean(activeCh.isWhatIfChapter && !activeCh.unlocked);

    container.querySelectorAll('[data-chid]').forEach((el) => {
      el.classList.toggle('active', el.dataset.chid === activeCh.id);
    });
    const box = container.querySelector('#saga-briefing-box');
    if (box) box.style.borderLeftColor = activeBoss ? 'var(--manga-crimson)' : 'var(--manga-gold)';
    const titleEl = container.querySelector('#saga-brief-title');
    if (titleEl) titleEl.textContent = `CH.${activeCh.number}: ${activeCh.title}${activeBoss ? ' · 3-PHASE RAID BOSS' : ''}`;
    const descEl = container.querySelector('#saga-brief-desc');
    if (descEl) descEl.textContent = activeCh.briefing || activeCh.subtitle || '';
    const goalEl = container.querySelector('#saga-brief-goal');
    if (goalEl) {
      goalEl.style.color = activeWhatIf ? '#4ade80' : '#7dd3fc';
      goalEl.textContent = activeLocked
        ? 'CLEAR PRIOR WHAT-IF CONDITION TO UNLOCK'
        : `${activeWhatIf ? 'WHAT-IF CLEARED: ' : 'WHAT-IF SPLIT: '}${activeCh.whatIfGoal || 'Win with S-Rank'}`;
    }
    const launchBtn = container.querySelector('#btn-launch-episode');
    const launchLbl = container.querySelector('#saga-launch-lbl');
    if (launchBtn) launchBtn.disabled = activeLocked;
    if (launchLbl) launchLbl.textContent = activeLocked ? 'LOCKED' : `PLAY CH.${activeCh.number}!`;
  };

  container.querySelector('#btn-saga-back')?.addEventListener('click', () => { synth?.back?.(); onBack?.(); });
  container.querySelectorAll('[data-chid]').forEach((el) => {
    el.addEventListener('mouseenter', () => synth?.hover?.());
    el.addEventListener('click', () => {
      synth?.hover?.();
      state.chapterId = el.dataset.chid;
      const ch = chapters.find((c) => c.id === state.chapterId);
      if (ch) {
        callbacks.onPreviewFighter?.(ch.playerFighter, 0, { slot: 0, rivalId: ch.rivalFighter });
        callbacks.onSwitchZone?.(ch.zoneId);
      }
      patchSagaBriefing();
    });
  });
  container.querySelector('#btn-launch-episode')?.addEventListener('click', () => {
    if (activeLocked) return;
    synth?.confirm?.();
    callbacks.onStartCampaign?.(activeCh);
  });

  patchSagaBriefing();
  return bindMangaSpatialNav(container, { onBack, synth });
}

export function renderShenronShrineStage(container, ctx) {
  const { state, progression, synth, callbacks, onBack, onRerender } = ctx;
  const subTab = state.soulsSubTab || 'shenron';
  const balls = getDragonBallCount(progression);
  const grantedSet = new Set(progression.shenronWishesGranted || progression.wishesGranted || []);
  const owned = new Set(progression.ownedSouls || []);
  const equipped = new Set(progression.equippedSouls || []);
  const achs = new Set(progression.achievements || []);
  const mastery = getMasteryRank(progression?.battlePower || 9001)?.rank || 'D';

  const bodyHtml = () => {
    if (subTab === 'shenron') {
      const orbs = [1, 2, 3, 4, 5, 6, 7].map((n) => `
        <div class="shenron-orb ${n <= balls ? 'lit' : ''}" title="${n}-Star Dragon Ball">
          ${buildStarOrbSvg(n, n <= balls)}
        </div>
      `).join('');
      const wishCards = SHENRON_WISH_CATALOG.map((w) => {
        const granted = grantedSet.has(w.id);
        const canWish = balls >= 7 && !granted;
        return `
          <div class="shenron-wish-card ${granted ? 'granted' : ''}">
            <div>
              <div style="display:flex;justify-content:space-between;gap:6px;align-items:center;">
                <span style="font-family:var(--dbz-display);font-size:12px;color:var(--manga-gold);">${w.title}</span>
                <span class="dbz-badge rank">${w.rewardTag}</span>
              </div>
              <div style="font-size:10px;color:#cbd5e1;margin-top:4px;">${w.desc}</div>
            </div>
            <button class="manga-cta sm ${canWish ? '' : 'sec'}" type="button" data-wish="${w.id}" ${canWish ? '' : 'disabled'}>
              <span>${granted ? 'WISH GRANTED' : balls >= 7 ? 'SUMMON SHENRON!' : `NEED ${7 - balls} MORE BALLS`}</span>
            </button>
          </div>
        `;
      }).join('');
      return `
        <div class="shenron-orb-ring">${orbs}</div>
        <div style="text-align:center;font-size:10px;font-weight:800;letter-spacing:0.12em;color:${balls >= 7 ? 'var(--manga-gold)' : '#94a3b8'};">
          ${balls >= 7 ? 'ALL 7 DRAGON BALLS GATHERED — SPEAK YOUR WISH!' : `COLLECTED ${balls}/7 DRAGON BALLS · EARN VIA S-RANKS, RAIDS, TOURNAMENTS & ONLINE`}
        </div>
        <div class="shenron-wish-grid">${wishCards}</div>
      `;
    }

    if (subTab === 'souls') {
      return `
        <div class="shenron-wish-grid">
          ${Z_SOUL_CATALOG.map((s) => {
            const isOwned = owned.has(s.id);
            const isEq = equipped.has(s.id);
            return `
              <div class="shenron-wish-card" style="border-left-color:${isEq ? '#22c55e' : 'var(--manga-cyan)'};">
                <div>
                  <div style="font-family:var(--dbz-display);font-size:12px;color:${isEq ? 'var(--manga-gold)' : '#fff'};">[${s.tier}] ${s.name}</div>
                  <div style="font-size:10px;color:#94a3b8;margin-top:3px;">${s.desc}</div>
                </div>
                <button class="manga-cta sec" type="button" data-soul="${s.id}" ${!isOwned && (progression.zeni || 0) < s.cost ? 'disabled' : ''}>
                  <span>${isEq ? 'EQUIPPED' : isOwned ? 'EQUIP' : `BUY ${s.cost} Z`}</span>
                </button>
              </div>
            `;
          }).join('')}
        </div>
      `;
    }

    return `
      <div style="padding:9px 12px;background:#0d1326;border:3px solid var(--manga-ink);border-left:5px solid var(--manga-cyan);font-size:11px;font-weight:800;">
        <span class="dbz-badge rank">MASTERY ${mastery}</span>
        TITLE: <span style="color:var(--manga-gold);">${progression.activeTitle || 'Z-FIGHTER ROOKIE'}</span> ·
        WINS: ${progression.wins || 0} · S-RANKS: ${progression.sRanks || 0} · MAX COMBO: ${progression.bestCombo || 0}
      </div>
      <div class="shenron-wish-grid">
        ${ACHIEVEMENTS_CATALOG.map((a) => `
          <div class="shenron-wish-card ${achs.has(a.id) ? 'granted' : ''}" style="opacity:${achs.has(a.id) ? 1 : 0.62};">
            <div style="font-family:var(--dbz-display);font-size:11px;color:${achs.has(a.id) ? 'var(--manga-gold)' : '#cbd5e1'};">${a.title}</div>
            <div style="font-size:9.5px;color:#94a3b8;">${a.desc}</div>
            <div style="font-size:9px;font-weight:800;color:${achs.has(a.id) ? '#4ade80' : '#64748b'};">${achs.has(a.id) ? 'UNLOCKED' : 'LOCKED'}</div>
          </div>
        `).join('')}
      </div>
    `;
  };

  container.className = 'manga-overlay stage-shenron aaa-blade-screen';
  container.innerHTML = `
    <header class="manga-stage-bar manga-stage-enter">
      <div>
        <div class="manga-cutin-sub">ETERNAL DRAGON SHRINE · ZENI ${(progression.zeni || 0).toLocaleString()}</div>
        <div class="manga-cutin-name">SHENRON ALTAR &amp; Z-SOULS</div>
      </div>
      <div class="manga-pill-group">
        <button class="manga-pill gold ${subTab === 'shenron' ? 'active' : ''}" type="button" data-stab="shenron"><span>SHENRON (${balls}/7)</span></button>
        <button class="manga-pill ${subTab === 'souls' ? 'active' : ''}" type="button" data-stab="souls"><span>Z-SOULS (${equipped.size}/3)</span></button>
        <button class="manga-pill ${subTab === 'profile' ? 'active' : ''}" type="button" data-stab="profile"><span>PROFILE (${achs.size}/${ACHIEVEMENTS_CATALOG.length})</span></button>
        <button class="manga-cta sec" id="btn-shrine-back" type="button"><span>BACK TO HUB</span></button>
      </div>
    </header>
    <section class="manga-stage-panel manga-stage-enter">${bodyHtml()}</section>
  `;

  container.querySelector('#btn-shrine-back')?.addEventListener('click', () => { synth?.back?.(); onBack?.(); });
  container.querySelectorAll('[data-stab]').forEach((b) => b.addEventListener('click', () => {
    synth?.hover?.(); state.soulsSubTab = b.dataset.stab; onRerender();
  }));
  container.querySelectorAll('[data-wish]').forEach((b) => b.addEventListener('click', () => {
    const wishId = b.dataset.wish;
    if (getDragonBallCount(progression) < 7) return;
    synth?.confirm?.();
    callbacks.onUiSound?.('shenron_surge', { wishId });
    if (typeof callbacks.onSummonShenron === 'function') {
      callbacks.onSummonShenron(wishId);
    } else {
      progression.dragonBalls = Math.max(0, getDragonBallCount(progression) - 7);
      if (!Array.isArray(progression.shenronWishesGranted)) progression.shenronWishesGranted = [];
      if (!progression.shenronWishesGranted.includes(wishId)) progression.shenronWishesGranted.push(wishId);
      if (wishId === 'wish_zeni_vault') { progression.zeni = (progression.zeni || 0) + 5000; progression.battlePower = (progression.battlePower || 9001) + 2500; }
      callbacks.onSaveProgression?.();
    }
    onRerender();
  }));
  container.querySelectorAll('[data-soul]').forEach((b) => b.addEventListener('click', () => {
    const r = buyOrToggleSoul(progression, b.dataset.soul);
    if (r.ok) {
      callbacks.onUiSound?.('capsule_upgrade');
      callbacks.onSaveProgression?.();
      callbacks.onUpgradePerk?.();
      onRerender();
    }
  }));

  return bindMangaSpatialNav(container, { onBack, synth });
}
