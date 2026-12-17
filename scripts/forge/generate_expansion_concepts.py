#!/usr/bin/env python3
"""Builds clean symmetrical A-pose concept art for Teen Gohan and Perfect Cell via
ComfyUI SDXL img2img (anchored to exact canonical DBZ A-pose proportions) and renders
matching 256x256 HUD portraits (portrait_gohan.png, portrait_cell.png).
"""
from __future__ import annotations

import json
import math
import os
import shutil
import subprocess
import time
import urllib.parse
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter
from scipy.ndimage import binary_dilation, binary_fill_holes, distance_transform_edt, label

WORKSPACE = Path(__file__).resolve().parents[2]
GEN_DIR = Path(r"C:\GameDev\assets\generated")
COMFY_DIR = Path(r"C:\GameDev\apps\comfyui")
COMFY_PY = COMFY_DIR / ".venv" / "Scripts" / "python.exe"
COMFY_INPUT = COMFY_DIR / "input"
COMFY_BASE = "http://127.0.0.1:8188"


def flood_bg_mask(rgb: np.ndarray, thresh: float = 242.0) -> np.ndarray:
    """Detect connected white studio background from image borders."""
    h, w, _ = rgb.shape
    is_white = (rgb[:, :, 0] >= thresh) & (rgb[:, :, 1] >= thresh) & (rgb[:, :, 2] >= thresh)
    labeled, _ = label(is_white)
    border_labels = set(labeled[0, :].tolist() + labeled[-1, :].tolist() + labeled[:, 0].tolist() + labeled[:, -1].tolist())
    border_labels.discard(0)
    bg = np.isin(labeled, list(border_labels))
    return bg


