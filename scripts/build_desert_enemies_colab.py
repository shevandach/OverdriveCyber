# =====================================================================
# NEON OVERDRIVE: CYBER SWARM — ARC 3 (PADANG PASIR)
# Google Colab Blender Headless Generator -> 4 Musuh Padang Pasir:
#   1) desert_owl.glb       (Burung Hantu Padang Pasir)
#   2) desert_eagle.glb     (Elang Padang Pasir)
#   3) desert_meerkat.glb   (Meerkat Padang Pasir)
#   4) desert_scorpion.glb  (Boss Kalajengking Raksasa)
# ---------------------------------------------------------------------
# Cara pakai di Google Colab:
# 1. Cell 1 (install Blender + numpy):
#    !apt-get -qq update && apt-get -qq install -y blender python3-numpy
# 2. Upload file ini ke /content/ (sejajar sample_data).
# 3. Cell 2 (generate & download keempat GLB):
#    !blender --background --python /content/build_desert_enemies_colab.py
#    from google.colab import files
#    for f in ['desert_owl.glb','desert_eagle.glb','desert_meerkat.glb','desert_scorpion.glb']:
#        files.download('/content/' + f)
# 4. Taruh semua file ke folder project: public/models/
# =====================================================================

import bpy
import bmesh
import math
import os

OUT_DIR = "/content" if os.path.isdir("/content") else "."

# Coordinate convention (glTF export_yup=True):
#   Blender +X -> Three.js +X (right)
#   Blender +Z -> Three.js +Y (up)
#   Blender -Y -> Three.js +Z (FACING THE PLAYER CAMERA!)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, rgba, roughness=0.78, metallic=0.08, emissive=None, emissive_strength=0.0):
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


def finalize(obj, mat, bevel=0.0, smooth=True):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    if bevel > 0:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 2
        mod.limit_method = "ANGLE"
        mod.angle_limit = math.radians(32)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)
    if not obj.data.materials:
        obj.data.materials.append(mat)
    else:
        obj.data.materials[0] = mat
    for p in obj.data.polygons:
        p.use_smooth = smooth
    return obj


def add_sphere(name, scale, loc, rot=(0, 0, 0), segs=14, rings=10, mat=None):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=rings, radius=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finalize(obj, mat, smooth=True)


def add_box(name, size, loc, rot=(0, 0, 0), mat=None, bevel=0.015):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finalize(obj, mat, bevel=bevel, smooth=False)


def add_cone(name, r1, r2, depth, loc, rot=(0, 0, 0), verts=10, mat=None, smooth=True):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    return finalize(obj, mat, smooth=smooth)


def add_cyl(name, r, depth, loc, rot=(0, 0, 0), verts=12, mat=None, smooth=True):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    return finalize(obj, mat, smooth=smooth)


def export_glb(filename):
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    out = os.path.join(OUT_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=out,
        export_format="GLB",
        use_selection=False,
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
    )
    print(f"[OK] Exported {out} ({os.path.getsize(out) / 1024:.1f} KB)")


