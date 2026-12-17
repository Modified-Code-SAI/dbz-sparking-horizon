/**
 * Plate-06 Live-3D Asymmetric Left-Blade Title & Full Game Mode Hub
 * (Episode Battle, World Tournament, VS Battle 1v1/2v2/3v3, Training Dojo & Trials,
 *  Zenkai Survival, Online VS + Live Room Browser, Z-Souls Loadout & Achievements Profile).
 * Zero native <select> dropdowns; right 65%+ stays wide open for the live 3D showcase!
 */

import { FIGHTERS_DATA, FIGHTER_IDS, ZONES_DATA, ZONE_IDS } from '../sim/fightersData.mjs';
import { CAMPAIGN_CHAPTERS, getAllCampaignChapters, getUnlockedWhatIfChapters } from '../modes/campaignData.mjs';
import { MASTERY_TRIALS } from '../modes/trainingDirector.mjs';
import {
  Z_SOUL_CATALOG,
  ACHIEVEMENTS_CATALOG,
  buyOrToggleSoul,
  getMasteryRank,
  getFighterMasteryRank,
} from '../modes/progressionSystem.mjs';
import { getSkillTierLabel } from '../sim/dynamicDifficulty.mjs';

const DIFF_OPTIONS = [
  ['dynamic', 'ADAPTIVE'],
  ['z_fighter', 'CASUAL'],
  ['super_warrior', 'WARRIOR'],
  ['sparking_master', 'MASTER'],
  ['free_roam', 'FREE ROAM'],
];

const RELAY_SAVE_KEY = 'dbz_sparking_horizon_relay_url_v1';

function loadSavedRelayUrl() {
  try {
    const q = new URLSearchParams(window.location.search).get('relay');
    if (q) return q.trim();
    return localStorage.getItem(RELAY_SAVE_KEY) || '';
  } catch (_) {
    return '';
  }
}

function saveRelayUrl(url) {
  try {
    const clean = String(url || '').trim();
    if (clean) localStorage.setItem(RELAY_SAVE_KEY, clean);
    else localStorage.removeItem(RELAY_SAVE_KEY);
  } catch (_) {}
}

function computeMasteryRankBadge(progression) {
  const info = getMasteryRank(progression?.battlePower || 9001);
  return info?.rank || 'D';
}