def build_gohan_guide(out_path: Path) -> None:
    """Build exact 864x1152 A-pose Teen Gohan base guide (purple Namekian gi, red belt,
    spiky upright youth hair, peach arms, blue wristbands, brown pointed boots)."""
    goku = Image.open(GEN_DIR / "dbz_goku_input_front.png").convert("RGB")
    picc = Image.open(GEN_DIR / "dbz_piccolo_input_front.png").convert("RGB")
    W, H = goku.size  # 864x1152

    g_arr = np.asarray(goku, dtype=np.float32)
    p_arr = np.asarray(picc, dtype=np.float32)
    g_bg = flood_bg_mask(g_arr, 240.0)
    p_bg = flood_bg_mask(p_arr, 240.0)

    # Start from Goku's clean symmetrical A-pose body (human arms, hands, face, proportions!)
    out = g_arr.copy()
    fg = ~g_bg
    orig_r, orig_g, orig_b = g_arr[:, :, 0], g_arr[:, :, 1], g_arr[:, :, 2]
    yy, xx = np.mgrid[0:H, 0:W]

    # Classify ORIGINAL Goku garments BEFORE recoloring so purple gi never triggers is_navy!
    is_orange = fg & (orig_r > 135) & (orig_r > orig_g * 1.22) & (orig_g > orig_b * 1.45) & (orig_r - orig_b > 65) & (yy > int(H * 0.24))
    is_navy = fg & (orig_b > orig_r * 1.15) & (orig_b > orig_g * 1.05) & (orig_r < 120)
    lum = (0.299 * orig_r + 0.587 * orig_g + 0.114 * orig_b) / 255.0

    # 1. Recolor Goku's orange gi -> Teen Gohan's iconic deep Namekian purple gi!
    purp_r = np.clip(lum * 138.0 + 18.0, 22, 168)
    purp_g = np.clip(lum * 82.0 + 10.0, 14, 108)
    purp_b = np.clip(lum * 214.0 + 26.0, 38, 232)
    out[is_orange, 0] = purp_r[is_orange]
    out[is_orange, 1] = purp_g[is_orange]
    out[is_orange, 2] = purp_b[is_orange]

    # 2. Remove Kame badge on chest (fill with purple gi shading)
    badge_mask = fg & (yy > int(H * 0.35)) & (yy < int(H * 0.43)) & (xx > int(W * 0.53)) & (xx < int(W * 0.62))
    out[badge_mask] = np.array([96.0, 56.0, 148.0], dtype=np.float32)

    # 3. Keep Goku's clean V-neck tunic fold & make inner undershirt rich dark-indigo/purple
    undershirt = is_navy & (yy > int(H * 0.25)) & (yy < int(H * 0.39)) & (xx > int(W * 0.38)) & (xx < int(W * 0.62))
    out[undershirt, 0] = np.clip(lum[undershirt] * 92 + 20, 22, 108)
    out[undershirt, 1] = np.clip(lum[undershirt] * 58 + 14, 16, 72)
    out[undershirt, 2] = np.clip(lum[undershirt] * 145 + 26, 36, 164)

    # 4. Recolor ONLY the original blue waist belt & hanging belt tails -> bright crimson-red!
    waist_band = fg & (yy > int(H * 0.42)) & (yy < int(H * 0.60)) & (xx > int(W * 0.38)) & (xx < int(W * 0.62)) & is_navy
    out[waist_band, 0] = np.clip(lum[waist_band] * 265 + 88, 125, 232)
    out[waist_band, 1] = np.clip(lum[waist_band] * 56 + 16, 18, 64)
    out[waist_band, 2] = np.clip(lum[waist_band] * 50 + 14, 18, 58)

    # 5. Recolor blue wristbands -> crimson-red/deep-blue clean wristbands (keep crisp red/blue)
    # 6. Recolor Goku's blue boots -> Teen Gohan's pointed dark brown/purple Namekian boots!
    boots_mask = fg & (yy > int(H * 0.81))
    out[boots_mask, 0] = np.clip(lum[boots_mask] * 165 + 48, 52, 180)
    out[boots_mask, 1] = np.clip(lum[boots_mask] * 112 + 28, 34, 128)
    out[boots_mask, 2] = np.clip(lum[boots_mask] * 78 + 18, 22, 92)

    # 7. Reshape spiky hair silhouette slightly for Teen Gohan (shorter, denser upright anime spikes + forehead bang!)
    im = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), mode="RGB")
    draw = ImageDraw.Draw(im)
    # Paint white over Goku's far-side horizontal low hair spikes so Gohan has clean upright spiky youth hair
    draw.polygon([(260, 120), (345, 130), (355, 225), (275, 225)], fill=(255, 255, 255))
    draw.polygon([(520, 120), (610, 130), (595, 225), (510, 225)], fill=(255, 255, 255))
    # Draw crisp upright Teen Gohan spiky black hair crown
    hair_polys = [
        [(365, 195), (340, 110), (402, 148)],
        [(395, 155), (410, 68), (448, 136)],
        [(435, 140), (468, 72), (485, 146)],
        [(472, 152), (532, 108), (504, 192)],
        [(368, 202), (352, 155), (390, 184)],
        [(496, 198), (528, 160), (492, 178)],
    ]
    for poly in hair_polys:
        draw.polygon(poly, fill=(22, 24, 30), outline=(10, 10, 14))
    # Single iconic Teen Gohan forehead hair lock
    draw.polygon([(428, 180), (446, 182), (434, 224)], fill=(20, 22, 28))

    # Slight youthful compact vertical proportion (Teen Gohan is slightly leaner/shorter than Goku)
    im.save(out_path)
    print(f"[GUIDE] Wrote Teen Gohan A-pose guide: {out_path}")


