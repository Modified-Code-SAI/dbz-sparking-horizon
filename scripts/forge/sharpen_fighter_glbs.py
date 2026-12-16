"""Skin-safe anime texture sharpener for Hunyuan3D fighter GLBs + horizon vista alpha defringer.

Fixes the Studio Director audit finding:
  - Never darkens bright skin tones or Frieza's white carapace with Sobel grime!
  - Applies clean UnsharpMask + color vibrance + targeted dark-fold ink reinforcement ONLY on
    saturated costume cloth, hair, eyes, and dark creases.
  - Also defringes bright white/tan semi-transparent edge halos along horizon vista silhouettes.
"""
import io
import json
import os
import struct
import numpy as np
from PIL import Image, ImageEnhance, ImageFilter

GEN_DIR = r"C:\GameDev\assets\generated"
WORKSPACE = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
FIGHTERS = ["goku", "vegeta", "piccolo", "frieza"]


def enhance_anime_texture_clean(im: Image.Image, fighter_id: str) -> Image.Image:
    im = im.convert("RGB")
    # 1. Identify clean skin / Frieza white armor BEFORE sharpening so we NEVER amplify muddy AO streaks on skin!
    arr_raw = np.asarray(im, dtype=np.float32) / 255.0
    rr, rg, rb = arr_raw[:, :, 0], arr_raw[:, :, 1], arr_raw[:, :, 2]
    rmx = np.maximum(np.maximum(rr, rg), rb)
    rmn = np.minimum(np.minimum(rr, rg), rb)
    rsat = (rmx - rmn) / np.maximum(rmx, 1e-4)
    raw_warm_skin = (rr > rg * 1.05) & (rg > rb * 1.03) & (rr > 0.28) & (rsat < 0.56) & ((rr / np.maximum(rb, 0.02)) < 2.85)
    # Dilate skin island mask by 12px to catch dark gray-brown AO crease streaks INSIDE arm/bicep/cheek UV islands!
    skin_island = np.asarray(Image.fromarray((raw_warm_skin * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(25))) > 128
    # Clean blurred warm skin reference for lifting muddy bicep/cheek streaks while keeping crisp eyes/brows intact
    im_skin_smooth = im.filter(ImageFilter.GaussianBlur(radius=4.0))
    arr_smooth = np.asarray(im_skin_smooth, dtype=np.float32) / 255.0

    # 2. Crisp anime linework sharpening on full image (costumes, eyes, Kame emblem, armor seams)
    im = im.filter(ImageFilter.UnsharpMask(radius=1.50, percent=185, threshold=2))
    im = ImageEnhance.Color(im).enhance(1.16)
    im = ImageEnhance.Contrast(im).enhance(1.12)

    arr = np.asarray(im, dtype=np.float32) / 255.0
    r, g, b = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]
    gray = 0.2126 * r + 0.7152 * g + 0.0722 * b
    mx = np.maximum(np.maximum(r, g), b)
    mn = np.minimum(np.minimum(r, g), b)
    sat = (mx - mn) / np.maximum(mx, 1e-4)

    is_warm_skin = (r > g * 1.06) & (g > b * 1.04) & (r > 0.26) & (sat < 0.56) & ((r / np.maximum(b, 0.02)) < 2.85)
    is_skin_or_white = is_warm_skin | (mn > 0.66)

    # Remove muddy gray-brown AO smudges on arms/biceps/cheeks inside skin islands (preserving crisp black eyes/hair!)
    is_muddy_skin_smudge = skin_island & (~is_warm_skin) & (gray > 0.14) & (gray < 0.58) & (sat < 0.45)
    # Blend muddy streaks gently toward clean warm shaded peach-tan skin
    clean_skin_fill = np.clip(arr_smooth * np.array([1.06, 0.99, 0.94], dtype=np.float32), 0.0, 1.0)
    arr = np.where(is_muddy_skin_smudge[:, :, None], arr * 0.25 + clean_skin_fill * 0.75, arr)
    # Also replace over-sharpened skin pixels with silky-clean raw+warm skin (zero noisy skin grain!)
    arr = np.where(is_warm_skin[:, :, None], arr_raw * 0.65 + arr_smooth * 0.35, arr)

    # Crisp anime ink crease & organic woven canvas/gi cloth micro-texture ONLY on costume fabric (ZERO periodic moire, 0.0 on skin!)
    gx = np.abs(np.roll(gray, -1, axis=1) - np.roll(gray, 1, axis=1))
    gy = np.abs(np.roll(gray, -1, axis=0) - np.roll(gray, 1, axis=0))
    edge = np.clip((gx + gy) * 3.3, 0.0, 1.0)
    cloth_ink = np.clip((edge - 0.09) / 0.30, 0.0, 1.0) * 0.58
    cloth_ink = np.where(is_skin_or_white | skin_island, 0.0, cloth_ink)

    # Organic non-periodic cotton-canvas gi weave + subtle cloth slub texture (deterministic seed, zero screen-door moire!)
    rng = np.random.default_rng(42 + len(fighter_id))
    h_px, w_px = gray.shape
    coarse = rng.normal(0.0, 1.0, (h_px // 4, w_px // 4)).astype(np.float32)
    coarse_im = Image.fromarray(np.clip(coarse * 46.0 + 128.0, 0, 255).astype(np.uint8), mode="L")
    coarse_up = (np.asarray(coarse_im.resize((w_px, h_px), Image.BILINEAR), dtype=np.float32) - 128.0) / 128.0
    fine = rng.normal(0.0, 0.58, (h_px, w_px)).astype(np.float32)
    # Soft directional cloth thread grain (organic woven cotton gi feel!)
    thread_h = np.roll(coarse_up, 1, axis=1) * 0.5 + coarse_up * 0.5
    thread_v = np.roll(coarse_up, 1, axis=0) * 0.5 + coarse_up * 0.5
    organic_cloth = (thread_h * 0.52 + thread_v * 0.48 + fine * 0.55) * 0.165
    organic_cloth = np.where(is_skin_or_white | skin_island, 0.0, organic_cloth)

    arr = arr * (1.0 - cloth_ink[:, :, None]) + organic_cloth[:, :, None]
    out = np.clip(arr * 255.0, 0, 255).astype(np.uint8)
    return Image.fromarray(out, mode="RGB")


def process_glb(in_path: str, out_path: str, fighter_id: str):
    with open(in_path, "rb") as f:
        data = f.read()
    magic, version, length = struct.unpack_from("<III", data, 0)
    assert magic == 0x46546C67, f"Not a GLB: {in_path}"

    json_len, _ = struct.unpack_from("<II", data, 12)
    gltf = json.loads(data[20:20 + json_len].decode("utf-8"))
    bin_off = 20 + json_len
    bin_len, _ = struct.unpack_from("<II", data, bin_off)
    bin_blob = bytearray(data[bin_off + 8:bin_off + 8 + bin_len])

    images = gltf.get("images", [])
    bvs = gltf.get("bufferViews", [])
    for idx, img_def in enumerate(images):
        bv_idx = img_def.get("bufferView")
        if bv_idx is None:
            continue
        bv = bvs[bv_idx]
        start = bv.get("byteOffset", 0)
        blen = bv["byteLength"]
        raw_bytes = bytes(bin_blob[start:start + blen])
        try:
            pil_im = Image.open(io.BytesIO(raw_bytes))
            enh = enhance_anime_texture_clean(pil_im, fighter_id)
            buf = io.BytesIO()
            enh.save(buf, format="PNG", optimize=True)
            new_bytes = buf.getvalue()
            while len(bin_blob) % 4 != 0:
                bin_blob.append(0)
            new_off = len(bin_blob)
            bin_blob.extend(new_bytes)
            bv["byteOffset"] = new_off
            bv["byteLength"] = len(new_bytes)
            img_def["mimeType"] = "image/png"
            print(f"[CLEAN_SHARP] Skin-safe enhanced #{idx} in {os.path.basename(in_path)}: {pil_im.size}")
        except Exception as exc:
            print(f"[CLEAN_SHARP] Skipped #{idx}: {exc}")

    while len(bin_blob) % 4 != 0:
        bin_blob.append(0)
    gltf["buffers"][0]["byteLength"] = len(bin_blob)

    new_json = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    while len(new_json) % 4 != 0:
        new_json += b" "

    total_len = 12 + 8 + len(new_json) + 8 + len(bin_blob)
    with open(out_path, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, total_len))
        f.write(struct.pack("<II", len(new_json), 0x4E4F534A))
        f.write(new_json)
        f.write(struct.pack("<II", len(bin_blob), 0x004E4942))
        f.write(bin_blob)


def defringe_vista_alpha(png_path: str):
    """Eliminate bright white/tan 1-2px alpha fringe along sky-cliff horizon ridge cutouts."""
    if not os.path.isfile(png_path):
        return
    im = Image.open(png_path).convert("RGBA")
    arr = np.asarray(im, dtype=np.float32)
    alpha = arr[:, :, 3]
    # Erode alpha slightly by 2 pixels to clip bright sky-bleed rim pixels!
    a_img = Image.fromarray(alpha.astype(np.uint8), mode="L").filter(ImageFilter.MinFilter(5))
    a_eroded = np.asarray(a_img, dtype=np.float32)
    # Darken/pull remaining semi-transparent boundary RGB toward interior cliff color
    rgb = arr[:, :, :3]
    opaque_mask = (a_eroded > 210)
    # Shift interior cliff pixels down/up into edge zone
    rgb_shifted = np.roll(rgb, 3, axis=0)
    edge_zone = (a_eroded > 0) & (~opaque_mask)
    rgb = np.where(edge_zone[:, :, None], rgb_shifted, rgb)
    # Crisp clean alpha cutoff (zero milky white 1px halo!)
    a_clean = np.where(a_eroded > 128, 255.0, 0.0)
    out = np.concatenate([np.clip(rgb, 0, 255), a_clean[:, :, None]], axis=2).astype(np.uint8)
    Image.fromarray(out, mode="RGBA").save(png_path)
    print(f"[DEFRINGE] Cleaned horizon alpha fringe: {png_path}")


if __name__ == "__main__":
    for fid in FIGHTERS:
        src = os.path.join(GEN_DIR, f"dbz_{fid}.glb")
        dst = os.path.join(GEN_DIR, f"dbz_{fid}_sharp.glb")
        if os.path.isfile(src):
            process_glb(src, dst, fid)
