# =====================================================================
# NEON OVERDRIVE: CYBER SWARM — ARC 3 (PADANG PASIR)
# Google Colab Blender Headless Generator -> desert_truck_full.glb
# Full 6x6 Armored Desert Gun-Truck (untuk cutscene top-down/chase!)
# ---------------------------------------------------------------------
# Cara pakai di Google Colab:
# 1. Cell 1 (install Blender + numpy):
#    !apt-get -qq update && apt-get -qq install -y blender python3-numpy
# 2. Upload file ini ke /content/ (sejajar sample_data).
# 3. Cell 2 (jalankan Blender & auto-download):
#    !blender --background --python /content/build_desert_truck_full_colab.py
#    from google.colab import files
#    files.download('/content/desert_truck_full.glb')
# 4. Taruh file ke folder project:
#    public/models/desert_truck_full.glb
# =====================================================================

import bpy
import bmesh
import math
import os

OUT_DIR = "/content" if os.path.isdir("/content") else "."

# Coordinate convention (glTF export_yup=True):
#   Blender +X -> Three.js +X (right)
#   Blender +Z -> Three.js +Y (up, wheels sit cleanly on z = 0!)
#   Blender +Y -> Three.js -Z (forward down the desert track!)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, rgba, roughness=0.78, metallic=0.14):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    return mat


def finalize_obj(obj, mat, bevel_width=0.0, bevel_segments=2, smooth=False):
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


def add_box(name, size, loc, rot=(0, 0, 0), mat=None, bevel=0.018, segs=2):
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
    return finalize_obj(obj, mat, smooth=smooth)


def add_torus(name, major_r, minor_r, loc, rot=(0, 0, 0), mat=None):
    bpy.ops.mesh.primitive_torus_add(
        major_radius=major_r,
        minor_radius=minor_r,
        major_segments=20,
        minor_segments=10,
        location=loc,
        rotation=rot,
    )
    obj = bpy.context.active_object
    obj.name = name
    return finalize_obj(obj, mat, smooth=True)


def add_wheel(name, x, y, radius=0.62, width=0.46, mat_tire=None, mat_rim=None, mat_hub=None):
    # Main heavy tire cylinder (sits exactly on ground z = 0)
    add_cyl(f"{name}_Tire", radius, width, (x, y, radius), rot=(0, math.pi / 2, 0), verts=22, mat=mat_tire)
    # Chunky off-road tread lugs around perimeter
    lug_count = 14
    for i in range(lug_count):
        ang = (i / lug_count) * math.pi * 2.0
        ly = y + math.cos(ang) * (radius - 0.01)
        lz = radius + math.sin(ang) * (radius - 0.01)
        add_box(
            f"{name}_Lug_{i}",
            (width * 0.94, 0.14, 0.07),
            (x, ly, lz),
            rot=(-ang + math.pi / 2, 0, 0),
            mat=mat_tire,
            bevel=0.01,
            segs=1,
        )
    # Deep steel wheel rim & bolted hub
    add_cyl(f"{name}_Rim", radius * 0.56, width + 0.03, (x, y, radius), rot=(0, math.pi / 2, 0), verts=16, mat=mat_rim)
    add_cyl(f"{name}_Hub", radius * 0.24, width + 0.09, (x, y, radius), rot=(0, math.pi / 2, 0), verts=10, mat=mat_hub)


def add_m2_gun(side_label, x, y, z, mat_gun, mat_shield, mat_olive, mat_brass):
    sx = -1 if side_label == "L" else 1
    # Pedestal mount on front fender
    add_box(f"GunBase_{side_label}", (0.34, 0.34, 0.10), (x, y, z - 0.28), mat=mat_gun, bevel=0.01)
    add_cyl(f"GunPost_{side_label}", 0.07, 0.30, (x, y, z - 0.12), verts=10, mat=mat_gun)
    # Receiver + heavy barrel pointing forward (+Y -> Three.js -Z)
    add_box(f"GunRecv_{side_label}", (0.16, 0.58, 0.18), (x, y + 0.05, z + 0.06), mat=mat_gun, bevel=0.012)
    add_cyl(f"GunShroud_{side_label}", 0.065, 0.44, (x, y + 0.50, z + 0.08), rot=(math.pi / 2, 0, 0), verts=12, mat=mat_gun)
    add_cyl(f"GunBarrel_{side_label}", 0.032, 1.15, (x, y + 0.92, z + 0.08), rot=(math.pi / 2, 0, 0), verts=12, mat=mat_gun)
    # Twin-plate armored gun shield
    for psx in (-1, 1):
        add_box(
            f"GunShield_{side_label}_{psx}",
            (0.24, 0.035, 0.48),
            (x + psx * 0.21, y + 0.32, z + 0.12),
            rot=(0, 0, psx * -0.14),
            mat=mat_shield,
            bevel=0.008,
        )
    # Ammo box & dangling brass cartridge belt
    add_box(f"AmmoBox_{side_label}", (0.16, 0.28, 0.22), (x + sx * 0.26, y + 0.04, z + 0.0), mat=mat_olive, bevel=0.008)
    for i in range(6):
        t = i / 5.0
        add_cyl(
            f"Belt_{side_label}_{i}",
            0.016,
            0.11,
            (x + sx * (0.08 + t * 0.17), y + 0.08, z + 0.12 - t * 0.14),
            rot=(math.pi / 2, 0, 0),
            verts=8,
            mat=mat_brass,
        )


