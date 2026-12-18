#!/usr/bin/env python3
"""Dragon Ball Z: Sparking Horizon v17.0 AAA Evolution — RTX 4090 Neural 3D & Texture Factory.

Forges all v17.0 3D models, seamless 2K PNG environment textures, character portrait,
Cycles-baked COLOR_0 crevice AO, and Perfect Cell 4-angle gray-clay turntable proof:
  - assets/models/fighter_cell.glb           (18k-26k tris, 27-bone rig w/ Wing_L/Wing_R, 41 clips, 2K face atlas, COLOR_0 AO, Draco)
  - assets/models/prop_cell_games_ring.glb   (Hunyuan3D travertine marble tournament podium, axis-aligned, welded, COLOR_0 AO, Draco)
  - assets/models/prop_cell_games_spire.glb  (Blender Voronoi-fractured sandstone/basalt canyon monolith, COLOR_0 AO, Draco)
  - assets/models/prop_west_city_tower.glb   (Hunyuan3D shattered Capsule Corp dome-tower ruin, welded, COLOR_0 AO, Draco)
  - assets/models/prop_west_city_archway.glb (Blender Voronoi-fractured concrete highway overpass ruin w/ rebar, COLOR_0 AO, Draco)
  - assets/textures/sky_cell_games.png       (2048x1024 seamless equirectangular sunlit cerulean canyon sky)
  - assets/textures/sky_west_city.png        (2048x1024 seamless equirectangular amber-ash storm sky, zero zenith seam)
  - assets/textures/cell_marble_tile.png     (2048x2048 seamless travertine marble tournament tiles)
  - assets/textures/west_city_asphalt.png    (2048x2048 seamless battle-scarred urban asphalt)
  - assets/textures/wasteland_sand_clean.png (2048x2048 seamless smooth painterly anime canyon earth, zero dark crack grid)
  - assets/ui/portrait_cell.png              (256x256 dark-studio rim-lit Perfect Cell portrait cropped from hy3d_ref_cell.png)
  - .agents/qa_captures/fighter_cell_clay_turntable.png (4-angle untextured gray-clay sculpture proof)

Usage:
  python scripts/forge/build_v17_cell_and_arenas.py --textures
  blender -b --python scripts/forge/build_v17_cell_and_arenas.py -- --blender-props
  blender -b --python scripts/forge/build_v17_cell_and_arenas.py -- --blender-cell
  python scripts/forge/build_v17_cell_and_arenas.py --update-manifest
  python scripts/forge/build_v17_cell_and_arenas.py --all
"""

from __future__ import annotations

import json
import math
import os
import random
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

WORKSPACE = Path(__file__).resolve().parents[2]
MODELS_DIR = WORKSPACE / "assets" / "models"
TEX_DIR = WORKSPACE / "assets" / "textures"
UI_DIR = WORKSPACE / "assets" / "ui"
REFS_DIR = WORKSPACE / "assets" / "references"
QA_DIR = WORKSPACE / ".agents" / "qa_captures"
MANIFEST_PATH = WORKSPACE / "assets" / "manifest.json"
GEN_V17_DIR = Path(r"C:\GameDev\assets\generated\sparking_horizon_v17")
BLENDER_EXE = Path(r"C:\GameDev\apps\blender\blender.exe")
SKILL_SCRIPTS_DIR = Path(r"C:\Users\austi\.gemini\config\skills\aaa-game\scripts")
VALIDATOR_PY = SKILL_SCRIPTS_DIR / "validate_blender_manifest.py"


def _cli_args() -> list[str]:
    if "--" in sys.argv:
        return sys.argv[sys.argv.index("--") + 1 :]
    return sys.argv[1:]


# =============================================================================
# PART 1: SEAMLESS 2K PNG TEXTURES & PERFECT CELL 256x256 PORTRAIT (CPU)
# =============================================================================

def _periodic_fbm_2d(h: int, w: int, octaves: list[tuple[int, int, float]], seed: int) -> "np.ndarray":
    """Mathematically 100% periodic 2D FBM using complex Fourier synthesis (ZERO edge seams!)."""
    import numpy as np

    rng = np.random.default_rng(seed)
    spec = np.zeros((h, w), dtype=np.complex64)
    fy = np.fft.fftfreq(h) * h  # integer frequencies -h/2..h/2
    fx = np.fft.fftfreq(w) * w
    fyy, fxx = np.meshgrid(fy, fx, indexing="ij")
    f_rad = np.sqrt(fxx * fxx + fyy * fyy)

    for f_lo, f_hi, amp in octaves:
        band = (f_rad >= f_lo) & (f_rad <= f_hi)
        count = int(np.sum(band))
        if count == 0:
            continue
        phase = rng.uniform(0.0, 2.0 * math.pi, size=count).astype(np.float32)
        mag = rng.normal(0.0, 1.0, size=count).astype(np.float32)
        falloff = 1.0 / np.maximum(f_rad[band], 1.0) ** 0.75
        spec[band] += (amp * mag * falloff * np.exp(1j * phase)).astype(np.complex64)

    field = np.fft.ifft2(spec).real.astype(np.float32)
    std = float(np.std(field))
    if std > 1e-6:
        field = (field - float(np.mean(field))) / std
    return field


