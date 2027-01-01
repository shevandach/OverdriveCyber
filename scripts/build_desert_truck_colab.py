# =====================================================================
# NEON OVERDRIVE: CYBER SWARM — ARC 3 (PADANG PASIR)
# Google Colab Blender Headless Generator ->
#   1) desert_truck_chassis.glb  (Armored 6x6 Desert Gun-Truck Cockpit & Hood)
#   2) desert_truck_turret.glb   (M2 Browning .50 Cal + Gun Shield + Ammo Belt)
# ---------------------------------------------------------------------
# Cara pakai di Google Colab:
# 1. Cell 1 (install Blender + numpy agar export GLB mulus tanpa error):
#    !apt-get -qq update && apt-get -qq install -y blender python3-numpy
# 2. Upload file ini ke folder /content/ di Colab (sejajar sample_data).
# 3. Cell 2 (jalankan Blender & auto-download kedua GLB):
#    !blender --background --python /content/build_desert_truck_colab.py
#    from google.colab import files
#    files.download('/content/desert_truck_chassis.glb')
#    files.download('/content/desert_truck_turret.glb')
# 4. Taruh kedua file hasil download ke folder project:
#    public/models/desert_truck_chassis.glb
#    public/models/desert_truck_turret.glb
# =====================================================================

import bpy
import bmesh
import math
import os
from mathutils import Vector, Matrix

# ---------------------------------------------------------------------
# Coordinate convention (glTF export_yup=True):
#   Blender +X  -> Three.js +X (right)
#   Blender +Z  -> Three.js +Y (up)
#   Blender +Y  -> Three.js -Z (forward down the desert road!)
# Camera in game sits at Three.js (0, 2.3, 0) looking down -Z.
# ---------------------------------------------------------------------

OUT_DIR = "/content" if os.path.isdir("/content") else "."


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, rgba, roughness=0.72, metallic=0.12, emissive=None, emissive_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emissive is not None and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = emissive
        bsdf.inputs["Emission Strength"].default_value = emissive_strength
    return mat


def finalize_obj(obj, mat, bevel_width=0.0, bevel_segments=2, smooth=False):
    # Ensure clean normals & closed topology before export
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()

    if bevel_width > 0.0:
        mod = obj.modifiers.new(name="Bevel", type="BEVEL")
        mod.width = bevel_width
        mod.segments = bevel_segments
        mod.limit_method = "ANGLE"
        mod.angle_limit = math.radians(32)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)

    if len(obj.data.materials) == 0:
        obj.data.materials.append(mat)
    else:
        obj.data.materials[0] = mat

    for poly in obj.data.polygons:
        poly.use_smooth = smooth
    return obj


def add_box(name, size, loc, rot=(0, 0, 0), mat=None, bevel=0.015, segs=2):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = (size[0], size[1], size[2])
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finalize_obj(obj, mat, bevel_width=bevel, bevel_segments=segs, smooth=False)


def add_cyl(name, radius, depth, loc, rot=(0, 0, 0), verts=16, mat=None, smooth=True):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    return finalize_obj(obj, mat, bevel_width=0.0, smooth=smooth)


def add_torus(name, major_r, minor_r, loc, rot=(0, 0, 0), mat=None):
    bpy.ops.mesh.primitive_torus_add(
        major_radius=major_r,
        minor_radius=minor_r,
        major_segments=18,
        minor_segments=10,
        location=loc,
        rotation=rot,
    )
    obj = bpy.context.active_object
    obj.name = name
    return finalize_obj(obj, mat, smooth=True)


