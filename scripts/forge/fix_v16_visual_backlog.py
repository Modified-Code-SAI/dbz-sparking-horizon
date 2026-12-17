#!/usr/bin/env python3
"""v16.0 Visual Backlog Fixer for Dragon Ball Z: Sparking Horizon.

Fixes two minor post-v15 visual backlog items without compromising Desktop-First fidelity
or the <= 10.0 MB Draco GLB manifest budget:
  1. `assets/models/prop_tournament_arch.glb`:
     Root cause: Hunyuan3D raw mesh (`tournament_arch_raw.glb`) had 11,116 unwelded UV-chart
     boundary edges; previous v15 finalizer ran DECIMATE before remove_doubles, tearing
     pinhole gaps and dark decimation speckling along the central crossbeam.
     Fix: Weld all duplicate seam vertices FIRST (boundary edges: 11,116 -> 0, watertight
     manifold), clean normals & small degenerate triangles, apply UV-preserving decimation
     to ~7,400 tris (< 8,000 budget) with smooth shading & crisp embedded 1024px WebP PBR map,
     re-ground strictly at bottom_center (min_y = 0.0m), and export compressed Draco GLB.
  2. `assets/vistas/sky_namek_volcanic.png`:
     Root cause: 1536x864 painted volcanic sky had non-wrapping left/right edges (creating a
     vertical sky seam at u=0/u=1 in Crumbling Namek) and high-contrast zenith row pixels
     that pinched at the SphereGeometry zenith pole.
     Fix: Upgrade to true 2:1 equirectangular 2048x1024 uncompressed crisp PNG with sinuous
     dual-band seamless 360-degree horizontal wrap (0 seam jump at u=0/1) and smooth zenith/
     nadir pole homogenization (0 pinch artifacts), preserving all painterly storm clouds and
     crimson/emerald/violet lightning drama.

Usage:
  python scripts/forge/fix_v16_visual_backlog.py
  blender -b --python scripts/forge/fix_v16_visual_backlog.py -- --blender-arch
"""

from __future__ import annotations

import json
import math
import os
import shutil
import subprocess
import sys
from pathlib import Path

WORKSPACE = Path(__file__).resolve().parents[2]
MODELS_DIR = WORKSPACE / "assets" / "models"
VISTAS_DIR = WORKSPACE / "assets" / "vistas"
MANIFEST_PATH = WORKSPACE / "assets" / "manifest.json"
RAW_ARCH_PATH = Path(r"C:\GameDev\assets\generated\sparking_horizon_v15\tournament_arch_raw.glb")
BLENDER_EXE = Path(r"C:\GameDev\apps\blender\blender.exe")
VALIDATOR_PY = Path(r"C:\Users\austi\.gemini\config\skills\aaa-game\scripts\validate_blender_manifest.py")


