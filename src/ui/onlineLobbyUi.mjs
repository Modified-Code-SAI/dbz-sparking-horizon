/**
 * Step 2B: Dedicated Online & Co-Op Rollback Lobby Screen (v18.0, <= 340 lines).
 * Honest Network Transport Status Pill, Mode/Boss/Fighter/Arena setup, CREATE ROOM, QUICK MATCH,
 * Z-XXXX Join, auto-populating Live Open Rooms, Active Waiting Room & collapsible Custom Relay.
 * Zero Unicode emojis anywhere.
 */

import {
  getResolvedRoster, getResolvedZones, getPortraitObjectPosition,
  getStageThumbnailPath, bindMangaSpatialNav, ZONE_UI_META, RAID_BOSS_CATALOG,
} from './mangaHubMenu.mjs';
import { updateSquadSelection } from './fighterSelectStage.mjs';

const EMOJI_RE = /\p{Extended_Pictographic}/gu;
const clean = (s) => String(s || '').replace(EMOJI_RE, '').trim();
const shortName = (def) => String(def?.name || 'WARRIOR').replace('FUTURE ', '').replace('TEEN ', '').replace('PERFECT ', 'P.');

export function formatOnlineTransportBadge(status = {}) {
  const st = status || {};
  const err = clean(st.error || '');
  const rawTr = clean(st.transport || st.transportTier || '');
  const lo = rawTr.toLowerCase();
  const isLocalOnly = Boolean(st.isLocalOnly || lo.includes('local') || lo.includes('broadcast'));
  if (err) return { text: isLocalOnly ? 'LOCAL SAME-PC ONLY — REMOTE FRIENDS CANNOT JOIN' : 'CONNECTION ERROR', tone: isLocalOnly ? 'warn' : 'error', isLocalOnly, errorText: err };
  if (isLocalOnly) return { text: 'LOCAL SAME-PC ONLY — REMOTE FRIENDS CANNOT JOIN', tone: 'warn', isLocalOnly: true, errorText: '' };
  if (st.connecting || (!st.connected && !rawTr)) return { text: 'CONNECTING...', tone: 'connecting', isLocalOnly: false, errorText: '' };
  const rtt = Number(st.rttMs) > 0 ? Math.round(st.rttMs) : 0;
  if (lo.includes('websocket') || lo.includes('relay') || lo.includes('ws')) return { text: `WS RELAY · ${Math.max(1, rtt || 1)} MS`, tone: 'ready', isLocalOnly: false, errorText: '' };
  if (lo.includes('webrtc') || lo.includes('internet') || lo.includes('serverless') || st.connected) return { text: rtt > 0 ? `INTERNET P2P · ${rtt} MS` : 'INTERNET P2P · READY', tone: 'ready', isLocalOnly: false, errorText: '' };
  return { text: 'CONNECTING...', tone: 'connecting', isLocalOnly: false, errorText: '' };
}

export function normalizeOpenRooms(rooms = []) {
  if (!Array.isArray(rooms)) return [];
  return rooms.filter((r) => r && (r.code || r.roomCode)).map((r) => {
    const mode = r.mode || (r.teamSize === 3 ? 'pvp_3v3' : 'pvp_1v1');
    return {
      code: clean(r.code || r.roomCode).toUpperCase(), mode,
      modeTag: mode === 'coop_raid' ? '2P CO-OP' : mode === 'pvp_3v3' ? '3V3' : '1V1',
      zoneId: r.zoneId || 'wasteland', hostFighter: r.hostFighter || r.fighterId || 'goku',
      players: Number.isFinite(r.players) ? r.players : 1, maxPlayers: Number.isFinite(r.maxPlayers) ? r.maxPlayers : 2,
    };
  });
}

