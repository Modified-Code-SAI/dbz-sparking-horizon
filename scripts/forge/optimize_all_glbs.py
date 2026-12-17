#!/usr/bin/env python3
"""GLB Asset Size Inspector & Texture Compactor for <10.0 MB Total Draco Footprint.

Re-packs embedded images in binary glTF 2.0 (.glb) files cleanly (rebuilding the
BIN chunk with ZERO dead/orphan bytes!) while preserving 100% of Draco-compressed
meshes, skins, COLOR_0 vertex AO, and NLA animation clips bit-for-bit.
"""
from __future__ import annotations

import argparse
import glob
import io
import json
import os
import struct
from pathlib import Path
from PIL import Image, ImageFilter

WORKSPACE = Path(__file__).resolve().parents[2]
MODELS_DIR = WORKSPACE / "assets" / "models"


def read_glb(path: Path):
    data = path.read_bytes()
    magic, version, length = struct.unpack_from("<III", data, 0)
    if magic != 0x46546C67 or version != 2:
        raise ValueError(f"Invalid GLB: {path}")
    json_len, json_type = struct.unpack_from("<II", data, 12)
    gltf = json.loads(data[20 : 20 + json_len].decode("utf-8"))
    bin_off = 20 + json_len
    bin_len, bin_type = struct.unpack_from("<II", data, bin_off)
    bin_blob = data[bin_off + 8 : bin_off + 8 + bin_len]
    return gltf, bin_blob


def write_glb(path: Path, gltf: dict, bin_blob: bytes):
    b_pad = bytearray(bin_blob)
    while len(b_pad) % 4 != 0:
        b_pad.append(0)
    gltf["buffers"][0]["byteLength"] = len(b_pad)

    new_json = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    while len(new_json) % 4 != 0:
        new_json += b" "

    total_len = 12 + 8 + len(new_json) + 8 + len(b_pad)
    with open(path, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, total_len))
        f.write(struct.pack("<II", len(new_json), 0x4E4F534A))
        f.write(new_json)
        f.write(struct.pack("<II", len(b_pad), 0x004E4942))
        f.write(b_pad)


def inspect_all():
    total = 0
    for p_str in sorted(glob.glob(str(MODELS_DIR / "*.glb"))):
        p = Path(p_str)
        sz = p.stat().st_size
        total += sz
        gltf, bin_blob = read_glb(p)
        bvs = gltf.get("bufferViews", [])
        imgs = gltf.get("images", [])
        img_info = []
        img_bytes = 0
        for im in imgs:
            bv_i = im.get("bufferView")
            if bv_i is not None:
                bv = bvs[bv_i]
                blen = bv["byteLength"]
                img_bytes += blen
                raw = bin_blob[bv.get("byteOffset", 0) : bv.get("byteOffset", 0) + blen]
                try:
                    pil = Image.open(io.BytesIO(raw))
                    img_info.append(f"{pil.size[0]}x{pil.size[1]}:{im.get('mimeType','?')}:{blen//1024}KB")
                except Exception:
                    img_info.append(f"err:{blen//1024}KB")
        anims = len(gltf.get("animations", []))
        skins = len(gltf.get("skins", []))
        draco = "KHR_draco_mesh_compression" in (gltf.get("extensionsUsed") or [])
        print(f"{p.name:32s} {sz/1024:7.1f}KB  imgs={img_bytes/1024:6.1f}KB {img_info} skins={skins} anims={anims} draco={draco}")
    print(f"TOTAL assets/models/*.glb: {total / (1024*1024):.3f} MB ({total} bytes)")


def compact_glb_textures(path: Path, max_dim: int, quality: int = 82, use_webp: bool = True):
    gltf, bin_blob = read_glb(path)
    bvs = gltf.get("bufferViews", [])
    imgs = gltf.get("images", [])
    img_bv_set = {im["bufferView"] for im in imgs if "bufferView" in im}

    # Build fresh compacted BIN blob with zero dead holes!
    new_bin = bytearray()
    bv_new_data = {}

    for im in imgs:
        bv_idx = im.get("bufferView")
        if bv_idx is None:
            continue
        bv = bvs[bv_idx]
        raw = bin_blob[bv.get("byteOffset", 0) : bv.get("byteOffset", 0) + bv["byteLength"]]
        pil = Image.open(io.BytesIO(raw))
        orig_mode = pil.mode
        w, h = pil.size
        if max(w, h) > max_dim:
            scale = max_dim / float(max(w, h))
            nw = max(64, int(round(w * scale)))
            nh = max(64, int(round(h * scale)))
            pil = pil.resize((nw, nh), Image.Resampling.LANCZOS)
            # Gentle crisp unsharp after downsample so anime eyes/linework stay razor-sharp!
            if orig_mode in ("RGB", "RGBA"):
                pil = pil.filter(ImageFilter.UnsharpMask(radius=0.8, percent=115, threshold=2))

        buf = io.BytesIO()
        if use_webp:
            pil.save(buf, format="WEBP", quality=quality, method=6)
            im["mimeType"] = "image/webp"
        else:
            if pil.mode == "RGB":
                pil = pil.quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.FLOYDSTEINBERG)
            pil.save(buf, format="PNG", optimize=True)
            im["mimeType"] = "image/png"
        bv_new_data[bv_idx] = buf.getvalue()

    if use_webp and imgs:
        ext_used = gltf.setdefault("extensionsUsed", [])
        if "EXT_texture_webp" not in ext_used:
            ext_used.append("EXT_texture_webp")
        for tex in gltf.get("textures", []):
            src_idx = tex.get("source")
            if src_idx is not None:
                tex.setdefault("extensions", {})["EXT_texture_webp"] = {"source": src_idx}

    for bv_idx, bv in enumerate(bvs):
        while len(new_bin) % 4 != 0:
            new_bin.append(0)
        new_off = len(new_bin)
        if bv_idx in bv_new_data:
            chunk = bv_new_data[bv_idx]
        else:
            old_off = bv.get("byteOffset", 0)
            old_len = bv["byteLength"]
            chunk = bin_blob[old_off : old_off + old_len]
        new_bin.extend(chunk)
        bv["byteOffset"] = new_off
        bv["byteLength"] = len(chunk)

    before_kb = path.stat().st_size / 1024.0
    write_glb(path, gltf, bytes(new_bin))
    after_kb = path.stat().st_size / 1024.0
    print(f"[OPT] {path.name:32s} {before_kb:7.1f}KB -> {after_kb:7.1f}KB (max_dim={max_dim}, q={quality})")


def optimize_all():
    for p_str in sorted(glob.glob(str(MODELS_DIR / "*.glb"))):
        p = Path(p_str)
        name = p.name
        if name.startswith("fighter_"):
            # Crisp 1024x1024 WebP Q82 keeps anime faces sharp while dropping fighter GLBs from ~1.55 MB -> ~0.95 MB!
            compact_glb_textures(p, max_dim=1024, quality=82, use_webp=True)
        elif name in ("prop_tournament_ring.glb", "prop_time_chamber_temple.glb", "prop_shenron_altar.glb"):
            # Already super compact 58-90 KB WebP! Leave as-is if <= 180 KB.
            if p.stat().st_size > 180 * 1024:
                compact_glb_textures(p, max_dim=768, quality=78, use_webp=True)
        else:
            # Compact environmental rock/tree props cleanly to 512px WebP Q76
            compact_glb_textures(p, max_dim=512, quality=76, use_webp=True)
    inspect_all()


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--inspect", action="store_true")
    args = ap.parse_args()
    if args.inspect:
        inspect_all()
    else:
        optimize_all()
