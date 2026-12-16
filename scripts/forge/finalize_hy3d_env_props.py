"""Finalize Hunyuan3D-2 sculpted monolithic environment props in Blender 5.2.4 LTS.

Normalizes metric scale, grounds bottom_center at Z=0, ensures clean outward normals,
decimates cleanly for silky 120 FPS WebGL2/WebGPU performance, and exports Draco GLBs:
  - dbz_env_arch.glb    -> assets/models/prop_wasteland_rock_arch.glb (15.5m wide monolithic arch)
  - dbz_env_pillar.glb  -> assets/models/prop_wasteland_mesa_pillar.glb (11.5m tall hoodoo tower)
  - dbz_env_outcrop.glb -> assets/models/prop_wasteland_outcrop.glb (5.4m wide sandstone outcrop)
  - dbz_env_ajisa.glb   -> assets/models/prop_namek_ajisa_tree.glb (9.5m tall Namek Ajisa tree)
  - dbz_env_pillar.glb  -> assets/models/prop_namek_crag_spire.glb (12.5m tall teal-tinted Namek crag)
"""
import math
import os
import bpy
from mathutils import Vector

WORKSPACE = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
GEN_DIR = r"C:\GameDev\assets\generated"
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


def process_env_prop(src_name, out_name, target_dim, dim_axis="Z", target_tris=7500, tint_rgb=None, force_wide_x=False):
    src_path = os.path.join(GEN_DIR, src_name)
    out_path = os.path.join(MODELS_DIR, out_name)
    if not os.path.isfile(src_path):
        print(f"[ENV_HY3D] Skipping missing {src_path}")
        return

    reset_scene()
    bpy.ops.import_scene.gltf(filepath=src_path)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if not meshes:
        raise RuntimeError(f"No mesh in {src_path}")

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
    if force_wide_x and size.y > size.x * 1.1:
        obj.rotation_euler = (0.0, 0.0, math.pi * 0.5)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        lo, hi = world_bounds([obj])
        size = hi - lo

    cur_dim = size.x if dim_axis == "X" else size.z
    sc = target_dim / max(cur_dim, 1e-4)
    obj.scale = (sc, sc, sc)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    lo, hi = world_bounds([obj])
    cx = (lo.x + hi.x) * 0.5
    cy = (lo.y + hi.y) * 0.5
    obj.location = (-cx, -cy, -lo.z)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Clean matte geological PBR tuning + optional Namek teal rock tint
    for mat in obj.data.materials:
        if mat and mat.use_nodes:
            nt = mat.node_tree
            bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
            if bsdf:
                bsdf.inputs["Roughness"].default_value = 0.86
                bsdf.inputs["Metallic"].default_value = 0.02
                if "Specular IOR Level" in bsdf.inputs:
                    bsdf.inputs["Specular IOR Level"].default_value = 0.18
                if tint_rgb is not None:
                    # Blend base color toward Namek emerald-teal crag palette while preserving carved anime crevices!
                    bc_inp = bsdf.inputs["Base Color"]
                    if bc_inp.is_linked:
                        src_sock = bc_inp.links[0].from_socket
                        nt.links.remove(bc_inp.links[0])
                        hsv = nt.nodes.new("ShaderNodeHueSaturation")
                        hsv.inputs["Saturation"].default_value = 0.35
                        hsv.inputs["Value"].default_value = 1.05
                        mix = nt.nodes.new("ShaderNodeMix")
                        mix.data_type = "RGBA"
                        mix.blend_type = "MULTIPLY"
                        mix.inputs["Factor"].default_value = 0.88
                        mix.inputs[7].default_value = (*tint_rgb, 1.0)
                        nt.links.new(src_sock, hsv.inputs["Color"])
                        nt.links.new(hsv.outputs["Color"], mix.inputs[6])
                        nt.links.new(mix.outputs[2], bc_inp)

    cur_tris = sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)
    if cur_tris > target_tris * 1.15:
        dec = obj.modifiers.new(name="EnvDecimate", type="DECIMATE")
        dec.ratio = max(0.12, min(0.95, target_tris / float(cur_tris)))
        bpy.ops.object.modifier_apply(modifier=dec.name)

    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=0.002)
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    if hasattr(obj.data, "has_custom_normals") and obj.data.has_custom_normals:
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
    for p in obj.data.polygons:
        p.use_smooth = True

    os.makedirs(MODELS_DIR, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=5,
        export_image_format="WEBP",
        export_image_quality=90,
    )
    final_tris = sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)
    print(f"[ENV_HY3D] Exported {out_name} ({final_tris} tris)")


if __name__ == "__main__":
    process_env_prop("dbz_env_arch.glb", "prop_wasteland_rock_arch.glb", 16.5, dim_axis="X", target_tris=7400, force_wide_x=True)
    process_env_prop("dbz_env_pillar.glb", "prop_wasteland_mesa_pillar.glb", 11.8, dim_axis="Z", target_tris=6800)
    process_env_prop("dbz_env_outcrop.glb", "prop_wasteland_outcrop.glb", 6.2, dim_axis="X", target_tris=4000, force_wide_x=True)
    process_env_prop("dbz_env_ajisa.glb", "prop_namek_ajisa_tree.glb", 9.6, dim_axis="Z", target_tris=6800)
    process_env_prop("dbz_env_pillar.glb", "prop_namek_crag_spire.glb", 12.6, dim_axis="Z", target_tris=6600, tint_rgb=(0.34, 0.86, 0.78))
    print("[ENV_HY3D] ALL 5 MONOLITHIC AAA ENVIRONMENT PROPS FINALIZED!")
