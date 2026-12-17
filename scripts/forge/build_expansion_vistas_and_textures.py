#!/usr/bin/env python3
"""Generates expansion stage 2.5D sky domes, 360-degree seamless-X alpha-cutout horizon
panoramas (albedo + normal), and seamless 1024x1024 PBR texture sets (albedo, normal,
roughness, ao, orm) for:
  - Dying Volcanic Namek (sky_dying_namek, dying_namek_horizon_*, volcanic_basalt_*)
  - World Tournament Ring (sky_tournament, tournament_horizon_*, tournament_tile_*)
  - Hyperbolic Time Chamber (sky_time_chamber, time_chamber_horizon_*, chamber_marble_*)
"""
from __future__ import annotations

import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy.ndimage import distance_transform_edt, gaussian_filter

WORKSPACE = Path(__file__).resolve().parents[2]
VISTAS_DIR = WORKSPACE / "assets" / "vistas"
TEX_DIR = WORKSPACE / "assets" / "textures"


def derive_normal(height: np.ndarray, strength: float = 2.4, wrap_x: bool = True, wrap_y: bool = False) -> np.ndarray:
    """Sobel normal map from normalized [0..1] height/luminance field."""
    px_mode = "wrap" if wrap_x else "edge"
    py_mode = "wrap" if wrap_y else "edge"
    p = np.pad(height.astype(np.float32), ((1, 1), (0, 0)), mode=py_mode)
    p = np.pad(p, ((0, 0), (1, 1)), mode=px_mode)
    dx = (p[:-2, 2:] + 2.0 * p[1:-1, 2:] + p[2:, 2:]) - (p[:-2, :-2] + 2.0 * p[1:-1, :-2] + p[2:, :-2])
    dy = (p[2:, :-2] + 2.0 * p[2:, 1:-1] + p[2:, 2:]) - (p[:-2, :-2] + 2.0 * p[:-2, 1:-1] + p[:-2, 2:])
    nx, ny, nz = -dx * strength, -dy * strength, np.ones_like(dx)
    inv = 1.0 / np.maximum(np.sqrt(nx * nx + ny * ny + nz * nz), 1e-6)
    nrm = np.stack([nx * inv * 0.5 + 0.5, ny * inv * 0.5 + 0.5, nz * inv * 0.5 + 0.5], axis=-1)
    return np.clip(nrm * 255.0, 0, 255).astype(np.uint8)


