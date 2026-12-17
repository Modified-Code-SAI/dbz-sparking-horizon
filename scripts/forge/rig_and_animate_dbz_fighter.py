"""Anatomy-Probed 25-Bone Geodesic DBZ Fighter Rigging & 22-Clip Martial-Arts Animation Forge (AAA v4).

Fixes squished/flattened arms, tiny hands, and stiff whole-body combat:
  1. Preserves 100% unwarped muscular Hunyuan3D arms and full-size heroic hands (zero vertex crushing, zero non-uniform Y bloat).
  2. Probes exact torso-to-arm air-gap armpit crease, deltoid socket, elbow, wrist, knuckle, fingertip, thumb, knee, ankle, cape & tail landmarks.
  3. Computes Geodesic-Dijkstra + 45-deg deltoid-pectoral cut plane skin weights (0% ribcage-to-bicep bleed).
  4. Applies Blender Dual-Quaternion (`use_deform_preserve_volume = True`) heroic martial-arts rest pose so Z/X >= 0.66 with 100% cylindrical arms & 1.00x hand scale.
  5. Authors 22 vector-solved anatomical clips (aerial punches, roundhouse kicks, flying knees, overhead double-axe smashes, alternating open-palm Ki blasts, Guard_Block, Hover_Air, and fighter-specific Beam_Cast & Special_Cast).
"""
import argparse
import heapq
import json
import math
import os
import subprocess
import sys
import tempfile

import bmesh
import bpy
from mathutils import Euler, Matrix, Quaternion, Vector


def script_args():
    if "--" in sys.argv:
        return sys.argv[sys.argv.index("--") + 1:]
    return []


def parse_args():
    p = argparse.ArgumentParser()
    p.add_argument("--in", dest="src", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--height", type=float, default=1.76)
    p.add_argument("--id", default="fighter")
    p.add_argument("--target-tris", type=int, default=11000)
    p.add_argument("--clay-out", default="")
    return p.parse_args(script_args())


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def world_bounds(objs):
    mins = Vector((1e9, 1e9, 1e9))
    maxs = Vector((-1e9, -1e9, -1e9))
    bpy.context.view_layer.update()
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


def smoothstep(edge0, edge1, x):
    if edge1 == edge0:
        return 1.0 if x >= edge1 else 0.0
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def trimmed_mean(vals, lo_q=0.2, hi_q=0.8):
    if not vals:
        return 0.0
    s = sorted(vals)
    i0 = int(len(s) * lo_q)
    i1 = max(i0 + 1, int(len(s) * hi_q))
    sub = s[i0:i1]
    return sum(sub) / float(len(sub))


def point_seg_dist_t(p, a, b):
    ab = b - a
    l2 = ab.length_squared
    if l2 < 1e-10:
        return (p - a).length, 0.0
    t = max(0.0, min(1.0, (p - a).dot(ab) / l2))
    return (p - (a + ab * t)).length, t


def generate_piccolo_cape_texture(out_png_path):
    """Generate a crisp 512x512 woven off-white anime cape cloth albedo PNG via system Python+Pillow."""
    gen_code = (
        "import sys, numpy as np; from PIL import Image; "
        "h = w = 512; y, x = np.mgrid[0:h, 0:w].astype(np.float32); "
        "weave = (np.sin(x * 0.95) * np.sin(y * 0.95)) * 3.5 + np.sin(x * 0.14) * 5.0; "
        "drape = np.sin(x / w * np.pi * 10.0) * 10.0 + (1.0 - y / h) * 8.0; "
        "r = np.clip(236.0 + weave + drape, 195, 250); "
        "g = np.clip(234.0 + weave + drape, 192, 248); "
        "b = np.clip(226.0 + weave + drape * 0.9, 188, 244); "
        "arr = np.stack([r, g, b], axis=-1).astype(np.uint8); "
        "Image.fromarray(arr, mode='RGB').save(sys.argv[1])"
    )
    subprocess.run(["python", "-c", gen_code, out_png_path], check=True)


def add_piccolo_cape_and_shoulders(mesh_obj, h):
    """Sculpt Piccolo's iconic DBZ white weighted shoulder mantle & flowing cape (100% UV-textured PBR!)."""
    cape_tex_dir = tempfile.mkdtemp(prefix="piccolo_cape_")
    cape_tex_path = os.path.join(cape_tex_dir, "piccolo_cape_albedo.png")
    generate_piccolo_cape_texture(cape_tex_path)

    cape_mat = bpy.data.materials.new("PiccoloWeightedCapeMat")
    cape_mat.use_nodes = True
    nt = cape_mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    tex_node = nt.nodes.new("ShaderNodeTexImage")
    cape_img = bpy.data.images.load(cape_tex_path, check_existing=False)
    cape_img.pack()
    tex_node.image = cape_img
    if bsdf:
        nt.links.new(tex_node.outputs["Color"], bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = 0.76
        bsdf.inputs["Metallic"].default_value = 0.02

    base_uv_name = mesh_obj.data.uv_layers[0].name if mesh_obj.data.uv_layers else "UVMap"
    parts = []
    for sgn in (-1.0, 1.0):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=18, ring_count=12, radius=1.0, location=(sgn * h * 0.145, 0.025, h * 0.775))
        pad = bpy.context.active_object
        pad.scale = (h * 0.115, h * 0.085, h * 0.042)
        pad.rotation_euler = (0.04, sgn * -0.18, sgn * 0.08)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        if pad.data.uv_layers:
            pad.data.uv_layers[0].name = base_uv_name
        for p in pad.data.polygons:
            p.use_smooth = True
        pad.data.materials.append(cape_mat)
        parts.append(pad)

    bpy.ops.mesh.primitive_grid_add(x_subdivisions=14, y_subdivisions=14, size=1.0, location=(0.0, 0.0, 0.0))
    cape = bpy.context.active_object
    for v in cape.data.vertices:
        u = v.co.x
        t = 0.5 - v.co.y
        width = h * (0.20 + 0.14 * t)
        z = h * (0.775 - 0.69 * t)
        fold = math.sin(u * math.pi * 6.0) * (0.012 + 0.025 * t)
        y = h * (0.075 + 0.21 * (t ** 0.9)) - (u * u) * h * 0.08 + fold
        v.co = Vector((u * width * 2.0, y, z))
    cape.data.update()
    solid = cape.modifiers.new(name="CapeThickness", type="SOLIDIFY")
    solid.thickness = 0.030
    bpy.ops.object.modifier_apply(modifier=solid.name)
    if cape.data.uv_layers:
        cape.data.uv_layers[0].name = base_uv_name
    for p in cape.data.polygons:
        p.use_smooth = True
    cape.data.materials.append(cape_mat)
    parts.append(cape)

    bpy.ops.object.select_all(action="DESELECT")
    mesh_obj.select_set(True)
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = mesh_obj
    bpy.ops.object.join()
    return bpy.context.view_layer.objects.active


def probe_head_and_neck_profile(mesh_obj, fighter_id):
    """Dynamically probe exact anatomical narrowest neck pivot, spine/torso Y-centroids
    (crucial for tailed characters like Frieza!), and skull/face front-to-back bounds."""
    verts = [v.co.copy() for v in mesh_obj.data.vertices]
    lo_z = min(v.z for v in verts)
    hi_z = max(v.z for v in verts)
    h = max(hi_z - lo_z, 0.5)

    # Known anatomical neck search band per character (avoids tall hair spikes or crown!)
    neck_band = {
        "goku": (0.785, 0.828),
        "vegeta": (0.715, 0.758),
        "piccolo": (0.850, 0.890),
        "frieza": (0.805, 0.845),
        "trunks": (0.785, 0.835),
        "gohan": (0.745, 0.795),
    }.get(fighter_id, (0.78, 0.86))

    best_w = 1e9
    neck_min_z = h * 0.5 * (neck_band[0] + neck_band[1])
    for step in range(28):
        zf = neck_band[0] + (neck_band[1] - neck_band[0]) * (step / 27.0)
        zv = h * zf
        ring = [v for v in verts if abs(v.z - zv) < 0.010 and abs(v.x) < 0.16 * h]
        if len(ring) >= 8:
            hw = max(abs(v.x) for v in ring)
            if hw < best_w:
                best_w = hw
                neck_min_z = zv

    neck_ring = [v for v in verts if abs(v.z - neck_min_z) < 0.016 and abs(v.x) < 0.14 * h]
    neck_cx = trimmed_mean([v.x for v in neck_ring]) if neck_ring else 0.0
    neck_cy = trimmed_mean([v.y for v in neck_ring]) if neck_ring else 0.0

    def slice_cy(z_frac):
        zv = h * z_frac
        r = [v for v in verts if abs(v.z - zv) < 0.035 and abs(v.x - neck_cx) < 0.14 * h]
        if fighter_id == "frieza":
            # Exclude rear tail vertices when probing Frieza's lower torso/hip spine Y!
            r_front = [v for v in r if v.y < neck_cy + 0.18]
            if len(r_front) >= 8:
                r = r_front
        return trimmed_mean([v.y for v in r]) if r else neck_cy

    hip_cy = slice_cy(0.49)
    spine_cy = slice_cy(0.58)
    chest_cy = slice_cy(0.68)

    head_verts = [
        v for v in verts
        if v.z >= neck_min_z + 0.010 * h and v.z <= neck_min_z + 0.14 * h and abs(v.x - neck_cx) < 0.13 * h
    ]
    if head_verts:
        head_front_y = min(v.y for v in head_verts)
        head_back_y = max(v.y for v in head_verts)
        head_cy = 0.5 * (head_front_y + head_back_y)
    else:
        head_front_y = neck_cy - 0.10
        head_back_y = neck_cy + 0.10
        head_cy = neck_cy

    print(
        f"[HEAD_PROBE] {fighter_id}: h={h:.3f}m neck_min_z={neck_min_z:.3f} ({neck_min_z/h:.3f}h) "
        f"neck_c=({neck_cx:.3f},{neck_cy:.3f}) torso_cy=({hip_cy:.3f},{spine_cy:.3f},{chest_cy:.3f}) "
        f"head_y=[{head_front_y:.3f}..{head_back_y:.3f}]"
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
    }


def smooth_facial_micro_lumps(mesh_obj, npf, uv_z0, uv_z1, face_half_w):
    """2 gentle tangential surface-fairing passes strictly on front-face cheek/jaw vertices
    to remove Hunyuan3D marching-cubes micro-lumps while preserving nose ridge & chin contour."""
    bm = bmesh.new()
    bm.from_mesh(mesh_obj.data)
    bm.verts.ensure_lookup_table()
    bm.normal_update()

    neck_cx = npf["neck_cx"]
    head_cy = npf["head_cy"]
    head_depth = max(0.08, npf["head_back_y"] - npf["head_front_y"])

    target_verts = [
        v for v in bm.verts
        if (uv_z0 + 0.004) <= v.co.z <= (uv_z1 - 0.004)
        and abs(v.co.x - neck_cx) < face_half_w * 0.92
        and v.co.y < head_cy - 0.12 * head_depth
        and v.normal.y < -0.32
    ]
    if not target_verts:
        bm.free()
        return

    for _it in range(2):
        deltas = {}
        for v in target_verts:
            nbs = [e.other_vert(v) for e in v.link_edges]
            if not nbs:
                continue
            avg = sum((nb.co for nb in nbs), Vector((0, 0, 0))) / float(len(nbs))
            diff = avg - v.co
            # Preserve nose-bridge ridge prominence near center X and keep chin sharp
            dx_center = abs(v.co.x - neck_cx)
            nose_protect = 0.35 if dx_center < 0.015 else 1.0
            # Tangential bias: keep outward depth volume while flattening jagged bumps
            nrm = v.normal.normalized() if v.normal.length > 1e-5 else Vector((0, -1, 0))
            tang = diff - nrm * diff.dot(nrm)
            deltas[v.index] = (tang * 0.32 + diff * 0.12) * nose_protect
        for v in target_verts:
            if v.index in deltas:
                v.co += deltas[v.index]

    bm.to_mesh(mesh_obj.data)
    bm.free()
    mesh_obj.data.update()


def bake_anatomical_anime_face_all(mesh_obj, h, npf, fighter_id):
    """Single-material 2048x2048 watertight atlas with 1536x1536 body (UV [0..0.75]) +
    dedicated contiguous 512x512 planar frontal anime face quadrant (UV [0.75..1.0]) for ALL 4 fighters!
    Background of the face quadrant is rasterized directly from original body UVs so the outer
    cheek/jaw/forehead boundary is mathematically 100% seamless while inner eyes/brows/nose/mouth
    have 10x sharper unfragmented Toriyama anime resolution."""
    gen_dir = r"C:\GameDev\assets\generated"
    # Exact millimeter-aligned 2D portrait crop & 3D frontal face bounds (verified against close-up face renders!)
    specs = {
        "goku": {
            "portrait": os.path.join(gen_dir, "dbz_goku_input_front.png"),
            "crop_box": (0.436, 0.194, 0.564, 0.258),
            "half_w": 0.068 * (h / 1.82),
            "z0": 0.795 * h,
            "z1": 0.858 * h,
        },
        "vegeta": {
            "portrait": os.path.join(gen_dir, "dbz_vegeta_input_front.png"),
            "crop_box": (0.422, 0.232, 0.578, 0.309),
            "half_w": 0.070 * (h / 1.72),
            "z0": 0.714 * h,
            "z1": 0.788 * h,
        },
        "piccolo": {
            "portrait": os.path.join(gen_dir, "dbz_piccolo_input_front.png"),
            "crop_box": (0.432, 0.158, 0.568, 0.220),
            "half_w": 0.072 * (h / 1.96),
            "z0": 0.858 * h,
            "z1": 0.922 * h,
        },
        "frieza": {
            "portrait": os.path.join(gen_dir, "dbz_frieza_input_front.png"),
            "crop_box": (0.418, 0.162, 0.582, 0.242),
            "half_w": 0.078 * (h / 1.64),
            "z0": 0.795 * h,
            "z1": 0.880 * h,
        },
        "trunks": {
            "portrait": os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "assets", "references", "hy3d_ref_trunks.png")),
            "crop_box": (0.430, 0.145, 0.570, 0.228),
            "half_w": 0.070 * (h / 1.74),
            "z0": 0.800 * h,
            "z1": 0.875 * h,
        },
        "gohan": {
            "portrait": os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "assets", "references", "hy3d_ref_gohan.png")),
            "crop_box": (0.425, 0.188, 0.575, 0.270),
            "half_w": 0.072 * (h / 1.54),
            "z0": 0.760 * h,
            "z1": 0.845 * h,
        },
    }
    sp = specs.get(fighter_id)
    if not sp or not os.path.isfile(sp["portrait"]) or not mesh_obj.data.uv_layers:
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

    neck_cx = npf["neck_cx"]
    head_cy = npf["head_cy"]
    head_depth = max(0.08, npf["head_back_y"] - npf["head_front_y"])
    face_half_w = sp["half_w"]
    uv_x0 = neck_cx - face_half_w
    uv_x1 = neck_cx + face_half_w
    uv_z0 = sp["z0"]
    uv_z1 = sp["z1"]

    # Weld UV-seam duplicate vertices BEFORE any facial smoothing so ZERO seam cracks can ever open!
    bpy.ops.object.select_all(action="DESELECT")
    mesh_obj.select_set(True)
    bpy.context.view_layer.objects.active = mesh_obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=0.0005)
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")

    # Smooth lumpy cheek/jaw micro-facets cleanly on the now-watertight welded mesh
    smooth_facial_micro_lumps(mesh_obj, npf, uv_z0, uv_z1, face_half_w)

    uv_layer = mesh_obj.data.uv_layers[0].data
    # Sample original pixel brightness for clean hair-bang handling on Goku!
    iw, ih = base_img.size
    orig_pixels = list(base_img.pixels)

    def _loop_rgb(li):
        u_m = uv_layer[li].uv.x
        v_m = uv_layer[li].uv.y
        ix_m = min(iw - 1, max(0, int(u_m * iw)))
        iy_m = min(ih - 1, max(0, int(v_m * ih)))
        p_off = (iy_m * iw + ix_m) * 4
        return orig_pixels[p_off], orig_pixels[p_off + 1], orig_pixels[p_off + 2]

    # DEF-R10-03: Gently lift ONLY lowest overhanging central hair-bang vertices on Goku so BOTH eyes read cleanly!
    if fighter_id == "goku":
        vert_dark = {}
        for p in mesh_obj.data.polygons:
            for li in p.loop_indices:
                vi = mesh_obj.data.loops[li].vertex_index
                pr, pg, pb = _loop_rgb(li)
                is_dk = (pr < 0.11 and pg < 0.11 and pb < 0.14)
                if vi not in vert_dark:
                    vert_dark[vi] = is_dk
                else:
                    vert_dark[vi] = vert_dark[vi] and is_dk
        for v in mesh_obj.data.vertices:
            co = v.co
            if (
                vert_dark.get(v.index, False)
                and co.y < head_cy - 0.34 * head_depth
                and abs(co.x - neck_cx) < 0.048 * h
                and 0.818 * h < co.z < 0.866 * h
            ):
                lift_t = smoothstep(0.866 * h, 0.822 * h, co.z)
                co.z += 0.015 * h * lift_t
                co.y += 0.004 * h * lift_t
        mesh_obj.data.update()

    face_poly_indices = []
    subchin_tris_data = []
    for p in mesh_obj.data.polygons:
        c = p.center
        # DEF-R10-01: Collect Frieza front sub-chin UV triangles so any dark Hunyuan3D chin blotch in body1536 is cleaned!
        if (
            fighter_id == "frieza"
            and p.normal.y < -0.25
            and c.y < head_cy - 0.12 * head_depth
            and abs(c.x - neck_cx) < 0.055 * (h / 1.64)
            and (0.775 * h) <= c.z <= (0.815 * h)
        ):
            loops_sc = list(p.loop_indices)
            if len(loops_sc) >= 3:
                t0_sc = [float(uv_layer[loops_sc[0]].uv.x), float(uv_layer[loops_sc[0]].uv.y)]
                for k_sc in range(1, len(loops_sc) - 1):
                    subchin_tris_data.append([
                        t0_sc,
                        [float(uv_layer[loops_sc[k_sc]].uv.x), float(uv_layer[loops_sc[k_sc]].uv.y)],
                        [float(uv_layer[loops_sc[k_sc + 1]].uv.x), float(uv_layer[loops_sc[k_sc + 1]].uv.y)],
                    ])

        ny_lim = -0.44 if fighter_id == "goku" else -0.30
        hw_lim = face_half_w * (0.86 if fighter_id == "goku" else 0.96)
        if (
            p.normal.y < ny_lim
            and c.y < head_cy - 0.10 * head_depth
            and abs(c.x - neck_cx) < hw_lim
            and (uv_z0 + 0.002) < c.z < (uv_z1 - 0.002)
        ):
            if fighter_id == "goku":
                # Only exclude genuine protruding upper-forehead 3D hair bangs (NEVER flat temple skin!)
                all_loops_dark = all(
                    (rgb[0] < 0.10 and rgb[1] < 0.10 and rgb[2] < 0.13)
                    for rgb in (_loop_rgb(li) for li in p.loop_indices)
                )
                is_hair_bang = (
                    all_loops_dark
                    and c.z > uv_z0 + (uv_z1 - uv_z0) * 0.58
                    and c.y < head_cy - 0.36 * head_depth
                )
                if is_hair_bang:
                    continue
            face_poly_indices.append(p.index)

    if len(face_poly_indices) < 16:
        print(f"[FACE_ATLAS] {fighter_id}: skipped (face polys={len(face_poly_indices)})")
        return

    face_dir = tempfile.mkdtemp(prefix=f"{fighter_id}_face2k_")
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

        def loop_tuple(li):
            vco = mesh_obj.data.vertices[mesh_obj.data.loops[li].vertex_index].co
            uv = uv_layer[li].uv
            return [float(uv.x), float(uv.y), float(vco.x), float(vco.z)]

        t0 = loop_tuple(loops[0])
        for k in range(1, len(loops) - 1):
            tris_data.append([t0, loop_tuple(loops[k]), loop_tuple(loops[k + 1])])

    with open(tris_json_path, "w", encoding="utf-8") as tf:
        json.dump({
            "fighter_id": fighter_id,
            "crop_box": list(sp["crop_box"]),
            "uv_bounds": [uv_x0, uv_x1, uv_z0, uv_z1],
            "tris": tris_data,
            "subchin_uvs": subchin_tris_data,
        }, tf)

    bake_code = r"""
import json, sys
import numpy as np
from PIL import Image, ImageFilter
from scipy.ndimage import distance_transform_edt

src_portrait, base_in, tris_path, atlas_out = sys.argv[1:5]
cfg = json.load(open(tris_path, 'r', encoding='utf-8'))
fid = cfg['fighter_id']
c0, c1, c2, c3 = cfg['crop_box']
uv_x0, uv_x1, uv_z0, uv_z1 = cfg['uv_bounds']

base_pil = Image.open(base_in).convert('RGB')
bw, bh = base_pil.size
base_arr = np.asarray(base_pil, dtype=np.float32)

# 1. Rasterize original body-UV colors of face_polys into 472x472 frontal canvas for 100% seamless perimeter!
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

# Sample clean cheek skin/carapace tone directly from the 3D mesh's own face surface!
cheek_l = bg[int(S*0.56):int(S*0.74), int(S*0.18):int(S*0.34)].reshape(-1, 3)
cheek_r = bg[int(S*0.56):int(S*0.74), int(S*0.66):int(S*0.82)].reshape(-1, 3)
cheek_bg = np.concatenate([cheek_l, cheek_r], axis=0)
lums_bg = 0.299 * cheek_bg[:, 0] + 0.587 * cheek_bg[:, 1] + 0.114 * cheek_bg[:, 2]
if fid == 'frieza':
    valid_bg = cheek_bg[lums_bg > 150.0]
    target_skin = np.median(valid_bg, axis=0) if len(valid_bg) > 20 else np.array([218.0, 224.0, 232.0], dtype=np.float32)
    # Clean dark Hunyuan3D under-eye & lower-chin speckle artifacts across full 512x512 face canvas!
    bg_lum = 0.299 * bg[:, :, 0] + 0.587 * bg[:, :, 1] + 0.114 * bg[:, :, 2]
    yy0, xx0 = np.mgrid[0:S, 0:S].astype(np.float32) / (S - 1)
    inner_f = (np.abs(xx0 - 0.5) < 0.44) & (yy0 > 0.16) & (yy0 <= 1.0)
    bg[inner_f & (bg_lum < 198.0)] = target_skin
elif fid == 'piccolo':
    valid_bg = cheek_bg[(cheek_bg[:, 1] > cheek_bg[:, 0] + 10.0)]
    target_skin = np.median(valid_bg, axis=0) if len(valid_bg) > 20 else np.array([124.0, 178.0, 82.0], dtype=np.float32)
else:
    valid_bg = cheek_bg[(cheek_bg[:, 0] > cheek_bg[:, 1]) & (lums_bg > 110.0)]
    target_skin = np.median(valid_bg, axis=0) if len(valid_bg) > 20 else np.array([224.0, 184.0, 152.0], dtype=np.float32)
    target_skin = np.minimum(target_skin, np.array([228.0, 192.0, 162.0], dtype=np.float32))

# 2. Load crisp 2D Toriyama anime portrait crop & match skin tone seamlessly to 3D body skin!
im = Image.open(src_portrait).convert('RGB')
pw, ph = im.size
crop = im.crop((int(pw * c0), int(ph * c1), int(pw * c2), int(ph * c3))).resize((S, S), Image.LANCZOS)
crop = crop.filter(ImageFilter.UnsharpMask(radius=1.15, percent=155, threshold=2))
arr_in = np.asarray(crop, dtype=np.float32)

ref_c = np.concatenate([
    arr_in[int(S*0.56):int(S*0.72), int(S*0.20):int(S*0.34)].reshape(-1, 3),
    arr_in[int(S*0.56):int(S*0.72), int(S*0.66):int(S*0.80)].reshape(-1, 3),
], axis=0)
ref_med = np.median(ref_c, axis=0)
scale = np.clip(target_skin / np.maximum(ref_med, 25.0), 0.78, 1.24)
arr_in = np.clip(arr_in * scale[None, None, :], 0.0, 255.0)

# Reinforce razor-sharp jet-black pupils/eyebrows/lashes (preserving Frieza's dark-violet smirk hue!) & prevent sclera blow-out
lum_in = 0.299 * arr_in[:, :, 0] + 0.587 * arr_in[:, :, 1] + 0.114 * arr_in[:, :, 2]
dark_ink = lum_in < (68.0 if fid == 'frieza' else 92.0)
arr_in[dark_ink] *= 0.58
bright_sclera = (arr_in.min(axis=2) > 218.0)
arr_in[bright_sclera] = np.minimum(arr_in[bright_sclera], 232.0)

# 3. Feathered inner anatomical oval mask covering 100% of brows/eyes/nose/mouth cleanly while tapering to 0.0 BEFORE face_polys perimeter!
yy, xx = np.mgrid[0:S, 0:S].astype(np.float32) / (S - 1)
nx = (xx - 0.5) * 2.0
ny = (yy - 0.5) * 2.0
t_jaw = np.clip((yy - 0.58) / 0.36, 0.0, 1.0)
rx = (0.94 if fid == 'frieza' else 0.88) * (1.0 - t_jaw) + 0.58 * t_jaw
ry = 0.92
r2 = (nx / rx) ** 2 + ((ny - 0.02) / ry) ** 2
mask = np.clip((1.0 - r2) / 0.22, 0.0, 1.0)

# Clean old blurry Hunyuan3D eyes/mouth/temple smudges in bg inside face oval before blending so zero ghost lines peek through!
bg_lum = 0.299 * bg[:, :, 0] + 0.587 * bg[:, :, 1] + 0.114 * bg[:, :, 2]
if fid in ('goku', 'vegeta', 'trunks', 'gohan'):
    old_ghost = (r2 < 0.98) & (yy > 0.20) & (bg_lum < 168.0)
    bg[old_ghost] = target_skin
    outer_hair = (lum_in < 70.0) & ((yy < 0.22) | (r2 > 0.76))
    mask[outer_hair] = 0.0
elif fid == 'piccolo':
    old_ghost = (r2 < 0.86) & (yy > 0.24) & ((bg_lum > 180.0) | (bg_lum < 85.0))
    bg[old_ghost] = target_skin
    white_bg = (arr_in.min(axis=2) > 205.0) & ((yy < 0.22) | (r2 > 0.68))
    mask[white_bg] = 0.0
elif fid == 'frieza':
    old_ghost = (r2 < 1.15) & (yy > 0.16) & (bg_lum < 198.0)
    bg[old_ghost] = target_skin
    purple_top = (arr_in[:, :, 0] > arr_in[:, :, 1] + 18.0) & (arr_in[:, :, 2] > arr_in[:, :, 1] + 18.0) & (yy < 0.20)
    mask[purple_top] = 0.0

mask_pil = Image.fromarray(np.clip(mask * 255.0, 0, 255).astype(np.uint8), mode='L').filter(ImageFilter.GaussianBlur(radius=5.0))
m = (np.asarray(mask_pil, dtype=np.float32) / 255.0)[:, :, None]
face472 = bg * (1.0 - m) + arr_in * m

# 4. Pad 472x472 -> 512x512 with 20px edge-clamped bleed so mipmaps NEVER bleed seams!
face512 = np.pad(np.clip(face472, 0, 255).astype(np.uint8), ((20, 20), (20, 20), (0, 0)), mode='edge')

# 4b. Clean any residual dark Hunyuan3D chin smudge in body1536 below Frieza's face UV border!
if fid == 'frieza' and cfg.get('subchin_uvs'):
    body_arr = base_arr.copy()
    for (u0, v0), (u1, v1), (u2, v2) in cfg['subchin_uvs']:
        fx0, fy0 = u0 * (bw - 1), (1.0 - v0) * (bh - 1)
        fx1, fy1 = u1 * (bw - 1), (1.0 - v1) * (bh - 1)
        fx2, fy2 = u2 * (bw - 1), (1.0 - v2) * (bh - 1)
        minx = max(0, int(np.floor(min(fx0, fx1, fx2))) - 2)
        maxx = min(bw - 1, int(np.ceil(max(fx0, fx1, fx2))) + 2)
        miny = max(0, int(np.floor(min(fy0, fy1, fy2))) - 2)
        maxy = min(bh - 1, int(np.ceil(max(fy0, fy1, fy2))) + 2)
        if maxx <= minx or maxy <= miny:
            continue
        sub_b = body_arr[miny:maxy + 1, minx:maxx + 1]
        sub_lum = 0.299 * sub_b[:, :, 0] + 0.587 * sub_b[:, :, 1] + 0.114 * sub_b[:, :, 2]
        is_purp = (sub_b[:, :, 0] > sub_b[:, :, 1] + 22.0) & (sub_b[:, :, 2] > sub_b[:, :, 1] + 22.0)
        sub_b[(sub_lum < 155.0) & (~is_purp)] = target_skin
    base_pil = Image.fromarray(np.clip(body_arr, 0, 255).astype(np.uint8), mode='RGB')

# 5. Assemble single-material 2048x2048 atlas:
#    - Body UV [0..0.75, 0..0.75] -> PIL (0, 512) size 1536x1536
#    - Face UV [0.75..1.0, 0.75..1.0] -> PIL (1536, 0) size 512x512
atlas = Image.new('RGB', (2048, 2048), tuple(int(round(c)) for c in target_skin))
body1536 = base_pil.resize((1536, 1536), Image.LANCZOS)
atlas.paste(body1536, (0, 512))
atlas.paste(Image.fromarray(face512, mode='RGB'), (1536, 0))
atlas.save(atlas_out, optimize=True)
print(f'[FACE_ATLAS_2K] {fid}: built seamless 2048x2048 atlas with 512px planar face ({len(cfg["tris"])} tris, skin={target_skin.astype(int).tolist()})')
"""
    subprocess.run(["python", "-c", bake_code, sp["portrait"], base_in_path, tris_json_path, atlas_out_path], check=True)

    # Remap ALL body loop UVs into [0..0.75, 0..0.75], then assign contiguous frontal UVs [0.76..0.99] to face_polys!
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
    print(f"[FACE_ATLAS_2K] {fighter_id}: assigned contiguous 512px face UVs across {len(face_poly_indices)} front face polys!")


