/**
 * Step 2: Live 3D Dual Face-Off Fighter & 6-Arena Select + Online / 2P Co-Op Raid Stage (v17.0).
 * Keeps center 3D viewport open for P1 vs P2 live pose choreography; docks opaque manga cards
 * at top corners (comic-splash cut-ins) and bottom bar (7-warrior carousel + 6-arena strip).
 */

import { MASTERY_TRIALS } from '../modes/trainingDirector.mjs';
import { getFighterMasteryRank } from '../modes/progressionSystem.mjs';
import {
  getResolvedRoster,
  getResolvedZones,
  getTransformTierNames,
  getPortraitObjectPosition,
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

const buildCutInStats = (def) => {
  const st = def?.stats || { power: 85, speed: 85, ki: 85, defense: 85 };
  return [['PWR', st.power], ['SPD', st.speed], ['KI', st.ki], ['DEF', st.defense]]
    .map(([k, v]) => `<div><div style="display:flex;justify-content:space-between;"><span>${k}</span><span style="color:var(--manga-gold);">${v}</span></div><div class="manga-stat-track"><div style="width:${v}%;"></div></div></div>`)
    .join('');
};

function buildInviteUrl(roomCode, relayUrl = '') {
  const clean = String(roomCode || '').replace(/^ROOM\s+/i, '').trim();
  if (!clean || typeof window === 'undefined') return '';
  try {
    const u = new URL(window.location.href);
    u.search = '';
    u.searchParams.set('room', clean);
    if (relayUrl) u.searchParams.set('relay', relayUrl);
    return u.toString();
  } catch (_) {
    return `?room=${encodeURIComponent(clean)}`;
  }
}

function buildFooterHtml(state, progression, isCoop) {
  if (state.subMode === 'online') {
    const bossPills = state.onlineMode === 'coop_raid'
      ? `<div class="manga-pill-group">${RAID_BOSS_CATALOG.map((b) => `<button class="manga-pill boss ${state.raidBossId === b.id ? 'active' : ''}" type="button" data-rboss="${b.id}"><span>${b.name}</span></button>`).join('')}</div>`
      : '';
    const st = state.onlineStatus || {};
    const roomTxt = st.roomCode ? `ROOM ${st.roomCode}` : '';
    const statusTxt = st.error ? `ERROR: ${st.error}` : st.waiting ? `WAITING · ${st.roomCode || ''}` : st.transport ? `${st.transport} · ${st.rttMs || 1} MS` : '4-TIER ROLLBACK & WEBRTC READY';
    return `
      <div class="manga-dock-row">
        <div class="manga-pill-group">
          <button class="manga-pill ${state.onlineMode === 'pvp_1v1' ? 'active' : ''}" type="button" data-onmode="pvp_1v1"><span>1V1 PVP</span></button>
          <button class="manga-pill gold ${state.onlineMode === 'pvp_3v3' ? 'active' : ''}" type="button" data-onmode="pvp_3v3"><span>3V3 PVP</span></button>
          <button class="manga-pill boss ${state.onlineMode === 'coop_raid' ? 'active' : ''}" type="button" data-onmode="coop_raid"><span>2P CO-OP RAID</span></button>
        </div>
        <div style="display:flex;align-items:center;gap:8px;font-size:10px;font-weight:800;color:var(--manga-cyan);">
          <span id="dbz-online-status">${statusTxt}</span>
          <span id="dbz-room-code-display" style="font-family:var(--dbz-display);color:var(--manga-gold);">${roomTxt}</span>
          <button class="manga-pill gold" id="btn-copy-room" type="button" style="display:${roomTxt ? 'inline-block' : 'none'};"><span>COPY INVITE URL</span></button>
        </div>
      </div>
      ${bossPills}
      <div class="manga-dock-row">
        <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
          <button class="manga-cta sm" id="btn-quick-match" type="button"><span>QUICK MATCH</span></button>
          <button class="manga-cta sec" id="btn-create-room" type="button"><span>CREATE ROOM</span></button>
          <input class="dbz-input" id="input-room-code" placeholder="Z-1234" maxlength="8" value="${String(state.pendingRoomCode || '').replace(/"/g, '&quot;')}" />
          <button class="manga-cta sec" id="btn-join-room" type="button"><span>JOIN</span></button>
          <button class="manga-pill" id="btn-refresh-rooms" type="button"><span>OPEN ROOMS</span></button>
        </div>
        <input class="dbz-input-wide" id="input-relay-url" style="max-width:250px;" placeholder="wss://relay.example/ws (auto)" value="${String(state.relayUrl || '').replace(/"/g, '&quot;')}" />
      </div>
      <div id="dbz-open-rooms-list" style="display:flex;flex-wrap:wrap;gap:6px;font-size:10px;color:#94a3b8;"></div>`;
  }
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
      <div class="manga-pill-group">
        ${isCoop
          ? RAID_BOSS_CATALOG.map((b) => `<button class="manga-pill boss ${state.raidBossId === b.id ? 'active' : ''}" type="button" data-rboss="${b.id}"><span>${b.name.split(' ')[0]}</span></button>`).join('')
          : DIFF_OPTIONS.map(([k, lbl]) => `<button class="manga-pill ${state.difficulty === k ? 'active' : ''}" type="button" data-diff="${k}"><span>${lbl}</span></button>`).join('')}
      </div>
      <button class="manga-cta sm" id="btn-enter-solo" type="button"><span>FIGHT!</span></button>
    </div>`;
}

export function renderFighterSelectStage(container, ctx) {
  const { state, progression, synth, callbacks, onBack, onRerender, saveRelayUrl } = ctx;
  const { ids: fighterIds, map: fightersMap } = getResolvedRoster();
  const { ids: zoneIds, map: zonesMap } = getResolvedZones();

  const p1Def = fightersMap[state.fighter0] || fightersMap.goku;
  const isCoop = (state.subMode === 'online' && state.onlineMode === 'coop_raid') || (state.subMode === 'vs' && state.vsFormat === 'coop_raid');
  const activeBoss = RAID_BOSS_CATALOG.find((b) => b.id === state.raidBossId) || RAID_BOSS_CATALOG[0];
  const p2Def = isCoop ? (fightersMap[activeBoss.fighterId] || fightersMap.cell || fightersMap.frieza) : (fightersMap[state.fighter1] || fightersMap.vegeta);
  const p1Rank = getFighterMasteryRank(progression, state.fighter0);
  const tierNames = getTransformTierNames(state.fighter0, p1Def);
  const curTier = Math.max(0, Math.min(tierNames.length - 1, state.previewTier || 0));
  const altLabel = p1Def.altCostumes?.[state.alt0] || (state.alt0 ? 'ALT SUIT' : 'CLASSIC');
  const modeBadge =
    state.subMode === 'online' ? (state.onlineMode === 'coop_raid' ? '2P CO-OP RAID' : state.onlineMode === 'pvp_3v3' ? '3V3 ONLINE' : '1V1 ONLINE')
    : state.subMode === 'tournament' ? 'TOURNAMENT'
    : state.subMode === 'survival' ? 'SURVIVAL'
    : state.subMode === 'training' ? 'DOJO'
    : isCoop ? 'CO-OP RAID' : 'VS';

  const rosterCards = fighterIds.map((fid) => {
    const def = fightersMap[fid];
    const isP1 = fid === state.fighter0 || (state.teamSize > 1 && state.team0.slice(0, state.teamSize).includes(fid));
    const isP2 = !isCoop && fid === state.fighter1;
    return `<button class="manga-char-card ${isP1 ? 'active-p1' : ''} ${isP2 ? 'active-p2' : ''}" type="button" data-fid="${fid}">${isP1 ? '<span class="manga-char-tag">P1</span>' : ''}${isP2 ? '<span class="manga-char-tag p2">P2</span>' : ''}<img src="${def.portraitPath}" alt="${def.name}" style="object-position:${getPortraitObjectPosition(fid)};" /><span>${shortFighterName(def)}</span></button>`;
  }).join('');

  const zoneCards = zoneIds.map((zid) => {
    const zMeta = ZONE_UI_META[zid] || { shortName: zid.toUpperCase(), accentHex: '#f97316', tag: 'ARENA' };
    return `<button class="manga-zone-card ${zid === state.zoneId ? 'active' : ''}" type="button" data-zone="${zid}" style="border-top-color:${zMeta.accentHex};"><div class="manga-zone-title">${zMeta.shortName}</div><div class="manga-zone-tag">${zMeta.tag}</div></button>`;
  }).join('');

  container.className = 'manga-overlay stage-faceoff aaa-blade-screen';
  container.innerHTML = `
    <div class="manga-faceoff-top">
      <section class="manga-cutin p1">
        <div class="manga-cutin-inner">
          <div class="manga-cutin-head">
            <div><div class="manga-cutin-sub">P1 · RANK ${p1Rank.rank} · ${tierNames[curTier]}</div><div class="manga-cutin-name">${p1Def.name}</div></div>
            <div style="display:flex;gap:4px;">
              <button class="manga-pill gold" id="btn-alt-costume" type="button"><span>${altLabel.split(' ')[0]}</span></button>
              <button class="manga-pill" id="btn-preview-transform" type="button"><span>TIER ${curTier}</span></button>
            </div>
          </div>
          <div class="manga-stat-grid">${buildCutInStats(p1Def)}</div>
        </div>
      </section>
      <div class="manga-vs-badge">
        <div class="manga-vs-pill"><span>${modeBadge}</span></div>
      </div>
      <div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px;pointer-events:none;">
        <button class="manga-cta sec" id="btn-faceoff-back" type="button"><span>BACK TO HUB</span></button>
        <section class="manga-cutin p2">
          <div class="manga-cutin-inner">
            <div class="manga-cutin-head">
              <div><div class="manga-cutin-sub">${isCoop ? `RAID BOSS · ${activeBoss.tag}` : `RIVAL · ${p2Def.subtitle || 'CHALLENGER'}`}</div><div class="manga-cutin-name">${isCoop ? activeBoss.name : p2Def.name}</div></div>
              ${!isCoop && state.subMode === 'vs' ? `<button class="manga-pill ${state.pickingSlot === 1 ? 'active' : ''}" id="btn-pick-slot" type="button"><span>${state.pickingSlot === 1 ? 'PICKING P2' : 'PICK P2'}</span></button>` : ''}
            </div>
            <div class="manga-stat-grid">${buildCutInStats(p2Def)}</div>
          </div>
        </section>
      </div>
    </div>
    <section class="manga-bottom-dock">
      <div class="manga-sec-head">
        <span>WARRIORS (${fighterIds.length} PLAYABLE) · SELECT ${state.pickingSlot === 1 && !isCoop ? 'RIVAL (P2)' : 'YOUR FIGHTER (P1)'}</span>
        <span style="color:var(--manga-gold);">${p1Def.beamName || 'ULTIMATE'} · ${(zonesMap[state.zoneId]?.name || state.zoneId).toUpperCase()}</span>
      </div>
      <div class="manga-roster-strip" id="grid-p0">${rosterCards}</div>
      <div class="manga-zone-strip" id="grid-zones">${zoneCards}</div>
      ${buildFooterHtml(state, progression, isCoop)}
    </section>
  `;

  const $ = (sel) => container.querySelector(sel);
  const $$ = (sel) => container.querySelectorAll(sel);
  $('#btn-faceoff-back')?.addEventListener('click', () => { synth?.back?.(); onBack?.(); });
  $('#btn-pick-slot')?.addEventListener('click', () => { synth?.hover?.(); state.pickingSlot = state.pickingSlot === 1 ? 0 : 1; onRerender(); });
  $('#btn-alt-costume')?.addEventListener('click', () => {
    synth?.hover?.(); state.alt0 = state.alt0 ? 0 : 1;
    callbacks.onPreviewFighter?.(state.fighter0, state.alt0, { slot: 0, rivalId: state.fighter1, transformTier: state.previewTier });
    onRerender();
  });
  $('#btn-preview-transform')?.addEventListener('click', () => {
    synth?.confirm?.(); state.previewTier = ((state.previewTier || 0) + 1) % tierNames.length;
    callbacks.onUiSound?.('awaken_ready', { fighterId: state.fighter0, tier: state.previewTier });
    callbacks.onPreviewTransform?.(state.fighter0, state.previewTier, state.alt0);
    onRerender();
  });

  $$('#grid-p0 [data-fid]').forEach((btn) => {
    btn.addEventListener('mouseenter', () => synth?.hover?.());
    btn.addEventListener('click', () => {
      const fid = btn.dataset.fid;
      callbacks.onUiSound?.('select_fighter', { fighterId: fid });
      if (state.pickingSlot === 1 && !isCoop && state.subMode === 'vs') state.fighter1 = fid;
      else {
        state.fighter0 = fid;
        if (state.teamSize > 1) {
          const cur = state.team0.slice(0, state.teamSize);
          if (!cur.includes(fid)) { cur.shift(); cur.push(fid); state.team0 = cur; }
        }
      }
      callbacks.onPreviewFighter?.(state.fighter0, state.alt0, { slot: 0, rivalId: state.fighter1, transformTier: state.previewTier });
      callbacks.onMenuStageChange?.('faceoff', { fighter0: state.fighter0, fighter1: state.fighter1, alt0: state.alt0, transformTier: state.previewTier, zoneId: state.zoneId });
      onRerender();
    });
  });

  $$('#grid-zones [data-zone]').forEach((btn) => btn.addEventListener('click', () => {
    state.zoneId = btn.dataset.zone;
    callbacks.onUiSound?.('zone_switch', { zoneId: state.zoneId });
    callbacks.onSwitchZone?.(state.zoneId);
    onRerender();
  }));

  $$('[data-vsfmt]').forEach((b) => b.addEventListener('click', () => {
    synth?.hover?.(); state.vsFormat = b.dataset.vsfmt;
    state.teamSize = state.vsFormat === '3v3' ? 3 : state.vsFormat === '2v2' ? 2 : 1;
    if (state.vsFormat === 'coop_raid') state.pickingSlot = 0;
    onRerender();
  }));
  $$('[data-diff]').forEach((b) => b.addEventListener('click', () => { synth?.hover?.(); state.difficulty = b.dataset.diff; onRerender(); }));
  $$('[data-rboss]').forEach((b) => b.addEventListener('click', () => {
    synth?.hover?.(); state.raidBossId = b.dataset.rboss;
    const boss = RAID_BOSS_CATALOG.find((x) => x.id === state.raidBossId);
    if (boss) { state.zoneId = boss.zoneId; callbacks.onSwitchZone?.(boss.zoneId); }
    onRerender();
  }));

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
    const extras0 = state.team0.filter((x) => x !== state.fighter0);
    for (const fid of fighterIds) if (fid !== state.fighter0 && !extras0.includes(fid)) extras0.push(fid);
    const team0 = state.teamSize > 1 ? [{ fighterId: state.fighter0, altCostume: state.alt0 }, ...extras0.slice(0, state.teamSize - 1)] : [{ fighterId: state.fighter0, altCostume: state.alt0 }];
    const team1 = state.teamSize > 1 ? [state.fighter1, ...fighterIds.filter((x) => x !== state.fighter1).slice(0, state.teamSize - 1)] : [state.fighter1];
    callbacks.onStartVs?.({ fighter0: state.fighter0, alt0: state.alt0, fighter1: state.fighter1, team0, team1, zoneId: state.zoneId, difficulty: state.difficulty, ringOutEnabled: state.zoneId === 'tournament' });
  });

  $$('[data-onmode]').forEach((b) => b.addEventListener('click', () => {
    synth?.hover?.(); state.onlineMode = b.dataset.onmode;
    state.onlineTeamSize = state.onlineMode === 'pvp_3v3' ? 3 : 1;
    onRerender();
  }));
  const relayInp = $('#input-relay-url');
  relayInp?.addEventListener('change', () => { state.relayUrl = relayInp.value.trim(); saveRelayUrl?.(state.relayUrl); callbacks.onRelayUrlChange?.(state.relayUrl); });
  const getNetPayload = () => {
    const relayUrl = (relayInp?.value || state.relayUrl || '').trim();
    state.relayUrl = relayUrl; saveRelayUrl?.(relayUrl);
    const extras = state.team0.filter((x) => x !== state.fighter0);
    for (const fid of fighterIds) if (fid !== state.fighter0 && !extras.includes(fid)) extras.push(fid);
    return { fighterId: state.fighter0, team: state.onlineMode === 'pvp_3v3' ? [state.fighter0, ...extras.slice(0, 2)] : [state.fighter0], teamSize: state.onlineTeamSize, mode: state.onlineMode, raidBossId: state.onlineMode === 'coop_raid' ? state.raidBossId : null, zoneId: state.zoneId, relayUrl };
  };
  $('#btn-quick-match')?.addEventListener('click', () => { synth?.confirm?.(); callbacks.onQuickMatch?.(getNetPayload()); });
  $('#btn-create-room')?.addEventListener('click', () => { synth?.confirm?.(); callbacks.onCreateRoom?.(getNetPayload()); });
  $('#btn-join-room')?.addEventListener('click', () => { synth?.confirm?.(); const code = $('#input-room-code')?.value || ''; state.pendingRoomCode = code; callbacks.onJoinRoom?.({ ...getNetPayload(), roomCode: code }); });
  $('#btn-copy-room')?.addEventListener('click', () => {
    const code = state.onlineStatus?.roomCode || $('#dbz-room-code-display')?.textContent?.replace('ROOM ', '').trim();
    const url = state.onlineStatus?.inviteUrl || buildInviteUrl(code, state.relayUrl);
    if (url && navigator.clipboard) navigator.clipboard.writeText(url).catch(() => {});
    callbacks.onCopyInviteLink?.(url, code);
    const btn = $('#btn-copy-room span');
    if (btn) { btn.textContent = 'COPIED LINK!'; setTimeout(() => { btn.textContent = 'COPY INVITE URL'; }, 1600); }
    synth?.confirm?.();
  });
  $('#btn-refresh-rooms')?.addEventListener('click', async () => {
    synth?.hover?.();
    const rooms = (await callbacks.onRefreshRooms?.()) || [];
    const listEl = $('#dbz-open-rooms-list');
    if (!listEl) return;
    if (!rooms.length) { listEl.textContent = 'No open rooms yet — Create Room or Quick Match!'; return; }
    listEl.innerHTML = rooms.map((r) => `<button class="manga-pill" type="button" data-jcode="${r.code}"><span>${r.code} · ${(r.zoneId || 'wasteland').toUpperCase()} · ${r.mode === 'coop_raid' ? 'CO-OP' : r.teamSize === 3 ? '3V3' : '1V1'} (${r.players}/${r.maxPlayers})</span></button>`).join('');
    listEl.querySelectorAll('[data-jcode]').forEach((el) => el.addEventListener('click', () => { synth?.confirm?.(); callbacks.onJoinRoom?.({ ...getNetPayload(), roomCode: el.dataset.jcode }); }));
  });

  $('#btn-ro-on')?.addEventListener('click', () => { synth?.hover?.(); state.ringOut = true; onRerender(); });
  $('#btn-ro-off')?.addEventListener('click', () => { synth?.hover?.(); state.ringOut = false; onRerender(); });
  $('#btn-enter-tourney')?.addEventListener('click', () => { synth?.confirm?.(); callbacks.onStartTournament?.({ playerFighterId: state.fighter0, playerAltCostume: state.alt0, ringOutEnabled: state.ringOut, zoneId: 'tournament' }); });
  $('#btn-start-survival')?.addEventListener('click', () => { synth?.confirm?.(); callbacks.onStartSurvival?.({ playerFighterId: state.fighter0, playerAltCostume: state.alt0 }); });
  $$('[data-tdum]').forEach((b) => b.addEventListener('click', () => { synth?.hover?.(); state.dummyBehavior = b.dataset.tdum; onRerender(); }));
  $('#btn-free-dojo')?.addEventListener('click', () => { synth?.confirm?.(); callbacks.onStartTraining?.({ trialIdx: -1, fighter0: state.fighter0, alt0: state.alt0, fighter1: state.fighter1, zoneId: state.zoneId || 'time_chamber', dummyBehavior: state.dummyBehavior }); });
  $$('[data-tidx]').forEach((el) => el.addEventListener('click', () => { synth?.confirm?.(); const idx = Number(el.dataset.tidx); callbacks.onStartTraining?.({ trialIdx: idx, fighter0: state.fighter0, alt0: state.alt0, fighter1: state.fighter1, zoneId: 'time_chamber', dummyBehavior: MASTERY_TRIALS[idx]?.dummyBehavior || 'stand' }); }));
}