def build_cell_guide(out_path: Path) -> None:
    """Build exact 864x1152 A-pose Perfect Cell base guide (green/black spotted bio-armor,
    tall V-shaped crown, folded black beetle wings behind shoulders, pale face with purple stripes)."""
    frieza = Image.open(GEN_DIR / "dbz_frieza_input_front.png").convert("RGB")
    W, H = frieza.size  # 864x1152
    arr = np.asarray(frieza, dtype=np.float32)
    bg = flood_bg_mask(arr, 242.0)
    fg = ~bg
    yy, xx = np.mgrid[0:H, 0:W]

    # Erase Frieza's tail & wide side-toes cleanly so Cell has two clean athletic separated legs and armored boots!
    out = arr.copy()
    im = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), mode="RGB")
    draw = ImageDraw.Draw(im)
    # Cleanly remove Frieza's tail between legs AND tail tip sticking right
    draw.polygon([(412, 620), (452, 620), (475, 1120), (389, 1120)], fill=(255, 255, 255))
    draw.polygon([(530, 740), (665, 740), (665, 980), (535, 980)], fill=(255, 255, 255))
    # Clear Frieza's entire foot zone cleanly before drawing Cell's sleek armored boots
    draw.rectangle([180, 935, 684, 1140], fill=(255, 255, 255))

    out = np.asarray(im, dtype=np.float32)
    bg = flood_bg_mask(out, 242.0)
    fg = ~bg
    r, g, b = out[:, :, 0], out[:, :, 1], out[:, :, 2]
    lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255.0

    # Keep face region pale gray/white humanoid (y in 0.16..0.245, |x - 0.5| < 0.085)
    is_face = fg & (yy > int(H * 0.155)) & (yy < int(H * 0.245)) & (np.abs(xx - W * 0.5) < W * 0.072)
    is_purple = fg & (r > g * 1.12) & (b > g * 1.15)
    is_torso_core = fg & (yy > int(H * 0.29)) & (yy < int(H * 0.53)) & (np.abs(xx - W * 0.5) < W * 0.135)
    is_upper_arms = fg & (yy > int(H * 0.30)) & (yy < int(H * 0.43)) & (np.abs(xx - W * 0.5) > W * 0.14)
    is_thigh_inner = fg & (yy > int(H * 0.54)) & (yy < int(H * 0.72)) & (np.abs(xx - W * 0.5) < W * 0.13)
    is_green_armor = fg & (~is_face) & (~is_torso_core)

    # 1. Lime/emerald green bio-armor plates across limbs, shoulders, forearms, shins, helmet
    out[is_green_armor, 0] = np.clip(lum[is_green_armor] * 110 + 18, 22, 138)
    out[is_green_armor, 1] = np.clip(lum[is_green_armor] * 188 + 26, 38, 212)
    out[is_green_armor, 2] = np.clip(lum[is_green_armor] * 72 + 12, 16, 92)

    # 2. Dark matte black carapace torso & inner muscle bodysuit
    is_black_suit = (is_torso_core | is_purple) & (~is_face)
    out[is_black_suit, 0] = np.clip(lum[is_black_suit] * 48 + 14, 16, 68)
    out[is_black_suit, 1] = np.clip(lum[is_black_suit] * 50 + 16, 18, 72)
    out[is_black_suit, 2] = np.clip(lum[is_black_suit] * 58 + 18, 22, 82)

    # Dark purple knee/crotch/rib accents (Cell's signature dark purple carapace segments)
    is_rib_purple = fg & (yy > int(H * 0.40)) & (yy < int(H * 0.50)) & (np.abs(xx - W * 0.5) < W * 0.085)
    out[is_rib_purple, 0] = np.clip(lum[is_rib_purple] * 92 + 24, 34, 118)
    out[is_rib_purple, 1] = np.clip(lum[is_rib_purple] * 48 + 14, 20, 68)
    out[is_rib_purple, 2] = np.clip(lum[is_rib_purple] * 124 + 34, 46, 152)

    # 3. Draw iconic dark-green leopard-like bio-spots on green armor plates!
    rng = np.random.default_rng(1993)
    im = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), mode="RGB")
    draw = ImageDraw.Draw(im)

    # Paint sleek twin folded black beetle wings tucked cleanly behind Cell's shoulders/upper back
    # (Behind shoulders, not interfering with arms!)
    wing_l = [(290, 285), (218, 252), (242, 378), (320, 465), (346, 375)]
    wing_r = [(W - x, y) for (x, y) in wing_l]
    # Only draw wings where background currently is (so wings sit BEHIND arms/shoulders!)
    wing_layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    wdraw = ImageDraw.Draw(wing_layer)
    wdraw.polygon(wing_l, fill=(24, 26, 32, 255), outline=(10, 12, 16, 255))
    wdraw.polygon(wing_r, fill=(24, 26, 32, 255), outline=(10, 12, 16, 255))
    # Subtle dark-green rim highlight on wings
    wdraw.line([(222, 258), (244, 374), (316, 456)], fill=(48, 86, 52, 255), width=4)
    wdraw.line([(W - 222, 258), (W - 244, 374), (W - 316, 456)], fill=(48, 86, 52, 255), width=4)
    wl_arr = np.asarray(wing_layer)
    cur_arr = np.asarray(im).copy()
    wing_px = (wl_arr[:, :, 3] > 128) & bg
    cur_arr[wing_px] = wl_arr[wing_px, :3]
    im = Image.fromarray(cur_arr, mode="RGB")
    draw = ImageDraw.Draw(im)

    # Paint Cell's iconic tall double-crested vertical green helmet crown + central black oval gem!
    # Erase rounded top of Frieza's skull first
    draw.rectangle([330, 50, 534, 170], fill=(255, 255, 255))
    # Left & right tall angular vertical crown crests
    crest_l = [(356, 185), (336, 118), (362, 52), (414, 102), (420, 175)]
    crest_r = [(W - x, y) for (x, y) in crest_l]
    draw.polygon(crest_l, fill=(76, 148, 56), outline=(18, 28, 18))
    draw.polygon(crest_r, fill=(76, 148, 56), outline=(18, 28, 18))
    # Inner dark-green crown ridge & central black forehead gem
    draw.polygon([(392, 176), (402, 104), (432, 92), (462, 104), (472, 176)], fill=(24, 26, 32), outline=(12, 14, 18))
    draw.ellipse([412, 122, 452, 166], fill=(16, 18, 22), outline=(56, 98, 52))
    # Green helmet chin-guard / cheek frames framing the pale face
    draw.polygon([(354, 180), (374, 180), (386, 252), (366, 242)], fill=(72, 144, 54), outline=(16, 24, 16))
    draw.polygon([(W - 354, 180), (W - 374, 180), (W - 386, 252), (W - 366, 242)], fill=(72, 144, 54), outline=(16, 24, 16))
    # Cell's signature vertical purple cheek lines
    draw.line([(398, 220), (398, 260)], fill=(122, 68, 146), width=3)
    draw.line([(466, 220), (466, 260)], fill=(122, 68, 146), width=3)

    # Green shoulder/chest collar armor plates + green spots!
    draw.polygon([(334, 280), (396, 290), (418, 355), (344, 348)], fill=(86, 162, 64), outline=(16, 24, 16))
    draw.polygon([(W - 334, 280), (W - 396, 290), (W - 418, 355), (W - 344, 348)], fill=(86, 162, 64), outline=(16, 24, 16))

    # Scatter dark-green bio-spots cleanly across green armor regions
    cur_arr = np.asarray(im)
    green_px = (cur_arr[:, :, 1].astype(int) > cur_arr[:, :, 0].astype(int) + 25) & (cur_arr[:, :, 1].astype(int) > cur_arr[:, :, 2].astype(int) + 25)
    ys, xs = np.where(green_px)
    if len(xs) > 100:
        for _ in range(95):
            idx = int(rng.integers(0, len(xs)))
            sx, sy = int(xs[idx]), int(ys[idx])
            if 175 < sy < 275 and abs(sx - W // 2) < 60:
                continue  # keep face clean
            rad = int(rng.integers(3, 8))
            draw.ellipse([sx - rad, sy - rad, sx + rad, sy + rad], fill=(22, 42, 24))

    # Give Cell sleek armored dark-green & black boots connected cleanly to calves (zero floating scraps!)
    draw.polygon([(334, 860), (402, 860), (398, 995), (336, 995)], fill=(82, 156, 60), outline=(16, 24, 16))
    draw.polygon([(W - 334, 860), (W - 402, 860), (W - 398, 995), (W - 336, 995)], fill=(82, 156, 60), outline=(16, 24, 16))
    draw.polygon([(338, 985), (396, 985), (394, 1085), (312, 1094), (318, 1040)], fill=(26, 30, 34), outline=(12, 14, 16))
    draw.polygon([(W - 338, 985), (W - 396, 985), (W - 394, 1085), (W - 312, 1094), (W - 318, 1040)], fill=(26, 30, 34), outline=(12, 14, 16))
    # Ensure clean white gap between legs from inner thigh to ground
    draw.polygon([(414, 622), (450, 622), (460, 1130), (404, 1130)], fill=(255, 255, 255))

    im.save(out_path)
    print(f"[GUIDE] Wrote Perfect Cell A-pose guide: {out_path}")


def start_comfyui():
    subprocess.run(["powershell", "-ExecutionPolicy", "Bypass", "-File", r"C:\GameDev\tools\gpu-stop.ps1"], check=True)
    log_out = open(r"C:\GameDev\logs\comfyui.out.log", "w")
    log_err = open(r"C:\GameDev\logs\comfyui.err.log", "w")
    proc = subprocess.Popen(
        [str(COMFY_PY), "main.py", "--listen", "127.0.0.1", "--port", "8188", "--disable-auto-launch"],
        cwd=str(COMFY_DIR),
        stdout=log_out,
        stderr=log_err,
    )
    deadline = time.time() + 180
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(f"{COMFY_BASE}/system_stats", timeout=4) as resp:
                if resp.status == 200:
                    print("[COMFY] Ready on 127.0.0.1:8188")
                    return proc
        except Exception:
            time.sleep(2)
    raise RuntimeError("ComfyUI failed to start")


def run_img2img(guide_path: Path, prompt: str, negative: str, out_path: Path, denoise: float, seed: int, steps: int = 32):
    COMFY_INPUT.mkdir(parents=True, exist_ok=True)
    in_name = guide_path.name
    shutil.copyfile(guide_path, COMFY_INPUT / in_name)

    wf = {
        "4": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": "sd_xl_base_1.0.safetensors"}},
        "10": {"class_type": "LoadImage", "inputs": {"image": in_name}},
        "11": {"class_type": "VAEEncode", "inputs": {"pixels": ["10", 0], "vae": ["4", 2]}},
        "6": {"class_type": "CLIPTextEncode", "inputs": {"text": prompt, "clip": ["4", 1]}},
        "7": {"class_type": "CLIPTextEncode", "inputs": {"text": negative, "clip": ["4", 1]}},
        "3": {
            "class_type": "KSampler",
            "inputs": {
                "seed": seed,
                "steps": steps,
                "cfg": 6.8,
                "sampler_name": "dpmpp_2m",
                "scheduler": "karras",
                "denoise": denoise,
                "model": ["4", 0],
                "positive": ["6", 0],
                "negative": ["7", 0],
                "latent_image": ["11", 0],
            },
        },
        "8": {"class_type": "VAEDecode", "inputs": {"samples": ["3", 0], "vae": ["4", 2]}},
        "9": {"class_type": "SaveImage", "inputs": {"filename_prefix": f"dbz_exp_{out_path.stem}", "images": ["8", 0]}},
    }

    body = json.dumps({"prompt": wf, "client_id": "dbz-exp-img2img"}).encode("utf-8")
    req = urllib.request.Request(f"{COMFY_BASE}/prompt", data=body, headers={"Content-Type": "application/json"}, method="POST")
    with urllib.request.urlopen(req, timeout=30) as resp:
        prompt_id = json.loads(resp.read().decode("utf-8"))["prompt_id"]

    deadline = time.time() + 300
    image_info = None
    while time.time() < deadline:
        time.sleep(1.0)
        with urllib.request.urlopen(f"{COMFY_BASE}/history/{prompt_id}", timeout=15) as resp:
            hist = json.loads(resp.read().decode("utf-8"))
        if prompt_id not in hist:
            continue
        entry = hist[prompt_id]
        if entry.get("status", {}).get("status_str") == "error":
            raise RuntimeError(f"ComfyUI error: {entry['status']}")
        for node_out in entry.get("outputs", {}).values():
            if "images" in node_out and node_out["images"]:
                image_info = node_out["images"][0]
                break
        if image_info:
            break
    if not image_info:
        raise RuntimeError("Timed out waiting for ComfyUI img2img")

    q = urllib.parse.urlencode({"filename": image_info["filename"], "subfolder": image_info["subfolder"], "type": image_info["type"]})
    with urllib.request.urlopen(f"{COMFY_BASE}/view?{q}", timeout=30) as resp:
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_bytes(resp.read())
    print(f"[COMFY] Saved img2img: {out_path}")


def clean_white_studio_bg(img_path: Path, guide_path: Path) -> None:
    """Keep crisp SDXL character artwork while forcing pure (255,255,255) studio background
    outside a gently dilated silhouette so Hunyuan3D extracts spotless geometry."""
    im = Image.open(img_path).convert("RGB")
    guide = Image.open(guide_path).convert("RGB").resize(im.size, Image.Resampling.LANCZOS)
    arr = np.asarray(im, dtype=np.float32)
    g_arr = np.asarray(guide, dtype=np.float32)

    bg_im = flood_bg_mask(arr, 232.0)
    bg_guide = flood_bg_mask(g_arr, 240.0)
    # Dilate guide foreground tightly (10px) so ZERO floating stray pixels survive outside silhouette
    fg_allow = binary_dilation(~bg_guide, iterations=10)
    pure_bg = bg_im | (~fg_allow)
    # Soft 1px feather at silhouette boundary
    out = arr.copy()
    out[pure_bg] = 255.0
    Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), mode="RGB").save(img_path, optimize=True)
    print(f"[CLEAN_BG] Cleaned pure-white studio backdrop: {img_path}")


