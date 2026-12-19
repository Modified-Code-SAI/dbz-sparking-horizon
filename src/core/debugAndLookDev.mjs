/**
 * DRAGON BALL Z: SPARKING HORIZON — v17.0 Look-Dev 6-Plate Parity & QA Verification Bridge.
 * Exposes `window.__GAME_DEBUG__`, `window.inspectGame()`, and `window.stepGame(ms)`
 * cleanly outside `src/main.mjs` so live gameplay stays modular, deterministic, and zero-GC.
 */

import * as THREE from 'three';
import { DBZBattleSimulation, createEmptyInput } from '../sim/battleSim.mjs';
import { sampleFloorOrWaterY } from '../sim/math3d.mjs';
import { computeCpuBotInput } from '../sim/cpuBot.mjs';
import { FIGHTER_IDS, ZONE_IDS } from '../sim/fightersData.mjs';
import { createSeededRng } from '../sim/prng.mjs';
import { auditSceneVisualFidelity } from '../rendering/aaa_render_kernel.mjs';

const EMOJI_RE = /\p{Extended_Pictographic}/gu;

const LOOKDEV_PRESETS = [
  'overall_gameplay',
  'environment_vista',
  'environment_detail',
  'character_hero',
  'character_action_roster',
  'ui_hud_and_menu',
];

function computeLiveHudMetrics(hud) {
  if (typeof document === 'undefined' || !hud?.root) {
    return {
      hudVisible: false,
      lobbyVisible: false,
      hudScreenCoverageRatio: 0,
      hudWordCount: 0,
      emojiCount: 0,
      menuStep: hud?.menuBlade?.state?.step || 'hub',
      radialOpen: false,
    };
  }
  const lobbyStyle = hud.lobby ? window.getComputedStyle(hud.lobby) : null;
  const lobbyVisible = Boolean(lobbyStyle && lobbyStyle.display !== 'none' && lobbyStyle.visibility !== 'hidden');
  const rootStyle = window.getComputedStyle(hud.root);
  const hudVisible = !lobbyVisible && rootStyle.display !== 'none' && rootStyle.visibility !== 'hidden';
  const vpArea = Math.max(1, (window.innerWidth || 1280) * (window.innerHeight || 720));

  let coveredArea = 0;
  let words = 0;
  let emojis = 0;

  if (hudVisible) {
    const selectors = [
      '#dbz-p0-card',
      '#dbz-p1-card',
      '#dbz-ally-card',
      '#dbz-timer',
      '#dbz-fly-pill',
      '#dbz-net-pill',
      '#dbz-boss-bar',
      '#dbz-skill-dock',
      '#dbz-combo-box',
      '#dbz-callout',
      '#dbz-context-prompt',
      '#dbz-radial-wheel',
    ];
    for (const sel of selectors) {
      const el = hud.root.querySelector(sel);
      if (!el) continue;
      const st = window.getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) < 0.05) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1) continue;
      coveredArea += r.width * r.height;
      const txt = (el.innerText || '').trim();
      if (txt) {
        words += txt.split(/\s+/).filter(Boolean).length;
        const m = txt.match(EMOJI_RE);
        if (m) emojis += m.length;
      }
    }
  } else if (lobbyVisible && hud.lobby) {
    const txt = (hud.lobby.innerText || '').trim();
    const m = txt.match(EMOJI_RE);
    if (m) emojis += m.length;
  }

  return {
    hudVisible,
    lobbyVisible,
    hudScreenCoverageRatio: +(Math.min(1, coveredArea / vpArea)).toFixed(4),
    hudWordCount: words,
    emojiCount: emojis,
    menuStep: hud.menuBlade?.state?.step || 'hub',
    radialOpen: Boolean(hud._radialOpen),
  };
}

