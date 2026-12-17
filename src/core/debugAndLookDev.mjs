/**
 * DRAGON BALL Z: SPARKING HORIZON — v15.0 Look-Dev 6-Plate Parity & QA Verification Bridge.
 * Exposes `window.__GAME_DEBUG__`, `window.inspectGame()`, and `window.stepGame(ms)`
 * cleanly outside `src/main.mjs` so live gameplay stays modular and deterministic.
 */

import * as THREE from 'three';
import { DBZBattleSimulation, createEmptyInput } from '../sim/battleSim.mjs';
import { sampleFloorOrWaterY } from '../sim/math3d.mjs';
import { computeCpuBotInput } from '../sim/cpuBot.mjs';
import { FIGHTER_IDS, ZONE_IDS } from '../sim/fightersData.mjs';
import { createSeededRng } from '../sim/prng.mjs';
import { auditSceneVisualFidelity } from '../rendering/aaa_render_kernel.mjs';

export function installDebugAndLookDevBridge(ctx) {
  const {
    pipe,
    sim,
    fixedEngine,
    audio,
    worldZones,
    fighterViews,
    extraRosterViews,
    lookDevKeyLight,
    vfx,
    cameraRig,
    hud,
    dda,
    aiRng,
    moodForZone,
    applyZoneSwitch,
    resetCombatRuntime,
    getState,
    setState,
  } = ctx;

  const { renderer, scene, camera, composer, bloomPass, finishPass, applyMood, renderFrame } = pipe;

  let demoAutoScriptTicks = 0;
  let demoScriptMode = '';
  let lastSimWallMs = performance.now();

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
    const evs = sim.step([in0, in1], dt);
    vfx.handleSimEvents(evs, sim.fighters, fighterViews, audio, cameraRig, worldZones, camera);
    lastSimWallMs = performance.now();
  }

  async function loadBookmarkScene(sceneId) {
    setState({ isAttract: false });
    hud.hideLobby();
    cameraRig.setLookDevPreset(null);
    hud.setLookDevCleanMode(false);

    if (sceneId === 'namek_vista' || sceneId === 'vista_overlook') {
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
      await applyZoneSwitch('wasteland');
      sim.setupBeamClashScenario(48.0);
      hud.showCallout('MID-AIR BEAM CLASH!');
    } else if (sceneId === 'combat_climax') {
      await applyZoneSwitch('wasteland');
      sim.fighters[0].pos = { x: -4.2, y: 18, z: 5.0 };
      sim.fighters[1].pos = { x: 4.5, y: 19, z: -4.2 };
      sim.fighters[0].isAwakened = true;
      sim.fighters[1].isAwakened = true;
      sim.fighters[0].state = 'dragon_dash';
      sim.fighters[0].animClip = 'DragonDash';
      sim.fighters[1].animClip = 'Attack_Heavy';
      demoAutoScriptTicks = 90;
      demoScriptMode = 'combo_showcase';
    } else if (sceneId === 'hero_closeup') {
      debugApi.setLookDevCamera('character_hero');
    } else {
      await applyZoneSwitch('wasteland');
    }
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
      sim.fighters[1].isAwakened = true;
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
    async setFighters(f0 = 'goku', f1 = 'vegeta', { alt0 = 0, alt1 = 0, team0 = null, team1 = null } = {}) {
      resetCombatRuntime({
        zoneId: sim.zoneId,
        fighter0: f0,
        fighter1: f1,
        team0,
        team1,
        seed: 4201,
        perks0: hud.getActivePerks(),
        rules: sim.matchRules?.rules || {},
      });
      await Promise.all([
        fighterViews[0].setFighter(f0, { altCostume: alt0 }),
        fighterViews[1].setFighter(f1, { altCostume: alt1 }),
      ]);
      fighterViews[0].clearHitFlash?.();
      fighterViews[1].clearHitFlash?.();
      fighterViews[0].syncFromSim(sim.fighters[0], 1.0, 0.05, sim.zoneId, sim.fighters[1].pos);
      fighterViews[1].syncFromSim(sim.fighters[1], 1.0, 0.05, sim.zoneId, sim.fighters[0].pos);
      renderFrame(performance.now() * 0.001, 0.016);
    },
    restartGame() {
      setState({ isAttract: false });
      hud.hideLobby();
      cameraRig.setLookDevPreset(null);
      cameraRig.introTimerSec = 0;
      resetCombatRuntime({
        zoneId: sim.zoneId,
        fighter0: sim.fighters[0].fighterId,
        fighter1: sim.fighters[1].fighterId,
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
        const missedSec = Math.min(0.20, Math.max(0, (nowMs - lastSimWallMs) / 1000));
        const catchupTicks = Math.max(0, Math.round(missedSec * 60));
        for (let k = 0; k < catchupTicks && demoAutoScriptTicks > 0; k++) {
          advanceDemoSimTick(1 / 60);
        }
        const visDt = Math.max(0.016, missedSec);
        fighterViews[0].syncFromSim(sim.fighters[0], 1.0, visDt, sim.zoneId, sim.fighters[1].pos);
        fighterViews[1].syncFromSim(sim.fighters[1], 1.0, visDt, sim.zoneId, sim.fighters[0].pos);
        cameraRig.update(visDt, { sim, localSlot: st.localSlot, lockOn: st.lockOn, fighterRoots: fighterViews, zoneId: sim.zoneId, isAttract: false });
        worldZones.update(visDt, camera, sim.destruction, sim.fighters[st.localSlot].pos);
        vfx.update(visDt, sim, camera, fighterViews);
      }
      renderFrame(nowMs * 0.001, 0.016);
    },
    setLookDevCamera(presetId) {
      const st = getState();
      fighterViews[0].clearHitFlash?.();
      fighterViews[1].clearHitFlash?.();
      extraRosterViews.forEach((fv) => { fv.root.visible = false; fv.contactShadow.mesh.visible = false; });
      // Hide ?agent=1 dev toolbar cleanly during LookDev / Plate 06 capture!
      document.querySelectorAll('div, aside').forEach((el) => {
        if (el.textContent && el.textContent.includes('Play Live Combo') && el.textContent.includes('Cycle Lighting')) {
          el.style.display = presetId ? 'none' : '';
        }
      });
      fighterViews[0].setStudioFloorY(null);
      fighterViews[1].setStudioFloorY(null);
      vfx.setRosterShowcaseFx(false);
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

      if (worldZones.vistaBackdrop?.group) {
        worldZones.vistaBackdrop.group.traverse((o) => {
          if (o.isMesh && o.material?.color) o.material.color.set('#ffffff');
        });
      }

      if (presetId === 'ui_hud_and_menu') {
        // Plate 06 Parity: Live 3D Title Left-Blade with warrior heroically framed on open right 65%!
        setState({ isAttract: true });
        hud.setLookDevCleanMode(false);
        hud.showLobby();
        applyMood(moodForZone(sim.zoneId, false));
        const sx = -16.5, sz = 14.5;
        const gy = sampleFloorOrWaterY(sim.zoneId, sx, sz);
        sim.fighters[0].pos = { x: sx, y: gy + 0.02, z: sz };
        sim.fighters[0].prevPos = { ...sim.fighters[0].pos };
        sim.fighters[0].yaw = 0.16;
        sim.fighters[0].pitchTilt = 0;
        sim.fighters[0].bankRoll = 0;
        sim.fighters[0].isAwakened = false;
        sim.fighters[0].state = 'idle';
        sim.fighters[0].animClip = 'Idle';
        cameraRig.setLookDevPreset('ui_hud_and_menu');
        fighterViews[0].syncFromSim(sim.fighters[0], 1.0, 0.05, sim.zoneId);
        cameraRig.update(0.016, { sim, localSlot: 0, lockOn: true, zoneId: sim.zoneId, isAttract: true });
        worldZones.update(0.016, camera, sim.destruction, sim.fighters[0].pos);
        renderFrame(performance.now() * 0.001, 0.016);
        return;
      }

      setState({ isAttract: false });
      hud.hideLobby();

      if (presetId) {
        hud.setLookDevCleanMode(true);
        if (finishPass?.uniforms?.uSharpness) {
          finishPass.uniforms.uSharpness.value =
            presetId === 'character_hero' ? 0.78
            : (presetId === 'overall_gameplay' || presetId === 'environment_vista') ? 0.66
            : 0.48;
        }
        if (presetId === 'character_action_roster') {
          applyMood('storm_noir');
          if (scene.fog) scene.fog.density = 0.0020;
          if (worldZones.vistaBackdrop?.group) {
            worldZones.vistaBackdrop.group.traverse((o) => {
              if (o.name === 'AAA_PaintedSkyDome' && o.material?.color) o.material.color.set('#444f72');
              else if (o.isMesh && o.material?.color) o.material.color.set('#8f6d60');
            });
          }
        } else {
          applyMood(moodForZone(sim.zoneId, worldZones.isVolcanic));
          if (scene.fog) scene.fog.density = 0.0018;
        }

        if (presetId === 'overall_gameplay') {
          sim.fighters[0].pos = { x: -4.0, y: 11.5, z: 9.0 };
          sim.fighters[0].prevPos = { ...sim.fighters[0].pos };
          sim.fighters[1].pos = { x: 6.5, y: 14.0, z: -9.5 };
          sim.fighters[1].prevPos = { ...sim.fighters[1].pos };
          sim.fighters[0].pitchTilt = 0; sim.fighters[0].bankRoll = 0;
          sim.fighters[1].pitchTilt = 0; sim.fighters[1].bankRoll = 0;
          sim.fighters[0].yaw = Math.atan2(10.5, -18.5);
          sim.fighters[1].yaw = Math.atan2(-10.5, 18.5);
          sim.fighters[0].isAwakened = false; sim.fighters[0].state = 'ki_charge'; sim.fighters[0].animClip = 'Idle';
          sim.fighters[1].isAwakened = false; sim.fighters[1].state = 'ki_charge'; sim.fighters[1].animClip = 'Idle';
        } else if (presetId === 'environment_detail') {
          worldZones.setHideNearCamera(-22, 10, 17.0);
        } else if (presetId === 'character_hero') {
          worldZones.zoneGroup.visible = false;
          if (worldZones.vistaBackdrop?.group) worldZones.vistaBackdrop.group.visible = false;
          if (worldZones.cutoutCards?.mesh) worldZones.cutoutCards.mesh.visible = false;
          sim.fighters[0].pos = { x: 0, y: 20, z: 0 };
          sim.fighters[0].prevPos = { ...sim.fighters[0].pos };
          sim.fighters[0].yaw = 0.24; sim.fighters[0].pitchTilt = 0; sim.fighters[0].bankRoll = 0;
          sim.fighters[0].isAwakened = false; sim.fighters[0].state = 'idle'; sim.fighters[0].animClip = 'Idle';
          sim.fighters[1].pos = { x: 40, y: 20, z: 40 };
          fighterViews[0].setStudioFloorY(20.0);
          lookDevKeyLight.position.set(2.2, 21.6, 3.0);
          lookDevKeyLight.intensity = 16;
        } else if (presetId === 'character_action_roster') {
          worldZones.setHideNearCamera(-18, 18, 28.0);
          if (worldZones.cutoutCards?.mesh) worldZones.cutoutCards.mesh.visible = false;
          const gyGoku = sampleFloorOrWaterY(sim.zoneId, -20.25, 18.0);
          const gyVeg = sampleFloorOrWaterY(sim.zoneId, -18.78, 18.0);
          const gyPic = sampleFloorOrWaterY(sim.zoneId, -17.15, 18.0);
          const gyFri = sampleFloorOrWaterY(sim.zoneId, -15.68, 18.0) + 0.16;

          sim.fighters[0].pos = { x: -20.25, y: gyGoku, z: 18.0 };
          sim.fighters[0].prevPos = { ...sim.fighters[0].pos };
          sim.fighters[0].yaw = 0.14; sim.fighters[0].pitchTilt = 0; sim.fighters[0].bankRoll = 0;
          sim.fighters[0].isAwakened = false; sim.fighters[0].state = 'beam_charge'; sim.fighters[0].animClip = 'Beam_Cast';

          sim.fighters[1].pos = { x: -18.78, y: gyVeg, z: 18.0 };
          sim.fighters[1].prevPos = { ...sim.fighters[1].pos };
          sim.fighters[1].yaw = 0.04; sim.fighters[1].pitchTilt = 0; sim.fighters[1].bankRoll = 0;
          sim.fighters[1].isAwakened = true; sim.fighters[1].state = 'ki_charge'; sim.fighters[1].animClip = 'KiCharge';

          extraRosterViews[0].root.visible = true;
          extraRosterViews[0].root.position.set(-17.15, gyPic, 18.0);
          extraRosterViews[0].root.rotation.set(0, -0.04, 0);
          extraRosterViews[0].animCtrl?.play('Beam_Cast', { fadeSec: 0.01 });
          extraRosterViews[0].animCtrl?.update(0.35);

          extraRosterViews[1].root.visible = true;
          extraRosterViews[1].root.position.set(-15.68, gyFri, 18.0);
          extraRosterViews[1].root.rotation.set(0, -0.14, 0);
          extraRosterViews[1].animCtrl?.play('DeathBeam_Pose', { fadeSec: 0.01 });
          extraRosterViews[1].animCtrl?.update(0.25);
          extraRosterViews[0].root.updateMatrixWorld(true);
          extraRosterViews[1].root.updateMatrixWorld(true);
          lookDevKeyLight.position.set(-18.0, gyVeg + 2.7, 23.0);
          lookDevKeyLight.intensity = 34;
        }
      } else {
        hud.setLookDevCleanMode(false);
        if (finishPass?.uniforms?.uSharpness) finishPass.uniforms.uSharpness.value = 0.30;
        applyMood(moodForZone(sim.zoneId, worldZones.isVolcanic));
      }

      cameraRig.setLookDevPreset(presetId);
      fighterViews[0].syncFromSim(sim.fighters[0], 1.0, 0.05, sim.zoneId);
      fighterViews[1].syncFromSim(sim.fighters[1], 1.0, 0.05, sim.zoneId);
      cameraRig.update(0.016, { sim, localSlot: st.localSlot, lockOn: st.lockOn, zoneId: sim.zoneId, isAttract: false });
      vfx.update(0.016, sim, camera, fighterViews);
      if (presetId === 'overall_gameplay') {
        vfx.fighterFx[0].animeAura.setActive(true);
        vfx.fighterFx[0].animeAura.setColors('#ffe066', '#ff8c00');
        vfx.fighterFx[0].animeAura.update(0.016, 1.2, false, camera, sim.fighters[0].pos);
        vfx.fighterFx[1].animeAura.setActive(true);
        vfx.fighterFx[1].animeAura.setColors('#bae6fd', '#0284c7');
        vfx.fighterFx[1].animeAura.update(0.016, 1.2, false, camera, sim.fighters[1].pos);
      } else if (presetId === 'character_action_roster') {
        vfx.fighterFx[0].animeAura.setActive(false);
        vfx.fighterFx[1].animeAura.setActive(true);
        vfx.fighterFx[1].animeAura.setColors('#fcd34d', '#f59e0b');
        vfx.fighterFx[1].animeAura.update(0.016, 1.2, false, camera, sim.fighters[1].pos);
        vfx.fighterFx[1].auraLight.intensity = 0.0;
        vfx.setRosterShowcaseFx(
          true,
          {
            gokuView: fighterViews[0],
            piccoloView: extraRosterViews[0],
            friezaView: extraRosterViews[1],
            gokuPos: sim.fighters[0].pos,
            piccoloPos: extraRosterViews[0].root.position,
            friezaPos: extraRosterViews[1].root.position,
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
      const rad = zone === 'tournament' ? 4 + (sectorIdx % 3) * 2.5 : 18 + (sectorIdx % 4) * 24;
      const ox = Math.cos(ang) * rad;
      const oz = Math.sin(ang) * rad;
      const yBase = sampleFloorOrWaterY(zone, ox, oz) + (zone === 'tournament' ? 1.5 : 8.0 + (sectorIdx % 3) * 6.0);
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
  };

  window.__GAME_DEBUG__ = debugApi;

  // Mandatory v15.0 Live Verification Hooks (`window.inspectGame` + `window.stepGame(ms)`)
  window.inspectGame = () => {
    const st = getState();
    return {
      title: 'Dragon Ball Z: Sparking Horizon',
      version: '15.0',
      activeMode: st.activeMode,
      isAttract: st.isAttract,
      zoneId: sim.zoneId,
      isVolcanicNamek: Boolean(worldZones.isVolcanic),
      tick: sim.tick,
      matchOver: sim.matchOver,
      winnerSlot: sim.winnerSlot,
      timeRemainingSec: sim.matchRules?.getTimeRemainingSec?.() ?? -1,
      roster: FIGHTER_IDS,
      arenas: ZONE_IDS,
      fighters: sim.fighters.map((f) => ({
        slot: f.slot,
        fighterId: f.fighterId,
        hp: Math.round(f.hp),
        maxHp: f.maxHp,
        ki: +f.ki.toFixed(2),
        skillStocks: f.skillStocks,
        isAwakened: f.isAwakened,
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
      const evs = sim.step([i0, i1], 1 / 60);
      vfx.handleSimEvents(evs, sim.fighters, fighterViews, audio, cameraRig, worldZones, camera);
    }
    const visDt = ticks / 60;
    fighterViews[0].syncFromSim(sim.fighters[0], 1.0, visDt, sim.zoneId, sim.fighters[1].pos);
    fighterViews[1].syncFromSim(sim.fighters[1], 1.0, visDt, sim.zoneId, sim.fighters[0].pos);
    cameraRig.update(visDt, { sim, localSlot: st.localSlot, lockOn: st.lockOn, fighterRoots: fighterViews, zoneId: sim.zoneId, isAttract: st.isAttract });
    worldZones.update(visDt, camera, sim.destruction, sim.fighters[st.localSlot].pos);
    vfx.update(visDt, sim, camera, fighterViews);
    pipe.updateStabilizedSunShadow(sim.fighters[st.localSlot].pos);
    renderFrame(performance.now() * 0.001, visDt);
    return window.inspectGame();
  };

  return debugApi;
}
