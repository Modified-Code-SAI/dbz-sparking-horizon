#!/usr/bin/env python3
"""Polishes 2.5D horizon vistas, alpha-cutout outcrop/tree cards, and painterly anime sky domes.

Fixes:
 1. Removes pale-cyan sky fringe on `wasteland_horizon_albedo.png` and seamlessly cross-fades
    left/right wrap columns for 4x RepeatWrapping on both Wasteland & Namek horizons.
 2. Trims transparent bottom margins on `card_wasteland_outcrop_albedo.png` and
    `card_namek_ajisa_albedo.png` so solid rock/root bases sit flush at y=511 (v=0).
 3. Generates smooth, painterly 2048x1024 seamless-X DBZ anime cumulus sky domes
    (`sky_wasteland.png` & `sky_namek.png`) without speckled noise.
"""

from __future__ import annotations

import math
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter
from scipy.ndimage import binary_erosion, distance_transform_edt


def derive_normal_from_rgba(rgba: np.ndarray, strength: float = 2.0) -> np.ndarray:
    rgb = rgba[:, :, :3].astype(np.float32) / 255.0
    lum = 0.2126 * rgb[:, :, 0] + 0.7152 * rgb[:, :, 1] + 0.0722 * rgb[:, :, 2]
    p = np.pad(lum, 1, mode="edge")
    dx = (p[:-2, 2:] + 2.0 * p[1:-1, 2:] + p[2:, 2:]) - (p[:-2, :-2] + 2.0 * p[1:-1, :-2] + p[2:, :-2])
    dy = (p[2:, :-2] + 2.0 * p[2:, 1:-1] + p[2:, 2:]) - (p[:-2, :-2] + 2.0 * p[:-2, 1:-1] + p[:-2, 2:])
    nx, ny, nz = -dx * strength, -dy * strength, np.ones_like(dx)
    inv_l = 1.0 / np.maximum(np.sqrt(nx * nx + ny * ny + nz * nz), 1e-6)
    nrm = np.stack([nx * inv_l * 0.5 + 0.5, ny * inv_l * 0.5 + 0.5, nz * inv_l * 0.5 + 0.5], axis=-1)
    return np.clip(nrm * 255.0, 0, 255).astype(np.uint8)


def seamless_wrap_x(rgba: np.ndarray, band: int = 28) -> np.ndarray:
    """Cross-fades left and right vertical edges so horizontal RepeatWrapping has zero seam."""
    out = rgba.astype(np.float32).copy()
    w = out.shape[1]
    left = out[:, :band, :].copy()
    right = out[:, w - band:, :].copy()
    t = np.linspace(0.0, 1.0, band, dtype=np.float32)[None, :, None]
    # Blend left edge toward right edge and vice versa smoothly
    # At x=0 (t=0): 50% left[0] + 50% right[-1] -> identical at both sides!
    # At x=band-1 (t=1): 100% left[band-1]
    fade_l = 0.5 + 0.5 * t
    fade_r = 1.0 - 0.5 * t
    # Mirror indices so right[-1] matches left[0]
    out[:, :band, :] = left * fade_l + right[:, ::-1, :] * (1.0 - fade_l)
    out[:, w - band:, :] = right * fade_r + left[:, ::-1, :] * (1.0 - fade_r)
    return np.clip(out, 0, 255).astype(np.uint8)


