"""Sculpted 3D Stage Landmarks Forge for Blender 5.2.4 LTS (ZERO untextured primitives!).

Forges 3 Draco-compressed .glb landmarks with embedded weathered PBR textures and
grounded bottom_center pivots:
  1. assets/models/prop_tournament_ring.glb (~36m x 36m Tenkaichi Budokai raised tiled stone
     fighting ring + corner perimeter bollards + rear ornate Tenkaichi pagoda archway, <= 550 KB)
  2. assets/models/prop_time_chamber_temple.glb (Kami domed white-and-gold Hyperbolic Time
     Chamber sanctuary + arched entrance portal + twin sculpted hourglass pillars, <= 450 KB)
  3. assets/models/prop_shenron_altar.glb (carved ceremonial stone altar pedestal + tiered
     steps + sculpted coiled stone dragon arch for Shenron summon showcase, <= 350 KB)
"""
from __future__ import annotations

import math
import os
import tempfile

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

WORKSPACE = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
MODELS_DIR = os.path.join(WORKSPACE, "assets", "models")
TEX_DIR = os.path.join(WORKSPACE, "assets", "textures")


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_pbr_material(name: str, albedo_path: str, normal_path: str = "", roughness: float = 0.72, metallic: float = 0.04, tint=(1.0, 1.0, 1.0), uv_scale: float = 1.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.25

    tex_coord = nt.nodes.new("ShaderNodeTexCoord")
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (uv_scale, uv_scale, 1.0)
    nt.links.new(tex_coord.outputs["UV"], mapping.inputs["Vector"])

    img = bpy.data.images.load(albedo_path, check_existing=True)
    img.pack()
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])

    if tint != (1.0, 1.0, 1.0):
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 1.0
        mix.inputs[7].default_value = (*tint, 1.0)
        nt.links.new(tex.outputs["Color"], mix.inputs[6])
        nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
    else:
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])

    if normal_path and os.path.isfile(normal_path):
        nimg = bpy.data.images.load(normal_path, check_existing=True)
        nimg.colorspace_settings.name = "Non-Color"
        nimg.pack()
        ntex = nt.nodes.new("ShaderNodeTexImage")
        ntex.image = nimg
        nt.links.new(mapping.outputs["Vector"], ntex.inputs["Vector"])
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = 0.75
        nt.links.new(ntex.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def apply_box_uvs(obj, scale: float = 0.25):
    """Clean tri-planar world-space box UV projection so zero faces ever have stretched UVs."""
    me = obj.data
    if not me.uv_layers:
        me.uv_layers.new(name="UVMap")
    uv_layer = me.uv_layers.active.data
    for poly in me.polygons:
        n = poly.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for li in poly.loop_indices:
            v = me.vertices[me.loops[li].vertex_index].co
            if az >= ax and az >= ay:
                uv_layer[li].uv = (v.x * scale, v.y * scale)
            elif ax >= ay:
                uv_layer[li].uv = (v.y * scale, v.z * scale)
            else:
                uv_layer[li].uv = (v.x * scale, v.z * scale)


def join_and_finalize(parts, name: str, out_path: str, uv_scale: float = 0.12, draco_level: int = 7, img_quality: int = 78):
    bpy.ops.object.select_all(action="DESELECT")
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if len(parts) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = name

    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    # Ground bottom_center strictly at Z=0
    bpy.context.view_layer.update()
    mins = Vector((1e9, 1e9, 1e9))
    maxs = Vector((-1e9, -1e9, -1e9))
    for c in obj.bound_box:
        w = obj.matrix_world @ Vector(c)
        mins.x, mins.y, mins.z = min(mins.x, w.x), min(mins.y, w.y), min(mins.z, w.z)
        maxs.x, maxs.y, maxs.z = max(maxs.x, w.x), max(maxs.y, w.y), max(maxs.z, w.z)
    obj.location = (-(mins.x + maxs.x) * 0.5, -(mins.y + maxs.y) * 0.5, -mins.z)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    apply_box_uvs(obj, scale=uv_scale)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")

    # Export Draco GLB with crisp embedded WebP PBR textures
    os.makedirs(MODELS_DIR, exist_ok=True)
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=draco_level,
        export_image_format="WEBP",
        export_image_quality=img_quality,
    )
    tris = sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)
    sz_kb = os.path.getsize(out_path) / 1024.0
    lo = Vector((1e9, 1e9, 1e9))
    hi = Vector((-1e9, -1e9, -1e9))
    for c in obj.bound_box:
        w = obj.matrix_world @ Vector(c)
        lo.x, lo.y, lo.z = min(lo.x, w.x), min(lo.y, w.y), min(lo.z, w.z)
        hi.x, hi.y, hi.z = max(hi.x, w.x), max(hi.y, w.y), max(hi.z, w.z)
    sz = hi - lo
    print(f"[LANDMARK] {os.path.basename(out_path)}: {tris} tris, {sz_kb:.1f} KB, W={sz.x:.2f}m H={sz.z:.2f}m D={sz.y:.2f}m")