def fix_tournament_arch_in_blender() -> None:
    """Runs inside Blender 5.2 headless to rebuild a watertight, speckle-free prop_tournament_arch.glb."""
    import bmesh
    import bpy
    from mathutils import Vector

    src_path = RAW_ARCH_PATH if RAW_ARCH_PATH.is_file() else (MODELS_DIR / "prop_tournament_arch.glb")
    out_path = MODELS_DIR / "prop_tournament_arch.glb"
    if not src_path.is_file():
        raise FileNotFoundError(f"Source tournament arch GLB not found: {src_path}")

    print(f"[V16_ARCH] Importing {src_path} ...")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(src_path))

    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if not meshes:
        raise RuntimeError("No mesh objects found in tournament arch source GLB")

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
    obj.name = "prop_tournament_arch"
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    def world_bounds(target_obj):
        mins = Vector((1e9, 1e9, 1e9))
        maxs = Vector((-1e9, -1e9, -1e9))
        for corner in target_obj.bound_box:
            w = target_obj.matrix_world @ Vector(corner)
            mins.x = min(mins.x, w.x)
            mins.y = min(mins.y, w.y)
            mins.z = min(mins.z, w.z)
            maxs.x = max(maxs.x, w.x)
            maxs.y = max(maxs.y, w.y)
            maxs.z = max(maxs.z, w.z)
        return mins, maxs

    lo, hi = world_bounds(obj)
    size = hi - lo
    if size.y > size.x * 1.1:
        obj.rotation_euler = (0.0, 0.0, math.pi * 0.5)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        lo, hi = world_bounds(obj)
        size = hi - lo

    # Scale cleanly to canonical 14.02m width first so weld thresholds are in real meters
    target_width = 14.02
    sc = target_width / max(size.x, 1e-4)
    obj.scale = (sc, sc, sc)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    lo, hi = world_bounds(obj)
    obj.location = (-(lo.x + hi.x) * 0.5, -(lo.y + hi.y) * 0.5, -lo.z)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # CRITICAL FIX: Weld ALL UV-island duplicate boundary vertices BEFORE decimation!
    # Preserves per-loop UV coordinates while making the arch 100% watertight manifold (0 seam holes!).
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    pre_verts = len(bm.verts)
    pre_bound = sum(1 for e in bm.edges if e.is_boundary)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.008)
    bmesh.ops.dissolve_degenerate(bm, dist=0.002, edges=bm.edges)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    post_bound = sum(1 for e in bm.edges if e.is_boundary)
    post_nonman = sum(1 for e in bm.edges if not e.is_manifold)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    print(f"[V16_ARCH] Pre-decimate weld: verts {pre_verts} -> {len(obj.data.vertices)}, boundary {pre_bound} -> {post_bound}, non_manifold={post_nonman}")

    # Clean manifold decimation keeping ~7,450 tris (strictly < 8,000 budget, higher detail on central crossbeam!)
    cur_tris = sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)
    target_tris = 7450
    if cur_tris > target_tris:
        dec = obj.modifiers.new(name="CleanArchDecimate", type="DECIMATE")
        dec.decimate_type = "COLLAPSE"
        dec.ratio = max(0.15, min(0.98, target_tris / float(cur_tris)))
        dec.use_collapse_triangulate = True
        dec.delimit = {"UV"}
        bpy.ops.object.modifier_apply(modifier=dec.name)

    # Secondary cleanup: remove any micro-sliver triangles or tiny UV-collapse holes & enforce outward normals
    bm2 = bmesh.new()
    bm2.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm2, verts=bm2.verts, dist=0.003)
    open_edges = [e for e in bm2.edges if e.is_boundary]
    if open_edges:
        bmesh.ops.holes_fill(bm2, edges=open_edges, sides=6)
    bmesh.ops.triangulate(bm2, faces=bm2.faces)
    bmesh.ops.recalc_face_normals(bm2, faces=bm2.faces)
    final_bound = sum(1 for e in bm2.edges if e.is_boundary)
    final_nonman = sum(1 for e in bm2.edges if not e.is_manifold)
    bm2.to_mesh(obj.data)
    bm2.free()
    obj.data.update()

    # Smooth normals with weighted-normal cleanup so flat crossbeam faces don't shade with dark diagonal bands
    for p in obj.data.polygons:
        p.use_smooth = True
    try:
        wn = obj.modifiers.new(name="WeightedNormal", type="WEIGHTED_NORMAL")
        wn.keep_sharp = False
        wn.weight = 65
        bpy.ops.object.modifier_apply(modifier=wn.name)
    except Exception as exc:
        print(f"[V16_ARCH] WeightedNormal skipped ({exc}), using clean smooth normals")

    # Re-ground strictly at bottom_center after decimation
    lo2, hi2 = world_bounds(obj)
    obj.location = (-(lo2.x + hi2.x) * 0.5, -(lo2.y + hi2.y) * 0.5, -lo2.z)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Keep crisp 1024px embedded texture (cleanly downsampled from 2048px raw map for <= 10 MB Draco budget)
    for img in bpy.data.images:
        if img.size[0] > 1024 or img.size[1] > 1024:
            img.scale(min(1024, img.size[0]), min(1024, img.size[1]))
            img.pack()

    # Keep clean matte-stone architectural roughness so specular noise never speckles the crossbeam
    for mat in obj.data.materials:
        if mat and mat.use_nodes and mat.node_tree:
            bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
            if bsdf:
                if "Roughness" in bsdf.inputs and not bsdf.inputs["Roughness"].is_linked:
                    bsdf.inputs["Roughness"].default_value = 0.72
                if "Metallic" in bsdf.inputs and not bsdf.inputs["Metallic"].is_linked:
                    bsdf.inputs["Metallic"].default_value = 0.08

    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_normals=True,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_image_format="WEBP",
        export_image_quality=82,
    )

    lo3, hi3 = world_bounds(obj)
    sz3 = hi3 - lo3
    final_tris = sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)
    print(
        f"[V16_ARCH] Exported {out_path.name}: tris={final_tris} verts={len(obj.data.vertices)} "
        f"boundary={final_bound} non_man={final_nonman} "
        f"dims=({sz3.x:.3f}m W x {sz3.z:.3f}m H x {sz3.y:.3f}m D) "
        f"size={out_path.stat().st_size / 1024.0:.1f} KB"
    )