export function buildMenuBlade({
  progression,
  onSaveProgression,
  onPreviewFighter,
  onSwitchZone,
  onStartVs,
  onStartCampaign,
  onStartTournament,
  onStartTraining,
  onStartSurvival,
  onQuickMatch,
  onCreateRoom,
  onJoinRoom,
  onRefreshRooms,
  onRelayUrlChange = () => {},
  onUpgradePerk,
  onUiSound,
  synth,
}) {
  const backdrop = document.createElement('div');
  backdrop.className = 'dbz-blade-backdrop';
  backdrop.id = 'dbz-lobby-overlay';

  const state = {
    tab: 'vs', // vs | episode | tournament | training | survival | online | souls
    fighter0: 'goku',
    alt0: 0,
    fighter1: 'vegeta',
    teamSize: 1, // 1 | 2 | 3
    onlineTeamSize: 1, // 1 | 3
    relayUrl: loadSavedRelayUrl(),
    team0: ['goku', 'trunks', 'gohan'],
    zoneId: 'wasteland',
    difficulty: 'dynamic',
    ringOut: true,
    chapterId: CAMPAIGN_CHAPTERS[0].id,
    trialIdx: 0,
    dummyBehavior: 'stand',
    soulsSubTab: 'souls', // souls | profile
  };

  backdrop.innerHTML = `
    <div class="dbz-blade">
      <div>
        <div class="dbz-logo-kicker">3D AERIAL BATTLEGROUND · FULL EDITION</div>
        <div class="dbz-logo-title">DRAGON BALL Z<br/><span>SPARKING HORIZON</span></div>
      </div>
      <div class="dbz-bp-strip" id="dbz-bp-readout">BP 9,001 · ZENI 2,000</div>

      <div class="dbz-mode-nav">
        <button class="dbz-tab active" data-mtab="vs">VS BATTLE</button>
        <button class="dbz-tab" data-mtab="episode">EPISODE</button>
        <button class="dbz-tab" data-mtab="tournament">TOURNAMENT</button>
        <button class="dbz-tab" data-mtab="training">TRAINING</button>
        <button class="dbz-tab" data-mtab="survival">SURVIVAL</button>
        <button class="dbz-tab" data-mtab="online">ONLINE VS</button>
      </div>
      <div style="display:flex;gap:6px;">
        <button class="dbz-tab" style="flex:1;" data-mtab="souls" id="tab-souls-btn">Z-SOULS &amp; PROFILE</button>
      </div>

      <div id="dbz-shared-roster">
        <div class="dbz-sec-label">
          <span id="dbz-roster-label">WARRIOR (6 PLAYABLE)</span>
          <button class="dbz-pill gold" id="btn-alt-costume" style="flex:0;padding:2px 8px;font-size:9px;" type="button">CLASSIC SUIT</button>
        </div>
        <div class="dbz-grid-6" id="grid-p0"></div>
        <div id="dbz-fighter-stat-strip" style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:6px;font-size:9px;color:#cbd5e1;"></div>
      </div>

      <div id="dbz-shared-zones">
        <div class="dbz-sec-label">ARENA (4 ZONES)</div>
        <div class="dbz-pill-row" id="grid-zones"></div>
      </div>

      <div id="dbz-mode-body" style="display:flex;flex-direction:column;gap:8px;"></div>

      <div style="margin-top:auto;font-size:9px;color:#64748b;letter-spacing:0.1em;padding-top:4px;">
        [ESC] OPTIONS &amp; KEYBINDS · GAMEPAD PLUG-AND-PLAY
      </div>
    </div>
  `;

  const updateBpStrip = () => {
    const rank = getSkillTierLabel(progression.playerSkill01);
    const mastery = computeMasteryRankBadge(progression);
    const chCount = Object.keys(progression.campaignCleared || {}).length;
    const totalCh = CAMPAIGN_CHAPTERS.length;
    const el = backdrop.querySelector('#dbz-bp-readout');
    if (el) {
      el.innerHTML = `<span class="dbz-badge rank">RANK ${mastery}</span> BP ${(progression.battlePower || 9001).toLocaleString()} · ZENI ${(progression.zeni || 0).toLocaleString()} · SAGA ${chCount}/${totalCh} · ${rank}`;
    }
  };

  const renderStatStrip = () => {
    const def = FIGHTERS_DATA[state.fighter0] || FIGHTERS_DATA.goku;
    const st = def.stats || { power: 85, speed: 85, ki: 85, defense: 85 };
    const fRank = getFighterMasteryRank(progression, state.fighter0);
    const rLbl = backdrop.querySelector('#dbz-roster-label');
    if (rLbl) rLbl.innerHTML = `WARRIOR · <span class="dbz-badge rank">${fRank.rank}</span>`;
    const altBtn = backdrop.querySelector('#btn-alt-costume');
    if (altBtn) {
      altBtn.textContent = (def.altCostumes?.[state.alt0]) || (state.alt0 ? 'ALT SUIT' : 'CLASSIC');
      altBtn.classList.toggle('active', state.alt0 === 1);
    }
    const strip = backdrop.querySelector('#dbz-fighter-stat-strip');
    strip.innerHTML = [
      ['PWR', st.power],
      ['SPD', st.speed],
      ['KI', st.ki],
      ['DEF', st.defense],
    ]
      .map(
        ([k, v]) => `<div><div style="display:flex;justify-content:space-between;"><span>${k}</span><span style="color:var(--dbz-gold-hi);">${v}</span></div><div class="dbz-stat-bar"><div style="width:${v}%;"></div></div></div>`
      )
      .join('');
  };

  const renderRosterAndZones = () => {
    const grid = backdrop.querySelector('#grid-p0');
    grid.innerHTML = '';
    for (const id of FIGHTER_IDS) {
      const def = FIGHTERS_DATA[id];
      const inTeam = state.teamSize > 1 && state.team0.slice(0, state.teamSize).includes(id);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `dbz-pick ${id === state.fighter0 || inTeam ? 'active' : ''}`;
      btn.dataset.fid = id;
      btn.innerHTML = `<img src="${def.portraitPath}" alt="${def.name}" /><span>${def.name.replace('FUTURE ', '')}</span>`;
      btn.addEventListener('mouseenter', () => synth.hover());
      btn.addEventListener('click', () => {
        onUiSound('select_fighter', { fighterId: id });
        state.fighter0 = id;
        if (state.teamSize > 1) {
          const cur = state.team0.slice(0, state.teamSize);
          if (!cur.includes(id)) {
            cur.shift();
            cur.push(id);
            state.team0 = cur;
          }
        }
        renderRosterAndZones();
        renderStatStrip();
        onPreviewFighter(id, state.alt0);
      });
      grid.appendChild(btn);
    }

    const zGrid = backdrop.querySelector('#grid-zones');
    zGrid.innerHTML = '';
    for (const zid of ZONE_IDS) {
      const zd = ZONES_DATA[zid];
      const shortName = zid === 'wasteland' ? 'WASTELAND' : zid === 'namek' ? 'NAMEK' : zid === 'tournament' ? 'TOURNAMENT' : 'TIME CHAMBER';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `dbz-pill gold ${zid === state.zoneId ? 'active' : ''}`;
      btn.dataset.zone = zid;
      btn.textContent = shortName;
      btn.addEventListener('click', () => {
        state.zoneId = zid;
        onUiSound('zone_switch', { zoneId: zid });
        renderRosterAndZones();
        onSwitchZone(zid);
      });
      zGrid.appendChild(btn);
    }
    renderStatStrip();
  };

  const renderModeBody = () => {
    const showRoster = state.tab !== 'episode' && state.tab !== 'souls';
    const showZones = state.tab === 'vs' || state.tab === 'online' || state.tab === 'training';
    backdrop.querySelector('#dbz-shared-roster').style.display = showRoster ? 'block' : 'none';
    backdrop.querySelector('#dbz-shared-zones').style.display = showZones ? 'block' : 'none';

    const body = backdrop.querySelector('#dbz-mode-body');
    body.innerHTML = '';

    if (state.tab === 'vs') {
      body.innerHTML = `
        <div class="dbz-sec-label">BATTLE FORMAT</div>
        <div class="dbz-pill-row">
          ${[1, 2, 3].map((n) => `<button class="dbz-pill ${state.teamSize === n ? 'active' : ''}" data-tsize="${n}" type="button">${n}V${n} ${n > 1 ? 'TAG' : 'SOLO'}</button>`).join('')}
        </div>
        <div class="dbz-sec-label">RIVAL LEADER</div>
        <div class="dbz-pill-row">
          ${FIGHTER_IDS.map((fid) => `<button class="dbz-pill ${state.fighter1 === fid ? 'active' : ''}" data-rival="${fid}" type="button">${FIGHTERS_DATA[fid].name.replace('FUTURE ', '').replace('TEEN ', '')}</button>`).join('')}
        </div>
        <div class="dbz-sec-label">DIFFICULTY</div>
        <div class="dbz-pill-row">
          ${DIFF_OPTIONS.map(([k, lbl]) => `<button class="dbz-pill ${state.difficulty === k ? 'active' : ''}" data-diff="${k}" type="button">${lbl}</button>`).join('')}
        </div>
        <button class="dbz-btn" id="btn-enter-solo" type="button">ENTER BATTLE</button>
      `;
      body.querySelectorAll('[data-tsize]').forEach((b) => b.addEventListener('click', () => {
        synth.hover();
        state.teamSize = Number(b.dataset.tsize);
        renderRosterAndZones();
        renderModeBody();
      }));
      body.querySelectorAll('[data-rival]').forEach((b) => b.addEventListener('click', () => {
        synth.hover();
        state.fighter1 = b.dataset.rival;
        renderModeBody();
      }));
      body.querySelectorAll('[data-diff]').forEach((b) => b.addEventListener('click', () => {
        synth.hover();
        state.difficulty = b.dataset.diff;
        renderModeBody();
      }));
      body.querySelector('#btn-enter-solo').addEventListener('click', () => {
        synth.confirm();
        const extras0 = state.team0.filter((x) => x !== state.fighter0);
        for (const fid of FIGHTER_IDS) {
          if (fid !== state.fighter0 && !extras0.includes(fid)) extras0.push(fid);
        }
        const team0 = state.teamSize > 1
          ? [{ fighterId: state.fighter0, altCostume: state.alt0 }, ...extras0.slice(0, state.teamSize - 1)]
          : [{ fighterId: state.fighter0, altCostume: state.alt0 }];
        const team1 = state.teamSize > 1
          ? [state.fighter1, ...FIGHTER_IDS.filter((x) => x !== state.fighter1).slice(0, state.teamSize - 1)]
          : [state.fighter1];
        onStartVs({
          fighter0: state.fighter0,
          alt0: state.alt0,
          fighter1: state.fighter1,
          team0,
          team1,
          zoneId: state.zoneId,
          difficulty: state.difficulty,
          ringOutEnabled: state.zoneId === 'tournament',
        });
      });
    } else if (state.tab === 'episode') {
      const allChapters = getAllCampaignChapters(progression);
      const unlockedWhatIfs = getUnlockedWhatIfChapters(progression);
      const activeCh = allChapters.find((c) => c.id === state.chapterId) || allChapters[0];
      const activeIsBoss = Boolean(activeCh.isRaidBoss || activeCh.raidBossId || activeCh.rules?.raidBossId || activeCh.number === 5 || activeCh.number === 7);
      const activeWhatIf = Boolean(progression.campaignWhatIf?.[activeCh.id]);
      const activeLocked = Boolean(activeCh.isWhatIfChapter && !activeCh.unlocked);
      body.innerHTML = `
        <div class="dbz-sec-label">
          <span>SAGA CHAPTERS (${CAMPAIGN_CHAPTERS.length})</span>
          <span style="color:var(--dbz-cyan);">WHAT-IF ${unlockedWhatIfs.length}/3</span>
        </div>
        <div style="display:flex;flex-direction:column;gap:5px;max-height:220px;overflow-y:auto;">
          ${allChapters.map((ch) => {
            const best = progression.campaignCleared?.[ch.id];
            const whatIf = Boolean(progression.campaignWhatIf?.[ch.id]);
            const isBoss = Boolean(ch.isRaidBoss || ch.raidBossId || ch.rules?.raidBossId || ch.number === 5 || ch.number === 7);
            const isWhatIfBranch = Boolean(ch.isWhatIfChapter);
            const locked = isWhatIfBranch && !ch.unlocked;
            return `
              <div class="dbz-card-item ${ch.id === state.chapterId ? 'active' : ''}" data-chid="${ch.id}" style="opacity:${locked ? 0.56 : 1};">
                <div>
                  <div style="font-size:10px;color:var(--dbz-cyan);font-weight:700;display:flex;align-items:center;gap:5px;">
                    <span>CH.${ch.number} · ${ch.saga}</span>
                    ${isBoss ? '<span class="dbz-badge boss">RAID BOSS</span>' : ''}
                    ${isWhatIfBranch ? `<span class="dbz-badge whatif">${locked ? 'LOCKED' : 'WHAT-IF'}</span>` : ''}
                  </div>
                  <div style="font-size:11px;font-weight:800;color:#fff;">${ch.title}</div>
                </div>
                <div style="display:flex;flex-direction:column;align-items:flex-end;gap:2px;font-size:10px;font-weight:800;color:var(--dbz-gold-hi);">
                  <span>${locked ? 'LOCKED' : best ? `RANK ${best}` : 'NEW'}</span>
                  ${whatIf ? '<span class="dbz-badge whatif">WHAT-IF CLEAR</span>' : ''}
                </div>
              </div>
            `;
          }).join('')}
        </div>
        <div style="padding:8px 10px;background:rgba(15,23,42,0.9);border-left:3px solid ${activeIsBoss ? '#ef4444' : 'var(--dbz-cyan)'};font-size:10px;line-height:1.4;color:#cbd5e1;">
          <div style="color:var(--dbz-gold-hi);font-weight:800;margin-bottom:2px;display:flex;align-items:center;gap:6px;">
            <span>${activeCh.subtitle}</span>
            ${activeIsBoss ? '<span class="dbz-badge boss">3-PHASE BOSS</span>' : ''}
          </div>
          <div>${activeCh.briefing}</div>
          <div style="margin-top:4px;color:${activeWhatIf ? '#4ade80' : '#7dd3fc'};">
            ${activeLocked ? 'UNLOCK: CLEAR REQUIRED WHAT-IF ROUTE' : activeWhatIf ? 'WHAT-IF UNLOCKED: ' : 'WHAT-IF BONUS: '}${activeLocked ? '' : activeCh.whatIfGoal}
          </div>
        </div>
        <button class="dbz-btn" id="btn-launch-episode" type="button" ${activeLocked ? 'disabled' : ''}>${activeLocked ? 'WHAT-IF LOCKED' : `PLAY CHAPTER ${activeCh.number}`}</button>
      `;
      body.querySelectorAll('[data-chid]').forEach((el) => el.addEventListener('click', () => {
        synth.hover();
        state.chapterId = el.dataset.chid;
        const ch = allChapters.find((c) => c.id === state.chapterId);
        if (ch) {
          onPreviewFighter(ch.playerFighter, 0);
          onSwitchZone(ch.zoneId);
        }
        renderModeBody();
      }));
      body.querySelector('#btn-launch-episode').addEventListener('click', () => {
        if (activeLocked) return;
        synth.confirm();
        onStartCampaign(activeCh);
      });
    } else if (state.tab === 'tournament') {
      body.innerHTML = `
        <div class="dbz-sec-label">TENKAICHI BUDOKAI · 8-WARRIOR KNOCKOUT</div>
        <div style="padding:8px 10px;background:rgba(15,23,42,0.9);border-left:3px solid var(--dbz-gold);font-size:11px;color:#cbd5e1;">
          Win 3 consecutive matches (Quarterfinals → Semifinals → Grand Finals) to claim the World Champion Trophy (+2,600 Zeni).
        </div>
        <div class="dbz-pill-row">
          <button class="dbz-pill gold ${state.ringOut ? 'active' : ''}" id="btn-ro-on" type="button">RING-OUT: ON</button>
          <button class="dbz-pill ${!state.ringOut ? 'active' : ''}" id="btn-ro-off" type="button">RING-OUT: OFF</button>
        </div>
        <button class="dbz-btn" id="btn-enter-tourney" type="button">ENTER WORLD TOURNAMENT</button>
      `;
      body.querySelector('#btn-ro-on').addEventListener('click', () => { synth.hover(); state.ringOut = true; renderModeBody(); });
      body.querySelector('#btn-ro-off').addEventListener('click', () => { synth.hover(); state.ringOut = false; renderModeBody(); });
      body.querySelector('#btn-enter-tourney').addEventListener('click', () => {
        synth.confirm();
        onStartTournament({
          playerFighterId: state.fighter0,
          playerAltCostume: state.alt0,
          ringOutEnabled: state.ringOut,
          zoneId: 'tournament',
        });
      });
    } else if (state.tab === 'training') {
      const doneSet = new Set(progression.trialsCleared || []);
      body.innerHTML = `
        <div class="dbz-sec-label">FREE DOJO DUMMY BEHAVIOR</div>
        <div class="dbz-pill-row">
          ${['stand', 'guard', 'counter', 'active_cpu'].map((b) => `<button class="dbz-pill ${state.dummyBehavior === b ? 'active' : ''}" data-tdum="${b}" type="button">${b.replace('_', ' ')}</button>`).join('')}
        </div>
        <button class="dbz-btn" id="btn-free-dojo" type="button">ENTER FREE TRAINING DOJO</button>
        <div class="dbz-sec-label">GUIDED MASTERY TRIALS (${doneSet.size}/${MASTERY_TRIALS.length})</div>
        <div style="display:flex;flex-direction:column;gap:4px;max-height:135px;overflow-y:auto;">
          ${MASTERY_TRIALS.map((tr, i) => `
            <div class="dbz-card-item" data-tidx="${i}">
              <span style="font-size:10px;font-weight:800;color:#fff;">${tr.index}. ${tr.title}</span>
              <span style="font-size:9px;font-weight:800;color:${doneSet.has(tr.id) ? '#4ade80' : 'var(--dbz-gold-hi)'};">${doneSet.has(tr.id) ? 'CLEARED' : `+${tr.zeniReward} Z`}</span>
            </div>
          `).join('')}
        </div>
      `;
      body.querySelectorAll('[data-tdum]').forEach((b) => b.addEventListener('click', () => {
        synth.hover(); state.dummyBehavior = b.dataset.tdum; renderModeBody();
      }));
      body.querySelector('#btn-free-dojo').addEventListener('click', () => {
        synth.confirm();
        onStartTraining({
          trialIdx: -1,
          fighter0: state.fighter0,
          alt0: state.alt0,
          fighter1: state.fighter1,
          zoneId: state.zoneId || 'time_chamber',
          dummyBehavior: state.dummyBehavior,
        });
      });
      body.querySelectorAll('[data-tidx]').forEach((el) => el.addEventListener('click', () => {
        synth.confirm();
        onStartTraining({
          trialIdx: Number(el.dataset.tidx),
          fighter0: state.fighter0,
          alt0: state.alt0,
          fighter1: state.fighter1,
          zoneId: 'time_chamber',
          dummyBehavior: MASTERY_TRIALS[Number(el.dataset.tidx)].dummyBehavior,
        });
      }));
    } else if (state.tab === 'survival') {
      body.innerHTML = `
        <div class="dbz-sec-label">ZENKAI SURVIVAL GAUNTLET</div>
        <div style="padding:10px 12px;background:rgba(15,23,42,0.9);border-left:3px solid var(--dbz-gold-hi);font-size:11px;color:#e2e8f0;">
          Battle endless escalating warriors across all 4 arenas! Recover partial HP between victories (+50% on S-Rank).
          <div style="margin-top:6px;color:var(--dbz-gold-hi);font-weight:800;">BEST RECORD: WAVE ${progression.bestSurvivalWave || 0}</div>
        </div>
        <button class="dbz-btn" id="btn-start-survival" type="button">START ZENKAI GAUNTLET</button>
      `;
      body.querySelector('#btn-start-survival').addEventListener('click', () => {
        synth.confirm();
        onStartSurvival({ playerFighterId: state.fighter0, playerAltCostume: state.alt0 });
      });
    } else if (state.tab === 'online') {
      const buildOnlineTeam = () => {
        if (state.onlineTeamSize <= 1) return [state.fighter0];
        const extras = state.team0.filter((x) => x !== state.fighter0);
        for (const fid of FIGHTER_IDS) {
          if (fid !== state.fighter0 && !extras.includes(fid)) extras.push(fid);
        }
        return [state.fighter0, ...extras.slice(0, 2)];
      };
      body.innerHTML = `
        <div style="font-size:11px;font-weight:700;color:var(--dbz-cyan);" id="dbz-online-status">ONLINE RELAY READY</div>
        <div class="dbz-sec-label">ONLINE FORMAT (ROLLBACK + WEBRTC)</div>
        <div class="dbz-pill-row">
          <button class="dbz-pill ${state.onlineTeamSize === 1 ? 'active' : ''}" data-online-tsize="1" type="button">1V1 SOLO</button>
          <button class="dbz-pill gold ${state.onlineTeamSize === 3 ? 'active' : ''}" data-online-tsize="3" type="button">3V3 SQUADS</button>
        </div>
        <div class="dbz-sec-label">WS RELAY URL (OPTIONAL EXTERNAL)</div>
        <input class="dbz-input-wide" id="input-relay-url" placeholder="wss://your-relay.example/ws (blank = auto)" value="${state.relayUrl.replace(/"/g, '&quot;')}" />
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
          <div style="font-family:var(--dbz-display);font-size:14px;color:var(--dbz-gold-hi);" id="dbz-room-code-display"></div>
          <button class="dbz-btn sec" id="btn-copy-room" style="display:none;padding:4px 9px;font-size:10px;" type="button">COPY CODE</button>
        </div>
        <button class="dbz-btn" id="btn-quick-match" type="button">QUICK MATCH (${state.onlineTeamSize === 3 ? '3V3' : '1V1'})</button>
        <div style="display:flex;gap:6px;align-items:center;">
          <button class="dbz-btn sec" style="flex:1;" id="btn-create-room" type="button">CREATE ROOM</button>
          <input class="dbz-input" id="input-room-code" placeholder="Z-1234" maxlength="8" />
          <button class="dbz-btn sec" id="btn-join-room" type="button">JOIN</button>
        </div>
        <div class="dbz-sec-label">
          <span>OPEN ROOMS</span>
          <button class="dbz-pill" id="btn-refresh-rooms" style="flex:0;padding:2px 8px;font-size:9px;" type="button">REFRESH</button>
        </div>
        <div id="dbz-open-rooms-list" style="display:flex;flex-direction:column;gap:4px;max-height:76px;overflow-y:auto;font-size:10px;color:#94a3b8;">Click REFRESH to scan live rooms</div>
      `;
      body.querySelectorAll('[data-online-tsize]').forEach((b) => b.addEventListener('click', () => {
        synth.hover();
        state.onlineTeamSize = Number(b.dataset.onlineTsize) || 1;
        renderModeBody();
      }));
      const relayInp = body.querySelector('#input-relay-url');
      relayInp?.addEventListener('change', () => {
        state.relayUrl = relayInp.value.trim();
        saveRelayUrl(state.relayUrl);
        onRelayUrlChange(state.relayUrl);
      });
      const getNetPayload = () => {
        const relayUrl = (relayInp?.value || state.relayUrl || '').trim();
        state.relayUrl = relayUrl;
        saveRelayUrl(relayUrl);
        return {
          fighterId: state.fighter0,
          team: buildOnlineTeam(),
          teamSize: state.onlineTeamSize,
          zoneId: state.zoneId,
          relayUrl,
        };
      };
      body.querySelector('#btn-quick-match').addEventListener('click', () => { synth.confirm(); onQuickMatch(getNetPayload()); });
      body.querySelector('#btn-create-room').addEventListener('click', () => { synth.confirm(); onCreateRoom(getNetPayload()); });
      body.querySelector('#btn-join-room').addEventListener('click', () => {
        synth.confirm();
        onJoinRoom({ ...getNetPayload(), roomCode: body.querySelector('#input-room-code').value });
      });
      body.querySelector('#btn-copy-room').addEventListener('click', () => {
        const txt = body.querySelector('#dbz-room-code-display').textContent.replace('ROOM ', '').trim();
        if (txt && navigator.clipboard) navigator.clipboard.writeText(txt).catch(() => {});
        synth.confirm();
      });
      body.querySelector('#btn-refresh-rooms').addEventListener('click', async () => {
        synth.hover();
        const rooms = await onRefreshRooms();
        const listEl = body.querySelector('#dbz-open-rooms-list');
        if (!rooms.length) {
          listEl.textContent = 'No open rooms yet — Create Room or Quick Match!';
          return;
        }
        listEl.innerHTML = rooms.map((r) => `
          <div class="dbz-card-item" data-jcode="${r.code}">
            <span style="color:#fff;font-weight:800;">${r.code} · ${r.zoneId.toUpperCase()} · ${r.teamSize === 3 ? '3V3' : '1V1'}</span>
            <span style="color:var(--dbz-cyan);font-weight:800;">${r.players}/${r.maxPlayers} JOIN</span>
          </div>
        `).join('');
        listEl.querySelectorAll('[data-jcode]').forEach((el) => el.addEventListener('click', () => {
          synth.confirm();
          onJoinRoom({ ...getNetPayload(), roomCode: el.dataset.jcode });
        }));
      });
    } else if (state.tab === 'souls') {
      const owned = new Set(progression.ownedSouls || []);
      const equipped = new Set(progression.equippedSouls || []);
      const achs = new Set(progression.achievements || []);
      body.innerHTML = `
        <div class="dbz-pill-row">
          <button class="dbz-pill gold ${state.soulsSubTab === 'souls' ? 'active' : ''}" id="sub-souls" type="button">Z-SOULS (${equipped.size}/3)</button>
          <button class="dbz-pill ${state.soulsSubTab === 'profile' ? 'active' : ''}" id="sub-prof" type="button">ACHIEVEMENTS (${achs.size}/16)</button>
        </div>
        <div id="dbz-souls-list" style="display:flex;flex-direction:column;gap:5px;max-height:360px;overflow-y:auto;"></div>
      `;
      body.querySelector('#sub-souls').addEventListener('click', () => { synth.hover(); state.soulsSubTab = 'souls'; renderModeBody(); });
      body.querySelector('#sub-prof').addEventListener('click', () => { synth.hover(); state.soulsSubTab = 'profile'; renderModeBody(); });
      const list = body.querySelector('#dbz-souls-list');
      if (state.soulsSubTab === 'souls') {
        for (const s of Z_SOUL_CATALOG) {
          const isOwned = owned.has(s.id);
          const isEq = equipped.has(s.id);
          const card = document.createElement('div');
          card.className = `dbz-card-item ${isEq ? 'active' : ''}`;
          card.innerHTML = `
            <div>
              <div style="font-size:11px;font-weight:800;color:${isEq ? 'var(--dbz-gold-hi)' : '#fff'};">[${s.tier}] ${s.name}</div>
              <div style="font-size:9px;color:#94a3b8;">${s.desc}</div>
            </div>
            <button class="dbz-btn sec" style="padding:4px 9px;font-size:9px;" type="button" ${!isOwned && progression.zeni < s.cost ? 'disabled' : ''}>
              ${isEq ? 'EQUIPPED' : isOwned ? 'EQUIP' : `${s.cost} Z`}
            </button>
          `;
          card.querySelector('button').addEventListener('click', () => {
            const r = buyOrToggleSoul(progression, s.id);
            if (r.ok) {
              onUiSound('capsule_upgrade');
              onSaveProgression();
              onUpgradePerk();
              updateBpStrip();
              renderModeBody();
            }
          });
          list.appendChild(card);
        }
      } else {
        const mastery = computeMasteryRankBadge(progression);
        const whatIfCount = Object.keys(progression.campaignWhatIf || {}).length;
        list.innerHTML = `
          <div style="padding:7px 9px;background:rgba(15,23,42,0.9);border-left:3px solid var(--dbz-cyan);font-size:10px;color:#cbd5e1;">
            <span class="dbz-badge rank">MASTERY ${mastery}</span>
            TITLE: <strong style="color:var(--dbz-gold-hi);">${progression.activeTitle || 'Z-FIGHTER ROOKIE'}</strong> · S-RANKS: ${progression.sRanks || 0} · WHAT-IF: ${whatIfCount} · MAX COMBO: ${progression.bestCombo || 0} · TOURNAMENTS: ${progression.tournamentsWon || 0}
          </div>
          ${ACHIEVEMENTS_CATALOG.map((a) => `
            <div class="dbz-card-item ${achs.has(a.id) ? 'active' : ''}" style="opacity:${achs.has(a.id) ? 1 : 0.52};">
              <div>
                <div style="font-size:10px;font-weight:800;color:${achs.has(a.id) ? 'var(--dbz-gold-hi)' : '#cbd5e1'};">${a.title}</div>
                <div style="font-size:9px;color:#94a3b8;">${a.desc}</div>
              </div>
              <span style="font-size:9px;font-weight:800;color:${achs.has(a.id) ? '#4ade80' : '#64748b'};">${achs.has(a.id) ? 'UNLOCKED' : 'LOCKED'}</span>
            </div>
          `).join('')}
        `;
      }
    }
  };

  backdrop.querySelectorAll('[data-mtab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      synth.hover();
      state.tab = btn.dataset.mtab;
      backdrop.querySelectorAll('[data-mtab]').forEach((b) => b.classList.toggle('active', b.dataset.mtab === state.tab));
      renderModeBody();
    });
  });

  backdrop.querySelector('#btn-alt-costume').addEventListener('click', () => {
    synth.hover();
    state.alt0 = state.alt0 ? 0 : 1;
    renderStatStrip();
    onPreviewFighter(state.fighter0, state.alt0);
  });

  updateBpStrip();
  renderRosterAndZones();
  renderModeBody();

  return {
    el: backdrop,
    state,
    refresh() {
      updateBpStrip();
      renderRosterAndZones();
      renderModeBody();
    },
    setOnlineStatus({ transport, rttMs, roomCode, waiting, error } = {}) {
      const st = backdrop.querySelector('#dbz-online-status');
      const rc = backdrop.querySelector('#dbz-room-code-display');
      const cp = backdrop.querySelector('#btn-copy-room');
      if (!st) return;
      if (error) {
        st.textContent = `ERROR: ${error}`;
        return;
      }
      st.textContent = waiting ? `WAITING · ${roomCode}` : `${transport || 'ONLINE'} · ${rttMs || 1} MS`;
      if (roomCode && rc) {
        rc.textContent = `ROOM ${roomCode}`;
        if (cp) cp.style.display = 'inline-block';
      }
    },
  };
}