def add_beveled_block(loc, dim, mat, bevel=0.08, segs=2, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc)
    o = bpy.context.active_object
    o.scale = dim
    o.rotation_euler = rot
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if bevel > 0.0:
        bv = o.modifiers.new("Bevel", "BEVEL")
        bv.width = bevel
        bv.segments = segs
        bpy.ops.object.modifier_apply(modifier=bv.name)
    o.data.materials.append(mat)
    return o


def add_cylinder(loc, radius, depth, mat, verts=20, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    o = bpy.context.active_object
    for p in o.data.polygons:
        p.use_smooth = True
    o.data.materials.append(mat)
    return o


def make_swept_tube(pts, radii, mat, seg_u=12):
    """Smooth Bishop-frame swept tube for curved dragon arches & pagoda roof ridges."""
    me = bpy.data.meshes.new("SweptTube")
    obj = bpy.data.objects.new("SweptTube", me)
    bpy.context.collection.objects.link(obj)
    bm = bmesh.new()

    rings = []
    n_pts = len(pts)
    prev_n = None
    for i, p in enumerate(pts):
        p_v = Vector(p)
        if i == 0:
            t = (Vector(pts[1]) - p_v).normalized()
        elif i == n_pts - 1:
            t = (p_v - Vector(pts[-2])).normalized()
        else:
            t = (Vector(pts[i + 1]) - Vector(pts[i - 1])).normalized()
        if prev_n is None:
            ref = Vector((0, 0, 1)) if abs(t.z) < 0.9 else Vector((1, 0, 0))
            n = t.cross(ref).normalized()
        else:
            n = (prev_n - t * prev_n.dot(t)).normalized()
        prev_n = n
        b = t.cross(n).normalized()
        r = radii[i]
        ring = []
        for iu in range(seg_u):
            ang = (iu / float(seg_u)) * math.pi * 2.0
            co = p_v + (n * math.cos(ang) + b * math.sin(ang)) * r
            ring.append(bm.verts.new(co))
        rings.append(ring)

    for i in range(n_pts - 1):
        for iu in range(seg_u):
            iu2 = (iu + 1) % seg_u
            bm.faces.new((rings[i][iu], rings[i][iu2], rings[i + 1][iu2], rings[i + 1][iu]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    obj.data.materials.append(mat)
    return obj


def build_tournament_ring():
    """1. Elevated ~36m x 36m World Tournament Tenkaichi tiled stone ring + ornate rear pagoda archway."""
    reset_scene()
    tile_alb = os.path.join(TEX_DIR, "tournament_tile_albedo.png")
    tile_nrm = os.path.join(TEX_DIR, "tournament_tile_normal.png")
    mat_stone = make_pbr_material("TenkaichiStone", tile_alb, tile_nrm, roughness=0.68, metallic=0.02, tint=(1.0, 0.99, 0.96))
    mat_border = make_pbr_material("TenkaichiBorder", tile_alb, tile_nrm, roughness=0.58, metallic=0.04, tint=(0.94, 0.86, 0.72))
    mat_crimson = make_pbr_material("TenkaichiCrimson", tile_alb, tile_nrm, roughness=0.52, metallic=0.08, tint=(0.76, 0.16, 0.14))
    mat_gold = make_pbr_material("TenkaichiGold", tile_alb, "", roughness=0.32, metallic=0.72, tint=(0.98, 0.78, 0.24))
    mat_slate = make_pbr_material("TenkaichiRoofSlate", tile_alb, tile_nrm, roughness=0.60, metallic=0.10, tint=(0.18, 0.34, 0.36))

    parts = []
    # Main stepped stone foundation (37.2m skirt + 36.0m battle deck, total height exactly 2.40m!)
    parts.append(add_beveled_block((0, 0, 0.45), (37.2, 37.2, 0.90), mat_border, bevel=0.12, segs=2))
    parts.append(add_beveled_block((0, 0, 1.65), (36.0, 36.0, 1.50), mat_stone, bevel=0.10, segs=2))

    # Crisp raised perimeter ring-out boundary curb (high-contrast crimson + gold trim strips!)
    for sgn in (-1.0, 1.0):
        parts.append(add_beveled_block((0, sgn * 17.75, 2.43), (36.0, 0.50, 0.08), mat_crimson, bevel=0.02, segs=1))
        parts.append(add_beveled_block((sgn * 17.75, 0, 2.43), (0.50, 35.0, 0.08), mat_crimson, bevel=0.02, segs=1))

    # Carved outer perimeter relief pilasters around the raised platform skirt
    for k in range(-3, 4):
        off = k * 5.2
        for sgn in (-1.0, 1.0):
            parts.append(add_beveled_block((off, sgn * 18.18, 1.25), (0.65, 0.42, 2.30), mat_border, bevel=0.04, segs=1))
            parts.append(add_beveled_block((sgn * 18.18, off, 1.25), (0.42, 0.65, 2.30), mat_border, bevel=0.04, segs=1))

    # 4 corner ceremonial stone bollards + brass finials
    for sx in (-17.5, 17.5):
        for sy in (-17.5, 17.5):
            parts.append(add_beveled_block((sx, sy, 2.85), (0.95, 0.95, 0.90), mat_border, bevel=0.06, segs=1))
            bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.34, location=(sx, sy, 3.45))
            orb = bpy.context.active_object
            for p in orb.data.polygons:
                p.use_smooth = True
            orb.data.materials.append(mat_gold)
            parts.append(orb)

    # Iconic Ornate Tenkaichi Budokai Rear Pagoda Archway (at +Y = 17.4m, framing the north edge!)
    arch_y = 17.2
    for sx in (-6.4, 6.4):
        parts.append(add_beveled_block((sx, arch_y, 2.85), (1.7, 1.7, 0.90), mat_border, bevel=0.06, segs=1))
        parts.append(add_cylinder((sx, arch_y, 6.6), 0.56, 6.8, mat_crimson, verts=16))
        parts.append(add_cylinder((sx, arch_y, 9.85), 0.72, 0.35, mat_gold, verts=16))
        # Flanking lantern bracket
        parts.append(add_beveled_block((sx * 0.84, arch_y - 0.55, 8.6), (0.55, 0.55, 0.85), mat_gold, bevel=0.04, segs=1))

    # Horizontal arch tie beams + sculpted Tenkaichi crest plaque
    parts.append(add_beveled_block((0, arch_y, 9.4), (15.6, 0.95, 0.65), mat_crimson, bevel=0.05, segs=1))
    parts.append(add_beveled_block((0, arch_y, 10.25), (16.4, 1.15, 0.55), mat_gold, bevel=0.04, segs=1))
    parts.append(add_beveled_block((0, arch_y - 0.52, 9.75), (4.6, 0.25, 1.55), mat_gold, bevel=0.04, segs=1))

    # Tiered curved East-Asian pagoda eaves (sculpted sloped roof planes + upturned corner horns!)
    for tier, z0, w_span, d_span, h_roof in ((0, 10.6, 18.6, 3.8, 1.85), (1, 12.6, 13.4, 2.9, 1.55)):
        # Lower roof skirt + sloped ridge
        parts.append(add_beveled_block((0, arch_y, z0 + 0.35), (w_span, d_span, 0.45), mat_slate, bevel=0.06, segs=1))
        parts.append(add_beveled_block((0, arch_y, z0 + 0.95), (w_span * 0.84, d_span * 0.68, 0.85), mat_slate, bevel=0.08, segs=1))
        parts.append(add_beveled_block((0, arch_y, z0 + h_roof), (w_span * 0.72, 0.45, 0.42), mat_gold, bevel=0.04, segs=1))
        # Upturned corner roof eaves (sculpted swept curve ribs!)
        for sx in (-1.0, 1.0):
            pts = [
                (sx * (w_span * 0.36), arch_y, z0 + h_roof),
                (sx * (w_span * 0.47), arch_y, z0 + 0.55),
                (sx * (w_span * 0.54), arch_y, z0 + 0.92),
            ]
            parts.append(make_swept_tube(pts, [0.24, 0.20, 0.12], mat_gold, seg_u=8))
    # Central pagoda spire finial
    parts.append(add_cylinder((0, arch_y, 14.8), 0.24, 1.5, mat_gold, verts=12))

    join_and_finalize(parts, "prop_tournament_ring", os.path.join(MODELS_DIR, "prop_tournament_ring.glb"), uv_scale=0.11, draco_level=7, img_quality=76)


def build_time_chamber_temple():
    """2. Kami domed white-and-gold Hyperbolic Time Chamber temple + twin sculpted hourglass pillars."""
    reset_scene()
    marble_alb = os.path.join(TEX_DIR, "chamber_marble_albedo.png")
    marble_nrm = os.path.join(TEX_DIR, "chamber_marble_normal.png")
    mat_marble = make_pbr_material("ChamberMarble", marble_alb, marble_nrm, roughness=0.26, metallic=0.04, tint=(0.99, 0.99, 1.0))
    mat_gold = make_pbr_material("ChamberGold", marble_alb, "", roughness=0.28, metallic=0.78, tint=(0.96, 0.78, 0.28))
    mat_teal = make_pbr_material("ChamberTealDoor", marble_alb, marble_nrm, roughness=0.40, metallic=0.18, tint=(0.18, 0.46, 0.52))

    parts = []
    # Stepped circular/octagonal white-marble temple plinth (18m wide x 1.2m tall)
    parts.append(add_cylinder((0, 0, 0.30), 9.6, 0.60, mat_marble, verts=24))
    parts.append(add_cylinder((0, 0, 0.85), 8.6, 0.50, mat_marble, verts=24))
    parts.append(add_cylinder((0, 0, 1.12), 8.75, 0.14, mat_gold, verts=24))

    # Central sanctuary drum + iconic bulbous onion dome & spire
    parts.append(add_cylinder((0, 0, 3.8), 6.2, 5.4, mat_marble, verts=28))
    parts.append(add_cylinder((0, 0, 6.55), 6.55, 0.35, mat_gold, verts=28))

    # Sculpted onion dome via stacked rings / UV sphere stretched cleanly
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=14, radius=6.0, location=(0, 0, 6.6))
    dome = bpy.context.active_object
    for v in dome.data.vertices:
        if v.co.z < 0.0:
            v.co.z = 0.0
        else:
            t = v.co.z / 6.0
            # Onion dome flare & tapered crown tip
            flare = 1.0 + 0.12 * math.sin(t * math.pi) - 0.18 * (t ** 2.4)
            v.co.x *= flare
            v.co.y *= flare
            v.co.z *= 1.18
    for p in dome.data.polygons:
        p.use_smooth = True
    dome.data.materials.append(mat_marble)
    parts.append(dome)

    # Gold dome ribs & crown finial spire
    parts.append(add_cylinder((0, 0, 14.3), 0.35, 2.4, mat_gold, verts=12))
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.62, location=(0, 0, 13.6))
    fin = bpy.context.active_object
    for p in fin.data.polygons:
        p.use_smooth = True
    fin.data.materials.append(mat_gold)
    parts.append(fin)

    # Grand entrance portal arch (-Y front)
    parts.append(add_beveled_block((0, -6.2, 3.4), (5.2, 2.2, 4.8), mat_marble, bevel=0.10, segs=2))
    parts.append(add_beveled_block((0, -7.25, 3.1), (3.1, 0.35, 4.0), mat_teal, bevel=0.05, segs=1))
    parts.append(add_beveled_block((0, -7.25, 5.45), (5.8, 0.55, 0.48), mat_gold, bevel=0.04, segs=1))

    # Twin Iconic Giant Hourglass Pillars flanking the Time Chamber temple entrance!
    for sx in (-8.2, 8.2):
        px, py = sx, -5.2
        # Base & top pedestal plates
        parts.append(add_cylinder((px, py, 0.45), 1.65, 0.90, mat_marble, verts=16))
        parts.append(add_cylinder((px, py, 1.00), 1.45, 0.24, mat_gold, verts=16))
        parts.append(add_cylinder((px, py, 9.60), 1.55, 0.32, mat_gold, verts=16))
        parts.append(add_cylinder((px, py, 10.10), 1.75, 0.65, mat_marble, verts=16))
        # Hourglass double-cone bulbs (lower cone + upper inverted cone)
        bpy.ops.mesh.primitive_cone_add(vertices=18, radius1=1.28, radius2=0.22, depth=4.15, location=(px, py, 3.15))
        c1 = bpy.context.active_object
        for p in c1.data.polygons:
            p.use_smooth = True
        c1.data.materials.append(mat_teal)
        parts.append(c1)
        bpy.ops.mesh.primitive_cone_add(vertices=18, radius1=0.22, radius2=1.28, depth=4.15, location=(px, py, 7.30))
        c2 = bpy.context.active_object
        for p in c2.data.polygons:
            p.use_smooth = True
        c2.data.materials.append(mat_teal)
        parts.append(c2)
        # 3 slender vertical gold cage rods framing each hourglass
        for k in range(3):
            ang = k * (2.0 * math.pi / 3.0) + math.pi / 6.0
            rx = px + math.cos(ang) * 1.32
            ry = py + math.sin(ang) * 1.32
            parts.append(add_cylinder((rx, ry, 5.30), 0.13, 8.5, mat_gold, verts=10))

    join_and_finalize(parts, "prop_time_chamber_temple", os.path.join(MODELS_DIR, "prop_time_chamber_temple.glb"), uv_scale=0.14, draco_level=7, img_quality=76)