def add_tapered_hull(name, sections, mat, bevel=0.025):
    """Build a solid, watertight armored hull by lofting closed rectangular cross-sections along +Y."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    rings = []
    for (y, half_w, z_bot, z_top, crown) in sections:
        v0 = bm.verts.new((-half_w, y, z_bot))
        v1 = bm.verts.new((half_w, y, z_bot))
        v2 = bm.verts.new((half_w * 0.92, y, z_top))
        v3 = bm.verts.new((0.0, y, z_top + crown))
        v4 = bm.verts.new((-half_w * 0.92, y, z_top))
        rings.append([v0, v1, v2, v3, v4])

    n = len(rings[0])
    for i in range(len(rings) - 1):
        r0 = rings[i]
        r1 = rings[i + 1]
        for k in range(n):
            kn = (k + 1) % n
            bm.faces.new([r0[k], r0[kn], r1[kn], r1[k]])

    # Close front & back caps cleanly (watertight manifold)
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return finalize_obj(obj, mat, bevel_width=bevel, bevel_segments=2, smooth=False)


def apply_all_transforms():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


def export_glb(filepath):
    apply_all_transforms()
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format="GLB",
        use_selection=False,
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
    )
    size_kb = os.path.getsize(filepath) / 1024.0
    print(f"[OK] Exported {filepath} ({size_kb:.1f} KB)")


# =====================================================================
# 1. BUILD DESERT GUN-TRUCK CHASSIS / COCKPIT HOOD
# =====================================================================
def build_chassis():
    reset_scene()

    mat_tan = make_mat("TruckDesertTan", (0.60, 0.50, 0.36, 1.0), roughness=0.78, metallic=0.14)
    mat_camo = make_mat("TruckCamoOlive", (0.31, 0.30, 0.22, 1.0), roughness=0.84, metallic=0.10)
    mat_steel = make_mat("TruckGunmetal", (0.17, 0.16, 0.15, 1.0), roughness=0.48, metallic=0.82)
    mat_dark = make_mat("TruckCarbon", (0.09, 0.09, 0.09, 1.0), roughness=0.62, metallic=0.45)
    mat_rubber = make_mat("TruckRubber", (0.07, 0.06, 0.06, 1.0), roughness=0.92, metallic=0.02)
    mat_glass = make_mat("TruckWireGlass", (0.16, 0.22, 0.24, 1.0), roughness=0.18, metallic=0.65)
    mat_overdrive = make_mat(
        "OverdriveButton",
        (0.95, 0.14, 0.16, 1.0),
        roughness=0.22,
        metallic=0.1,
        emissive=(1.0, 0.12, 0.14, 1.0),
        emissive_strength=2.2,
    )
    mat_gauge = make_mat(
        "TruckGaugeAmber",
        (0.95, 0.65, 0.18, 1.0),
        roughness=0.35,
        metallic=0.1,
        emissive=(1.0, 0.58, 0.12, 1.0),
        emissive_strength=1.1,
    )

    # --- A. Main armored engine hood (lofted solid matching photo slope) ---
    add_tapered_hull(
        "Hood_Main",
        sections=[
            (0.60, 1.12, 0.72, 1.24, 0.08),
            (1.55, 1.10, 0.72, 1.22, 0.08),
            (2.85, 1.02, 0.72, 1.16, 0.07),
            (3.72, 0.94, 0.72, 1.09, 0.05),
        ],
        mat=mat_tan,
        bevel=0.032,
    )

    # Subtle olive camo armor patch panels on hood top
    add_box("Hood_Camo_Patch_L", (0.58, 0.92, 0.028), (-0.42, 2.25, 1.22), rot=(-0.035, 0, 0.09), mat=mat_camo, bevel=0.008)
    add_box("Hood_Camo_Patch_R", (0.64, 0.85, 0.028), (0.38, 1.68, 1.26), rot=(-0.035, 0, -0.07), mat=mat_camo, bevel=0.008)

    # Central raised engine ridge + twin hood latches + front grab handle
    add_box("Hood_Center_Ridge", (0.34, 2.75, 0.09), (0.0, 2.15, 1.26), rot=(-0.035, 0, 0), mat=mat_tan, bevel=0.022)
    add_box("Hood_Vent_L", (0.32, 0.52, 0.04), (-0.48, 3.02, 1.17), rot=(-0.035, 0, 0), mat=mat_dark, bevel=0.008)
    add_box("Hood_Vent_R", (0.32, 0.52, 0.04), (0.48, 3.02, 1.17), rot=(-0.035, 0, 0), mat=mat_dark, bevel=0.008)
    for sx in (-1, 1):
        add_box(f"Hood_Latch_{sx}", (0.11, 0.22, 0.045), (sx * 0.86, 3.12, 1.15), mat=mat_steel, bevel=0.008)
        # Rivet strip along hood edge
        for ry in (1.15, 1.65, 2.15, 2.65, 3.15):
            add_cyl(f"Rivet_{sx}_{ry:.2f}", 0.022, 0.03, (sx * 0.96, ry, 1.18), verts=8, mat=mat_steel)

    # U-shaped tow handle loop on hood nose
    add_cyl("Hood_Handle_Top", 0.022, 0.42, (0.0, 3.45, 1.18), rot=(0, math.pi / 2, 0), verts=10, mat=mat_steel)
    for sx in (-1, 1):
        add_cyl(f"Hood_Handle_Leg_{sx}", 0.022, 0.14, (sx * 0.20, 3.45, 1.12), verts=10, mat=mat_steel)

    # --- B. Heavy Front Grille, Bumper, Winch & Bullbar (seen over nose tip) ---
    add_box("Front_Grille_Frame", (1.84, 0.16, 0.44), (0.0, 3.74, 0.92), mat=mat_dark, bevel=0.015)
    for zi in range(5):
        add_box(f"Grille_Slat_{zi}", (1.68, 0.05, 0.032), (0.0, 3.82, 0.76 + zi * 0.075), mat=mat_steel, bevel=0.005)

    add_box("Front_Bumper", (3.62, 0.36, 0.34), (0.0, 3.92, 0.74), mat=mat_tan, bevel=0.025)
    add_box("Front_Winch_Drum", (0.64, 0.24, 0.22), (0.0, 3.86, 0.92), mat=mat_dark, bevel=0.01)
    for sx in (-1, 1):
        add_torus(f"Tow_Shackle_{sx}", 0.075, 0.022, (sx * 0.56, 4.10, 0.72), rot=(0, math.pi / 2, 0), mat=mat_steel)

    # Tubular steel bullbar frame rising above bumper edges
    bar_r = 0.042
    add_cyl("Bullbar_Top", bar_r, 3.16, (0.0, 4.02, 1.24), rot=(0, math.pi / 2, 0), verts=14, mat=mat_steel)
    add_cyl("Bullbar_Mid", bar_r * 0.85, 3.16, (0.0, 4.02, 1.00), rot=(0, math.pi / 2, 0), verts=14, mat=mat_steel)
    for bx in (-1.56, -0.78, 0.78, 1.56):
        add_cyl(f"Bullbar_Post_{bx:.2f}", bar_r, 0.62, (bx, 4.02, 0.95), verts=12, mat=mat_steel)

    # --- C. Wide Armored Front Fenders & Pedestal Gun Mounts ---
    for sx in (-1, 1):
        side = "L" if sx < 0 else "R"
        add_tapered_hull(
            f"Fender_{side}",
            sections=[
                (0.75, 0.54, 0.68, 1.12, 0.02),
                (1.85, 0.58, 0.68, 1.14, 0.02),
                (3.05, 0.56, 0.68, 1.10, 0.02),
                (3.68, 0.48, 0.68, 1.00, 0.02),
            ],
            mat=mat_tan if sx < 0 else mat_camo,
            bevel=0.022,
        ).location.x = sx * 1.48

        # Recessed headlight housing on outer fender corner
        add_box(f"Headlight_{side}", (0.34, 0.14, 0.22), (sx * 1.48, 3.74, 0.92), mat=mat_dark, bevel=0.01)

        # Rugged pedestal mount right under turret pivot (Three.js gun at x=+-1.35, y=1.28, z=-1.72 -> Blender (+-1.35, 1.72, 1.28))
        add_box(f"Turret_Mount_Base_{side}", (0.42, 0.42, 0.09), (sx * 1.35, 1.72, 1.10), mat=mat_steel, bevel=0.01)
        add_cyl(f"Turret_Mount_Post_{side}", 0.08, 0.26, (sx * 1.35, 1.72, 1.22), verts=12, mat=mat_steel)

    # --- D. Iconic Snorkel Intake Pipe on Driver-Left Pillar ---
    add_cyl("Snorkel_Pipe", 0.072, 1.32, (-1.22, 1.18, 1.82), rot=(0.24, 0.14, 0), verts=14, mat=mat_dark)
    add_box("Snorkel_Head", (0.20, 0.24, 0.16), (-1.32, 1.34, 2.46), rot=(0.05, 0, 0), mat=mat_dark, bevel=0.018)

    # --- E. Armored Windshield A-Pillars & Upper Brow (OPEN center so gameplay view is 100% clear!) ---
    for sx in (-1, 1):
        side = "L" if sx < 0 else "R"
        add_box(f"A_Pillar_{side}", (0.16, 0.18, 1.68), (sx * 2.12, 0.72, 1.98), rot=(0.18, sx * -0.14, 0), mat=mat_tan, bevel=0.018)
        # Side mirror arm on outer pillar
        add_box(f"Side_Mirror_{side}", (0.14, 0.09, 0.48), (sx * 2.34, 0.86, 2.02), mat=mat_dark, bevel=0.012)
        # Small corner armored wire-grid frame edge (pure silhouette framing)
        add_box(f"Corner_Grate_Bar_{side}", (0.025, 0.025, 1.35), (sx * 1.96, 0.74, 1.96), rot=(0.18, sx * -0.14, 0), mat=mat_steel, bevel=0.004)

    # --- F. Armored Tactical Dashboard & Red Overdrive Button ---
    add_tapered_hull(
        "Dashboard_Main",
        sections=[
            (0.05, 2.18, 0.72, 1.24, 0.02),
            (0.76, 2.06, 0.72, 1.26, 0.04),
        ],
        mat=mat_dark,
        bevel=0.024,
    )
    add_box("Dash_Trim_Lip", (4.05, 0.10, 0.05), (0.0, 0.78, 1.28), mat=mat_tan, bevel=0.008)

    # Subtle glowing amber instrument pods on left & right dash
    for gx in (-0.82, -0.48, 0.48, 0.82):
        add_box(f"Dash_Gauge_{gx:.2f}", (0.24, 0.06, 0.11), (gx, 0.56, 1.28), rot=(0.55, 0, 0), mat=mat_gauge, bevel=0.006)

    # Physical raised Overdrive switch housing + red button in center console
    add_cyl("Overdrive_Bezel", 0.24, 0.10, (0.0, 0.72, 1.28), verts=20, mat=mat_steel)
    add_cyl("Overdrive_Cap", 0.17, 0.12, (0.0, 0.72, 1.33), verts=20, mat=mat_overdrive)

    # Heavy rubber grip handle bar on passenger side of dashboard
    add_cyl("Dash_Grab_Bar", 0.026, 0.62, (1.38, 0.64, 1.32), rot=(0, math.pi / 2, 0), verts=10, mat=mat_rubber)

    out_path = os.path.join(OUT_DIR, "desert_truck_chassis.glb")
    export_glb(out_path)


# =====================================================================
# 2. BUILD M2 BROWNING .50 CAL TURRET + GUN SHIELD + AMMO BELT
# =====================================================================
def build_turret():
    reset_scene()

    mat_gun = make_mat("GunmetalBarrel", (0.14, 0.14, 0.13, 1.0), roughness=0.40, metallic=0.88)
    mat_shield = make_mat("ShieldArmorTan", (0.58, 0.48, 0.34, 1.0), roughness=0.76, metallic=0.22)
    mat_olive = make_mat("AmmoBoxOlive", (0.24, 0.27, 0.17, 1.0), roughness=0.84, metallic=0.14)
    mat_brass = make_mat("BrassAmmo", (0.86, 0.64, 0.22, 1.0), roughness=0.26, metallic=0.92)
    mat_copper = make_mat("CopperTip", (0.72, 0.36, 0.16, 1.0), roughness=0.30, metallic=0.88)
    mat_grip = make_mat("GripDark", (0.08, 0.07, 0.07, 1.0), roughness=0.88, metallic=0.05)

    # Boxy M2 Browning receiver (pivot at 0,0,0; barrel points along +Y -> Three.js -Z!)
    add_box("M2_Receiver", (0.18, 0.66, 0.20), (0.0, 0.05, 0.0), mat=mat_gun, bevel=0.012)
    add_box("M2_Top_Cover", (0.15, 0.46, 0.05), (0.0, 0.06, 0.115), mat=mat_gun, bevel=0.008)
    add_box("M2_Feed_Tray", (0.22, 0.24, 0.08), (0.0, 0.10, 0.06), mat=mat_gun, bevel=0.008)

    # Heavy perforated cooling shroud around barrel base
    add_cyl("M2_Cooling_Jacket", 0.072, 0.48, (0.0, 0.58, 0.02), rot=(math.pi / 2, 0, 0), verts=16, mat=mat_gun)
    for idx, oy in enumerate((0.46, 0.56, 0.66, 0.75)):
        add_torus(f"M2_Jacket_Ring_{idx}", 0.074, 0.010, (0.0, oy, 0.02), rot=(math.pi / 2, 0, 0), mat=mat_grip)

    # Long heavy tapered .50 cal barrel + muzzle flash hider
    add_cyl("M2_Barrel", 0.036, 1.24, (0.0, 1.02, 0.02), rot=(math.pi / 2, 0, 0), verts=14, mat=mat_gun)
    add_cyl("M2_Muzzle_Brake", 0.048, 0.12, (0.0, 1.62, 0.02), rot=(math.pi / 2, 0, 0), verts=12, mat=mat_gun)

    # Rear spade grips & butterfly trigger plate
    add_box("M2_Rear_Plate", (0.20, 0.05, 0.18), (0.0, -0.30, 0.0), mat=mat_gun, bevel=0.008)
    for sx in (-1, 1):
        add_cyl(f"M2_Spade_Grip_{sx}", 0.024, 0.20, (sx * 0.13, -0.35, -0.02), verts=10, mat=mat_grip)

    # Twin-wing armored gun shield matching reference photo (angled left/right plates with central sight gap)
    for sx in (-1, 1):
        side = "L" if sx < 0 else "R"
        add_box(
            f"Shield_Plate_{side}",
            (0.28, 0.038, 0.56),
            (sx * 0.24, 0.34, 0.06),
            rot=(0.0, 0.0, sx * -0.16),
            mat=mat_shield,
            bevel=0.010,
        )
    add_box("Shield_Lower_Bridge", (0.56, 0.040, 0.16), (0.0, 0.35, -0.14), mat=mat_shield, bevel=0.008)

    # Olive-drab .50 cal ammo can mounted on side
    add_box("Ammo_Can", (0.18, 0.32, 0.24), (0.29, 0.04, -0.06), mat=mat_olive, bevel=0.010)
    add_box("Ammo_Can_Latch", (0.20, 0.34, 0.035), (0.29, 0.04, 0.065), mat=mat_gun, bevel=0.005)

    # Curved dangling belt of gleaming brass .50 BMG cartridges
    for i in range(9):
        t = i / 8.0
        bx = 0.09 + t * 0.20
        by = 0.08 + math.sin(t * math.pi) * 0.04
        bz = 0.09 - t * 0.16 - math.sin(t * math.pi) * 0.05
        add_cyl(f"Shell_Brass_{i}", 0.016, 0.11, (bx, by, bz), rot=(math.pi / 2, 0, 0.12), verts=8, mat=mat_brass)
        add_cyl(f"Shell_Tip_{i}", 0.012, 0.04, (bx, by + 0.068, bz), rot=(math.pi / 2, 0, 0.12), verts=8, mat=mat_copper)

    out_path = os.path.join(OUT_DIR, "desert_truck_turret.glb")
    export_glb(out_path)


if __name__ == "__main__":
    build_chassis()
    build_turret()
    print("[DONE] Both Desert Gun-Truck GLB models generated cleanly!")