def build_full_truck():
    reset_scene()

    mat_tan = make_mat("TruckDesertTan", (0.60, 0.50, 0.36, 1.0), roughness=0.78, metallic=0.14)
    mat_camo = make_mat("TruckCamoOlive", (0.31, 0.30, 0.22, 1.0), roughness=0.84, metallic=0.10)
    mat_steel = make_mat("TruckGunmetal", (0.17, 0.16, 0.15, 1.0), roughness=0.46, metallic=0.84)
    mat_dark = make_mat("TruckCarbon", (0.09, 0.09, 0.09, 1.0), roughness=0.62, metallic=0.45)
    mat_rubber = make_mat("TruckRubber", (0.07, 0.06, 0.06, 1.0), roughness=0.94, metallic=0.02)
    mat_rim = make_mat("TruckRimTan", (0.48, 0.39, 0.28, 1.0), roughness=0.68, metallic=0.35)
    mat_glass = make_mat("TruckGlass", (0.14, 0.20, 0.22, 1.0), roughness=0.18, metallic=0.68)
    mat_olive = make_mat("TruckCargoOlive", (0.24, 0.26, 0.17, 1.0), roughness=0.86, metallic=0.12)
    mat_brass = make_mat("BrassAmmo", (0.86, 0.64, 0.22, 1.0), roughness=0.28, metallic=0.90)

    # --- 1. Heavy Chassis Frame Rails & Axles ---
    for sx in (-1, 1):
        add_box(f"Frame_Rail_{sx}", (0.22, 6.60, 0.28), (sx * 0.62, 0.0, 0.88), mat=mat_dark, bevel=0.015)
    for ay in (2.15, -1.05, -2.55):
        add_cyl(f"Axle_{ay:.2f}", 0.10, 2.30, (0.0, ay, 0.62), rot=(0, math.pi / 2, 0), verts=10, mat=mat_dark)
    add_box("Fuel_Tank_L", (0.58, 1.15, 0.56), (-1.18, -0.05, 0.92), mat=mat_steel, bevel=0.04)
    add_box("Fuel_Tank_R", (0.58, 1.15, 0.56), (1.18, -0.05, 0.92), mat=mat_steel, bevel=0.04)

    # --- 2. Six Massive Off-Road 6x6 Wheels ---
    for sx in (-1, 1):
        side = "L" if sx < 0 else "R"
        add_wheel(f"Wheel_F_{side}", sx * 1.24, 2.15, radius=0.62, width=0.46, mat_tire=mat_rubber, mat_rim=mat_rim, mat_hub=mat_steel)
        add_wheel(f"Wheel_M_{side}", sx * 1.24, -1.05, radius=0.62, width=0.46, mat_tire=mat_rubber, mat_rim=mat_rim, mat_hub=mat_steel)
        add_wheel(f"Wheel_R_{side}", sx * 1.24, -2.55, radius=0.62, width=0.46, mat_tire=mat_rubber, mat_rim=mat_rim, mat_hub=mat_steel)

    # --- 3. Armored Engine Hood, Bullbar & Winch ---
    add_box("Hood_Main", (1.76, 1.85, 0.78), (0.0, 2.35, 1.56), rot=(-0.05, 0, 0), mat=mat_tan, bevel=0.045)
    add_box("Hood_Bulge", (0.64, 1.62, 0.16), (0.0, 2.30, 1.97), rot=(-0.05, 0, 0), mat=mat_camo, bevel=0.03)
    add_box("Hood_Camo_L", (0.52, 0.92, 0.04), (-0.48, 2.55, 1.96), rot=(-0.05, 0, 0.12), mat=mat_camo, bevel=0.01)

    add_box("Grille_Box", (1.58, 0.16, 0.62), (0.0, 3.26, 1.50), mat=mat_dark, bevel=0.02)
    for zi in range(5):
        add_box(f"Grille_Slat_{zi}", (1.46, 0.05, 0.04), (0.0, 3.34, 1.26 + zi * 0.11), mat=mat_steel, bevel=0.006)

    # Heavy bumper + winch + tubular steel bullbar
    add_box("Bumper_Front", (2.68, 0.42, 0.40), (0.0, 3.44, 1.12), mat=mat_tan, bevel=0.03)
    add_box("Winch_Drum", (0.58, 0.24, 0.22), (0.0, 3.40, 1.32), mat=mat_dark, bevel=0.01)
    add_cyl("Bullbar_Top", 0.048, 2.48, (0.0, 3.56, 1.78), rot=(0, math.pi / 2, 0), verts=12, mat=mat_steel)
    add_cyl("Bullbar_Mid", 0.042, 2.48, (0.0, 3.56, 1.46), rot=(0, math.pi / 2, 0), verts=12, mat=mat_steel)
    for bx in (-1.22, -0.58, 0.58, 1.22):
        add_cyl(f"Bullbar_Post_{bx:.2f}", 0.046, 0.72, (bx, 3.56, 1.46), verts=10, mat=mat_steel)

    # Wide armored front fenders + headlights
    for sx in (-1, 1):
        side = "L" if sx < 0 else "R"
        add_box(f"Fender_{side}", (0.64, 1.75, 0.18), (sx * 1.16, 2.22, 1.34), mat=mat_tan if sx < 0 else mat_camo, bevel=0.03)
        add_box(f"Fender_Flap_{side}", (0.62, 0.18, 0.46), (sx * 1.16, 3.04, 1.18), mat=mat_tan, bevel=0.02)
        add_box(f"Headlight_{side}", (0.28, 0.12, 0.18), (sx * 1.14, 3.16, 1.24), mat=mat_dark, bevel=0.01)

    # --- 4. Armored Crew Cab, Split Windshields, Mesh Grates & Snorkel ---
    add_box("Cab_Lower", (2.38, 1.82, 0.96), (0.0, 0.62, 1.54), mat=mat_tan, bevel=0.04)
    add_box("Cab_Upper", (2.28, 1.66, 0.86), (0.0, 0.46, 2.34), rot=(0.06, 0, 0), mat=mat_camo, bevel=0.04)
    add_box("Cab_Roof", (2.30, 1.76, 0.14), (0.0, 0.40, 2.78), mat=mat_tan, bevel=0.025)

    # Twin armored windshields + protective vertical mesh bars
    for sx in (-1, 1):
        side = "L" if sx < 0 else "R"
        add_box(f"Windshield_{side}", (0.86, 0.08, 0.56), (sx * 0.52, 1.32, 2.30), rot=(0.24, 0, 0), mat=mat_glass, bevel=0.01)
        for bi in (-0.28, -0.09, 0.09, 0.28):
            add_cyl(f"Grate_{side}_{bi:.2f}", 0.010, 0.56, (sx * 0.52 + bi, 1.37, 2.31), rot=(0.24, 0, 0), verts=6, mat=mat_dark)
        # Side mirrors
        add_box(f"Mirror_{side}", (0.12, 0.09, 0.44), (sx * 1.36, 1.18, 2.24), mat=mat_dark, bevel=0.012)

    # Snorkel on driver-left A-pillar
    add_cyl("Snorkel_Pipe", 0.072, 1.18, (-1.24, 1.32, 2.24), rot=(0.22, 0.08, 0), verts=12, mat=mat_dark)
    add_box("Snorkel_Top", (0.20, 0.22, 0.15), (-1.28, 1.44, 2.84), mat=mat_dark, bevel=0.015)

    # --- 5. Dual Fender-Mounted M2 Browning .50 Cal Turrets ---
    add_m2_gun("L", -1.12, 2.32, 1.72, mat_steel, mat_tan, mat_olive, mat_brass)
    add_m2_gun("R", 1.12, 2.32, 1.72, mat_steel, mat_tan, mat_olive, mat_brass)

    # --- 6. Heavy Rear Cargo Bed, Roll-Cage, Jerry Cans, Spare Tires & Antennas ---
    add_box("Bed_Floor", (2.52, 3.18, 0.18), (0.0, -1.96, 1.34), mat=mat_olive, bevel=0.025)
    for sx in (-1, 1):
        side = "L" if sx < 0 else "R"
        add_box(f"Bed_Side_{side}", (0.14, 3.18, 0.72), (sx * 1.20, -1.96, 1.76), mat=mat_tan if sx > 0 else mat_camo, bevel=0.02)
        # External sand recovery ladder
        add_box(f"Sand_Ladder_{side}", (0.06, 1.48, 0.34), (sx * 1.30, -1.85, 1.72), mat=mat_steel, bevel=0.008)
    add_box("Bed_Tailgate", (2.52, 0.14, 0.72), (0.0, -3.48, 1.76), mat=mat_tan, bevel=0.02)
    add_box("Bed_Front_Wall", (2.52, 0.16, 1.36), (0.0, -0.44, 2.08), mat=mat_olive, bevel=0.02)

    # Tubular steel roll-cage arching above rear cargo bed
    for sx in (-1, 1):
        add_cyl(f"Cage_Top_{sx}", 0.055, 2.95, (sx * 1.12, -1.92, 2.68), rot=(math.pi / 2, 0, 0), verts=10, mat=mat_dark)
        add_cyl(f"Cage_Front_{sx}", 0.055, 0.98, (sx * 1.12, -0.48, 2.24), verts=10, mat=mat_dark)
        add_cyl(f"Cage_Rear_{sx}", 0.055, 1.06, (sx * 1.12, -3.12, 2.22), rot=(0.24, 0, 0), verts=10, mat=mat_dark)
        add_cyl(f"Cage_Diag_{sx}", 0.048, 1.28, (sx * 1.12, -2.55, 2.26), rot=(-0.62, 0, 0), verts=10, mat=mat_dark)
    for cy in (-0.52, -1.85, -2.95):
        add_cyl(f"Cage_Cross_{cy:.2f}", 0.050, 2.24, (0.0, cy, 2.68), rot=(0, math.pi / 2, 0), verts=10, mat=mat_dark)

    # Jerry cans, olive ammo crates & roof boxes
    for ji in range(4):
        add_box(f"JerryCan_{ji}", (0.20, 0.34, 0.48), (-0.86, -0.82 - ji * 0.38, 1.72), mat=mat_olive, bevel=0.015)
    add_box("Cargo_Crate_A", (0.86, 0.68, 0.52), (0.58, -1.08, 1.74), mat=mat_olive, bevel=0.02)
    add_box("Cargo_Crate_B", (0.64, 0.52, 0.38), (0.05, 0.12, 2.98), mat=mat_olive, bevel=0.015)
    add_box("Cargo_Crate_C", (0.48, 0.42, 0.32), (-0.58, 0.14, 2.95), mat=mat_steel, bevel=0.012)

    # Two massive spare knobby tires lying in the rear bed (iconic silhouette from above!)
    add_cyl("Spare_Tire_1", 0.58, 0.42, (0.42, -2.62, 1.88), rot=(0.25, 0.12, 0), verts=20, mat=mat_rubber)
    add_cyl("Spare_Rim_1", 0.30, 0.46, (0.42, -2.62, 1.88), rot=(0.25, 0.12, 0), verts=12, mat=mat_rim)
    add_cyl("Spare_Tire_2", 0.56, 0.40, (-0.52, -2.86, 1.78), rot=(0.45, -0.18, 0), verts=20, mat=mat_rubber)
    add_cyl("Spare_Rim_2", 0.28, 0.44, (-0.52, -2.86, 1.78), rot=(0.45, -0.18, 0), verts=12, mat=mat_rim)

    # Dual angled whip radio antennas
    add_cyl("Antenna_L", 0.012, 1.55, (-0.82, 0.18, 3.45), rot=(0.35, -0.18, 0), verts=6, mat=mat_dark)
    add_cyl("Antenna_R", 0.012, 1.48, (0.86, -0.45, 3.40), rot=(-0.28, 0.22, 0), verts=6, mat=mat_dark)

    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    out_path = os.path.join(OUT_DIR, "desert_truck_full.glb")
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        use_selection=False,
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
    )
    print(f"[OK] Exported {out_path} ({os.path.getsize(out_path) / 1024:.1f} KB)")


if __name__ == "__main__":
    build_full_truck()
