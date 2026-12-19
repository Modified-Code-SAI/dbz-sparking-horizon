/**
 * Step 2: Live 3D Dual Face-Off Fighter & 6-Arena Select Stage (v18.0).
 * Keeps center 3D viewport open for P1 vs P2 live pose choreography; docks opaque manga cut-ins
 * at top corners and bottom bar (7-warrior carousel w/ [1] LEAD / [2] / [3] squad badges +
 * 6 painted stage thumbnail cards).
 * Uses flicker-free partial DOM updates + full Arrows/WASD/Gamepad navigation. Zero emojis.
 */

import { MASTERY_TRIALS } from '../modes/trainingDirector.mjs';
import { getFighterMasteryRank } from '../modes/progressionSystem.mjs';
import {
  getResolvedRoster,
  getResolvedZones,
  getTransformTierNames,
  getPortraitObjectPosition,
  getStageThumbnailPath,
  bindMangaSpatialNav,
  ZONE_UI_META,
  RAID_BOSS_CATALOG,
} from './mangaHubMenu.mjs';

const DIFF_OPTIONS = [
  ['dynamic', 'ADAPTIVE'],
  ['z_fighter', 'CASUAL'],
  ['super_warrior', 'WARRIOR'],
  ['sparking_master', 'MASTER'],
  ['free_roam', 'FREE ROAM'],
];

const shortFighterName = (def) =>
  String(def?.name || 'WARRIOR').replace('FUTURE ', '').replace('TEEN ', '').replace('PERFECT ', 'P.');

/**
 * Pure helper keeping P1 squad normalized with distinct fighters and slot 0 === lead.
 * Clicking an unpicked warrior promotes them to [1] LEAD and shifts prior lead -> [2] -> [3];
 * clicking an existing squad member promotes them to [1] LEAD cleanly.
 */
export function updateSquadSelection(team0 = [], pickedId = 'goku', teamSize = 3, rosterIds = []) {
  const size = Math.max(1, Math.min(3, Number(teamSize) || 1));
  const pool = rosterIds.length ? rosterIds : ['goku', 'vegeta', 'piccolo', 'frieza', 'trunks', 'gohan', 'cell'];
  const clean = [];
  if (pickedId) clean.push(pickedId);
  for (const id of team0 || []) {
    if (id && !clean.includes(id)) clean.push(id);
  }
  for (const id of pool) {
    if (clean.length >= Math.max(3, size)) break;
    if (!clean.includes(id)) clean.push(id);
  }
  return clean.slice(0, Math.max(3, size));
}

function buildStatRowsHtml(prefix) {
  return ['PWR', 'SPD', 'KI', 'DEF']
    .map(
      (k) => `
      <div>
        <div style="display:flex;justify-content:space-between;">
          <span>${k}</span>
          <span data-stat-val="${prefix}-${k}" style="color:var(--manga-gold);">85</span>
        </div>
        <div class="manga-stat-track"><div data-stat-bar="${prefix}-${k}" style="width:85%;"></div></div>
      </div>`
    )
    .join('');
}

