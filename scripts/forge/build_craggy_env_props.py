"""Build craggy Voronoi-fractured DBZ environment props in Blender 5.2.4 LTS.

Replaces the smooth macaroni-tube rock arches and lathed peanut pillars with:
- prop_wasteland_rock_arch.glb: Craggy angular stratified red sandstone canyon arch
- prop_wasteland_mesa_pillar.glb: Eroded asymmetric terraced sandstone hoodoo pillar
- prop_namek_crag_spire.glb: Angular jagged Namekian teal rock spire
- prop_namek_ajisa_tree.glb: Sculpted Namekian Ajisa tree with bulbous blue-green foliage clusters
- prop_shatter_rock_chunk.glb: Sharp cleaved sandstone boulder chunk for clutter & shatter debris
"""
import math
import os
import random
import sys
import bpy

SKILL_SCRIPTS = r"C:\Users\austi\.agents\skills\aaa-game-gemini-10\scripts"
if SKILL_SCRIPTS not in sys.path:
    sys.path.insert(0, SKILL_SCRIPTS)

from blender_asset_kit import build_voronoi_fractured_cliff_or_arch

WORKSPACE = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
MODELS_DIR = os.path.join(WORKSPACE, "assets", "models")
TEX_DIR = os.path.join(WORKSPACE, "assets", "textures")


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_pbr_material(name, albedo_path, normal_path=None, rough_path=None, roughness=0.86, tint=(1, 1, 1, 1)):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = 0.04
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    if albedo_path and os.path.isfile(albedo_path):
        tex_img = nt.nodes.new("ShaderNodeTexImage")
        img = bpy.data.images.load(albedo_path)
        img.colorspace_settings.name = "sRGB"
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

    if normal_path and os.path.isfile(normal_path):
        n_tex = nt.nodes.new("ShaderNodeTexImage")
        n_img = bpy.data.images.load(normal_path)
        n_img.colorspace_settings.name = "Non-Color"
        n_tex.image = n_img
        n_map = nt.nodes.new("ShaderNodeNormalMap")
        n_map.inputs["Strength"].default_value = 1.35
        nt.links.new(n_tex.outputs["Color"], n_map.inputs["Color"])
        nt.links.new(n_map.outputs["Normal"], bsdf.inputs["Normal"])

    if rough_path and os.path.isfile(rough_path):
        r_tex = nt.nodes.new("ShaderNodeTexImage")
        r_img = bpy.data.images.load(rough_path)
        r_img.colorspace_settings.name = "Non-Color"
        r_tex.image = r_img
        nt.links.new(r_tex.outputs["Color"], bsdf.inputs["Roughness"])

    return mat


def ground_and_export(obj, out_path):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Place bottom_center at origin (min_z == 0, center x/y == 0)
    verts = [obj.matrix_world @ v.co for v in obj.data.vertices]
    min_x = min(v.x for v in verts)
    max_x = max(v.x for v in verts)
    min_y = min(v.y for v in verts)
    max_y = max(v.y for v in verts)
    min_z = min(v.z for v in verts)
    cx = (min_x + max_x) * 0.5
    cy = (min_y + max_y) * 0.5
    obj.location = (-cx, -cy, -min_z)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=5,
        export_image_format="WEBP",
        export_image_quality=85,
    )
    print(f"[ENV_FORGE] Exported {out_path} ({len(obj.data.polygons)} polys)")


def build_wasteland_rock_arch():
    reset_scene()
    mat = make_pbr_material(
        "WastelandArchMat",
        os.path.join(TEX_DIR, "wasteland_mesa_cliff_albedo.png"),
        os.path.join(TEX_DIR, "wasteland_mesa_cliff_normal.png"),
        os.path.join(TEX_DIR, "wasteland_mesa_cliff_roughness.png"),
        roughness=0.88,
    )
    obj = build_voronoi_fractured_cliff_or_arch(
        name="WastelandRockArch",
        kind="arch",
        span=14.5,
        height=9.2,
        thickness=4.6,
        seed=108,
        material=mat,
    )
    ground_and_export(obj, os.path.join(MODELS_DIR, "prop_wasteland_rock_arch.glb"))


def build_wasteland_mesa_pillar():
    reset_scene()
    mat = make_pbr_material(
        "WastelandMesaMat",
        os.path.join(TEX_DIR, "wasteland_mesa_cliff_albedo.png"),
        os.path.join(TEX_DIR, "wasteland_mesa_cliff_normal.png"),
        os.path.join(TEX_DIR, "wasteland_mesa_cliff_roughness.png"),
        roughness=0.88,
    )
    obj = build_voronoi_fractured_cliff_or_arch(
        name="WastelandMesaPillar",
        kind="hoodoo",
        span=5.2,
        height=11.0,
        thickness=4.5,
        seed=214,
        material=mat,
    )
    ground_and_export(obj, os.path.join(MODELS_DIR, "prop_wasteland_mesa_pillar.glb"))


def build_namek_crag_spire():
    reset_scene()
    mat = make_pbr_material(
        "NamekCragMat",
        os.path.join(TEX_DIR, "namek_teal_crag_albedo.png"),
        os.path.join(TEX_DIR, "namek_teal_crag_normal.png"),
        os.path.join(TEX_DIR, "namek_teal_crag_roughness.png"),
        roughness=0.82,
    )
    obj = build_voronoi_fractured_cliff_or_arch(
        name="NamekCragSpire",
        kind="hoodoo",
        span=4.2,
        height=12.5,
        thickness=3.0,
        seed=309,
        material=mat,
    )
    ground_and_export(obj, os.path.join(MODELS_DIR, "prop_namek_crag_spire.glb"))


