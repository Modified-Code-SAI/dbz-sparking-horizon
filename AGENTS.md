# Dragon Ball Z: Sparking Horizon — Engineering & Visual Parity Contract

## Architecture
- **Deterministic 60 Hz Simulation (`src/sim/`, `src/modes/`, `src/input/`):** Pure ES modules with zero DOM/Three.js import dependencies so `node --test tests/*.test.mjs` runs natively headless.
- **v15.0 Gold Studio Master Renderer (`src/rendering/`):** Texel-stabilized directional sun shadows (`updateStabilizedSunShadow`), offline Blender-baked `COLOR_0` crevice AO cel-shading with hue-shifted 3-band ramp & Kajiya-Kay hair sheen, terrain skirt blending (`applyTerrainSkirtBlend`), atmospheric height fog & cloud shadows (`enableAtmosphericHeightFogAndClouds`), AI-painted botanical sprite cards (`scatterBiomeSpriteFoliage`), backlit SSS, atmospheric motes, and camera obstruction dithering.
- **Zero-Mannequin Neural 3D Assets (`assets/models/`):** All 6 playable Z-Fighters (`goku`, `vegeta`, `piccolo`, `frieza`, `trunks`, `gohan`) and iconic landmarks (`prop_tournament_arch`, `prop_time_chamber_dome`, Namek/Wasteland rocks) are sculpted/neural-generated Draco GLBs under the `<= 10.0 MB` total budget (`8.65 MB` verified).
- **Audio Studio (`src/audio/`, `assets/audio/`):** 251 verified 44.1 kHz Ogg Vorbis SFX, 4 adaptive dual-stem battle themes (Wasteland, Namek, World Tournament, Hyperbolic Time Chamber), and 6 full warrior voice banks + announcer + accessibility captions.

## Verification Gates
- Unit tests: `npm test` (`node --test tests/*.test.mjs`) must pass 100%.
- Manifest audit: `validate_blender_manifest.py assets/manifest.json` must pass with 0 issues (`<= 10.0 MB`).
- Audio audit: `python scripts/audio/verify_audio_assets.py` must pass with 0 errors.
- Live WebGL QA: `0` console/page/404 errors, `<= 18%` HUD screen coverage, `<= 28` live HUD words, `0` emojis, `p95FrameMs <= 18.0 ms`, 6-plate visual parity `>= 0.78`, 100-episode bot playtest + 100-restart leak test, and `studio/director_verdict.json` sign-off (`>= 8.8/10` all 7 pillars).