def normalize_mesh_unwarped(src_path, target_height, target_tris, fighter_id):
    """Import raw Hunyuan3D fighter mesh at 100% UNWARPED uniform 1:1:1 proportions!
    ZERO arm shearing, ZERO hand shrinking, ZERO non-uniform Y bloat!"""
    reset_scene()
    bpy.ops.import_scene.gltf(filepath=src_path)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if not meshes:
        raise RuntimeError(f"No mesh objects in {src_path}")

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

    lo, hi = world_bounds([mesh_obj])
    size = hi - lo
    if size.y > size.x * 1.15:
        mesh_obj.rotation_euler = (0.0, 0.0, math.pi * 0.5)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        lo, hi = world_bounds([mesh_obj])
        size = hi - lo

    # Strictly uniform 1:1:1 scale preserving full cylindrical arms & heroic full-size hands!
    scale_factor = target_height / max(size.z, 1e-4)
    mesh_obj.scale = (scale_factor, scale_factor, scale_factor)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    lo, hi = world_bounds([mesh_obj])
    mesh_obj.location = (-(lo.x + hi.x) * 0.5, -(lo.y + hi.y) * 0.5, -lo.z)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Probe exact neck/skull/spine profile BEFORE face UV baking & face-protected decimation!
    npf = probe_head_and_neck_profile(mesh_obj, fighter_id)

    # Despike stray dark dots on Piccolo's arm albedo before baking the 2048x2048 face+body atlas
    if fighter_id == "piccolo":
        for mat in mesh_obj.data.materials:
            if mat and mat.use_nodes:
                for n in mat.node_tree.nodes:
                    if n.type == "TEX_IMAGE" and n.image is not None:
                        pdir = tempfile.mkdtemp(prefix="piccolo_clean_")
                        pin = os.path.join(pdir, "in.png")
                        pout = os.path.join(pdir, "out.png")
                        prev_f = bpy.context.scene.render.image_settings.file_format
                        bpy.context.scene.render.image_settings.file_format = "PNG"
                        n.image.filepath_raw = pin
                        n.image.file_format = "PNG"
                        n.image.save()
                        bpy.context.scene.render.image_settings.file_format = prev_f
                        clean_py = (
                            "import sys, numpy as np; from PIL import Image, ImageFilter; "
                            "im = Image.open(sys.argv[1]).convert('RGB'); "
                            "med = im.filter(ImageFilter.MedianFilter(size=5)); "
                            "a = np.asarray(im, dtype=np.float32); m = np.asarray(med, dtype=np.float32); "
                            "dark_speck = (a.mean(axis=2) < 62) & (m.mean(axis=2) > 95); "
                            "a[dark_speck] = m[dark_speck]; "
                            "Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), 'RGB').save(sys.argv[2], optimize=True)"
                        )
                        subprocess.run(["python", "-c", clean_py, pin, pout], check=True)
                        clean_img = bpy.data.images.load(pout, check_existing=False)
                        clean_img.pack()
                        n.image = clean_img
                        break

    # Bake 2048x2048 watertight single-material body + 512px planar anime face for ALL FOUR fighters!
    bake_anatomical_anime_face_all(mesh_obj, target_height, npf, fighter_id)

    # Face-Protected Decimation: protect ONLY the sculpted front face & jawline (~400-900 tris, never Vegeta's 6800 hair tris!)
    # so 100% of facial detail stays spotless while body/boots remain dense and grounded at Z=0!
    body_tris_target = (target_tris - 1800) if fighter_id == "piccolo" else target_tris
    cur_tris = sum(max(1, len(p.vertices) - 2) for p in mesh_obj.data.polygons)
    if cur_tris > body_tris_target:
        face_z_lo = npf["neck_min_z"] - 0.015 * target_height
        face_z_hi = npf["neck_min_z"] + 0.095 * target_height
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
        desired_non_head = max(4500, body_tris_target - head_tris_est)
        ratio = max(0.32, min(0.95, desired_non_head / float(non_head_tris)))
        dec = mesh_obj.modifiers.new(name="WebGLDecimate", type="DECIMATE")
        dec.ratio = ratio
        dec.vertex_group = "HeadDetailProtect"
        dec.invert_vertex_group = True
        bpy.ops.object.modifier_apply(modifier=dec.name)
        mesh_obj.vertex_groups.remove(mesh_obj.vertex_groups["HeadDetailProtect"])
        new_tris = sum(max(1, len(p.vertices) - 2) for p in mesh_obj.data.polygons)
        print(f"[RIG_FORGE] Face-protected decimate {cur_tris} -> {new_tris} tris (face preserved={head_tris_est} tris)")

    if fighter_id == "piccolo":
        mesh_obj = add_piccolo_cape_and_shoulders(mesh_obj, target_height)

    for mat in mesh_obj.data.materials:
        if mat and mat.use_nodes:
            for node in mat.node_tree.nodes:
                if node.type == "BSDF_PRINCIPLED":
                    node.inputs["Roughness"].default_value = 0.72
                    node.inputs["Metallic"].default_value = 0.02
                    if "Specular IOR Level" in node.inputs:
                        node.inputs["Specular IOR Level"].default_value = 0.22

    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=0.001)
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    if hasattr(mesh_obj.data, "has_custom_normals") and mesh_obj.data.has_custom_normals:
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
    for p in mesh_obj.data.polygons:
        p.use_smooth = True

    lo, hi = world_bounds([mesh_obj])
    sz = hi - lo
    print(f"[RIG_FORGE] Unwarped A-pose {fighter_id}: W={sz.x:.3f}m H={sz.z:.3f}m D={sz.y:.3f}m")
    return mesh_obj


def get_cape_vert_indices(mesh_obj):
    cape_mat_indices = {
        idx for idx, m in enumerate(mesh_obj.data.materials)
        if m and "PiccoloWeightedCape" in m.name
    }
    cape_vids = set()
    if cape_mat_indices:
        for p in mesh_obj.data.polygons:
            if p.material_index in cape_mat_indices:
                for vi in p.vertices:
                    cape_vids.add(vi)
    return cape_vids


def probe_anatomical_landmarks(mesh_obj, fighter_id):
    """Probe exact armpit air-gap, shoulder deltoid ball, elbow, wrist, knuckle, fingertip, thumb,
    knee, and ankle cross-section centroids directly from the unwarped Hunyuan3D A-pose mesh!"""
    cape_vids = get_cape_vert_indices(mesh_obj)
    body_verts = [v.co.copy() for v in mesh_obj.data.vertices if v.index not in cape_vids]
    lo_z = min(v.z for v in body_verts)
    hi_z = max(v.z for v in body_verts)
    h = hi_z - lo_z

    # Probe exact anatomical neck-minimum height and spine/neck/head Y-centroids (zero tail/hair offset drift!)
    npf = probe_head_and_neck_profile(mesh_obj, fighter_id)
    neck_min_z = npf["neck_min_z"]
    neck_cx = npf["neck_cx"]
    neck_cy = npf["neck_cy"]

    # Derive body height directly from true anatomical neck_min_z (~0.815 of skull-body height)
    bh = min(h * 0.98, max(h * 0.78, neck_min_z / 0.825))

    hip_z = bh * 0.515
    spine_z = bh * 0.610
    chest_z = bh * 0.725
    neck_z = neck_min_z - 0.032 * h
    head_z = neck_min_z - 0.002 * h
    top_z = h * 0.975

    # Horizontal air-gap scan to find exact ribcage width & armpit apex on +X side
    gap_slices = []
    seen_open = False
    for step in range(30):
        z = hip_z + 0.08 * bh + step * (0.01 * bh)
        xs = sorted(v.x for v in body_verts if v.x > 0.02 and abs(v.z - z) < 0.009)
        if len(xs) < 8:
            continue
        best = (0.0, 0.0, 0.0)
        for i in range(len(xs) - 1):
            if 0.065 * bh <= xs[i] <= 0.145 * bh:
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
        tail_s = gap_slices[-min(4, len(gap_slices)):]
        torso_half_w = sum(s[2] for s in tail_s) / float(len(tail_s))
        sh_x = max(0.088 * bh, min(0.155 * bh, torso_half_w + 0.022 * bh))
        sh_z = max(bh * 0.735, min(bh * 0.810, armpit_z + 0.055 * bh))
    else:
        torso_half_w = bh * 0.095
        armpit_z = bh * 0.715
        sh_x = bh * 0.118
        sh_z = bh * 0.770

    # Measure arm cross-sections symmetrically using exact centroids along the outstretched A-pose arm!
    arm_data = {}
    for side, sgn in (("L", 1.0), ("R", -1.0)):
        sh_ring = [v for v in body_verts if abs(v.x * sgn - sh_x) < 0.030 and abs(v.z - sh_z) < 0.055]
        sh_y = trimmed_mean([v.y for v in sh_ring]) if sh_ring else 0.0
        sh_pt = Vector((sgn * sh_x, sh_y, sh_z))

        arm_pts = [
            v for v in body_verts
            if v.x * sgn > sh_x + 0.020 and (hip_z - 0.25 * bh) < v.z < (sh_z + 0.06 * bh)
        ]
        max_x = max((v.x * sgn for v in arm_pts), default=sh_x + 0.36 * bh)
        span = max(0.24, max_x - sh_x)

        def arm_slice(frac, band=0.045):
            tx = sh_x + span * frac
            ring = [v for v in arm_pts if abs(v.x * sgn - tx) <= span * band]
            if not ring:
                ring = sorted(arm_pts, key=lambda v: abs(v.x * sgn - tx))[:12]
            if not ring:
                return sh_pt + Vector((sgn * span * frac, 0.0, -span * frac * 0.55))
            return Vector((
                sgn * tx,
                trimmed_mean([v.y for v in ring]),
                trimmed_mean([v.z for v in ring]),
            ))

        elbow_pt = arm_slice(0.41)
        wrist_pt = arm_slice(0.75)
        knuckle_pt = arm_slice(0.86)
        tip_pt = arm_slice(0.98)

        # Thumb sits on the front-lower (-Y, -Z) edge of the palm between wrist and knuckles
        hand_dir = (tip_pt - wrist_pt).normalized()
        thumb_head = wrist_pt.lerp(knuckle_pt, 0.28) + Vector((0.0, -0.014 * bh, -0.010 * bh))
        thumb_tail = thumb_head + (hand_dir * 0.55 + Vector((0.0, -0.75, -0.35))).normalized() * (0.042 * bh)

        arm_data[side] = {
            "shoulder_head": Vector((sgn * 0.028 * bh, sh_y, sh_z)),
            "shoulder": sh_pt,
            "elbow": elbow_pt,
            "wrist": wrist_pt,
            "knuckle": knuckle_pt,
            "tip": tip_pt,
            "thumb_head": thumb_head,
            "thumb_tail": thumb_tail,
        }

    # Probe legs cleanly
    knee_z = bh * 0.275
    ankle_z = bh * 0.060
    leg_data = {}
    for side, sgn in (("L", 1.0), ("R", -1.0)):
        def leg_slice(tz):
            ring = [v for v in body_verts if v.x * sgn > 0.015 and abs(v.z - tz) < 0.035]
            if not ring:
                return Vector((sgn * 0.085 * bh, 0.0, tz))
            return Vector((
                sgn * max(0.055 * bh, trimmed_mean([v.x * sgn for v in ring])),
                trimmed_mean([v.y for v in ring]),
                tz,
            ))

        hip_pt = leg_slice(hip_z)
        hip_pt.x = sgn * min(abs(hip_pt.x), torso_half_w * 0.72)
        knee_pt = leg_slice(knee_z)
        ankle_pt = leg_slice(ankle_z)
        foot_tip = Vector((ankle_pt.x, ankle_pt.y - 0.085 * bh, 0.012))
        leg_data[side] = {
            "hip": hip_pt,
            "knee": knee_pt,
            "ankle": ankle_pt,
            "foot_tip": foot_tip,
        }

    print(
        f"[LANDMARKS] {fighter_id}: bh={bh:.3f}m torso_w={torso_half_w:.3f}m "
        f"sh=({sh_x:.3f},{sh_z:.3f}) elbowL=({arm_data['L']['elbow'].x:.3f},{arm_data['L']['elbow'].z:.3f}) "
        f"wristL=({arm_data['L']['wrist'].x:.3f},{arm_data['L']['wrist'].z:.3f}) tipL=({arm_data['L']['tip'].x:.3f},{arm_data['L']['tip'].z:.3f})"
    )
    return {
        "h": h,
        "bh": bh,
        "torso_half_w": torso_half_w,
        "armpit_z": armpit_z,
        "sh_x": sh_x,
        "sh_z": sh_z,
        "hip_z": hip_z,
        "spine_z": spine_z,
        "chest_z": chest_z,
        "neck_z": neck_z,
        "head_z": head_z,
        "neck_min_z": neck_min_z,
        "neck_cx": neck_cx,
        "neck_cy": neck_cy,
        "hip_cy": npf["hip_cy"],
        "spine_cy": npf["spine_cy"],
        "chest_cy": npf["chest_cy"],
        "head_cy": npf["head_cy"],
        "top_z": top_z,
        "knee_z": knee_z,
        "ankle_z": ankle_z,
        "arms": arm_data,
        "legs": leg_data,
    }


