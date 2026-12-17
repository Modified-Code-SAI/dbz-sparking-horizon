"""Blender 5.2 Finalizer for v15.0 Arena Props (Tournament Dragon Arch & Time Chamber Dome)
+ Non-Destructive COLOR_0 Crevice AO Bake & WebP Budget Optimization for Existing Fighters.
"""
import math
import os
import subprocess
import tempfile
import bmesh
import bpy
from mathutils import Matrix, Vector

WORKSPACE = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
GEN_V15 = r"C:\GameDev\assets\generated\sparking_horizon_v15"
MODELS_DIR = os.path.join(WORKSPACE, "assets", "models")


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def world_bounds(objs):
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


def finalize_prop(src_path, out_name, target_dim, dim_axis="X", target_tris=6800):
    out_path = os.path.join(MODELS_DIR, out_name)
    if not os.path.isfile(src_path):
        raise FileNotFoundError(src_path)
    reset_scene()
    bpy.ops.import_scene.gltf(filepath=src_path)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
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
    obj.name = os.path.splitext(out_name)[0]
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    lo, hi = world_bounds([obj])
    size = hi - lo
    if dim_axis == "X" and size.y > size.x * 1.1:
        obj.rotation_euler = (0.0, 0.0, math.pi * 0.5)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        lo, hi = world_bounds([obj])
        size = hi - lo

    cur_dim = size.x if dim_axis == "X" else size.z
    sc = target_dim / max(cur_dim, 1e-4)
    obj.scale = (sc, sc, sc)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    lo, hi = world_bounds([obj])
    obj.location = (-(lo.x + hi.x) * 0.5, -(lo.y + hi.y) * 0.5, -lo.z)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    cur_tris = sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)
    if cur_tris > target_tris * 1.12:
        dec = obj.modifiers.new(name="EnvDecimate", type="DECIMATE")
        dec.ratio = max(0.10, min(0.95, target_tris / float(cur_tris)))
        bpy.ops.object.modifier_apply(modifier=dec.name)

    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=0.002)
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    for p in obj.data.polygons:
        p.use_smooth = True

    for img in bpy.data.images:
        if img.size[0] > 1024 or img.size[1] > 1024:
            img.scale(min(1024, img.size[0]), min(1024, img.size[1]))
            img.pack()

    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_image_format="WEBP",
        export_image_quality=78,
    )
    lo2, hi2 = world_bounds([obj])
    sz2 = hi2 - lo2
    final_tris = sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)
    print(f"[V15_PROP] {out_name}: tris={final_tris} dims=({sz2.x:.2f}x{sz2.z:.2f}x{sz2.y:.2f}m) size={os.path.getsize(out_path)/1024:.0f}KB")


def bake_ao_and_optimize_existing_fighter(glb_name):
    path = os.path.join(MODELS_DIR, glb_name)
    if not os.path.isfile(path):
        return
    reset_scene()
    bpy.ops.import_scene.gltf(filepath=path)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    for mesh_obj in meshes:
        me = mesh_obj.data
        bm = bmesh.new()
        bm.from_mesh(me)
        bm.verts.ensure_lookup_table()
        bm.normal_update()
        ao_vals = {}
        for v in bm.verts:
            acc = 0.0
            cnt = 0
            for e in v.link_edges:
                o = e.other_vert(v)
                dv = o.co - v.co
                ln = dv.length
                if ln > 1e-5:
                    acc += max(0.0, (dv / ln).dot(v.normal))
                    cnt += 1
            ao_vals[v.index] = max(0.45, min(1.0, 1.0 - (acc / max(cnt, 1)) * 1.10))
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

    for img in bpy.data.images:
        if img.size[0] > 1536 or img.size[1] > 1536:
            img.scale(min(1536, img.size[0]), min(1536, img.size[1]))
            img.pack()

    if glb_name == "fighter_trunks.glb":
        arm_obj = next((o for o in bpy.context.scene.objects if o.type == "ARMATURE"), None)
        if arm_obj and arm_obj.data.bones.get("Hand.R") and not bpy.data.objects.get("Trunks_BraveSword"):
            tmp_dir = tempfile.mkdtemp(prefix="trunks_sword_")
            tex_path = os.path.join(tmp_dir, "brave_sword_albedo.png")
            code = (
                "import sys, numpy as np; from PIL import Image; "
                "w = h = 256; arr = np.zeros((h, w, 3), dtype=np.uint8); "
                "arr[:160, :, :] = [212, 224, 240]; "
                "arr[:160, 118:138, :] = [245, 250, 255]; "
                "arr[160:196, :, :] = [232, 184, 58]; "
                "arr[196:, :, :] = [42, 86, 178]; "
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
            res = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.017, radius2=0.019, depth=0.22)
            bmesh.ops.rotate(bm, verts=res["verts"], cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi * 0.5, 3, "X"))
            bmesh.ops.translate(bm, verts=res["verts"], vec=(0, -0.05, 0))
            for v in res["verts"]:
                for f in v.link_faces:
                    for l in f.loops:
                        l[uv_layer].uv = (0.5, 0.12)
            res_g = bmesh.ops.create_cube(bm, size=1.0)
            bmesh.ops.scale(bm, verts=res_g["verts"], vec=(0.036, 0.038, 0.18))
            bmesh.ops.translate(bm, verts=res_g["verts"], vec=(0, 0.06, 0))
            for v in res_g["verts"]:
                for f in v.link_faces:
                    for l in f.loops:
                        l[uv_layer].uv = (0.5, 0.30)
            b_rings = [(0.08, 0.012, 0.042), (0.45, 0.011, 0.038), (0.86, 0.009, 0.032), (1.04, 0.002, 0.002)]
            ring_vs = [
                [bm.verts.new((rx, yv, 0.0)), bm.verts.new((0.0, yv, rz)), bm.verts.new((-rx, yv, 0.0)), bm.verts.new((0.0, yv, -rz))]
                for yv, rx, rz in b_rings
            ]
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
            sw_obj.parent_bone = "Hand.R"
            sw_obj.location = (0.0, 0.03, 0.0)
            sw_obj.rotation_euler = (0.0, 0.0, -0.35)
            tip_empty = bpy.data.objects.new("Sword_Tip", None)
            bpy.context.collection.objects.link(tip_empty)
            tip_empty.parent = sw_obj
            tip_empty.location = (0.0, 1.04, 0.0)
            print("[V15_TRUNKS] Attached UV-textured 3D Brave Sword + Sword_Tip socket to Hand.R!")

    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        export_yup=True,
        export_skins=True,
        export_animations=True,
        export_nla_strips=True,
        export_vertex_color="ACTIVE",
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_image_format="WEBP",
        export_image_quality=76,
    )
    print(f"[V15_FIGHTER_AO] {glb_name}: actions={len(bpy.data.actions)} size={os.path.getsize(path)/1024:.0f}KB")


if __name__ == "__main__":
    finalize_prop(os.path.join(GEN_V15, "tournament_arch_raw.glb"), "prop_tournament_arch.glb", 14.0, dim_axis="X", target_tris=6800)
    finalize_prop(os.path.join(GEN_V15, "time_chamber_dome_raw.glb"), "prop_time_chamber_dome.glb", 16.0, dim_axis="Z", target_tris=7200)
    for fn in ["fighter_goku.glb", "fighter_vegeta.glb", "fighter_piccolo.glb", "fighter_frieza.glb", "fighter_trunks.glb", "fighter_gohan.glb"]:
        bake_ao_and_optimize_existing_fighter(fn)
    print("[V15_FINALIZE] DONE!")