# =====================================================================
# 1. BURUNG HANTU PADANG PASIR (desert_owl.glb)
# =====================================================================
def build_desert_owl():
    reset_scene()
    m_sand = make_mat("OwlSand", (0.72, 0.56, 0.36, 1.0), roughness=0.86)
    m_brown = make_mat("OwlBrown", (0.34, 0.23, 0.14, 1.0), roughness=0.88)
    m_cream = make_mat("OwlCream", (0.90, 0.82, 0.68, 1.0), roughness=0.82)
    m_beak = make_mat("OwlBeak", (0.16, 0.13, 0.11, 1.0), roughness=0.45, metallic=0.25)
    m_eye = make_mat("OwlEye", (1.0, 0.68, 0.08, 1.0), roughness=0.18, emissive=(1.0, 0.62, 0.05, 1.0), emissive_strength=2.2)

    # Plump feathered torso & pale speckled breast
    add_sphere("Owl_Body", (0.52, 0.44, 0.68), (0, 0.05, 0), mat=m_sand)
    add_sphere("Owl_Breast", (0.40, 0.24, 0.52), (0, -0.26, -0.06), mat=m_cream)

    # Wide round owl head facing -Y (toward player!)
    add_sphere("Owl_Head", (0.46, 0.40, 0.38), (0, -0.18, 0.62), mat=m_sand)
    for sx in (-1, 1):
        # Heart-shaped facial disc
        add_sphere(f"Owl_Disc_{sx}", (0.22, 0.10, 0.23), (sx * 0.18, -0.49, 0.62), mat=m_cream)
        # Fierce glowing amber eyes
        add_sphere(f"Owl_Eye_{sx}", (0.10, 0.08, 0.10), (sx * 0.17, -0.56, 0.64), mat=m_eye)
        # Iconic pointed ear tufts
        add_cone(f"Owl_Tuft_{sx}", 0.11, 0.02, 0.32, (sx * 0.29, -0.16, 1.00), rot=(0.15, sx * 0.32, 0), mat=m_brown)
        # Tucked talons
        add_cone(f"Owl_Foot_{sx}", 0.09, 0.04, 0.24, (sx * 0.18, -0.14, -0.66), rot=(0.35, 0, 0), mat=m_beak)

    # Hooked sharp beak pointing toward player (-Y)
    add_cone("Owl_Beak", 0.08, 0.015, 0.22, (0, -0.62, 0.52), rot=(-1.25, 0, 0), mat=m_beak)

    # Dramatic layered wide soaring wings (Wing_L / Wing_R)
    for sx in (-1, 1):
        add_box(f"Owl_WingMain_{sx}", (0.95, 0.52, 0.10), (sx * 0.88, 0.06, 0.16), rot=(0.18, sx * -0.18, sx * 0.12), mat=m_brown, bevel=0.025)
        for f in range(5):
            ang = f * 0.08
            add_box(
                f"Owl_Feather_{sx}_{f}",
                (0.56, 0.17, 0.045),
                (sx * (1.28 + f * 0.06), 0.10 + f * 0.11, 0.12 - f * 0.04),
                rot=(0.15, sx * (-0.12 - f * 0.04), sx * (0.28 - ang)),
                mat=m_brown if f % 2 == 0 else m_sand,
                bevel=0.008,
            )

    # Broad fanned tail feathers
    for t in range(-2, 3):
        add_box(
            f"Owl_Tail_{t}",
            (0.18, 0.54, 0.045),
            (t * 0.12, 0.62, -0.26),
            rot=(-0.48, 0, t * -0.14),
            mat=m_brown if t % 2 == 0 else m_sand,
            bevel=0.008,
        )

    export_glb("desert_owl.glb")


# =====================================================================
# 2. ELANG PADANG PASIR (desert_eagle.glb)
# =====================================================================
def build_desert_eagle():
    reset_scene()
    m_bronze = make_mat("EagleBronze", (0.42, 0.25, 0.12, 1.0), roughness=0.72, metallic=0.12)
    m_dark = make_mat("EagleDark", (0.18, 0.11, 0.07, 1.0), roughness=0.78, metallic=0.10)
    m_gold = make_mat("EagleGold", (0.86, 0.64, 0.22, 1.0), roughness=0.38, metallic=0.30)
    m_eye = make_mat("EagleEye", (1.0, 0.78, 0.12, 1.0), roughness=0.15, emissive=(1.0, 0.70, 0.08, 1.0), emissive_strength=2.0)

    # Sleek streamlined raptor torso tilted slightly forward toward player (-Y)
    add_sphere("Eagle_Body", (0.46, 0.92, 0.42), (0, 0.0, 0.0), rot=(0.18, 0, 0), mat=m_bronze)
    add_sphere("Eagle_Chest", (0.40, 0.46, 0.36), (0, -0.45, 0.14), mat=m_gold)

    # Noble angular eagle head + prominent brow + hooked yellow beak
    add_sphere("Eagle_Head", (0.30, 0.40, 0.28), (0, -0.82, 0.34), mat=m_gold)
    add_cone("Eagle_Beak", 0.13, 0.018, 0.38, (0, -1.24, 0.24), rot=(-1.72, 0, 0), mat=m_gold)
    for sx in (-1, 1):
        add_box(f"Eagle_Brow_{sx}", (0.16, 0.24, 0.06), (sx * 0.16, -0.88, 0.49), rot=(0.15, sx * 0.25, 0), mat=m_dark, bevel=0.01)
        add_sphere(f"Eagle_Eye_{sx}", (0.068, 0.068, 0.068), (sx * 0.20, -0.96, 0.39), mat=m_eye)
        # Sharp raptor talons stretched forward
        add_cone(f"Eagle_Talon_{sx}", 0.10, 0.02, 0.34, (sx * 0.24, -0.45, -0.42), rot=(-0.85, 0, 0), mat=m_gold)

    # Huge sweeping desert eagle wings
    for sx in (-1, 1):
        add_box(f"Eagle_WingInner_{sx}", (1.15, 0.62, 0.11), (sx * 0.92, -0.05, 0.16), rot=(0.08, sx * -0.18, sx * -0.08), mat=m_bronze, bevel=0.025)
        add_box(f"Eagle_WingOuter_{sx}", (1.10, 0.46, 0.08), (sx * 1.88, 0.08, 0.36), rot=(0.06, sx * -0.26, sx * -0.22), mat=m_dark, bevel=0.018)
        for f in range(6):
            add_box(
                f"Eagle_Primary_{sx}_{f}",
                (0.68, 0.16, 0.04),
                (sx * (2.32 + f * 0.06), -0.10 + f * 0.16, 0.44 - f * 0.04),
                rot=(0.08, sx * -0.20, sx * (-0.34 + f * 0.08)),
                mat=m_dark,
                bevel=0.008,
            )

    # Broad wedge tail fan
    for t in range(-2, 3):
        add_box(
            f"Eagle_Tail_{t}",
            (0.20, 0.78, 0.045),
            (t * 0.14, 1.12, -0.10),
            rot=(0.12, 0, t * -0.16),
            mat=m_dark if abs(t) == 2 else m_bronze,
            bevel=0.008,
        )

    export_glb("desert_eagle.glb")