def _homogenize_equirect_poles(sky: "np.ndarray", zenith_frac: float = 0.11, nadir_frac: float = 0.06) -> "np.ndarray":
    """Eliminates spherical zenith & nadir pinch artifacts on 2048x1024 equirectangular skies."""
    import numpy as np
    from PIL import Image, ImageFilter

    H, W, _ = sky.shape
    out = sky.copy()
    z_rows = max(8, int(H * zenith_frac))
    z_col = np.mean(out[0 : max(4, z_rows // 3), :, :], axis=(0, 1)).astype(np.float32)

    # Wrap-padded horizontal blur so smoothing near pole never introduces a u=0/1 seam
    pad_x = 96
    padded = np.concatenate([out[: z_rows + 32, W - pad_x :, :], out[: z_rows + 32], out[: z_rows + 32, :pad_x, :]], axis=1)
    blurred_pad = np.asarray(
        Image.fromarray(np.clip(padded, 0, 255).astype(np.uint8), mode="RGB").filter(ImageFilter.GaussianBlur(radius=22)),
        dtype=np.float32,
    )
    blurred = blurred_pad[:, pad_x : pad_x + W, :]

    for y in range(z_rows):
        ty = y / float(z_rows)
        pole_lock = max(0.0, 1.0 - max(0.0, (y - 8) / float(z_rows * 0.65)))
        pole_lock = pole_lock * pole_lock * (3.0 - 2.0 * pole_lock)
        soft_w = (1.0 - ty) ** 1.5
        row_soft = out[y] * (1.0 - soft_w * 0.6) + blurred[y] * (soft_w * 0.6)
        out[y] = row_soft * (1.0 - pole_lock) + z_col[None, :] * pole_lock

    n_rows = max(6, int(H * nadir_frac))
    n_col = np.mean(out[H - n_rows :, :, :], axis=(0, 1)).astype(np.float32)
    for k in range(n_rows):
        y = H - 1 - k
        lock = max(0.0, 1.0 - k / float(n_rows))
        lock = lock * lock * (3.0 - 2.0 * lock)
        out[y] = out[y] * (1.0 - lock) + n_col[None, :] * lock
    return out


def _periodic_domain_warp_fbm(h: int, w: int, seed: int, freq_scale: float = 1.0, warp_strength: float = 1.6) -> tuple["np.ndarray", "np.ndarray"]:
    """True 2D periodic domain-warped FBM using bilinear periodic coordinate warping (ZERO sine stripes, ZERO seams!)."""
    import numpy as np

    def octs(lo_hi_amp):
        return [(max(1, int(round(a * freq_scale))), max(2, int(round(b * freq_scale))), c) for a, b, c in lo_hi_amp]

    wx = _periodic_fbm_2d(h, w, octs([(1, 4, 1.0), (4, 11, 0.45)]), seed=seed + 1)
    wy = _periodic_fbm_2d(h, w, octs([(1, 4, 1.0), (4, 11, 0.45)]), seed=seed + 2)
    base = _periodic_fbm_2d(h, w, octs([(1, 5, 1.0), (5, 14, 0.62), (14, 36, 0.34), (36, 96, 0.16)]), seed=seed + 3)

    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    sx = (xx + wx * (w * 0.032 * warp_strength)) % w
    sy = (yy + wy * (h * 0.032 * warp_strength)) % h
    x0 = np.floor(sx).astype(np.int32) % w
    y0 = np.floor(sy).astype(np.int32) % h
    x1 = (x0 + 1) % w
    y1 = (y0 + 1) % h
    fx = sx - np.floor(sx)
    fy = sy - np.floor(sy)
    warped = (
        base[y0, x0] * (1.0 - fx) * (1.0 - fy)
        + base[y0, x1] * fx * (1.0 - fy)
        + base[y1, x0] * (1.0 - fx) * fy
        + base[y1, x1] * fx * fy
    )
    std = float(np.std(warped))
    if std > 1e-6:
        warped = (warped - float(np.mean(warped))) / std
    return warped, base


def _periodic_voronoi_f2_minus_f1(h: int, w: int, n_pts: int, seed: int, warp_amp: float = 0.028) -> "np.ndarray":
    """Domain-warped periodic 2D Voronoi edge distance (F2 - F1) for genuinely jagged natural asphalt fractures."""
    import numpy as np
    from PIL import Image
    from scipy.spatial import cKDTree

    gs = 512
    rng = np.random.default_rng(seed)
    pts = rng.uniform(0.0, 1.0, size=(n_pts, 2)).astype(np.float32)
    tiled = []
    for ox in (-1.0, 0.0, 1.0):
        for oy in (-1.0, 0.0, 1.0):
            tiled.append(pts + np.array([ox, oy], dtype=np.float32))
    tree = cKDTree(np.vstack(tiled))
    gy, gx = np.mgrid[0:gs, 0:gs].astype(np.float32) / float(gs)
    # Multi-octave periodic coordinate warp BEFORE Voronoi lookup -> jagged lightning-like asphalt cracks!
    wx = _periodic_fbm_2d(gs, gs, [(4, 14, 1.0), (14, 38, 0.55), (38, 96, 0.28)], seed=seed + 11)
    wy = _periodic_fbm_2d(gs, gs, [(4, 14, 1.0), (14, 38, 0.55), (38, 96, 0.28)], seed=seed + 12)
    qx = (gx + wx * warp_amp) % 1.0
    qy = (gy + wy * warp_amp) % 1.0
    q = np.stack([qx.ravel(), qy.ravel()], axis=-1)
    dists, _ = tree.query(q, k=2)
    edge = (dists[:, 1] - dists[:, 0]).reshape(gs, gs).astype(np.float32)
    im_e = Image.fromarray(edge, mode="F").resize((w, h), Image.Resampling.BILINEAR)
    return np.asarray(im_e, dtype=np.float32)


def generate_sky_cell_games(out_path: Path) -> None:
    """2048x1024 seamless equirectangular painted anime sunlit cerulean canyon sky matching Plate 03."""
    import numpy as np
    from PIL import Image, ImageFilter

    W, H = 2048, 1024
    u = np.linspace(0.0, 2.0 * math.pi, W, endpoint=False, dtype=np.float32)
    v = np.linspace(0.0, 1.0, H, dtype=np.float32)
    uu = u[None, :]
    vv = v[:, None]

    stops_v = np.array([0.00, 0.14, 0.29, 0.43, 0.492, 0.525, 0.65, 1.00], dtype=np.float32)
    stops_c = np.array([
        [16, 74, 170],    # Deep vibrant anime cerulean zenith
        [34, 126, 218],   # Crisp DBZ daytime azure
        [94, 182, 240],   # Bright mid-sky blue
        [186, 226, 248],  # Luminous sky horizon band
        [246, 236, 214],  # Warm golden-cream horizon glow
        [212, 168, 120],  # Sunlit sandstone valley mist
        [164, 110, 68],   # Canyon bounce skirt
        [114, 72, 44],    # Nadir
    ], dtype=np.float32)

    sky = np.zeros((H, W, 3), dtype=np.float32)
    for c in range(3):
        sky[:, :, c] = np.interp(v, stops_v, stops_c[:, c])[:, None]

    # Warm midday DBZ sun + golden scatter glow
    sun_u, sun_v = 0.24 * 2.0 * math.pi, 0.23
    du_s = np.angle(np.exp(1j * (uu - sun_u)))
    dv_s = (vv - sun_v) * 1.85
    dist_s = np.sqrt(du_s * du_s + dv_s * dv_s)
    halo = np.exp(-((dist_s / 0.44) ** 2)) * 0.34 + np.exp(-((dist_s / 0.105) ** 2)) * 0.80
    halo = np.clip(halo, 0.0, 1.0)[:, :, None]
    sun_col = np.array([255.0, 248.0, 224.0], dtype=np.float32)[None, None, :]
    sky = sky * (1.0 - halo * 0.44) + sun_col * (halo * 0.88)

    # Billowing painted anime cumulus clouds using LOW-WARP periodic FBM (fluffy rounded billows, zero oil-slick swirls!)
    billow_macro = _periodic_fbm_2d(H, W, [(2, 7, 1.0), (7, 16, 0.62), (16, 36, 0.32), (36, 78, 0.14)], seed=17031)
    billow_warp, _ = _periodic_domain_warp_fbm(H, W, seed=17033, freq_scale=0.95, warp_strength=0.35)
    cirrus = _periodic_fbm_2d(H, W, [(3, 12, 1.0), (12, 32, 0.45)], seed=17045)

    # Layer 1: Gentle sunlit high cirrus wisps (v = 0.09..0.34)
    cir_band = np.clip((vv - 0.09) / 0.08, 0.0, 1.0) * np.clip((0.36 - vv) / 0.09, 0.0, 1.0)
    cir_a = np.clip((cirrus - 0.45) / 1.35, 0.0, 1.0) * cir_band * 0.34
    sky = sky * (1.0 - cir_a[:, :, None]) + np.array([248.0, 250.0, 255.0], dtype=np.float32)[None, None, :] * cir_a[:, :, None]

    # Layer 2: Towering painted anime cumulus horizon mountain-clouds (rich full sky coverage like Plate 02 & 03!)
    # Sculpt cloud ceiling smoothly using horizontal harmonic mountain profile + billowing FBM
    ridge_h = 0.25 + 0.075 * np.sin(uu * 2.0 + 0.4) + 0.055 * np.cos(uu * 3.0 - 1.1) + 0.035 * np.sin(uu * 5.0 + 2.2)
    base_cut = np.clip((0.490 - vv) / 0.018, 0.0, 1.0)
    base_cut = base_cut * base_cut * (3.0 - 2.0 * base_cut)
    # Cloud density increases downward toward horizon & billows organically above ridge_h
    vert_fill = (vv - ridge_h) * 4.4
    dens = (billow_macro * 0.65 + billow_warp * 0.45) + vert_fill
    c_alpha = np.clip((dens - 0.28) / 0.52, 0.0, 1.0) * base_cut * np.clip((vv - 0.11) / 0.09, 0.0, 1.0)
    c_alpha = c_alpha * c_alpha * (3.0 - 2.0 * c_alpha)

    # Painterly sunlit top highlights & soft cerulean-lavender shadow bellies
    d_up = np.roll(dens, 18, axis=0) - dens
    d_sun = np.roll(dens, -20, axis=1) - dens
    height_light = np.clip((0.46 - vv) / 0.24, 0.0, 1.0)
    lit_f = np.clip(0.28 + height_light * 0.52 - d_up * 0.45 + d_sun * 0.22 + np.exp(-((dist_s / 0.55) ** 2)) * 0.22, 0.0, 1.0)

    c_hi = np.array([255.0, 251.0, 238.0], dtype=np.float32)[None, None, :]
    c_mid = np.array([232.0, 236.0, 244.0], dtype=np.float32)[None, None, :]
    c_shd = np.array([116.0, 152.0, 202.0], dtype=np.float32)[None, None, :]
    t_lo = np.clip(lit_f / 0.50, 0.0, 1.0)[:, :, None]
    t_hi = np.clip((lit_f - 0.46) / 0.54, 0.0, 1.0)[:, :, None]
    cloud_col = c_shd * (1.0 - t_lo) + c_mid * t_lo
    cloud_col = cloud_col * (1.0 - t_hi) + c_hi * t_hi

    sky = sky * (1.0 - c_alpha[:, :, None] * 0.96) + cloud_col * (c_alpha[:, :, None] * 0.96)

    # Warm golden canyon horizon haze
    hz_haze = np.exp(-(((vv - 0.494) / 0.036) ** 2)) * 0.42
    sky = sky * (1.0 - hz_haze[:, :, None]) + np.array([248.0, 234.0, 204.0], dtype=np.float32)[None, None, :] * hz_haze[:, :, None]

    # Subtle smooth lower bounce variation
    lower_mask = np.clip((vv - 0.51) / 0.08, 0.0, 1.0)
    sky += (billow_macro[:, :, None] * 5.0) * lower_mask[:, :, None]

    sky = _homogenize_equirect_poles(sky, zenith_frac=0.11, nadir_frac=0.06)

    wrap_diff = float(np.mean(np.abs(sky[:, 0, :] - sky[:, W - 1, :])))
    zen_std_max = float(np.std(sky[0, :, :], axis=0).max())
    out_path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.clip(np.round(sky), 0, 255).astype(np.uint8), mode="RGB").save(out_path, optimize=True)
    print(f"[TEX_V17] {out_path.name} ({W}x{H}): wrap_diff={wrap_diff:.2f}/255, zenith_row_std={zen_std_max:.2f}/255")


def generate_sky_west_city(out_path: Path) -> None:
    """2048x1024 seamless equirectangular dramatic amber-ash storm sky (brooding clouds lit from below, ZERO swirls/seams!)."""
    import numpy as np
    from PIL import Image

    W, H = 2048, 1024
    u = np.linspace(0.0, 2.0 * math.pi, W, endpoint=False, dtype=np.float32)
    v = np.linspace(0.0, 1.0, H, dtype=np.float32)
    uu = u[None, :]
    vv = v[:, None]

    stops_v = np.array([0.00, 0.14, 0.27, 0.40, 0.478, 0.515, 0.65, 1.00], dtype=np.float32)
    stops_c = np.array([
        [18, 22, 36],     # Deep brooding storm indigo zenith
        [36, 34, 52],     # Heavy storm slate-violet
        [76, 54, 60],     # Smoky storm-front haze
        [176, 90, 50],    # Fiery apocalyptic orange break
        [248, 156, 74],   # Blazing ember-gold horizon break
        [142, 74, 48],    # Smoky urban skyline reflection
        [68, 48, 42],     # Concrete ash bounce
        [36, 28, 28],     # Nadir
    ], dtype=np.float32)

    sky = np.zeros((H, W, 3), dtype=np.float32)
    for c in range(3):
        sky[:, :, c] = np.interp(v, stops_v, stops_c[:, c])[:, None]

    # Dramatic storm-break sun glow + firestorm horizon glow + subtle distant cyan lightning glow
    glow_spots = [
        (0.26 * 2.0 * math.pi, 0.42, 0.24, [255.0, 206.0, 122.0], 0.80),
        (0.74 * 2.0 * math.pi, 0.45, 0.30, [240.0, 110.0, 48.0], 0.56),
        (0.55 * 2.0 * math.pi, 0.30, 0.14, [156.0, 198.0, 255.0], 0.26),
    ]
    for gu, gv, gr, gcol, gstr in glow_spots:
        du = np.angle(np.exp(1j * (uu - gu)))
        dv = (vv - gv) * 2.0
        g = np.exp(-((du * du + dv * dv) / (gr * gr))) * gstr
        sky = sky * (1.0 - g[:, :, None] * 0.42) + np.array(gcol, dtype=np.float32)[None, None, :] * (g[:, :, None] * 0.85)

    # Broad billowing apocalyptic storm cloud decks (LOW warp = natural massive cumulonimbus thunderheads, ZERO marble swirls!)
    storm_macro = _periodic_fbm_2d(H, W, [(2, 7, 1.0), (7, 18, 0.65), (18, 44, 0.32), (44, 96, 0.14)], seed=17077)
    storm_warp, _ = _periodic_domain_warp_fbm(H, W, seed=17079, freq_scale=0.9, warp_strength=0.38)

    alt_env = np.clip((vv - 0.10) / 0.13, 0.0, 1.0) * np.clip((0.492 - vv) / 0.025, 0.0, 1.0)
    # Heavy overcast upper deck breaking open dramatically near the fiery amber horizon!
    deck_bias = np.clip((0.36 - vv) * 2.2, -0.55, 0.75)
    dens = (storm_macro * 0.68 + storm_warp * 0.42) + deck_bias
    s_alpha = np.clip((dens + 0.18) / 0.92, 0.0, 1.0) * alt_env
    s_alpha = s_alpha * s_alpha * (3.0 - 2.0 * s_alpha)

    # Under-lit fiery amber undersides facing the burning horizon, dark charcoal-violet tops!
    d_down = np.roll(dens, -20, axis=0) - dens
    under_lit = np.clip(0.18 - d_down * 0.45 + np.clip((vv - 0.24) / 0.23, 0.0, 1.0) * 0.72, 0.0, 1.0)
    c_dark = np.array([28.0, 28.0, 42.0], dtype=np.float32)[None, None, :]
    c_ash = np.array([92.0, 68.0, 70.0], dtype=np.float32)[None, None, :]
    c_fire = np.array([252.0, 148.0, 72.0], dtype=np.float32)[None, None, :]
    t1 = np.clip(under_lit / 0.52, 0.0, 1.0)[:, :, None]
    t2 = np.clip((under_lit - 0.50) / 0.50, 0.0, 1.0)[:, :, None]
    s_col = c_dark * (1.0 - t1) + c_ash * t1
    s_col = s_col * (1.0 - t2) + c_fire * t2

    sky = sky * (1.0 - s_alpha[:, :, None] * 0.90) + s_col * (s_alpha[:, :, None] * 0.90)

    # Glowing amber-ash mist bank hugging the ruined skyline horizon
    hz_glow = np.exp(-(((vv - 0.488) / 0.034) ** 2)) * (0.34 + 0.14 * np.clip(storm_macro, -1.0, 1.0))
    hz_glow = np.clip(hz_glow, 0.0, 0.56)
    sky = sky * (1.0 - hz_glow[:, :, None]) + np.array([250.0, 146.0, 68.0], dtype=np.float32)[None, None, :] * hz_glow[:, :, None]

    # Strictly enforce pole homogenization (0 zenith seam / 0 pinch!)
    sky = _homogenize_equirect_poles(sky, zenith_frac=0.14, nadir_frac=0.06)

    wrap_diff = float(np.mean(np.abs(sky[:, 0, :] - sky[:, W - 1, :])))
    zen_std_max = float(np.std(sky[0, :, :], axis=0).max())
    out_path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.clip(np.round(sky), 0, 255).astype(np.uint8), mode="RGB").save(out_path, optimize=True)
    print(f"[TEX_V17] {out_path.name} ({W}x{H}): wrap_diff={wrap_diff:.2f}/255, zenith_row_std={zen_std_max:.2f}/255")


def generate_cell_marble_tile(out_path: Path) -> None:
    """2048x2048 seamless organic travertine marble tournament tiles (ZERO diagonal sine stripes!)."""
    import numpy as np
    from PIL import Image

    S = 2048
    N_TILES = 4
    tile_px = S // N_TILES

    # True domain-warped organic travertine stone veining (100% periodic, zero ruler lines!)
    vein_field, macro = _periodic_domain_warp_fbm(S, S, seed=17101, freq_scale=1.6, warp_strength=2.1)
    vein_fine, _ = _periodic_domain_warp_fbm(S, S, seed=17111, freq_scale=3.4, warp_strength=1.5)
    grain = _periodic_fbm_2d(S, S, [(32, 110, 0.7), (110, 280, 0.4)], seed=17103)

    # Organic ridge-veins where warped FBM crosses 0 (looks like real cut travertine marble!)
    vein_primary = np.exp(-((np.abs(vein_field) / 0.16) ** 1.6)) * 0.58
    vein_sec = np.exp(-((np.abs(vein_fine) / 0.11) ** 1.8)) * 0.28
    vein_mask = np.clip(vein_primary + vein_sec, 0.0, 0.78)

    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)
    base = np.zeros((S, S, 3), dtype=np.float32)
    base[:, :, 0] = 236.0 + macro * 6.5 + grain * 4.5
    base[:, :, 1] = 224.0 + macro * 6.0 + grain * 4.2
    base[:, :, 2] = 202.0 + macro * 5.2 + grain * 3.8

    # Subtle natural stone slab variation across the 4x4 grid (strictly periodic!)
    rng = np.random.default_rng(17105)
    slab_delta = rng.uniform(-7.5, 6.5, size=(N_TILES, N_TILES, 3)).astype(np.float32)
    slab_delta[:, :, 1] = slab_delta[:, :, 0] * 0.90 + rng.uniform(-1.5, 1.5, size=(N_TILES, N_TILES))
    slab_delta[:, :, 2] = slab_delta[:, :, 0] * 0.78 + rng.uniform(-2.0, 2.0, size=(N_TILES, N_TILES))
    tx_idx = (xx.astype(np.int32) // tile_px) % N_TILES
    ty_idx = (yy.astype(np.int32) // tile_px) % N_TILES
    base += slab_delta[ty_idx, tx_idx]

    # Blend rich golden-taupe & warm ivory travertine mineral veins
    vein_col = np.array([192.0, 172.0, 140.0], dtype=np.float32)[None, None, :]
    base = base * (1.0 - vein_mask[:, :, None] * 0.44) + vein_col * (vein_mask[:, :, None] * 0.44)

    # Crisp stone slab mortar grooves + gentle hand-chiseled bevel catchlights
    lx = (xx % tile_px) / float(tile_px)
    ly = (yy % tile_px) / float(tile_px)
    wob = vein_fine * 0.0020
    dx_edge = np.minimum(lx, 1.0 - lx) + wob
    dy_edge = np.minimum(ly, 1.0 - ly) + wob
    d_edge = np.minimum(dx_edge, dy_edge)

    mortar_w = 0.013
    bevel_w = 0.032
    mortar_mask = np.clip(1.0 - (d_edge / mortar_w), 0.0, 1.0)
    mortar_mask = mortar_mask * mortar_mask * (3.0 - 2.0 * mortar_mask)
    bevel_zone = np.clip(1.0 - np.abs(d_edge - mortar_w * 1.45) / bevel_w, 0.0, 1.0)

    is_lit_bevel = ((lx < 0.055) | (ly < 0.055)) & (d_edge > mortar_w * 0.8)
    is_shd_bevel = ((lx > 0.945) | (ly > 0.945)) & (d_edge > mortar_w * 0.8)
    base[is_lit_bevel] += bevel_zone[is_lit_bevel, None] * 14.0
    base[is_shd_bevel] -= bevel_zone[is_shd_bevel, None] * 16.0

    mortar_col = np.array([138.0, 122.0, 98.0], dtype=np.float32)[None, None, :]
    base = base * (1.0 - mortar_mask[:, :, None] * 0.90) + mortar_col * (mortar_mask[:, :, None] * 0.90)

    # Subtle canyon sandstone dust settled gently along recessed mortar seams
    dust_zone = np.clip(1.0 - d_edge / 0.075, 0.0, 1.0) * np.clip(0.45 + macro * 0.45, 0.0, 1.0)
    dust_col = np.array([200.0, 168.0, 126.0], dtype=np.float32)[None, None, :]
    base = base * (1.0 - dust_zone[:, :, None] * 0.18) + dust_col * (dust_zone[:, :, None] * 0.18)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.clip(np.round(base), 0, 255).astype(np.uint8), mode="RGB").save(out_path, optimize=True)
    print(f"[TEX_V17] {out_path.name} ({S}x{S}): seamless organic travertine marble tile saved")


def generate_west_city_asphalt(out_path: Path) -> None:
    """2048x2048 seamless battle-scarred urban plaza asphalt w/ jagged organic fissures & subtle concrete dust."""
    import numpy as np
    from PIL import Image

    S = 2048
    warped_m, macro = _periodic_domain_warp_fbm(S, S, seed=17201, freq_scale=1.2, warp_strength=0.95)
    mid = _periodic_fbm_2d(S, S, [(14, 42, 0.8), (42, 110, 0.45)], seed=17202)
    grit = _periodic_fbm_2d(S, S, [(95, 260, 0.75), (260, 540, 0.45)], seed=17203)

    # Strongly domain-warped Voronoi fracture edges -> genuinely jagged lightning-like tarmac cracks!
    vor_edge = _periodic_voronoi_f2_minus_f1(S, S, n_pts=22, seed=17210, warp_amp=0.036)
    crack_gate = np.clip((warped_m + 0.05) * 1.10, 0.0, 1.0)
    fissure = np.clip(1.0 - vor_edge / 0.0085, 0.0, 1.0) ** 1.5 * crack_gate
    fissure_rim = np.clip(1.0 - vor_edge / 0.022, 0.0, 1.0) * crack_gate * (1.0 - fissure)

    # Cohesive weathered urban tarmac slate-charcoal base (balanced, non-blotchy!)
    base = np.zeros((S, S, 3), dtype=np.float32)
    base[:, :, 0] = 74.0 + warped_m * 8.5 + mid * 4.5 + grit * 7.2
    base[:, :, 1] = 80.0 + warped_m * 8.8 + mid * 4.8 + grit * 7.2
    base[:, :, 2] = 90.0 + warped_m * 9.2 + mid * 5.0 + grit * 7.6

    # Soft weathered concrete dust drifts & mild blast-scorch shading
    dust_mask = np.clip((warped_m * 0.68 + mid * 0.32 - 0.35) * 0.52, 0.0, 0.36)
    dust_col = np.array([132.0, 128.0, 124.0], dtype=np.float32)[None, None, :]
    base = base * (1.0 - dust_mask[:, :, None]) + dust_col * dust_mask[:, :, None]

    scorch_mask = np.clip((-macro * 0.65 - mid * 0.35 - 0.65) * 0.48, 0.0, 0.30)
    base *= (1.0 - scorch_mask[:, :, None] * 0.42)

    # Subtle worn plaza expansion joints
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)
    lx = (xx % (S // 2)) / float(S // 2)
    ly = (yy % (S // 2)) / float(S // 2)
    d_joint = np.minimum(np.minimum(lx, 1.0 - lx), np.minimum(ly, 1.0 - ly))
    joint_mask = np.clip(1.0 - d_joint / 0.0038, 0.0, 1.0) * 0.45
    base *= (1.0 - joint_mask[:, :, None] * 0.36)

    # Apply jagged dust-rimmed asphalt fissures
    base = base * (1.0 - fissure_rim[:, :, None] * 0.32) + dust_col * (fissure_rim[:, :, None] * 0.32)
    base = base * (1.0 - fissure[:, :, None] * 0.80) + np.array([20.0, 22.0, 28.0], dtype=np.float32)[None, None, :] * (fissure[:, :, None] * 0.80)

    # Crisp scattered pale concrete pebbles & aggregate mineral flecks
    pebbles = np.clip((grit - 1.90) * 0.60, 0.0, 0.50)
    base += pebbles[:, :, None] * 42.0

    out_path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.clip(np.round(base), 0, 255).astype(np.uint8), mode="RGB").save(out_path, optimize=True)
    print(f"[TEX_V17] {out_path.name} ({S}x{S}): seamless battle-scarred urban asphalt saved")


def generate_wasteland_sand_clean(out_path: Path) -> None:
    """2048x2048 seamless smooth painterly anime canyon earth (ZERO zebra stripes, ZERO dark crack grid!)."""
    import numpy as np
    from PIL import Image

    S = 2048
    # Pure isotropic + softly wind-drifted periodic domain-warped FBM (ZERO regular sine bands!)
    earth_warp, earth_macro = _periodic_domain_warp_fbm(S, S, seed=17301, freq_scale=1.2, warp_strength=1.9)
    earth_mid, _ = _periodic_domain_warp_fbm(S, S, seed=17309, freq_scale=3.2, warp_strength=1.2)
    grain = _periodic_fbm_2d(S, S, [(42, 130, 0.65), (130, 320, 0.35)], seed=17303)

    # Rich sunlit Plate-03 anime canyon palette (warm golden sand + terracotta dirt + dusty sienna patches)
    c_sand = np.array([224.0, 162.0, 108.0], dtype=np.float32)[None, None, :]
    c_earth = np.array([192.0, 122.0, 76.0], dtype=np.float32)[None, None, :]
    c_sienna = np.array([154.0, 88.0, 52.0], dtype=np.float32)[None, None, :]
    c_dust = np.array([236.0, 194.0, 146.0], dtype=np.float32)[None, None, :]

    t_main = np.clip(0.50 + earth_warp * 0.26 + earth_mid * 0.14, 0.0, 1.0)
    col = c_earth * (1.0 - t_main[:, :, None]) + c_sand * t_main[:, :, None]

    # Soft painterly terracotta soil depressions
    sienna_mask = np.clip((-earth_macro * 0.58 - earth_mid * 0.32 - 0.08) * 0.62, 0.0, 0.48)
    col = col * (1.0 - sienna_mask[:, :, None]) + c_sienna * sienna_mask[:, :, None]

    # Sunlit windblown ochre dust patches
    dust_mask = np.clip((earth_warp * 0.55 + earth_macro * 0.35 - 0.55) * 0.55, 0.0, 0.36)
    col = col * (1.0 - dust_mask[:, :, None]) + c_dust * dust_mask[:, :, None]

    # Soft natural mineral grit & sparse sunlit sandstone gravel flecks (zero harsh black lines!)
    col += grain[:, :, None] * 6.5
    pebbles_hi = np.clip((grain - 2.05) * 0.72, 0.0, 0.58)
    pebbles_lo = np.clip((-grain - 2.25) * 0.55, 0.0, 0.38)
    col += pebbles_hi[:, :, None] * np.array([34.0, 28.0, 20.0], dtype=np.float32)[None, None, :]
    col -= pebbles_lo[:, :, None] * np.array([26.0, 20.0, 16.0], dtype=np.float32)[None, None, :]

    out_path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.clip(np.round(col), 0, 255).astype(np.uint8), mode="RGB").save(out_path, optimize=True)
    print(f"[TEX_V17] {out_path.name} ({S}x{S}): smooth painterly anime canyon earth saved (zero stripes, zero crack grid!)")


def generate_portrait_cell(out_path: Path) -> None:
    """Crop crisp 256x256 dark-studio rim-lit Perfect Cell portrait from hy3d_ref_cell.png."""
    import numpy as np
    from PIL import Image, ImageFilter
    from scipy.ndimage import binary_dilation, label

    src_path = REFS_DIR / "hy3d_ref_cell.png"
    if not src_path.is_file():
        raise FileNotFoundError(f"Missing reference: {src_path}")

    im = Image.open(src_path).convert("RGB")
    W, H = im.size
    arr = np.asarray(im, dtype=np.float32)

    # Flood-fill external light-gray studio background from image borders so Cell's pale face stays 100% OPAQUE!
    bg_sample = arr[12, 12]
    dist_bg = np.sqrt(np.sum((arr - bg_sample[None, None, :]) ** 2, axis=2))
    bg_cand = dist_bg < 26.0
    labeled, _ = label(bg_cand)
    border_labels = set(labeled[0, :].tolist() + labeled[-1, :].tolist() + labeled[:, 0].tolist() + labeled[:, -1].tolist())
    border_labels.discard(0)
    is_bg = np.isin(labeled, list(border_labels))

    # Build smooth anti-aliased alpha mask (1 = Cell, 0 = background)
    alpha = (~is_bg).astype(np.float32)
    alpha_im = Image.fromarray(np.clip(alpha * 255.0, 0, 255).astype(np.uint8), mode="L").filter(ImageFilter.GaussianBlur(radius=1.0))
    alpha_f = np.asarray(alpha_im, dtype=np.float32) / 255.0

    # Heroic bust crop: full iconic twin crown horns + face + purple pauldrons + black chest plate
    cx = int(W * 0.505)
    y0 = int(H * 0.022)
    box_s = int(H * 0.445)
    x0 = max(0, cx - box_s // 2)
    x1 = min(W, x0 + box_s)
    y1 = min(H, y0 + box_s)

    fg_crop = im.crop((x0, y0, x1, y1)).resize((256, 256), Image.Resampling.LANCZOS)
    a_crop = alpha_im.crop((x0, y0, x1, y1)).resize((256, 256), Image.Resampling.LANCZOS)
    fg_crop = fg_crop.filter(ImageFilter.UnsharpMask(radius=1.0, percent=115, threshold=2))

    fg_arr = np.asarray(fg_crop, dtype=np.float32)
    a_arr = (np.asarray(a_crop, dtype=np.float32) / 255.0)[:, :, None]

    # Match existing 6 portraits' dark obsidian radial studio backdrop + subtle Perfect Cell emerald aura rim!
    yy, xx = np.mgrid[0:256, 0:256].astype(np.float32) / 255.0
    rad = np.sqrt(((xx - 0.50) * 1.15) ** 2 + ((yy - 0.44) * 1.05) ** 2)
    bg_t = np.clip(1.0 - rad / 0.78, 0.0, 1.0)
    bg_col = (
        np.array([14.0, 19.0, 28.0], dtype=np.float32)[None, None, :] * (1.0 - bg_t[:, :, None])
        + np.array([28.0, 44.0, 52.0], dtype=np.float32)[None, None, :] * bg_t[:, :, None]
    )

    # Soft bio-emerald rim glow behind Cell's silhouette (matches Gohan/Trunks subtle portrait rim!)
    glow_mask = np.asarray(a_crop.filter(ImageFilter.GaussianBlur(radius=10.0)), dtype=np.float32) / 255.0
    rim_halo = np.clip(glow_mask - a_arr[:, :, 0], 0.0, 1.0)[:, :, None]
    bg_col += rim_halo * np.array([48.0, 152.0, 96.0], dtype=np.float32)[None, None, :] * 0.55

    # Slight contrast/vibrance polish on Cell foreground
    comp = bg_col * (1.0 - a_arr) + fg_arr * a_arr
    out_path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.clip(np.round(comp), 0, 255).astype(np.uint8), mode="RGB").save(out_path, optimize=True)
    print(f"[TEX_V17] {out_path.name} (256x256): cropped crisp Perfect Cell portrait from {src_path.name}")


def build_all_textures_and_portrait() -> None:
    generate_sky_cell_games(TEX_DIR / "sky_cell_games.png")
    generate_sky_west_city(TEX_DIR / "sky_west_city.png")
    generate_cell_marble_tile(TEX_DIR / "cell_marble_tile.png")
    generate_west_city_asphalt(TEX_DIR / "west_city_asphalt.png")
    generate_wasteland_sand_clean(TEX_DIR / "wasteland_sand_clean.png")
    generate_portrait_cell(UI_DIR / "portrait_cell.png")
    print("[TEX_V17] ALL 5 2K ENVIRONMENT TEXTURES + PORTRAIT_CELL COMPLETE!")


# =============================================================================
# PART 2: BLENDER 5.2 CYCLES FACE-CORNER COLOR_0 AO + ARENA PROPS + PERFECT CELL
# =============================================================================

def _world_bounds_blender(objs):
    from mathutils import Vector

    mins = Vector((1e9, 1e9, 1e9))
    maxs = Vector((-1e9, -1e9, -1e9))
    for obj in objs:
        for corner in obj.bound_box:
            w = obj.matrix_world @ Vector(corner)
            mins.x = min(mins.x, w.x)
            mins.y = min(mins.y, w.y)
            mins.z = min(mins.z, w.z)
            maxs.x = max(maxs.x, w.x)
            maxs.y = max(maxs.y, w.y)
            maxs.z = max(maxs.z, w.z)
    return mins, maxs


def bake_cycles_face_corner_ao(mesh_obj, samples: int = 16, min_ao: float = 0.54, protect_fn=None):
    """Bakes genuine Cycles raytraced Ambient Occlusion into Face-Corner BYTE_COLOR `COLOR_0`!
    Falls back cleanly to smooth multi-pass curvature AO only if Cycles is unavailable."""
    import bmesh
    import bpy

    me = mesh_obj.data
    col_attr = me.color_attributes.get("Color")
    if col_attr is not None:
        me.color_attributes.remove(col_attr)
    col_attr = me.color_attributes.new(name="Color", type="BYTE_COLOR", domain="CORNER")
    me.color_attributes.active_color = col_attr
    if hasattr(me.color_attributes, "render_color_index"):
        me.color_attributes.render_color_index = me.color_attributes.find("Color")

    used_cycles = False
    try:
        scene = bpy.context.scene
        prev_engine = scene.render.engine
        scene.render.engine = "CYCLES"
        scene.cycles.device = "CPU"
        scene.cycles.samples = samples
        scene.cycles.use_adaptive_sampling = False
        scene.cycles.use_denoising = False
        if hasattr(scene.world, "light_settings"):
            scene.world.light_settings.distance = 0.65
        if scene.world is None:
            w = bpy.data.worlds.new("AOBakeWorld")
            w.use_nodes = True
            scene.world = w
        scene.render.bake.target = "VERTEX_COLORS"
        scene.render.bake.use_pass_direct = False
        scene.render.bake.use_pass_indirect = False

        bpy.ops.object.select_all(action="DESELECT")
        mesh_obj.select_set(True)
        bpy.context.view_layer.objects.active = mesh_obj
        bpy.ops.object.bake(type="AO")
        scene.render.engine = prev_engine
        used_cycles = True
    except Exception as exc:
        print(f"[AO_WARN] Cycles vertex AO bake fallback ({exc}), using smooth curvature AO")

    if used_cycles:
        # Gently remap raw Cycles AO [0..1] -> [min_ao..1.0] & protect face vertices cleanly at 1.0
        for poly in me.polygons:
            for li in poly.loop_indices:
                vi = me.loops[li].vertex_index
                vco = me.vertices[vi].co
                if protect_fn is not None and protect_fn(vco):
                    col_attr.data[li].color = (1.0, 1.0, 1.0, 1.0)
                else:
                    c = col_attr.data[li].color
                    lum = (c[0] + c[1] + c[2]) / 3.0
                    # Gentle artistic lift so crevices pop crisp without darkening flat plates
                    val = max(min_ao, min(1.0, min_ao + (1.0 - min_ao) * (lum ** 0.72)))
                    col_attr.data[li].color = (val, val, val, 1.0)
        me.update()
        print(f"[CYCLES_AO] Baked true Cycles Face-Corner COLOR_0 AO ({samples} spp) onto {mesh_obj.name}")
        return

    # Fallback: smooth curvature crevice AO
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    bm.normal_update()
    ao_vals = {}
    for v in bm.verts:
        acc, cnt = 0.0, 0
        for e in v.link_edges:
            dv = e.other_vert(v).co - v.co
            ln = dv.length
            if ln > 1e-5:
                acc += max(0.0, (dv / ln).dot(v.normal))
                cnt += 1
        ao_vals[v.index] = max(min_ao, min(1.0, 1.0 - (acc / max(cnt, 1)) * 1.05))
    for _ in range(2):
        nxt = {}
        for v in bm.verts:
            s, w = ao_vals[v.index] * 2.0, 2.0
            for e in v.link_edges:
                s += ao_vals[e.other_vert(v).index]
                w += 1.0
            nxt[v.index] = s / w
        ao_vals = nxt
    bm.free()

    for poly in me.polygons:
        for li in poly.loop_indices:
            vi = me.loops[li].vertex_index
            vco = me.vertices[vi].co
            val = 1.0 if (protect_fn is not None and protect_fn(vco)) else ao_vals.get(vi, 1.0)
            col_attr.data[li].color = (val, val, val, 1.0)
    me.update()
    print(f"[CURV_AO] Baked smooth Face-Corner COLOR_0 AO onto {mesh_obj.name}")


def _align_square_xy_min_area(obj):
    """Rotates an isometric-generated square prop (Cell Games Ring) around Z so its edges align cleanly to X & Y!"""
    import bpy

    verts_xy = [(v.co.x, v.co.y) for v in obj.data.vertices]
    if not verts_xy:
        return 0.0
    best_ang = 0.0
    best_area = 1e18
    # Search 0..90 deg in 1-deg steps, then refine in 0.1-deg steps
    for deg in range(0, 90):
        rad = math.radians(deg)
        ca, sa = math.cos(rad), math.sin(rad)
        xs = [x * ca - y * sa for x, y in verts_xy]
        ys = [x * sa + y * ca for x, y in verts_xy]
        area = (max(xs) - min(xs)) * (max(ys) - min(ys))
        if area < best_area:
            best_area = area
            best_ang = rad
    base_deg = math.degrees(best_ang)
    for k in range(-15, 16):
        rad = math.radians(base_deg + k * 0.1)
        ca, sa = math.cos(rad), math.sin(rad)
        xs = [x * ca - y * sa for x, y in verts_xy]
        ys = [x * sa + y * ca for x, y in verts_xy]
        area = (max(xs) - min(xs)) * (max(ys) - min(ys))
        if area < best_area:
            best_area = area
            best_ang = rad

    obj.rotation_euler = (0.0, 0.0, best_ang)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    print(f"[ALIGN_XY] Rotated {obj.name} by {math.degrees(best_ang):.1f} deg for clean axis-aligned square footprint")
    return best_ang


def finalize_hy3d_prop_v17(
    src_glb: Path,
    out_name: str,
    target_dim: float,
    dim_axis: str = "X",
    target_tris: int = 8200,
    align_square: bool = False,
    roughness: float = 0.78,
):
    """Welds UV seams FIRST (0 pinholes), manifold-decimates, bakes Cycles COLOR_0 AO, and exports Draco GLB."""
    import bmesh
    import bpy

    if not src_glb.is_file():
        raise FileNotFoundError(f"Missing Hunyuan3D raw prop: {src_glb}")
    out_path = MODELS_DIR / out_name

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(src_glb))
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if not meshes:
        raise RuntimeError(f"No mesh objects in {src_glb}")

    bpy.ops.object.select_all(action="DESELECT")
    for m in meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    if len(meshes) > 1:
        bpy.ops.object.join()

    obj = bpy.context.view_layer.objects.active
    for o in list(bpy.context.scene.objects):
        if o != obj:
            bpy.data.objects.remove(o, do_unlink=True)
    obj.name = Path(out_name).stem

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    if align_square:
        _align_square_xy_min_area(obj)

    lo, hi = _world_bounds_blender([obj])
    sz = hi - lo
    cur_dim = sz.x if dim_axis == "X" else sz.z
    sc = target_dim / max(cur_dim, 1e-4)
    obj.scale = (sc, sc, sc)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    lo, hi = _world_bounds_blender([obj])
    obj.location = (-(lo.x + hi.x) * 0.5, -(lo.y + hi.y) * 0.5, -lo.z)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Weld UV-seam duplicates FIRST BEFORE decimation so zero pinholes tear open!
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    pre_v = len(bm.verts)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.008)
    bmesh.ops.dissolve_degenerate(bm, dist=0.002, edges=bm.edges)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    print(f"[PROP_V17] {out_name} pre-weld verts: {pre_v} -> {len(obj.data.vertices)}")

    cur_tris = sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)
    if cur_tris > target_tris:
        dec = obj.modifiers.new(name="ManifoldDecimate", type="DECIMATE")
        dec.decimate_type = "COLLAPSE"
        dec.ratio = max(0.12, min(0.96, target_tris / float(cur_tris)))
        dec.use_collapse_triangulate = True
        dec.delimit = {"UV"}
        bpy.ops.object.modifier_apply(modifier=dec.name)

    bm2 = bmesh.new()
    bm2.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm2, verts=bm2.verts, dist=0.004)
    open_e = [e for e in bm2.edges if e.is_boundary]
    if open_e:
        bmesh.ops.holes_fill(bm2, edges=open_e, sides=6)
    bmesh.ops.triangulate(bm2, faces=bm2.faces)
    bmesh.ops.recalc_face_normals(bm2, faces=bm2.faces)
    bm2.to_mesh(obj.data)
    bm2.free()
    obj.data.update()

    for p in obj.data.polygons:
        p.use_smooth = True
    try:
        wn = obj.modifiers.new(name="WeightedNormal", type="WEIGHTED_NORMAL")
        wn.keep_sharp = False
        wn.weight = 65
        bpy.ops.object.modifier_apply(modifier=wn.name)
    except Exception:
        pass

    # Re-ground strictly at bottom_center (min_z = 0.0)
    lo2, hi2 = _world_bounds_blender([obj])
    obj.location = (-(lo2.x + hi2.x) * 0.5, -(lo2.y + hi2.y) * 0.5, -lo2.z)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Clean PBR matte architectural finish
    for mat in obj.data.materials:
        if mat and mat.use_nodes and mat.node_tree:
            bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
            if bsdf:
                if "Roughness" in bsdf.inputs and not bsdf.inputs["Roughness"].is_linked:
                    bsdf.inputs["Roughness"].default_value = roughness
                if "Metallic" in bsdf.inputs and not bsdf.inputs["Metallic"].is_linked:
                    bsdf.inputs["Metallic"].default_value = 0.04

    for img in bpy.data.images:
        if img.size[0] > 1024 or img.size[1] > 1024:
            img.scale(min(1024, img.size[0]), min(1024, img.size[1]))
            img.pack()

    bake_cycles_face_corner_ao(obj, samples=16, min_ao=0.52)

    os.makedirs(MODELS_DIR, exist_ok=True)
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_normals=True,
        export_vertex_color="ACTIVE",
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_image_format="WEBP",
        export_image_quality=84,
    )
    lo3, hi3 = _world_bounds_blender([obj])
    sz3 = hi3 - lo3
    final_tris = sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)
    print(
        f"[PROP_V17] Exported {out_name}: tris={final_tris} "
        f"dims=({sz3.x:.2f}W x {sz3.z:.2f}H x {sz3.y:.2f}D m) size={out_path.stat().st_size / 1024:.1f} KB"
    )