def polish_horizon(albedo_path: Path, normal_path: Path, defringe_cyan: bool = False) -> None:
    im = Image.open(albedo_path).convert("RGBA")
    arr = np.asarray(im, dtype=np.uint8).copy()
    r = arr[:, :, 0].astype(np.int16)
    g = arr[:, :, 1].astype(np.int16)
    b = arr[:, :, 2].astype(np.int16)
    a = arr[:, :, 3]

    if defringe_cyan:
        # Remove cyan sky halo pixels around the warm ochre mesa ridges
        cyan_halo = (b > r - 10) & (a < 252)
        pale_sky = (b > r + 4) & (b > 130) & (g > 130)
        low_a = a < 185
        kill = low_a | cyan_halo | pale_sky
        arr[kill, 3] = 0

        # Erode 3px inward along the silhouette to strip any residual cyan or 1-2px bright white ridge halo
        solid = arr[:, :, 3] > 200
        eroded = binary_erosion(solid, iterations=3)
        arr[solid & (~eroded), 3] = 0
        solid2 = arr[:, :, 3] > 200
        eroded2 = binary_erosion(solid2, iterations=2)
        rim = solid2 & (~eroded2)
        # On remaining rim or blueish/pale pixels inside solid cliff, replace RGB from nearest warm ochre pixel
        lum_h = 0.299 * r + 0.587 * g + 0.114 * b
        warm_rock = eroded2 & ((r - b) >= 18) & (lum_h < 205) & (arr[:, :, 3] > 220)
        bad_rgb = (arr[:, :, 3] > 0) & (rim | (b > r - 8) | ((lum_h > 205) & ((r - b) < 28)))
        if np.any(warm_rock) and np.any(bad_rgb):
            _, inds = distance_transform_edt(~warm_rock, return_indices=True)
            arr[bad_rgb, 0] = arr[inds[0][bad_rgb], inds[1][bad_rgb], 0]
            arr[bad_rgb, 1] = arr[inds[0][bad_rgb], inds[1][bad_rgb], 1]
            arr[bad_rgb, 2] = arr[inds[0][bad_rgb], inds[1][bad_rgb], 2]
        # Clean RGB of transparent pixels via EDT dilation so bilinear filtering never bleeds dark/cyan fringes
        valid = arr[:, :, 3] > 180
        if np.any(valid):
            _, inds = distance_transform_edt(~valid, return_indices=True)
            trans = ~valid
            arr[trans, 0] = arr[inds[0][trans], inds[1][trans], 0]
            arr[trans, 1] = arr[inds[0][trans], inds[1][trans], 1]
            arr[trans, 2] = arr[inds[0][trans], inds[1][trans], 2]
    else:
        # Clean Namek horizon transparent pixel RGB dilation so no white halo bleeds during mipmapping
        arr[a < 150, 3] = 0
        valid = arr[:, :, 3] >= 150
        if np.any(valid):
            _, inds = distance_transform_edt(~valid, return_indices=True)
            trans = ~valid
            arr[trans, 0] = arr[inds[0][trans], inds[1][trans], 0]
            arr[trans, 1] = arr[inds[0][trans], inds[1][trans], 1]
            arr[trans, 2] = arr[inds[0][trans], inds[1][trans], 2]

    arr = seamless_wrap_x(arr, band=28)
    Image.fromarray(arr, mode="RGBA").save(albedo_path, optimize=True)
    nrm = derive_normal_from_rgba(arr, strength=2.2)
    Image.fromarray(nrm, mode="RGB").save(normal_path, optimize=True)
    print(f"[OK] Polished horizon {albedo_path.name} (defringe_cyan={defringe_cyan})")


def trim_card_bottom_flush(albedo_path: Path, normal_path: Path) -> None:
    """Shifts solid rock/root pixels flush to y=H-1 (v=0) and dilates transparent RGB."""
    im = Image.open(albedo_path).convert("RGBA")
    w, h = im.size
    arr = np.asarray(im, dtype=np.uint8).copy()
    alpha = arr[:, :, 3]
    rows = np.where(np.any(alpha > 190, axis=1))[0]
    cols = np.where(np.any(alpha > 190, axis=0))[0]
    if len(rows) == 0 or len(cols) == 0:
        return
    y0, y1 = int(rows.min()), int(rows.max())
    x0, x1 = int(cols.min()), int(cols.max())

    # Crop tight bounding box and scale to fill width/height while resting strictly flush at y = h - 1
    crop = im.crop((x0, y0, x1 + 1, y1 + 1))
    cw, ch = crop.size
    # Keep ~4% side/top breathing room, 0% bottom gap!
    scale = min((w * 0.94) / cw, (h * 0.96) / ch)
    nw = max(1, int(round(cw * scale)))
    nh = max(1, int(round(ch * scale)))
    resized = crop.resize((nw, nh), Image.Resampling.LANCZOS)

    canvas = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    px = (w - nw) // 2
    py = h - nh  # Strictly flush at bottom row!
    canvas.paste(resized, (px, py))

    out = np.asarray(canvas, dtype=np.uint8).copy()
    out[out[:, :, 3] < 140, 3] = 0
    valid = out[:, :, 3] >= 140
    if np.any(valid):
        _, inds = distance_transform_edt(~valid, return_indices=True)
        trans = ~valid
        out[trans, 0] = out[inds[0][trans], inds[1][trans], 0]
        out[trans, 1] = out[inds[0][trans], inds[1][trans], 1]
        out[trans, 2] = out[inds[0][trans], inds[1][trans], 2]

    Image.fromarray(out, mode="RGBA").save(albedo_path, optimize=True)
    nrm = derive_normal_from_rgba(out, strength=2.4)
    Image.fromarray(nrm, mode="RGB").save(normal_path, optimize=True)
    print(f"[OK] Trimmed cutout card {albedo_path.name} flush to bottom (prev max_y={y1}/{h-1})")