# =====================================================================
# 3. MEERKAT PADANG PASIR (desert_meerkat.glb)
# =====================================================================
def build_desert_meerkat():
    reset_scene()
    m_fur = make_mat("MeerkatFur", (0.78, 0.60, 0.38, 1.0), roughness=0.88)
    m_belly = make_mat("MeerkatBelly", (0.90, 0.80, 0.62, 1.0), roughness=0.86)
    m_mask = make_mat("MeerkatMask", (0.20, 0.14, 0.09, 1.0), roughness=0.84)
    m_scarf = make_mat("MeerkatScarf", (0.72, 0.22, 0.12, 1.0), roughness=0.78)
    m_eye = make_mat("MeerkatEye", (1.0, 0.72, 0.18, 1.0), roughness=0.18, emissive=(1.0, 0.58, 0.10, 1.0), emissive_strength=1.8)

    # Upright sentinel body + lighter belly
    add_sphere("MK_Torso", (0.42, 0.36, 0.86), (0, 0.0, 0.0), mat=m_fur)
    add_sphere("MK_Belly", (0.31, 0.22, 0.62), (0, -0.22, -0.05), mat=m_belly)
    # Desert raider scarf around neck
    add_cyl("MK_Scarf", 0.32, 0.18, (0, -0.02, 0.70), verts=14, mat=m_scarf)

    # Cute fierce meerkat head facing -Y (toward player!)
    add_sphere("MK_Head", (0.34, 0.34, 0.32), (0, -0.06, 0.98), mat=m_fur)
    add_cone("MK_Snout", 0.16, 0.05, 0.28, (0, -0.38, 0.92), rot=(-1.57, 0, 0), mat=m_belly)
    add_sphere("MK_Nose", (0.055, 0.05, 0.045), (0, -0.52, 0.94), mat=m_mask)

    for sx in (-1, 1):
        # Iconic dark meerkat eye patches + gleaming eyes
        add_sphere(f"MK_Mask_{sx}", (0.12, 0.08, 0.10), (sx * 0.14, -0.32, 1.02), mat=m_mask)
        add_sphere(f"MK_Eye_{sx}", (0.055, 0.055, 0.055), (sx * 0.15, -0.37, 1.03), mat=m_eye)
        # Small rounded dark ears
        add_sphere(f"MK_Ear_{sx}", (0.09, 0.06, 0.09), (sx * 0.32, 0.0, 1.06), mat=m_mask)
        # Raised combat arms with clawed paws
        add_cyl(f"MK_Arm_{sx}", 0.10, 0.56, (sx * 0.44, -0.28, 0.38), rot=(-0.85, sx * 0.24, 0), verts=10, mat=m_fur)
        add_sphere(f"MK_Paw_{sx}", (0.11, 0.12, 0.09), (sx * 0.48, -0.52, 0.24), mat=m_mask)
        # Hind legs standing sturdy
        add_cyl(f"MK_Leg_{sx}", 0.13, 0.54, (sx * 0.24, 0.02, -0.82), verts=10, mat=m_fur)
        add_box(f"MK_Foot_{sx}", (0.18, 0.34, 0.10), (sx * 0.24, -0.10, -1.08), mat=m_mask, bevel=0.02)

    # Long propped balancing tail behind (+Y)
    add_cone("MK_Tail", 0.12, 0.035, 1.05, (0, 0.62, -0.68), rot=(-0.88, 0, 0), mat=m_fur)

    export_glb("desert_meerkat.glb")