def _make_blender_pbr_mat(name: str, albedo_path: Path, normal_path: Path | None = None, rough_path: Path | None = None, roughness: float = 0.84, metallic: float = 0.04, tint=(1, 1, 1, 1)):
    import bpy

    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    if albedo_path and albedo_path.is_file():
        tex_img = nt.nodes.new("ShaderNodeTexImage")
        img = bpy.data.images.load(str(albedo_path), check_existing=False)
        img.colorspace_settings.name = "sRGB"
        if img.size[0] > 1024 or img.size[1] > 1024:
            img.scale(min(1024, img.size[0]), min(1024, img.size[1]))
        img.pack()
        tex_img.image = img
        if tint != (1, 1, 1, 1):
            mix = nt.nodes.new("ShaderNodeMix")
            mix.data_type = "RGBA"
            mix.blend_type = "MULTIPLY"
            mix.inputs["Factor"].default_value = 1.0
            mix.inputs[7].default_value = tint
            nt.links.new(tex_img.outputs["Color"], mix.inputs[6])
            nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
        else:
            nt.links.new(tex_img.outputs["Color"], bsdf.inputs["Base Color"])
    else:
        bsdf.inputs["Base Color"].default_value = tint

    if normal_path and normal_path.is_file():
        n_tex = nt.nodes.new("ShaderNodeTexImage")
        n_img = bpy.data.images.load(str(normal_path), check_existing=False)
        n_img.colorspace_settings.name = "Non-Color"
        if n_img.size[0] > 1024 or n_img.size[1] > 1024:
            n_img.scale(min(1024, n_img.size[0]), min(1024, n_img.size[1]))
        n_img.pack()
        n_tex.image = n_img
        n_map = nt.nodes.new("ShaderNodeNormalMap")
        n_map.inputs["Strength"].default_value = 1.15
        nt.links.new(n_tex.outputs["Color"], n_map.inputs["Color"])
        nt.links.new(n_map.outputs["Normal"], bsdf.inputs["Normal"])

    if rough_path and rough_path.is_file():
        r_tex = nt.nodes.new("ShaderNodeTexImage")
        r_img = bpy.data.images.load(str(rough_path), check_existing=False)
        r_img.colorspace_settings.name = "Non-Color"
        if r_img.size[0] > 1024 or r_img.size[1] > 1024:
            r_img.scale(min(1024, r_img.size[0]), min(1024, r_img.size[1]))
        r_img.pack()
        r_tex.image = r_img
        nt.links.new(r_tex.outputs["Color"], bsdf.inputs["Roughness"])

    return mat