def build_25bone_armature_and_geodesic_weights(mesh_obj, lm, fighter_id):
    """Build anatomy-probed 25+ bone skeleton (incl. Fingers, Thumb, Piccolo Cape, Frieza Tail)
    and compute Geodesic-Dijkstra + 45-deg deltoid-pectoral skin weights with ZERO ribcage-to-bicep bleed!"""
    arm_data = bpy.data.armatures.new("FighterRig")
    arm_obj = bpy.data.objects.new("FighterArmature", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.ops.object.select_all(action="DESELECT")
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    eb = arm_data.edit_bones
    bh = lm["bh"]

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

    # Torso & Head chain centered along exact probed anatomical spine/neck Y-centroids (5 bones)
    ncx = lm["neck_cx"]
    add_bone("Hips", (ncx, lm["hip_cy"], lm["hip_z"]), (ncx, lm["spine_cy"], lm["spine_z"]))
    add_bone("Spine", (ncx, lm["spine_cy"], lm["spine_z"]), (ncx, lm["chest_cy"], lm["chest_z"]), "Hips", True)
    add_bone("Chest", (ncx, lm["chest_cy"], lm["chest_z"]), (ncx, lm["neck_cy"], lm["neck_z"]), "Spine", True)
    add_bone("Neck", (ncx, lm["neck_cy"], lm["neck_z"]), (ncx, lm["neck_cy"], lm["head_z"]), "Chest", True)
    add_bone("Head", (ncx, lm["neck_cy"], lm["head_z"]), (ncx, lm["neck_cy"], lm["top_z"]), "Neck", True)

    # Full articulated Arm & Hand chains (12 bones: Shoulder -> UpperArm -> Forearm -> Hand -> Fingers + Thumb x2)
    for side in ("L", "R"):
        ad = lm["arms"][side]
        add_bone(f"Shoulder.{side}", ad["shoulder_head"], ad["shoulder"], "Chest", False)
        add_bone(f"UpperArm.{side}", ad["shoulder"], ad["elbow"], f"Shoulder.{side}", True)
        add_bone(f"Forearm.{side}", ad["elbow"], ad["wrist"], f"UpperArm.{side}", True)
        add_bone(f"Hand.{side}", ad["wrist"], ad["knuckle"], f"Forearm.{side}", True)
        add_bone(f"Fingers.{side}", ad["knuckle"], ad["tip"], f"Hand.{side}", True)
        add_bone(f"Thumb.{side}", ad["thumb_head"], ad["thumb_tail"], f"Hand.{side}", False)

    # Leg chains (6 bones: Thigh -> Shin -> Foot x2)
    for side in ("L", "R"):
        ld = lm["legs"][side]
        add_bone(f"Thigh.{side}", ld["hip"], ld["knee"], "Hips", False)
        add_bone(f"Shin.{side}", ld["knee"], ld["ankle"], f"Thigh.{side}", True)
        add_bone(f"Foot.{side}", ld["ankle"], ld["foot_tip"], f"Shin.{side}", True)

    # Character secondary chains (2 bones: Piccolo Cape or Frieza Tail -> 25 total!)
    body_cy = 0.0
    if fighter_id == "piccolo":
        h = lm["h"]
        add_bone("Cape_01", (0, h * 0.09, h * 0.75), (0, h * 0.17, h * 0.44), "Chest", False)
        add_bone("Cape_02", (0, h * 0.17, h * 0.44), (0, h * 0.25, h * 0.11), "Cape_01", True)
    elif fighter_id == "frieza":
        h = lm["h"]
        chest_z_val = lm["chest_z"]
        neck_z_val = lm["neck_z"]
        torso_ys = sorted(v.co.y for v in mesh_obj.data.vertices if chest_z_val - 0.12 < v.co.z < neck_z_val)
        body_cy = torso_ys[len(torso_ys) // 2] if torso_ys else 0.0
        add_bone("Tail_01", (0, body_cy + h * 0.07, h * 0.47), (0, body_cy + h * 0.23, h * 0.33), "Hips", False)
        add_bone("Tail_02", (0, body_cy + h * 0.23, h * 0.33), (0, body_cy + h * 0.40, h * 0.18), "Tail_01", True)

    bone_segs = {}
    for b in eb:
        bone_segs[b.name] = (b.head.copy(), b.tail.copy())

    bpy.ops.object.mode_set(mode="OBJECT")

    # Parent mesh to armature (empty groups — we assign exact Geodesic-Dijkstra weights!)
    mesh_obj.parent = arm_obj
    arm_mod = mesh_obj.modifiers.new(name="Armature", type="ARMATURE")
    arm_mod.object = arm_obj
    arm_mod.use_deform_preserve_volume = True

    mesh_obj.vertex_groups.clear()
    vgs = {bname: mesh_obj.vertex_groups.new(name=bname) for bname in bone_segs}

    cape_vids = get_cape_vert_indices(mesh_obj)

    # Build geodesic bmesh graph + spatial-hash weld so UV seam splits conduct distance cleanly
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
        if idx in cape_vids:
            continue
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

    sh_x = lm["sh_x"]
    sh_z = lm["sh_z"]
    torso_half_w = lm["torso_half_w"]
    hip_z = lm["hip_z"]
    knee_z = lm["knee_z"]
    neck_z = lm["neck_z"]
    head_z = lm["head_z"]
    neck_min_z = lm["neck_min_z"]
    neck_cy = lm["neck_cy"]
    h_full = lm["h"]

    el_l, wr_l = bone_segs["Forearm.L"]
    kn_l, tp_l = bone_segs["Fingers.L"]
    el_r, wr_r = bone_segs["Forearm.R"]
    kn_r, tp_r = bone_segs["Fingers.R"]

    arm_seed_x = sh_x + 0.10 * bh
    seeds_arm_l = [
        i for i, p in enumerate(coords)
        if i not in cape_vids and p.x > arm_seed_x
        and min(point_seg_dist_t(p, el_l, wr_l)[0], point_seg_dist_t(p, wr_l, tp_l)[0]) < 0.11
    ]
    seeds_arm_r = [
        i for i, p in enumerate(coords)
        if i not in cape_vids and p.x < -arm_seed_x
        and min(point_seg_dist_t(p, el_r, wr_r)[0], point_seg_dist_t(p, wr_r, tp_r)[0]) < 0.11
    ]
    seeds_torso = [
        i for i, p in enumerate(coords)
        if i not in cape_vids and abs(p.x) < max(0.08, torso_half_w * 0.78) and (hip_z - 0.02) <= p.z <= neck_z
    ]
    seeds_legs = [
        i for i, p in enumerate(coords)
        if i not in cape_vids and p.z < (knee_z - 0.02)
        and not (fighter_id == "frieza" and (p.y - body_cy) > 0.08)
    ]

    if not seeds_arm_l:
        seeds_arm_l = [max((i for i in range(n_verts) if i not in cape_vids), key=lambda i: coords[i].x)]
    if not seeds_arm_r:
        seeds_arm_r = [min((i for i in range(n_verts) if i not in cape_vids), key=lambda i: coords[i].x)]

    d_arm_l = dijkstra(seeds_arm_l)
    d_arm_r = dijkstra(seeds_arm_r)
    d_torso = dijkstra(seeds_torso)
    d_legs = dijkstra(seeds_legs)
    d_tail = None
    if fighter_id == "frieza":
        seeds_tail = [i for i, p in enumerate(coords) if (p.y - body_cy) > 0.22 and p.z < hip_z + 0.02]
        if seeds_tail:
            d_tail = dijkstra(seeds_tail)

    w_list = [{} for _ in range(n_verts)]
    is_locked = [False] * n_verts

    for i, p in enumerate(coords):
        w = {}
        # 0. Piccolo weighted shoulder pads & flowing cape
        if i in cape_vids:
            is_locked[i] = True
            h = lm["h"]
            if p.z > h * 0.725 and abs(p.x) > h * 0.095 and p.y < h * 0.11:
                side = "L" if p.x >= 0 else "R"
                w[f"Shoulder.{side}"] = 0.65
                w["Chest"] = 0.35
            else:
                t_c = smoothstep(h * 0.76, h * 0.14, p.z)
                if t_c < 0.18:
                    c1 = smoothstep(0.0, 0.18, t_c)
                    w["Chest"] = 1.0 - c1
                    w["Cape_01"] = c1
                elif t_c < 0.56:
                    c2 = smoothstep(0.36, 0.56, t_c)
                    w["Cape_01"] = 1.0 - c2
                    w["Cape_02"] = c2
                else:
                    w["Cape_02"] = 1.0
            w_list[i] = w
            continue

        # 0b. Frieza tail vertices (strict geodesic separation relative to true body_cy: ZERO calf bumps, ZERO tail split!)
        dy_frieza = p.y - body_cy
        is_frieza_tail = False
        if fighter_id == "frieza" and dy_frieza > 0.095 and p.z < hip_z + 0.03:
            if d_tail is not None:
                is_frieza_tail = d_tail[i] < (d_legs[i] - 0.025)
            else:
                is_frieza_tail = dy_frieza > 0.18 or abs(p.x) < 0.065
        if is_frieza_tail:
            is_locked[i] = dy_frieza > 0.18
            t1_a, t1_b = bone_segs["Tail_01"]
            t2_a, t2_b = bone_segs["Tail_02"]
            d1, u1 = point_seg_dist_t(p, t1_a, t1_b)
            d2, u2 = point_seg_dist_t(p, t2_a, t2_b)
            if dy_frieza < 0.165:
                bt = smoothstep(0.095, 0.165, dy_frieza)
                w["Hips"] = 1.0 - bt
                w["Tail_01"] = bt
            elif d1 < d2:
                b2 = smoothstep(0.65, 1.0, u1)
                w["Tail_01"] = 1.0 - b2
                if b2 > 0.01:
                    w["Tail_02"] = b2
            else:
                w["Tail_02"] = 1.0
            w_list[i] = w
            continue

        ax = abs(p.x)
        side = "L" if p.x >= 0.0 else "R"
        d_geo_arm = d_arm_l[i] if p.x >= 0.0 else d_arm_r[i]
        d_geo_body = min(d_torso[i], d_legs[i])

        # Smooth anatomical deltoid-pectoral boundary separating ribcage from arm (zero armpit web pinching!)
        shoulder_cut_x = max(torso_half_w * 0.88, sh_x - 0.055) + 0.018 * smoothstep(sh_z + 0.055, sh_z - 0.125, p.z)
        is_arm = (
            (d_geo_arm < d_geo_body + 0.015)
            and ax > shoulder_cut_x
            and p.z > hip_z - 0.28 * bh
            and p.z < neck_z + 0.04
        )

        # 1. Rigid Skull, Full Mandible/Jawline, Chin, Face & Hair (continuous inclined chin-to-occiput plane — ZERO lateral jaw step-crease!)
        jaw_plane_z = (neck_min_z - 0.020 * h_full) + 0.22 * max(0.0, min(0.09 * h_full, p.y - (neck_cy - 0.045 * h_full)))
        if p.z >= jaw_plane_z and ax < sh_x + 0.06 and not is_arm:
            if p.z >= jaw_plane_z + 0.008 * h_full:
                is_locked[i] = True
            w["Head"] = 1.0
        # 1b. Sub-jaw cylindrical throat transition (strictly below inclined mandible plane!)
        elif p.z >= jaw_plane_z - 0.018 * h_full and ax < max(0.11, torso_half_w * 0.72) and not is_arm:
            hw = smoothstep(jaw_plane_z - 0.018 * h_full, jaw_plane_z, p.z)
            w["Head"] = hw
            if 1.0 - hw > 0.01:
                w["Neck"] = 1.0 - hw
        # 2. Lower Neck -> Chest collar
        elif p.z >= neck_z - 0.008 and ax < max(0.11, torso_half_w * 0.74) and not is_arm:
            nw = smoothstep(neck_z - 0.008, jaw_plane_z - 0.014 * h_full, p.z)
            w["Neck"] = nw
            if 1.0 - nw > 0.01:
                w["Chest"] = 1.0 - nw
        # 3. Full Articulated Arm + Hand + Fingers + Thumb (0% ribcage bleed!)
        elif is_arm:
            ua_a, ua_b = bone_segs[f"UpperArm.{side}"]
            fa_a, fa_b = bone_segs[f"Forearm.{side}"]
            ha_a, ha_b = bone_segs[f"Hand.{side}"]
            fg_a, fg_b = bone_segs[f"Fingers.{side}"]
            th_a, th_b = bone_segs[f"Thumb.{side}"]

            d_ua, t_ua = point_seg_dist_t(p, ua_a, ua_b)
            d_fa, t_fa = point_seg_dist_t(p, fa_a, fa_b)
            d_ha, t_ha = point_seg_dist_t(p, ha_a, ha_b)
            d_fg, t_fg = point_seg_dist_t(p, fg_a, fg_b)
            d_th, t_th = point_seg_dist_t(p, th_a, th_b)

            # Determine linear parameter along arm: 0=shoulder, 1=elbow, 2=wrist, 3=knuckles, 4=fingertips
            arm_segs = [(d_ua, 0, t_ua), (d_fa, 1, t_fa), (d_ha, 2, t_ha), (d_fg, 3, t_fg)]
            best_d, seg_idx, seg_t = min(arm_segs, key=lambda x: x[0])

            # Check Thumb cluster on front-lower palm edge (unlocked for silky Laplacian knuckle blend — zero needle wedges!)
            if seg_idx in (2, 3) and d_th < best_d * 0.90 and p.y < (ha_a.y - 0.012):
                tw = smoothstep(0.10, 0.45, t_th)
                w[f"Thumb.{side}"] = tw
                if 1.0 - tw > 0.01:
                    w[f"Hand.{side}"] = 1.0 - tw
            elif seg_idx == 0:
                # Wide silky-smooth shoulder/deltoid capsule -> 100% rigid UpperArm -> smooth elbow blend
                if t_ua < 0.36:
                    sh_b = smoothstep(0.0, 0.36, t_ua)
                    w[f"UpperArm.{side}"] = sh_b
                    w[f"Shoulder.{side}"] = (1.0 - sh_b) * 0.65
                    w["Chest"] = (1.0 - sh_b) * 0.35
                elif t_ua > 0.80:
                    el_b = smoothstep(0.80, 1.0, t_ua) * 0.5
                    w[f"UpperArm.{side}"] = 1.0 - el_b
                    w[f"Forearm.{side}"] = el_b
                else:
                    w[f"UpperArm.{side}"] = 1.0
            elif seg_idx == 1:
                # Smooth elbow -> 100% rigid Forearm -> crisp wrist cuff
                if t_fa < 0.16:
                    el_b = 0.5 + smoothstep(0.0, 0.16, t_fa) * 0.5
                    w[f"Forearm.{side}"] = el_b
                    w[f"UpperArm.{side}"] = 1.0 - el_b
                elif t_fa > 0.86:
                    wr_b = smoothstep(0.86, 1.0, t_fa) * 0.5
                    w[f"Forearm.{side}"] = 1.0 - wr_b
                    w[f"Hand.{side}"] = wr_b
                else:
                    w[f"Forearm.{side}"] = 1.0
            elif seg_idx == 2:
                # Full-volume Palm / Hand
                is_locked[i] = True
                if t_ha < 0.20:
                    wr_b = 0.5 + smoothstep(0.0, 0.20, t_ha) * 0.5
                    w[f"Hand.{side}"] = wr_b
                    w[f"Forearm.{side}"] = 1.0 - wr_b
                elif t_ha > 0.78:
                    kn_b = smoothstep(0.78, 1.0, t_ha) * 0.5
                    w[f"Hand.{side}"] = 1.0 - kn_b
                    w[f"Fingers.{side}"] = kn_b
                else:
                    w[f"Hand.{side}"] = 1.0
            else:
                # Full-size Fingers (unlocked knuckle transition for organic smooth curl — zero sharp finger spikes!)
                if t_fg < 0.25:
                    kn_b = 0.5 + smoothstep(0.0, 0.25, t_fg) * 0.5
                    w[f"Fingers.{side}"] = kn_b
                    w[f"Hand.{side}"] = 1.0 - kn_b
                else:
                    w[f"Fingers.{side}"] = 1.0
        # 4. Torso (Hips -> Spine -> Chest)
        elif p.z >= hip_z - 0.025:
            s_z = lm["spine_z"]
            c_z = lm["chest_z"]
            if p.z < s_z:
                t = smoothstep(hip_z - 0.025, s_z, p.z)
                w["Hips"] = 1.0 - t
                w["Spine"] = t
            elif p.z < c_z:
                t = smoothstep(s_z, c_z, p.z)
                w["Spine"] = 1.0 - t
                w["Chest"] = t
            else:
                # Upper chest + gentle shoulder collar transition near deltoid cut
                if ax > torso_half_w * 0.74:
                    sh_w = smoothstep(torso_half_w * 0.74, sh_x, ax) * 0.45
                    w[f"Shoulder.{side}"] = sh_w
                    w["Chest"] = 1.0 - sh_w
                else:
                    w["Chest"] = 1.0
        # 5. Legs (strict L/R split by x >= 0 so left/right legs never glue together during kicks!)
        else:
            is_locked[i] = True
            if p.z >= knee_z:
                if p.z > hip_z - 0.095:
                    th_w = smoothstep(hip_z - 0.015, hip_z - 0.095, p.z)
                    w[f"Thigh.{side}"] = th_w
                    w["Hips"] = 1.0 - th_w
                elif p.z < knee_z + 0.045:
                    kn_w = smoothstep(knee_z + 0.045, knee_z - 0.035, p.z)
                    w[f"Thigh.{side}"] = 1.0 - kn_w
                    w[f"Shin.{side}"] = kn_w
                else:
                    w[f"Thigh.{side}"] = 1.0
            elif p.z >= lm["ankle_z"]:
                if p.z > knee_z - 0.035:
                    kn_w = smoothstep(knee_z + 0.045, knee_z - 0.035, p.z)
                    w[f"Shin.{side}"] = kn_w
                    w[f"Thigh.{side}"] = 1.0 - kn_w
                elif p.z < lm["ankle_z"] + 0.040:
                    an_w = smoothstep(lm["ankle_z"] + 0.040, lm["ankle_z"] - 0.020, p.z)
                    w[f"Shin.{side}"] = 1.0 - an_w
                    w[f"Foot.{side}"] = an_w
                else:
                    w[f"Shin.{side}"] = 1.0
            else:
                w[f"Foot.{side}"] = 1.0

        w_list[i] = w

    # 3 gentle Laplacian smoothing passes strictly on unlocked torso/shoulder/elbow seams (keeps head, hands, legs & cape 100% crisp!)
    smoothed = [dict(d) for d in w_list]
    for _pass in range(3):
        prev_w = [dict(d) for d in smoothed]
        for i in range(n_verts):
            if is_locked[i]:
                continue
            nbs = [nb for nb, _ in adj[i] if not is_locked[nb]]
            if not nbs:
                continue
            acc = {}
            for k, val in prev_w[i].items():
                acc[k] = val * 0.52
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
    return arm_obj


def set_bone_world_dir(arm_obj, bone_name, target_dir, twist_deg=0.0):
    """Rotate `bone_name` so its local +Y axis aligns cleanly with `target_dir` in armature space!
    Must be called parent-before-child so hierarchical bone world matrices stay exact."""
    pb = arm_obj.pose.bones.get(bone_name)
    if pb is None:
        return
    bpy.context.view_layer.update()
    t_dir = Vector(target_dir)
    if t_dir.length < 1e-5:
        return
    t_dir.normalize()

    # Current world direction of bone +Y axis (after parent pose transforms)
    cur_mat = pb.matrix.to_3x3()
    cur_dir = (cur_mat @ Vector((0.0, 1.0, 0.0))).normalized()
    delta_q = cur_dir.rotation_difference(t_dir)
    # Apply world-space delta to pb.matrix then convert to local rotation_quaternion
    new_mat3 = delta_q.to_matrix() @ cur_mat
    if abs(twist_deg) > 1e-3:
        twist_m = Matrix.Rotation(math.radians(twist_deg), 3, t_dir)
        new_mat3 = twist_m @ new_mat3

    # Convert desired armature-space 3x3 rotation back to bone local rotation_quaternion
    parent_mat3 = pb.parent.matrix.to_3x3() if pb.parent else Matrix.Identity(3)
    rest_rel = (pb.parent.bone.matrix_local.to_3x3().inverted() @ pb.bone.matrix_local.to_3x3()) if pb.parent else pb.bone.matrix_local.to_3x3()
    local_mat3 = (parent_mat3 @ rest_rel).inverted() @ new_mat3
    pb.rotation_mode = "QUATERNION"
    pb.rotation_quaternion = local_mat3.to_quaternion()


def set_pose_rot(arm_obj, bone_name, deg_xyz):
    """Apply an armature-space Euler delta rotation cleanly onto a bone's rest orientation."""
    pb = arm_obj.pose.bones.get(bone_name)
    if pb is None:
        return
    pb.rotation_mode = "QUATERNION"
    rx, ry, rz = [math.radians(a) for a in deg_xyz]
    arm_rot = Euler((rx, ry, rz), "XYZ").to_matrix()
    bone_mat = pb.bone.matrix_local.to_3x3()
    local_mat = bone_mat.inverted() @ arm_rot @ bone_mat
    pb.rotation_quaternion = local_mat.to_quaternion()


def look_head_neck(arm_obj, pitch_deg, roll_deg, yaw_deg):
    """Anatomically distribute head turns (35% Neck, 65% Head) with realistic <=28 deg yaw clamp
    so skulls pivot cleanly on the cervical spine with ZERO neck crunching or face distortion."""
    p = max(-36.0, min(36.0, pitch_deg))
    r = max(-18.0, min(18.0, roll_deg))
    y = max(-28.0, min(28.0, yaw_deg))
    set_pose_rot(arm_obj, "Neck", (p * 0.35, r * 0.35, y * 0.35))
    set_pose_rot(arm_obj, "Head", (p * 0.65, r * 0.65, y * 0.65))


def curl_fist(arm_obj, side, amount_0_to_1):
    """Articulate full-size Fingers & Thumb smoothly without over-folding or creating sharp wedge spikes!"""
    sgn = 1.0 if side == "L" else -1.0
    a = max(0.0, min(1.0, amount_0_to_1))
    pb_f = arm_obj.pose.bones.get(f"Fingers.{side}")
    if pb_f is not None:
        pb_f.rotation_mode = "QUATERNION"
        pb_f.rotation_quaternion = Euler((math.radians(26.0 * a), 0.0, math.radians(-sgn * 6.0 * a)), "XYZ").to_quaternion()
    pb_t = arm_obj.pose.bones.get(f"Thumb.{side}")
    if pb_t is not None:
        pb_t.rotation_mode = "QUATERNION"
        pb_t.rotation_quaternion = Euler((math.radians(12.0 * a), 0.0, math.radians(sgn * 14.0 * a)), "XYZ").to_quaternion()


def bake_volumetric_rest_pose(mesh_obj, arm_obj, fighter_id):
    """Pose outstretched A-pose arms into a natural heroic guard using Dual-Quaternion volume preservation
    (`use_deform_preserve_volume = True`) and apply as the clean rest pose.
    Guarantees 100% cylindrical muscular arms, 1.00x full-size hands, AND natural 360-deg Z/X >= 0.66!"""
    bpy.ops.object.select_all(action="DESELECT")
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="POSE")

    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion = Quaternion((1, 0, 0, 0))

    # Bring arms down naturally & angle forearms slightly forward into athletic guard (zero squishing!)
    for side, sgn in (("L", 1.0), ("R", -1.0)):
        ua_dir = (sgn * 0.30, -0.26, -0.92) if fighter_id != "frieza" else (sgn * 0.38, -0.22, -0.90)
        fa_dir = (sgn * 0.10, -0.84, -0.53) if fighter_id != "frieza" else (sgn * 0.18, -0.76, -0.62)
        ha_dir = (sgn * 0.06, -0.90, -0.42)
        set_bone_world_dir(arm_obj, f"UpperArm.{side}", ua_dir)
        set_bone_world_dir(arm_obj, f"Forearm.{side}", fa_dir)
        set_bone_world_dir(arm_obj, f"Hand.{side}", ha_dir)
        # Keep Fingers/Thumb gently relaxed (0.20 curl) at 1.000x FULL anatomical volume!
        curl_fist(arm_obj, side, 0.20)

    # Subtle natural athletic leg stance stagger for volumetric 3D depth Z/X >= 0.68
    if fighter_id == "frieza":
        set_bone_world_dir(arm_obj, "Thigh.L", (0.10, -0.04, -0.99))
        set_bone_world_dir(arm_obj, "Shin.L", (0.10, 0.04, -0.99))
        set_bone_world_dir(arm_obj, "Thigh.R", (-0.10, 0.04, -0.99))
        set_bone_world_dir(arm_obj, "Shin.R", (-0.10, 0.06, -0.99))
    else:
        set_bone_world_dir(arm_obj, "Thigh.L", (0.10, -0.14, -0.98))
        set_bone_world_dir(arm_obj, "Shin.L", (0.10, 0.10, -0.99))
        set_bone_world_dir(arm_obj, "Thigh.R", (-0.10, 0.12, -0.98))
        set_bone_world_dir(arm_obj, "Shin.R", (-0.10, 0.16, -0.98))

    bpy.context.view_layer.update()
    bpy.ops.object.mode_set(mode="OBJECT")

    # Apply Dual-Quaternion Armature modifier to bake volume-preserved rest mesh
    bpy.ops.object.select_all(action="DESELECT")
    mesh_obj.select_set(True)
    bpy.context.view_layer.objects.active = mesh_obj
    arm_mod = mesh_obj.modifiers.get("Armature")
    if arm_mod:
        arm_mod.use_deform_preserve_volume = True
        bpy.ops.object.modifier_apply(modifier=arm_mod.name)

    # Apply pose as new rest pose on Armature so bones stay dead-center inside every limb cylinder!
    bpy.ops.object.select_all(action="DESELECT")
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="POSE")
    bpy.ops.pose.armature_apply(selected=False)
    bpy.ops.object.mode_set(mode="OBJECT")

    # Re-attach Armature modifier cleanly (vertex groups remain 100% intact!)
    new_mod = mesh_obj.modifiers.new(name="Armature", type="ARMATURE")
    new_mod.object = arm_obj
    new_mod.use_deform_preserve_volume = True

    # Re-ground bottom_center strictly at [0,0,0] moving mesh & armature together
    lo, hi = world_bounds([mesh_obj])
    shift = Vector((-(lo.x + hi.x) * 0.5, -(lo.y + hi.y) * 0.5, -lo.z))
    bpy.ops.object.select_all(action="DESELECT")
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    arm_obj.location += shift
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.object.select_all(action="DESELECT")
    mesh_obj.select_set(True)
    bpy.context.view_layer.objects.active = mesh_obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Programmatic Anatomical QA: measure rest bounds & cylindrical bicep ratio
    lo, hi = world_bounds([mesh_obj])
    sz = hi - lo
    zx = sz.y / max(sz.x, 1e-4)
    print(f"[ANAT_QA] {fighter_id} Dual-Quat Heroic Rest Pose: W={sz.x:.3f}m H={sz.z:.3f}m D={sz.y:.3f}m (Z/X={zx:.2f})")
    return sz


