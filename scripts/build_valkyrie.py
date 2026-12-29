import sys
import math
import bpy
import bmesh
from mathutils import Vector

# Usage in Google Colab (or local Blender 4.2+):
#   blender --background --python scripts/build_valkyrie.py
#   blender --background --python scripts/build_valkyrie.py -- --render


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_pbr_mat(name, base_color, metallic=0.85, roughness=0.25, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*base_color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if emission is not None and emission_strength > 0:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def add_smooth_bevel(obj, width=0.04, segments=3):
    bev = obj.modifiers.new("Bevel", "BEVEL")
    bev.width = width
    bev.segments = segments
    bev.limit_method = "ANGLE"
    bev.angle_limit = math.radians(28)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier="Bevel")
    for p in obj.data.polygons:
        p.use_smooth = True


def create_mesh_obj(name, bm, mat=None):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if mat:
        obj.data.materials.append(mat)
    return obj


def build_lofted_profile(name, sections, mat, close_caps=True):
    bm = bmesh.new()
    rings = [[bm.verts.new(Vector(p)) for p in pts] for pts in sections]
    n = len(rings[0])
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for j in range(n):
            jn = (j + 1) % n
            bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
    if close_caps:
        bm.faces.new(rings[0][::-1])
        bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return create_mesh_obj(name, bm, mat)


def build_chassis():
    clear_scene()
    armor_mat = make_pbr_mat("HullArmor", (0.14, 0.19, 0.28), metallic=0.88, roughness=0.24)
    dark_mat = make_pbr_mat("HullDark", (0.04, 0.06, 0.11), metallic=0.92, roughness=0.32)
    cyan_mat = make_pbr_mat("GlowCyan", (0.0, 0.95, 1.0), metallic=0.1, roughness=0.15, emission=(0.0, 0.95, 1.0), emission_strength=3.5)
    mag_mat = make_pbr_mat("GlowMagenta", (1.0, 0.0, 0.9), metallic=0.1, roughness=0.15, emission=(1.0, 0.0, 0.9), emission_strength=3.5)
    red_mat = make_pbr_mat("GlowRed", (1.0, 0.04, 0.24), metallic=0.2, roughness=0.2, emission=(1.0, 0.04, 0.24), emission_strength=3.2)

    # Blender +Y forward maps to Three.js -Z forward when exported with export_yup=True
    hood_sections = [
        [(-1.25, 0.85, 0.62), (1.25, 0.85, 0.62), (1.35, 0.85, 0.96), (0.85, 0.85, 1.12), (0.0, 0.85, 1.18), (-0.85, 0.85, 1.12), (-1.35, 0.85, 0.96)],
        [(-1.12, 2.25, 0.62), (1.12, 2.25, 0.62), (1.22, 2.25, 0.94), (0.72, 2.25, 1.10), (0.0, 2.25, 1.15), (-0.72, 2.25, 1.10), (-1.22, 2.25, 0.94)],
        [(-0.82, 3.65, 0.68), (0.82, 3.65, 0.68), (0.92, 3.65, 0.90), (0.50, 3.65, 1.01), (0.0, 3.65, 1.05), (-0.50, 3.65, 1.01), (-0.92, 3.65, 0.90)],
        [(-0.46, 4.35, 0.78), (0.46, 4.35, 0.78), (0.52, 4.35, 0.88), (0.28, 4.35, 0.93), (0.0, 4.35, 0.95), (-0.28, 4.35, 0.93), (-0.52, 4.35, 0.88)],
    ]
    hood = build_lofted_profile("ValkyrieHood", hood_sections, armor_mat)
    add_smooth_bevel(hood, width=0.04, segments=3)

    for side in (-1, 1):
        f_sections = [
            [(side * 1.18, 0.75, 0.66), (side * 2.02, 0.75, 0.76), (side * 2.15, 0.75, 1.08), (side * 1.55, 0.75, 1.22), (side * 1.18, 0.75, 1.06)],
            [(side * 1.06, 2.15, 0.66), (side * 1.98, 2.15, 0.78), (side * 2.08, 2.15, 1.06), (side * 1.48, 2.15, 1.19), (side * 1.06, 2.15, 1.02)],
            [(side * 0.78, 3.45, 0.72), (side * 1.56, 3.45, 0.80), (side * 1.62, 3.45, 0.99), (side * 1.18, 3.45, 1.06), (side * 0.78, 3.45, 0.94)],
            [(side * 0.45, 4.18, 0.78), (side * 0.96, 4.18, 0.82), (side * 1.00, 4.18, 0.92), (side * 0.72, 4.18, 0.96), (side * 0.45, 4.18, 0.88)],
        ]
        if side < 0:
            f_sections = [s[::-1] for s in f_sections]
        fender = build_lofted_profile(f"Fender_{'L' if side < 0 else 'R'}", f_sections, dark_mat)
        add_smooth_bevel(fender, width=0.04, segments=3)

        bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.025, depth=2.1, location=(side * 1.48, 2.65, 1.15))
        trim = bpy.context.active_object
        trim.name = f"FenderNeon_{'L' if side < 0 else 'R'}"
        trim.rotation_euler = (math.radians(87), 0, side * math.radians(14))
        bpy.ops.object.transform_apply(rotation=True)
        trim.data.materials.append(cyan_mat if side < 0 else mag_mat)

    dash_sections = [
        [(-2.22, 0.92, 0.98), (2.22, 0.92, 0.98), (2.26, 0.92, 1.24), (1.35, 0.92, 1.33), (0.0, 0.92, 1.36), (-1.35, 0.92, 1.33), (-2.26, 0.92, 1.24)],
        [(-2.16, 1.56, 0.98), (2.16, 1.56, 0.98), (2.18, 1.56, 1.20), (1.30, 1.56, 1.28), (0.0, 1.56, 1.31), (-1.30, 1.56, 1.28), (-2.18, 1.56, 1.20)],
    ]
    dash = build_lofted_profile("CockpitDash", dash_sections, armor_mat)
    add_smooth_bevel(dash, width=0.035, segments=3)

    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.22, depth=0.10, location=(0, 1.24, 1.37))
    od_base = bpy.context.active_object
    od_base.data.materials.append(dark_mat)
    add_smooth_bevel(od_base, width=0.02, segments=2)

    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.155, depth=0.11, location=(0, 1.24, 1.44))
    od_cap = bpy.context.active_object
    od_cap.data.materials.append(red_mat)
    add_smooth_bevel(od_cap, width=0.025, segments=3)

    bpy.ops.wm.save_as_mainfile(filepath="valkyrie_x.blend")
    bpy.ops.export_scene.gltf(filepath="valkyrie_chassis.glb", export_format="GLB", export_yup=True, export_apply=True)
    print("Exported valkyrie_chassis.glb")