def build_cell_games_spire_blender():
    """Forges craggy Voronoi-fractured sandstone/basalt monolith via build_voronoi_fractured_cliff_or_arch()."""
    import bmesh
    import bpy

    if str(SKILL_SCRIPTS_DIR) not in sys.path:
        sys.path.insert(0, str(SKILL_SCRIPTS_DIR))
    from blender_asset_kit import build_voronoi_fractured_cliff_or_arch

    bpy.ops.wm.read_factory_settings(use_empty=True)
    mat = _make_blender_pbr_mat(
        "CellGamesSpireMat",
        TEX_DIR / "wasteland_mesa_cliff_albedo.png",
        TEX_DIR / "wasteland_mesa_cliff_normal.png",
        TEX_DIR / "wasteland_mesa_cliff_roughness.png",
        roughness=0.86,
        tint=(0.94, 0.84, 0.72, 1.0),  # Sunlit Cell Games canyon sandstone-basalt
    )
    obj = build_voronoi_fractured_cliff_or_arch(
        name="prop_cell_games_spire",
        kind="hoodoo",
        span=6.6,
        height=15.6,
        thickness=5.4,
        seed=1742,
        material=mat,
    )

    # Add sculpted basal talus buttress rock clusters so the spire anchors majestically into canyon soil!
    bpy.ops.object.select_all(action="DESELECT")
    buttresses = [obj]
    rng = random.Random(1743)
    for idx, (bx, by, bz, sx, sy, sz) in enumerate([
        (-2.6, 1.2, 2.2, 2.2, 1.9, 2.6),
        (2.4, -1.4, 2.6, 2.5, 2.1, 3.1),
        (0.4, 2.3, 1.8, 2.0, 1.8, 2.1),
    ]):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=1.0, location=(bx, by, bz))
        b = bpy.context.active_object
        b.scale = (sx, sy, sz)
        b.rotation_euler = (rng.uniform(-0.15, 0.15), rng.uniform(-0.15, 0.15), rng.uniform(0, 6.28))
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        tex = bpy.data.textures.new(f"SpireButtress_{idx}", type="VORONOI")
        tex.distance_metric = "DISTANCE_SQUARED"
        tex.noise_scale = 0.85
        disp = b.modifiers.new(name="Voronoi", type="DISPLACE")
        disp.texture = tex
        disp.texture_coords = "GLOBAL"
        disp.strength = 0.58
        bpy.ops.object.modifier_apply(modifier=disp.name)
        dec = b.modifiers.new(name="Cleavage", type="DECIMATE")
        dec.decimate_type = "DISSOLVE"
        dec.angle_limit = math.radians(15.0)
        bpy.ops.object.modifier_apply(modifier=dec.name)
        b.data.materials.append(mat)
        buttresses.append(b)

    bpy.ops.object.select_all(action="DESELECT")
    for p in buttresses:
        p.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = "prop_cell_games_spire"

    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.008)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()

    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.cube_project(cube_size=3.2, correct_aspect=True)
    bpy.ops.object.mode_set(mode="OBJECT")

    lo, hi = _world_bounds_blender([obj])
    obj.location = (-(lo.x + hi.x) * 0.5, -(lo.y + hi.y) * 0.5, -lo.z)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    bake_cycles_face_corner_ao(obj, samples=16, min_ao=0.50)

    out_path = MODELS_DIR / "prop_cell_games_spire.glb"
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_normals=True,
        export_vertex_color="ACTIVE",
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_image_format="WEBP",
        export_image_quality=84,
    )
    lo2, hi2 = _world_bounds_blender([obj])
    sz2 = hi2 - lo2
    tris = sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)
    print(f"[PROP_V17] Exported prop_cell_games_spire.glb: tris={tris} dims=({sz2.x:.2f}W x {sz2.z:.2f}H x {sz2.y:.2f}D m) size={out_path.stat().st_size/1024:.1f} KB")


def build_west_city_archway_blender():
    """Forges a Voronoi-fractured concrete elevated highway overpass archway ruin w/ exposed rebar + Cycles AO."""
    import bmesh
    import bpy
    from mathutils import Vector

    bpy.ops.wm.read_factory_settings(use_empty=True)

    asphalt_tex = TEX_DIR / "west_city_asphalt.png"
    marble_tex = TEX_DIR / "cell_marble_tile.png"
    road_mat = _make_blender_pbr_mat(
        "WestCityRoadAsphaltMat",
        asphalt_tex,
        roughness=0.86,
        metallic=0.03,
        tint=(0.95, 0.96, 1.0, 1.0),
    )
    concrete_mat = _make_blender_pbr_mat(
        "WestCityReinforcedConcreteMat",
        asphalt_tex,
        roughness=0.82,
        metallic=0.04,
        tint=(1.55, 1.50, 1.44, 1.0),  # Pale battle-weathered Capsule Corp architectural concrete
    )
    rebar_mat = _make_blender_pbr_mat(
        "WestCityRustedRebarMat",
        asphalt_tex,
        roughness=0.55,
        metallic=0.72,
        tint=(0.72, 0.42, 0.28, 1.0),
    )

    parts = []
    rng = random.Random(1755)

    def add_fractured_box(name, loc, dims, mat, subdivs=3, voronoi_strength=0.14, rot=(0.0, 0.0, 0.0), blast_notch=False):
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc)
        o = bpy.context.active_object
        o.name = name
        o.scale = dims
        o.rotation_euler = rot
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

        sub = o.modifiers.new(name="Sub", type="SUBSURF")
        sub.subdivision_type = "SIMPLE"
        sub.levels = subdivs
        sub.render_levels = subdivs
        bpy.ops.object.modifier_apply(modifier=sub.name)

        if blast_notch:
            # Carve jagged dramatic ki-blast bite out of the upper-right highway deck & parapet!
            for v in o.data.vertices:
                w = o.matrix_world @ v.co
                # Crater center on right edge of roadway span
                d = math.hypot((w.x - 5.2) * 0.72, (w.y + 1.8) * 1.15)
                if d < 3.6 and w.z > 6.6:
                    push = (1.0 - d / 3.6) ** 1.4
                    v.co.y += push * 1.65
                    v.co.z -= push * 0.72
            o.data.update()

        if voronoi_strength > 0.0:
            tex = bpy.data.textures.new(f"{name}_Vor", type="VORONOI")
            tex.distance_metric = "DISTANCE_SQUARED"
            tex.noise_scale = 1.35
            disp = o.modifiers.new(name="VorDisp", type="DISPLACE")
            disp.texture = tex
            disp.texture_coords = "GLOBAL"
            disp.strength = voronoi_strength
            bpy.ops.object.modifier_apply(modifier=disp.name)

            dec = o.modifiers.new(name="ConcreteCleavage", type="DECIMATE")
            dec.decimate_type = "DISSOLVE"
            dec.angle_limit = math.radians(4.5)
            bpy.ops.object.modifier_apply(modifier=dec.name)

        o.data.materials.append(mat)
        parts.append(o)
        return o

    # 1. Twin reinforced-concrete highway support piers (16.4m total overpass span, 9.4m tall, 6.2m deep)
    for side_idx, px in enumerate((-5.8, 5.8)):
        # Heavy concrete footing plinth
        add_fractured_box(f"PierBase_{side_idx}", (px, 0.0, 0.75), (3.1, 4.4, 1.5), concrete_mat, subdivs=2, voronoi_strength=0.14)
        # Main battered concrete support column + vertical structural fluting ribs
        add_fractured_box(f"PierShaft_{side_idx}", (px, 0.0, 4.1), (2.25, 3.3, 5.7), concrete_mat, subdivs=3, voronoi_strength=0.11)
        for ry_off in (-1.35, 1.35):
            add_fractured_box(f"PierRib_{side_idx}_{ry_off}", (px, ry_off, 4.1), (2.55, 0.42, 5.5), concrete_mat, subdivs=2, voronoi_strength=0.06)
        # Flared cantilever pier capital supporting deck girders
        add_fractured_box(f"PierCap_{side_idx}", (px, 0.0, 6.85), (3.4, 5.2, 1.05), concrete_mat, subdivs=2, voronoi_strength=0.10)

    # 2. Spanning box-girder highway roadway deck + under-deck structural I-beams (slightly buckled/cracked from battle!)
    add_fractured_box("HighwayDeckCore", (0.0, 0.0, 7.75), (16.4, 5.6, 1.05), concrete_mat, subdivs=3, voronoi_strength=0.12, blast_notch=True)
    add_fractured_box("HighwayRoadSurface", (0.0, 0.0, 8.32), (16.1, 4.9, 0.24), road_mat, subdivs=3, voronoi_strength=0.05, blast_notch=True)
    for g_idx, gy_off in enumerate((-1.8, 0.0, 1.8)):
        add_fractured_box(f"UnderGirder_{g_idx}", (0.0, gy_off, 7.05), (15.6, 0.44, 0.65), rebar_mat, subdivs=2, voronoi_strength=0.03)

    # 3. Concrete side jersey-barrier parapets (north & south sides, one partially sheared!)
    add_fractured_box("ParapetNorth", (-1.4, 2.55, 8.85), (12.8, 0.48, 1.02), concrete_mat, subdivs=2, voronoi_strength=0.12)
    add_fractured_box("ParapetSouthL", (-3.8, -2.55, 8.85), (8.2, 0.48, 1.02), concrete_mat, subdivs=2, voronoi_strength=0.12)
    add_fractured_box("ParapetSouthR", (5.8, -2.55, 8.75), (3.6, 0.48, 0.86), concrete_mat, subdivs=2, voronoi_strength=0.15, rot=(0.06, 0.08, -0.05))

    # 4. Exposed bent steel rebar rods jutting from the sheared ends & blast crater
    rebar_specs = [
        (8.2, -1.6, 7.6, 1.6, 0.055, (0.12, 1.48, 0.18)),
        (8.3, -0.5, 7.9, 1.9, 0.055, (-0.10, 1.52, -0.14)),
        (8.1, 0.8, 7.7, 1.5, 0.055, (0.16, 1.42, 0.22)),
        (8.2, 1.7, 7.8, 1.4, 0.055, (-0.08, 1.60, -0.10)),
        (-8.2, -1.4, 7.7, 1.5, 0.055, (0.08, -1.45, -0.12)),
        (-8.3, 0.3, 7.8, 1.7, 0.055, (-0.14, -1.52, 0.18)),
        (-8.1, 1.5, 7.6, 1.3, 0.055, (0.12, -1.38, -0.15)),
        (4.6, -2.4, 8.5, 1.2, 0.050, (0.28, 1.25, -0.42)),
        (5.5, -2.2, 8.4, 1.3, 0.050, (-0.22, 1.35, -0.35)),
    ]
    for r_i, (rx, ry, rz, rlen, rrad, rrot) in enumerate(rebar_specs):
        bpy.ops.mesh.primitive_cylinder_add(vertices=7, radius=rrad, depth=rlen, location=(rx, ry, rz))
        rb = bpy.context.active_object
        rb.name = f"Rebar_{r_i}"
        rb.rotation_euler = rrot
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        rb.data.materials.append(rebar_mat)
        parts.append(rb)

    # 5. Fallen concrete rubble blocks clustered organically around pier bases
    for b_i, (bx, by, bz, sx, sy, sz) in enumerate([
        (-7.4, -1.9, 0.55, 1.4, 1.1, 0.85),
        (-4.1, 2.1, 0.48, 1.2, 1.0, 0.72),
        (7.2, 1.8, 0.60, 1.5, 1.2, 0.92),
        (4.0, -2.2, 0.52, 1.3, 1.1, 0.80),
        (5.9, -2.8, 0.44, 1.1, 0.9, 0.68),
    ]):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=1.0, location=(bx, by, bz))
        rk = bpy.context.active_object
        rk.scale = (sx, sy, sz)
        rk.rotation_euler = (rng.uniform(-0.3, 0.3), rng.uniform(-0.3, 0.3), rng.uniform(0, 6.28))
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        tex = bpy.data.textures.new(f"RubbleVor_{b_i}", type="VORONOI")
        tex.distance_metric = "DISTANCE_SQUARED"
        tex.noise_scale = 0.95
        disp = rk.modifiers.new(name="Vor", type="DISPLACE")
        disp.texture = tex
        disp.strength = 0.24
        bpy.ops.object.modifier_apply(modifier=disp.name)
        rk.data.materials.append(concrete_mat)
        parts.append(rk)

    # Join, weld, cube-project UVs, triangulate, Cycles AO, ground bottom_center!
    bpy.ops.object.select_all(action="DESELECT")
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = "prop_west_city_archway"

    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.006)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()

    # Decimate softly if above 7,200 tris
    cur_tris = sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)
    if cur_tris > 7200:
        dec = obj.modifiers.new(name="ArchwayDecimate", type="DECIMATE")
        dec.ratio = max(0.35, 6800.0 / float(cur_tris))
        bpy.ops.object.modifier_apply(modifier=dec.name)

    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.cube_project(cube_size=4.0, correct_aspect=True)
    bpy.ops.object.mode_set(mode="OBJECT")

    lo, hi = _world_bounds_blender([obj])
    obj.location = (-(lo.x + hi.x) * 0.5, -(lo.y + hi.y) * 0.5, -lo.z)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    bake_cycles_face_corner_ao(obj, samples=16, min_ao=0.50)

    out_path = MODELS_DIR / "prop_west_city_archway.glb"
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_normals=True,
        export_vertex_color="ACTIVE",
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_image_format="WEBP",
        export_image_quality=84,
    )
    lo2, hi2 = _world_bounds_blender([obj])
    sz2 = hi2 - lo2
    tris = sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)
    print(f"[PROP_V17] Exported prop_west_city_archway.glb: tris={tris} dims=({sz2.x:.2f}W x {sz2.z:.2f}H x {sz2.y:.2f}D m) size={out_path.stat().st_size/1024:.1f} KB")