function buildFooterHtml(state, progression, isCoop) {
  if (state.subMode === 'tournament') {
    return `
      <div class="manga-dock-row">
        <div class="manga-pill-group">
          <span class="manga-sec-head">TENKAICHI BUDOKAI · 8-WARRIOR KNOCKOUT</span>
          <button class="manga-pill gold ${state.ringOut ? 'active' : ''}" id="btn-ro-on" type="button"><span>RING-OUT: ON</span></button>
          <button class="manga-pill ${!state.ringOut ? 'active' : ''}" id="btn-ro-off" type="button"><span>RING-OUT: OFF</span></button>
        </div>
        <button class="manga-cta sm" id="btn-enter-tourney" type="button"><span>ENTER TOURNAMENT!</span></button>
      </div>`;
  }
  if (state.subMode === 'survival') {
    return `
      <div class="manga-dock-row">
        <div style="font-size:11px;font-weight:800;color:#e2e8f0;">ENDLESS 6-BIOME GAUNTLET · BOSS EVERY 3RD WAVE · <span style="color:var(--manga-gold);">BEST WAVE: ${progression.bestSurvivalWave || 0}</span></div>
        <button class="manga-cta sm" id="btn-start-survival" type="button"><span>START SURVIVAL!</span></button>
      </div>`;
  }
  if (state.subMode === 'training') {
    const done = new Set(progression.trialsCleared || []);
    return `
      <div class="manga-dock-row">
        <div class="manga-pill-group">
          <span class="manga-sec-head">DUMMY:</span>
          ${['stand', 'guard', 'counter', 'active_cpu'].map((b) => `<button class="manga-pill ${state.dummyBehavior === b ? 'active' : ''}" type="button" data-tdum="${b}"><span>${b.replace('_', ' ')}</span></button>`).join('')}
        </div>
        <button class="manga-cta sm" id="btn-free-dojo" type="button"><span>FREE DOJO!</span></button>
      </div>
      <div class="manga-pill-group">${MASTERY_TRIALS.slice(0, 8).map((tr, i) => `<button class="manga-pill ${done.has(tr.id) ? 'gold active' : ''}" type="button" data-tidx="${i}"><span>${tr.index}. ${tr.title}</span></button>`).join('')}</div>`;
  }
  return `
    <div class="manga-dock-row">
      <div class="manga-pill-group">
        ${[['1v1', '1V1 SOLO'], ['2v2', '2V2 TAG'], ['3v3', '3V3 SQUAD'], ['coop_raid', '2P CO-OP RAID']].map(([k, lbl]) => `<button class="manga-pill ${k === 'coop_raid' ? 'boss' : 'gold'} ${state.vsFormat === k ? 'active' : ''}" type="button" data-vsfmt="${k}"><span>${lbl}</span></button>`).join('')}
      </div>
      <div class="manga-pill-group" id="manga-vs-secondary-pills">
        ${buildVsSecondaryPillsHtml(state, isCoop)}
      </div>
      <button class="manga-cta sm" id="btn-enter-solo" type="button"><span>FIGHT!</span></button>
    </div>`;
}

function buildVsSecondaryPillsHtml(state, isCoop) {
  if (isCoop) {
    return RAID_BOSS_CATALOG.map(
      (b) => `<button class="manga-pill boss ${state.raidBossId === b.id ? 'active' : ''}" type="button" data-rboss="${b.id}"><span>${b.name.split(' ')[0]}</span></button>`
    ).join('');
  }
  return DIFF_OPTIONS.map(
    ([k, lbl]) => `<button class="manga-pill ${state.difficulty === k ? 'active' : ''}" type="button" data-diff="${k}"><span>${lbl}</span></button>`
  ).join('');
}