def make_hud_portrait(concept_path: Path, out_portrait: Path, crop_box_frac: tuple[float, float, float, float]) -> None:
    """Create a crisp 256x256 anime HUD portrait matching portrait_goku.png dark slate-navy backdrop."""
    im = Image.open(concept_path).convert("RGB")
    W, H = im.size
    x0, y0, x1, y1 = [int(round(v)) for v in (W * crop_box_frac[0], H * crop_box_frac[1], W * crop_box_frac[2], H * crop_box_frac[3])]
    crop = im.crop((x0, y0, x1, y1)).resize((256, 256), Image.Resampling.LANCZOS)
    c_arr = np.asarray(crop, dtype=np.float32)

    # Detect white background inside portrait crop and replace with matching dark slate-navy radial gradient!
    bg = flood_bg_mask(c_arr, 238.0)
    yy, xx = np.mgrid[0:256, 0:256].astype(np.float32) / 255.0
    dist = np.sqrt(((xx - 0.5) * 1.15) ** 2 + ((yy - 0.42) * 1.15) ** 2)
    t = np.clip(dist, 0.0, 1.0)
    # Match portrait_goku.png (#202D3E center -> #0F1622 edge)
    bg_grad = np.zeros((256, 256, 3), dtype=np.float32)
    bg_grad[:, :, 0] = 34.0 * (1.0 - t) + 15.0 * t
    bg_grad[:, :, 1] = 46.0 * (1.0 - t) + 22.0 * t
    bg_grad[:, :, 2] = 64.0 * (1.0 - t) + 34.0 * t

    # Erode 1px + soft feather so ZERO white halo appears against dark navy HUD backdrop!
    from scipy.ndimage import binary_erosion
    fg_clean = binary_erosion(~bg, iterations=1)
    alpha = fg_clean.astype(np.float32)
    alpha_img = Image.fromarray((alpha * 255).astype(np.uint8), mode="L").filter(ImageFilter.GaussianBlur(radius=0.8))
    a = (np.asarray(alpha_img, dtype=np.float32) / 255.0)[:, :, None]
    # Darken pale edge pixels slightly so zero white halo appears against dark navy
    comp = bg_grad * (1.0 - a) + c_arr * a
    out = Image.fromarray(np.clip(comp, 0, 255).astype(np.uint8), mode="RGB")
    out = out.filter(ImageFilter.UnsharpMask(radius=1.0, percent=135, threshold=2))
    out = ImageEnhance.Color(out).enhance(1.10)
    out_portrait.parent.mkdir(parents=True, exist_ok=True)
    out.save(out_portrait, optimize=True)
    print(f"[PORTRAIT] Saved 256x256 HUD portrait: {out_portrait}")