function buildInviteUrl(roomCode, relayUrl = '', mode = 'pvp_1v1', raidBossId = null, zoneId = 'wasteland') {
  const code = clean(roomCode).replace(/^ROOM\s+/i, '');
  if (!code || typeof window === 'undefined') return '';
  try {
    const u = new URL(window.location.href);
    u.search = '';
    u.searchParams.set('room', code);
    if (relayUrl) u.searchParams.set('relay', relayUrl);
    if (mode && mode !== 'pvp_1v1') u.searchParams.set('mode', mode);
    if (mode === 'coop_raid' && raidBossId) u.searchParams.set('boss', raidBossId);
    if (zoneId) u.searchParams.set('zone', zoneId);
    return u.toString();
  } catch (_) {
    return `?room=${encodeURIComponent(code)}`;
  }
}

export function renderOnlineLobbyStage(container, ctx) {
  const { state, synth, callbacks, onBack, saveRelayUrl } = ctx;
  const { ids: fighterIds, map: fightersMap } = getResolvedRoster();
  const { ids: zoneIds } = getResolvedZones();

  state.team0 = updateSquadSelection(state.team0, state.fighter0, 3, fighterIds);
  state.lobbyLocalReady = Boolean(state.lobbyLocalReady);
  let relayDrawerOpen = Boolean(state.relayUrl);

  const rosterHtml = fighterIds.map((fid) => {
    const def = fightersMap[fid];
    return `<button class="manga-char-card" type="button" data-fid="${fid}"><span class="manga-char-tag" data-p1tag="${fid}" style="display:none;">P1</span><img src="${def.portraitPath}" alt="${def.name}" style="object-position:${getPortraitObjectPosition(fid)};" /><span>${shortName(def)}</span></button>`;
  }).join('');

  const zoneHtml = zoneIds.map((zid) => {
    const zm = ZONE_UI_META[zid] || { shortName: zid.toUpperCase(), accentHex: '#f97316', tag: 'ARENA' };
    return `<button class="manga-zone-card" type="button" data-zone="${zid}" style="border-top-color:${zm.accentHex};"><img class="manga-zone-thumb" src="${zm.thumb || getStageThumbnailPath(zid)}" alt="${zm.shortName}" loading="eager" /><div class="manga-zone-scrim"></div><div class="manga-zone-meta"><div class="manga-zone-title">${zm.shortName}</div><div class="manga-zone-tag">${zm.tag}</div></div></button>`;
  }).join('');

  const bossHtml = RAID_BOSS_CATALOG.map((b) => `<button class="manga-pill boss" type="button" data-rboss="${b.id}"><span>${b.name}</span></button>`).join('');

  container.className = 'manga-overlay stage-online aaa-blade-screen';
  container.innerHTML = `
    <header class="manga-stage-bar manga-stage-enter">
      <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
        <div>
          <div class="manga-cutin-sub">CROSS-INTERNET WEBRTC P2P · 6-FRAME ROLLBACK</div>
          <div class="manga-cutin-name">ONLINE &amp; CO-OP LOBBY</div>
        </div>
        <div class="online-net-pill connecting" id="dbz-net-status" role="status" aria-live="polite">
          <span><i class="online-net-led"></i><b id="dbz-net-status-txt">CONNECTING...</b></span>
        </div>
      </div>
      <div style="display:flex;align-items:center;gap:8px;">
        <span id="dbz-online-status" style="font-size:10px;font-weight:800;color:#7dd3fc;letter-spacing:0.08em;"></span>
        <button class="manga-cta sec" id="btn-online-back" type="button"><span>BACK TO HUB</span></button>
      </div>
    </header>
    <main class="manga-online-layout manga-stage-enter">
      <section class="online-panel gold-top" aria-label="Online Setup">
        <div class="manga-sec-head"><span>MATCH MODE</span><span id="online-mode-hint" style="color:var(--manga-gold);">1V1 ROLLBACK VERSUS</span></div>
        <div class="manga-pill-group">
          <button class="manga-pill" type="button" data-onmode="pvp_1v1"><span>1V1 PVP</span></button>
          <button class="manga-pill gold" type="button" data-onmode="pvp_3v3"><span>3V3 SQUAD</span></button>
          <button class="manga-pill boss" type="button" data-onmode="coop_raid"><span>2P CO-OP RAID</span></button>
        </div>
        <div id="online-boss-wrap" style="display:none;flex-direction:column;gap:5px;">
          <div class="manga-sec-head"><span>SELECT RAID BOSS</span></div>
          <div class="manga-pill-group">${bossHtml}</div>
        </div>
        <div class="manga-sec-head"><span id="online-fighter-head">YOUR WARRIOR</span><span id="online-fighter-name" style="color:var(--manga-gold);">GOKU</span></div>
        <div class="manga-roster-strip" id="grid-p0">${rosterHtml}</div>
        <div class="manga-sec-head"><span>BATTLE ARENA</span><span id="online-zone-name" style="color:var(--manga-gold);">CELL GAMES</span></div>
        <div class="manga-zone-strip" id="grid-zones">${zoneHtml}</div>
      </section>
      <section class="online-panel" aria-label="Room Browser and Waiting Room">
        <div class="online-error-strip" id="online-error-strip"></div>
        <div class="online-waiting-panel" id="dbz-waiting-room-panel">
          <div class="online-room-banner">
            <div><div style="font-size:9px;font-weight:800;letter-spacing:0.16em;color:var(--manga-cyan);">ACTIVE WAITING ROOM</div><div class="online-code-hero" id="dbz-room-code-display">ROOM Z-0000</div></div>
            <div style="display:flex;flex-direction:column;align-items:flex-end;gap:5px;">
              <span id="online-wait-rtt" style="font-size:10px;font-weight:800;color:#7dd3fc;">PING -- MS</span>
              <button class="manga-pill gold" id="btn-copy-invite" type="button"><span>COPY INVITE LINK</span></button>
            </div>
          </div>
          <div class="online-local-warning" id="online-wait-local-warn">LOCAL SAME-PC ONLY — REMOTE FRIENDS CANNOT JOIN. OPEN A 2ND TAB ON THIS PC TO TEST.</div>
          <div class="online-matchup-grid">
            <div class="online-slot-card" id="online-slot-host">
              <img id="online-host-img" src="./assets/ui/portrait_goku.png" alt="Host" />
              <div class="online-slot-info"><span class="online-slot-role">HOST (P1)</span><span class="online-slot-name" id="online-host-name">GOKU</span><span class="online-slot-state" id="online-host-ready">PREPARING</span></div>
            </div>
            <div class="manga-vs-pill" style="font-size:13px;padding:3px 10px;"><span id="online-wait-vs">VS</span></div>
            <div class="online-slot-card guest" id="online-slot-guest">
              <div class="online-slot-placeholder" id="online-guest-ph">?</div>
              <img id="online-guest-img" src="./assets/ui/portrait_vegeta.png" alt="Guest" style="display:none;" />
              <div class="online-slot-info"><span class="online-slot-role" id="online-guest-role">CHALLENGER (P2)</span><span class="online-slot-name" id="online-guest-name">WAITING...</span><span class="online-slot-state" id="online-guest-ready">OPEN SLOT</span></div>
            </div>
          </div>
          <div class="online-action-row" style="justify-content:space-between;">
            <button class="manga-cta sm" id="btn-lobby-ready" type="button"><span>READY / START</span></button>
            <button class="manga-cta danger" id="btn-cancel-room" type="button"><span>CANCEL / LEAVE ROOM</span></button>
          </div>
        </div>
        <div id="online-browse-panel" style="display:flex;flex-direction:column;gap:9px;">
          <div class="manga-sec-head"><span>HOST OR MATCHMAKE</span></div>
          <div class="online-action-row">
            <button class="manga-cta sm" id="btn-create-room" type="button"><span>CREATE ROOM</span></button>
            <button class="manga-cta sm sec" id="btn-quick-match" type="button"><span>QUICK MATCH</span></button>
          </div>
          <div class="manga-sec-head"><span>JOIN BY ROOM CODE</span></div>
          <div class="online-action-row">
            <input class="dbz-input" id="input-room-code" placeholder="Z-1234" maxlength="8" value="${clean(state.pendingRoomCode || '').replace(/"/g, '&quot;')}" />
            <button class="manga-cta sec" id="btn-join-room" type="button"><span>JOIN</span></button>
          </div>
          <div class="manga-sec-head"><span>LIVE OPEN ROOMS</span><button class="manga-pill" id="btn-refresh-rooms" type="button"><span>REFRESH</span></button></div>
          <div class="online-rooms-list" id="dbz-open-rooms-list"><div class="online-rooms-empty">Scanning for live open rooms...</div></div>
        </div>
        <div class="online-relay-drawer">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <button class="manga-pill" id="btn-toggle-relay" type="button"><span>ADVANCED CUSTOM RELAY</span></button>
            <span style="font-size:9px;font-weight:700;color:#94a3b8;">OPTIONAL WSS:// SERVER</span>
          </div>
          <div class="online-relay-body ${relayDrawerOpen ? '' : 'collapsed'}" id="online-relay-body">
            <input class="dbz-input-wide" id="input-relay-url" placeholder="wss://relay.example/ws (auto internet P2P)" value="${clean(state.relayUrl || '').replace(/"/g, '&quot;')}" />
            <button class="manga-pill gold" id="btn-apply-relay" type="button"><span>APPLY</span></button>
          </div>
        </div>
      </section>
    </main>`;

  const $ = (sel) => container.querySelector(sel);
  const $$ = (sel) => container.querySelectorAll(sel);

  const getNetPayload = () => {
    const relayUrl = clean($('#input-relay-url')?.value ?? state.relayUrl);
    state.relayUrl = relayUrl; saveRelayUrl?.(relayUrl);
    const ordered = updateSquadSelection(state.team0, state.fighter0, 3, fighterIds);
    return {
      fighterId: state.fighter0, team: state.onlineMode === 'pvp_3v3' ? ordered.slice(0, 3) : [state.fighter0],
      teamSize: state.onlineMode === 'pvp_3v3' ? 3 : 1, mode: state.onlineMode,
      raidBossId: state.onlineMode === 'coop_raid' ? state.raidBossId : null, zoneId: state.zoneId, relayUrl,
    };
  };

  const patchSelections = () => {
    const is3v3 = state.onlineMode === 'pvp_3v3';
    const isCoop = state.onlineMode === 'coop_raid';
    state.onlineTeamSize = is3v3 ? 3 : 1;
    const squad = is3v3 ? state.team0.slice(0, 3) : [state.fighter0];
    $$('[data-onmode]').forEach((b) => b.classList.toggle('active', b.dataset.onmode === state.onlineMode));
    $('#online-boss-wrap').style.display = isCoop ? 'flex' : 'none';
    $$('[data-rboss]').forEach((b) => b.classList.toggle('active', b.dataset.rboss === state.raidBossId));
    $('#online-mode-hint').textContent = isCoop ? '2P CO-OP VS 3-PHASE RAID BOSS' : is3v3 ? '3V3 TAG-COMBO SQUAD BATTLE' : '1V1 ROLLBACK VERSUS';
    $('#online-fighter-head').textContent = is3v3 ? 'YOUR 3V3 SQUAD ([1] LEAD / [2] / [3])' : 'YOUR WARRIOR';
    $('#online-fighter-name').textContent = (fightersMap[state.fighter0]?.name || state.fighter0).toUpperCase();
    $('#online-zone-name').textContent = (ZONE_UI_META[state.zoneId]?.shortName || state.zoneId).toUpperCase();
    $$('#grid-p0 [data-fid]').forEach((card) => {
      const fid = card.dataset.fid;
      const idx = squad.indexOf(fid);
      card.classList.toggle('active-p1', fid === state.fighter0);
      card.classList.toggle('active-squad', is3v3 && idx > 0);
      const tag = card.querySelector(`[data-p1tag="${fid}"]`);
      if (!tag) return;
      if (is3v3 && idx >= 0) { tag.style.display = 'inline-block'; tag.textContent = idx === 0 ? '[1] LEAD' : `[${idx + 1}]`; tag.className = `manga-char-tag ${idx === 0 ? 'lead' : 'squad'}`; }
      else if (fid === state.fighter0) { tag.style.display = 'inline-block'; tag.textContent = 'P1'; tag.className = 'manga-char-tag'; }
      else tag.style.display = 'none';
    });
    $$('#grid-zones [data-zone]').forEach((c) => c.classList.toggle('active', c.dataset.zone === state.zoneId));
  };

  const patchLobbyState = (lobby = {}) => {
    state.lobbyState = { ...(state.lobbyState || {}), ...(lobby || {}) };
    const lb = state.lobbyState;
    const isCoop = state.onlineMode === 'coop_raid';
    const hostId = lb.hostFighter || state.fighter0 || 'goku';
    const hostDef = fightersMap[hostId] || fightersMap.goku;
    const guestDef = lb.guestFighter ? fightersMap[lb.guestFighter] : null;
    const hostReady = Boolean(lb.hostReady ?? state.lobbyLocalReady);
    const guestReady = Boolean(lb.guestReady);
    const hImg = $('#online-host-img');
    if (hImg) { hImg.src = hostDef.portraitPath; hImg.style.objectPosition = getPortraitObjectPosition(hostId); }
    $('#online-host-name').textContent = hostDef.name;
    const hR = $('#online-host-ready');
    hR.textContent = hostReady ? 'READY!' : 'PREPARING';
    hR.classList.toggle('ready', hostReady);
    $('#online-slot-host')?.classList.toggle('ready', hostReady);
    $('#online-wait-vs').textContent = isCoop ? 'CO-OP' : 'VS';
    $('#online-guest-role').textContent = isCoop ? 'ALLY (P2)' : 'CHALLENGER (P2)';
    const gImg = $('#online-guest-img'); const gPh = $('#online-guest-ph');
    if (guestDef) {
      gImg.src = guestDef.portraitPath; gImg.style.objectPosition = getPortraitObjectPosition(lb.guestFighter); gImg.style.display = 'block'; gPh.style.display = 'none';
      $('#online-guest-name').textContent = guestDef.name; $('#online-guest-ready').textContent = guestReady ? 'READY!' : 'JOINED';
      $('#online-guest-ready').classList.toggle('ready', guestReady); $('#online-slot-guest')?.classList.toggle('ready', guestReady);
    } else {
      gImg.style.display = 'none'; gPh.style.display = 'flex';
      $('#online-guest-name').textContent = 'WAITING...'; $('#online-guest-ready').textContent = 'OPEN SLOT';
      $('#online-guest-ready').classList.remove('ready'); $('#online-slot-guest')?.classList.remove('ready');
    }
    const rBtn = $('#btn-lobby-ready span');
    if (rBtn) rBtn.textContent = state.lobbyLocalReady ? 'CANCEL READY' : 'READY / START';
  };

  const patchStatus = (nextStatus = state.onlineStatus || {}) => {
    state.onlineStatus = { ...(state.onlineStatus || {}), ...(nextStatus || {}) };
    const st = state.onlineStatus;
    const badge = formatOnlineTransportBadge(st);
    $('#dbz-net-status').className = `online-net-pill ${badge.tone}`;
    $('#dbz-net-status-txt').textContent = badge.text;
    const errBox = $('#online-error-strip');
    errBox.textContent = badge.errorText;
    errBox.classList.toggle('show', Boolean(badge.errorText));
    const inRoom = Boolean(st.roomCode && (st.waiting || st.inWaitingRoom));
    const subStatus = badge.errorText ? `ERROR: ${badge.errorText}` : inRoom ? `WAITING · ${st.roomCode}` : ''; const subEl = $('#dbz-online-status'); if (subEl) { subEl.textContent = subStatus; subEl.style.display = (subStatus && subStatus !== badge.text) ? '' : 'none'; }
    $('#dbz-waiting-room-panel').classList.toggle('show', inRoom);
    $('#online-browse-panel').style.display = inRoom ? 'none' : 'flex';
    $('#online-wait-local-warn').classList.toggle('show', inRoom && badge.isLocalOnly);
    if (st.roomCode) $('#dbz-room-code-display').textContent = `ROOM ${st.roomCode}`;
    $('#online-wait-rtt').textContent = Number(st.rttMs) > 0 ? `PING ${Math.round(st.rttMs)} MS` : 'PING -- MS';
    patchLobbyState(state.lobbyState || {});
  };

  const patchRooms = (rooms = []) => {
    const listEl = $('#dbz-open-rooms-list');
    if (!listEl) return;
    const list = normalizeOpenRooms(rooms);
    if (!list.length) {
      listEl.innerHTML = '<div class="online-rooms-empty">No open rooms yet — Create Room or Quick Match!</div>';
      return;
    }
    listEl.innerHTML = list.map((r) => `<div class="online-room-row"><div class="online-room-info"><span class="online-room-code">${r.code} · ${r.modeTag}</span><span class="online-room-meta">${(ZONE_UI_META[r.zoneId]?.shortName || r.zoneId).toUpperCase()} · HOST ${(fightersMap[r.hostFighter]?.name || r.hostFighter).toUpperCase()} (${r.players}/${r.maxPlayers})</span></div><button class="manga-pill gold" type="button" data-jcode="${r.code}"><span>JOIN</span></button></div>`).join('');
    listEl.querySelectorAll('[data-jcode]').forEach((btn) => btn.addEventListener('click', () => {
      synth?.confirm?.();
      callbacks.onJoinRoom?.({ ...getNetPayload(), roomCode: btn.dataset.jcode });
    }));
  };

  const triggerRefresh = async () => { try { patchRooms((await callbacks.onRefreshRooms?.()) || []); } catch (_) {} };

  $('#btn-online-back')?.addEventListener('click', () => { synth?.back?.(); onBack?.(); });
  $$('[data-onmode]').forEach((b) => b.addEventListener('click', () => { synth?.hover?.(); state.onlineMode = b.dataset.onmode; patchSelections(); callbacks.onLobbyUpdate?.(getNetPayload()); }));
  $$('[data-rboss]').forEach((b) => b.addEventListener('click', () => {
    synth?.hover?.(); state.raidBossId = b.dataset.rboss;
    const boss = RAID_BOSS_CATALOG.find((x) => x.id === state.raidBossId);
    if (boss) { state.zoneId = boss.zoneId; callbacks.onSwitchZone?.(boss.zoneId); }
    patchSelections(); callbacks.onLobbyUpdate?.(getNetPayload());
  }));
  $$('#grid-p0 [data-fid]').forEach((b) => b.addEventListener('click', () => {
    state.fighter0 = b.dataset.fid;
    state.team0 = updateSquadSelection(state.team0, state.fighter0, 3, fighterIds);
    callbacks.onUiSound?.('select_fighter', { fighterId: state.fighter0 });
    callbacks.onPreviewFighter?.(state.fighter0, state.alt0, { slot: 0, rivalId: state.fighter1, transformTier: state.previewTier });
    patchSelections(); patchLobbyState({ hostFighter: state.fighter0 }); callbacks.onLobbyUpdate?.(getNetPayload());
  }));
  $$('#grid-zones [data-zone]').forEach((b) => b.addEventListener('click', () => {
    state.zoneId = b.dataset.zone; callbacks.onUiSound?.('zone_switch', { zoneId: state.zoneId });
    callbacks.onSwitchZone?.(state.zoneId); patchSelections(); callbacks.onLobbyUpdate?.(getNetPayload());
  }));
  $('#btn-create-room')?.addEventListener('click', () => { synth?.confirm?.(); state.lobbyLocalReady = false; callbacks.onCreateRoom?.(getNetPayload()); });
  $('#btn-quick-match')?.addEventListener('click', () => { synth?.confirm?.(); callbacks.onQuickMatch?.(getNetPayload()); });
  $('#btn-join-room')?.addEventListener('click', () => {
    synth?.confirm?.(); const code = clean($('#input-room-code')?.value || '').toUpperCase();
    state.pendingRoomCode = code; callbacks.onJoinRoom?.({ ...getNetPayload(), roomCode: code });
  });
  $('#btn-refresh-rooms')?.addEventListener('click', () => { synth?.hover?.(); triggerRefresh(); });
  $('#btn-copy-invite')?.addEventListener('click', () => {
    const code = state.onlineStatus?.roomCode || clean($('#dbz-room-code-display')?.textContent || '').replace(/^ROOM\s+/i, '');
    const url = state.onlineStatus?.inviteUrl || buildInviteUrl(code, state.relayUrl, state.onlineMode, state.raidBossId, state.zoneId);
    if (url && navigator.clipboard) navigator.clipboard.writeText(url).catch(() => {});
    callbacks.onCopyInviteLink?.(url, code);
    const lbl = $('#btn-copy-invite span');
    if (lbl) { lbl.textContent = 'COPIED LINK!'; setTimeout(() => { if (lbl) lbl.textContent = 'COPY INVITE LINK'; }, 1600); }
    synth?.confirm?.();
  });
  $('#btn-lobby-ready')?.addEventListener('click', () => {
    synth?.confirm?.(); state.lobbyLocalReady = !state.lobbyLocalReady;
    patchLobbyState({ hostReady: state.lobbyLocalReady }); callbacks.onLobbyReady?.(state.lobbyLocalReady);
  });
  $('#btn-cancel-room')?.addEventListener('click', () => {
    synth?.back?.(); state.lobbyLocalReady = false; state.lobbyState = {};
    state.onlineStatus = { ...(state.onlineStatus || {}), roomCode: '', waiting: false, inWaitingRoom: false, error: '' };
    callbacks.onCancelRoom?.(); patchStatus(state.onlineStatus); triggerRefresh();
  });
  $('#btn-toggle-relay')?.addEventListener('click', () => { synth?.hover?.(); relayDrawerOpen = !relayDrawerOpen; $('#online-relay-body')?.classList.toggle('collapsed', !relayDrawerOpen); });
  const applyRelay = () => {
    const url = clean($('#input-relay-url')?.value || '');
    state.relayUrl = url; saveRelayUrl?.(url); callbacks.onRelayUrlChange?.(url); triggerRefresh();
  };
  $('#input-relay-url')?.addEventListener('change', applyRelay);
  $('#btn-apply-relay')?.addEventListener('click', () => { synth?.confirm?.(); applyRelay(); });

  patchSelections(); patchStatus(state.onlineStatus);
  let disposed = false;
  queueMicrotask(() => { if (!disposed) { callbacks.onOnlineEnter?.({ relayUrl: state.relayUrl }); triggerRefresh(); } });
  const refreshTimer = typeof setInterval === 'function' ? setInterval(triggerRefresh, 8000) : null;
  const navCleanup = bindMangaSpatialNav(container, { onBack, synth });
  return { patchStatus, patchRooms, patchLobbyState, cleanup() { disposed = true; if (refreshTimer) clearInterval(refreshTimer); navCleanup?.(); } };
}