export function renderFighterSelectStage(container, ctx) {
  const { state, progression, synth, callbacks, onBack } = ctx;
  const { ids: fighterIds, map: fightersMap } = getResolvedRoster();
  const { ids: zoneIds, map: zonesMap } = getResolvedZones();

  state.team0 = updateSquadSelection(state.team0, state.fighter0, Math.max(3, state.teamSize || 1), fighterIds);

  const isCoopActive = () => state.subMode === 'vs' && state.vsFormat === 'coop_raid';
  const canPickRival = () => !isCoopActive() && (state.subMode === 'vs' || state.subMode === 'training');

  const rosterCards = fighterIds
    .map((fid) => {
      const def = fightersMap[fid];
      return `
        <button class="manga-char-card" type="button" data-fid="${fid}">
          <span class="manga-char-tag" data-p1tag="${fid}" style="display:none;">P1</span>
          <span class="manga-char-tag p2" data-p2tag="${fid}" style="display:none;">P2</span>
          <img src="${def.portraitPath}" alt="${def.name}" style="object-position:${getPortraitObjectPosition(fid)};" />
          <span>${shortFighterName(def)}</span>
        </button>`;
    })
    .join('');

  const zoneCards = zoneIds
    .map((zid) => {
      const zMeta = ZONE_UI_META[zid] || { shortName: zid.toUpperCase(), accentHex: '#f97316', tag: 'ARENA' };
      const thumb = zMeta.thumb || getStageThumbnailPath(zid);
      return `
        <button class="manga-zone-card" type="button" data-zone="${zid}" style="border-top-color:${zMeta.accentHex};">
          <img class="manga-zone-thumb" src="${thumb}" alt="${zMeta.shortName}" loading="eager" />
          <div class="manga-zone-scrim"></div>
          <div class="manga-zone-meta">
            <div class="manga-zone-title">${zMeta.shortName}</div>
            <div class="manga-zone-tag">${zMeta.tag}</div>
          </div>
        </button>`;
    })
    .join('');

  container.className = 'manga-overlay stage-faceoff aaa-blade-screen';
  container.innerHTML = `
    <div class="manga-faceoff-top manga-stage-enter">
      <section class="manga-cutin p1">
        <div class="manga-cutin-inner">
          <div class="manga-cutin-head">
            <div>
              <div class="manga-cutin-sub" id="fo-p1-sub"></div>
              <div class="manga-cutin-name" id="fo-p1-name"></div>
            </div>
            <div style="display:flex;gap:4px;">
              <button class="manga-pill gold" id="btn-alt-costume" type="button"><span id="fo-alt-lbl">CLASSIC</span></button>
              <button class="manga-pill" id="btn-preview-transform" type="button"><span id="fo-tier-lbl">TIER 0</span></button>
            </div>
          </div>
          <div class="manga-stat-grid">${buildStatRowsHtml('p1')}</div>
        </div>
      </section>

      <div class="manga-vs-badge">
        <div class="manga-vs-pill"><span id="fo-mode-badge">VS</span></div>
      </div>

      <div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px;pointer-events:none;">
        <button class="manga-cta sec" id="btn-faceoff-back" type="button"><span>BACK TO HUB</span></button>
        <section class="manga-cutin p2">
          <div class="manga-cutin-inner">
            <div class="manga-cutin-head">
              <div>
                <div class="manga-cutin-sub" id="fo-p2-sub"></div>
                <div class="manga-cutin-name" id="fo-p2-name"></div>
              </div>
              <button class="manga-pill" id="btn-pick-slot" type="button" style="display:none;"><span id="fo-pick-lbl">PICK P2</span></button>
            </div>
            <div class="manga-stat-grid">${buildStatRowsHtml('p2')}</div>
          </div>
        </section>
      </div>
    </div>

    <section class="manga-bottom-dock manga-stage-enter">
      <div class="manga-sec-head">
        <span id="fo-roster-head">WARRIORS</span>
        <span id="fo-stage-summary" style="color:var(--manga-gold);"></span>
      </div>
      <div class="manga-squad-strip" id="manga-squad-strip"></div>
      <div class="manga-roster-strip" id="grid-p0">${rosterCards}</div>
      <div class="manga-zone-strip" id="grid-zones">${zoneCards}</div>
      ${buildFooterHtml(state, progression, isCoopActive())}
    </section>
  `;

  const $ = (sel) => container.querySelector(sel);
  const $$ = (sel) => container.querySelectorAll(sel);

  const patchStats = (prefix, def) => {
    const st = def?.stats || { power: 85, speed: 85, ki: 85, defense: 85 };
    const pairs = [['PWR', st.power], ['SPD', st.speed], ['KI', st.ki], ['DEF', st.defense]];
    for (const [k, v] of pairs) {
      const valEl = $(`[data-stat-val="${prefix}-${k}"]`);
      const barEl = $(`[data-stat-bar="${prefix}-${k}"]`);
      if (valEl) valEl.textContent = String(v);
      if (barEl) barEl.style.width = `${v}%`;
    }
  };

  let lastSecondaryCoop = isCoopActive();

  const bindSecondaryPills = () => {
    $$('[data-diff]').forEach((b) =>
      b.addEventListener('click', () => {
        synth?.hover?.();
        state.difficulty = b.dataset.diff;
        patchFaceoffUi();
      })
    );
    $$('[data-rboss]').forEach((b) =>
      b.addEventListener('click', () => {
        synth?.hover?.();
        state.raidBossId = b.dataset.rboss;
        const boss = RAID_BOSS_CATALOG.find((x) => x.id === state.raidBossId);
        if (boss) {
          state.zoneId = boss.zoneId;
          callbacks.onSwitchZone?.(boss.zoneId);
        }
        patchFaceoffUi();
      })
    );
  };

  const patchFaceoffUi = () => {
    const isCoop = isCoopActive();
    const allowPickP2 = canPickRival();
    if (!allowPickP2 && state.pickingSlot === 1) state.pickingSlot = 0;

    const p1Def = fightersMap[state.fighter0] || fightersMap.goku;
    const activeBoss = RAID_BOSS_CATALOG.find((b) => b.id === state.raidBossId) || RAID_BOSS_CATALOG[0];
    const p2Def = isCoop
      ? fightersMap[activeBoss.fighterId] || fightersMap.cell || fightersMap.frieza
      : fightersMap[state.fighter1] || fightersMap.vegeta;
    const p1Rank = getFighterMasteryRank(progression, state.fighter0);
    const tierNames = getTransformTierNames(state.fighter0, p1Def);
    const curTier = Math.max(0, Math.min(tierNames.length - 1, state.previewTier || 0));
    const altLabel = p1Def.altCostumes?.[state.alt0] || (state.alt0 ? 'ALT SUIT' : 'CLASSIC');
    const modeBadge =
      state.subMode === 'tournament' ? 'TOURNAMENT'
      : state.subMode === 'survival' ? 'SURVIVAL'
      : state.subMode === 'training' ? 'DOJO'
      : isCoop ? 'CO-OP RAID'
      : state.teamSize > 1 ? `${state.teamSize}V${state.teamSize} TAG` : 'VS';

    $('#fo-p1-sub').textContent = `P1 · RANK ${p1Rank.rank} · ${tierNames[curTier]}`;
    $('#fo-p1-name').textContent = p1Def.name;
    $('#fo-alt-lbl').textContent = altLabel.split(' ')[0];
    $('#fo-tier-lbl').textContent = `TIER ${curTier}`;
    $('#fo-mode-badge').textContent = modeBadge;
    patchStats('p1', p1Def);

    $('#fo-p2-sub').textContent = isCoop
      ? `RAID BOSS · ${activeBoss.tag}`
      : state.subMode === 'training'
        ? `DOJO DUMMY · ${p2Def.subtitle || 'PARTNER'}`
        : `RIVAL · ${p2Def.subtitle || 'CHALLENGER'}`;
    $('#fo-p2-name').textContent = isCoop ? activeBoss.name : p2Def.name;
    patchStats('p2', p2Def);

    const pickBtn = $('#btn-pick-slot');
    if (pickBtn) {
      pickBtn.style.display = allowPickP2 ? 'inline-block' : 'none';
      pickBtn.classList.toggle('active', state.pickingSlot === 1);
      const pickLbl = $('#fo-pick-lbl');
      if (pickLbl) pickLbl.textContent = state.pickingSlot === 1 ? 'PICKING P2' : 'PICK P2';
    }

    const isSquad = state.subMode === 'vs' && state.teamSize > 1 && !isCoop;
    const activeSquad = isSquad ? state.team0.slice(0, state.teamSize) : [state.fighter0];

    $('#fo-roster-head').textContent = isSquad
      ? `WARRIORS (${fighterIds.length}) · CLICK TO SET [1] LEAD / SQUAD (${state.teamSize}V${state.teamSize})`
      : `WARRIORS (${fighterIds.length} PLAYABLE) · SELECT ${state.pickingSlot === 1 && allowPickP2 ? 'RIVAL (P2)' : 'YOUR FIGHTER (P1)'}`;
    $('#fo-stage-summary').textContent = `${p1Def.beamName || 'ULTIMATE'} · ${(zonesMap[state.zoneId]?.name || state.zoneId).toUpperCase()}`;

    const squadStrip = $('#manga-squad-strip');
    if (squadStrip) {
      squadStrip.classList.toggle('show', isSquad);
      if (isSquad) {
        squadStrip.innerHTML =
          '<span style="color:var(--manga-cyan);letter-spacing:0.1em;">ACTIVE SQUAD:</span>' +
          activeSquad
            .map((id, idx) => {
              const nm = shortFighterName(fightersMap[id]);
              return `<span class="manga-squad-chip ${idx === 0 ? 'lead' : ''}">${idx === 0 ? '[1] LEAD' : `[${idx + 1}]`} ${nm}</span>`;
            })
            .join('');
      }
    }

    $$('#grid-p0 [data-fid]').forEach((card) => {
      const fid = card.dataset.fid;
      const squadIdx = activeSquad.indexOf(fid);
      const isLead = fid === state.fighter0;
      const isBenchSquad = isSquad && squadIdx > 0;
      const isP2 = !isCoop && fid === state.fighter1;

      card.classList.toggle('active-p1', isLead);
      card.classList.toggle('active-squad', isBenchSquad);
      card.classList.toggle('active-p2', isP2);

      const p1Tag = card.querySelector(`[data-p1tag="${fid}"]`);
      if (p1Tag) {
        if (isSquad && squadIdx >= 0) {
          p1Tag.style.display = 'inline-block';
          p1Tag.textContent = squadIdx === 0 ? '[1] LEAD' : `[${squadIdx + 1}]`;
          p1Tag.className = `manga-char-tag ${squadIdx === 0 ? 'lead' : 'squad'}`;
        } else if (isLead) {
          p1Tag.style.display = 'inline-block';
          p1Tag.textContent = 'P1';
          p1Tag.className = 'manga-char-tag';
        } else {
          p1Tag.style.display = 'none';
        }
      }
      const p2Tag = card.querySelector(`[data-p2tag="${fid}"]`);
      if (p2Tag) p2Tag.style.display = isP2 ? 'inline-block' : 'none';
    });

    $$('#grid-zones [data-zone]').forEach((card) => {
      card.classList.toggle('active', card.dataset.zone === state.zoneId);
    });

    if (state.subMode === 'vs') {
      $$('[data-vsfmt]').forEach((b) => b.classList.toggle('active', b.dataset.vsfmt === state.vsFormat));
      if (lastSecondaryCoop !== isCoop) {
        lastSecondaryCoop = isCoop;
        const secWrap = $('#manga-vs-secondary-pills');
        if (secWrap) {
          secWrap.innerHTML = buildVsSecondaryPillsHtml(state, isCoop);
          bindSecondaryPills();
        }
      } else {
        $$('[data-diff]').forEach((b) => b.classList.toggle('active', b.dataset.diff === state.difficulty));
        $$('[data-rboss]').forEach((b) => b.classList.toggle('active', b.dataset.rboss === state.raidBossId));
      }
    } else if (state.subMode === 'tournament') {
      $('#btn-ro-on')?.classList.toggle('active', Boolean(state.ringOut));
      $('#btn-ro-off')?.classList.toggle('active', !state.ringOut);
    } else if (state.subMode === 'training') {
      $$('[data-tdum]').forEach((b) => b.classList.toggle('active', b.dataset.tdum === state.dummyBehavior));
    }
  };

  // Bind controls once (ZERO DOM destruction on click!)
  $('#btn-faceoff-back')?.addEventListener('click', () => { synth?.back?.(); onBack?.(); });
  $('#btn-pick-slot')?.addEventListener('click', () => {
    synth?.hover?.();
    state.pickingSlot = state.pickingSlot === 1 ? 0 : 1;
    patchFaceoffUi();
  });
  $('#btn-alt-costume')?.addEventListener('click', () => {
    synth?.hover?.();
    state.alt0 = state.alt0 ? 0 : 1;
    callbacks.onPreviewFighter?.(state.fighter0, state.alt0, { slot: 0, rivalId: state.fighter1, transformTier: state.previewTier });
    patchFaceoffUi();
  });
  $('#btn-preview-transform')?.addEventListener('click', () => {
    const p1Def = fightersMap[state.fighter0] || fightersMap.goku;
    const tierNames = getTransformTierNames(state.fighter0, p1Def);
    synth?.confirm?.();
    state.previewTier = ((state.previewTier || 0) + 1) % tierNames.length;
    callbacks.onUiSound?.('awaken_ready', { fighterId: state.fighter0, tier: state.previewTier });
    callbacks.onPreviewTransform?.(state.fighter0, state.previewTier, state.alt0);
    patchFaceoffUi();
  });

  $$('#grid-p0 [data-fid]').forEach((btn) => {
    btn.addEventListener('mouseenter', () => synth?.hover?.());
    btn.addEventListener('click', () => {
      const fid = btn.dataset.fid;
      callbacks.onUiSound?.('select_fighter', { fighterId: fid });
      if (state.pickingSlot === 1 && canPickRival()) {
        state.fighter1 = fid;
      } else {
        state.fighter0 = fid;
        if (state.teamSize > 1) {
          state.team0 = updateSquadSelection(state.team0, fid, state.teamSize, fighterIds);
        }
      }
      callbacks.onPreviewFighter?.(state.fighter0, state.alt0, { slot: 0, rivalId: state.fighter1, transformTier: state.previewTier });
      callbacks.onMenuStageChange?.('faceoff', { fighter0: state.fighter0, fighter1: state.fighter1, alt0: state.alt0, transformTier: state.previewTier, zoneId: state.zoneId });
      patchFaceoffUi();
    });
  });

  $$('#grid-zones [data-zone]').forEach((btn) => {
    btn.addEventListener('mouseenter', () => synth?.hover?.());
    btn.addEventListener('click', () => {
      state.zoneId = btn.dataset.zone;
      callbacks.onUiSound?.('zone_switch', { zoneId: state.zoneId });
      callbacks.onSwitchZone?.(state.zoneId);
      patchFaceoffUi();
    });
  });

  $$('[data-vsfmt]').forEach((b) =>
    b.addEventListener('click', () => {
      synth?.hover?.();
      state.vsFormat = b.dataset.vsfmt;
      state.teamSize = state.vsFormat === '3v3' ? 3 : state.vsFormat === '2v2' ? 2 : 1;
      if (state.vsFormat === 'coop_raid') state.pickingSlot = 0;
      if (state.teamSize > 1) state.team0 = updateSquadSelection(state.team0, state.fighter0, state.teamSize, fighterIds);
      patchFaceoffUi();
    })
  );
  bindSecondaryPills();

  $('#btn-enter-solo')?.addEventListener('click', () => {
    synth?.confirm?.();
    if (state.vsFormat === 'coop_raid') {
      const boss = RAID_BOSS_CATALOG.find((x) => x.id === state.raidBossId) || RAID_BOSS_CATALOG[0];
      const allyId = fighterIds.find((x) => x !== state.fighter0 && x !== boss.fighterId) || 'gohan';
      const coopCfg = { fighter0: state.fighter0, alt0: state.alt0, allyFighter: allyId, raidBossId: boss.id, bossFighter: boss.fighterId, zoneId: state.zoneId, difficulty: 'sparking_master' };
      if (typeof callbacks.onStartCoopRaid === 'function') callbacks.onStartCoopRaid(coopCfg);
      else callbacks.onStartVs?.({ fighter0: state.fighter0, alt0: state.alt0, fighter1: boss.fighterId, team0: [{ fighterId: state.fighter0, altCostume: state.alt0 }], team1: [boss.fighterId], zoneId: state.zoneId, difficulty: 'sparking_master', raidBossId: boss.id, coopRaid: true });
      return;
    }
    const ordered0 = updateSquadSelection(state.team0, state.fighter0, state.teamSize, fighterIds);
    const team0 = state.teamSize > 1
      ? [{ fighterId: ordered0[0], altCostume: state.alt0 }, ...ordered0.slice(1, state.teamSize)]
      : [{ fighterId: state.fighter0, altCostume: state.alt0 }];
    const team1 = state.teamSize > 1
      ? [state.fighter1, ...fighterIds.filter((x) => x !== state.fighter1).slice(0, state.teamSize - 1)]
      : [state.fighter1];
    callbacks.onStartVs?.({ fighter0: state.fighter0, alt0: state.alt0, fighter1: state.fighter1, team0, team1, zoneId: state.zoneId, difficulty: state.difficulty, ringOutEnabled: state.zoneId === 'tournament' });
  });

  $('#btn-ro-on')?.addEventListener('click', () => { synth?.hover?.(); state.ringOut = true; patchFaceoffUi(); });
  $('#btn-ro-off')?.addEventListener('click', () => { synth?.hover?.(); state.ringOut = false; patchFaceoffUi(); });
  $('#btn-enter-tourney')?.addEventListener('click', () => { synth?.confirm?.(); callbacks.onStartTournament?.({ playerFighterId: state.fighter0, playerAltCostume: state.alt0, ringOutEnabled: state.ringOut, zoneId: 'tournament' }); });
  $('#btn-start-survival')?.addEventListener('click', () => { synth?.confirm?.(); callbacks.onStartSurvival?.({ playerFighterId: state.fighter0, playerAltCostume: state.alt0 }); });
  $$('[data-tdum]').forEach((b) => b.addEventListener('click', () => { synth?.hover?.(); state.dummyBehavior = b.dataset.tdum; patchFaceoffUi(); }));
  $('#btn-free-dojo')?.addEventListener('click', () => { synth?.confirm?.(); callbacks.onStartTraining?.({ trialIdx: -1, fighter0: state.fighter0, alt0: state.alt0, fighter1: state.fighter1, zoneId: state.zoneId || 'time_chamber', dummyBehavior: state.dummyBehavior }); });
  $$('[data-tidx]').forEach((el) => el.addEventListener('click', () => { synth?.confirm?.(); const idx = Number(el.dataset.tidx); callbacks.onStartTraining?.({ trialIdx: idx, fighter0: state.fighter0, alt0: state.alt0, fighter1: state.fighter1, zoneId: 'time_chamber', dummyBehavior: MASTERY_TRIALS[idx]?.dummyBehavior || 'stand' }); }));

  patchFaceoffUi();
  return bindMangaSpatialNav(container, { onBack, synth });
}