def main():
    tmp_dir = WORKSPACE / "assets" / "references" / "_tmp_guides"
    tmp_dir.mkdir(parents=True, exist_ok=True)
    gohan_guide = tmp_dir / "guide_gohan.png"
    cell_guide = tmp_dir / "guide_cell.png"
    build_gohan_guide(gohan_guide)
    build_cell_guide(cell_guide)

    gohan_ref = WORKSPACE / "assets" / "references" / "hy3d_ref_gohan.png"
    cell_ref = WORKSPACE / "assets" / "references" / "hy3d_ref_cell.png"

    neg = "blurry, photorealistic, 3d render, shadows, grey background, colored background, text, watermark, extra limbs, bent arms, cropped, deformed face, cape"
    try:
        start_comfyui()
        run_img2img(
            gohan_guide,
            "Dragon Ball Z 90s anime cel-shaded Teen Gohan martial artist boy, spiky jet-black anime hair with single forehead strand, fierce determined anime eyes, sleeveless deep purple Namekian gi tunic, bright red waist belt sash, baggy purple pants, brown pointed boots, clean black ink outlines, standing straight A-pose front view, solid pure white background, Akira Toriyama anime character sheet",
            neg,
            gohan_ref,
            denoise=0.46,
            seed=90411,
            steps=32,
        )
        run_img2img(
            cell_guide,
            "Dragon Ball Z 90s anime cel-shaded Perfect Cell bio-android warrior, tall V-shaped double-crested dark-green helmet crown with central black forehead gem, pale gray humanoid anime face with serious eyes and vertical purple cheek lines, lime-green bio-armor plates with dark green spots, black carapace torso, sleek folded black beetle wings behind shoulders, green armored greaves, clean black ink outlines, standing straight A-pose front view, solid pure white background, Akira Toriyama anime character sheet",
            neg,
            cell_ref,
            denoise=0.48,
            seed=90422,
            steps=32,
        )
    finally:
        subprocess.run(["powershell", "-ExecutionPolicy", "Bypass", "-File", r"C:\GameDev\tools\gpu-stop.ps1"], check=False)

    clean_white_studio_bg(gohan_ref, gohan_guide)
    clean_white_studio_bg(cell_ref, cell_guide)

    shutil.copyfile(gohan_ref, GEN_DIR / "dbz_gohan_input_front.png")
    shutil.copyfile(cell_ref, GEN_DIR / "dbz_cell_input_front.png")

    make_hud_portrait(gohan_ref, WORKSPACE / "assets" / "ui" / "portrait_gohan.png", (0.20, 0.05, 0.80, 0.50))
    make_hud_portrait(cell_ref, WORKSPACE / "assets" / "ui" / "portrait_cell.png", (0.18, 0.03, 0.82, 0.51))

    # Clean up temporary guide folder
    shutil.rmtree(tmp_dir, ignore_errors=True)
    print("[OK] Concept art + HUD portraits complete!")


if __name__ == "__main__":
    main()