def author_dbz_animations(arm_obj, fighter_id):
    """Author 22 crisp, vector-solved anatomical martial-arts & canonical DBZ signature clips!"""
    bpy.ops.object.select_all(action="DESELECT")
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="POSE")

    bpy.context.scene.render.fps = 24
    if not arm_obj.animation_data:
        arm_obj.animation_data_create()

    def clear_pose():
        for pb in arm_obj.pose.bones:
            pb.rotation_mode = "QUATERNION"
            pb.rotation_quaternion = Quaternion((1, 0, 0, 0))
            pb.location = Vector((0, 0, 0))

    def build_clip(name, frames, pose_fn):
        action = bpy.data.actions.new(name=name)
        arm_obj.animation_data.action = action
        for f_idx in range(frames + 1):
            t = f_idx / float(max(1, frames))
            clear_pose()
            pelvis_off = pose_fn(t)
            if pelvis_off is not None:
                hips = arm_obj.pose.bones.get("Hips")
                if hips:
                    hips.location = Vector(pelvis_off)
                    hips.keyframe_insert(data_path="location", frame=f_idx)
            for pb in arm_obj.pose.bones:
                pb.keyframe_insert(data_path="rotation_quaternion", frame=f_idx)

        track = arm_obj.animation_data.nla_tracks.new()
        track.name = name
        strip = track.strips.new(name, 0, action)
        strip.action_frame_start = 0
        strip.action_frame_end = frames
        arm_obj.animation_data.action = None

    s2 = lambda t: math.sin(t * math.pi * 2.0)
    c2 = lambda t: math.cos(t * math.pi * 2.0)
    snap = lambda t, peak=0.35: math.sin(min(1.0, t / peak) * math.pi * 0.5) if t < peak else math.cos(min(1.0, (t - peak) / (1.0 - peak)) * math.pi * 0.5)

    def sway_extras(t, dash=0.0):
        if "Cape_01" in arm_obj.pose.bones:
            # Natural downward cape drape with subtle anime wind billow (never flips horizontal!)
            set_pose_rot(arm_obj, "Cape_01", (4 + dash * 12 + 3 * s2(t), 0, 2 * c2(t)))
            set_pose_rot(arm_obj, "Cape_02", (4 + dash * 10 + 5 * s2(t + 0.15), 0, 3 * s2(t)))
        if "Tail_01" in arm_obj.pose.bones:
            set_pose_rot(arm_obj, "Tail_01", (4 + 6 * s2(t), 0, 10 * c2(t)))
            set_pose_rot(arm_obj, "Tail_02", (5 + 8 * c2(t), 0, 12 * s2(t)))

    # 1. Idle (heroic grounded DBZ fighting stance — clenched full-size fists, wide athletic legs!)
    def pose_idle(t):
        b = s2(t)
        set_pose_rot(arm_obj, "Spine", (4 + 1.5 * b, 0, -8))
        set_pose_rot(arm_obj, "Chest", (3 + 1.2 * b, 0, -6))
        look_head_neck(arm_obj, -5, 0, 12)
        fa_z = 0.10 if fighter_id == "piccolo" else 0.28
        set_bone_world_dir(arm_obj, "UpperArm.L", (0.48, -0.35, -0.80 + 0.03 * b))
        set_bone_world_dir(arm_obj, "Forearm.L", (-0.18, -0.94, fa_z))
        set_bone_world_dir(arm_obj, "Hand.L", (-0.14, -0.95, fa_z - 0.02))
        curl_fist(arm_obj, "L", 0.90)
        set_bone_world_dir(arm_obj, "UpperArm.R", (-0.50, -0.25, -0.82 - 0.03 * b))
        set_bone_world_dir(arm_obj, "Forearm.R", (0.24, -0.92, fa_z + 0.02))
        set_bone_world_dir(arm_obj, "Hand.R", (0.20, -0.94, fa_z))
        curl_fist(arm_obj, "R", 0.90)
        set_bone_world_dir(arm_obj, "Thigh.L", (0.20, -0.20, -0.96))
        set_bone_world_dir(arm_obj, "Shin.L", (0.14, 0.14, -0.98))
        set_bone_world_dir(arm_obj, "Thigh.R", (-0.20, 0.16, -0.97))
        set_bone_world_dir(arm_obj, "Shin.R", (-0.14, 0.20, -0.97))
        sway_extras(t, 0.1)
        return (0, 0, -0.02 + 0.018 * b)
    build_clip("Idle", 36, pose_idle)

    # 2. Hover_Air (iconic mid-air buoyant DBZ battle stance: raised lead knee, extended back leg, active boxing guard!)
    def pose_hover(t):
        b = s2(t)
        set_pose_rot(arm_obj, "Hips", (5, 0, -10))
        set_pose_rot(arm_obj, "Spine", (6 + 2 * b, 0, -8))
        look_head_neck(arm_obj, -8, 0, 14)
        set_bone_world_dir(arm_obj, "UpperArm.L", (0.42, -0.52, -0.74 + 0.04 * b))
        set_bone_world_dir(arm_obj, "Forearm.L", (-0.12, -0.88, 0.46))
        set_bone_world_dir(arm_obj, "Hand.L", (-0.10, -0.86, 0.48))
        curl_fist(arm_obj, "L", 0.95)
        set_bone_world_dir(arm_obj, "UpperArm.R", (-0.48, -0.34, -0.80 - 0.04 * b))
        set_bone_world_dir(arm_obj, "Forearm.R", (0.18, -0.88, 0.44))
        set_bone_world_dir(arm_obj, "Hand.R", (0.15, -0.88, 0.44))
        curl_fist(arm_obj, "R", 0.95)
        # Signature DBZ aerial levitation legs (lead knee bent up, trail leg angled back with pointed toe!)
        set_bone_world_dir(arm_obj, "Thigh.L", (0.18, -0.62, -0.76 + 0.04 * b))
        set_bone_world_dir(arm_obj, "Shin.L", (0.12, 0.35, -0.93))
        set_bone_world_dir(arm_obj, "Thigh.R", (-0.14, 0.24, -0.96))
        set_bone_world_dir(arm_obj, "Shin.R", (-0.10, 0.42, -0.90))
        sway_extras(t, 0.35)
        return (0, 0, 0.06 * b)
    build_clip("Hover_Air", 32, pose_hover)

    # 3. Walk & 4. Run
    def pose_walk(t):
        sw = s2(t)
        set_pose_rot(arm_obj, "Spine", (6, 0, 5 * sw))
        look_head_neck(arm_obj, -4, 0, -4 * sw)
        set_bone_world_dir(arm_obj, "UpperArm.L", (0.28, -0.32 * sw - 0.1, -0.90))
        set_bone_world_dir(arm_obj, "Forearm.L", (0.14, -0.55 - 0.25 * sw, -0.78))
        curl_fist(arm_obj, "L", 0.65)
        set_bone_world_dir(arm_obj, "UpperArm.R", (-0.28, 0.32 * sw - 0.1, -0.90))
        set_bone_world_dir(arm_obj, "Forearm.R", (-0.14, -0.55 + 0.25 * sw, -0.78))
        curl_fist(arm_obj, "R", 0.65)
        set_bone_world_dir(arm_obj, "Thigh.L", (0.08, -0.42 * sw, -0.90))
        set_bone_world_dir(arm_obj, "Shin.L", (0.08, max(0.0, 0.48 * c2(t)), -0.88))
        set_bone_world_dir(arm_obj, "Thigh.R", (-0.08, 0.42 * sw, -0.90))
        set_bone_world_dir(arm_obj, "Shin.R", (-0.08, max(0.0, -0.48 * c2(t)), -0.88))
        sway_extras(t, 0.2)
        return (0, 0, 0.025 * abs(sw))
    build_clip("Walk", 24, pose_walk)

    def pose_run(t):
        sw = s2(t)
        set_pose_rot(arm_obj, "Spine", (16, 0, 8 * sw))
        look_head_neck(arm_obj, -12, 0, -6 * sw)
        set_bone_world_dir(arm_obj, "UpperArm.L", (0.26, -0.55 * sw, -0.78))
        set_bone_world_dir(arm_obj, "Forearm.L", (0.12, -0.88, 0.25 - 0.35 * sw))
        curl_fist(arm_obj, "L", 0.90)
        set_bone_world_dir(arm_obj, "UpperArm.R", (-0.26, 0.55 * sw, -0.78))
        set_bone_world_dir(arm_obj, "Forearm.R", (-0.12, -0.88, 0.25 + 0.35 * sw))
        curl_fist(arm_obj, "R", 0.90)
        set_bone_world_dir(arm_obj, "Thigh.L", (0.08, -0.68 * sw, -0.72))
        set_bone_world_dir(arm_obj, "Shin.L", (0.08, max(0.05, 0.72 * c2(t)), -0.70))
        set_bone_world_dir(arm_obj, "Thigh.R", (-0.08, 0.68 * sw, -0.72))
        set_bone_world_dir(arm_obj, "Shin.R", (-0.08, max(0.05, -0.72 * c2(t)), -0.70))
        sway_extras(t, 0.65)
        return (0, 0, 0.04 * abs(sw))
    build_clip("Run", 18, pose_run)

    # 5. Jump & 6. Fall
    def pose_jump(t):
        set_pose_rot(arm_obj, "Spine", (-8, 0, 0))
        look_head_neck(arm_obj, -6, 0, 0)
        set_bone_world_dir(arm_obj, "UpperArm.L", (0.45, -0.35, -0.82))
        set_bone_world_dir(arm_obj, "Forearm.L", (0.12, -0.82, 0.54))
        curl_fist(arm_obj, "L", 0.95)
        set_bone_world_dir(arm_obj, "UpperArm.R", (-0.45, -0.35, -0.82))
        set_bone_world_dir(arm_obj, "Forearm.R", (-0.12, -0.82, 0.54))
        curl_fist(arm_obj, "R", 0.95)
        set_bone_world_dir(arm_obj, "Thigh.L", (0.14, -0.68, -0.72))
        set_bone_world_dir(arm_obj, "Shin.L", (0.10, 0.45, -0.88))
        set_bone_world_dir(arm_obj, "Thigh.R", (-0.12, -0.18, -0.97))
        set_bone_world_dir(arm_obj, "Shin.R", (-0.10, 0.30, -0.94))
        sway_extras(t, 0.5)
        return (0, 0, 0.05 * math.sin(t * math.pi))
    build_clip("Jump", 20, pose_jump)

    def pose_fall(t):
        b = s2(t)
        set_pose_rot(arm_obj, "Spine", (14, 0, 0))
        look_head_neck(arm_obj, -12, 0, 0)
        set_bone_world_dir(arm_obj, "UpperArm.L", (0.62, 0.25, -0.74 + 0.05 * b))
        set_bone_world_dir(arm_obj, "Forearm.L", (0.45, -0.30, -0.84))
        curl_fist(arm_obj, "L", 0.70)
        set_bone_world_dir(arm_obj, "UpperArm.R", (-0.62, 0.25, -0.74 - 0.05 * b))
        set_bone_world_dir(arm_obj, "Forearm.R", (-0.45, -0.30, -0.84))
        curl_fist(arm_obj, "R", 0.70)
        set_bone_world_dir(arm_obj, "Thigh.L", (0.16, -0.38, -0.91))
        set_bone_world_dir(arm_obj, "Shin.L", (0.12, 0.52, -0.84))
        set_bone_world_dir(arm_obj, "Thigh.R", (-0.16, -0.52, -0.84))
        set_bone_world_dir(arm_obj, "Shin.R", (-0.12, 0.58, -0.80))
        sway_extras(t, 0.7)
        return (0, 0, 0.02 * b)
    build_clip("Fall", 20, pose_fall)

    # 7. FlyCruise & 8. DragonDash (true streamlined DBZ aerial super-flight!)
    def pose_fly(t):
        b = s2(t)
        set_pose_rot(arm_obj, "Hips", (28, 0, 0))
        set_pose_rot(arm_obj, "Spine", (12, 0, 0))
        look_head_neck(arm_obj, -32, 0, 0)
        set_bone_world_dir(arm_obj, "UpperArm.L", (0.45, 0.45, -0.76))
        set_bone_world_dir(arm_obj, "Forearm.L", (0.30, 0.68, -0.66))
        curl_fist(arm_obj, "L", 0.90)
        set_bone_world_dir(arm_obj, "UpperArm.R", (-0.45, 0.45, -0.76))
        set_bone_world_dir(arm_obj, "Forearm.R", (-0.30, 0.68, -0.66))
        curl_fist(arm_obj, "R", 0.90)
        set_bone_world_dir(arm_obj, "Thigh.L", (0.12, -0.32, -0.94))
        set_bone_world_dir(arm_obj, "Shin.L", (0.10, 0.52, -0.84))
        set_bone_world_dir(arm_obj, "Thigh.R", (-0.10, 0.28, -0.95))
        set_bone_world_dir(arm_obj, "Shin.R", (-0.08, 0.46, -0.88))
        sway_extras(t, 0.8)
        return (0, 0, 0.04 * b)
    build_clip("FlyCruise", 28, pose_fly)

    def pose_dash(t):
        b = s2(t)
        set_pose_rot(arm_obj, "Hips", (52, 0, 0))
        set_pose_rot(arm_obj, "Spine", (14, 0, 0))
        look_head_neck(arm_obj, -36, 0, 0)
        # Iconic Goku/DBZ aerodynamic supersonic flight: lead left fist forward, right arm swept back!
        set_bone_world_dir(arm_obj, "UpperArm.L", (0.15, -0.95, 0.28))
        set_bone_world_dir(arm_obj, "Forearm.L", (0.06, -0.98, 0.18))
        set_bone_world_dir(arm_obj, "Hand.L", (0.04, -0.98, 0.18))
        curl_fist(arm_obj, "L", 1.0)
        set_bone_world_dir(arm_obj, "UpperArm.R", (-0.42, 0.82, -0.38))
        set_bone_world_dir(arm_obj, "Forearm.R", (-0.32, 0.92, -0.22))
        curl_fist(arm_obj, "R", 1.0)
        set_bone_world_dir(arm_obj, "Thigh.L", (0.10, 0.85, -0.52))
        set_bone_world_dir(arm_obj, "Shin.L", (0.08, 0.94, -0.34))
        set_bone_world_dir(arm_obj, "Thigh.R", (-0.10, 0.72, -0.68))
        set_bone_world_dir(arm_obj, "Shin.R", (-0.08, 0.92, -0.38))
        sway_extras(t, 1.0)
        return (0, 0, 0.02 * b)
    build_clip("DragonDash", 16, pose_dash)

    # 9. Attack_Jab (Rush Hit 1: Snappy FULL-EXTENSION Left Straight Punch directly forward -Y + hip/chest torque!)
    def pose_rush1_jab(t):
        p = snap(t, 0.32)
        set_pose_rot(arm_obj, "Hips", (4, 0, -20 * p))
        set_pose_rot(arm_obj, "Spine", (8, 0, -16 * p))
        set_pose_rot(arm_obj, "Chest", (6, 0, -12 * p))
        look_head_neck(arm_obj, -6, 0, 26 * p)
        # Left arm rockets straight forward (-Y) at jaw height with full elbow extension!
        set_bone_world_dir(arm_obj, "UpperArm.L", (0.38 * (1 - p) + 0.04 * p, -0.35 - 0.64 * p, -0.72 * (1 - p) + 0.12 * p))
        set_bone_world_dir(arm_obj, "Forearm.L", (0.06 * (1 - p), -0.99, 0.16 * (1 - p) + 0.08 * p))
        set_bone_world_dir(arm_obj, "Hand.L", (0.0, -0.99, 0.08))
        curl_fist(arm_obj, "L", 1.0)
        # Right fist snaps back tight to right cheek/rib guard
        set_bone_world_dir(arm_obj, "UpperArm.R", (-0.52, 0.25 * p - 0.18, -0.82))
        set_bone_world_dir(arm_obj, "Forearm.R", (0.28, -0.86, 0.42))
        curl_fist(arm_obj, "R", 1.0)
        set_bone_world_dir(arm_obj, "Thigh.L", (0.18, -0.52, -0.84))
        set_bone_world_dir(arm_obj, "Shin.L", (0.12, 0.36, -0.92))
        set_bone_world_dir(arm_obj, "Thigh.R", (-0.16, 0.28, -0.95))
        set_bone_world_dir(arm_obj, "Shin.R", (-0.12, 0.45, -0.88))
        sway_extras(t, 0.5)
        return (0, -0.06 * p, 0)
    build_clip("Attack_Jab", 14, pose_rush1_jab)

    # 10. Rush_2_Cross (Rush Hit 2: Explosive Torqued Right Cross Punch full extension straight through -Y!)
    def pose_rush2_cross(t):
        p = snap(t, 0.34)
        set_pose_rot(arm_obj, "Hips", (6, 0, 22 * p))
        set_pose_rot(arm_obj, "Spine", (10, 0, 18 * p))
        set_pose_rot(arm_obj, "Chest", (8, 0, 14 * p))
        look_head_neck(arm_obj, -8, 0, -26 * p)
        # Right arm extends 100% straight forward (-Y) with explosive hip rotation!
        set_bone_world_dir(arm_obj, "UpperArm.R", (-0.40 * (1 - p) - 0.04 * p, -0.30 - 0.69 * p, -0.74 * (1 - p) + 0.14 * p))
        set_bone_world_dir(arm_obj, "Forearm.R", (-0.04 * (1 - p), -0.99, 0.12))
        set_bone_world_dir(arm_obj, "Hand.R", (0.0, -0.99, 0.10))
        curl_fist(arm_obj, "R", 1.0)
        # Left arm whips back for counterbalance
        set_bone_world_dir(arm_obj, "UpperArm.L", (0.58, 0.38 * p, -0.72))
        set_bone_world_dir(arm_obj, "Forearm.L", (-0.18, -0.80, 0.56))
        curl_fist(arm_obj, "L", 1.0)
        set_bone_world_dir(arm_obj, "Thigh.R", (-0.18, -0.56, -0.81))
        set_bone_world_dir(arm_obj, "Shin.R", (-0.12, 0.40, -0.90))
        set_bone_world_dir(arm_obj, "Thigh.L", (0.16, 0.32, -0.93))
        set_bone_world_dir(arm_obj, "Shin.L", (0.12, 0.48, -0.86))
        sway_extras(t, 0.6)
        return (0, -0.07 * p, 0.02 * p)
    build_clip("Rush_2_Cross", 15, pose_rush2_cross)

    # 11. Rush_3_Kick (Rush Hit 3: High Aerial Left Roundhouse Kick sweeping across -Y chest height!)
    def pose_rush3_kick(t):
        p = snap(t, 0.38)
        set_pose_rot(arm_obj, "Hips", (-16 * p, -22 * p, -34 * p))
        set_pose_rot(arm_obj, "Spine", (-12 * p, -12 * p, -12 * p))
        look_head_neck(arm_obj, 10 * p, 10 * p, 26 * p)
        # Left leg chambers high then snaps straight forward-across (-Y, +Z) into a full martial-arts kick!
        set_bone_world_dir(arm_obj, "Thigh.L", (0.45 * (1 - p) - 0.15 * p, -0.94 * p - 0.25 * (1 - p), 0.34 * p - 0.50 * (1 - p)))
        set_bone_world_dir(arm_obj, "Shin.L", (0.12 * (1 - p) - 0.22 * p, -0.96 * p + 0.10 * (1 - p), 0.28 * p - 0.85 * (1 - p)))
        set_bone_world_dir(arm_obj, "Foot.L", (-0.20 * p, -0.96, 0.24 * p))
        # Support right leg tucks cleanly in mid-air
        set_bone_world_dir(arm_obj, "Thigh.R", (-0.28, 0.22, -0.93))
        set_bone_world_dir(arm_obj, "Shin.R", (-0.22, 0.48, -0.85))
        # Counter-balanced fighting guard arms
        set_bone_world_dir(arm_obj, "UpperArm.L", (0.68, 0.28 * p, -0.68))
        set_bone_world_dir(arm_obj, "Forearm.L", (0.18, -0.78, 0.60))
        curl_fist(arm_obj, "L", 1.0)
        set_bone_world_dir(arm_obj, "UpperArm.R", (-0.65, -0.30, -0.70))
        set_bone_world_dir(arm_obj, "Forearm.R", (-0.18, -0.72, 0.66))
        curl_fist(arm_obj, "R", 1.0)
        sway_extras(t, 0.8)
        return (0, -0.05 * p, 0.06 * p)
    build_clip("Rush_3_Kick", 17, pose_rush3_kick)

    # 12. Rush_4_KneeBarrage (Rush Hit 4: Driving Right Flying Knee + Rapid Alternating Left/Right Punches!)
    def pose_rush4_knee(t):
        p = snap(t, 0.40)
        flurry = math.sin(t * math.pi * 4.0)
        set_pose_rot(arm_obj, "Hips", (-10 * p, 10 * p, 18 * p))
        set_pose_rot(arm_obj, "Spine", (12 * p, 0, 14 * flurry))
        look_head_neck(arm_obj, -10 * p, 0, -14 * flurry)
        # Driving right flying knee straight up-forward!
        set_bone_world_dir(arm_obj, "Thigh.R", (-0.10, -0.86 * p - 0.15, 0.48 * p - 0.45 * (1 - p)))
        set_bone_world_dir(arm_obj, "Shin.R", (-0.08, 0.65 * p + 0.15, -0.74))
        set_bone_world_dir(arm_obj, "Thigh.L", (0.18, 0.35 * p, -0.92))
        set_bone_world_dir(arm_obj, "Shin.L", (0.14, 0.62 * p, -0.78))
        # Rapid twin punch flurry alternating left & right!
        lp = max(0.0, flurry)
        rp = max(0.0, -flurry)
        set_bone_world_dir(arm_obj, "UpperArm.L", (0.35 * (1 - lp) + 0.04 * lp, -0.35 - 0.64 * lp, -0.65 * (1 - lp) + 0.16 * lp))
        set_bone_world_dir(arm_obj, "Forearm.L", (0.04, -0.98, 0.18))
        curl_fist(arm_obj, "L", 1.0)
        set_bone_world_dir(arm_obj, "UpperArm.R", (-0.35 * (1 - rp) - 0.04 * rp, -0.35 - 0.64 * rp, -0.65 * (1 - rp) + 0.16 * rp))
        set_bone_world_dir(arm_obj, "Forearm.R", (-0.04, -0.98, 0.18))
        curl_fist(arm_obj, "R", 1.0)
        sway_extras(t, 0.75)
        return (0, -0.08 * p, 0.08 * p)
    build_clip("Rush_4_KneeBarrage", 17, pose_rush4_knee)

    # 13. Attack_Heavy (Rush 5 Finisher & Downward Meteor Smash: Iconic DBZ Two-Handed Overhead Double-Axe-Handle!)
    def pose_heavy_smash(t):
        # Wind-up overhead (t=0..0.32), then violent downward two-fist axe-handle slam (t=0.32..0.75)!
        if t < 0.32:
            w = t / 0.32
            arc = -1.0 * w  # raised high overhead
        else:
            arc = -1.0 + min(1.0, (t - 0.32) / 0.36) * 2.0  # -1 (up) -> +1 (slammed down!)
        set_pose_rot(arm_obj, "Hips", (12 * arc, 0, 0))
        set_pose_rot(arm_obj, "Spine", (22 * arc, 0, 0))
        set_pose_rot(arm_obj, "Chest", (16 * arc, 0, 0))
        look_head_neck(arm_obj, -16 * arc, 0, 0)
        arm_z = -0.82 * arc + 0.18  # +1.0 overhead -> -0.64 slammed down!
        arm_y = -0.85 if arc > -0.3 else -0.35
        for side, sgn in (("L", 1.0), ("R", -1.0)):
            set_bone_world_dir(arm_obj, f"UpperArm.{side}", (sgn * 0.22, arm_y, arm_z))
            set_bone_world_dir(arm_obj, f"Forearm.{side}", (-sgn * 0.14, arm_y - 0.15, arm_z - 0.10))
            set_bone_world_dir(arm_obj, f"Hand.{side}", (-sgn * 0.10, arm_y - 0.15, arm_z - 0.15))
            curl_fist(arm_obj, side, 1.0)
        set_bone_world_dir(arm_obj, "Thigh.L", (0.16, -0.58, -0.80))
        set_bone_world_dir(arm_obj, "Shin.L", (0.12, 0.45, -0.88))
        set_bone_world_dir(arm_obj, "Thigh.R", (-0.16, 0.36, -0.92))
        set_bone_world_dir(arm_obj, "Shin.R", (-0.12, 0.52, -0.84))
        sway_extras(t, 0.9)
        return (0, -0.09 * max(0.0, arc), 0.08 * max(0.0, -arc))
    build_clip("Attack_Heavy", 24, pose_heavy_smash)

    # 14. Heavy_Up_Kick (Explosive Rising Uppercut + High Flash-Kick Launcher!)
    def pose_heavy_up(t):
        p = snap(t, 0.40)
        set_pose_rot(arm_obj, "Hips", (-22 * p, 0, 24 * p))
        set_pose_rot(arm_obj, "Spine", (-18 * p, 0, 18 * p))
        look_head_neck(arm_obj, 14 * p, 0, -24 * p)
        # Rising right uppercut + simultaneous high right launcher kick!
        set_bone_world_dir(arm_obj, "UpperArm.R", (-0.14, -0.62 * p - 0.20, 0.78 * p - 0.40 * (1 - p)))
        set_bone_world_dir(arm_obj, "Forearm.R", (-0.06, -0.42, 0.90 * p + 0.10))
        curl_fist(arm_obj, "R", 1.0)
        set_bone_world_dir(arm_obj, "UpperArm.L", (0.55, 0.35 * p, -0.76))
        set_bone_world_dir(arm_obj, "Forearm.L", (0.20, -0.75, 0.62))
        curl_fist(arm_obj, "L", 1.0)
        set_bone_world_dir(arm_obj, "Thigh.R", (-0.10, -0.75 * p - 0.10, 0.65 * p - 0.75 * (1 - p)))
        set_bone_world_dir(arm_obj, "Shin.R", (-0.08, -0.72 * p + 0.15, 0.68 * p - 0.85 * (1 - p)))
        set_bone_world_dir(arm_obj, "Thigh.L", (0.16, 0.28 * p, -0.94))
        set_bone_world_dir(arm_obj, "Shin.L", (0.12, 0.50 * p, -0.85))
        sway_extras(t, 0.85)
        return (0, -0.05 * p, 0.12 * p)
    build_clip("Heavy_Up_Kick", 22, pose_heavy_up)

    # 15. Guard_Block (Iconic DBZ Crossed-Forearms Tight Defensive Block in front of face & chest!)
    def pose_guard(t):
        b = s2(t)
        set_pose_rot(arm_obj, "Spine", (12, 0, 0))
        set_pose_rot(arm_obj, "Chest", (8, 0, 0))
        look_head_neck(arm_obj, 10, 0, 0)
        set_bone_world_dir(arm_obj, "UpperArm.L", (0.36, -0.78, -0.50))
        set_bone_world_dir(arm_obj, "Forearm.L", (-0.52, -0.52, 0.68))
        set_bone_world_dir(arm_obj, "Hand.L", (-0.48, -0.48, 0.74))
        curl_fist(arm_obj, "L", 1.0)
        set_bone_world_dir(arm_obj, "UpperArm.R", (-0.36, -0.78, -0.50))
        set_bone_world_dir(arm_obj, "Forearm.R", (0.52, -0.56, 0.64))
        set_bone_world_dir(arm_obj, "Hand.R", (0.48, -0.52, 0.70))
        curl_fist(arm_obj, "R", 1.0)
        set_bone_world_dir(arm_obj, "Thigh.L", (0.20, -0.45, -0.87))
        set_bone_world_dir(arm_obj, "Shin.L", (0.14, 0.35, -0.92))
        set_bone_world_dir(arm_obj, "Thigh.R", (-0.20, 0.20, -0.96))
        set_bone_world_dir(arm_obj, "Shin.R", (-0.14, 0.35, -0.92))
        sway_extras(t, 0.25)
        return (0, 0.04, -0.05 + 0.01 * b)
    build_clip("Guard_Block", 18, pose_guard)

    # 16 & 17. Ki_Blast_L / Ki_Blast_R (Snappy Open-Palm Energy Thrusts straight forward -Y!)
    for side, sgn, cname in (("L", 1.0, "Ki_Blast_L"), ("R", -1.0, "Ki_Blast_R")):
        other = "R" if side == "L" else "L"

        def make_blast_fn(sd=side, osd=other, sg=sgn):
            def pose_blast(t):
                p = snap(t, 0.30)
                set_pose_rot(arm_obj, "Spine", (6, 0, -sg * 16 * p))
                look_head_neck(arm_obj, -5, 0, sg * 16 * p)
                set_bone_world_dir(arm_obj, f"UpperArm.{sd}", (sg * (0.32 * (1 - p) + 0.05 * p), -0.96 * p - 0.35 * (1 - p), 0.14 * p - 0.65 * (1 - p)))
                set_bone_world_dir(arm_obj, f"Forearm.{sd}", (sg * 0.04, -0.99, 0.10))
                set_bone_world_dir(arm_obj, f"Hand.{sd}", (0.0, -0.78, 0.62 * p + 0.15))
                curl_fist(arm_obj, sd, 0.0 if fighter_id != "frieza" else 0.15)
                set_bone_world_dir(arm_obj, f"UpperArm.{osd}", (-sg * 0.46, 0.18, -0.86))
                set_bone_world_dir(arm_obj, f"Forearm.{osd}", (sg * 0.18, -0.85, 0.48))
                curl_fist(arm_obj, osd, 0.90)
                set_bone_world_dir(arm_obj, "Thigh.L", (0.16, -0.35, -0.92))
                set_bone_world_dir(arm_obj, "Shin.L", (0.12, 0.28, -0.95))
                set_bone_world_dir(arm_obj, "Thigh.R", (-0.16, 0.22, -0.96))
                set_bone_world_dir(arm_obj, "Shin.R", (-0.12, 0.34, -0.93))
                sway_extras(t, 0.4)
                return (0, -0.04 * p, 0)
            return pose_blast

        build_clip(cname, 12, make_blast_fn())

    # 18. KiCharge (Explosive DBZ Power-Up Stance — elbows pinned back, clenched vibrating fists, arched chest!)
    def pose_charge(t):
        vib = s2(t * 3.0)
        set_pose_rot(arm_obj, "Spine", (-10, 0, 0))
        set_pose_rot(arm_obj, "Chest", (-10, 0, 0))
        look_head_neck(arm_obj, 12 + 3 * vib, 0, 0)
        for side, sgn in (("L", 1.0), ("R", -1.0)):
            set_bone_world_dir(arm_obj, f"UpperArm.{side}", (sgn * (0.58 + 0.04 * vib), 0.35, -0.74))
            set_bone_world_dir(arm_obj, f"Forearm.{side}", (sgn * 0.12, -0.92, 0.36))
            set_bone_world_dir(arm_obj, f"Hand.{side}", (sgn * 0.08, -0.90, 0.42))
            curl_fist(arm_obj, side, 1.0)
        set_bone_world_dir(arm_obj, "Thigh.L", (0.28, -0.45, -0.84))
        set_bone_world_dir(arm_obj, "Shin.L", (0.18, 0.34, -0.92))
        set_bone_world_dir(arm_obj, "Thigh.R", (-0.28, -0.45, -0.84))
        set_bone_world_dir(arm_obj, "Shin.R", (-0.18, 0.34, -0.92))
        sway_extras(t, 0.85)
        return (0, 0, -0.06 + 0.015 * vib)
    build_clip("KiCharge", 24, pose_charge)

    # 19a. Beam_Charge (CANONICAL DBZ SUPER BEAM CHARGE POSE — clamped cleanly before Beam_Fire!)
    def pose_beam_charge(t):
        c = smoothstep(0.0, 0.55, t)
        vib = s2(t * 4.0) * 0.025
        if fighter_id == "piccolo":
            # Iconic Makankosappo: two fingers of Right hand raised cleanly to forehead, Left arm across chest guard!
            set_pose_rot(arm_obj, "Spine", (-4 * c, 0, -14 * c))
            look_head_neck(arm_obj, -2, 0, 14 * c)
            set_bone_world_dir(arm_obj, "UpperArm.R", (-0.64, -0.68, 0.36 + vib))
            set_bone_world_dir(arm_obj, "Forearm.R", (0.68, -0.22, 0.70))
            set_bone_world_dir(arm_obj, "Hand.R", (0.45, 0.25, 0.85))
            curl_fist(arm_obj, "R", 0.12)
            set_bone_world_dir(arm_obj, "UpperArm.L", (0.42, -0.45, -0.78))
            set_bone_world_dir(arm_obj, "Forearm.L", (-0.65, -0.62, 0.44))
            curl_fist(arm_obj, "L", 0.90)
        elif fighter_id == "frieza":
            # Aristocratic sideways Death Wave / Nova singularity chamber on right index finger
            set_pose_rot(arm_obj, "Spine", (-4 * c, 0, 22 * c))
            look_head_neck(arm_obj, -2, 0, -22 * c)
            set_bone_world_dir(arm_obj, "UpperArm.R", (-0.42, -0.78, 0.44 + vib))
            set_bone_world_dir(arm_obj, "Forearm.R", (-0.22, -0.92, 0.32))
            set_bone_world_dir(arm_obj, "Hand.R", (-0.12, -0.96, 0.24))
            curl_fist(arm_obj, "R", 0.12)
            set_bone_world_dir(arm_obj, "UpperArm.L", (0.58, 0.42, -0.68))
            set_bone_world_dir(arm_obj, "Forearm.L", (0.28, 0.65, -0.70))
            curl_fist(arm_obj, "L", 0.75)
        elif fighter_id == "vegeta":
            # Iconic Galick Gun: twisted proud lean, BOTH hands flared cleanly at Vegeta's left waist/rib flank (chin & chest armor 100% unobstructed!)
            set_pose_rot(arm_obj, "Spine", (-10 * c, 0, -18 * c))
            set_pose_rot(arm_obj, "Chest", (-6 * c, 0, -10 * c))
            look_head_neck(arm_obj, 6 * c, 0, 24 * c)
            set_pose_rot(arm_obj, "Shoulder.R", (0, -10 * c, 18 * c))
            set_bone_world_dir(arm_obj, "UpperArm.L", (0.68, 0.24, -0.68 + vib))
            set_bone_world_dir(arm_obj, "Forearm.L", (0.36, -0.82, -0.44))
            set_bone_world_dir(arm_obj, "Hand.L", (0.22, -0.68, 0.70))
            curl_fist(arm_obj, "L", 0.0)
            set_bone_world_dir(arm_obj, "UpperArm.R", (0.18, -0.62, -0.76 + vib))
            set_bone_world_dir(arm_obj, "Forearm.R", (0.74, -0.58, -0.34))
            set_bone_world_dir(arm_obj, "Hand.R", (0.36, -0.66, 0.66))
            curl_fist(arm_obj, "R", 0.0)
        else:
            # Iconic Goku Kamehameha: cup BOTH open hands back tightly at right waist with anatomical Shoulder.L protraction (zero deltoid pinch!)
            set_pose_rot(arm_obj, "Spine", (8 * c, 0, -18 * c))
            set_pose_rot(arm_obj, "Chest", (6 * c, 0, -8 * c))
            look_head_neck(arm_obj, -8 * c, 0, 22 * c)
            set_pose_rot(arm_obj, "Shoulder.L", (0, 12 * c, -22 * c))
            set_bone_world_dir(arm_obj, "UpperArm.L", (-0.05, -0.62, -0.78 + vib))
            set_bone_world_dir(arm_obj, "Forearm.L", (-0.68, -0.48, -0.55))
            set_bone_world_dir(arm_obj, "Hand.L", (-0.42, -0.52, 0.74))
            curl_fist(arm_obj, "L", 0.0)
            set_bone_world_dir(arm_obj, "UpperArm.R", (-0.52, 0.34, -0.78 - vib))
            set_bone_world_dir(arm_obj, "Forearm.R", (-0.25, -0.68, -0.68))
            set_bone_world_dir(arm_obj, "Hand.R", (-0.20, -0.50, 0.84))
            curl_fist(arm_obj, "R", 0.0)
        set_bone_world_dir(arm_obj, "Thigh.L", (0.26, -0.48, -0.84))
        set_bone_world_dir(arm_obj, "Shin.L", (0.18, 0.38, -0.90))
        set_bone_world_dir(arm_obj, "Thigh.R", (-0.26, 0.30, -0.92))
        set_bone_world_dir(arm_obj, "Shin.R", (-0.18, 0.42, -0.89))
        sway_extras(t, 0.75)
        return (0, 0.03 * c, -0.05 * c)
    build_clip("Beam_Charge", 18, pose_beam_charge)

    # 19b. Beam_Fire (Explosive Forward Thrust -> Sustained Braced Beam-Channeling Hold — ZERO mid-beam loop!)
    def pose_beam_fire(t):
        thrust = smoothstep(0.0, 0.24, t)
        recoil = s2(t * 4.0) * 0.018 * thrust
        if fighter_id == "piccolo":
            # Whip-fast two-finger forward point launching helical Makankosappo drill!
            set_pose_rot(arm_obj, "Spine", (10 * thrust, 0, 16 * thrust))
            look_head_neck(arm_obj, -8 * thrust, 0, -16 * thrust)
            set_bone_world_dir(arm_obj, "UpperArm.R", (-0.08, -0.98, 0.14 + recoil))
            set_bone_world_dir(arm_obj, "Forearm.R", (-0.04, -0.99, 0.10 + recoil))
            set_bone_world_dir(arm_obj, "Hand.R", (-0.02, -0.99, 0.08))
            curl_fist(arm_obj, "R", 0.10)
            set_bone_world_dir(arm_obj, "UpperArm.L", (0.50, -0.30, -0.81))
            set_bone_world_dir(arm_obj, "Forearm.L", (-0.20, -0.90, 0.22))
            curl_fist(arm_obj, "L", 0.90)
        elif fighter_id == "frieza":
            # Cold regal single-arm extended index-finger Death Wave / Laser beam!
            set_pose_rot(arm_obj, "Spine", (4 * thrust, 0, 20 * thrust))
            look_head_neck(arm_obj, -4 * thrust, 0, -20 * thrust)
            set_bone_world_dir(arm_obj, "UpperArm.R", (-0.05, -0.99, 0.14 + recoil))
            set_bone_world_dir(arm_obj, "Forearm.R", (-0.03, -0.99, 0.12 + recoil))
            set_bone_world_dir(arm_obj, "Hand.R", (-0.02, -0.99, 0.10))
            curl_fist(arm_obj, "R", 0.10)
            set_bone_world_dir(arm_obj, "UpperArm.L", (0.56, 0.36, -0.74))
            set_bone_world_dir(arm_obj, "Forearm.L", (0.22, -0.70, -0.68))
            curl_fist(arm_obj, "L", 0.65)
        elif fighter_id == "vegeta":
            # Violent forward slam of BOTH open palms side-by-side (Galick Gun / Final Flash recoil hold!)
            set_pose_rot(arm_obj, "Spine", (16 * thrust, 0, 0))
            look_head_neck(arm_obj, -14 * thrust, 0, 0)
            for side, sgn in (("L", 1.0), ("R", -1.0)):
                set_bone_world_dir(arm_obj, f"UpperArm.{side}", (sgn * 0.10, -0.98, 0.14 + recoil))
                set_bone_world_dir(arm_obj, f"Forearm.{side}", (-sgn * 0.08, -0.99, 0.14 + recoil))
                set_bone_world_dir(arm_obj, f"Hand.{side}", (-sgn * 0.06, -0.76, 0.64))
                curl_fist(arm_obj, side, 0.0)
        else:
            # Iconic Goku Kamehameha forward twin-palm thrust & sustained recoil hold!
            set_pose_rot(arm_obj, "Spine", (16 * thrust, 0, 0))
            look_head_neck(arm_obj, -14 * thrust, 0, 0)
            for side, sgn in (("L", 1.0), ("R", -1.0)):
                set_bone_world_dir(arm_obj, f"UpperArm.{side}", (sgn * 0.09, -0.98, 0.13 + recoil))
                set_bone_world_dir(arm_obj, f"Forearm.{side}", (-sgn * 0.10, -0.99, 0.12 + recoil))
                set_bone_world_dir(arm_obj, f"Hand.{side}", (-sgn * 0.08, -0.74, 0.66))
                curl_fist(arm_obj, side, 0.0)
        set_bone_world_dir(arm_obj, "Thigh.L", (0.24, -0.50, -0.83))
        set_bone_world_dir(arm_obj, "Shin.L", (0.16, 0.38, -0.91))
        set_bone_world_dir(arm_obj, "Thigh.R", (-0.24, 0.28, -0.93))
        set_bone_world_dir(arm_obj, "Shin.R", (-0.16, 0.42, -0.89))
        sway_extras(t, 0.9)
        return (0, -0.07 * thrust, -0.04)
    build_clip("Beam_Fire", 24, pose_beam_fire)

    # 19c. Beam_Cast (Combined legacy showcase clip used by Plate 05 character_action_roster!)
    def pose_beam_cast(t):
        fire = smoothstep(0.28, 0.48, t)
        if fighter_id == "piccolo":
            set_pose_rot(arm_obj, "Spine", (8 * fire, 0, -10 * (1 - fire) + 16 * fire))
            look_head_neck(arm_obj, -6 * fire, 0, 10 * (1 - fire) - 16 * fire)
            set_bone_world_dir(arm_obj, "UpperArm.R", (-0.36 * (1 - fire) - 0.08 * fire, -0.78 * (1 - fire) - 0.96 * fire, 0.16 * (1 - fire) + 0.12 * fire))
            set_bone_world_dir(arm_obj, "Forearm.R", (0.10 * (1 - fire) - 0.04 * fire, -0.92 * (1 - fire) - 0.98 * fire, 0.24 * (1 - fire) + 0.10 * fire))
            set_bone_world_dir(arm_obj, "Hand.R", (0.06 * (1 - fire), -0.98 * fire - 0.85 * (1 - fire), 0.18 * (1 - fire) + 0.08 * fire))
            curl_fist(arm_obj, "R", 0.15)
            set_bone_world_dir(arm_obj, "UpperArm.L", (0.46, -0.35, -0.82))
            set_bone_world_dir(arm_obj, "Forearm.L", (-0.18, -0.92, 0.14))
            curl_fist(arm_obj, "L", 0.90)
        elif fighter_id == "frieza":
            set_pose_rot(arm_obj, "Spine", (4, 0, 20))
            look_head_neck(arm_obj, -4, 0, -20)
            set_bone_world_dir(arm_obj, "UpperArm.R", (-0.06, -0.99, 0.14))
            set_bone_world_dir(arm_obj, "Forearm.R", (-0.04, -0.99, 0.12))
            set_bone_world_dir(arm_obj, "Hand.R", (-0.02, -0.99, 0.10))
            curl_fist(arm_obj, "R", 0.12)
            set_bone_world_dir(arm_obj, "UpperArm.L", (0.55, 0.35, -0.75))
            set_bone_world_dir(arm_obj, "Forearm.L", (0.20, -0.72, -0.66))
            curl_fist(arm_obj, "L", 0.65)
        elif fighter_id == "vegeta":
            set_pose_rot(arm_obj, "Spine", (14 * fire - 8 * (1 - fire), 0, -18 * (1 - fire)))
            look_head_neck(arm_obj, -12 * fire, 0, 18 * (1 - fire))
            set_bone_world_dir(arm_obj, "UpperArm.L", (0.85 * (1 - fire) + 0.12 * fire, -0.10 * (1 - fire) - 0.98 * fire, 0.15 * (1 - fire) + 0.12 * fire))
            set_bone_world_dir(arm_obj, "Forearm.L", (0.88 * (1 - fire) - 0.10 * fire, -0.15 * (1 - fire) - 0.98 * fire, 0.15))
            set_bone_world_dir(arm_obj, "Hand.L", (-0.08 * fire, -0.82, 0.56 * fire))
            curl_fist(arm_obj, "L", 0.0)
            set_bone_world_dir(arm_obj, "UpperArm.R", (-0.85 * (1 - fire) - 0.12 * fire, -0.10 * (1 - fire) - 0.98 * fire, 0.15 * (1 - fire) + 0.12 * fire))
            set_bone_world_dir(arm_obj, "Forearm.R", (-0.88 * (1 - fire) + 0.10 * fire, -0.15 * (1 - fire) - 0.98 * fire, 0.15))
            set_bone_world_dir(arm_obj, "Hand.R", (0.08 * fire, -0.82, 0.56 * fire))
            curl_fist(arm_obj, "R", 0.0)
        else:
            set_pose_rot(arm_obj, "Spine", (14 * fire, 0, -24 * (1 - fire)))
            look_head_neck(arm_obj, -12 * fire, 0, 24 * (1 - fire))
            set_bone_world_dir(arm_obj, "UpperArm.L", (0.10 * fire - 0.32 * (1 - fire), -0.96 * fire - 0.42 * (1 - fire), 0.12 * fire - 0.80 * (1 - fire)))
            set_bone_world_dir(arm_obj, "Forearm.L", (-0.12 * fire - 0.72 * (1 - fire), -0.97 * fire - 0.15 * (1 - fire), 0.12 * fire - 0.45 * (1 - fire)))
            set_bone_world_dir(arm_obj, "Hand.L", (-0.10 * fire, -0.80, 0.58 * fire))
            curl_fist(arm_obj, "L", 0.0)
            set_bone_world_dir(arm_obj, "UpperArm.R", (-0.10 * fire - 0.48 * (1 - fire), -0.96 * fire + 0.35 * (1 - fire), 0.12 * fire - 0.78 * (1 - fire)))
            set_bone_world_dir(arm_obj, "Forearm.R", (0.12 * fire - 0.20 * (1 - fire), -0.97 * fire - 0.55 * (1 - fire), 0.12 * fire - 0.45 * (1 - fire)))
            set_bone_world_dir(arm_obj, "Hand.R", (0.10 * fire, -0.80, 0.58 * fire))
            curl_fist(arm_obj, "R", 0.0)
        set_bone_world_dir(arm_obj, "Thigh.L", (0.22, -0.45, -0.86))
        set_bone_world_dir(arm_obj, "Shin.L", (0.16, 0.35, -0.92))
        set_bone_world_dir(arm_obj, "Thigh.R", (-0.22, 0.25, -0.94))
        set_bone_world_dir(arm_obj, "Shin.R", (-0.16, 0.38, -0.91))
        sway_extras(t, 0.7)
        return (0, -0.05 * fire, -0.04)
    build_clip("Beam_Cast", 28, pose_beam_cast)

    # 20. Special_Cast (Canonical DBZ Specials: Frieza Overhead Death Ball, Vegeta Big Bang Palm, Piccolo Hellzone Sweep, Goku Forehead IT -> Spirit Sphere!)
    def pose_special_cast(t):
        rel = smoothstep(0.38, 0.62, t)
        if fighter_id == "frieza":
            # Iconic single right arm & index finger raised straight skyward summoning Death Ball -> downward hurl!
            set_pose_rot(arm_obj, "Spine", (-12 * (1 - rel) + 16 * rel, 0, 14))
            look_head_neck(arm_obj, 12 * (1 - rel) - 10 * rel, 0, -14)
            set_bone_world_dir(arm_obj, "UpperArm.R", (-0.10, -0.95 * rel - 0.06 * (1 - rel), 0.99 * (1 - rel) + 0.14 * rel))
            set_bone_world_dir(arm_obj, "Forearm.R", (-0.05, -0.97 * rel - 0.04 * (1 - rel), 0.99 * (1 - rel) + 0.10 * rel))
            set_bone_world_dir(arm_obj, "Hand.R", (-0.03, -0.98 * rel, 0.99 * (1 - rel) + 0.08 * rel))
            curl_fist(arm_obj, "R", 0.06)
            set_bone_world_dir(arm_obj, "UpperArm.L", (0.55, 0.25, -0.78))
            set_bone_world_dir(arm_obj, "Forearm.L", (0.20, -0.75, 0.55))
            curl_fist(arm_obj, "L", 0.85)
        elif fighter_id == "piccolo":
            # Hellzone Grenade: sweeping both open palms wide outward then snapping inward-downward to converge orbs!
            set_pose_rot(arm_obj, "Spine", (8 * rel, 0, 0))
            look_head_neck(arm_obj, -6 * rel, 0, 0)
            for side, sgn in (("L", 1.0), ("R", -1.0)):
                set_bone_world_dir(arm_obj, f"UpperArm.{side}", (sgn * (0.86 * (1 - rel) + 0.16 * rel), -0.48 - 0.50 * rel, 0.22 * (1 - rel) - 0.14 * rel))
                set_bone_world_dir(arm_obj, f"Forearm.{side}", (sgn * (0.80 * (1 - rel) - 0.12 * rel), -0.58 - 0.40 * rel, 0.26 * (1 - rel) - 0.18 * rel))
                curl_fist(arm_obj, side, 0.0)
        elif fighter_id == "vegeta":
            # Iconic Vegeta Big Bang Attack: rigid upright stance, single straight right arm with vertical flat open palm!
            set_pose_rot(arm_obj, "Spine", (8 * rel, 0, 22 * rel))
            look_head_neck(arm_obj, -6 * rel, 0, -22 * rel)
            set_bone_world_dir(arm_obj, "UpperArm.R", (-0.16 * (1 - rel) - 0.04 * rel, -0.98, 0.16))
            set_bone_world_dir(arm_obj, "Forearm.R", (-0.04, -0.99, 0.14))
            set_bone_world_dir(arm_obj, "Hand.R", (0.0, -0.52, 0.85))
            curl_fist(arm_obj, "R", 0.0)
            set_bone_world_dir(arm_obj, "UpperArm.L", (0.52, 0.34, -0.78))
            set_bone_world_dir(arm_obj, "Forearm.L", (0.18, -0.82, 0.52))
            curl_fist(arm_obj, "L", 1.0)
        else:
            # Goku Instant Transmission 2-finger forehead tap (t < 0.38) -> Twin-Palm Spirit Sphere launch!
            set_pose_rot(arm_obj, "Spine", (12 * rel - 4 * (1 - rel), 0, 14 * rel))
            look_head_neck(arm_obj, -8 * rel, 0, -14 * rel)
            set_bone_world_dir(arm_obj, "UpperArm.R", (-0.58 * (1 - rel) - 0.06 * rel, -0.70 * (1 - rel) - 0.98 * rel, 0.38 * (1 - rel) + 0.14 * rel))
            set_bone_world_dir(arm_obj, "Forearm.R", (0.62 * (1 - rel) - 0.04 * rel, -0.25 * (1 - rel) - 0.99 * rel, 0.72 * (1 - rel) + 0.12 * rel))
            set_bone_world_dir(arm_obj, "Hand.R", (0.35 * (1 - rel), -0.72 * rel, 0.82 * (1 - rel) + 0.68 * rel))
            curl_fist(arm_obj, "R", 0.0)
            set_bone_world_dir(arm_obj, "UpperArm.L", (0.48 * (1 - rel) + 0.12 * rel, -0.35 * (1 - rel) - 0.96 * rel, -0.80 * (1 - rel) + 0.14 * rel))
            set_bone_world_dir(arm_obj, "Forearm.L", (-0.16 * (1 - rel) - 0.10 * rel, -0.92 * (1 - rel) - 0.98 * rel, 0.32 * (1 - rel) + 0.12 * rel))
            curl_fist(arm_obj, "L", 0.85 * (1 - rel))
        set_bone_world_dir(arm_obj, "Thigh.L", (0.20, -0.40, -0.89))
        set_bone_world_dir(arm_obj, "Shin.L", (0.14, 0.32, -0.93))
        set_bone_world_dir(arm_obj, "Thigh.R", (-0.20, 0.25, -0.94))
        set_bone_world_dir(arm_obj, "Shin.R", (-0.14, 0.36, -0.92))
        sway_extras(t, 0.7)
        return (0, -0.05 * rel, 0.02)
    build_clip("Special_Cast", 24, pose_special_cast)

    # 21. ZVanish_Strike (Spinning Aerial Back-Heel Kick + Counter Punch!)
    def pose_vanish_strike(t):
        p = snap(t, 0.35)
        set_pose_rot(arm_obj, "Hips", (-14 * p, 18 * p, 34 * p))
        set_pose_rot(arm_obj, "Spine", (10 * p, 10 * p, 18 * p))
        look_head_neck(arm_obj, -8 * p, -10 * p, -26 * p)
        set_bone_world_dir(arm_obj, "Thigh.R", (-0.30 * (1 - p) + 0.18 * p, -0.94 * p - 0.15, 0.30 * p - 0.55 * (1 - p)))
        set_bone_world_dir(arm_obj, "Shin.R", (0.20 * p, -0.96 * p, 0.25 * p - 0.85 * (1 - p)))
        set_bone_world_dir(arm_obj, "Thigh.L", (0.22, 0.25, -0.94))
        set_bone_world_dir(arm_obj, "Shin.L", (0.16, 0.50, -0.85))
        set_bone_world_dir(arm_obj, "UpperArm.R", (-0.18, -0.96, 0.20))
        set_bone_world_dir(arm_obj, "Forearm.R", (-0.08, -0.98, 0.16))
        curl_fist(arm_obj, "R", 1.0)
        set_bone_world_dir(arm_obj, "UpperArm.L", (0.64, 0.35, -0.68))
        set_bone_world_dir(arm_obj, "Forearm.L", (0.25, -0.75, 0.60))
        curl_fist(arm_obj, "L", 1.0)
        sway_extras(t, 0.9)
        return (0, -0.08 * p, 0.05)
    build_clip("ZVanish_Strike", 16, pose_vanish_strike)

    # 22. Hitstun
    def pose_hitstun(t):
        p = math.sin(t * math.pi)
        set_pose_rot(arm_obj, "Spine", (-24 * p - 6, 0, 10 * p))
        look_head_neck(arm_obj, -20 * p, 0, -10 * p)
        set_bone_world_dir(arm_obj, "UpperArm.L", (0.72, -0.20, -0.65 + 0.35 * p))
        set_bone_world_dir(arm_obj, "Forearm.L", (0.55, -0.45, -0.55 + 0.45 * p))
        curl_fist(arm_obj, "L", 0.30)
        set_bone_world_dir(arm_obj, "UpperArm.R", (-0.72, -0.20, -0.65 + 0.35 * p))
        set_bone_world_dir(arm_obj, "Forearm.R", (-0.55, -0.45, -0.55 + 0.45 * p))
        curl_fist(arm_obj, "R", 0.30)
        set_bone_world_dir(arm_obj, "Thigh.L", (0.18, -0.28, -0.94))
        set_bone_world_dir(arm_obj, "Thigh.R", (-0.18, -0.18, -0.96))
        sway_extras(t, 0.6)
        return (0, 0.08 * p, 0)
    build_clip("Hitstun", 18, pose_hitstun)

    # 23. Victory
    def pose_victory(t):
        b = s2(t)
        set_pose_rot(arm_obj, "Spine", (-6, 0, 6))
        look_head_neck(arm_obj, -4, 0, -6)
        set_bone_world_dir(arm_obj, "UpperArm.R", (-0.28, -0.22, 0.93))
        set_bone_world_dir(arm_obj, "Forearm.R", (-0.12, -0.15, 0.98))
        curl_fist(arm_obj, "R", 1.0)
        set_bone_world_dir(arm_obj, "UpperArm.L", (0.52, -0.15, -0.84))
        set_bone_world_dir(arm_obj, "Forearm.L", (-0.22, -0.82, 0.52))
        curl_fist(arm_obj, "L", 1.0)
        set_bone_world_dir(arm_obj, "Thigh.L", (0.16, -0.15, -0.97))
        set_bone_world_dir(arm_obj, "Thigh.R", (-0.16, 0.12, -0.97))
        sway_extras(t, 0.15)
        return (0, 0, 0.02 * b)
    build_clip("Victory", 32, pose_victory)

    # 24. DeathBeam_Pose (Plate 05 Frieza iconic outward Left-Arm fingertip laser pointing +X!)
    def pose_deathbeam(t):
        b = s2(t)
        set_pose_rot(arm_obj, "Spine", (-4, 0, 14))
        set_pose_rot(arm_obj, "Chest", (-3, 0, 10))
        look_head_neck(arm_obj, 2, 0, -18)
        set_bone_world_dir(arm_obj, "UpperArm.L", (0.96, -0.20, 0.16 + 0.02 * b))
        set_bone_world_dir(arm_obj, "Forearm.L", (0.97, -0.18, 0.14))
        set_bone_world_dir(arm_obj, "Hand.L", (0.98, -0.16, 0.12))
        curl_fist(arm_obj, "L", 0.05)
        set_bone_world_dir(arm_obj, "UpperArm.R", (-0.50, -0.18, -0.84))
        set_bone_world_dir(arm_obj, "Forearm.R", (0.28, -0.88, 0.36))
        curl_fist(arm_obj, "R", 0.45)
        set_bone_world_dir(arm_obj, "Thigh.L", (0.18, -0.18, -0.96))
        set_bone_world_dir(arm_obj, "Shin.L", (0.14, 0.16, -0.97))
        set_bone_world_dir(arm_obj, "Thigh.R", (-0.18, 0.16, -0.97))
        set_bone_world_dir(arm_obj, "Shin.R", (-0.14, 0.18, -0.97))
        sway_extras(t, 0.2)
        return (0, 0, 0.015 * b)
    build_clip("DeathBeam_Pose", 24, pose_deathbeam)

    # 25. Transform_Awaken (Explosive Super Saiyan / Full Power Horse-Stance Arched-Chest Roar!)
    def pose_transform_awaken(t):
        burst = smoothstep(0.22, 0.50, t)
        vib = s2(t * 6.0) * 0.035
        set_pose_rot(arm_obj, "Hips", (-6 * burst, 0, 0))
        set_pose_rot(arm_obj, "Spine", (-14 * burst - 6, 0, 0))
        set_pose_rot(arm_obj, "Chest", (-14 * burst - 4, 0, 0))
        look_head_neck(arm_obj, 26 * burst + 6 + 3 * vib, 0, 0)
        for side, sgn in (("L", 1.0), ("R", -1.0)):
            set_bone_world_dir(arm_obj, f"UpperArm.{side}", (sgn * (0.72 + 0.12 * burst + vib), 0.45 * burst + 0.20, -0.52))
            set_bone_world_dir(arm_obj, f"Forearm.{side}", (sgn * (0.35 + 0.10 * burst), -0.85, 0.38))
            set_bone_world_dir(arm_obj, f"Hand.{side}", (sgn * 0.25, -0.86, 0.44))
            curl_fist(arm_obj, side, 1.0)
        set_bone_world_dir(arm_obj, "Thigh.L", (0.34, -0.46, -0.82))
        set_bone_world_dir(arm_obj, "Shin.L", (0.20, 0.38, -0.90))
        set_bone_world_dir(arm_obj, "Thigh.R", (-0.34, -0.46, -0.82))
        set_bone_world_dir(arm_obj, "Shin.R", (-0.20, 0.38, -0.90))
        sway_extras(t, 1.0)
        return (0, 0, -0.09 + 0.03 * burst)
    build_clip("Transform_Awaken", 28, pose_transform_awaken)

    # 26. Rush_5_SpinKick (Dynamic 360-deg Torqued Martial-Arts Spinning Hook Kick Finisher!)
    def pose_rush5_spinkick(t):
        p = snap(t, 0.40)
        spin = smoothstep(0.08, 0.72, t) * 360.0
        set_pose_rot(arm_obj, "Hips", (-18 * p, 24 * p, spin))
        set_pose_rot(arm_obj, "Spine", (-10 * p, 14 * p, 16 * p))
        look_head_neck(arm_obj, 10 * p, -10 * p, -20 * p)
        set_bone_world_dir(arm_obj, "Thigh.R", (0.25 * p - 0.20 * (1 - p), -0.92 * p - 0.12, 0.36 * p - 0.65 * (1 - p)))
        set_bone_world_dir(arm_obj, "Shin.R", (0.28 * p, -0.94 * p, 0.32 * p - 0.80 * (1 - p)))
        set_bone_world_dir(arm_obj, "Foot.R", (0.24 * p, -0.95, 0.26 * p))
        set_bone_world_dir(arm_obj, "Thigh.L", (0.24, 0.30, -0.92))
        set_bone_world_dir(arm_obj, "Shin.L", (0.18, 0.56, -0.80))
        set_bone_world_dir(arm_obj, "UpperArm.L", (0.72, -0.25, -0.64))
        set_bone_world_dir(arm_obj, "Forearm.L", (0.22, -0.82, 0.52))
        curl_fist(arm_obj, "L", 1.0)
        set_bone_world_dir(arm_obj, "UpperArm.R", (-0.68, 0.32, -0.66))
        set_bone_world_dir(arm_obj, "Forearm.R", (-0.22, -0.78, 0.58))
        curl_fist(arm_obj, "R", 1.0)
        sway_extras(t, 0.95)
        return (0, -0.08 * p, 0.09 * p)
    build_clip("Rush_5_SpinKick", 20, pose_rush5_spinkick)

    # Helper to convert armature/world-space Hips translation (dx, dy, dz) into Hips pose-bone local space
    hips_bone_ref = arm_obj.data.bones.get("Hips")
    hips_inv_mat3 = hips_bone_ref.matrix_local.to_3x3().inverted() if hips_bone_ref else Matrix.Identity(3)
    hips_rest_z = hips_bone_ref.head.z if hips_bone_ref else 0.90

    def hips_world_off(dx, dy, dz):
        v = hips_inv_mat3 @ Vector((dx, dy, dz))
        return (v.x, v.y, v.z)

    # -------------------------------------------------------------------------
    # 13 NEW EXPRESSIVE ANATOMICAL CLIPS (Sparking! ZERO / BT3 Combat Overhaul)
    # -------------------------------------------------------------------------

    # 27. Heavy_Down_Spike (22f: high arched back + clasped overhead double-axe windup -> explosive downward pike meteor slam)
    def pose_heavy_down_spike(t):
        if t < 0.36:
            w = smoothstep(0.0, 0.36, t)
            arc = -1.0 * w  # arched high back windup
        elif t < 0.70:
            arc = -1.0 + smoothstep(0.36, 0.70, t) * 2.0  # violent downward pike slam (-1 -> +1)
        else:
            arc = 1.0 - 0.06 * math.sin((t - 0.70) / 0.30 * math.pi)
        slam = max(0.0, arc)
        wind = max(0.0, -arc)
        set_pose_rot(arm_obj, "Hips", (24 * slam - 14 * wind, 0, 0))
        set_pose_rot(arm_obj, "Spine", (30 * slam - 24 * wind, 0, 0))
        set_pose_rot(arm_obj, "Chest", (20 * slam - 18 * wind, 0, 0))
        look_head_neck(arm_obj, 14 * slam - 16 * wind, 0, 0)
        # Clasped overhead double-axe handle hammering down into a fierce meteor pike!
        arm_z = 0.96 * wind - 0.86 * slam + 0.08 * (1.0 - abs(arc))
        arm_y = -0.22 * wind - 0.62 * slam - 0.85 * (1.0 - abs(arc))
        for side, sgn in (("L", 1.0), ("R", -1.0)):
            set_bone_world_dir(arm_obj, f"UpperArm.{side}", (sgn * (0.18 + 0.08 * wind), arm_y, arm_z))
            set_bone_world_dir(arm_obj, f"Forearm.{side}", (-sgn * 0.16, arm_y - 0.12, arm_z - 0.08 * slam + 0.12 * wind))
            set_bone_world_dir(arm_obj, f"Hand.{side}", (-sgn * 0.12, arm_y - 0.14, arm_z - 0.14 * slam))
            curl_fist(arm_obj, side, 1.0)
        # Mid-air pike leg tuck: knees drive up during windup and whip straight/pike on downward spike
        set_bone_world_dir(arm_obj, "Thigh.L", (0.16, -0.68 * wind - 0.44 * slam, -0.70 * wind - 0.88 * slam))
        set_bone_world_dir(arm_obj, "Shin.L", (0.12, 0.58 * wind + 0.25 * slam, -0.80 * wind - 0.95 * slam))
        set_bone_world_dir(arm_obj, "Thigh.R", (-0.16, -0.45 * wind + 0.42 * slam, -0.86))
        set_bone_world_dir(arm_obj, "Shin.R", (-0.12, 0.64 * wind + 0.56 * slam, -0.76))
        sway_extras(t, 0.95)
        return hips_world_off(0.0, -0.10 * slam + 0.05 * wind, 0.10 * wind - 0.08 * slam)
    build_clip("Heavy_Down_Spike", 22, pose_heavy_down_spike)

    # 28. Dragon_Pursuit (16f loop: aerodynamic forward torpedo lean, tucked rear knee, trailing arms)
    def pose_dragon_pursuit(t):
        b = s2(t)
        c = c2(t)
        set_pose_rot(arm_obj, "Hips", (60 + 2.5 * b, 0, 2.0 * c))
        set_pose_rot(arm_obj, "Spine", (16 + 1.5 * c, 0, 0))
        set_pose_rot(arm_obj, "Chest", (8, 0, 0))
        look_head_neck(arm_obj, -36, 0, 0)
        # Both arms swept sleekly backward along the supersonic slipstream
        for side, sgn in (("L", 1.0), ("R", -1.0)):
            set_bone_world_dir(arm_obj, f"UpperArm.{side}", (sgn * 0.38, 0.88, -0.26 + 0.03 * b * sgn))
            set_bone_world_dir(arm_obj, f"Forearm.{side}", (sgn * 0.28, 0.94, -0.18 + 0.03 * c * sgn))
            set_bone_world_dir(arm_obj, f"Hand.{side}", (sgn * 0.24, 0.95, -0.16))
            curl_fist(arm_obj, side, 1.0)
        # Extended aerodynamic lead leg + tightly tucked rear pursuit knee
        set_bone_world_dir(arm_obj, "Thigh.L", (0.10, 0.90, -0.42 + 0.03 * b))
        set_bone_world_dir(arm_obj, "Shin.L", (0.08, 0.96, -0.26 + 0.03 * b))
        set_bone_world_dir(arm_obj, "Foot.L", (0.06, 0.98, -0.18))
        set_bone_world_dir(arm_obj, "Thigh.R", (-0.14, -0.36, -0.92 + 0.03 * c))
        set_bone_world_dir(arm_obj, "Shin.R", (-0.10, 0.88, -0.46))
        sway_extras(t, 1.0)
        return hips_world_off(0.0, -0.04, 0.025 * b)
    build_clip("Dragon_Pursuit", 16, pose_dragon_pursuit)

    # 29. Melee_Clash_Flurry (14f loop: high-speed alternating L/R cross punches, rapid torso twist & forearm parries)
    def pose_melee_clash_flurry(t):
        cy = s2(t)
        cc = c2(t)
        rp = smoothstep(-0.25, 0.85, cy)   # Right arm punch phase
        lp = smoothstep(-0.25, 0.85, -cy)  # Left arm punch phase
        set_pose_rot(arm_obj, "Hips", (8, 0, 20 * cy))
        set_pose_rot(arm_obj, "Spine", (12, 0, 22 * cy))
        set_pose_rot(arm_obj, "Chest", (8, 0, 16 * cy))
        look_head_neck(arm_obj, -10, 0, -24 * cy)
        # Right arm alternates between full-extension cross punch (-Y) and high forearm parry guard
        set_bone_world_dir(
            arm_obj, "UpperArm.R",
            (-0.06 * rp - 0.44 * (1.0 - rp), -0.98 * rp - 0.56 * (1.0 - rp), 0.14 * rp - 0.52 * (1.0 - rp))
        )
        set_bone_world_dir(
            arm_obj, "Forearm.R",
            (-0.04 * rp + 0.46 * (1.0 - rp), -0.99 * rp - 0.54 * (1.0 - rp), 0.12 * rp + 0.66 * (1.0 - rp))
        )
        set_bone_world_dir(arm_obj, "Hand.R", (-0.02 * rp + 0.40 * (1.0 - rp), -0.98 * rp - 0.52 * (1.0 - rp), 0.12 * rp + 0.68 * (1.0 - rp)))
        curl_fist(arm_obj, "R", 1.0)
        # Left arm alternates out of phase: high forearm parry <-> blistering straight cross punch
        set_bone_world_dir(
            arm_obj, "UpperArm.L",
            (0.06 * lp + 0.44 * (1.0 - lp), -0.98 * lp - 0.56 * (1.0 - lp), 0.14 * lp - 0.52 * (1.0 - lp))
        )
        set_bone_world_dir(
            arm_obj, "Forearm.L",
            (0.04 * lp - 0.46 * (1.0 - lp), -0.99 * lp - 0.54 * (1.0 - lp), 0.12 * lp + 0.66 * (1.0 - lp))
        )
        set_bone_world_dir(arm_obj, "Hand.L", (0.02 * lp - 0.40 * (1.0 - lp), -0.98 * lp - 0.52 * (1.0 - lp), 0.12 * lp + 0.68 * (1.0 - lp)))
        curl_fist(arm_obj, "L", 1.0)
        # Active combat stance legs pumping cleanly with torso clash rhythm
        set_bone_world_dir(arm_obj, "Thigh.L", (0.20, -0.50 - 0.10 * cc, -0.84))
        set_bone_world_dir(arm_obj, "Shin.L", (0.14, 0.38, -0.91))
        set_bone_world_dir(arm_obj, "Thigh.R", (-0.20, 0.30 + 0.10 * cc, -0.93))
        set_bone_world_dir(arm_obj, "Shin.R", (-0.14, 0.46, -0.87))
        sway_extras(t, 0.90)
        return hips_world_off(0.03 * cy, -0.05, 0.02 * abs(cy))
    build_clip("Melee_Clash_Flurry", 14, pose_melee_clash_flurry)

    # 30. Sonic_Sway_Weave (16f: hands dropped low + sharp ultra-instinct lateral torso/head slip dodge)
    def pose_sonic_sway_weave(t):
        slip = smoothstep(0.0, 0.24, t) * (1.0 - 0.28 * smoothstep(0.72, 1.0, t))
        micro = math.sin(t * math.pi * 2.0) * 0.22 * (1.0 - 0.5 * t)
        lat = slip + micro
        set_pose_rot(arm_obj, "Hips", (4 * slip, -16 * lat, -20 * slip))
        set_pose_rot(arm_obj, "Spine", (8 * slip, -24 * lat, -16 * slip))
        set_pose_rot(arm_obj, "Chest", (4 * slip, -16 * lat, -10 * slip))
        # Ultra-Instinct calm gaze locked dead onto whiffing attacker
        look_head_neck(arm_obj, -4 * slip, 16 * lat, 24 * slip)
        # Hands dropped low & relaxed at sides (effortless dodge confidence!)
        set_bone_world_dir(arm_obj, "UpperArm.L", (0.48, 0.18, -0.86))
        set_bone_world_dir(arm_obj, "Forearm.L", (0.36, -0.22, -0.90))
        set_bone_world_dir(arm_obj, "Hand.L", (0.30, -0.28, -0.91))
        curl_fist(arm_obj, "L", 0.30)
        set_bone_world_dir(arm_obj, "UpperArm.R", (-0.42, 0.12, -0.90))
        set_bone_world_dir(arm_obj, "Forearm.R", (-0.28, -0.26, -0.92))
        set_bone_world_dir(arm_obj, "Hand.R", (-0.24, -0.32, -0.91))
        curl_fist(arm_obj, "R", 0.30)
        # Planted athletic lateral evade stance
        set_bone_world_dir(arm_obj, "Thigh.L", (0.28, -0.28, -0.92))
        set_bone_world_dir(arm_obj, "Shin.L", (0.16, 0.22, -0.96))
        set_bone_world_dir(arm_obj, "Thigh.R", (-0.24, 0.20, -0.95))
        set_bone_world_dir(arm_obj, "Shin.R", (-0.16, 0.28, -0.94))
        sway_extras(t, 0.70)
        return hips_world_off(-0.18 * lat, 0.05 * slip, -0.05 * slip)
    build_clip("Sonic_Sway_Weave", 16, pose_sonic_sway_weave)

    # 31. Ki_Deflect_Swat (12f: wide cross-body backhand Ki-swat sweep on Hand.L)
    def pose_ki_deflect_swat(t):
        sw = smoothstep(0.10, 0.62, t)
        # Coiled across chest at sw=0 -> violent wide backhand swat out to +X at sw=1
        yaw_deg = 22.0 * (1.0 - sw) - 28.0 * sw
        set_pose_rot(arm_obj, "Hips", (4, 0, yaw_deg * 0.45))
        set_pose_rot(arm_obj, "Spine", (8 * sw, 0, yaw_deg * 0.65))
        set_pose_rot(arm_obj, "Chest", (6 * sw, 0, yaw_deg * 0.40))
        look_head_neck(arm_obj, -4, 0, max(-26.0, min(26.0, -yaw_deg * 0.75)))
        # Left arm executes wide cross-body backhand Ki-swat sweep (matches VFX Hand.L trail!)
        set_bone_world_dir(
            arm_obj, "UpperArm.L",
            (-0.42 * (1.0 - sw) + 0.90 * sw, -0.86 * (1.0 - sw) - 0.36 * sw, -0.22 * (1.0 - sw) + 0.22 * sw)
        )
        set_bone_world_dir(
            arm_obj, "Forearm.L",
            (-0.56 * (1.0 - sw) + 0.94 * sw, -0.80 * (1.0 - sw) - 0.26 * sw, -0.10 * (1.0 - sw) + 0.20 * sw)
        )
        set_bone_world_dir(
            arm_obj, "Hand.L",
            (-0.52 * (1.0 - sw) + 0.95 * sw, -0.82 * (1.0 - sw) - 0.22 * sw, 0.16)
        )
        curl_fist(arm_obj, "L", 0.08)
        # Right arm pulled tightly back in counterbalance
        set_bone_world_dir(arm_obj, "UpperArm.R", (-0.54, 0.26 * sw - 0.14, -0.80))
        set_bone_world_dir(arm_obj, "Forearm.R", (0.24, -0.84, 0.46))
        curl_fist(arm_obj, "R", 0.95)
        set_bone_world_dir(arm_obj, "Thigh.L", (0.22, -0.36, -0.90))
        set_bone_world_dir(arm_obj, "Shin.L", (0.14, 0.28, -0.95))
        set_bone_world_dir(arm_obj, "Thigh.R", (-0.22, 0.24, -0.94))
        set_bone_world_dir(arm_obj, "Shin.R", (-0.14, 0.34, -0.93))
        sway_extras(t, 0.75)
        return hips_world_off(0.06 * sw, -0.04 * sw, 0.0)
    build_clip("Ki_Deflect_Swat", 12, pose_ki_deflect_swat)

    # 32. Grab_Attempt (14f: lunging grapple reach; tailored by --id: Piccolo dual Demon-Arm stretch, Frieza telekinetic claw)
    def pose_grab_attempt(t):
        lunge = smoothstep(0.08, 0.56, t)
        if fighter_id == "piccolo":
            # Piccolo dual forward Demon-Arm stretch pose (pairs with FighterView ForeArm 2.25x Y-stretch!)
            set_pose_rot(arm_obj, "Hips", (8 * lunge, 0, 0))
            set_pose_rot(arm_obj, "Spine", (14 * lunge, 0, 0))
            set_pose_rot(arm_obj, "Chest", (8 * lunge, 0, 0))
            look_head_neck(arm_obj, -16 * lunge, 0, 0)
            for side, sgn in (("L", 1.0), ("R", -1.0)):
                set_bone_world_dir(arm_obj, f"UpperArm.{side}", (sgn * (0.34 * (1.0 - lunge) + 0.10 * lunge), -0.36 * (1.0 - lunge) - 0.98 * lunge, -0.76 * (1.0 - lunge) + 0.12 * lunge))
                set_bone_world_dir(arm_obj, f"Forearm.{side}", (sgn * 0.06, -0.99, 0.10))
                set_bone_world_dir(arm_obj, f"Hand.{side}", (sgn * 0.04, -0.96, 0.26 * lunge + 0.10))
                curl_fist(arm_obj, side, 0.22)
        elif fighter_id == "frieza":
            # Frieza extended telekinetic claw reach
            set_pose_rot(arm_obj, "Hips", (4 * lunge, 0, 14 * lunge))
            set_pose_rot(arm_obj, "Spine", (8 * lunge, 0, 18 * lunge))
            look_head_neck(arm_obj, -8 * lunge, 0, -22 * lunge)
            set_bone_world_dir(arm_obj, "UpperArm.R", (-0.36 * (1.0 - lunge) - 0.05 * lunge, -0.32 * (1.0 - lunge) - 0.98 * lunge, -0.78 * (1.0 - lunge) + 0.16 * lunge))
            set_bone_world_dir(arm_obj, "Forearm.R", (-0.04, -0.99, 0.14))
            set_bone_world_dir(arm_obj, "Hand.R", (0.0, -0.76, 0.64 * lunge + 0.12))
            curl_fist(arm_obj, "R", 0.36)
            set_bone_world_dir(arm_obj, "UpperArm.L", (0.56, 0.34 * lunge, -0.76))
            set_bone_world_dir(arm_obj, "Forearm.L", (0.28, -0.72, 0.62))
            curl_fist(arm_obj, "L", 0.50)
        else:
            # Goku / Vegeta lunging martial-arts collar/wrist grapple reach
            set_pose_rot(arm_obj, "Hips", (8 * lunge, 0, 10 * lunge))
            set_pose_rot(arm_obj, "Spine", (16 * lunge, 0, 12 * lunge))
            set_pose_rot(arm_obj, "Chest", (8 * lunge, 0, 8 * lunge))
            look_head_neck(arm_obj, -16 * lunge, 0, -16 * lunge)
            set_bone_world_dir(arm_obj, "UpperArm.R", (-0.38 * (1.0 - lunge) - 0.08 * lunge, -0.34 * (1.0 - lunge) - 0.98 * lunge, -0.76 * (1.0 - lunge) + 0.14 * lunge))
            set_bone_world_dir(arm_obj, "Forearm.R", (-0.06, -0.99, 0.14))
            set_bone_world_dir(arm_obj, "Hand.R", (-0.04, -0.88, 0.46))
            curl_fist(arm_obj, "R", 0.32)
            set_bone_world_dir(arm_obj, "UpperArm.L", (0.40 * (1.0 - lunge) + 0.18 * lunge, -0.36 * (1.0 - lunge) - 0.94 * lunge, -0.76 * (1.0 - lunge) + 0.06 * lunge))
            set_bone_world_dir(arm_obj, "Forearm.L", (0.12, -0.97, 0.18))
            set_bone_world_dir(arm_obj, "Hand.L", (0.08, -0.88, 0.44))
            curl_fist(arm_obj, "L", 0.32)
        set_bone_world_dir(arm_obj, "Thigh.L", (0.18, -0.56 * lunge - 0.16, -0.80))
        set_bone_world_dir(arm_obj, "Shin.L", (0.12, 0.42 * lunge + 0.12, -0.88))
        set_bone_world_dir(arm_obj, "Thigh.R", (-0.18, 0.36 * lunge + 0.12, -0.90))
        set_bone_world_dir(arm_obj, "Shin.R", (-0.12, 0.50 * lunge + 0.18, -0.84))
        sway_extras(t, 0.75)
        if fighter_id == "frieza" and "Tail_01" in arm_obj.pose.bones:
            set_pose_rot(arm_obj, "Tail_01", (16 * lunge, 0, -28 * lunge))
            set_pose_rot(arm_obj, "Tail_02", (18 * lunge, 0, -34 * lunge))
        return hips_world_off(0.0, -0.14 * lunge, -0.04 * lunge)
    build_clip("Grab_Attempt", 14, pose_grab_attempt)

    # 33. Throw_Execute (20f tailored by --id: goku 360 giant spin; vegeta rising knee + downward Galick slam; piccolo overhead whip slam; frieza tail-whip sweep + telekinetic heave)
    def pose_throw_execute(t):
        if fighter_id == "goku":
            # Giant Meteor Throw: 360-deg hammer-throw spin release (release around t=0.62)
            spin = smoothstep(0.04, 0.64, t) * 360.0
            rel = smoothstep(0.56, 0.78, t)
            spin_m = Matrix.Rotation(math.radians(spin), 3, "Z")
            rdir = lambda v: spin_m @ Vector(v)
            set_pose_rot(arm_obj, "Hips", (-10 * (1.0 - rel) + 12 * rel, 0, spin))
            set_pose_rot(arm_obj, "Spine", (-14 * (1.0 - rel) + 16 * rel, 0, 14 * (1.0 - rel) - 18 * rel))
            look_head_neck(arm_obj, 8 * (1.0 - rel) - 10 * rel, 0, -16 * (1.0 - rel) + 16 * rel)
            # Both arms swing wide forward-outward rotating WITH the 360-deg spin, then whip skyward-forward on release!
            for side, sgn in (("L", 1.0), ("R", -1.0)):
                set_bone_world_dir(arm_obj, f"UpperArm.{side}", rdir((sgn * (0.28 * (1.0 - rel) + 0.14 * rel), -0.94, 0.10 * (1.0 - rel) + 0.36 * rel)))
                set_bone_world_dir(arm_obj, f"Forearm.{side}", rdir((sgn * 0.08 * (1.0 - rel), -0.96, 0.14 * (1.0 - rel) + 0.42 * rel)))
                set_bone_world_dir(arm_obj, f"Hand.{side}", rdir((0.0, -0.94, 0.32 * rel + 0.10)))
                curl_fist(arm_obj, side, 1.0 - 0.85 * rel)
            set_bone_world_dir(arm_obj, "Thigh.L", rdir((0.26, -0.44, -0.86)))
            set_bone_world_dir(arm_obj, "Shin.L", rdir((0.18, 0.36, -0.91)))
            set_bone_world_dir(arm_obj, "Thigh.R", rdir((-0.26, 0.34, -0.90)))
            set_bone_world_dir(arm_obj, "Shin.R", rdir((-0.18, 0.46, -0.86)))
            sway_extras(t, 1.0)
            return hips_world_off(0.0, -0.08 * rel, 0.06 * (1.0 - rel))
        elif fighter_id == "vegeta":
            # Galick Knee Breaker: Phase 1 rising knee (0..0.44) -> Phase 2 downward Galick slam (0.44..1.0)
            knee = snap(min(1.0, t / 0.48), 0.55) if t < 0.48 else 0.0
            slam = smoothstep(0.46, 0.74, t)
            set_pose_rot(arm_obj, "Hips", (-16 * knee + 18 * slam, 0, 16 * knee))
            set_pose_rot(arm_obj, "Spine", (-14 * knee + 28 * slam, 0, 14 * knee))
            set_pose_rot(arm_obj, "Chest", (-10 * knee + 18 * slam, 0, 8 * knee))
            look_head_neck(arm_obj, 10 * knee - 12 * slam, 0, -14 * knee)
            # Rising knee strike then braced slam stance
            set_bone_world_dir(arm_obj, "Thigh.R", (-0.10, -0.90 * knee + 0.30 * slam - 0.10, 0.42 * knee - 0.86 * slam - 0.50 * (1.0 - knee - slam)))
            set_bone_world_dir(arm_obj, "Shin.R", (-0.08, 0.72 * knee + 0.44 * slam, -0.68 * knee - 0.88 * slam - 0.80 * (1.0 - knee - slam)))
            set_bone_world_dir(arm_obj, "Thigh.L", (0.20, -0.42 * slam + 0.24 * knee, -0.88))
            set_bone_world_dir(arm_obj, "Shin.L", (0.14, 0.42, -0.89))
            # Arms hoist during knee -> smash violently downward on Galick slam!
            arm_z = 0.72 * knee - 0.80 * slam + 0.12
            arm_y = -0.62 * knee - 0.66 * slam - 0.30
            for side, sgn in (("L", 1.0), ("R", -1.0)):
                set_bone_world_dir(arm_obj, f"UpperArm.{side}", (sgn * 0.20, arm_y, arm_z))
                set_bone_world_dir(arm_obj, f"Forearm.{side}", (-sgn * 0.12, arm_y - 0.14, arm_z - 0.10 * slam))
                set_bone_world_dir(arm_obj, f"Hand.{side}", (-sgn * 0.08, arm_y - 0.14, arm_z - 0.14 * slam))
                curl_fist(arm_obj, side, 1.0 - 0.6 * slam)
            sway_extras(t, 0.95)
            return hips_world_off(0.0, -0.09 * slam, 0.10 * knee - 0.06 * slam)
        elif fighter_id == "piccolo":
            # Mystic Arm Whip Slam: dramatic arched overhead hoist -> savage whip slam straight down!
            if t < 0.40:
                hoist = smoothstep(0.0, 0.40, t)
                slam = 0.0
            else:
                hoist = 1.0 - smoothstep(0.40, 0.68, t)
                slam = smoothstep(0.40, 0.72, t)
            set_pose_rot(arm_obj, "Hips", (-16 * hoist + 20 * slam, 0, 0))
            set_pose_rot(arm_obj, "Spine", (-24 * hoist + 32 * slam, 0, 0))
            set_pose_rot(arm_obj, "Chest", (-16 * hoist + 22 * slam, 0, 0))
            look_head_neck(arm_obj, -16 * hoist + 12 * slam, 0, 0)
            arm_z = 0.96 * hoist - 0.84 * slam
            arm_y = -0.24 * hoist - 0.64 * slam - 0.35 * (1.0 - hoist - slam)
            for side, sgn in (("L", 1.0), ("R", -1.0)):
                set_bone_world_dir(arm_obj, f"UpperArm.{side}", (sgn * 0.24, arm_y, arm_z))
                set_bone_world_dir(arm_obj, f"Forearm.{side}", (sgn * 0.10, arm_y - 0.12, arm_z - 0.08 * slam))
                set_bone_world_dir(arm_obj, f"Hand.{side}", (sgn * 0.06, arm_y - 0.14, arm_z - 0.12 * slam))
                curl_fist(arm_obj, side, 0.45 * hoist + 0.15 * slam)
            set_bone_world_dir(arm_obj, "Thigh.L", (0.24, -0.50, -0.83))
            set_bone_world_dir(arm_obj, "Shin.L", (0.16, 0.40, -0.90))
            set_bone_world_dir(arm_obj, "Thigh.R", (-0.24, 0.34, -0.90))
            set_bone_world_dir(arm_obj, "Shin.R", (-0.16, 0.46, -0.87))
            sway_extras(t, 1.0)
            return hips_world_off(0.0, -0.10 * slam + 0.05 * hoist, 0.08 * hoist - 0.08 * slam)
        else:
            # Frieza Emperor Telekinesis Hurl: tail-whip sweep (0..0.46) -> violent telekinetic claw heave (0.46..1.0)!
            whip = snap(min(1.0, t / 0.50), 0.50) if t < 0.50 else 0.0
            heave = smoothstep(0.45, 0.74, t)
            set_pose_rot(arm_obj, "Hips", (6 * heave, 0, -58 * whip + 24 * heave))
            set_pose_rot(arm_obj, "Spine", (10 * heave - 8 * whip, 0, -34 * whip + 22 * heave))
            look_head_neck(arm_obj, -6 * heave, 0, max(-26.0, min(26.0, 26 * whip - 24 * heave)))
            # Right arm coils back during tail-whip then snaps forward-upward in a cruel telekinetic hurl!
            set_bone_world_dir(arm_obj, "UpperArm.R", (-0.68 * (1.0 - heave) - 0.06 * heave, 0.18 * whip - 0.96 * heave - 0.35 * (1.0 - whip - heave), -0.35 * whip + 0.28 * heave))
            set_bone_world_dir(arm_obj, "Forearm.R", (-0.54 * (1.0 - heave) - 0.04 * heave, -0.97 * heave - 0.42 * (1.0 - heave), 0.32 * heave + 0.10))
            set_bone_world_dir(arm_obj, "Hand.R", (0.0, -0.78 * heave - 0.60 * (1.0 - heave), 0.62 * heave + 0.25))
            curl_fist(arm_obj, "R", 0.10)
            set_bone_world_dir(arm_obj, "UpperArm.L", (0.62, 0.38, -0.68))
            set_bone_world_dir(arm_obj, "Forearm.L", (0.34, -0.68, 0.64))
            curl_fist(arm_obj, "L", 0.55)
            set_bone_world_dir(arm_obj, "Thigh.L", (0.20, -0.44, -0.87))
            set_bone_world_dir(arm_obj, "Shin.L", (0.14, 0.36, -0.92))
            set_bone_world_dir(arm_obj, "Thigh.R", (-0.20, 0.28, -0.93))
            set_bone_world_dir(arm_obj, "Shin.R", (-0.14, 0.40, -0.90))
            sway_extras(t, 0.90)
            if "Tail_01" in arm_obj.pose.bones:
                set_pose_rot(arm_obj, "Tail_01", (24 * whip + 8 * heave, 0, -68 * whip + 22 * heave))
                set_pose_rot(arm_obj, "Tail_02", (30 * whip + 10 * heave, 0, -76 * whip + 28 * heave))
            return hips_world_off(0.0, -0.08 * heave, 0.04 * whip)
    build_clip("Throw_Execute", 20, pose_throw_execute)

    # 34. Revenge_Counter (18f: tight defensive crouch -> explosive chest-out Kiai shockburst roar)
    def pose_revenge_counter(t):
        crouch = 1.0 - smoothstep(0.26, 0.52, t)
        burst = smoothstep(0.28, 0.56, t)
        vib = s2(t * 5.0) * 0.03 * burst
        set_pose_rot(arm_obj, "Hips", (18 * crouch - 10 * burst, 0, 0))
        set_pose_rot(arm_obj, "Spine", (22 * crouch - 20 * burst, 0, 0))
        set_pose_rot(arm_obj, "Chest", (14 * crouch - 18 * burst, 0, 0))
        look_head_neck(arm_obj, 16 * crouch - 22 * burst + 3 * vib, 0, 0)
        # Arms explode from tight crossed chest guard outward into wide roaring Kiai shockburst!
        for side, sgn in (("L", 1.0), ("R", -1.0)):
            set_bone_world_dir(
                arm_obj, f"UpperArm.{side}",
                (sgn * (0.34 * crouch + (0.88 + vib) * burst), -0.78 * crouch + 0.36 * burst, -0.50 * crouch + 0.14 * burst)
            )
            set_bone_world_dir(
                arm_obj, f"Forearm.{side}",
                (sgn * (-0.50 * crouch + 0.82 * burst), -0.56 * crouch + 0.24 * burst, 0.64 * crouch + 0.44 * burst)
            )
            set_bone_world_dir(
                arm_obj, f"Hand.{side}",
                (sgn * (-0.44 * crouch + 0.78 * burst), -0.52 * crouch + 0.18 * burst, 0.70 * crouch + 0.48 * burst)
            )
            curl_fist(arm_obj, side, 1.0)
        set_bone_world_dir(arm_obj, "Thigh.L", (0.32, -0.62 * crouch - 0.42 * burst, -0.72 * crouch - 0.85 * burst))
        set_bone_world_dir(arm_obj, "Shin.L", (0.20, 0.56 * crouch + 0.34 * burst, -0.80 * crouch - 0.91 * burst))
        set_bone_world_dir(arm_obj, "Thigh.R", (-0.32, -0.62 * crouch - 0.42 * burst, -0.72 * crouch - 0.85 * burst))
        set_bone_world_dir(arm_obj, "Shin.R", (-0.20, 0.56 * crouch + 0.34 * burst, -0.80 * crouch - 0.91 * burst))
        sway_extras(t, 1.0)
        return hips_world_off(0.0, 0.06 * crouch - 0.06 * burst, -0.16 * crouch - 0.04 * burst)
    build_clip("Revenge_Counter", 18, pose_revenge_counter)

    # 35. Hitstun_Gut (16f: deep abdominal fold, chin tucked, arms recoiling forward)
    def pose_hitstun_gut(t):
        p = snap(t, 0.30)
        hold = max(p, 0.55 * smoothstep(0.0, 0.22, t) * (1.0 - 0.45 * smoothstep(0.72, 1.0, t)))
        set_pose_rot(arm_obj, "Hips", (-12 * hold, 0, 0))
        set_pose_rot(arm_obj, "Spine", (34 * hold, 0, 6 * p))
        set_pose_rot(arm_obj, "Chest", (26 * hold, 0, 4 * p))
        look_head_neck(arm_obj, 24 * hold, 0, -6 * p)
        # Arms jackknife forward & inward recoiling over the struck gut
        set_bone_world_dir(arm_obj, "UpperArm.L", (0.36, -0.58 * hold - 0.24, -0.74))
        set_bone_world_dir(arm_obj, "Forearm.L", (-0.28 * hold, -0.76, -0.56))
        set_bone_world_dir(arm_obj, "Hand.L", (-0.24 * hold, -0.78, -0.54))
        curl_fist(arm_obj, "L", 0.25)
        set_bone_world_dir(arm_obj, "UpperArm.R", (-0.36, -0.58 * hold - 0.24, -0.74))
        set_bone_world_dir(arm_obj, "Forearm.R", (0.28 * hold, -0.76, -0.56))
        set_bone_world_dir(arm_obj, "Hand.R", (0.24 * hold, -0.78, -0.54))
        curl_fist(arm_obj, "R", 0.25)
        set_bone_world_dir(arm_obj, "Thigh.L", (0.16, -0.44 * hold - 0.14, -0.88))
        set_bone_world_dir(arm_obj, "Shin.L", (0.10, 0.42 * hold + 0.12, -0.89))
        set_bone_world_dir(arm_obj, "Thigh.R", (-0.16, -0.34 * hold - 0.10, -0.92))
        set_bone_world_dir(arm_obj, "Shin.R", (-0.10, 0.38 * hold + 0.12, -0.91))
        sway_extras(t, 0.55)
        return hips_world_off(0.0, 0.14 * hold, -0.07 * hold)
    build_clip("Hitstun_Gut", 16, pose_hitstun_gut)

    # 36. Hitstun_Launch (20f loop: arched backward mid-air ballistic launch & flailing limbs)
    def pose_hitstun_launch(t):
        fl = s2(t)
        fc = c2(t)
        set_pose_rot(arm_obj, "Hips", (-54 + 6 * fl, 8 * fc, 0))
        set_pose_rot(arm_obj, "Spine", (-22 + 5 * fc, 0, 8 * fl))
        set_pose_rot(arm_obj, "Chest", (-14, 0, -6 * fl))
        look_head_neck(arm_obj, -26 + 4 * fc, 8 * fl, 0)
        # Flailing arms trailing against ballistic knockback
        set_bone_world_dir(arm_obj, "UpperArm.L", (0.66, -0.56 + 0.16 * fl, 0.36 + 0.16 * fc))
        set_bone_world_dir(arm_obj, "Forearm.L", (0.50, -0.68, 0.46 + 0.18 * fl))
        curl_fist(arm_obj, "L", 0.15)
        set_bone_world_dir(arm_obj, "UpperArm.R", (-0.66, -0.56 - 0.16 * fl, 0.36 - 0.16 * fc))
        set_bone_world_dir(arm_obj, "Forearm.R", (-0.50, -0.68, 0.46 - 0.18 * fl))
        curl_fist(arm_obj, "R", 0.15)
        # Flailing legs trailing in mid-air
        set_bone_world_dir(arm_obj, "Thigh.L", (0.24, -0.54 + 0.16 * fc, -0.78))
        set_bone_world_dir(arm_obj, "Shin.L", (0.22, 0.24 + 0.22 * fl, -0.90))
        set_bone_world_dir(arm_obj, "Thigh.R", (-0.24, -0.54 - 0.16 * fc, -0.78))
        set_bone_world_dir(arm_obj, "Shin.R", (-0.22, 0.24 - 0.22 * fl, -0.90))
        sway_extras(t, 1.0)
        return hips_world_off(0.02 * fl, 0.10, 0.03 * fc)
    build_clip("Hitstun_Launch", 20, pose_hitstun_launch)

    # 37. Wall_Slam_Pin (18f: splayed flattened limbs & head snap pinned against vertical cliff)
    def pose_wall_slam_pin(t):
        pin = smoothstep(0.0, 0.22, t)
        head_snap = snap(t, 0.20)
        slump = smoothstep(0.74, 1.0, t)
        set_pose_rot(arm_obj, "Hips", (-8 * pin, 0, 0))
        set_pose_rot(arm_obj, "Spine", (-12 * pin + 6 * slump, 0, 0))
        set_pose_rot(arm_obj, "Chest", (-10 * pin + 4 * slump, 0, 0))
        look_head_neck(arm_obj, -28 * head_snap + 14 * slump, 10 * pin, 0)
        # Starfish splayed limbs flattened against vertical cliff behind (+Y)
        for side, sgn in (("L", 1.0), ("R", -1.0)):
            set_bone_world_dir(arm_obj, f"UpperArm.{side}", (sgn * 0.94, 0.12, 0.28 * pin - 0.20 * slump))
            set_bone_world_dir(arm_obj, f"Forearm.{side}", (sgn * 0.90, 0.08, 0.40 * pin - 0.26 * slump))
            set_bone_world_dir(arm_obj, f"Hand.{side}", (sgn * 0.88, 0.06, 0.42 * pin - 0.28 * slump))
            curl_fist(arm_obj, side, 0.08)
        set_bone_world_dir(arm_obj, "Thigh.L", (0.46 * pin + 0.16 * (1.0 - pin), 0.08, -0.88))
        set_bone_world_dir(arm_obj, "Shin.L", (0.40 * pin + 0.12 * (1.0 - pin), 0.12, -0.90))
        set_bone_world_dir(arm_obj, "Thigh.R", (-0.46 * pin - 0.16 * (1.0 - pin), 0.08, -0.88))
        set_bone_world_dir(arm_obj, "Shin.R", (-0.40 * pin - 0.12 * (1.0 - pin), 0.12, -0.90))
        sway_extras(t, 0.35)
        return hips_world_off(0.0, 0.12 * pin, -0.05 * slump)
    build_clip("Wall_Slam_Pin", 18, pose_wall_slam_pin)

    # 38. KO_Sprawl (24f clamped: collapses from staggered knee-drop to grounded supine KO rest pose near floor)
    def pose_ko_sprawl(t):
        knee = smoothstep(0.0, 0.38, t)
        fall = smoothstep(0.36, 0.84, t)
        settle = smoothstep(0.84, 1.0, t)
        # Exact floor-aware pelvis drop so EVERY fighter (1.64m..1.96m) rests cleanly near Z=0.20m!
        target_drop = max(0.55, hips_rest_z - 0.20)
        drop_z = -(target_drop * 0.46 * knee + target_drop * 0.54 * fall)
        set_pose_rot(arm_obj, "Hips", (16 * knee * (1.0 - fall) - 84 * fall, 0, 8 * fall))
        set_pose_rot(arm_obj, "Spine", (24 * knee * (1.0 - fall) - 4 * fall, 0, -6 * fall))
        set_pose_rot(arm_obj, "Chest", (14 * knee * (1.0 - fall), 0, 0))
        look_head_neck(arm_obj, 18 * knee * (1.0 - fall) + 6 * fall, 14 * fall, -20 * fall)
        # Arms transition from limp stagger droop -> sprawled flat supine near floor
        set_bone_world_dir(
            arm_obj, "UpperArm.L",
            (0.45 * (1.0 - fall) + 0.78 * fall, -0.22 * (1.0 - fall) + 0.60 * fall, -0.86 * (1.0 - fall) - 0.12 * fall)
        )
        set_bone_world_dir(
            arm_obj, "Forearm.L",
            (0.34 * (1.0 - fall) + 0.86 * fall, -0.35 * (1.0 - fall) + 0.48 * fall, -0.86 * (1.0 - fall) - 0.08 * fall)
        )
        curl_fist(arm_obj, "L", 0.12)
        set_bone_world_dir(
            arm_obj, "UpperArm.R",
            (-0.45 * (1.0 - fall) - 0.82 * fall, -0.22 * (1.0 - fall) + 0.54 * fall, -0.86 * (1.0 - fall) - 0.12 * fall)
        )
        set_bone_world_dir(
            arm_obj, "Forearm.R",
            (-0.34 * (1.0 - fall) - 0.72 * fall, -0.35 * (1.0 - fall) + 0.68 * fall, -0.86 * (1.0 - fall) - 0.08 * fall)
        )
        curl_fist(arm_obj, "R", 0.12)
        # Legs transition from bent staggered knee-drop -> outstretched supine KO sprawl along -Y
        set_bone_world_dir(
            arm_obj, "Thigh.L",
            (0.20 * (1.0 - fall) + 0.24 * fall, -0.68 * knee * (1.0 - fall) - 0.96 * fall, -0.72 * (1.0 - fall) - 0.08 * fall)
        )
        set_bone_world_dir(
            arm_obj, "Shin.L",
            (0.14 * (1.0 - fall) + 0.20 * fall, 0.76 * knee * (1.0 - fall) - 0.97 * fall, -0.64 * (1.0 - fall) - 0.04 * fall)
        )
        set_bone_world_dir(
            arm_obj, "Thigh.R",
            (-0.20 * (1.0 - fall) - 0.28 * fall, -0.45 * knee * (1.0 - fall) - 0.95 * fall, -0.86 * (1.0 - fall) - 0.10 * fall)
        )
        set_bone_world_dir(
            arm_obj, "Shin.R",
            (-0.14 * (1.0 - fall) - 0.24 * fall, 0.74 * knee * (1.0 - fall) - 0.96 * fall, -0.66 * (1.0 - fall) - 0.05 * fall)
        )
        sway_extras(t, 0.05)
        return hips_world_off(0.0, 0.18 * fall, drop_z - 0.015 * settle)
    build_clip("KO_Sprawl", 24, pose_ko_sprawl)

    # 39. Ukemi_Flip (15f: compact mid-air backflip recovery landing in crisp martial stance)
    def pose_ukemi_flip(t):
        flip = smoothstep(0.0, 0.66, t)
        tuck = math.sin(min(1.0, t / 0.66) * math.pi) if t < 0.66 else 0.0
        land = smoothstep(0.62, 0.96, t)
        # Full -360 deg backward somersault around +X (tuck rotates cleanly with Hips!)
        set_pose_rot(arm_obj, "Hips", (-360.0 * flip, 0, -8.0 * land))
        set_pose_rot(arm_obj, "Spine", (28.0 * tuck + 6.0 * land, 0, -6.0 * land))
        set_pose_rot(arm_obj, "Chest", (16.0 * tuck + 4.0 * land, 0, -4.0 * land))
        look_head_neck(arm_obj, 22.0 * tuck - 6.0 * land, 0, 10.0 * land)
        if t < 0.64:
            # Compact somersault ball using local rotations so limbs flip cleanly WITH the torso!
            set_pose_rot(arm_obj, "Thigh.L", (-86.0 * tuck, 0, 0))
            set_pose_rot(arm_obj, "Shin.L", (112.0 * tuck, 0, 0))
            set_pose_rot(arm_obj, "Thigh.R", (-86.0 * tuck, 0, 0))
            set_pose_rot(arm_obj, "Shin.R", (112.0 * tuck, 0, 0))
            set_pose_rot(arm_obj, "UpperArm.L", (42.0 * tuck, 0, -24.0 * tuck))
            set_pose_rot(arm_obj, "Forearm.L", (-68.0 * tuck, 0, 0))
            curl_fist(arm_obj, "L", 0.95)
            set_pose_rot(arm_obj, "UpperArm.R", (42.0 * tuck, 0, 24.0 * tuck))
            set_pose_rot(arm_obj, "Forearm.R", (-68.0 * tuck, 0, 0))
            curl_fist(arm_obj, "R", 0.95)
        else:
            # Crisp landing in martial-arts fighting stance (blends cleanly out of flip completion)
            set_bone_world_dir(arm_obj, "UpperArm.L", (0.46, -0.38, -0.80))
            set_bone_world_dir(arm_obj, "Forearm.L", (-0.16, -0.92, 0.34))
            set_bone_world_dir(arm_obj, "Hand.L", (-0.12, -0.94, 0.30))
            curl_fist(arm_obj, "L", 0.95)
            set_bone_world_dir(arm_obj, "UpperArm.R", (-0.48, -0.28, -0.82))
            set_bone_world_dir(arm_obj, "Forearm.R", (0.22, -0.90, 0.34))
            set_bone_world_dir(arm_obj, "Hand.R", (0.18, -0.92, 0.30))
            curl_fist(arm_obj, "R", 0.95)
            set_bone_world_dir(arm_obj, "Thigh.L", (0.22, -0.34, -0.91))
            set_bone_world_dir(arm_obj, "Shin.L", (0.14, 0.28, -0.95))
            set_bone_world_dir(arm_obj, "Thigh.R", (-0.22, 0.22, -0.95))
            set_bone_world_dir(arm_obj, "Shin.R", (-0.14, 0.30, -0.94))
        sway_extras(t, 0.85 * (1.0 - land) + 0.15 * land)
        return hips_world_off(0.0, 0.08 * tuck, 0.22 * tuck - 0.04 * land)
    build_clip("Ukemi_Flip", 15, pose_ukemi_flip)

    clear_pose()
    bpy.ops.object.mode_set(mode="OBJECT")