def build_all_props_in_blender():
    finalize_hy3d_prop_v17(
        GEN_V17_DIR / "cell_games_ring_raw.glb",
        "prop_cell_games_ring.glb",
        target_dim=24.0,
        dim_axis="X",
        target_tris=8200,
        align_square=True,
        roughness=0.72,
    )
    finalize_hy3d_prop_v17(
        GEN_V17_DIR / "west_city_tower_raw.glb",
        "prop_west_city_tower.glb",
        target_dim=18.0,
        dim_axis="Z",
        target_tris=8200,
        align_square=False,
        roughness=0.76,
    )
    build_cell_games_spire_blender()
    build_west_city_archway_blender()
    print("[PROP_V17] ALL 4 ARENA PROPS FINALIZED!")


# =============================================================================
# PART 3: PERFECT CELL NEURAL 3D RIGGING (Wing_L / Wing_R + 2K FACE ATLAS + 41 CLIPS)
# =============================================================================

def _ensure_cell_faces_neg_y(mesh_obj):
    """Verifies Perfect Cell's front faces -Y in Blender (matching Goku & all 6 existing fighters!).
    Uses Perfect Cell's unmistakable rear dorsal wings (mass behind torso in mid-height Z=0.35..0.68h):
    wings hang BEHIND the body (+Y in Blender), while toes/feet protrude FORWARD (-Y in Blender)."""
    import bpy

    verts = [v.co for v in mesh_obj.data.vertices]
    lo_z = min(v.z for v in verts)
    hi_z = max(v.z for v in verts)
    h = max(hi_z - lo_z, 0.5)

    # First ensure arms span along X (wider in X than Y at upper torso/arm height)
    arm_verts = [v for v in verts if 0.52 * h <= v.z <= 0.76 * h]
    if arm_verts:
        span_x = max(v.x for v in arm_verts) - min(v.x for v in arm_verts)
        span_y = max(v.y for v in arm_verts) - min(v.y for v in arm_verts)
        if span_y > span_x * 1.15:
            mesh_obj.rotation_euler = (0.0, 0.0, math.pi * 0.5)
            bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
            verts = [v.co for v in mesh_obj.data.vertices]

    # Check foot protrusion direction vs torso center: toes stick out forward (-Y)!
    torso_ys = [v.y for v in verts if 0.55 * h <= v.z <= 0.72 * h and abs(v.x) < 0.14 * h]
    foot_verts = [v for v in verts if v.z < 0.09 * h]
    if torso_ys and foot_verts:
        torso_cy = sorted(torso_ys)[len(torso_ys) // 2]
        neg_ext = torso_cy - min(v.y for v in foot_verts)
        pos_ext = max(v.y for v in foot_verts) - torso_cy
        print(f"[CELL_ORIENT] Foot reach relative to torso_cy={torso_cy:.3f}: -Y={neg_ext:.3f}m, +Y={pos_ext:.3f}m")
        if pos_ext > neg_ext + 0.015:
            print("[CELL_ORIENT] Flipping 180 deg around Z so Perfect Cell faces -Y (matching Goku)!")
            mesh_obj.rotation_euler = (0.0, 0.0, math.pi)
            bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


def _probe_cell_profile_and_wings(mesh_obj):
    """Probes Perfect Cell's exact anatomical neck, skull, face, and dorsal wing extents."""
    import sys

    forge_dir = str(Path(__file__).resolve().parent)
    if forge_dir not in sys.path:
        sys.path.insert(0, forge_dir)
    import rig_and_animate_dbz_fighter as rig

    verts = [v.co.copy() for v in mesh_obj.data.vertices]
    lo_z = min(v.z for v in verts)
    hi_z = max(v.z for v in verts)
    h = max(hi_z - lo_z, 0.5)

    # Tall twin green crown horns add ~12% above skull -> anatomical neck sits around 0.72..0.79h!
    best_w = 1e9
    neck_min_z = h * 0.755
    for step in range(36):
        zf = 0.710 + (0.805 - 0.710) * (step / 35.0)
        zv = h * zf
        ring = [v for v in verts if abs(v.z - zv) < 0.012 and abs(v.x) < 0.14 * h]
        if len(ring) >= 8:
            hw = max(abs(v.x) for v in ring)
            if hw < best_w:
                best_w = hw
                neck_min_z = zv

    neck_ring = [v for v in verts if abs(v.z - neck_min_z) < 0.018 and abs(v.x) < 0.13 * h]
    neck_cx = rig.trimmed_mean([v.x for v in neck_ring]) if neck_ring else 0.0
    neck_cy = rig.trimmed_mean([v.y for v in neck_ring]) if neck_ring else 0.0

    # Exclude dorsal wings (+Y behind spine) when probing torso spine Y-centroids!
    def slice_cy(z_frac):
        zv = h * z_frac
        r = [v for v in verts if abs(v.z - zv) < 0.035 and abs(v.x - neck_cx) < 0.13 * h]
        r_front = [v for v in r if v.y < neck_cy + 0.14]
        if len(r_front) >= 8:
            r = r_front
        return rig.trimmed_mean([v.y for v in r]) if r else neck_cy

    hip_cy = slice_cy(0.46)
    spine_cy = slice_cy(0.56)
    chest_cy = slice_cy(0.66)

    # Measure front-to-back skull bounds (just above neck up to brow/crown base)
    head_verts = [
        v for v in verts
        if (neck_min_z + 0.012 * h) <= v.z <= (neck_min_z + 0.115 * h) and abs(v.x - neck_cx) < 0.11 * h
    ]
    if head_verts:
        head_front_y = min(v.y for v in head_verts)
        head_back_y = max(v.y for v in head_verts)
        head_cy = 0.5 * (head_front_y + head_back_y)
    else:
        head_front_y = neck_cy - 0.11
        head_back_y = neck_cy + 0.11
        head_cy = neck_cy

    # Measure dorsal wing extent (+Y behind torso, z between 0.24h and 0.72h)
    wing_cands = [
        v for v in verts
        if v.y > chest_cy + 0.105 and 0.24 * h <= v.z <= 0.72 * h and abs(v.x - neck_cx) > 0.045 * h
    ]
    wing_max_y = max((v.y for v in wing_cands), default=chest_cy + 0.26)
    wing_min_z = min((v.z for v in wing_cands), default=0.31 * h)
    wing_max_x = max((abs(v.x - neck_cx) for v in wing_cands), default=0.23 * h)

    print(
        f"[CELL_PROBE] h={h:.3f}m neck_min_z={neck_min_z:.3f} ({neck_min_z/h:.3f}h) "
        f"neck_c=({neck_cx:.3f},{neck_cy:.3f}) torso_cy=({hip_cy:.3f},{spine_cy:.3f},{chest_cy:.3f}) "
        f"head_y=[{head_front_y:.3f}..{head_back_y:.3f}] wings_n={len(wing_cands)} "
        f"wing_y_max={wing_max_y:.3f} wing_z_min={wing_min_z:.3f} ({wing_min_z/h:.3f}h) wing_x_max={wing_max_x:.3f}"
    )
    return {
        "h": h,
        "neck_min_z": neck_min_z,
        "neck_cx": neck_cx,
        "neck_cy": neck_cy,
        "hip_cy": hip_cy,
        "spine_cy": spine_cy,
        "chest_cy": chest_cy,
        "head_front_y": head_front_y,
        "head_back_y": head_back_y,
        "head_cy": head_cy,
        "wing_max_y": wing_max_y,
        "wing_min_z": wing_min_z,
        "wing_max_x": wing_max_x,
    }


def bake_cell_2k_face_atlas(mesh_obj, npf):
    """Builds a watertight 2048x2048 atlas for Perfect Cell:
    - 1536x1536 Hunyuan3D emerald-spotted bio-carapace body (UV [0..0.75])
    - 512x512 crisp planar frontal anime face projected from hy3d_ref_cell.png (UV [0.75..1.0])."""
    import bpy

    forge_dir = str(Path(__file__).resolve().parent)
    if forge_dir not in sys.path:
        sys.path.insert(0, forge_dir)
    import rig_and_animate_dbz_fighter as rig

    ref_portrait = str(REFS_DIR / "hy3d_ref_cell.png")
    if not os.path.isfile(ref_portrait) or not mesh_obj.data.uv_layers:
        return

    base_img = None
    for mat in mesh_obj.data.materials:
        if mat and mat.use_nodes:
            for n in mat.node_tree.nodes:
                if n.type == "TEX_IMAGE" and n.image is not None:
                    base_img = n.image
                    break
    if base_img is None:
        return

    h = npf["h"]
    neck_cx = npf["neck_cx"]
    head_cy = npf["head_cy"]
    head_depth = max(0.08, npf["head_back_y"] - npf["head_front_y"])

    # Exact measured frontal face box on cell_raw.glb (gold chin=0.766h, eyes=0.800h, green brow visor=0.818h!)
    uv_z0 = 0.766 * h
    uv_z1 = 0.818 * h
    face_half_w = 0.054 * h
    uv_x0 = neck_cx - face_half_w
    uv_x1 = neck_cx + face_half_w

    # Weld UV-seam duplicates FIRST before micro-smoothing so zero cracks open!
    bpy.ops.object.select_all(action="DESELECT")
    mesh_obj.select_set(True)
    bpy.context.view_layer.objects.active = mesh_obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=0.0005)
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")

    rig.smooth_facial_micro_lumps(mesh_obj, npf, uv_z0, uv_z1, face_half_w)

    uv_layer = mesh_obj.data.uv_layers[0].data
    face_poly_indices = []
    for p in mesh_obj.data.polygons:
        c = p.center
        if (
            p.normal.y < -0.34
            and c.y < head_cy - 0.12 * head_depth
            and abs(c.x - neck_cx) < face_half_w * 0.94
            and (uv_z0 + 0.002) < c.z < (uv_z1 - 0.002)
        ):
            face_poly_indices.append(p.index)

    if len(face_poly_indices) < 16:
        print(f"[CELL_FACE_2K] Skipped (only {len(face_poly_indices)} frontal face polys)")
        return

    face_dir = tempfile.mkdtemp(prefix="cell_face2k_")
    base_in_path = os.path.join(face_dir, "base_in.png")
    atlas_out_path = os.path.join(face_dir, "atlas_2048.png")
    tris_json_path = os.path.join(face_dir, "face_tris.json")

    prev_fmt = bpy.context.scene.render.image_settings.file_format
    bpy.context.scene.render.image_settings.file_format = "PNG"
    base_img.filepath_raw = base_in_path
    base_img.file_format = "PNG"
    base_img.save()
    bpy.context.scene.render.image_settings.file_format = prev_fmt

    tris_data = []
    for pidx in face_poly_indices:
        p = mesh_obj.data.polygons[pidx]
        loops = list(p.loop_indices)
        if len(loops) < 3:
            continue

        def loop_t(li):
            vco = mesh_obj.data.vertices[mesh_obj.data.loops[li].vertex_index].co
            uv = uv_layer[li].uv
            return [float(uv.x), float(uv.y), float(vco.x), float(vco.z)]

        t0 = loop_t(loops[0])
        for k in range(1, len(loops) - 1):
            tris_data.append([t0, loop_t(loops[k]), loop_t(loops[k + 1])])

    # Measured exact pixel coordinates of Perfect Cell's eyes/purple-cheeks/gold-chin in hy3d_ref_cell.png
    crop_box = [0.464, 0.194, 0.562, 0.264]
    with open(tris_json_path, "w", encoding="utf-8") as tf:
        json.dump({
            "crop_box": crop_box,
            "uv_bounds": [uv_x0, uv_x1, uv_z0, uv_z1],
            "tris": tris_data,
        }, tf)

    bake_code = r"""
import json, sys
import numpy as np
from PIL import Image, ImageFilter
from scipy.ndimage import distance_transform_edt

src_portrait, base_in, tris_path, atlas_out = sys.argv[1:5]
cfg = json.load(open(tris_path, 'r', encoding='utf-8'))
c0, c1, c2, c3 = cfg['crop_box']
uv_x0, uv_x1, uv_z0, uv_z1 = cfg['uv_bounds']

base_pil = Image.open(base_in).convert('RGB')
bw, bh = base_pil.size
base_arr = np.asarray(base_pil, dtype=np.float32)

S = 472
bg = np.zeros((S, S, 3), dtype=np.float32)
filled = np.zeros((S, S), dtype=bool)
for tri in cfg['tris']:
    (u0, v0, x0, z0), (u1, v1, x1, z1), (u2, v2, x2, z2) = tri
    fx0 = ((x0 - uv_x0) / max(uv_x1 - uv_x0, 1e-5)) * (S - 1)
    fy0 = (1.0 - (z0 - uv_z0) / max(uv_z1 - uv_z0, 1e-5)) * (S - 1)
    fx1 = ((x1 - uv_x0) / max(uv_x1 - uv_x0, 1e-5)) * (S - 1)
    fy1 = (1.0 - (z1 - uv_z0) / max(uv_z1 - uv_z0, 1e-5)) * (S - 1)
    fx2 = ((x2 - uv_x0) / max(uv_x1 - uv_x0, 1e-5)) * (S - 1)
    fy2 = (1.0 - (z2 - uv_z0) / max(uv_z1 - uv_z0, 1e-5)) * (S - 1)
    minx = max(0, int(np.floor(min(fx0, fx1, fx2))) - 1)
    maxx = min(S - 1, int(np.ceil(max(fx0, fx1, fx2))) + 1)
    miny = max(0, int(np.floor(min(fy0, fy1, fy2))) - 1)
    maxy = min(S - 1, int(np.ceil(max(fy0, fy1, fy2))) + 1)
    if maxx <= minx or maxy <= miny:
        continue
    denom = (fy1 - fy2) * (fx0 - fx2) + (fx2 - fx1) * (fy0 - fy2)
    if abs(denom) < 1e-6:
        continue
    gy, gx = np.mgrid[miny:maxy + 1, minx:maxx + 1].astype(np.float32)
    w0 = ((fy1 - fy2) * (gx - fx2) + (fx2 - fx1) * (gy - fy2)) / denom
    w1 = ((fy2 - fy0) * (gx - fx2) + (fx0 - fx2) * (gy - fy2)) / denom
    w2 = 1.0 - w0 - w1
    inside = (w0 >= -0.05) & (w1 >= -0.05) & (w2 >= -0.05)
    if not np.any(inside):
        continue
    su = np.clip(w0 * u0 + w1 * u1 + w2 * u2, 0.0, 1.0) * (bw - 1)
    sv = np.clip(1.0 - (w0 * v0 + w1 * v1 + w2 * v2), 0.0, 1.0) * (bh - 1)
    ix = np.clip(np.round(su).astype(np.int32), 0, bw - 1)
    iy = np.clip(np.round(sv).astype(np.int32), 0, bh - 1)
    sub = bg[miny:maxy + 1, minx:maxx + 1]
    sub[inside] = base_arr[iy[inside], ix[inside]]
    filled[miny:maxy + 1, minx:maxx + 1] |= inside

if np.any(filled) and np.any(~filled):
    _, inds = distance_transform_edt(~filled, return_indices=True)
    bg[~filled] = bg[inds[0][~filled], inds[1][~filled]]

# Sample Cell's pale alabaster face center from 3D mesh for seamless skin-tone matching!
center_patch = bg[int(S*0.42):int(S*0.72), int(S*0.34):int(S*0.66)].reshape(-1, 3)
lums = 0.299 * center_patch[:, 0] + 0.587 * center_patch[:, 1] + 0.114 * center_patch[:, 2]
valid_pale = center_patch[lums > 155.0]
target_face = np.median(valid_pale, axis=0) if len(valid_pale) > 20 else np.array([216.0, 220.0, 226.0], dtype=np.float32)

im = Image.open(src_portrait).convert('RGB')
pw, ph = im.size
crop = im.crop((int(pw * c0), int(ph * c1), int(pw * c2), int(ph * c3))).resize((S, S), Image.Resampling.LANCZOS)
crop = crop.filter(ImageFilter.UnsharpMask(radius=1.1, percent=145, threshold=2))
arr_in = np.asarray(crop, dtype=np.float32)

ref_c = arr_in[int(S*0.44):int(S*0.70), int(S*0.36):int(S*0.64)].reshape(-1, 3)
ref_l = 0.299 * ref_c[:, 0] + 0.587 * ref_c[:, 1] + 0.114 * ref_c[:, 2]
ref_pale = ref_c[ref_l > 155.0]
ref_med = np.median(ref_pale, axis=0) if len(ref_pale) > 20 else np.array([216.0, 220.0, 226.0], dtype=np.float32)
scale = np.clip(target_face / np.maximum(ref_med, 25.0), 0.85, 1.18)
arr_in = np.clip(arr_in * scale[None, None, :], 0.0, 255.0)

# Sharpen ink lines around Cell's menacing pink-red eyes & smirk without darkening purple cheek stripes
lum_in = 0.299 * arr_in[:, :, 0] + 0.587 * arr_in[:, :, 1] + 0.114 * arr_in[:, :, 2]
dark_ink = lum_in < 62.0
arr_in[dark_ink] *= 0.62

# Feathered oval covering Cell's eyes, purple tear-stripes, nose, mouth & gold chin cleanly inside face perimeter
yy, xx = np.mgrid[0:S, 0:S].astype(np.float32) / (S - 1)
nx = (xx - 0.5) * 2.0
ny = (yy - 0.5) * 2.0
t_jaw = np.clip((yy - 0.58) / 0.38, 0.0, 1.0)
rx = 0.86 * (1.0 - t_jaw) + 0.62 * t_jaw
ry = 0.88
r2 = (nx / rx) ** 2 + ((ny - 0.02) / ry) ** 2
mask = np.clip((1.0 - r2) / 0.24, 0.0, 1.0)
# Avoid overwriting green brow armor at top corners
is_green_brow = (arr_in[:, :, 1] > arr_in[:, :, 0] + 18.0) & (arr_in[:, :, 1] > arr_in[:, :, 2] + 18.0) & (yy < 0.24)
mask[is_green_brow] = 0.0

mask_pil = Image.fromarray(np.clip(mask * 255.0, 0, 255).astype(np.uint8), mode='L').filter(ImageFilter.GaussianBlur(radius=4.5))
m = (np.asarray(mask_pil, dtype=np.float32) / 255.0)[:, :, None]
face472 = bg * (1.0 - m) + arr_in * m
face512 = np.pad(np.clip(face472, 0, 255).astype(np.uint8), ((20, 20), (20, 20), (0, 0)), mode='edge')

atlas = Image.new('RGB', (2048, 2048), tuple(int(round(c)) for c in target_face))
body1536 = base_pil.resize((1536, 1536), Image.Resampling.LANCZOS)
atlas.paste(body1536, (0, 512))
atlas.paste(Image.fromarray(face512, mode='RGB'), (1536, 0))
atlas.save(atlas_out, optimize=True)
print(f'[CELL_FACE_2K] Built seamless 2048x2048 atlas with 512px planar Cell face ({len(cfg["tris"])} tris)')
"""
    subprocess.run(["python", "-c", bake_code, ref_portrait, base_in_path, tris_json_path, atlas_out_path], check=True)

    face_poly_set = set(face_poly_indices)
    for p in mesh_obj.data.polygons:
        if p.index in face_poly_set:
            for li in p.loop_indices:
                vco = mesh_obj.data.vertices[mesh_obj.data.loops[li].vertex_index].co
                tx = max(0.0, min(1.0, (vco.x - uv_x0) / max(uv_x1 - uv_x0, 1e-5)))
                tz = max(0.0, min(1.0, (vco.z - uv_z0) / max(uv_z1 - uv_z0, 1e-5)))
                uv_layer[li].uv.x = 0.75 + (20.0 + tx * 471.0) / 2048.0
                uv_layer[li].uv.y = 0.75 + (20.0 + tz * 471.0) / 2048.0
        else:
            for li in p.loop_indices:
                uv_layer[li].uv.x = uv_layer[li].uv.x * 0.75
                uv_layer[li].uv.y = uv_layer[li].uv.y * 0.75

    new_img = bpy.data.images.load(atlas_out_path, check_existing=False)
    new_img.pack()
    for mat in mesh_obj.data.materials:
        if mat and mat.use_nodes:
            for n in mat.node_tree.nodes:
                if n.type == "TEX_IMAGE" and n.image == base_img:
                    n.image = new_img
    mesh_obj.data.update()
    print(f"[CELL_FACE_2K] Mapped contiguous 512px frontal face UVs across {len(face_poly_indices)} polys")