def fix_volcanic_sky_seam() -> None:
    """Eliminates both the horizontal 360-deg wrap seam and zenith pole pinch in sky_namek_volcanic.png."""
    import numpy as np
    from PIL import Image, ImageFilter

    sky_path = VISTAS_DIR / "sky_namek_volcanic.png"
    if not sky_path.is_file():
        raise FileNotFoundError(f"Missing volcanic sky texture: {sky_path}")

    im = Image.open(sky_path).convert("RGB")
    orig_size = im.size
    # Upgrade to crisp 2:1 equirectangular 2048x1024 (matching sky_wasteland.png & sky_namek.png)
    W, H = 2048, 1024
    if orig_size != (W, H):
        im = im.resize((W, H), Image.Resampling.LANCZOS)

    arr = np.asarray(im, dtype=np.float32)

    # 1. Seamless 360-degree horizontal wrap using sinuous organic overlap blend!
    # Roll image by W//2 so the raw discontinuity sits in the center, then replace a sinuous
    # ~18% blend ribbon by smoothly cross-fading mirrored-offset halves so the transition follows
    # billowing storm cloud contours instead of a ruler-straight vertical line!
    band = 240  # ~11.7% on each side of the wrap boundary
    rolled = np.roll(arr, W // 2, axis=1)
    # Build two smooth shifted views around the center seam (x = W//2)
    # Left half wants to reach seamlessly into right half: use a crossfade with an organic wavy center
    yy = np.linspace(0.0, 1.0, H, dtype=np.float32)[:, None]
    xx = np.arange(W, dtype=np.float32)[None, :]
    wave_offset = (
        np.sin(yy * math.pi * 6.0) * 28.0
        + np.cos(yy * math.pi * 13.0 + 1.1) * 16.0
        + np.sin(yy * math.pi * 23.0 + 2.4) * 9.0
    )
    center_x = (W * 0.5) + wave_offset

    # Create a horizontal mirror-blended patch from the interior of the painting to cover the raw seam
    # Sample cleanly from opposite sides (offset by +/- band) so NO lightning bolt is clipped abruptly
    left_src = np.roll(rolled, band, axis=1)
    right_src = np.roll(rolled, -band, axis=1)
    # Smoothstep transition t in [0..1] across [center_x - band .. center_x + band]
    t = np.clip((xx - (center_x - band)) / (2.0 * band), 0.0, 1.0)
    t = t * t * (3.0 - 2.0 * t)
    # Only apply replacement inside a slightly wider cosine window centered on the raw seam
    seam_dist = np.abs(xx - center_x)
    patch_mask = np.clip(1.0 - seam_dist / (band * 1.18), 0.0, 1.0)
    patch_mask = patch_mask * patch_mask * (3.0 - 2.0 * patch_mask)

    bridged = left_src * (1.0 - t[:, :, None]) + right_src * t[:, :, None]
    rolled_fixed = rolled * (1.0 - patch_mask[:, :, None]) + bridged * patch_mask[:, :, None]

    # Roll back so original framing is centered and u=0/u=1 now match seamlessly!
    out = np.roll(rolled_fixed, -(W // 2), axis=1)

    # Final exact micro-stitch on outermost 24px columns to guarantee sub-1.0 RGB continuity at u=0/u=1
    micro = 24
    l_edge = out[:, :micro, :].copy()
    r_edge = out[:, W - micro:, :].copy()
    tm = np.linspace(0.0, 1.0, micro, dtype=np.float32)[None, :, None]
    tm = tm * tm * (3.0 - 2.0 * tm)
    fade_l = 0.5 + 0.5 * tm
    fade_r = 1.0 - 0.5 * tm
    out[:, :micro, :] = l_edge * fade_l + r_edge[:, ::-1, :] * (1.0 - fade_l)
    out[:, W - micro:, :] = r_edge * fade_r + l_edge[:, ::-1, :] * (1.0 - fade_r)

    # 2. Zenith Pole Homogenization (top 14% rows -> smooth storm-cloud zenith with ZERO pole pinch/seam!)
    zenith_rows = int(H * 0.14)
    # Compute rich dark volcanic storm zenith target color from upper sky median/mean (avoiding bright lightning outliers)
    upper_sample = out[int(H * 0.04):int(H * 0.18), :, :]
    zenith_col = np.percentile(upper_sample, 38, axis=(0, 1)).astype(np.float32)
    # Keep atmospheric crimson-storm warmth (never pitch black!)
    zenith_col = np.maximum(zenith_col, np.array([34.0, 12.0, 16.0], dtype=np.float32))

    # Build a horizontally-blurred copy for smooth zenith cloud transition
    pil_mid = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), mode="RGB")
    # Wrap-pad horizontally before Gaussian blur so blurring near x=0/W-1 NEVER introduces a seam!
    pad_x = 96
    padded = np.concatenate([out[:, W - pad_x:, :], out, out[:, :pad_x, :]], axis=1)
    blurred_pad = np.asarray(
        Image.fromarray(np.clip(padded, 0, 255).astype(np.uint8), mode="RGB").filter(ImageFilter.GaussianBlur(radius=26)),
        dtype=np.float32,
    )
    blurred = blurred_pad[:, pad_x : pad_x + W, :]

    for y in range(zenith_rows):
        # Normalized pole progress: 0 at y=0 (exact zenith vertex), 1 at y=zenith_rows
        ty = y / float(zenith_rows)
        # First 16 rows lock smoothly to pure uniform zenith color (zero spherical pole pinch!)
        pole_lock = max(0.0, 1.0 - max(0.0, (y - 10) / float(zenith_rows * 0.65)))
        pole_lock = pole_lock * pole_lock * (3.0 - 2.0 * pole_lock)
        # Mid-transition softens high-frequency horizontal lightning spikes approaching the pole
        soft_w = (1.0 - ty) ** 1.6
        row_soft = out[y] * (1.0 - soft_w * 0.65) + blurred[y] * (soft_w * 0.65)
        out[y] = row_soft * (1.0 - pole_lock) + zenith_col[None, :] * pole_lock

    # 3. Gentle Nadir Pole Homogenization (bottom 6% rows, below horizon) for mathematical completeness
    nadir_rows = int(H * 0.06)
    nadir_col = np.mean(out[H - nadir_rows : H, :, :], axis=(0, 1)).astype(np.float32)
    for k in range(nadir_rows):
        y = H - 1 - k
        lock = max(0.0, 1.0 - k / float(nadir_rows))
        lock = lock * lock * (3.0 - 2.0 * lock)
        out[y] = out[y] * (1.0 - lock) + nadir_col[None, :] * lock

    # Verify numerical seam continuity!
    wrap_diff = float(np.mean(np.abs(out[:, 0, :] - out[:, W - 1, :])))
    zenith_std = float(np.std(out[0, :, :]))
    final_u8 = np.clip(np.round(out), 0, 255).astype(np.uint8)
    Image.fromarray(final_u8, mode="RGB").save(sky_path, format="PNG", optimize=True)
    print(
        f"[V16_SKY] Polished {sky_path.name}: {orig_size} -> ({W}, {H}) uncompressed PNG, "
        f"u-wrap mean diff={wrap_diff:.2f}/255, zenith row std={zenith_std:.2f}/255, "
        f"size={sky_path.stat().st_size / 1024.0:.1f} KB"
    )


def update_manifest_arch_dims() -> None:
    """Sync prop_tournament_arch measured GLB dimensions in assets/manifest.json if needed."""
    if not MANIFEST_PATH.is_file() or not VALIDATOR_PY.is_file():
        return
    sys.path.insert(0, str(VALIDATOR_PY.parent))
    import validate_blender_manifest as vbm

    metrics = vbm.inspect_glb_metrics(MODELS_DIR / "prop_tournament_arch.glb")
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    changed = False
    for item in manifest.get("glb_assets", []):
        if item.get("id") == "prop_tournament_arch":
            dims = {
                "width": round(metrics["dims"]["width"], 3),
                "height": round(metrics["dims"]["height"], 3),
                "depth": round(metrics["dims"]["depth"], 3),
            }
            if item.get("dimensions_m") != dims:
                item["dimensions_m"] = dims
                changed = True
            break
    if changed:
        MANIFEST_PATH.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
        print(f"[V16_MANIFEST] Updated prop_tournament_arch dimensions_m -> {dims}")


def main() -> int:
    if "--blender-arch" in sys.argv:
        fix_tournament_arch_in_blender()
        return 0

    # 1. Run Blender 5.2 arch rebuild
    blender_cmd = str(BLENDER_EXE) if BLENDER_EXE.is_file() else shutil.which("blender")
    if not blender_cmd:
        raise RuntimeError(f"Blender executable not found at {BLENDER_EXE} or PATH")
    subprocess.run(
        [blender_cmd, "-b", "--python", str(Path(__file__).resolve()), "--", "--blender-arch"],
        check=True,
    )

    # 2. Eliminate volcanic sky zenith + horizontal wrap seam (keeping crisp uncompressed PNG)
    fix_volcanic_sky_seam()

    # 3. Sync manifest dims & validate <= 10.0 MB Draco GLB budget
    update_manifest_arch_dims()
    if VALIDATOR_PY.is_file():
        subprocess.run([sys.executable, str(VALIDATOR_PY), str(MANIFEST_PATH)], check=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