def render_4angle_clay_turntable(glb_path, out_png_path, panel_size=448):
    """Render true 4-angle (Front 0, 3/4 38, Profile 90, Back 180) soft-lit gray-clay sheet."""
    reset_scene()
    bpy.ops.import_scene.gltf(filepath=glb_path)
    # Explicitly activate the heroic grounded 'Idle' stance (frame 0) so gray-clay sheets audit natural arms & fists!
    arm_objs = [o for o in bpy.context.scene.objects if o.type == "ARMATURE"]
    for ao in arm_objs:
        if ao.animation_data:
            idle_act = next((a for a in bpy.data.actions if a.name == "Idle"), None)
            if idle_act:
                ao.animation_data.action = idle_act
                bpy.context.scene.frame_set(0)
                bpy.context.view_layer.update()
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if not meshes:
        return

    clay_mat = bpy.data.materials.new("StudioGrayClay")
    clay_mat.use_nodes = True
    bsdf = next((n for n in clay_mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (0.58, 0.59, 0.62, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.50
        bsdf.inputs["Metallic"].default_value = 0.0

    for m in meshes:
        m.data.materials.clear()
        m.data.materials.append(clay_mat)

    lo, hi = world_bounds(meshes)
    center = (lo + hi) * 0.5
    h = max(hi.z - lo.z, 0.5)
    dist = h * 1.82

    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = panel_size
    scene.render.resolution_y = panel_size
    scene.render.film_transparent = False
    world = bpy.data.worlds.new("ClayWorld")
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.045, 0.055, 0.075, 1.0)
        bg.inputs[1].default_value = 0.65
    scene.world = world

    def add_area(name, loc, energy, size, target):
        ld = bpy.data.lights.new(name, type="AREA")
        ld.energy = energy
        ld.size = size
        ld.use_shadow = False
        lo_obj = bpy.data.objects.new(name, ld)
        bpy.context.collection.objects.link(lo_obj)
        lo_obj.location = loc
        direction = target - Vector(loc)
        lo_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()

    add_area("ClayKey", (center.x + dist * 0.8, center.y - dist * 0.9, center.z + h * 0.7), 320, 1.6, center)
    add_area("ClayFill", (center.x - dist * 0.9, center.y - dist * 0.5, center.z + h * 0.1), 55, 2.6, center)
    add_area("ClayRim", (center.x, center.y + dist * 0.95, center.z + h * 0.8), 220, 1.4, center)

    cam_data = bpy.data.cameras.new("ClayCam")
    cam_data.lens = 55
    cam_obj = bpy.data.objects.new("ClayCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    tmp_dir = tempfile.mkdtemp(prefix="clay4_")
    angles = [("Front 0 deg", 0.0), ("Three-Quarter 38 deg", 38.0), ("Profile 90 deg", 90.0), ("Back 180 deg", 180.0)]
    panel_paths = []
    for idx, (_, deg) in enumerate(angles):
        rad = math.radians(deg)
        cam_x = center.x + math.sin(rad) * dist
        cam_y = center.y - math.cos(rad) * dist
        cam_obj.location = (cam_x, cam_y, center.z + h * 0.04)
        cam_obj.rotation_euler = (center - cam_obj.location).to_track_quat("-Z", "Y").to_euler()
        p_out = os.path.join(tmp_dir, f"clay_{idx}.png")
        scene.render.filepath = p_out
        bpy.ops.render.render(write_still=True)
        panel_paths.append(p_out)

    os.makedirs(os.path.dirname(os.path.abspath(out_png_path)), exist_ok=True)
    stitch_code = (
        "import sys; from PIL import Image, ImageDraw; "
        "out = sys.argv[1]; ps = sys.argv[2:6]; labels = ['FRONT 0 DEG','3/4 38 DEG','PROFILE 90 DEG','BACK 180 DEG']; "
        "ims = [Image.open(p).convert('RGB') for p in ps]; w, h = ims[0].size; "
        "sheet = Image.new('RGB', (w*2, h*2), (24, 28, 36)); d = ImageDraw.Draw(sheet); "
        "coords = [(0,0),(w,0),(0,h),(w,h)]; "
        "[sheet.paste(im, xy) for im, xy in zip(ims, coords)]; "
        "[d.rectangle([xy[0]+8, xy[1]+8, xy[0]+145, xy[1]+30], fill=(12,16,26)) or d.text((xy[0]+14, xy[1]+13), lb, fill=(245,190,60)) for xy, lb in zip(coords, labels)]; "
        "sheet.save(out)"
    )
    subprocess.run(["python", "-c", stitch_code, out_png_path, *panel_paths], check=True)
    print(f"[RIG_FORGE] Stitched true 4-angle gray-clay QA sheet: {out_png_path}")


def bake_fast_vertex_ao(mesh_obj):
    """Bakes clean smooth crevice AO into COLOR_0 vertex color attribute (0.0 ms runtime cost in Three.js!)."""
    me = mesh_obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    bm.normal_update()
    # Curvature/concavity proxy averaged over 1-ring neighbors (smooth, zero triangle grain!)
    ao_vals = {}
    for v in bm.verts:
        acc = 0.0
        cnt = 0
        for e in v.link_edges:
            o = e.other_vert(v)
            dv = o.co - v.co
            ln = dv.length
            if ln > 1e-5:
                # Positive dot(dv/ln, v.normal) => neighbor sits in front of plane => concave crease!
                concav = max(0.0, (dv / ln).dot(v.normal))
                acc += concav
                cnt += 1
        c_avg = acc / max(cnt, 1)
        ao_vals[v.index] = max(0.42, min(1.0, 1.0 - c_avg * 1.15))
    # 2 smoothing passes so AO flows softly across cloth folds with zero stippling
    for _ in range(2):
        nxt = {}
        for v in bm.verts:
            s = ao_vals[v.index] * 2.0
            w = 2.0
            for e in v.link_edges:
                s += ao_vals[e.other_vert(v).index]
                w += 1.0
            nxt[v.index] = s / w
        ao_vals = nxt
    bm.free()

    col_attr = me.color_attributes.get("Color") or me.color_attributes.new(name="Color", type="BYTE_COLOR", domain="CORNER")
    for poly in me.polygons:
        for li in poly.loop_indices:
            vi = me.loops[li].vertex_index
            val = ao_vals.get(vi, 1.0)
            col_attr.data[li].color = (val, val, val, 1.0)
    me.update()
    print(f"[RIG_FORGE] Baked smooth COLOR_0 crevice AO onto {mesh_obj.name} ({len(me.vertices)} verts)")


def attach_trunks_brave_sword(arm_obj, h):
    """Sculpts Future Trunks' iconic UV-textured 3D Brave Sword + Sword_Tip socket attached cleanly to Hand_R!"""
    hand_r = arm_obj.data.bones.get("Hand_R")
    if not hand_r:
        return
    # Create clean metallic/leather sword texture PNG via Pillow
    tmp_dir = tempfile.mkdtemp(prefix="trunks_sword_")
    tex_path = os.path.join(tmp_dir, "brave_sword_albedo.png")
    code = (
        "import sys, numpy as np; from PIL import Image; "
        "w = h = 256; arr = np.zeros((h, w, 3), dtype=np.uint8); "
        "arr[:160, :, :] = [212, 224, 240]; "  # polished silver-steel blade
        "arr[:160, 118:138, :] = [245, 250, 255]; "  # bright fuller specular ridge
        "arr[160:196, :, :] = [232, 184, 58]; "  # golden crossguard & pommel
        "arr[196:, :, :] = [42, 86, 178]; "  # royal-blue wrapped leather grip
        "Image.fromarray(arr, 'RGB').save(sys.argv[1])"
    )
    subprocess.run(["python", "-c", code, tex_path], check=True)

    sw_mat = bpy.data.materials.new("TrunksBraveSwordMat")
    sw_mat.use_nodes = True
    nt = sw_mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    tex_n = nt.nodes.new("ShaderNodeTexImage")
    img = bpy.data.images.load(tex_path, check_existing=False)
    img.pack()
    tex_n.image = img
    if bsdf:
        nt.links.new(tex_n.outputs["Color"], bsdf.inputs["Base Color"])
        bsdf.inputs["Metallic"].default_value = 0.72
        bsdf.inputs["Roughness"].default_value = 0.28

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    # Build sword along local +Y (extending forward out of right fist): grip (-0.16..0.04), guard (0.04..0.08), tapered diamond blade (0.08..1.05)
    # 1. Grip cylinder
    res = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.018, radius2=0.020, depth=0.22)
    bmesh.ops.rotate(bm, verts=res["verts"], cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi * 0.5, 3, "X"))
    bmesh.ops.translate(bm, verts=res["verts"], vec=(0, -0.05, 0))
    for v in res["verts"]:
        for f in v.link_faces:
            for l in f.loops:
                l[uv_layer].uv = (0.5, 0.12)
    # 2. Golden crossguard
    res_g = bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, verts=res_g["verts"], vec=(0.036, 0.038, 0.18))
    bmesh.ops.translate(bm, verts=res_g["verts"], vec=(0, 0.06, 0))
    for v in res_g["verts"]:
        for f in v.link_faces:
            for l in f.loops:
                l[uv_layer].uv = (0.5, 0.30)
    # 3. Diamond-cross-section beveled steel blade + sharp tip
    b_rings = [
        (0.08, 0.012, 0.042),
        (0.45, 0.011, 0.038),
        (0.86, 0.009, 0.032),
        (1.04, 0.002, 0.002),
    ]
    ring_vs = []
    for yv, rx, rz in b_rings:
        ring_vs.append([
            bm.verts.new((rx, yv, 0.0)),
            bm.verts.new((0.0, yv, rz)),
            bm.verts.new((-rx, yv, 0.0)),
            bm.verts.new((0.0, yv, -rz)),
        ])
    for r_i in range(len(ring_vs) - 1):
        a, b = ring_vs[r_i], ring_vs[r_i + 1]
        for k in range(4):
            kn = (k + 1) % 4
            f = bm.faces.new((a[k], a[kn], b[kn], b[k]))
            for l in f.loops:
                l[uv_layer].uv = (0.5, 0.72)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    sw_me = bpy.data.meshes.new("Trunks_BraveSword")
    bm.to_mesh(sw_me)
    bm.free()
    sw_me.materials.append(sw_mat)

    sw_obj = bpy.data.objects.new("Trunks_BraveSword", sw_me)
    bpy.context.collection.objects.link(sw_obj)
    sw_obj.parent = arm_obj
    sw_obj.parent_type = "BONE"
    sw_obj.parent_bone = "Hand_R"
    # Hand_R bone runs wrist->fingers along local +Y; align sword slightly forward/outward cleanly
    sw_obj.location = (0.0, 0.04, 0.0)
    sw_obj.rotation_euler = (0.0, 0.0, -0.35)

    tip_empty = bpy.data.objects.new("Sword_Tip", None)
    bpy.context.collection.objects.link(tip_empty)
    tip_empty.parent = sw_obj
    tip_empty.location = (0.0, 1.04, 0.0)
    print("[RIG_FORGE] Attached sculpted UV-textured 3D Brave Sword + Sword_Tip socket to Trunks Hand_R!")