# =====================================================================
# 4. BOSS KALAJENGKING RAKSASA (desert_scorpion.glb)
# =====================================================================
def build_desert_scorpion():
    reset_scene()
    m_shell = make_mat("ScorpionShell", (0.28, 0.13, 0.06, 1.0), roughness=0.42, metallic=0.48)
    m_armor = make_mat("ScorpionArmor", (0.46, 0.23, 0.09, 1.0), roughness=0.38, metallic=0.58)
    m_dark = make_mat("ScorpionDark", (0.12, 0.06, 0.04, 1.0), roughness=0.50, metallic=0.42)
    m_core = make_mat("ScorpionCore", (1.0, 0.46, 0.06, 1.0), roughness=0.18, emissive=(1.0, 0.42, 0.04, 1.0), emissive_strength=3.2)

    # Massive armored cephalothorax & segmented abdomen
    add_sphere("SC_HeadPlate", (1.55, 1.35, 0.85), (0, -0.8, 0.85), mat=m_armor)
    for i in range(4):
        yy = 0.2 + i * 0.72
        sc = 1.48 - i * 0.16
        add_sphere(f"SC_BodySeg_{i}", (sc, 0.62, 0.72 - i * 0.06), (0, yy, 0.88 + i * 0.08), mat=m_shell if i % 2 == 0 else m_armor)

    # Glowing solar furnace weakpoint core right on front chest (faces player -Y!)
    add_sphere("SC_WeakCore", (0.68, 0.48, 0.56), (0, -1.92, 0.88), mat=m_core)
    for sx in (-1, 1):
        add_sphere(f"SC_Eye_{sx}", (0.18, 0.16, 0.16), (sx * 0.52, -1.85, 1.36), mat=m_core)
        # Sharp mandibles / chelicerae
        add_cone(f"SC_Fang_{sx}", 0.20, 0.04, 0.85, (sx * 0.42, -2.32, 0.65), rot=(-1.42, 0, sx * 0.28), mat=m_dark)

    # Twin colossal raised crusher pincers
    for sx in (-1, 1):
        add_cyl(f"SC_UpperArm_{sx}", 0.34, 1.65, (sx * 1.95, -1.35, 1.15), rot=(0.45, 0, sx * -0.78), verts=10, mat=m_armor)
        add_sphere(f"SC_Elbow_{sx}", (0.40, 0.40, 0.36), (sx * 2.55, -2.02, 1.42), mat=m_dark)
        add_sphere(f"SC_PincerBase_{sx}", (0.76, 1.18, 0.58), (sx * 2.25, -3.05, 1.48), rot=(0, 0, sx * 0.35), mat=m_armor)
        add_cone(f"SC_ClawTop_{sx}", 0.28, 0.04, 1.25, (sx * 1.95, -4.12, 1.72), rot=(-1.35, 0, sx * 0.42), mat=m_dark)
        add_cone(f"SC_ClawBot_{sx}", 0.22, 0.04, 1.05, (sx * 2.02, -4.02, 1.22), rot=(-1.62, 0, sx * 0.38), mat=m_shell)

    # Eight armored arachnid legs splayed solidly
    for sx in (-1, 1):
        for li, ly in enumerate((-0.75, 0.05, 0.85, 1.65)):
            ang_out = sx * (0.85 + li * 0.05)
            add_cyl(f"SC_Femur_{sx}_{li}", 0.16, 1.75, (sx * 1.92, ly, 0.96), rot=(0, sx * 1.12, (li - 1.5) * 0.14), verts=8, mat=m_shell)
            add_cone(f"SC_Tibia_{sx}_{li}", 0.14, 0.04, 1.68, (sx * 2.88, ly - 0.12, 0.18), rot=(0, ang_out * 0.22, 0), verts=8, mat=m_dark)

    # Towering 6-segment arched stinger tail curving menacingly forward over its back!
    tail_pts = [
        (0, 2.75, 1.25, 0.72),
        (0, 3.25, 2.15, 0.62),
        (0, 3.12, 3.22, 0.54),
        (0, 2.48, 4.18, 0.46),
        (0, 1.48, 4.72, 0.40),
        (0, 0.32, 4.65, 0.36),
    ]
    for i, (tx, ty, tz, rad) in enumerate(tail_pts):
        add_sphere(f"SC_TailSeg_{i}", (rad * 0.92, rad * 1.15, rad * 0.88), (tx, ty, tz), mat=m_armor if i % 2 == 0 else m_shell)
    # Glowing molten-amber venomous stinger bulb & curved barb pointing at player (-Y)!
    add_sphere("SC_StingerBulb", (0.58, 0.74, 0.54), (0, -0.38, 4.22), mat=m_core)
    add_cone("SC_StingerBarb", 0.24, 0.03, 1.38, (0, -1.28, 3.68), rot=(-2.12, 0, 0), mat=m_dark)

    export_glb("desert_scorpion.glb")


if __name__ == "__main__":
    build_desert_owl()
    build_desert_eagle()
    build_desert_meerkat()
    build_desert_scorpion()
    print("[DONE] All 4 Desert Arc enemy GLB models generated cleanly!")