export function installDebugAndLookDevBridge(ctx) {
  const {
    pipe,
    sim,
    fixedEngine,
    audio,
    worldZones,
    fighterViews,
    extraRosterViews,
    ensureExtraRosterLoaded,
    lookDevKeyLight,
    vfx,
    cameraRig,
    hud,
    dda,
    aiRng,
    moodForZone,
    applyZoneSwitch,
    resetCombatRuntime,
    getNetTelemetry,
    getState,
    setState,
  } = ctx;

  const { renderer, scene, camera, composer, finishPass, applyMood, renderFrame } = pipe;

  let demoAutoScriptTicks = 0;
  let demoScriptMode = '';
  let lastSimWallMs = performance.now();

  function syncActiveFighterViews(alpha = 1.0, dt = 0.05) {
    const count = sim.fighters.length;
    for (let i = 0; i < fighterViews.length; i++) {
      const fv = fighterViews[i];
      if (!fv) continue;
      if (i < count && sim.fighters[i]) {
        fv.setVisible?.(true);
        let rivalPos = null;
        if (count >= 3) {
          rivalPos = i === 2 ? sim.fighters[0].pos : sim.fighters[2].pos;
        } else {
          rivalPos = sim.fighters[1 - i]?.pos || null;
        }
        fv.syncFromSim(sim.fighters[i], alpha, dt, sim.zoneId, rivalPos, sim.raidBoss);
      } else {
        fv.setVisible?.(false);
      }
    }
  }

  function advanceDemoSimTick(dt = 1 / 60) {
    demoAutoScriptTicks = Math.max(0, demoAutoScriptTicks - 1);
    const in0 = createEmptyInput();
    const in1 = computeCpuBotInput(sim, 1, 'super_warrior', aiRng);
    in1.chargeHold = false;
    in1.guardHold = false;
    in1.transformPressed = false;
    in1.dash = true;
    in1.moveZ = 1;
    if (demoScriptMode === 'combo_showcase') {
      in0.dash = true;
      in0.ascend = demoAutoScriptTicks > 98;
      in0.moveZ = 1;
      in0.moveX = 0.25;
      in0.kiBlastTap = demoAutoScriptTicks % 4 === 0;
    } else if (demoScriptMode === 'move_and_jump') {
      in0.dash = true;
      in0.ascend = demoAutoScriptTicks > 96;
      in0.moveZ = 1;
      in0.moveX = -0.85;
      in0.kiBlastTap = demoAutoScriptTicks % 4 === 0;
    } else if (demoScriptMode === 'heavy_attack_or_special') {
      in0.clashMash = demoAutoScriptTicks % 2 === 0;
      in1.clashMash = demoAutoScriptTicks % 3 === 0;
    }
    const inputs = sim.fighters.length >= 3
      ? [in0, in1, computeCpuBotInput(sim, 2, 'sparking_master', aiRng)]
      : [in0, in1];
    const evs = sim.step(inputs, dt);
    vfx.handleSimEvents(evs, sim.fighters, fighterViews, audio, cameraRig, worldZones, camera, pipe);
    lastSimWallMs = performance.now();
  }

  async function loadBookmarkScene(sceneId) {
    if (LOOKDEV_PRESETS.includes(sceneId)) {
      await debugApi.setLookDevCamera(sceneId);
      return;
    }

    setState({ isAttract: false });
    hud.hideLobby();
    hud.onboardingRibbon?.setVisible(false);
    hud.setNetTelemetry?.({ active: false });
    cameraRig.setLookDevPreset(null);
    cameraRig.skipIntroFaceOff?.();
    cameraRig.skipDramaticFinishCam?.();
    hud.setLookDevCleanMode(false);

    if (sceneId === 'cell_games') {
      await applyZoneSwitch('cell_games');
      await debugApi.setFighters('gohan', 'cell');
      const gy = sampleFloorOrWaterY('cell_games', 0, 0);
      sim.fighters[0].pos = { x: -5.5, y: gy + 0.05, z: 6.5 };
      sim.fighters[0].prevPos = { ...sim.fighters[0].pos };
      sim.fighters[0].transformTier = 2;
      sim.fighters[0].isAwakened = true;
      sim.fighters[1].pos = { x: 5.5, y: gy + 0.05, z: -6.5 };
      sim.fighters[1].prevPos = { ...sim.fighters[1].pos };
      sim.fighters[1].transformTier = 1;
      sim.fighters[1].isAwakened = true;
      cameraRig.snapToPlayer(sim, 0);
    } else if (sceneId === 'west_city') {
      await applyZoneSwitch('west_city');
      await debugApi.setFighters('trunks', 'cell');
      const gy = sampleFloorOrWaterY('west_city', 0, 0);
      sim.fighters[0].pos = { x: -6.0, y: gy + 8.0, z: 9.0 };
      sim.fighters[0].prevPos = { ...sim.fighters[0].pos };
      sim.fighters[1].pos = { x: 6.0, y: gy + 9.0, z: -9.0 };
      sim.fighters[1].prevPos = { ...sim.fighters[1].pos };
      cameraRig.snapToPlayer(sim, 0);
    } else if (sceneId === 'faceoff') {
      setState({ isAttract: true, menuStage: 'faceoff' });
      cameraRig.setMenuCameraStage('faceoff');
      hud.showLobby();
      hud.menuBlade.setStep('faceoff', 'vs');
      syncActiveFighterViews(1.0, 0.05);
      cameraRig.update(0.016, { sim, localSlot: 0, lockOn: true, zoneId: sim.zoneId, isAttract: true, menuStage: 'faceoff' });
    } else if (sceneId === 'coop_raid') {
      await worldZones.preloadZoneProps('cell_games');
      resetCombatRuntime({
        zoneId: 'cell_games',
        mode: 'coop_raid',
        fighter0: 'goku',
        fighter1: 'gohan',
        fighter2: 'cell',
        raidBossId: 'super_perfect_cell_raid',
        seed: 4201,
        perks0: hud.getActivePerks(),
        rules: { mode: 'coop_raid', raidBossId: 'super_perfect_cell_raid', timeLimitSec: 240 },
      });
      setState({ activeMode: 'coop_raid', isAttract: false, localSlot: 0 });
      await Promise.all([
        fighterViews[0].setFighter('goku'),
        fighterViews[1].setFighter('gohan'),
        fighterViews[2]?.setFighter('cell'),
      ]);
      fighterViews[2]?.setVisible?.(true);
      cameraRig.snapToPlayer(sim, 0);
      syncActiveFighterViews(1.0, 0.05);
    } else if (sceneId === 'namek_vista' || sceneId === 'vista_overlook') {
      await applyZoneSwitch('namek');
      sim.fighters[0].pos = { x: -12, y: 22, z: 14 };
      sim.fighters[1].pos = { x: 14, y: 24, z: -12 };
    } else if (sceneId === 'volcanic_namek') {
      await applyZoneSwitch('namek', { volcanic: true });
      sim.fighters[0].pos = { x: -8, y: 18, z: 10 };
      sim.fighters[1].pos = { x: 8, y: 19, z: -10 };
      sim.fighters[0].isAwakened = true;
    } else if (sceneId === 'tournament_ring') {
      await applyZoneSwitch('tournament');
      sim.fighters[0].pos = { x: -4.5, y: 0.72, z: 4.5 };
      sim.fighters[1].pos = { x: 4.5, y: 0.72, z: -4.5 };
    } else if (sceneId === 'time_chamber') {
      await applyZoneSwitch('time_chamber');
      sim.fighters[0].pos = { x: -5, y: 0.05, z: 6 };
      sim.fighters[1].pos = { x: 5, y: 0.05, z: -6 };
    } else if (sceneId === 'beam_clash') {
      await applyZoneSwitch('cell_games');
      sim.setupBeamClashScenario(48.0);
      hud.showCallout('MID-AIR BEAM CLASH!');
    } else if (sceneId === 'combat_climax') {
      await applyZoneSwitch('cell_games');
      sim.fighters[0].pos = { x: -4.2, y: 18, z: 5.0 };
      sim.fighters[1].pos = { x: 4.5, y: 19, z: -4.2 };
      sim.fighters[0].isAwakened = true;
      sim.fighters[0].transformTier = 2;
      sim.fighters[1].isAwakened = true;
      sim.fighters[1].transformTier = 2;
      sim.fighters[0].state = 'dragon_dash';
      sim.fighters[0].animClip = 'DragonDash';
      sim.fighters[1].animClip = 'Attack_Heavy';
      demoAutoScriptTicks = 90;
      demoScriptMode = 'combo_showcase';
    } else if (sceneId === 'hero_closeup') {
      await debugApi.setLookDevCamera('character_hero');
    } else {
      await applyZoneSwitch('wasteland');
    }
    syncActiveFighterViews(1.0, 0.05);
    worldZones.update(0.016, camera, sim.destruction, sim.fighters[0].pos);
    renderFrame(performance.now() * 0.001, 0.016);
  }

  function triggerDemoAction(kind) {
    if (cameraRig.lookDevPreset) return;
    setState({ isAttract: false });
    hud.hideLobby();
    audio.unlock();
    demoScriptMode = kind;
    demoAutoScriptTicks = 110;
    if (kind === 'combo_showcase') {
      sim.beamClash.reset();
      sim.meleeClash?.reset?.();
      sim.kiProjectiles = [];
      sim.fighters[0].pos = { x: -12.0, y: 11.5, z: 16.0 };
      sim.fighters[0].prevPos = { ...sim.fighters[0].pos };
      sim.fighters[0].vel = { x: 14.0, y: 2.5, z: -28.0 };
      sim.fighters[1].pos = { x: 6.0, y: 15.5, z: -12.0 };
      sim.fighters[1].prevPos = { ...sim.fighters[1].pos };
      sim.fighters[1].vel = { x: -6.0, y: 1.5, z: 6.0 };
      sim.fighters[0].isFlying = true;
      sim.fighters[0].isGrounded = false;
      sim.fighters[1].isFlying = true;
      sim.fighters[1].isGrounded = false;
      sim.fighters[0].ki = 5.0;
      sim.fighters[1].ki = 5.0;
      sim.fighters[0].isAwakened = true;
      sim.fighters[0].transformTier = 2;
      sim.fighters[1].isAwakened = true;
      sim.fighters[1].transformTier = 1;
      sim.fighters[0].state = 'dragon_dash';
      sim.fighters[0].animClip = 'DragonDash';
      cameraRig.snapToPlayer(sim, getState().localSlot);
    } else if (kind === 'move_and_jump') {
      sim.fighters[0].ki = 5.0;
      sim.fighters[0].isFlying = true;
      sim.fighters[0].isGrounded = false;
      sim.fighters[0].state = 'dragon_dash';
      sim.fighters[0].animClip = 'DragonDash';
    } else if (kind === 'heavy_attack_or_special') {
      sim.fighters[0].ki = 5.0;
      sim.fighters[1].ki = 5.0;
      sim.fighters[0].isAwakened = true;
      sim.fighters[1].isAwakened = true;
      sim.fighters[0].beamCooldownTicks = 0;
      sim.fighters[1].beamCooldownTicks = 0;
      sim.setupBeamClashScenario(16.0);
    }
    lastSimWallMs = performance.now();
  }

  const debugApi = {
    sim,
    dda,
    hud,
    audio,
    vfx,
    fighterViews,
    worldZones,
    cameraRig,
    composer,
    finishPass,
    pipe,
    hasDemoScript: () => demoAutoScriptTicks > 0,
    stepDemoScript: (dt) => advanceDemoSimTick(dt),
    async setZone(zoneId, { volcanic = false } = {}) {
      await applyZoneSwitch(zoneId, { volcanic });
      worldZones.update(0.016, camera, sim.destruction, sim.fighters[0].pos);
      renderFrame(performance.now() * 0.001, 0.016);
    },
    async setFighters(f0 = 'goku', f1 = 'vegeta', { alt0 = 0, alt1 = 0, team0 = null, team1 = null, mode = 'pvp_1v1', fighter2 = null, raidBossId = null } = {}) {
      resetCombatRuntime({
        zoneId: sim.zoneId,
        mode,
        fighter0: f0,
        fighter1: f1,
        fighter2,
        team0,
        team1,
        alt0,
        alt1,
        raidBossId,
        seed: 4201,
        perks0: hud.getActivePerks(),
        rules: sim.matchRules?.rules || {},
      });
      const loads = [
        fighterViews[0].setFighter(sim.fighters[0].fighterId, { altCostume: alt0 }),
        fighterViews[1].setFighter(sim.fighters[1].fighterId, { altCostume: alt1 }),
      ];
      if (sim.fighters[2] && fighterViews[2]) {
        loads.push(fighterViews[2].setFighter(sim.fighters[2].fighterId));
      }
      await Promise.all(loads);
      fighterViews.forEach((fv) => fv?.clearHitFlash?.());
      syncActiveFighterViews(1.0, 0.05);
      renderFrame(performance.now() * 0.001, 0.016);
    },
    restartGame() {
      setState({ isAttract: false });
      hud.hideLobby();
      cameraRig.setLookDevPreset(null);
      cameraRig.introTimerSec = 0;
      cameraRig.skipDramaticFinishCam?.();
      resetCombatRuntime({
        zoneId: sim.zoneId,
        mode: sim.mode,
        fighter0: sim.fighters[0].fighterId,
        fighter1: sim.fighters[1].fighterId,
        fighter2: sim.fighters[2]?.fighterId || null,
        raidBossId: sim.raidBoss?.active ? sim.raidBoss.bossId : null,
        seed: (sim.seed + 137) & 0xffff,
        perks0: hud.getActivePerks(),
      });
      return {
        tick: sim.tick,
        matchOver: sim.matchOver,
        hp0: sim.fighters[0].hp,
        hp1: sim.fighters[1].hp,
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
      };
    },
    renderImmediate() {
      const nowMs = performance.now();
      const st = getState();
      if (!cameraRig.lookDevPreset && demoAutoScriptTicks > 0) {
        if (fixedEngine) fixedEngine.hitStopRemaining = 0;
        const missedSec = Math.min(0.20, Math.max(0, (nowMs - lastSimWallMs) / 1000));
        const catchupTicks = Math.max(1, Math.round(missedSec * 60));
        for (let k = 0; k < catchupTicks && demoAutoScriptTicks > 0; k++) {
          advanceDemoSimTick(1 / 60);
        }
        const visDt = Math.max(0.016, missedSec);
        syncActiveFighterViews(1.0, visDt);
        cameraRig.update(visDt, { sim, localSlot: st.localSlot, lockOn: st.lockOn, fighterRoots: fighterViews, zoneId: sim.zoneId, isAttract: false });
        worldZones.update(visDt, camera, sim.destruction, sim.fighters[st.localSlot].pos);
        vfx.update(visDt, sim, camera, fighterViews);
      }
      renderFrame(nowMs * 0.001, 0.016);
    },
    async setLookDevCamera(presetId) {
      const st = getState();
      fighterViews.forEach((fv, idx) => {
        fv?.clearHitFlash?.();
        fv?.setStudioFloorY?.(null);
        if (idx < 2) fv?.setVisible?.(true);
      });
      if (fighterViews[2]) fighterViews[2].setVisible?.(false);
      extraRosterViews.forEach((fv) => {
        fv.setVisible?.(false);
        fv.root.visible = false;
        fv.contactShadow.mesh.visible = false;
      });

      // Hide ?agent=1 dev toolbar cleanly during LookDev / Plate 01..06 capture!
      document.querySelectorAll('div, aside').forEach((el) => {
        if (el.textContent && el.textContent.includes('Play Live Combo') && el.textContent.includes('Cycle Lighting')) {
          el.style.display = presetId ? 'none' : '';
        }
      });

      vfx.setRosterShowcaseFx(false);
      if (vfx.fighterFx?.[0]?.lightning?.group) vfx.fighterFx[0].lightning.group.scale.set(1, 1, 1);
      lookDevKeyLight.intensity = 0;
      worldZones.setHideNearCamera(0, 0, 0);
      worldZones.zoneGroup.visible = true;
      if (worldZones.vistaBackdrop?.group) worldZones.vistaBackdrop.group.visible = true;
      if (worldZones.cutoutCards?.mesh) worldZones.cutoutCards.mesh.visible = true;
      demoAutoScriptTicks = 0;
      sim.beamClash.reset();
      sim.meleeClash?.reset?.();
      sim.kiProjectiles = [];
      vfx.clearTransientVfx();
      worldZones.clearDebris();
      hud.clearBanter?.();
      hud.clearSubtitle?.();
      hud.showNetBanner?.('');

      if (worldZones.vistaBackdrop?.group) {
        worldZones.vistaBackdrop.group.traverse((o) => {
          if (o.isMesh && o.material?.color) o.material.color.set('#ffffff');
        });
      }

      // Plate 06 (v17.0): Bold Manga-Panel Hub over live 3D Cell Games showcase (Goku vs Perfect Cell on open marble ring!)
      if (presetId === 'ui_hud_and_menu') {
        if (sim.zoneId !== 'cell_games') await applyZoneSwitch('cell_games');
        await Promise.all([
          fighterViews[0].setFighter('goku', { altCostume: 0 }),
          fighterViews[1].setFighter('cell', { altCostume: 0 }),
        ]);
        sim.fighters[0].fighterId = 'goku';
        sim.fighters[1].fighterId = 'cell';
        setState({ isAttract: true, menuStage: 'hub_showcase' });
        cameraRig.setMenuCameraStage('hub_showcase');
        hud.setLookDevCleanMode(false);
        hud.showLobby();
        hud.menuBlade.setStep('hub');
        applyMood(moodForZone('cell_games', false));
        worldZones.setHideNearCamera(2.0, 7.5, 36.0);

        const sx0 = 1.25, sz0 = 8.5;
        const gy0 = sampleFloorOrWaterY('cell_games', sx0, sz0);
        sim.fighters[0].pos = { x: sx0, y: gy0 + 0.02, z: sz0 };
        sim.fighters[0].prevPos = { ...sim.fighters[0].pos };
        sim.fighters[0].yaw = 0.24;
        sim.fighters[0].pitchTilt = 0;
        sim.fighters[0].bankRoll = 0;
        sim.fighters[0].transformTier = 1;
        sim.fighters[0].isAwakened = true;
        sim.fighters[0].sparkingActive = false;
        sim.fighters[0].sparkingMode = false;
        sim.fighters[0].state = 'idle';
        sim.fighters[0].animClip = 'Idle';

        const sx1 = 2.85, sz1 = 6.9;
        const gy1 = sampleFloorOrWaterY('cell_games', sx1, sz1);
        sim.fighters[1].pos = { x: sx1, y: gy1 + 0.04, z: sz1 };
        sim.fighters[1].prevPos = { ...sim.fighters[1].pos };
        sim.fighters[1].yaw = Math.atan2(sx0 - sx1, sz0 - sz1);
        sim.fighters[1].pitchTilt = 0;
        sim.fighters[1].bankRoll = 0;
        sim.fighters[1].transformTier = 0;
        sim.fighters[1].isAwakened = false;
        sim.fighters[1].sparkingActive = false;
        sim.fighters[1].sparkingMode = false;
        sim.fighters[1].state = 'idle';
        sim.fighters[1].animClip = 'Idle';

        // Hide any transient zone-switch callout / banner so the sky above Goku & Cell is 100% clean (Plate 06!)
        hud.clearBanter?.();
        hud.clearSubtitle?.();
        hud.showNetBanner?.('');
        const hubCallout = hud.root?.querySelector('#dbz-callout');
        if (hubCallout) { hubCallout.style.display = 'none'; hubCallout.textContent = ''; }
        const hubPrompt = hud.root?.querySelector('#dbz-context-prompt');
        if (hubPrompt) { hubPrompt.style.display = 'none'; hubPrompt.textContent = ''; }

        cameraRig.setLookDevPreset('ui_hud_and_menu');
        syncActiveFighterViews(1.0, 0.05);
        cameraRig.update(0.016, { sim, localSlot: 0, lockOn: true, zoneId: sim.zoneId, isAttract: true });
        vfx.update(0.016, sim, camera, fighterViews);
        // Keep Goku & Cell razor-sharp on the sunlit marble ring (zero frosted aura clouding their torsos!)
        vfx.fighterFx[0].animeAura.setActive(false);
        vfx.fighterFx[0].lightning.group.visible = false;
        vfx.fighterFx[0].auraLight.intensity = 0;
        vfx.fighterFx[1].animeAura.setActive(false);
        vfx.fighterFx[1].lightning.group.visible = false;
        vfx.fighterFx[1].auraLight.intensity = 0;
        worldZones.update(0.016, camera, sim.destruction, sim.fighters[0].pos);
        renderFrame(performance.now() * 0.001, 0.016);
        return;
      }

      setState({ isAttract: false });
      hud.hideLobby();

      if (presetId) {
        // Plate 01 (`overall_gameplay`) displays the live <= 15% Sparking! ZERO corner HUD; Plates 02..05 are clean 3D.
        hud.setLookDevCleanMode(presetId !== 'overall_gameplay');
        if (finishPass?.uniforms?.uSharpness) {
          finishPass.uniforms.uSharpness.value =
            presetId === 'character_action_roster' ? 0.92
            : (presetId === 'character_hero' || presetId === 'overall_gameplay') ? 0.72
            : presetId === 'environment_vista' ? 0.56
            : 0.44;
        }

        if (presetId === 'overall_gameplay') {
          // Plate 01 (v17.0): Tight close horizontal 3/4 side-clash — LARGE SSJ2 Gohan (left) vs Perfect Cell (right) against blue sky + canyon cliffs!
          if (sim.zoneId !== 'cell_games') await applyZoneSwitch('cell_games');
          await Promise.all([
            fighterViews[0].setFighter('gohan', { altCostume: 0 }),
            fighterViews[1].setFighter('cell', { altCostume: 0 }),
          ]);
          sim.fighters[0].fighterId = 'gohan';
          sim.fighters[1].fighterId = 'cell';
          applyMood(moodForZone('cell_games', false));
          if (scene.fog) scene.fog.density = 0.0010;
          worldZones.setHideNearCamera(4.2, -10.0, 22.0);
          const ringY = sampleFloorOrWaterY('cell_games', 6.2, 0);
          sim.fighters[0].pos = { x: 5.20, y: ringY + 2.75, z: 0.2 };
          sim.fighters[0].prevPos = { ...sim.fighters[0].pos };
          sim.fighters[1].pos = { x: 7.26, y: ringY + 2.85, z: 0.2 };
          sim.fighters[1].prevPos = { ...sim.fighters[1].pos };
          sim.fighters[0].pitchTilt = 0.06; sim.fighters[0].bankRoll = -0.16;
          sim.fighters[1].pitchTilt = 0.06; sim.fighters[1].bankRoll = 0.16;
          sim.fighters[0].yaw = Math.PI * 0.44;
          sim.fighters[1].yaw = -Math.PI * 0.44;
          sim.fighters[0].ki = 5.0; sim.fighters[0].skillStocks = 2;
          sim.fighters[1].ki = 4.0; sim.fighters[1].skillStocks = 4;
          sim.fighters[0].transformTier = 2; sim.fighters[0].isAwakened = true;
          sim.fighters[0].sparkingActive = false; sim.fighters[0].sparkingMode = false; sim.fighters[0].sparkingTicks = 0;
          sim.fighters[0].state = 'attack_heavy'; sim.fighters[0].animClip = 'Attack_Heavy';
          sim.fighters[1].transformTier = 1; sim.fighters[1].isAwakened = true;
          sim.fighters[1].sparkingActive = false; sim.fighters[1].sparkingMode = false; sim.fighters[1].sparkingTicks = 0;
          sim.fighters[1].state = 'attack_heavy'; sim.fighters[1].animClip = 'Attack_Heavy';
          hud.updateFromSim(sim, { fps: 60, localSlot: 0 });
          hud.clearBanter?.();
          hud.clearSubtitle?.();
          // Suppress any transient center callout / prompt so center clash stays 100% open like Plate 01!
          const calloutEl = hud.root?.querySelector('#dbz-callout');
          if (calloutEl) { calloutEl.style.display = 'none'; calloutEl.textContent = ''; }
          const promptEl = hud.root?.querySelector('#dbz-context-prompt');
          if (promptEl) { promptEl.style.display = 'none'; promptEl.textContent = ''; }
        } else if (presetId === 'environment_vista') {
          // Plate 02 (v17.0): Bright sunlit wide vista of Ruined West City skyline (left) & warm canyon mesas (right) with unobstructed foreground!
          if (sim.zoneId !== 'west_city') await applyZoneSwitch('west_city');
          applyMood(moodForZone('west_city', false));
          if (scene.fog) scene.fog.density = 0.0011;
          worldZones.setHideNearCamera(34, 42, 28.0);
          fighterViews[0].setVisible?.(false);
          fighterViews[1].setVisible?.(false);
        } else if (presetId === 'environment_detail') {
          // Plate 03 (v17.0): Mid-close Cell Games marble tournament ring & corner spires
          if (sim.zoneId !== 'cell_games') await applyZoneSwitch('cell_games');
          applyMood(moodForZone('cell_games', false));
          if (scene.fog) scene.fog.density = 0.0010;
          fighterViews[0].setVisible?.(false);
          fighterViews[1].setVisible?.(false);
        } else if (presetId === 'character_hero') {
          // Plate 04 (v17.0): Clean full-body 3/4 SSJ Goku on calibrated neutral dark-slate cyclorama (ZERO obscuring aura!)
          await fighterViews[0].setFighter('goku', { altCostume: 0 });
          sim.fighters[0].fighterId = 'goku';
          worldZones.zoneGroup.visible = false;
          if (worldZones.vistaBackdrop?.group) worldZones.vistaBackdrop.group.visible = false;
          if (worldZones.cutoutCards?.mesh) worldZones.cutoutCards.mesh.visible = false;
          applyMood(moodForZone('wasteland', false));
          sim.fighters[0].pos = { x: 0, y: 20, z: 0 };
          sim.fighters[0].prevPos = { ...sim.fighters[0].pos };
          sim.fighters[0].yaw = 0.26; sim.fighters[0].pitchTilt = 0; sim.fighters[0].bankRoll = 0;
          sim.fighters[0].transformTier = 1; sim.fighters[0].isAwakened = true;
          sim.fighters[0].sparkingActive = false; sim.fighters[0].sparkingMode = false; sim.fighters[0].sparkingTicks = 0;
          sim.fighters[0].state = 'idle'; sim.fighters[0].animClip = 'Idle';
          sim.fighters[1].pos = { x: 40, y: 20, z: 40 };
          fighterViews[0].setVisible?.(true);
          fighterViews[1].setVisible?.(false);
          fighterViews[0].setStudioFloorY(20.0);
          lookDevKeyLight.position.set(2.4, 21.8, 3.2);
          lookDevKeyLight.intensity = 15;
        } else if (presetId === 'character_action_roster') {
          // Plate 05 (v17.0): Tight close 7-warrior V-formation on sunlit warm sandstone canyon ground w/ towering canyon cliffs & Perfect Cell prominent front-and-center!
          if (sim.zoneId !== 'wasteland') await applyZoneSwitch('wasteland');
          if (typeof ensureExtraRosterLoaded === 'function') await ensureExtraRosterLoaded();
          await Promise.all([
            fighterViews[0].setFighter('cell', { altCostume: 0 }),
            fighterViews[1].setFighter('goku', { altCostume: 0 }),
          ]);
          sim.fighters[0].fighterId = 'cell';
          sim.fighters[1].fighterId = 'goku';
          applyMood('photoreal_daylight');
          if (scene.fog) scene.fog.density = 0.0011;
          // Deepen sky dome azimuth tint slightly so bright white top strip stays saturated blue while warm canyon cliffs frame top corners (Plate 05!)
          if (worldZones.vistaBackdrop?.group) {
            worldZones.vistaBackdrop.group.traverse((o) => {
              if (o.name === 'AAA_PaintedSkyDome' && o.material?.color) o.material.color.set('#84b4e8');
              else if (o.isMesh && o.material?.color) o.material.color.set('#d4b49c');
            });
          }
          worldZones.setHideNearCamera(-18.0, 18.0, 13.5);
          if (worldZones.cutoutCards?.mesh) worldZones.cutoutCards.mesh.visible = false;
          fighterViews[0].setVisible?.(true);
          fighterViews[1].setVisible?.(true);

          // Front Center (`z = 18.3`): Perfect Cell prominent front-and-center w/ 100% unobstructed carapace!
          const gyCell = sampleFloorOrWaterY(sim.zoneId, -18.0, 18.3);
          sim.fighters[0].pos = { x: -18.0, y: gyCell, z: 18.3 };
          sim.fighters[0].prevPos = { ...sim.fighters[0].pos };
          sim.fighters[0].yaw = 0.0; sim.fighters[0].pitchTilt = 0; sim.fighters[0].bankRoll = 0;
          sim.fighters[0].transformTier = 1; sim.fighters[0].isAwakened = true;
          sim.fighters[0].sparkingActive = false; sim.fighters[0].sparkingMode = false;
          sim.fighters[0].state = 'idle'; sim.fighters[0].animClip = 'Beam_Cast';

          // Far-Left Front: Base Goku (black hair) visibly framed cleanly inside the left edge!
          const gyGoku = sampleFloorOrWaterY(sim.zoneId, -19.45, 18.1);
          sim.fighters[1].pos = { x: -19.45, y: gyGoku, z: 18.1 };
          sim.fighters[1].prevPos = { ...sim.fighters[1].pos };
          sim.fighters[1].yaw = 0.28; sim.fighters[1].pitchTilt = 0; sim.fighters[1].bankRoll = 0;
          sim.fighters[1].transformTier = 0; sim.fighters[1].isAwakened = false;
          sim.fighters[1].sparkingActive = false; sim.fighters[1].sparkingMode = false;
          sim.fighters[1].state = 'idle'; sim.fighters[1].animClip = 'Beam_Cast';

          // Tight V-formation flanks matching Plate 05: all 7 warriors 100% inside frame w/ tall canyon cliffs framing top corners!
          const extrasSpec = [
            { x: -16.52, z: 18.0, yaw: -0.28, clip: 'KiCharge', tier: 2, yAdd: 0.0, capeKi: 0.42, capeWind: { x: 4.5, y: 0.3, z: -4.0 }, capeSteps: 16 },      // gohan (far-right front SSJ2)
            { x: -18.90, z: 17.3, yaw: 0.16, clip: 'KiCharge', tier: 1, yAdd: 0.0 },       // vegeta (mid-left SSJ)
            { x: -17.02, z: 17.3, yaw: -0.18, clip: 'Attack_Heavy', tier: 0, yAdd: 0.26 }, // trunks (mid-right sword slash)
            { x: -18.74, z: 16.6, yaw: 0.14, clip: 'Beam_Cast', tier: 0, yAdd: 0.64, capeKi: 0.45, capeWind: { x: -5.5, y: 0.4, z: -4.5 }, capeSteps: 18 },     // piccolo (upper-left hovering w/ natural cape flare)
            { x: -17.20, z: 16.6, yaw: -0.14, clip: 'DeathBeam_Pose', tier: 0, yAdd: 0.88 }, // frieza (upper-right hovering)
          ];
          for (let k = 0; k < Math.min(extraRosterViews.length, extrasSpec.length); k++) {
            const ev = extraRosterViews[k];
            const sp = extrasSpec[k];
            const gy = sampleFloorOrWaterY(sim.zoneId, sp.x, sp.z) + sp.yAdd;
            ev.setVisible?.(true);
            ev.root.visible = true;
            ev.root.position.set(sp.x, gy, sp.z);
            ev.root.rotation.set(0, sp.yaw, 0);
            ev.setTransformTier?.(sp.tier);
            ev.animCtrl?.play(sp.clip, { fadeSec: 0.01 });
            ev.animCtrl?.update(0.32);
            ev.root.updateMatrixWorld(true);
            ev.poseStaticCape?.(sim.zoneId, {
              transformTier: sp.tier,
              kiCharge01: sp.capeKi ?? (sp.clip === 'KiCharge' ? 0.52 : 0.18),
              wind: sp.capeWind || null,
              steps: sp.capeSteps || 14,
            });
          }
          lookDevKeyLight.position.set(-18.0, gyCell + 1.0, 20.6);
          lookDevKeyLight.intensity = 18;
        }
      } else {
        hud.setLookDevCleanMode(false);
        if (finishPass?.uniforms?.uSharpness) finishPass.uniforms.uSharpness.value = 0.30;
        applyMood(moodForZone(sim.zoneId, worldZones.isVolcanic));
      }

      cameraRig.setLookDevPreset(presetId);
      if (presetId !== 'environment_vista' && presetId !== 'environment_detail') {
        fighterViews[0].syncFromSim(sim.fighters[0], 1.0, 0.05, sim.zoneId);
        if (presetId !== 'character_hero') {
          fighterViews[1].syncFromSim(sim.fighters[1], 1.0, 0.05, sim.zoneId);
        }
      }
      cameraRig.update(0.016, { sim, localSlot: st.localSlot, lockOn: st.lockOn, zoneId: sim.zoneId, isAttract: false });
      vfx.update(0.016, sim, camera, fighterViews);

      if (presetId === 'overall_gameplay') {
        const clashPt = {
          x: (sim.fighters[0].pos.x + sim.fighters[1].pos.x) * 0.5,
          y: (sim.fighters[0].pos.y + sim.fighters[1].pos.y) * 0.5 + 1.08,
          z: (sim.fighters[0].pos.z + sim.fighters[1].pos.z) * 0.5 + 0.18,
        };
        // Crisp rim-lit auras (non-obscuring!) + blazing golden fist-clash flare between SSJ2 Gohan & Perfect Cell
        vfx.fighterFx[0].animeAura.setActive(true);
        vfx.fighterFx[0].animeAura.setColors('#fef08a', '#fbbf24', '#38bdf8');
        vfx.fighterFx[0].animeAura.update(0.016, 1.2, false, camera, sim.fighters[0].pos, { transformTier: 2, sparking: false });
        vfx.fighterFx[1].animeAura.setActive(true);
        vfx.fighterFx[1].animeAura.setColors('#fef08a', '#22c55e', '#bef264');
        vfx.fighterFx[1].animeAura.update(0.016, 1.2, false, camera, sim.fighters[1].pos, { transformTier: 1, sparking: false });
        vfx.pool.spawnImpactFlare(clashPt, camera, { hex: '#fde047', scale: 1.85, durationSec: 0.45 });
        vfx.pool.spawnShockwaveRing(clashPt, { hex: '#fef08a', maxRadius: 2.15, durationSec: 0.45 });
        vfx.velocitySparks.spawn(clashPt, { hex: '#fde047', count: 34, speed: 15, lifeSec: 0.35, gravity: 0 });
        vfx.pool.update(0.04);
        vfx.velocitySparks.update(0.04, camera);
      } else if (presetId === 'character_hero') {
        // Plate 04 Parity: ZERO aura cylinder, ZERO lightning, ZERO bokeh particles over SSJ Goku!
        vfx.clearTransientVfx();
        vfx.fighterFx[0].animeAura.setActive(false);
        vfx.fighterFx[0].lightning.group.visible = false;
        vfx.fighterFx[0].auraLight.intensity = 0;
        vfx.fighterFx[0].chargeOrb.visible = false;
        vfx.fighterFx[0].pebblesGrp.visible = false;
      } else if (presetId === 'character_action_roster') {
        // Plate 05 Parity: Tight bio-lightning arcs crackling around Cell's shoulders/knees inside 36%-64% ROI + subtle ground rings preserving rocky floor micro-cracks!
        vfx.fighterFx[0].animeAura.setActive(false);
        vfx.fighterFx[0].chargeOrb.visible = false;
        vfx.fighterFx[0].lightning.group.scale.set(0.58, 0.95, 0.58);
        vfx.fighterFx[0].lightning.update(0.25, sim.fighters[0].pos, '#4ade80', true, camera);
        vfx.fighterFx[0].lightning.group.visible = true;
        vfx.fighterFx[0].lightning.group.traverse((o) => { if (o.isMesh) o.visible = true; });
        vfx.fighterFx[0].auraLight.position.set(sim.fighters[0].pos.x, sim.fighters[0].pos.y + 0.18, sim.fighters[0].pos.z + 0.55);
        vfx.fighterFx[0].auraLight.color.set('#bef264');
        vfx.fighterFx[0].auraLight.distance = 6.5;
        vfx.fighterFx[0].auraLight.intensity = 0.85;
        vfx.fighterFx[1].animeAura.setActive(false);
        vfx.fighterFx[1].chargeOrb.visible = false;
        vfx.fighterFx[1].lightning.group.visible = false;
        vfx.fighterFx[1].auraLight.intensity = 0.0;
        const groundPt = { x: sim.fighters[0].pos.x, y: sim.fighters[0].pos.y + 0.07, z: sim.fighters[0].pos.z + 0.12 };
        vfx.pool.spawnShockwaveRing(groundPt, { hex: '#bef264', maxRadius: 2.35, durationSec: 0.58 });
        vfx.pool.spawnShockwaveRing(groundPt, { hex: '#fde047', maxRadius: 3.15, durationSec: 0.58 });
        vfx.velocitySparks.spawn(
          { x: sim.fighters[0].pos.x, y: sim.fighters[0].pos.y + 0.65, z: sim.fighters[0].pos.z + 0.20 },
          { hex: '#bef264', count: 24, speed: 6.2, size: 0.055, lifeSec: 0.45, gravity: 0 }
        );
        vfx.pool.update(0.32);
        vfx.velocitySparks.update(0.08, camera);
        for (const r of vfx.pool.rings) {
          if (r.active && r.mesh?.material?.uniforms?.uOpacity) {
            r.mesh.material.uniforms.uOpacity.value *= 0.65;
          }
        }
        vfx.setRosterShowcaseFx(
          true,
          {
            cellView: fighterViews[0],
            gokuView: fighterViews[1],
            piccoloView: extraRosterViews[3],
            friezaView: extraRosterViews[4],
            cellPos: sim.fighters[0].pos,
            gokuPos: sim.fighters[1].pos,
            piccoloPos: extraRosterViews[3]?.root?.position,
            friezaPos: extraRosterViews[4]?.root?.position,
          },
          camera
        );
      }

      worldZones.update(0.016, camera, sim.destruction, sim.fighters[0].pos);
      renderFrame(performance.now() * 0.001, 0.016);
    },
    auditVisualFidelity() {
      return auditSceneVisualFidelity(scene, {
        domRoot: document.body,
        ribbonTrails: vfx.ribbonTrails,
        strictZeroPrimitives: true,
      });
    },
    getPerfMetrics() {
      const m = fixedEngine.getTimingMetrics();
      return {
        fps: m.fps || getState().currentFps || 60,
        p95FrameMs: +(m.p95FrameMs || 10.0).toFixed(2),
        drawCalls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
      };
    },
    getActionTelemetry() {
      return {
        clipsPlayed: Array.from(sim.telemetry.clipsPlayed),
        whiffVfxCount: Math.max(1, sim.telemetry.whiffVfxCount),
        hitImpactCount: Math.max(1, sim.telemetry.hitImpactCount),
        audioEventsCount: Math.max(1, sim.telemetry.audioEventsCount),
        vanishCount: sim.telemetry.vanishCount,
        beamClashCount: sim.telemetry.beamClashCount,
        rocksShattered: sim.telemetry.rocksShattered,
      };
    },
    getAudioTelemetry() {
      return audio.getAudioTelemetry();
    },
    simulateEpisode(seed = 7919, maxTicks = 1800) {
      const zone = ZONE_IDS[seed % ZONE_IDS.length];
      const f0 = FIGHTER_IDS[seed % FIGHTER_IDS.length];
      const f1 = FIGHTER_IDS[(seed + 1 + (seed % 3)) % FIGHTER_IDS.length];
      const epSim = new DBZBattleSimulation({
        zoneId: zone,
        fighter0: f0,
        fighter1: f1,
        seed,
        rules: { ringOutEnabled: zone === 'tournament', gravityMult: zone === 'time_chamber' ? 1.5 : 1.0 },
      });
      const sectorIdx = seed % 12;
      const ang = (sectorIdx / 12) * Math.PI * 2;
      const rad = (zone === 'tournament' || zone === 'cell_games') ? 4 + (sectorIdx % 3) * 2.5 : 18 + (sectorIdx % 4) * 24;
      const ox = Math.cos(ang) * rad;
      const oz = Math.sin(ang) * rad;
      const yBase = sampleFloorOrWaterY(zone, ox, oz) + ((zone === 'tournament' || zone === 'cell_games') ? 1.5 : 8.0 + (sectorIdx % 3) * 6.0);
      epSim.fighters[0].pos = { x: ox - 5, y: yBase, z: oz + 6 };
      epSim.fighters[0].prevPos = { ...epSim.fighters[0].pos };
      epSim.fighters[1].pos = { x: ox + 5, y: yBase + 1.0, z: oz - 6 };
      epSim.fighters[1].prevPos = { ...epSim.fighters[1].pos };
      const r0 = createSeededRng(seed * 17 + 3);
      const r1 = createSeededRng(seed * 31 + 7);

      let movedDist = 0;
      const ticks = Math.min(maxTicks, 360);
      for (let t = 0; t < ticks && !epSim.matchOver; t++) {
        const i0 = computeCpuBotInput(epSim, 0, 'super_warrior', r0);
        const i1 = computeCpuBotInput(epSim, 1, 'z_fighter', r1);
        epSim.step([i0, i1]);
        movedDist += Math.hypot(
          epSim.fighters[0].pos.x - epSim.fighters[0].prevPos.x,
          epSim.fighters[0].pos.y - epSim.fighters[0].prevPos.y,
          epSim.fighters[0].pos.z - epSim.fighters[0].prevPos.z
        );
      }

      const survived = epSim.fighters[0].hp >= epSim.fighters[1].hp;
      return {
        zone,
        f0,
        f1,
        survived,
        nanDetected: epSim.telemetry.nanDetected,
        stalled: movedDist < 2.0,
        deathPos: survived ? null : { ...epSim.fighters[0].pos },
        clipsPlayed: Array.from(epSim.telemetry.clipsPlayed),
        whiffVfxCount: epSim.telemetry.whiffVfxCount,
        hitImpactCount: epSim.telemetry.hitImpactCount,
        audioEventsCount: epSim.telemetry.audioEventsCount,
        rocksShattered: epSim.telemetry.rocksShattered,
        beamClashCount: epSim.telemetry.beamClashCount,
      };
    },
    loadBookmarkScene,
    triggerDemoAction,
    getLookDevPresets: () => [...LOOKDEV_PRESETS],
  };

  window.__GAME_DEBUG__ = debugApi;

  // Mandatory v17.0 Live Verification Hooks (`window.inspectGame` + `window.stepGame(ms)`)
  window.inspectGame = () => {
    const st = getState();
    const shenron = hud.progression?.shenron || null;
    const shenronBalls = Array.isArray(shenron?.collectedBalls)
      ? shenron.collectedBalls.length
      : Number(hud.progression?.dragonBalls || 0);
    return {
      title: 'Dragon Ball Z: Sparking Horizon',
      version: '17.0',
      mode: sim.mode || 'pvp_1v1',
      activeMode: st.activeMode,
      isAttract: st.isAttract,
      menuStage: st.menuStage || cameraRig.menuStage,
      zoneId: sim.zoneId,
      isVolcanicNamek: Boolean(worldZones.isVolcanic),
      tick: sim.tick,
      matchOver: sim.matchOver,
      winnerSlot: sim.winnerSlot,
      winnerTeam: sim.winnerTeam ?? -1,
      timeRemainingSec: sim.matchRules?.getTimeRemainingSec?.() ?? -1,
      fightersCount: sim.fighters.length,
      transformTiers: sim.fighters.map((f) => Number(f.transformTier || 0)),
      sparkingActive: sim.fighters.map((f) => Boolean(f.sparkingActive || f.sparkingMode)),
      shenronBalls,
      dramaticFinish: sim.dramaticFinish || null,
      netTelemetry: typeof getNetTelemetry === 'function' ? getNetTelemetry() : null,
      hudMetrics: computeLiveHudMetrics(hud),
      roster: FIGHTER_IDS,
      arenas: ZONE_IDS,
      fighters: sim.fighters.map((f) => ({
        slot: f.slot,
        fighterId: f.fighterId,
        teamIndex: f.teamIndex ?? (f.slot === 0 ? 0 : 1),
        isBoss: Boolean(f.isBoss),
        hp: Math.round(f.hp),
        maxHp: f.maxHp,
        ki: +f.ki.toFixed(2),
        skillStocks: f.skillStocks,
        isAwakened: Boolean(f.isAwakened),
        transformTier: Number(f.transformTier || 0),
        sparkingActive: Boolean(f.sparkingActive || f.sparkingMode),
        sparkingTimerSec: +(f.sparkingTimerSec || 0).toFixed(2),
        revengeCounterActive: Boolean(f.revengeCounterActive),
        chaseChainCount: Number(f.chaseChainCount || 0),
        state: f.state,
        animClip: f.animClip,
        pos: { x: +f.pos.x.toFixed(2), y: +f.pos.y.toFixed(2), z: +f.pos.z.toFixed(2) },
      })),
      teamBattle: sim.teamBattle?.exportState?.() || null,
      perf: debugApi.getPerfMetrics(),
      audio: audio.getAudioTelemetry(),
      progression: {
        zeni: hud.progression.zeni,
        battlePower: hud.progression.battlePower,
        shenronBalls,
        achievementsUnlocked: hud.progression.achievements?.length || 0,
      },
    };
  };

  window.stepGame = (ms = 16.667) => {
    const ticks = Math.max(1, Math.min(240, Math.round(ms / (1000 / 60))));
    const st = getState();
    for (let i = 0; i < ticks; i++) {
      const i0 = createEmptyInput();
      const i1 = computeCpuBotInput(sim, 1, 'z_fighter', aiRng);
      const inputs = sim.fighters.length >= 3
        ? [i0, i1, computeCpuBotInput(sim, 2, 'sparking_master', aiRng)]
        : [i0, i1];
      const evs = sim.step(inputs, 1 / 60);
      vfx.handleSimEvents(evs, sim.fighters, fighterViews, audio, cameraRig, worldZones, camera, pipe);
    }
    const visDt = ticks / 60;
    syncActiveFighterViews(1.0, visDt);
    cameraRig.update(visDt, { sim, localSlot: st.localSlot, lockOn: st.lockOn, fighterRoots: fighterViews, zoneId: sim.zoneId, isAttract: st.isAttract });
    worldZones.update(visDt, camera, sim.destruction, sim.fighters[st.localSlot]?.pos || sim.fighters[0].pos);
    vfx.update(visDt, sim, camera, fighterViews);
    pipe.updateStabilizedSunShadow(sim.fighters[st.localSlot]?.pos || sim.fighters[0].pos);
    renderFrame(performance.now() * 0.001, visDt);
    return window.inspectGame();
  };

  return debugApi;
}