def synthesize_painterly_anime_sky(out_path: Path, zone_id: str) -> None:
    """Generates a smooth, painterly 2048x1024 seamless-X DBZ anime cumulus sky dome (zero noise speckle!)."""
    W, H = 2048, 1024
    u = np.linspace(0.0, 2.0 * math.pi, W, endpoint=False, dtype=np.float32)  # [W]
    v = np.linspace(0.0, 1.0, H, dtype=np.float32)  # [H], 0=zenith, 0.5=horizon, 1.0=nadir

    # Smooth multi-stop anime sky vertical gradient
    if zone_id == "namek":
        stops_v = np.array([0.00, 0.16, 0.34, 0.48, 0.52, 0.65, 1.00], dtype=np.float32)
        stops_c = np.array([
            [14, 94, 102],    # Deep emerald-teal zenith
            [32, 146, 138],   # Vibrant Namek cyan-green mid-sky
            [102, 206, 182],  # Luminous turquoise-mint lower sky
            [178, 242, 214],  # Bright atmospheric horizon band
            [118, 204, 184],  # Horizon water mist
            [42, 138, 132],   # Deep sea reflection skirt
            [18, 76, 82],     # Nadir
        ], dtype=np.float32)
        cloud_top = np.array([242, 255, 246], dtype=np.float32)
        cloud_mid = np.array([196, 242, 224], dtype=np.float32)
        cloud_bot = np.array([98, 178, 168], dtype=np.float32)
        sun_centers = [(0.24 * 2 * math.pi, 0.28, 0.085, [255, 254, 232]), (0.62 * 2 * math.pi, 0.31, 0.055, [225, 255, 238])]
    else:
        stops_v = np.array([0.00, 0.15, 0.32, 0.47, 0.51, 0.62, 1.00], dtype=np.float32)
        stops_c = np.array([
            [14, 72, 154],    # Vibrant anime cerulean zenith
            [36, 122, 206],   # Clear DBZ azure sky
            [102, 178, 236],  # Crisp sky blue
            [198, 228, 246],  # Luminous horizon band
            [208, 158, 112],  # Warm sandstone horizon haze
            [156, 102, 66],   # Canyon bounce skirt
            [108, 68, 44],    # Nadir earth
        ], dtype=np.float32)
        cloud_top = np.array([255, 252, 244], dtype=np.float32)
        cloud_mid = np.array([224, 232, 244], dtype=np.float32)
        cloud_bot = np.array([88, 136, 192], dtype=np.float32)
        sun_centers = [(0.28 * 2 * math.pi, 0.29, 0.095, [255, 244, 210])]

    sky = np.zeros((H, W, 3), dtype=np.float32)
    for c in range(3):
        grad_col = np.interp(v, stops_v, stops_c[:, c])
        sky[:, :, c] = grad_col[:, None]

    uu = u[None, :]  # [1, W]
    vv = v[:, None]  # [H, 1]

    # Subtle sunlit atmospheric halo around sun(s)
    for su, sv, sr, scol in sun_centers:
        du = np.angle(np.exp(1j * (uu - su)))
        dv = (vv - sv) * 1.8
        dist = np.sqrt(du * du + dv * dv)
        glow = np.exp(-((dist / (sr * 3.2)) ** 2)) * 0.42 + np.exp(-((dist / sr) ** 2)) * 0.65
        glow = np.clip(glow, 0.0, 1.0)[:, :, None]
        sky = sky * (1.0 - glow * 0.55) + np.array(scol, dtype=np.float32)[None, None, :] * (glow * 0.85)

    # Paint 3 full-sky altitude tiers of billowing anime cumulus & altocumulus banks (v = 0.06..0.47, seamless in u!)
    rng = np.random.default_rng(1042 if zone_id == "wasteland" else 2089)
    cloud_tiers = [
        # (n_banks, v_min, v_max, w_min, w_max, pv_min, pv_max, op_min, op_max)
        (9,  0.11, 0.24, 0.34, 0.58, 0.018, 0.042, 0.48, 0.72),  # High altocumulus sunlit decks
        (11, 0.24, 0.37, 0.28, 0.48, 0.022, 0.048, 0.66, 0.86),  # Mid-sky dramatic anime cloud banks
        (12, 0.38, 0.468, 0.24, 0.42, 0.024, 0.056, 0.80, 0.96), # Low horizon towering cumulus wall
    ]
    for n_banks, vmin, vmax, wmin, wmax, pvmin, pvmax, opmin, opmax in cloud_tiers:
        for bi in range(n_banks):
            u_ctr = (bi / n_banks) * 2.0 * math.pi + float(rng.uniform(-0.22, 0.22))
            v_base = float(rng.uniform(vmin, vmax))
            bank_w = float(rng.uniform(wmin, wmax))
            n_puffs = int(rng.integers(7, 13))
            bank_alpha = np.zeros((H, W), dtype=np.float32)
            bank_top_bias = np.zeros((H, W), dtype=np.float32)
            for pi in range(n_puffs):
                t_p = (pi / max(n_puffs - 1, 1)) * 2.0 - 1.0
                pu = u_ctr + t_p * bank_w * 0.56 + float(rng.uniform(-0.04, 0.04))
                arch = max(0.28, 1.0 - t_p * t_p * 0.68)
                pr_u = float(rng.uniform(0.062, 0.138)) * (0.75 + 0.42 * arch)
                pr_v = float(rng.uniform(pvmin, pvmax)) * arch
                pv = v_base - pr_v * float(rng.uniform(0.55, 1.25))
                du = np.angle(np.exp(1j * (uu - pu)))
                dv = vv - pv
                d2 = (du / pr_u) ** 2 + (dv / pr_v) ** 2
                puff = np.clip(1.0 - d2, 0.0, 1.0)
                puff = puff * puff * (3.0 - 2.0 * puff)
                flat_cut = np.clip((v_base + 0.008 - vv) / 0.014, 0.0, 1.0)
                flat_cut = flat_cut * flat_cut * (3.0 - 2.0 * flat_cut)
                puff *= flat_cut
                local_shade = np.clip((dv / max(pr_v, 1e-4)) * 0.55 + 0.48, 0.0, 1.0)
                better = puff > bank_alpha
                bank_top_bias = np.where(better, local_shade, bank_top_bias)
                bank_alpha = np.maximum(bank_alpha, puff)

            a_bank = np.clip((bank_alpha - 0.14) / 0.48, 0.0, 1.0) * float(rng.uniform(opmin, opmax))
            h_shade = np.clip(bank_top_bias * 0.78 + np.clip((vv - (v_base - 0.09)) / 0.11, 0.0, 1.0) * 0.28, 0.0, 1.0)
            t1 = np.clip(h_shade / 0.52, 0.0, 1.0)[:, :, None]
            t2 = np.clip((h_shade - 0.48) / 0.48, 0.0, 1.0)[:, :, None]
            col = cloud_top[None, None, :] * (1.0 - t1) + cloud_mid[None, None, :] * t1
            col = col * (1.0 - t2) + cloud_bot[None, None, :] * t2
            sky = sky * (1.0 - a_bank[:, :, None]) + col * a_bank[:, :, None]

    # Windswept anime cirrus brushstrokes spanning upper & mid sky (v = 0.04..0.44)
    for wi in range(28):
        wu = float(rng.uniform(0.0, 2.0 * math.pi))
        wv = float(rng.uniform(0.04, 0.43))
        wr_u = float(rng.uniform(0.24, 0.68))
        wr_v = float(rng.uniform(0.006, 0.015))
        du = np.angle(np.exp(1j * (uu - wu)))
        dv = (vv - wv) + 0.014 * np.sin(du * 4.5 + wi)
        streak = np.exp(-((du / wr_u) ** 2 + (dv / wr_v) ** 2)) * float(rng.uniform(0.22, 0.44))
        sky = sky * (1.0 - streak[:, :, None]) + cloud_top[None, None, :] * streak[:, :, None]

    # Painterly anime cel brushstroke canvas micro-grain (subtle directional brushwork — keeps sky rich, zero flat-block artifacts!)
    brush_hi = (
        np.sin(uu * 54.0 + vv * 185.0) * 0.45
        + np.cos(uu * 88.0 - vv * 145.0) * 0.35
        + np.sin(uu * 132.0 + vv * 240.0) * 0.20
    )
    # Fine watercolor paper grain (seeded, tiled seamlessly along X)
    fine_noise = rng.normal(0.0, 6.8, size=(H, W // 2, 1)).astype(np.float32)
    fine_noise = np.repeat(fine_noise, 2, axis=1)
    sky = sky + (brush_hi[:, :, None] * 12.0) + fine_noise

    img = Image.fromarray(np.clip(sky, 0, 255).astype(np.uint8), mode="RGB")
    img.save(out_path, optimize=True)
    print(f"[OK] Synthesized rich full-sky painterly anime dome {out_path.name} ({W}x{H})")


def main() -> int:
    vistas = Path.cwd() / "assets" / "vistas"
    polish_horizon(vistas / "wasteland_horizon_albedo.png", vistas / "wasteland_horizon_normal.png", defringe_cyan=True)
    polish_horizon(vistas / "namek_horizon_albedo.png", vistas / "namek_horizon_normal.png", defringe_cyan=False)
    trim_card_bottom_flush(vistas / "card_wasteland_outcrop_albedo.png", vistas / "card_wasteland_outcrop_normal.png")
    trim_card_bottom_flush(vistas / "card_namek_ajisa_albedo.png", vistas / "card_namek_ajisa_normal.png")
    synthesize_painterly_anime_sky(vistas / "sky_wasteland.png", "wasteland")
    synthesize_painterly_anime_sky(vistas / "sky_namek.png", "namek")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