def build_turret():
    clear_scene()
    housing_mat = make_pbr_mat("TurretHousing", (0.10, 0.14, 0.22), metallic=0.90, roughness=0.22)
    accent_mat = make_pbr_mat("TurretAccent", (0.04, 0.06, 0.10), metallic=0.94, roughness=0.28)
    glow_mat = make_pbr_mat("TurretGlow", (0.0, 0.95, 1.0), metallic=0.1, roughness=0.12, emission=(0.0, 0.95, 1.0), emission_strength=4.0)

    body_sections = [
        [(-0.20, -0.18, -0.13), (0.20, -0.18, -0.13), (0.23, -0.18, 0.0), (0.16, -0.18, 0.16), (-0.16, -0.18, 0.16), (-0.23, -0.18, 0.0)],
        [(-0.18, 0.45, -0.12), (0.18, 0.45, -0.12), (0.21, 0.45, 0.0), (0.15, 0.45, 0.14), (-0.15, 0.45, 0.14), (-0.21, 0.45, 0.0)],
        [(-0.14, 0.98, -0.09), (0.14, 0.98, -0.09), (0.16, 0.98, 0.0), (0.12, 0.98, 0.10), (-0.12, 0.98, 0.10), (-0.16, 0.98, 0.0)],
    ]
    body = build_lofted_profile("TurretBody", body_sections, housing_mat)
    add_smooth_bevel(body, width=0.025, segments=3)

    for sx in (-0.088, 0.088):
        bpy.ops.mesh.primitive_cone_add(vertices=20, radius1=0.056, radius2=0.044, depth=1.18, location=(sx, 0.98, 0.0))
        barrel = bpy.context.active_object
        barrel.rotation_euler = (math.radians(-90), 0, 0)
        bpy.ops.object.transform_apply(rotation=True)
        for p in barrel.data.polygons:
            p.use_smooth = True
        barrel.data.materials.append(accent_mat)

        for ry in (0.72, 1.04, 1.32):
            bpy.ops.mesh.primitive_torus_add(major_segments=20, minor_segments=10, major_radius=0.056, minor_radius=0.011, location=(sx, ry, 0.0))
            ring = bpy.context.active_object
            ring.rotation_euler = (math.radians(90), 0, 0)
            bpy.ops.object.transform_apply(rotation=True)
            for p in ring.data.polygons:
                p.use_smooth = True
            ring.data.materials.append(glow_mat if ry > 1.2 else housing_mat)

    bpy.ops.export_scene.gltf(filepath="valkyrie_turret.glb", export_format="GLB", export_yup=True, export_apply=True)
    print("Exported valkyrie_turret.glb")


if __name__ == "__main__":
    build_chassis()
    build_turret()
    if "--render" in sys.argv:
        bpy.ops.wm.open_mainfile(filepath="valkyrie_x.blend")
        scene = bpy.context.scene
        scene.render.engine = "CYCLES"
        scene.cycles.device = "CPU"
        scene.cycles.samples = 16
        scene.render.resolution_x = 640
        scene.render.resolution_y = 360
        scene.render.filepath = "valkyrie_preview.png"
        bpy.ops.render.render(write_still=True)