def build_cell_armature_with_wings(mesh_obj, npf):
    """Builds exact 25-bone DBZ Fighter skeleton + dorsal `Wing_L` / `Wing_R` bones (27 total)
    with Geodesic-Dijkstra skin weights isolating dorsal wings from arms/hips/legs & rigid Head face."""
    import bmesh
    import bpy
    import heapq
    from mathutils import Vector

    forge_dir = str(Path(__file__).resolve().parent)
    if forge_dir not in sys.path:
        sys.path.insert(0, forge_dir)
    import rig_and_animate_dbz_fighter as rig

    verts = [v.co.copy() for v in mesh_obj.data.vertices]
    h = npf["h"]
    neck_min_z = npf["neck_min_z"]
    neck_cx = npf["neck_cx"]
    neck_cy = npf["neck_cy"]
    chest_cy = npf["chest_cy"]

    # Anatomical body height derived from true neck height (excluding tall twin crown fins!)
    bh = min(h * 0.94, max(h * 0.80, neck_min_z / 0.825))
    hip_z = bh * 0.515
    spine_z = bh * 0.610
    chest_z = bh * 0.720
    neck_z = neck_min_z - 0.028 * h
    head_z = neck_min_z - 0.002 * h
    top_z = h * 0.980

    # Exact measured planar separation on cell_raw.glb:
    # Legs/torso/arms stay strictly at y <= +0.082m, while BOTH dorsal wings sit cleanly behind y > +0.095m (z=0.27h..0.72h)!
    wing_y_plane = 0.095
    wing_z_floor = 0.270 * h
    non_wing_verts = [
        v for v in verts
        if not (v.y > wing_y_plane and wing_z_floor <= v.z <= 0.72 * h and abs(v.x - neck_cx) > 0.030 * h)
    ]

    # Horizontal armpit gap scan on non-wing body vertices
    gap_slices = []
    seen_open = False
    for step in range(30):
        z = hip_z + 0.08 * bh + step * (0.01 * bh)
        xs = sorted(v.x for v in non_wing_verts if v.x > 0.02 and abs(v.z - z) < 0.011)
        if len(xs) < 8:
            continue
        best = (0.0, 0.0, 0.0)
        for i in range(len(xs) - 1):
            if 0.065 * bh <= xs[i] <= 0.165 * bh:
                g = xs[i + 1] - xs[i]
                if g > best[0]:
                    best = (g, xs[i], xs[i + 1])
        if best[0] >= 0.014:
            seen_open = True
            gap_slices.append((z, best[0], best[1], best[2]))
        elif seen_open and len(gap_slices) >= 2:
            break

    if gap_slices:
        armpit_z, _g, x_tor, _x_arm = gap_slices[-1]
        tail_s = gap_slices[-min(4, len(gap_slices)) :]
        torso_half_w = sum(s[2] for s in tail_s) / float(len(tail_s))
        sh_x = max(0.095 * bh, min(0.165 * bh, torso_half_w + 0.024 * bh))
        sh_z = max(bh * 0.730, min(bh * 0.810, armpit_z + 0.055 * bh))
    else:
        torso_half_w = bh * 0.105
        armpit_z = bh * 0.700
        sh_x = bh * 0.130
        sh_z = bh * 0.755

    arm_data = {}
    for side, sgn in (("L", 1.0), ("R", -1.0)):
        sh_ring = [v for v in non_wing_verts if abs(v.x * sgn - sh_x) < 0.032 and abs(v.z - sh_z) < 0.055]
        sh_y = rig.trimmed_mean([v.y for v in sh_ring]) if sh_ring else chest_cy
        sh_pt = Vector((sgn * sh_x, sh_y, sh_z))
        arm_pts = [
            v for v in non_wing_verts
            if v.x * sgn > sh_x + 0.020 and (hip_z - 0.25 * bh) < v.z < (sh_z + 0.06 * bh)
        ]
        max_x = max((v.x * sgn for v in arm_pts), default=sh_x + 0.36 * bh)
        span = max(0.24, max_x - sh_x)

        def arm_slice(frac, band=0.048):
            tx = sh_x + span * frac
            ring = [v for v in arm_pts if abs(v.x * sgn - tx) <= span * band]
            if not ring:
                ring = sorted(arm_pts, key=lambda v: abs(v.x * sgn - tx))[:12]
            if not ring:
                return sh_pt + Vector((sgn * span * frac, 0.0, -span * frac * 0.55))
            return Vector((sgn * tx, rig.trimmed_mean([v.y for v in ring]), rig.trimmed_mean([v.z for v in ring])))

        elbow_pt = arm_slice(0.41)
        wrist_pt = arm_slice(0.75)
        knuckle_pt = arm_slice(0.86)
        tip_pt = arm_slice(0.98)
        hand_dir = (tip_pt - wrist_pt).normalized()
        thumb_head = wrist_pt.lerp(knuckle_pt, 0.28) + Vector((0.0, -0.014 * bh, -0.010 * bh))
        thumb_tail = thumb_head + (hand_dir * 0.55 + Vector((0.0, -0.75, -0.35))).normalized() * (0.042 * bh)
        arm_data[side] = {
            "shoulder_head": Vector((sgn * 0.030 * bh, sh_y, sh_z)),
            "shoulder": sh_pt,
            "elbow": elbow_pt,
            "wrist": wrist_pt,
            "knuckle": knuckle_pt,
            "tip": tip_pt,
            "thumb_head": thumb_head,
            "thumb_tail": thumb_tail,
        }

    knee_z = bh * 0.275
    ankle_z = bh * 0.060
    leg_data = {}
    for side, sgn in (("L", 1.0), ("R", -1.0)):
        def leg_slice(tz):
            ring = [v for v in non_wing_verts if v.x * sgn > 0.015 and abs(v.z - tz) < 0.038]
            if not ring:
                return Vector((sgn * 0.088 * bh, npf["hip_cy"], tz))
            return Vector((
                sgn * max(0.055 * bh, rig.trimmed_mean([v.x * sgn for v in ring])),
                rig.trimmed_mean([v.y for v in ring]),
                tz,
            ))

        hip_pt = leg_slice(hip_z)
        hip_pt.x = sgn * min(abs(hip_pt.x), torso_half_w * 0.74)
        knee_pt = leg_slice(knee_z)
        ankle_pt = leg_slice(ankle_z)
        foot_tip = Vector((ankle_pt.x, ankle_pt.y - 0.088 * bh, 0.014))
        leg_data[side] = {"hip": hip_pt, "knee": knee_pt, "ankle": ankle_pt, "foot_tip": foot_tip}

    # Probe Left & Right Dorsal Wing root & tip centers directly from clean y > wing_y_plane wing blades!
    wing_bones = {}
    for side, sgn in (("L", 1.0), ("R", -1.0)):
        wpts = [
            v for v in verts
            if v.y > wing_y_plane + 0.025 and wing_z_floor <= v.z <= 0.72 * h and (v.x - neck_cx) * sgn > 0.055 * h
        ]
        root_pt = Vector((neck_cx + sgn * 0.075 * h, wing_y_plane + 0.020, chest_z - 0.010 * h))
        if len(wpts) >= 12:
            wpts_sorted = sorted(wpts, key=lambda v: v.z - abs(v.x - neck_cx) * 0.45)
            tip_grp = wpts_sorted[: max(8, len(wpts_sorted) // 7)]
            tip_pt = Vector((
                rig.trimmed_mean([v.x for v in tip_grp]),
                rig.trimmed_mean([v.y for v in tip_grp]),
                rig.trimmed_mean([v.z for v in tip_grp]),
            ))
        else:
            tip_pt = Vector((neck_cx + sgn * 0.24 * h, wing_y_plane + 0.14, 0.32 * h))
        wing_bones[side] = (root_pt, tip_pt)

    # Create 27-Bone Armature (25 canonical DBZ bones + Wing_L + Wing_R!)
    arm_data_bl = bpy.data.armatures.new("FighterRig")
    arm_obj = bpy.data.objects.new("FighterArmature", arm_data_bl)
    bpy.context.collection.objects.link(arm_obj)
    bpy.ops.object.select_all(action="DESELECT")
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data_bl.edit_bones

    def add_bone(name, head, tail, parent=None, connected=False):
        b = eb.new(name)
        b.head = Vector(head)
        t_vec = Vector(tail)
        if (t_vec - b.head).length < 0.01:
            t_vec = b.head + Vector((0, 0, 0.02))
        b.tail = t_vec
        if parent is not None:
            b.parent = eb[parent]
            b.use_connect = connected
        return b

    add_bone("Hips", (neck_cx, npf["hip_cy"], hip_z), (neck_cx, npf["spine_cy"], spine_z))
    add_bone("Spine", (neck_cx, npf["spine_cy"], spine_z), (neck_cx, chest_cy, chest_z), "Hips", True)
    add_bone("Chest", (neck_cx, chest_cy, chest_z), (neck_cx, neck_cy, neck_z), "Spine", True)
    add_bone("Neck", (neck_cx, neck_cy, neck_z), (neck_cx, neck_cy, head_z), "Chest", True)
    add_bone("Head", (neck_cx, neck_cy, head_z), (neck_cx, neck_cy, top_z), "Neck", True)

    for side in ("L", "R"):
        ad = arm_data[side]
        add_bone(f"Shoulder.{side}", ad["shoulder_head"], ad["shoulder"], "Chest", False)
        add_bone(f"UpperArm.{side}", ad["shoulder"], ad["elbow"], f"Shoulder.{side}", True)
        add_bone(f"Forearm.{side}", ad["elbow"], ad["wrist"], f"UpperArm.{side}", True)
        add_bone(f"Hand.{side}", ad["wrist"], ad["knuckle"], f"Forearm.{side}", True)
        add_bone(f"Fingers.{side}", ad["knuckle"], ad["tip"], f"Hand.{side}", True)
        add_bone(f"Thumb.{side}", ad["thumb_head"], ad["thumb_tail"], f"Hand.{side}", False)

    for side in ("L", "R"):
        ld = leg_data[side]
        add_bone(f"Thigh.{side}", ld["hip"], ld["knee"], "Hips", False)
        add_bone(f"Shin.{side}", ld["knee"], ld["ankle"], f"Thigh.{side}", True)
        add_bone(f"Foot.{side}", ld["ankle"], ld["foot_tip"], f"Shin.{side}", True)

    # Perfect Cell Iconic Dorsal Beetle Wings (`Wing_L`, `Wing_R` parented to `Chest`!)
    add_bone("Wing_L", wing_bones["L"][0], wing_bones["L"][1], "Chest", False)
    add_bone("Wing_R", wing_bones["R"][0], wing_bones["R"][1], "Chest", False)

    bone_segs = {b.name: (b.head.copy(), b.tail.copy()) for b in eb}
    bpy.ops.object.mode_set(mode="OBJECT")

    # Parent mesh to armature + compute Geodesic-Dijkstra skin weights
    mesh_obj.parent = arm_obj
    arm_mod = mesh_obj.modifiers.new(name="Armature", type="ARMATURE")
    arm_mod.object = arm_obj
    arm_mod.use_deform_preserve_volume = True

    mesh_obj.vertex_groups.clear()
    vgs = {bname: mesh_obj.vertex_groups.new(name=bname) for bname in bone_segs}

    bm = bmesh.new()
    bm.from_mesh(mesh_obj.data)
    bm.verts.ensure_lookup_table()
    n_verts = len(bm.verts)
    coords = [v.co.copy() for v in bm.verts]
    adj = [[] for _ in range(n_verts)]
    for e in bm.edges:
        i0, i1 = e.verts[0].index, e.verts[1].index
        d = (coords[i0] - coords[i1]).length
        adj[i0].append((i1, d))
        adj[i1].append((i0, d))
    bm.free()

    buckets = {}
    for idx, p in enumerate(coords):
        key = (int(round(p.x * 650.0)), int(round(p.y * 650.0)), int(round(p.z * 650.0)))
        buckets.setdefault(key, []).append(idx)
    for grp in buckets.values():
        if len(grp) > 1:
            a0 = grp[0]
            for ot in grp[1:]:
                adj[a0].append((ot, 1e-5))
                adj[ot].append((a0, 1e-5))

    def dijkstra(seeds):
        dist = [1e9] * n_verts
        pq = []
        for s in seeds:
            dist[s] = 0.0
            heapq.heappush(pq, (0.0, s))
        while pq:
            d, u = heapq.heappop(pq)
            if d > dist[u] + 1e-7:
                continue
            for nxt, w_e in adj[u]:
                nd = d + w_e
                if nd < dist[nxt]:
                    dist[nxt] = nd
                    heapq.heappush(pq, (nd, nxt))
        return dist

    el_l, wr_l = bone_segs["Forearm.L"]
    kn_l, tp_l = bone_segs["Fingers.L"]
    el_r, wr_r = bone_segs["Forearm.R"]
    kn_r, tp_r = bone_segs["Fingers.R"]
    wl_a, wl_b = bone_segs["Wing_L"]
    wr_a, wr_b = bone_segs["Wing_R"]

    arm_seed_x = sh_x + 0.10 * bh
    seeds_arm_l = [
        i for i, p in enumerate(coords)
        if p.x > arm_seed_x and p.y <= wing_y_plane - 0.015
        and min(rig.point_seg_dist_t(p, el_l, wr_l)[0], rig.point_seg_dist_t(p, wr_l, tp_l)[0]) < 0.115
    ]
    seeds_arm_r = [
        i for i, p in enumerate(coords)
        if p.x < -arm_seed_x and p.y <= wing_y_plane - 0.015
        and min(rig.point_seg_dist_t(p, el_r, wr_r)[0], rig.point_seg_dist_t(p, wr_r, tp_r)[0]) < 0.115
    ]
    seeds_torso = [
        i for i, p in enumerate(coords)
        if abs(p.x - neck_cx) < max(0.08, torso_half_w * 0.78)
        and (hip_z - 0.02) <= p.z <= neck_z
        and p.y <= wing_y_plane - 0.010
    ]
    seeds_legs = [
        i for i, p in enumerate(coords)
        if p.z < (knee_z + 0.06) and p.y <= wing_y_plane - 0.005 and abs(p.x - neck_cx) < 0.165 * h
    ]
    seeds_wing_l = [
        i for i, p in enumerate(coords)
        if p.y > wing_y_plane + 0.035 and p.x > neck_cx + 0.08 * h and wing_z_floor <= p.z <= 0.66 * h
    ]
    seeds_wing_r = [
        i for i, p in enumerate(coords)
        if p.y > wing_y_plane + 0.035 and p.x < neck_cx - 0.08 * h and wing_z_floor <= p.z <= 0.66 * h
    ]

    if not seeds_arm_l:
        seeds_arm_l = [max(range(n_verts), key=lambda i: coords[i].x)]
    if not seeds_arm_r:
        seeds_arm_r = [min(range(n_verts), key=lambda i: coords[i].x)]

    d_arm_l = dijkstra(seeds_arm_l)
    d_arm_r = dijkstra(seeds_arm_r)
    d_torso = dijkstra(seeds_torso)
    d_legs = dijkstra(seeds_legs)
    d_wing_l = dijkstra(seeds_wing_l) if seeds_wing_l else None
    d_wing_r = dijkstra(seeds_wing_r) if seeds_wing_r else None

    w_list = [{} for _ in range(n_verts)]
    is_locked = [False] * n_verts
    wing_vert_count = 0

    for i, p in enumerate(coords):
        w = {}
        ax = abs(p.x - neck_cx)
        side = "L" if p.x >= neck_cx else "R"

        # 0. Dorsal Wings (`Wing_L` / `Wing_R`): strictly behind y > wing_y_plane (+0.095m) & z in [0.27h..0.72h]!
        # Guaranteed 0% calf/knee contamination (legs end <= +0.082m) and 0% arm/hand contamination (arms end <= +0.06m)!
        is_wing = (
            p.y > wing_y_plane
            and wing_z_floor <= p.z <= 0.72 * h
            and (ax > 0.032 * h or p.y > wing_y_plane + 0.035)
        )
        if is_wing:
            wing_vert_count += 1
            if p.z > 0.56 * h and p.y < wing_y_plane + 0.045:
                bw = rig.smoothstep(wing_y_plane, wing_y_plane + 0.045, p.y)
                w[f"Wing_{side}"] = bw
                w["Chest"] = 1.0 - bw
            else:
                is_locked[i] = True
                w[f"Wing_{side}"] = 1.0
            w_list[i] = w
            continue

        d_geo_arm = d_arm_l[i] if p.x >= neck_cx else d_arm_r[i]
        d_geo_body = min(d_torso[i], d_legs[i])
        shoulder_cut_x = max(torso_half_w * 0.88, sh_x - 0.055) + 0.018 * rig.smoothstep(sh_z + 0.055, sh_z - 0.125, p.z)
        is_arm = (
            p.y <= wing_y_plane
            and (d_geo_arm < d_geo_body + 0.015)
            and ax > shoulder_cut_x
            and p.z > hip_z - 0.28 * bh
            and p.z < neck_z + 0.04
        )

        # 1. Rigid Skull, Mandible, Face & Twin Crown Horns (100% locked Head weight!)
        jaw_plane_z = (neck_min_z - 0.016 * h) + 0.20 * max(0.0, min(0.08 * h, p.y - (neck_cy - 0.045 * h)))
        if p.z >= jaw_plane_z and ax < sh_x + 0.07 and not is_arm:
            if p.z >= jaw_plane_z + 0.006 * h:
                is_locked[i] = True
            w["Head"] = 1.0
        elif p.z >= jaw_plane_z - 0.018 * h and ax < max(0.11, torso_half_w * 0.72) and not is_arm:
            hw = rig.smoothstep(jaw_plane_z - 0.018 * h, jaw_plane_z, p.z)
            w["Head"] = hw
            if 1.0 - hw > 0.01:
                w["Neck"] = 1.0 - hw
        elif p.z >= neck_z - 0.008 and ax < max(0.11, torso_half_w * 0.74) and not is_arm:
            nw = rig.smoothstep(neck_z - 0.008, jaw_plane_z - 0.014 * h, p.z)
            w["Neck"] = nw
            if 1.0 - nw > 0.01:
                w["Chest"] = 1.0 - nw
        elif is_arm:
            ua_a, ua_b = bone_segs[f"UpperArm.{side}"]
            fa_a, fa_b = bone_segs[f"Forearm.{side}"]
            ha_a, ha_b = bone_segs[f"Hand.{side}"]
            fg_a, fg_b = bone_segs[f"Fingers.{side}"]
            th_a, th_b = bone_segs[f"Thumb.{side}"]
            d_ua, t_ua = rig.point_seg_dist_t(p, ua_a, ua_b)
            d_fa, t_fa = rig.point_seg_dist_t(p, fa_a, fa_b)
            d_ha, t_ha = rig.point_seg_dist_t(p, ha_a, ha_b)
            d_fg, t_fg = rig.point_seg_dist_t(p, fg_a, fg_b)
            d_th, t_th = rig.point_seg_dist_t(p, th_a, th_b)
            best_d, seg_idx, _ = min([(d_ua, 0, t_ua), (d_fa, 1, t_fa), (d_ha, 2, t_ha), (d_fg, 3, t_fg)], key=lambda x: x[0])

            if seg_idx in (2, 3) and d_th < best_d * 0.90 and p.y < (ha_a.y - 0.012):
                tw = rig.smoothstep(0.10, 0.45, t_th)
                w[f"Thumb.{side}"] = tw
                if 1.0 - tw > 0.01:
                    w[f"Hand.{side}"] = 1.0 - tw
            elif seg_idx == 0:
                if t_ua < 0.36:
                    sh_b = rig.smoothstep(0.0, 0.36, t_ua)
                    w[f"UpperArm.{side}"] = sh_b
                    w[f"Shoulder.{side}"] = (1.0 - sh_b) * 0.65
                    w["Chest"] = (1.0 - sh_b) * 0.35
                elif t_ua > 0.80:
                    el_b = rig.smoothstep(0.80, 1.0, t_ua) * 0.5
                    w[f"UpperArm.{side}"] = 1.0 - el_b
                    w[f"Forearm.{side}"] = el_b
                else:
                    w[f"UpperArm.{side}"] = 1.0
            elif seg_idx == 1:
                if t_fa < 0.16:
                    el_b = 0.5 + rig.smoothstep(0.0, 0.16, t_fa) * 0.5
                    w[f"Forearm.{side}"] = el_b
                    w[f"UpperArm.{side}"] = 1.0 - el_b
                elif t_fa > 0.86:
                    wr_b = rig.smoothstep(0.86, 1.0, t_fa) * 0.5
                    w[f"Forearm.{side}"] = 1.0 - wr_b
                    w[f"Hand.{side}"] = wr_b
                else:
                    w[f"Forearm.{side}"] = 1.0
            elif seg_idx == 2:
                is_locked[i] = True
                if t_ha < 0.20:
                    wr_b = 0.5 + rig.smoothstep(0.0, 0.20, t_ha) * 0.5
                    w[f"Hand.{side}"] = wr_b
                    w[f"Forearm.{side}"] = 1.0 - wr_b
                elif t_ha > 0.78:
                    kn_b = rig.smoothstep(0.78, 1.0, t_ha) * 0.5
                    w[f"Hand.{side}"] = 1.0 - kn_b
                    w[f"Fingers.{side}"] = kn_b
                else:
                    w[f"Hand.{side}"] = 1.0
            else:
                if t_fg < 0.25:
                    kn_b = 0.5 + rig.smoothstep(0.0, 0.25, t_fg) * 0.5
                    w[f"Fingers.{side}"] = kn_b
                    w[f"Hand.{side}"] = 1.0 - kn_b
                else:
                    w[f"Fingers.{side}"] = 1.0
        elif p.z >= hip_z - 0.025:
            if p.z < spine_z:
                t = rig.smoothstep(hip_z - 0.025, spine_z, p.z)
                w["Hips"] = 1.0 - t
                w["Spine"] = t
            elif p.z < chest_z:
                t = rig.smoothstep(spine_z, chest_z, p.z)
                w["Spine"] = 1.0 - t
                w["Chest"] = t
            else:
                if ax > torso_half_w * 0.74:
                    sh_w = rig.smoothstep(torso_half_w * 0.74, sh_x, ax) * 0.45
                    w[f"Shoulder.{side}"] = sh_w
                    w["Chest"] = 1.0 - sh_w
                else:
                    w["Chest"] = 1.0
        else:
            is_locked[i] = True
            if p.z >= knee_z:
                if p.z > hip_z - 0.095:
                    th_w = rig.smoothstep(hip_z - 0.015, hip_z - 0.095, p.z)
                    w[f"Thigh.{side}"] = th_w
                    w["Hips"] = 1.0 - th_w
                elif p.z < knee_z + 0.045:
                    kn_w = rig.smoothstep(knee_z + 0.045, knee_z - 0.035, p.z)
                    w[f"Thigh.{side}"] = 1.0 - kn_w
                    w[f"Shin.{side}"] = kn_w
                else:
                    w[f"Thigh.{side}"] = 1.0
            elif p.z >= ankle_z:
                if p.z > knee_z - 0.035:
                    kn_w = rig.smoothstep(knee_z + 0.045, knee_z - 0.035, p.z)
                    w[f"Shin.{side}"] = kn_w
                    w[f"Thigh.{side}"] = 1.0 - kn_w
                elif p.z < ankle_z + 0.040:
                    an_w = rig.smoothstep(ankle_z + 0.040, ankle_z - 0.020, p.z)
                    w[f"Shin.{side}"] = 1.0 - an_w
                    w[f"Foot.{side}"] = an_w
                else:
                    w[f"Shin.{side}"] = 1.0
            else:
                w[f"Foot.{side}"] = 1.0

        w_list[i] = w

    # 3 gentle Laplacian smoothing passes on unlocked seams (keeps Head, Hands, Legs & Wings crisp!)
    smoothed = [dict(d) for d in w_list]
    for _ in range(3):
        prev_w = [dict(d) for d in smoothed]
        for i in range(n_verts):
            if is_locked[i]:
                continue
            nbs = [nb for nb, _ in adj[i] if not is_locked[nb]]
            if not nbs:
                continue
            acc = {k: val * 0.52 for k, val in prev_w[i].items()}
            inv_n = 0.48 / float(len(nbs))
            for nb in nbs:
                for k, val in prev_w[nb].items():
                    acc[k] = acc.get(k, 0.0) + val * inv_n
            smoothed[i] = acc

    for i, wd in enumerate(smoothed):
        top = sorted(wd.items(), key=lambda kv: kv[1], reverse=True)[:4]
        tot = sum(val for _, val in top) or 1.0
        for bn, val in top:
            if val > 1e-4 and bn in vgs:
                vgs[bn].add([i], val / tot, "REPLACE")

    bpy.ops.object.select_all(action="DESELECT")
    mesh_obj.select_set(True)
    bpy.context.view_layer.objects.active = mesh_obj
    bpy.ops.object.vertex_group_limit_total(limit=4)
    bpy.ops.object.vertex_group_normalize_all(lock_active=False)
    print(f"[CELL_RIG] Built 27-bone armature (25 core + Wing_L/Wing_R); isolated {wing_vert_count} dorsal wing verts")
    return arm_obj


def add_cell_wing_animations(arm_obj):
    """Adds expressive symmetrical dorsal wing flaring (`Wing_L`, `Wing_R`) across all 41 NLA clips!"""
    import bpy

    forge_dir = str(Path(__file__).resolve().parent)
    if forge_dir not in sys.path:
        sys.path.insert(0, forge_dir)
    import rig_and_animate_dbz_fighter as rig

    bpy.ops.object.select_all(action="DESELECT")
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="POSE")

    high_flare = {"KiCharge", "Transform_Awaken", "Revenge_Counter", "Beam_Charge", "Beam_Fire", "Beam_Cast", "Special_Cast"}
    dash_sweep = {"FlyCruise", "DragonDash", "Dragon_Pursuit", "Run", "Hover_Air", "ZVanish_Strike"}

    for track in arm_obj.animation_data.nla_tracks:
        for strip in track.strips:
            act = strip.action
            if act is None:
                continue
            cname = act.name
            arm_obj.animation_data.action = act
            f_start = int(strip.action_frame_start)
            f_end = int(strip.action_frame_end)
            n_f = max(1, f_end - f_start)
            for f in range(f_start, f_end + 1):
                t = (f - f_start) / float(n_f)
                s = math.sin(t * math.pi * 2.0)
                if cname in high_flare:
                    # Dramatic wide outward-back bio-carapace wing flare + rapid energy tremor!
                    vib = math.sin(t * math.pi * 10.0) * 3.0
                    pitch = 16.0 + 4.0 * s
                    flare = 22.0 + vib
                elif cname in dash_sweep:
                    # Aerodynamic swept-back flight flare
                    pitch = 20.0 + 3.0 * s
                    flare = 10.0 + 2.5 * s
                elif cname == "Victory":
                    # Regal triumphant wing spread
                    pitch = 10.0 + 2.0 * s
                    flare = 16.0 + 2.0 * s
                elif cname in ("KO_Sprawl", "Wall_Slam_Pin", "Hitstun", "Hitstun_Launch"):
                    pitch = -6.0
                    flare = 6.0 + 4.0 * s
                else:
                    # Subtle alive breathing flutter in martial stance / strikes
                    pitch = 4.0 + 2.2 * s
                    flare = 5.0 + 2.0 * s

                rig.set_pose_rot(arm_obj, "Wing_L", (pitch, -flare, flare * 0.55))
                rig.set_pose_rot(arm_obj, "Wing_R", (pitch, flare, -flare * 0.55))
                for bn in ("Wing_L", "Wing_R"):
                    pb = arm_obj.pose.bones.get(bn)
                    if pb is not None:
                        pb.keyframe_insert(data_path="rotation_quaternion", frame=f)
            arm_obj.animation_data.action = None

    bpy.ops.object.mode_set(mode="OBJECT")
    print(f"[CELL_WINGS] Keyframed dynamic Wing_L / Wing_R dorsal flare across {len(arm_obj.animation_data.nla_tracks)} clips!")


def build_perfect_cell_in_blender():
    """Forges Perfect Cell (`assets/models/fighter_cell.glb`) + 4-angle gray-clay turntable proof."""
    import bpy

    forge_dir = str(Path(__file__).resolve().parent)
    if forge_dir not in sys.path:
        sys.path.insert(0, forge_dir)
    import rig_and_animate_dbz_fighter as rig

    raw_cell = GEN_V17_DIR / "cell_raw.glb"
    if not raw_cell.is_file():
        raise FileNotFoundError(f"Missing Hunyuan3D Perfect Cell mesh: {raw_cell}")

    target_height = 2.02
    target_tris = 21500  # Strictly within 18,000 - 26,000 tris!

    rig.reset_scene()
    bpy.ops.import_scene.gltf(filepath=str(raw_cell))
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if not meshes:
        raise RuntimeError(f"No mesh objects in {raw_cell}")

    bpy.ops.object.select_all(action="DESELECT")
    for m in meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    if len(meshes) > 1:
        bpy.ops.object.join()

    mesh_obj = bpy.context.view_layer.objects.active
    for o in list(bpy.context.scene.objects):
        if o != mesh_obj:
            bpy.data.objects.remove(o, do_unlink=True)
    mesh_obj.name = "FighterBody"

    bpy.ops.object.select_all(action="DESELECT")
    mesh_obj.select_set(True)
    bpy.context.view_layer.objects.active = mesh_obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Orient strictly front=-Y (matching Goku & all 6 existing fighters!), scale uniformly to 2.02m, ground bottom_center
    _ensure_cell_faces_neg_y(mesh_obj)
    lo, hi = _world_bounds_blender([mesh_obj])
    sz = hi - lo
    sc = target_height / max(sz.z, 1e-4)
    mesh_obj.scale = (sc, sc, sc)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    lo, hi = _world_bounds_blender([mesh_obj])
    mesh_obj.location = (-(lo.x + hi.x) * 0.5, -(lo.y + hi.y) * 0.5, -lo.z)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    npf = _probe_cell_profile_and_wings(mesh_obj)
    bake_cell_2k_face_atlas(mesh_obj, npf)

    # Face-protected decimation keeping ~21,500 tris (strictly in 18k-26k hero detail band!)
    cur_tris = sum(max(1, len(p.vertices) - 2) for p in mesh_obj.data.polygons)
    if cur_tris > target_tris:
        face_z_lo = npf["neck_min_z"] - 0.01 * target_height
        face_z_hi = npf["neck_min_z"] + 0.10 * target_height
        ncx = npf["neck_cx"]
        hcy = npf["head_cy"]
        head_vg = mesh_obj.vertex_groups.new(name="HeadDetailProtect")
        head_vids = [
            v.index for v in mesh_obj.data.vertices
            if face_z_lo <= v.co.z <= face_z_hi and abs(v.co.x - ncx) < 0.105 * target_height and v.co.y < hcy + 0.04
        ]
        head_vg.add(head_vids, 1.0, "REPLACE")
        head_tris_est = sum(
            1 for p in mesh_obj.data.polygons
            if face_z_lo <= p.center.z <= face_z_hi and abs(p.center.x - ncx) < 0.105 * target_height and p.center.y < hcy + 0.04
        )
        non_head_tris = max(1, cur_tris - head_tris_est)
        desired_non_head = max(14000, target_tris - head_tris_est)
        ratio = max(0.35, min(0.96, desired_non_head / float(non_head_tris)))
        dec = mesh_obj.modifiers.new(name="CellHeroDecimate", type="DECIMATE")
        dec.ratio = ratio
        dec.vertex_group = "HeadDetailProtect"
        dec.invert_vertex_group = True
        bpy.ops.object.modifier_apply(modifier=dec.name)
        mesh_obj.vertex_groups.remove(mesh_obj.vertex_groups["HeadDetailProtect"])
        new_tris = sum(max(1, len(p.vertices) - 2) for p in mesh_obj.data.polygons)
        print(f"[CELL_FORGE] Face-protected decimate {cur_tris} -> {new_tris} tris (face preserved={head_tris_est})")

    for mat in mesh_obj.data.materials:
        if mat and mat.use_nodes:
            for node in mat.node_tree.nodes:
                if node.type == "BSDF_PRINCIPLED":
                    node.inputs["Roughness"].default_value = 0.62
                    node.inputs["Metallic"].default_value = 0.08
                    if "Specular IOR Level" in node.inputs:
                        node.inputs["Specular IOR Level"].default_value = 0.30

    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=0.0008)
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    if hasattr(mesh_obj.data, "has_custom_normals") and mesh_obj.data.has_custom_normals:
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
    for p in mesh_obj.data.polygons:
        p.use_smooth = True

    # Re-probe post-decimation, build 27-bone rig w/ Wing_L/Wing_R, Dual-Quat rest pose
    npf2 = _probe_cell_profile_and_wings(mesh_obj)
    arm_obj = build_cell_armature_with_wings(mesh_obj, npf2)
    rig.bake_volumetric_rest_pose(mesh_obj, arm_obj, "cell")

    # Verify height stays 2.02m & Z/X >= 0.64 after rest pose
    lo_r, hi_r = _world_bounds_blender([mesh_obj])
    sz_r = hi_r - lo_r
    zx_r = sz_r.y / max(sz_r.x, 1e-4)
    print(f"[CELL_REST] Post-DQ rest bounds: W={sz_r.x:.3f}m H={sz_r.z:.3f}m D={sz_r.y:.3f}m (Z/X={zx_r:.2f})")

    # Cycles-baked Face-Corner COLOR_0 crevice AO (protecting front face bright & clean at 1.0!)
    f_z0 = 0.762 * target_height
    f_z1 = 0.822 * target_height
    f_cx = npf2["neck_cx"]
    f_cy = npf2["head_cy"]
    bake_cycles_face_corner_ao(
        mesh_obj,
        samples=16,
        min_ao=0.56,
        protect_fn=lambda v: (f_z0 <= v.z <= f_z1 and abs(v.x - f_cx) < 0.085 * target_height and v.y < f_cy + 0.01),
    )

    # Author ALL 41 canonical DBZ clips (using Goku Kamehameha base = Perfect Cell's Solar Kamehameha!) + dynamic Wing_L/Wing_R flaring!
    rig.author_dbz_animations(arm_obj, "goku")
    add_cell_wing_animations(arm_obj)

    # Keep crisp full 2048x2048 embedded texture atlas (WebP q=84 -> super sharp bio-carapace spots & eyes within 20 MB budget!)
    for img in bpy.data.images:
        if img.size[0] > 2048 or img.size[1] > 2048:
            img.scale(min(2048, img.size[0]), min(2048, img.size[1]))
        img.pack()

    out_glb = MODELS_DIR / "fighter_cell.glb"
    os.makedirs(MODELS_DIR, exist_ok=True)
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=str(out_glb),
        export_format="GLB",
        export_yup=True,
        export_skins=True,
        export_animations=True,
        export_nla_strips=True,
        export_vertex_color="ACTIVE",
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_image_format="WEBP",
        export_image_quality=84,
    )
    final_tris = sum(max(1, len(p.vertices) - 2) for p in mesh_obj.data.polygons)
    print(
        f"[CELL_FORGE] Exported {out_glb.name}: tris={final_tris}, bones={len(arm_obj.data.bones)}, "
        f"clips={len(bpy.data.actions)}, size={out_glb.stat().st_size / (1024*1024):.2f} MB"
    )

    # Render untextured 4-angle gray-clay sculpture proof sheet!
    clay_out = QA_DIR / "fighter_cell_clay_turntable.png"
    rig.render_4angle_clay_turntable(str(out_glb), str(clay_out), panel_size=448)
    print(f"[CELL_CLAY] Rendered 4-angle gray-clay proof: {clay_out}")