def build_shatter_rock_chunk():
    reset_scene()
    mat = make_pbr_material(
        "ShatterChunkMat",
        os.path.join(TEX_DIR, "wasteland_mesa_cliff_albedo.png"),
        os.path.join(TEX_DIR, "wasteland_mesa_cliff_normal.png"),
        os.path.join(TEX_DIR, "wasteland_mesa_cliff_roughness.png"),
        roughness=0.88,
    )
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=1.0, location=(0, 0, 1.0))
    blk = bpy.context.active_object
    blk.name = "ShatterRockChunk"
    blk.scale = (1.35, 1.05, 0.85)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

    tex = bpy.data.textures.new("ChunkVoronoi", type="VORONOI")
    tex.distance_metric = "DISTANCE_SQUARED"
    tex.noise_scale = 0.85
    disp = blk.modifiers.new(name="VoronoiDisp", type="DISPLACE")
    disp.texture = tex
    disp.strength = 0.42
    bpy.ops.object.modifier_apply(modifier=disp.name)

    dec = blk.modifiers.new(name="Cleavage", type="DECIMATE")
    dec.decimate_type = "DISSOLVE"
    dec.angle_limit = math.radians(16.0)
    bpy.ops.object.modifier_apply(modifier=dec.name)

    tri = blk.modifiers.new(name="Tri", type="TRIANGULATE")
    bpy.ops.object.modifier_apply(modifier=tri.name)

    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.cube_project(cube_size=2.0, correct_aspect=True)
    bpy.ops.object.mode_set(mode="OBJECT")
    for p in blk.data.polygons:
        p.use_smooth = False
    blk.data.materials.append(mat)
    ground_and_export(blk, os.path.join(MODELS_DIR, "prop_shatter_rock_chunk.glb"))


def build_namek_ajisa_tree():
    """Sculpted Dragon Ball Z Planet Namek Ajisa tree (slender curved pale trunk + crown of organic blue-green fronds/balls)."""
    reset_scene()
    trunk_mat = make_pbr_material(
        "AjisaTrunkMat",
        os.path.join(TEX_DIR, "wasteland_sandstone_albedo.png"),
        os.path.join(TEX_DIR, "wasteland_sandstone_normal.png"),
        roughness=0.85,
        tint=(0.82, 0.78, 0.65, 1.0),
    )
    canopy_mat = make_pbr_material(
        "AjisaCanopyMat",
        os.path.join(TEX_DIR, "namek_emerald_grass_albedo.png"),
        os.path.join(TEX_DIR, "namek_emerald_grass_normal.png"),
        roughness=0.72,
        tint=(0.28, 0.85, 0.76, 1.0),
    )

    parts = []
    # Segmented tapering curved trunk
    segs = 8
    h_total = 7.2
    for i in range(segs):
        t = i / float(segs - 1)
        r_bot = 0.44 * (1.0 - 0.55 * t)
        r_top = 0.44 * (1.0 - 0.55 * min(1.0, t + 1.0 / segs))
        bend_x = math.sin(t * math.pi * 0.85) * 0.65
        bpy.ops.mesh.primitive_cone_add(
            vertices=12,
            radius1=r_bot,
            radius2=r_top,
            depth=h_total / segs * 1.15,
            location=(bend_x, 0, (i + 0.5) * (h_total / segs)),
        )
        seg = bpy.context.active_object
        seg.rotation_euler = (0, math.cos(t * math.pi * 0.85) * 0.14, 0)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        seg.data.materials.append(trunk_mat)
        parts.append(seg)

    # Sculpted bumpy foliage crown (classic Namek Ajisa round frond cluster)
    rng = random.Random(77)
    crown_offsets = [
        (0.55, 0.0, 7.6, 1.95),
        (-0.35, 0.85, 7.1, 1.35),
        (1.35, -0.55, 7.2, 1.30),
        (0.45, -0.95, 6.9, 1.25),
        (0.65, 0.25, 8.6, 1.28),
    ]
    for idx, (cx, cy, cz, rad) in enumerate(crown_offsets):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=rad, location=(cx, cy, cz))
        b = bpy.context.active_object
        tex = bpy.data.textures.new(f"AjisaTex_{idx}", type="CLOUDS")
        tex.noise_scale = 0.65
        disp = b.modifiers.new(name="FoliageBump", type="DISPLACE")
        disp.texture = tex
        disp.strength = rad * 0.22
        bpy.ops.object.modifier_apply(modifier=disp.name)
        for p in b.data.polygons:
            p.use_smooth = True
        b.data.materials.append(canopy_mat)
        parts.append(b)

    bpy.ops.object.select_all(action="DESELECT")
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    tree = bpy.context.active_object
    tree.name = "NamekAjisaTree"
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.cube_project(cube_size=2.0, correct_aspect=True)
    bpy.ops.object.mode_set(mode="OBJECT")
    ground_and_export(tree, os.path.join(MODELS_DIR, "prop_namek_ajisa_tree.glb"))


if __name__ == "__main__":
    build_wasteland_rock_arch()
    build_wasteland_mesa_pillar()
    build_namek_crag_spire()
    build_shatter_rock_chunk()
    build_namek_ajisa_tree()
    print("[ENV_FORGE] ALL 5 CRAGGY ENVIRONMENT PROPS BUILT!")
