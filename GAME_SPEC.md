# GAME_SPEC.md — Dragon Ball Z: Sparking Horizon

## 1. Creative Vision & Player Experience
Third-person 3D semi-open-world online multiplayer and solo VS CPU Dragon Ball Z aerial battleground across destructible Gizard Wasteland and Planet Namek zones with 6-DOF Ki flight, Dragon Dash, Z-Vanish counter chains, Super Saiyan transformations, and mid-air Beam Clashes.

## 2. Engine & Architectural Contract
- **Target Engine:** `threejs`
- **Simulation / Renderer Separation:** Deterministic zero-DOM simulation (`src/sim/`) tested independently via `node --test` (or headless engine runner) before binding rendering, audio, and HUD.
- **Controls & Accessibility:** Pointer-lock-free PC mouse + keyboard (`LMB` all melee combos & hold-to-charge Heavy Smash, `RMB` instant/hold character shooting & `Shift+RMB`/`Q` Super Beam, `WASD` movement + `Space`/`Ctrl`/`C`/`Shift`/`Q`/`E`/`F`/`G`/`R` surrounding ergonomic ring) + responsive `390x844` mobile touch controls, pause/settings drawer (`Esc`), clear visual + shape/motion danger telegraphs, and persistent `localStorage` / `user://` progression.
- **Audio, Anatomy & Combat Physics:** Hybrid 5-bus 3D spatial WebAudio engine (`DBZAudioDirector` + 16-slot panner pool, `132` mastered `.ogg` assets): 60 Hidenori Arai / *BT3 Type-B* & *Sparking! ZERO* SFX & seamless loops (fetal-heartbeat Ki/SSJ auras, character-distinct Super Beams & Specials, *Shunkan Ido* escalating Z-Vanish chains, Guard Crush shatter, 6-DOF flight wind, Wasteland/Namek ambience), 122/168/174 BPM phase-locked symphonic-rock music stems + Victory/Defeat stingers, and 64 neural-synthesized + character-DSP warrior/announcer voices with monophonic priority interruption; rigid sub-chin skull skinning + `2048x2048` single-material `512x512` planar-face UV baking across all 4 warriors; ground gravity jump vs. Bukujutsu 6-DOF Ki-flight, 3D Dragon Homing melee step-in, coupled Rush momentum, and terrain Ground-Bounce crater physics.

## 3. Visual & Performance Acceptance Criteria
- Approved 5-plate reference parity (`meanSimilarity >= 0.78`, `0` untextured primitive stand-ins, `0` emoji HUD placeholders).
- Locked `55-60+ FPS` (`p95FrameMs <= 18.0 ms`), verified via 90-frame controlled before/after telemetry and live internal-browser motion filmstrip (`live_motion_filmstrip.png`).
