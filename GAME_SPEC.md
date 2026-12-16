# GAME_SPEC.md — Dragon Ball Z: Sparking Horizon

## 1. Creative Vision & Player Experience
Third-person 3D semi-open-world online multiplayer and solo VS CPU Dragon Ball Z aerial battleground across destructible Gizard Wasteland and Planet Namek zones with 6-DOF Ki flight, Dragon Dash, Z-Vanish counter chains, Super Saiyan transformations, and mid-air Beam Clashes.

## 2. Engine & Architectural Contract
- **Target Engine:** `threejs`
- **Simulation / Renderer Separation:** Deterministic zero-DOM simulation (`src/sim/`) tested independently via `node --test` (or headless engine runner) before binding rendering, audio, and HUD.
- **Controls & Accessibility:** Pointer-lock-free keyboard/mouse + responsive `390x844` mobile touch controls, pause/settings drawer (`Esc`), clear visual + shape/motion danger telegraphs, and persistent `localStorage` / `user://` progression.

## 3. Visual & Performance Acceptance Criteria
- Approved 5-plate reference parity (`meanSimilarity >= 0.78`, `0` untextured primitive stand-ins, `0` emoji HUD placeholders).
- Locked `55-60+ FPS` (`p95FrameMs <= 18.0 ms`), verified via 90-frame controlled before/after telemetry and live internal-browser motion filmstrip (`live_motion_filmstrip.png`).
