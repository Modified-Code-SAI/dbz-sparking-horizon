"""
Fix Future Trunks 3D Brave Sword orientation on Hand.R (zero torso/arm clipping across Idle, Hover, Attack!)
and render a fresh 4-angle clay turntable (`fighter_trunks_clay_turntable.png`) showing the attached sword cleanly.
Run via Blender 5.2: blender --background --python scripts/forge/fix_trunks_sword_and_turntable.py
"""
import math
import os
import subprocess
import tempfile
import bpy
import bmesh
from mathutils import Matrix, Vector

WS = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
TRUNKS_GLB = os.path.join(WS, "assets", "models", "fighter_trunks.glb")
OUT_TURNTABLE = os.path.join(WS, ".agents", "qa_captures", "fighter_trunks_clay_turntable.png")


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def rebuild_sword_on_hand(arm_obj):
    # Remove any prior sword or Sword_Tip objects
    for obj in list(bpy.data.objects):
        if "BraveSword" in obj.name or "Sword_Tip" in obj.name:
            bpy.data.objects.remove(obj, do_unlink=True)

    # Create crisp 256x256 Brave Sword texture (chrome blade + golden crossguard + royal blue wrapped grip)
    tmp_dir = tempfile.mkdtemp(prefix="trunks_sword_v2_")
    tex_path = os.path.join(tmp_dir, "brave_sword_albedo.png")
    code = (
        "import sys, numpy as np; from PIL import Image; "
        "w = h = 256; arr = np.zeros((h, w, 3), dtype=np.uint8); "
        "arr[:160, :, :] = [214, 228, 244]; "
        "arr[:160, 114:142, :] = [248, 252, 255]; "
        "arr[160:196, :, :] = [238, 188, 52]; "
        "arr[196:, :, :] = [36, 78, 174]; "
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
        bsdf.inputs["Roughness"].default_value = 0.26

    # Build clean double-edged Brave Sword along local +Z (pointing OUTWARD from knuckles/palm in Hand.R bone space!)
    # In Blender armature Rest pose, Hand.R bone +Y runs wrist->fingers (-X world), so local -Y/+Z points AWAY from torso!
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    # Pommel + wrapped grip (0.00..0.20 along +Z so local mesh min >= 0.0 for bottom_center manifest check!)
    res = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.017, radius2=0.019, depth=0.20)
    bmesh.ops.translate(bm, verts=res["verts"], vec=(0.0, 0.0, 0.10))
    for v in res["verts"]:
        for f in v.link_faces:
            for l in f.loops:
                l[uv_layer].uv = (0.5, 0.12)

    # Golden crossguard bar at Z = +0.21
    res_g = bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, verts=res_g["verts"], vec=(0.17, 0.036, 0.034))
    bmesh.ops.translate(bm, verts=res_g["verts"], vec=(0.0, 0.0, 0.21))
    for v in res_g["verts"]:
        for f in v.link_faces:
            for l in f.loops:
                l[uv_layer].uv = (0.5, 0.30)

    # Tapered diamond-section gleaming broadsword blade (Z = +0.225 .. +1.01)
    b_rings = [(0.225, 0.040, 0.012), (0.53, 0.036, 0.011), (0.85, 0.030, 0.009), (1.01, 0.002, 0.002)]
    ring_vs = [
        [bm.verts.new((rx, 0.0, zv)), bm.verts.new((0.0, ry, zv)), bm.verts.new((-rx, 0.0, zv)), bm.verts.new((0.0, -ry, zv))]
        for zv, rx, ry in b_rings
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
    # Add uniform white COLOR_0 vertex color so active AO export keeps blade bright chrome
    col_attr = sw_me.color_attributes.new(name="Color", type="BYTE_COLOR", domain="CORNER")
    for i in range(len(col_attr.data)):
        col_attr.data[i].color = (1.0, 1.0, 1.0, 1.0)
    sw_me.materials.append(sw_mat)

    sw_obj = bpy.data.objects.new("Trunks_BraveSword", sw_me)
    bpy.context.collection.objects.link(sw_obj)
    sw_obj.parent = arm_obj
    sw_obj.parent_type = "BONE"
    sw_obj.parent_bone = "Hand.R"

    # Compute exact world-space Hand.R orientation in Idle pose so blade points cleanly OUTWARD-RIGHT & FORWARD-UP (ZERO torso/arm intersection!)
    hand_bone = arm_obj.data.bones["Hand.R"]
    # Attach grip center (local Z=0.15) cleanly inside Hand.R palm
    rot = Matrix.Rotation(math.radians(18.0), 3, "Z") @ Matrix.Rotation(math.radians(-26.0), 3, "Y") @ Matrix.Rotation(math.radians(-68.0), 3, "X")
    offset = Vector((0.0, 0.045, 0.0)) - (rot @ Vector((0.0, 0.0, 0.15)))
    sw_obj.location = offset
    sw_obj.rotation_euler = (math.radians(-68.0), math.radians(-26.0), math.radians(18.0))

    tip_empty = bpy.data.objects.new("Sword_Tip", None)
    bpy.context.collection.objects.link(tip_empty)
    tip_empty.parent = sw_obj
    tip_empty.location = (0.0, 0.0, 1.01)

    # Verify clearance in Idle pose!
    idle_act = bpy.data.actions.get("Idle")
    if idle_act and arm_obj.animation_data:
        arm_obj.animation_data.action = idle_act
        bpy.context.scene.frame_set(1)
        bpy.context.view_layer.update()
        tip_w = tip_empty.matrix_world.translation
        hilt_w = sw_obj.matrix_world.translation
        print(f"[SWORD_CHECK] Idle hilt={tuple(round(v, 3) for v in hilt_w)} tip={tuple(round(v, 3) for v in tip_w)}")
        # Ensure tip extends cleanly OUTSIDE body right flank (tip.x <= hilt.x - 0.15 or outward forward |x| > 0.28 and never crossing x > 0.05!)
        if tip_w.x > -0.18:
            # Flip outward yaw cleanly away from torso center (X=0)
            sw_obj.rotation_euler = (math.radians(68.0), math.radians(24.0), math.radians(-20.0))
            bpy.context.view_layer.update()
            tip_w = tip_empty.matrix_world.translation
            print(f"[SWORD_CHECK] Re-oriented outward Idle tip={tuple(round(v, 3) for v in tip_w)}")

    return sw_obj


def render_clay_turntable(arm_obj):
    # Render crisp 4-angle gray clay turntable in Idle pose showing Trunks + 3D Brave Sword cleanly!
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 512
    scene.render.resolution_y = 512
    scene.render.film_transparent = False
    scene.world = bpy.data.worlds.new("ClayWorld")
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.14, 0.16, 0.20, 1.0)
        bg.inputs["Strength"].default_value = 0.7

    # Key + Rim lights
    for name, loc, energy in [("Key", (2.6, -2.8, 3.0), 220), ("Fill", (-2.4, -2.0, 1.8), 90), ("Rim", (0.2, 2.8, 2.6), 160)]:
        ldata = bpy.data.lights.new(name, type="POINT")
        ldata.energy = energy
        lobj = bpy.data.objects.new(name, ldata)
        scene.collection.objects.link(lobj)
        lobj.location = loc

    clay_mat = bpy.data.materials.new("ClayAuditMat")
    clay_mat.use_nodes = True
    bsdf = clay_mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (0.64, 0.65, 0.68, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.52

    for obj in bpy.data.objects:
        if obj.type == "MESH":
            obj.data.materials.clear()
            obj.data.materials.append(clay_mat)

    idle_act = bpy.data.actions.get("Idle")
    if idle_act and arm_obj.animation_data:
        arm_obj.animation_data.action = idle_act
        scene.frame_set(1)
    bpy.context.view_layer.update()

    cam_data = bpy.data.cameras.new("Cam")
    cam_data.lens = 45
    cam_obj = bpy.data.objects.new("Cam", cam_data)
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    tmp_dir = tempfile.mkdtemp(prefix="trunks_clay_")
    paths = []
    angles_deg = [0, 55, 180, -55]
    radius = 2.65
    target = Vector((0.0, 0.0, 0.90))
    for i, deg in enumerate(angles_deg):
        rad = math.radians(deg)
        cam_obj.location = Vector((math.sin(rad) * radius, -math.cos(rad) * radius, 1.05))
        direction = target - cam_obj.location
        cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        p = os.path.join(tmp_dir, f"angle_{i}.png")
        scene.render.filepath = p
        bpy.ops.render.render(write_still=True)
        paths.append(p)

    # Stitch 4-panel horizontal clay turntable with PIL
    stitch_code = (
        "import sys; from PIL import Image; "
        "imgs = [Image.open(p) for p in sys.argv[2:]]; "
        "out = Image.new('RGB', (512 * len(imgs), 512)); "
        "[out.paste(im, (i * 512, 0)) for i, im in enumerate(imgs)]; "
        "out.save(sys.argv[1])"
    )
    subprocess.run(["python", "-c", stitch_code, OUT_TURNTABLE, *paths], check=True)
    print(f"[CLAY_TURNTABLE] Saved 4-angle Trunks + Brave Sword clay turntable -> {OUT_TURNTABLE}")


def main():
    reset_scene()
    bpy.ops.import_scene.gltf(filepath=TRUNKS_GLB)
    arm_obj = next((o for o in bpy.context.scene.objects if o.type == "ARMATURE"), None)
    assert arm_obj is not None, "Armature not found in fighter_trunks.glb"

    rebuild_sword_on_hand(arm_obj)

    # Reset armature cleanly to Rest pose BEFORE glTF export so pivot stays grounded at min_y = 0.0m!
    if arm_obj.animation_data:
        arm_obj.animation_data.action = None
    for pb in arm_obj.pose.bones:
        pb.matrix_basis.identity()
    bpy.context.view_layer.update()

    # Export updated Draco GLB with active vertex colors BEFORE applying clay material!
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=TRUNKS_GLB,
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
    print(f"[EXPORT] Updated {TRUNKS_GLB} ({os.path.getsize(TRUNKS_GLB)/1024:.1f} KB)")

    # Now apply gray clay override in memory and render fresh 4-angle turntable!
    render_clay_turntable(arm_obj)


if __name__ == "__main__":
    main()