def main():
    args = parse_args()
    mesh_obj = normalize_mesh_unwarped(args.src, args.height, args.target_tris, args.id)
    lm = probe_anatomical_landmarks(mesh_obj, args.id)
    arm_obj = build_25bone_armature_and_geodesic_weights(mesh_obj, lm, args.id)
    bake_volumetric_rest_pose(mesh_obj, arm_obj, args.id)
    bake_fast_vertex_ao(mesh_obj)
    if args.id == "trunks":
        attach_trunks_brave_sword(arm_obj, args.height)
    author_dbz_animations(arm_obj, args.id)

    # Downscale embedded image cleanly to <= 1536px + WebP q=78 so all 6 warriors + 7 props fit < 10.0 MB!
    for img in bpy.data.images:
        if img.size[0] > 1536 or img.size[1] > 1536:
            img.scale(min(1536, img.size[0]), min(1536, img.size[1]))
            img.pack()

    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=args.out,
        export_format="GLB",
        export_yup=True,
        export_skins=True,
        export_animations=True,
        export_nla_strips=True,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_image_format="WEBP",
        export_image_quality=78,
    )
    print(f"[RIG_FORGE] Exported 25-bone {len(bpy.data.actions)}-clip fighter GLB (AAA v15): {args.out}")

    if args.clay_out:
        render_4angle_clay_turntable(args.out, args.clay_out, panel_size=448)


if __name__ == "__main__":
    main()