def periodic_fbm(h: int, w: int, octaves: list[tuple[int, int, float]], seed: int = 1) -> np.ndarray:
    """100% seamless tileable 2D value-noise fBm via FFT/periodic cosine grid."""
    rng = np.random.default_rng(seed)
    yy = np.linspace(0.0, 2.0 * math.pi, h, endpoint=False, dtype=np.float32)[:, None]
    xx = np.linspace(0.0, 2.0 * math.pi, w, endpoint=False, dtype=np.float32)[None, :]
    acc = np.zeros((h, w), dtype=np.float32)
    amp_sum = 0.0
    for fx, fy, amp in octaves:
        for _ in range(3):
            kx = int(rng.integers(max(1, fx // 2), fx + 1))
            ky = int(rng.integers(max(1, fy // 2), fy + 1))
            ph1 = float(rng.uniform(0, 2 * math.pi))
            ph2 = float(rng.uniform(0, 2 * math.pi))
            sgn = 1.0 if rng.random() > 0.5 else -1.0
            acc += (np.sin(kx * xx + sgn * ky * yy + ph1) * np.cos(ky * yy - sgn * kx * xx * 0.5 + ph2)) * amp
            amp_sum += amp
    acc /= max(amp_sum, 1e-5)
    mn, mx = float(acc.min()), float(acc.max())
    return (acc - mn) / max(mx - mn, 1e-5)


def seamless_wrap_x_rgba(rgba: np.ndarray, band: int = 28) -> np.ndarray:
    out = rgba.astype(np.float32).copy()
    w = out.shape[1]
    left = out[:, :band, :].copy()
    right = out[:, w - band:, :].copy()
    t = np.linspace(0.0, 1.0, band, dtype=np.float32)[None, :, None]
    fade_l = 0.5 + 0.5 * t
    fade_r = 1.0 - 0.5 * t
    out[:, :band, :] = left * fade_l + right[:, ::-1, :] * (1.0 - fade_l)
    out[:, w - band:, :] = right * fade_r + left[:, ::-1, :] * (1.0 - fade_r)
    return np.clip(out, 0, 255).astype(np.uint8)


def dilate_transparent_rgb(rgba: np.ndarray) -> np.ndarray:
    out = rgba.copy()
    out[out[:, :, 3] < 140, 3] = 0
    valid = out[:, :, 3] >= 140
    if np.any(valid) and np.any(~valid):
        _, inds = distance_transform_edt(~valid, return_indices=True)
        trans = ~valid
        out[trans, 0] = out[inds[0][trans], inds[1][trans], 0]
        out[trans, 1] = out[inds[0][trans], inds[1][trans], 1]
        out[trans, 2] = out[inds[0][trans], inds[1][trans], 2]
    return out


# ---------------------------------------------------------------------------
# 1. Sky Domes (2048x1024 seamless-X)
# ---------------------------------------------------------------------------
def build_sky_dome(out_path: Path, zone_id: str) -> None:
    W, H = 2048, 1024
    u = np.linspace(0.0, 2.0 * math.pi, W, endpoint=False, dtype=np.float32)
    v = np.linspace(0.0, 1.0, H, dtype=np.float32)
    uu = u[None, :]
    vv = v[:, None]

    if zone_id == "dying_namek":
        stops_v = np.array([0.00, 0.16, 0.34, 0.47, 0.52, 0.65, 1.00], dtype=np.float32)
        stops_c = np.array([
            [24, 14, 28],     # Deep ash-storm zenith
            [64, 24, 34],     # Volcanic crimson cloud cover
            [138, 42, 28],    # Fiery eruption mid-sky
            [236, 102, 34],   # Molten orange-red horizon glow
            [178, 52, 20],    # Lava haze skirt
            [86, 22, 14],     # Magma reflection
            [36, 10, 10],     # Nadir basalt
        ], dtype=np.float32)
        cloud_top = np.array([248, 132, 62], dtype=np.float32)
        cloud_mid = np.array([128, 38, 32], dtype=np.float32)
        cloud_bot = np.array([32, 16, 22], dtype=np.float32)
        suns = [(0.26 * 2 * math.pi, 0.32, 0.09, [255, 198, 92]), (0.72 * 2 * math.pi, 0.38, 0.07, [255, 128, 52])]
        seed = 3091
    elif zone_id == "tournament":
        stops_v = np.array([0.00, 0.15, 0.32, 0.47, 0.51, 0.64, 1.00], dtype=np.float32)
        stops_c = np.array([
            [18, 86, 178],    # Crisp coastal cerulean zenith
            [44, 138, 224],   # Sunny Papaya Island azure
            [118, 192, 244],  # Bright tournament sky blue
            [218, 240, 252],  # Sunlit sea horizon mist
            [168, 212, 224],  # Coastal bay bounce
            [86, 152, 168],   # Ocean skirt
            [46, 98, 118],    # Nadir
        ], dtype=np.float32)
        cloud_top = np.array([255, 254, 248], dtype=np.float32)
        cloud_mid = np.array([232, 240, 248], dtype=np.float32)
        cloud_bot = np.array([112, 158, 210], dtype=np.float32)
        suns = [(0.30 * 2 * math.pi, 0.24, 0.095, [255, 250, 220])]
        seed = 3092
    else:  # time_chamber
        stops_v = np.array([0.00, 0.18, 0.38, 0.49, 0.54, 0.72, 1.00], dtype=np.float32)
        stops_c = np.array([
            [218, 224, 238],  # Luminous pale zenith pearl
            [234, 238, 246],  # Soft ivory-silver void
            [245, 246, 250],  # Radiant infinite chamber mist
            [252, 249, 242],  # Pure warm-white horizon band
            [244, 242, 246],  # Pearl floor mist
            [232, 234, 242],  # Subtle cool lavender-white sheen
            [222, 226, 236],  # Nadir
        ], dtype=np.float32)
        cloud_top = np.array([255, 255, 255], dtype=np.float32)
        cloud_mid = np.array([240, 242, 248], dtype=np.float32)
        cloud_bot = np.array([214, 218, 232], dtype=np.float32)
        suns = [(0.50 * 2 * math.pi, 0.22, 0.18, [255, 253, 246])]
        seed = 3093

    sky = np.zeros((H, W, 3), dtype=np.float32)
    for c in range(3):
        sky[:, :, c] = np.interp(v, stops_v, stops_c[:, c])[:, None]

    for su, sv, sr, scol in suns:
        du = np.angle(np.exp(1j * (uu - su)))
        dv = (vv - sv) * 1.8
        dist = np.sqrt(du * du + dv * dv)
        glow = np.exp(-((dist / (sr * 3.0)) ** 2)) * 0.40 + np.exp(-((dist / sr) ** 2)) * 0.65
        glow = np.clip(glow, 0.0, 1.0)[:, :, None]
        sky = sky * (1.0 - glow * 0.45) + np.array(scol, dtype=np.float32)[None, None, :] * (glow * 0.75)

    rng = np.random.default_rng(seed)
    cloud_tiers = (
        [(7, 0.14, 0.30, 0.38, 0.62, 0.015, 0.032, 0.16, 0.28)]
        if zone_id == "time_chamber"
        else [
            (9, 0.10, 0.23, 0.34, 0.56, 0.018, 0.042, 0.52, 0.76),
            (11, 0.24, 0.37, 0.28, 0.48, 0.022, 0.048, 0.68, 0.88),
            (12, 0.38, 0.468, 0.24, 0.42, 0.024, 0.055, 0.78, 0.94),
        ]
    )
    for n_banks, vmin, vmax, wmin, wmax, pvmin, pvmax, opmin, opmax in cloud_tiers:
        for bi in range(n_banks):
            u_ctr = (bi / n_banks) * 2.0 * math.pi + float(rng.uniform(-0.22, 0.22))
            v_base = float(rng.uniform(vmin, vmax))
            bank_w = float(rng.uniform(wmin, wmax))
            n_puffs = int(rng.integers(7, 13))
            bank_alpha = np.zeros((H, W), dtype=np.float32)
            bank_top = np.zeros((H, W), dtype=np.float32)
            for pi in range(n_puffs):
                t_p = (pi / max(n_puffs - 1, 1)) * 2.0 - 1.0
                pu = u_ctr + t_p * bank_w * 0.56 + float(rng.uniform(-0.04, 0.04))
                arch = max(0.28, 1.0 - t_p * t_p * 0.68)
                pr_u = float(rng.uniform(0.06, 0.14)) * (0.75 + 0.42 * arch)
                pr_v = float(rng.uniform(pvmin, pvmax)) * arch
                pv = v_base - pr_v * float(rng.uniform(0.55, 1.25))
                du = np.angle(np.exp(1j * (uu - pu)))
                dv = vv - pv
                puff = np.clip(1.0 - ((du / pr_u) ** 2 + (dv / pr_v) ** 2), 0.0, 1.0)
                puff = puff * puff * (3.0 - 2.0 * puff)
                flat_cut = np.clip((v_base + 0.008 - vv) / 0.014, 0.0, 1.0)
                puff *= flat_cut * flat_cut * (3.0 - 2.0 * flat_cut)
                shade = np.clip((dv / max(pr_v, 1e-4)) * 0.55 + 0.48, 0.0, 1.0)
                bank_top = np.where(puff > bank_alpha, shade, bank_top)
                bank_alpha = np.maximum(bank_alpha, puff)

            a_bank = np.clip((bank_alpha - 0.14) / 0.48, 0.0, 1.0) * float(rng.uniform(opmin, opmax))
            h_shade = np.clip(bank_top * 0.78 + np.clip((vv - (v_base - 0.09)) / 0.11, 0.0, 1.0) * 0.28, 0.0, 1.0)
            t1 = np.clip(h_shade / 0.52, 0.0, 1.0)[:, :, None]
            t2 = np.clip((h_shade - 0.48) / 0.48, 0.0, 1.0)[:, :, None]
            col = cloud_top[None, None, :] * (1.0 - t1) + cloud_mid[None, None, :] * t1
            col = col * (1.0 - t2) + cloud_bot[None, None, :] * t2
            sky = sky * (1.0 - a_bank[:, :, None]) + col * a_bank[:, :, None]

    # Subtle luminous volcanic heat-lightning glow inside storm clouds (real-time 3D lightning bolts rendered by WorldZones!)
    if zone_id == "dying_namek":
        for bx_u, by_v in ((0.14, 0.24), (0.42, 0.20), (0.68, 0.26), (0.88, 0.22)):
            du = np.angle(np.exp(1j * (uu - bx_u * 2.0 * math.pi)))
            dv = (vv - by_v) * 2.4
            flash = np.exp(-((du / 0.14) ** 2 + (dv / 0.08) ** 2)) * 0.48
            sky = sky + flash[:, :, None] * np.array([255.0, 175.0, 88.0], dtype=np.float32)[None, None, :]

    brush = (
        np.sin(uu * 24.0 + vv * 75.0) * 0.45
        + np.cos(uu * 41.0 - vv * 58.0) * 0.35
    )
    grain_amp = 2.0 if zone_id == "time_chamber" else 3.8
    fine = np.repeat(rng.normal(0.0, grain_amp, size=(H, W // 2, 1)).astype(np.float32), 2, axis=1)
    sky = sky + brush[:, :, None] * (2.5 if zone_id == "time_chamber" else 4.5) + fine

    VISTAS_DIR.mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.clip(sky, 0, 255).astype(np.uint8), mode="RGB").save(out_path, optimize=True)
    print(f"[VISTA] Generated sky dome: {out_path.name} ({W}x{H})")


# ---------------------------------------------------------------------------
# 2. 360-Degree Seamless-X Alpha-Cutout Horizon Panoramas (1024x512)
# ---------------------------------------------------------------------------
def build_dying_namek_horizon() -> None:
    W, H = 1024, 512
    # Start from existing namek_horizon_albedo if available and transform into scorched volcanic crags with lava rivers!
    src = VISTAS_DIR / "namek_horizon_albedo.png"
    if src.exists():
        im = Image.open(src).convert("RGBA").resize((W, H), Image.Resampling.LANCZOS)
        arr = np.asarray(im, dtype=np.float32).copy()
        a = arr[:, :, 3]
        fg = a >= 140
        lum = (0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]) / 255.0
        yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
        v_norm = yy / float(H - 1)
        # Scorched charcoal-basalt crags lit naturally from below by molten orange-crimson magma sea!
        lava_glow = np.clip((v_norm - 0.56) / 0.38, 0.0, 1.0) ** 1.3
        # Detect original Namek turquoise water basins (b > r + 15) and transform them into glowing molten lava rivers!
        is_water = fg & (arr[:, :, 2] > arr[:, :, 0] + 10.0) & (v_norm > 0.64)
        r = np.clip(lum * 112.0 + 32.0 + lava_glow * 128.0, 18, 245)
        g = np.clip(lum * 40.0 + 14.0 + lava_glow * 48.0, 10, 148)
        b = np.clip(lum * 36.0 + 14.0 + lava_glow * 12.0, 10, 72)
        # Bright fiery molten sea/river highlights where Namek water used to flow
        r[is_water] = np.clip(188.0 + lum[is_water] * 68.0, 180, 255)
        g[is_water] = np.clip(64.0 + lum[is_water] * 92.0, 58, 175)
        b[is_water] = np.clip(18.0 + lum[is_water] * 24.0, 14, 48)
        arr[fg, 0] = r[fg]
        arr[fg, 1] = g[fg]
        arr[fg, 2] = b[fg]
        rgba = dilate_transparent_rgb(seamless_wrap_x_rgba(np.clip(arr, 0, 255).astype(np.uint8)))
    else:
        rgba = np.zeros((H, W, 4), dtype=np.uint8)

    alb_path = VISTAS_DIR / "dying_namek_horizon_albedo.png"
    nrm_path = VISTAS_DIR / "dying_namek_horizon_normal.png"
    Image.fromarray(rgba, mode="RGBA").save(alb_path, optimize=True)
    lum_h = (0.299 * rgba[:, :, 0] + 0.587 * rgba[:, :, 1] + 0.114 * rgba[:, :, 2]) / 255.0
    Image.fromarray(derive_normal(lum_h, strength=2.6, wrap_x=True, wrap_y=False), mode="RGB").save(nrm_path, optimize=True)
    print(f"[VISTA] Generated {alb_path.name} + {nrm_path.name}")


def build_tournament_horizon() -> None:
    """Sunny Papaya Island World Martial Arts Tournament coastal horizon + pagoda rooftops + crowd stadium wall."""
    W, H = 1024, 512
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(im)

    # Layer 1: Distant lush blue-green coastal island hills (seamless periodic waves)
    xs = np.arange(W)
    u = xs / float(W) * 2.0 * math.pi
    hill_y = (318 - 34 * np.sin(u * 2.0 + 0.4) - 22 * np.cos(u * 5.0 - 0.8) - 10 * np.sin(u * 11.0)).astype(int)
    pts_hill = [(int(x), int(y)) for x, y in zip(xs, hill_y)] + [(W - 1, H - 1), (0, H - 1)]
    draw.polygon(pts_hill, fill=(72, 134, 118, 255))

    # Layer 2: Closer vibrant emerald hills + warm limestone terraces
    mid_y = (352 - 22 * np.sin(u * 3.0 + 1.5) - 14 * np.cos(u * 7.0 + 0.3)).astype(int)
    pts_mid = [(int(x), int(y)) for x, y in zip(xs, mid_y)] + [(W - 1, H - 1), (0, H - 1)]
    draw.polygon(pts_mid, fill=(88, 154, 82, 255))

    # Layer 3: World Tournament ornate stadium perimeter walls, crimson-gold pagoda roofs & flags!
    wall_top = 382
    draw.rectangle([0, wall_top, W, H], fill=(224, 206, 174, 255))
    draw.rectangle([0, wall_top, W, wall_top + 12], fill=(182, 52, 42, 255))
    draw.rectangle([0, wall_top + 12, W, wall_top + 16], fill=(238, 192, 72, 255))

    # Stadium colonnade arches along full 360-deg horizon
    for ax in range(0, W, 32):
        draw.rectangle([ax + 4, wall_top + 24, ax + 24, wall_top + 74], fill=(154, 138, 118, 255))
        draw.pieslice([ax + 4, wall_top + 16, ax + 24, wall_top + 36], 180, 360, fill=(154, 138, 118, 255))
        # Colorful festival spectator crowd dots inside stadium stands
        draw.rectangle([ax + 6, wall_top + 46, ax + 22, wall_top + 74], fill=(112, 92, 86, 255))

    # 4 iconic East-Asian Tenkaichi pagoda roofs spaced evenly (periodic wrap!)
    for px in (128, 384, 640, 896):
        # Pagoda upper wall
        draw.rectangle([px - 62, 326, px + 62, wall_top], fill=(238, 224, 196, 255), outline=(52, 42, 36, 255))
        # Lower sweeping curved crimson-teal pagoda roof
        roof1 = [(px - 88, 332), (px - 66, 304), (px + 66, 304), (px + 88, 332)]
        draw.polygon(roof1, fill=(176, 46, 38, 255), outline=(42, 24, 22, 255))
        draw.line([(px - 86, 331), (px + 86, 331)], fill=(242, 198, 76, 255), width=3)
        # Upper tier pagoda roof
        draw.rectangle([px - 38, 276, px + 38, 304], fill=(232, 218, 188, 255), outline=(52, 42, 36, 255))
        roof2 = [(px - 58, 282), (px - 36, 256), (px + 36, 256), (px + 58, 282)]
        draw.polygon(roof2, fill=(176, 46, 38, 255), outline=(42, 24, 22, 255))
        # Gold roof finial spire
        draw.polygon([(px - 6, 256), (px, 232), (px + 6, 256)], fill=(244, 202, 74, 255))
        # Red festival banner poles flanking each pavilion
        for bx in (px - 96, px + 96):
            draw.line([(bx, 294), (bx, wall_top)], fill=(96, 64, 42, 255), width=3)
            draw.polygon([(bx, 296), (bx + 26, 305), (bx, 316)], fill=(228, 62, 48, 255))

    # Ground festival courtyard base + painterly anime cel shading & subtle warm atmospheric depth!
    draw.rectangle([0, 456, W, H], fill=(196, 178, 148, 255))
    t_arr = np.asarray(im, dtype=np.float32)
    t_fg = t_arr[:, :, 3] > 140
    fbm_t = periodic_fbm(H, W, [(8, 4, 0.5), (22, 12, 0.35), (44, 24, 0.2)], seed=511)
    yy_t = np.linspace(0.0, 1.0, H, dtype=np.float32)[:, None]
    shade = (0.86 + 0.22 * fbm_t) * (1.06 - 0.16 * np.clip((yy_t - 0.5) * 2.0, 0.0, 1.0))
    t_arr[t_fg, :3] = np.clip(t_arr[t_fg, :3] * shade[t_fg, None], 0, 255)
    rgba = dilate_transparent_rgb(seamless_wrap_x_rgba(t_arr.astype(np.uint8)))
    alb_path = VISTAS_DIR / "tournament_horizon_albedo.png"
    nrm_path = VISTAS_DIR / "tournament_horizon_normal.png"
    Image.fromarray(rgba, mode="RGBA").save(alb_path, optimize=True)
    lum_h = (0.299 * rgba[:, :, 0] + 0.587 * rgba[:, :, 1] + 0.114 * rgba[:, :, 2]) / 255.0
    Image.fromarray(derive_normal(lum_h, strength=2.2, wrap_x=True, wrap_y=False), mode="RGB").save(nrm_path, optimize=True)
    print(f"[VISTA] Generated {alb_path.name} + {nrm_path.name}")


def build_time_chamber_horizon() -> None:
    """Serene Hyperbolic Time Chamber horizon mist with subtle white-and-gold distant temple obelisks."""
    W, H = 1024, 512
    arr = np.zeros((H, W, 4), dtype=np.float32)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    u = xx / float(W) * 2.0 * math.pi
    v = yy / float(H - 1)

    # Ethereal soft mist shelf rising gently from bottom (v=0.68..1.0)
    mist_edge = 0.72 + 0.03 * np.sin(u * 2.0) + 0.015 * np.cos(u * 5.0)
    alpha = np.clip((v - mist_edge) / 0.12, 0.0, 1.0)
    # Pearlescent silver-ivory gradient with subtle warm gold shimmer near base
    arr[:, :, 0] = 236.0 + 14.0 * (1.0 - v)
    arr[:, :, 1] = 236.0 + 12.0 * (1.0 - v)
    arr[:, :, 2] = 244.0 + 6.0 * (1.0 - v)
    arr[:, :, 3] = alpha * 235.0

    im = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), mode="RGBA")
    draw = ImageDraw.Draw(im)
    # Distant faint pearl-gold hourglass monolith silhouettes at cardinal points
    for px in (128, 384, 640, 896):
        draw.polygon([(px - 18, 396), (px - 10, 318), (px + 10, 318), (px + 18, 396)], fill=(224, 222, 232, 210))
        draw.ellipse([px - 16, 304, px + 16, 328], fill=(238, 224, 186, 220))

    rgba = dilate_transparent_rgb(seamless_wrap_x_rgba(np.asarray(im, dtype=np.uint8)))
    alb_path = VISTAS_DIR / "time_chamber_horizon_albedo.png"
    nrm_path = VISTAS_DIR / "time_chamber_horizon_normal.png"
    Image.fromarray(rgba, mode="RGBA").save(alb_path, optimize=True)
    lum_h = (0.299 * rgba[:, :, 0] + 0.587 * rgba[:, :, 1] + 0.114 * rgba[:, :, 2]) / 255.0
    Image.fromarray(derive_normal(lum_h, strength=1.4, wrap_x=True, wrap_y=False), mode="RGB").save(nrm_path, optimize=True)
    print(f"[VISTA] Generated {alb_path.name} + {nrm_path.name}")


# ---------------------------------------------------------------------------
# 3. Seamless 1024x1024 Stage PBR Textures (albedo, normal, roughness, ao, orm)
# ---------------------------------------------------------------------------
def save_pbr_set(prefix: str, albedo: np.ndarray, height: np.ndarray, rough: np.ndarray, ao: np.ndarray, metal: np.ndarray | None = None, nrm_strength: float = 3.2) -> None:
    TEX_DIR.mkdir(parents=True, exist_ok=True)
    alb_u8 = np.clip(albedo, 0, 255).astype(np.uint8)
    nrm_u8 = derive_normal(height, strength=nrm_strength, wrap_x=True, wrap_y=True)
    rgh_u8 = np.clip(rough * 255.0, 0, 255).astype(np.uint8)
    ao_u8 = np.clip(ao * 255.0, 0, 255).astype(np.uint8)
    met_u8 = np.zeros_like(ao_u8) if metal is None else np.clip(metal * 255.0, 0, 255).astype(np.uint8)
    orm_u8 = np.stack([ao_u8, rgh_u8, met_u8], axis=-1)

    Image.fromarray(alb_u8, mode="RGB").save(TEX_DIR / f"{prefix}_albedo.png", optimize=True)
    Image.fromarray(nrm_u8, mode="RGB").save(TEX_DIR / f"{prefix}_normal.png", optimize=True)
    Image.fromarray(rgh_u8, mode="L").save(TEX_DIR / f"{prefix}_roughness.png", optimize=True)
    Image.fromarray(ao_u8, mode="L").save(TEX_DIR / f"{prefix}_ao.png", optimize=True)
    Image.fromarray(orm_u8, mode="RGB").save(TEX_DIR / f"{prefix}_orm.png", optimize=True)
    print(f"[PBR] Generated seamless 1024x1024 PBR set: {prefix}_*.png")


def build_tournament_tile_pbr() -> None:
    S = 1024
    tiles = 4  # 4x4 grid of weathered square Tenkaichi arena limestone slabs
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)
    cell = S / tiles
    gx = (xx % cell) / cell
    gy = (yy % cell) / cell
    tx = (xx // cell).astype(int)
    ty = (yy // cell).astype(int)

    # Crisp beveled mortar joints
    edge_x = np.minimum(gx, 1.0 - gx)
    edge_y = np.minimum(gy, 1.0 - gy)
    edge_d = np.minimum(edge_x, edge_y)
    groove = np.clip((edge_d - 0.012) / 0.022, 0.0, 1.0)
    groove = groove * groove * (3.0 - 2.0 * groove)

    # Per-tile warm ivory-sandstone variation + organic weathering fBm
    fbm_hi = periodic_fbm(S, S, [(4, 4, 0.45), (12, 12, 0.35), (28, 28, 0.25)], seed=501)
    fbm_lo = periodic_fbm(S, S, [(2, 2, 0.6), (6, 6, 0.4)], seed=502)
    tile_tint = (((tx * 17 + ty * 31) % 7) - 3.0) * 3.8

    base_r = 224.0 + tile_tint + (fbm_hi - 0.5) * 26.0 + (fbm_lo - 0.5) * 14.0
    base_g = 212.0 + tile_tint * 0.9 + (fbm_hi - 0.5) * 24.0 + (fbm_lo - 0.5) * 12.0
    base_b = 186.0 + tile_tint * 0.8 + (fbm_hi - 0.5) * 20.0 + (fbm_lo - 0.5) * 10.0

    # Dark weathered mortar & subtle combat scuff marks
    mortar_col = np.array([128.0, 118.0, 102.0], dtype=np.float32)
    alb = np.stack([base_r, base_g, base_b], axis=-1) * groove[:, :, None] + mortar_col[None, None, :] * (1.0 - groove[:, :, None])
    height = groove * 0.72 + fbm_hi * 0.28
    rough = np.clip(0.58 + (1.0 - groove) * 0.28 + (fbm_hi - 0.5) * 0.16, 0.35, 0.94)
    ao = np.clip(0.45 + 0.55 * groove - (1.0 - fbm_hi) * 0.08, 0.30, 1.0)
    save_pbr_set("tournament_tile", alb, height, rough, ao, nrm_strength=3.6)


def build_volcanic_basalt_pbr() -> None:
    S = 1024
    fbm1 = periodic_fbm(S, S, [(3, 3, 0.5), (9, 9, 0.35), (24, 24, 0.25)], seed=601)
    fbm2 = periodic_fbm(S, S, [(5, 5, 0.5), (15, 15, 0.35), (36, 36, 0.2)], seed=602)
    # Sharp tectonic magma crack network where |fbm1 - 0.5| is narrow
    crack_dist = np.abs(fbm1 - 0.50)
    lava = np.clip(1.0 - crack_dist / 0.032, 0.0, 1.0) ** 2.2
    ember = np.clip(1.0 - crack_dist / 0.075, 0.0, 1.0) ** 1.8

    # Charred volcanic obsidian-basalt crust
    rock_r = 46.0 + fbm2 * 44.0 + ember * 95.0
    rock_g = 36.0 + fbm2 * 32.0 + ember * 34.0
    rock_b = 38.0 + fbm2 * 30.0 + ember * 10.0

    alb = np.stack([
        rock_r * (1.0 - lava) + 255.0 * lava,
        rock_g * (1.0 - lava) + 132.0 * lava,
        rock_b * (1.0 - lava) + 28.0 * lava,
    ], axis=-1)
    height = np.clip((1.0 - ember * 0.65) * 0.65 + fbm2 * 0.35, 0.0, 1.0)
    rough = np.clip(0.82 - lava * 0.45 + (fbm2 - 0.5) * 0.14, 0.28, 0.96)
    ao = np.clip(0.42 + 0.58 * (1.0 - ember * 0.55) + lava * 0.4, 0.28, 1.0)
    save_pbr_set("volcanic_basalt", alb, height, rough, ao, nrm_strength=4.2)


def build_chamber_marble_pbr() -> None:
    S = 1024
    tiles = 2
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)
    cell = S / tiles
    gx = (xx % cell) / cell
    gy = (yy % cell) / cell
    edge_d = np.minimum(np.minimum(gx, 1.0 - gx), np.minimum(gy, 1.0 - gy))
    seam = np.clip((edge_d - 0.005) / 0.012, 0.0, 1.0)

    # Flowing pearlescent white-and-gold marble veins (100% tileable!)
    warp = periodic_fbm(S, S, [(2, 2, 0.55), (6, 6, 0.35), (14, 14, 0.2)], seed=701)
    phase = (xx / S * 2.0 + yy / S * 2.0) * math.pi + warp * 5.2
    vein = np.abs(np.sin(phase)) ** 0.35
    gold_vein = (1.0 - vein) ** 2.6

    alb_r = 236.0 * vein + 216.0 * (1.0 - vein) + gold_vein * 18.0
    alb_g = 238.0 * vein + 206.0 * (1.0 - vein) + gold_vein * 10.0
    alb_b = 244.0 * vein + 194.0 * (1.0 - vein) - gold_vein * 14.0
    seam_col = np.array([196.0, 184.0, 152.0], dtype=np.float32)
    alb = np.stack([alb_r, alb_g, alb_b], axis=-1) * seam[:, :, None] + seam_col[None, None, :] * (1.0 - seam[:, :, None])

    height = seam * 0.85 + vein * 0.15
    rough = np.clip(0.18 + (1.0 - seam) * 0.30 + (1.0 - vein) * 0.12, 0.12, 0.65)
    ao = np.clip(0.74 + 0.26 * seam, 0.65, 1.0)
    metal = np.clip((1.0 - seam) * 0.45 + gold_vein * 0.20, 0.0, 0.55)
    save_pbr_set("chamber_marble", alb, height, rough, ao, metal=metal, nrm_strength=1.8)


def main() -> int:
    build_sky_dome(VISTAS_DIR / "sky_dying_namek.png", "dying_namek")
    build_sky_dome(VISTAS_DIR / "sky_tournament.png", "tournament")
    build_sky_dome(VISTAS_DIR / "sky_time_chamber.png", "time_chamber")

    build_dying_namek_horizon()
    build_tournament_horizon()
    build_time_chamber_horizon()

    build_tournament_tile_pbr()
    build_volcanic_basalt_pbr()
    build_chamber_marble_pbr()
    print("[OK] All expansion vistas and seamless 1024x1024 PBR texture sets generated!")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