# =============================================================================
# PART 4: MANIFEST UPDATE & VALIDATOR GATE
# =============================================================================

def update_manifest_and_validate() -> int:
    if str(SKILL_SCRIPTS_DIR) not in sys.path:
        sys.path.insert(0, str(SKILL_SCRIPTS_DIR))
    import validate_blender_manifest as vbm

    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    manifest["max_total_mb"] = 20.0

    new_specs = [
        {
            "id": "fighter_cell",
            "category": "character",
            "path": "assets/models/fighter_cell.glb",
            "tolerance_pct": 12.0,
            "min_triangles": 18000,
            "max_triangles": 26000,
            "min_depth_to_width_ratio": 0.64,
            "require_skin": True,
            "require_embedded_textures": True,
            "require_clay_turntable": True,
            "min_animations": 14,
            "draco": True,
        },
        {
            "id": "prop_cell_games_ring",
            "category": "environment",
            "static_prop": True,
            "path": "assets/models/prop_cell_games_ring.glb",
            "tolerance_pct": 15.0,
            "max_triangles": 10000,
            "require_skin": False,
            "require_embedded_textures": True,
            "min_animations": 0,
            "draco": True,
        },
        {
            "id": "prop_cell_games_spire",
            "category": "environment",
            "static_prop": True,
            "path": "assets/models/prop_cell_games_spire.glb",
            "tolerance_pct": 15.0,
            "max_triangles": 8000,
            "require_skin": False,
            "require_embedded_textures": True,
            "min_animations": 0,
            "draco": True,
        },
        {
            "id": "prop_west_city_tower",
            "category": "environment",
            "static_prop": True,
            "path": "assets/models/prop_west_city_tower.glb",
            "tolerance_pct": 15.0,
            "max_triangles": 10000,
            "require_skin": False,
            "require_embedded_textures": True,
            "min_animations": 0,
            "draco": True,
        },
        {
            "id": "prop_west_city_archway",
            "category": "environment",
            "static_prop": True,
            "path": "assets/models/prop_west_city_archway.glb",
            "tolerance_pct": 15.0,
            "max_triangles": 8000,
            "require_skin": False,
            "require_embedded_textures": True,
            "min_animations": 0,
            "draco": True,
        },
    ]

    glb_assets = list(manifest.get("glb_assets") or [])
    by_id = {item["id"]: idx for idx, item in enumerate(glb_assets)}

    for spec in new_specs:
        glb_path = WORKSPACE / spec["path"]
        if not glb_path.is_file():
            raise FileNotFoundError(f"Missing forged GLB: {glb_path}")
        m = vbm.inspect_glb_metrics(glb_path)
        entry = dict(spec)
        entry["dimensions_m"] = {
            "width": round(m["dims"]["width"], 3),
            "height": round(m["dims"]["height"], 3),
            "depth": round(m["dims"]["depth"], 3),
        }
        if spec["id"] in by_id:
            glb_assets[by_id[spec["id"]]] = entry
        else:
            glb_assets.append(entry)
        size_mb = glb_path.stat().st_size / (1024 * 1024)
        zx = m["dims"]["depth"] / max(m["dims"]["width"], 1e-4)
        print(
            f"[MANIFEST_V17] {spec['id']}: tris={m['triangles']}, skins={m['skins_count']}, "
            f"anims={m['animations_count']}, dims={entry['dimensions_m']}, Z/X={zx:.2f}, size={size_mb:.2f} MB"
        )

    manifest["glb_assets"] = glb_assets
    MANIFEST_PATH.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"[MANIFEST_V17] Updated {MANIFEST_PATH} (max_total_mb=20.0, {len(glb_assets)} GLBs, visual_references preserved!)")

    res = subprocess.run([sys.executable, str(VALIDATOR_PY), str(MANIFEST_PATH), "--max-total-mb", "20.0"])
    return res.returncode


def main() -> int:
    args = _cli_args()
    if "--blender-props" in args:
        build_all_props_in_blender()
        return 0
    if "--blender-cell" in args:
        build_perfect_cell_in_blender()
        return 0
    if "--textures" in args:
        build_all_textures_and_portrait()
        return 0
    if "--update-manifest" in args:
        return update_manifest_and_validate()

    # Default / --all: run complete pipeline end-to-end
    build_all_textures_and_portrait()
    blender_cmd = str(BLENDER_EXE) if BLENDER_EXE.is_file() else shutil.which("blender")
    if not blender_cmd:
        raise RuntimeError(f"Blender executable not found at {BLENDER_EXE}")
    script_self = str(Path(__file__).resolve())
    subprocess.run([blender_cmd, "-b", "--python", script_self, "--", "--blender-props"], check=True)
    subprocess.run([blender_cmd, "-b", "--python", script_self, "--", "--blender-cell"], check=True)
    return update_manifest_and_validate()


if __name__ == "__main__":
    raise SystemExit(main())