def build_shenron_altar():
    """3. Carved ceremonial stone altar pedestal + 7 Dragon Ball sockets + sculpted coiled stone dragon arch."""
    reset_scene()
    stone_alb = os.path.join(TEX_DIR, "tournament_tile_albedo.png")
    stone_nrm = os.path.join(TEX_DIR, "tournament_tile_normal.png")
    mat_dark_stone = make_pbr_material("AltarBasalt", stone_alb, stone_nrm, roughness=0.74, metallic=0.06, tint=(0.38, 0.42, 0.44))
    mat_jade_stone = make_pbr_material("AltarJadeDragon", stone_alb, stone_nrm, roughness=0.46, metallic=0.18, tint=(0.24, 0.62, 0.36))
    mat_gold = make_pbr_material("AltarGoldTrim", stone_alb, "", roughness=0.28, metallic=0.80, tint=(0.98, 0.78, 0.22))

    parts = []
    # 3-tier stepped octagonal ceremonial altar dais (radius 4.4m -> 3.4m -> 2.4m, height 1.15m)
    parts.append(add_cylinder((0, 0, 0.20), 4.4, 0.40, mat_dark_stone, verts=8))
    parts.append(add_cylinder((0, 0, 0.58), 3.4, 0.36, mat_dark_stone, verts=8))
    parts.append(add_cylinder((0, 0, 0.94), 2.35, 0.36, mat_dark_stone, verts=16))
    parts.append(add_cylinder((0, 0, 1.15), 2.45, 0.09, mat_gold, verts=16))

    # Central Dragon Ball pedestal + 6 surrounding offering cradles (7 total Dragon Ball mounts!)
    parts.append(add_cylinder((0, 0, 1.35), 0.48, 0.36, mat_gold, verts=14))
    for k in range(6):
        ang = k * (math.pi / 3.0)
        parts.append(add_cylinder((math.cos(ang) * 1.45, math.sin(ang) * 1.45, 1.24), 0.32, 0.20, mat_gold, verts=12))

    # Carved flanking ceremonial pillars & stepped stone arch behind altar (+Y = 2.6m)
    for sx in (-3.2, 3.2):
        parts.append(add_beveled_block((sx, 2.2, 0.6), (1.35, 1.35, 1.2), mat_dark_stone, bevel=0.06, segs=1))
        parts.append(add_cylinder((sx, 2.2, 3.6), 0.46, 5.2, mat_dark_stone, verts=14))
        parts.append(add_cylinder((sx, 2.2, 6.25), 0.62, 0.32, mat_gold, verts=14))

    # Sculpted curved stone ceremonial arch spanning the pillars
    arch_pts = []
    arch_rads = []
    for i in range(19):
        t = i / 18.0
        ang = math.pi * (1.0 - t)
        x = math.cos(ang) * 3.35
        z = 5.6 + math.sin(ang) * 2.55
        arch_pts.append((x, 2.2, z))
        arch_rads.append(0.42 + 0.10 * math.sin(t * math.pi))
    parts.append(make_swept_tube(arch_pts, arch_rads, mat_dark_stone, seg_u=12))

    # Sculpted sinuous jade stone dragon coiling up the left pillar, over the arch crest, and down the right!
    dragon_pts = []
    dragon_rads = []
    for i in range(33):
        t = i / 32.0
        ang = math.pi * (1.0 - t)
        coil = math.sin(t * math.pi * 6.0) * 0.42
        x = math.cos(ang) * (3.55 + 0.25 * math.sin(t * math.pi * 4.0))
        y = 2.15 + coil - 0.35 * math.sin(t * math.pi)
        z = 1.6 + math.sin(ang) * 6.95 + 0.35 * math.cos(t * math.pi * 5.0)
        dragon_pts.append((x, y, z))
        # Taper cleanly from coiled tail to sculpted dragon head/neck at crest
        r = 0.20 + 0.24 * math.sin(t * math.pi)
        dragon_rads.append(r)
    parts.append(make_swept_tube(dragon_pts, dragon_rads, mat_jade_stone, seg_u=10))

    # Sculpted dragon head crest + twin golden antlers at apex of the stone arch!
    parts.append(add_beveled_block((0, 1.55, 8.55), (0.95, 1.35, 0.72), mat_jade_stone, bevel=0.14, segs=2))
    for sx in (-1.0, 1.0):
        antler_pts = [
            (sx * 0.32, 1.75, 8.85),
            (sx * 0.68, 2.15, 9.45),
            (sx * 0.95, 2.35, 10.15),
        ]
        parts.append(make_swept_tube(antler_pts, [0.11, 0.08, 0.04], mat_gold, seg_u=8))
        # Whisker curls
        whisk_pts = [
            (sx * 0.42, 0.92, 8.42),
            (sx * 0.98, 0.65, 8.15),
            (sx * 1.48, 0.88, 7.65),
        ]
        parts.append(make_swept_tube(whisk_pts, [0.06, 0.045, 0.02], mat_gold, seg_u=6))

    join_and_finalize(parts, "prop_shenron_altar", os.path.join(MODELS_DIR, "prop_shenron_altar.glb"), uv_scale=0.18, draco_level=7, img_quality=76)


def main():
    build_tournament_ring()
    build_time_chamber_temple()
    build_shenron_altar()
    print("[OK] All 3 sculpted 3D stage landmarks forged!")


if __name__ == "__main__":
    main()
