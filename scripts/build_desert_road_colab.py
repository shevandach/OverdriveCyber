# =====================================================================
# NEON OVERDRIVE: CYBER SWARM — ARC 3 (PADANG PASIR)
# Google Colab Blender Headless Generator -> desert_road.glb
# ---------------------------------------------------------------------
# Cara pakai di Google Colab:
# 1. Buat cell baru, salin & jalankan isi script ini (atau install blender dulu di cell atas):
#    !apt-get -qq update && apt-get -qq install -y blender
# 2. Jalankan file ini:
#    !blender --background --python build_desert_road_colab.py
# 3. File 'desert_road.glb' akan otomatis ter-download.
# 4. Taruh 'desert_road.glb' ke folder:  public/models/desert_road.glb
# =====================================================================

import bpy
import math
import random
from mathutils import Vector, Euler

random.seed(2089)

# Reset scene
bpy.ops.wm.read_factory_settings(use_empty=True)

# Helper: Matte PBR Principled BSDF material (no neon glow)
def make_mat(name, rgba, roughness=0.88, metallic=0.05):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    return mat

mat_sand = make_mat("DesertSand", (0.76, 0.56, 0.34, 1.0), roughness=0.94, metallic=0.0)
mat_road = make_mat("DustyRoad", (0.42, 0.30, 0.20, 1.0), roughness=0.88, metallic=0.04)
mat_rock = make_mat("SandstoneRock", (0.58, 0.33, 0.18, 1.0), roughness=0.96, metallic=0.0)
mat_cactus = make_mat("CactusGreen", (0.19, 0.39, 0.20, 1.0), roughness=0.82, metallic=0.0)
mat_deadwood = make_mat("DeadWood", (0.28, 0.20, 0.14, 1.0), roughness=0.95, metallic=0.0)
mat_shrub = make_mat("DryShrub", (0.44, 0.33, 0.18, 1.0), roughness=0.96, metallic=0.0)
mat_bollard = make_mat("WeatheredConcrete", (0.62, 0.52, 0.40, 1.0), roughness=0.92, metallic=0.05)

# Chunk size MUST match WorldScene (width ~16 road + wide shoulders, length = 30m along Z)
ROAD_W = 16.0
CHUNK_LEN = 30.0

# 1. Main Dusty Cracked Desert Highway (slightly depressed center with subtle roughness feel)
bpy.ops.mesh.primitive_grid_add(x_subdivisions=12, y_subdivisions=20, size=1.0, location=(0, 0, 0))
road = bpy.context.active_object
road.name = "Desert_Road_Main"
road.scale = (ROAD_W, CHUNK_LEN, 1.0)
bpy.ops.object.transform_apply(scale=True)
for v in road.data.vertices:
    edge = abs(v.co.x) / (ROAD_W * 0.5)
    # Subtle wheel ruts & wind-blown sand raising edges
    rut = -0.05 * math.exp(-((abs(v.co.x) - 3.2) ** 2) * 0.6)
    v.co.z = rut + (edge ** 3) * 0.22 + (random.random() - 0.5) * 0.03
road.data.materials.append(mat_road)

# 2. Sculpted Sand Dune Shoulders on Left & Right
for side in (-1, 1):
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=10, y_subdivisions=16, size=1.0, location=(side * 15.5, 0, 0.15))
    dune = bpy.context.active_object
    dune.name = f"Sand_Dune_{'L' if side < 0 else 'R'}"
    dune.scale = (16.0, CHUNK_LEN, 1.0)
    bpy.ops.object.transform_apply(scale=True)
    for v in dune.data.vertices:
        dist_from_road = max(0.0, (v.co.x * side + 8.0) / 16.0)
        ripple = 0.22 * math.sin(v.co.y * 0.45 + v.co.x * 0.25)
        slope = (dist_from_road ** 1.35) * (2.6 + 1.1 * math.sin(v.co.y * 0.22 + side))
        v.co.z += slope + ripple + (random.random() - 0.5) * 0.08
    dune.data.materials.append(mat_sand)

# 3. Helper: Multi-Armed Saguaro Cactus
def add_cactus(x, y, z, scale=1.0):
    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.34 * scale, depth=3.8 * scale, location=(x, y, z + 1.9 * scale))
    trunk = bpy.context.active_object
    trunk.name = "Cactus_Trunk"
    trunk.data.materials.append(mat_cactus)
    # Rounded cap
    bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=6, radius=0.34 * scale, location=(x, y, z + 3.8 * scale))
    cap = bpy.context.active_object
    cap.data.materials.append(mat_cactus)
    # 2 asymmetrical curved arms
    for side in (-1, 1):
        if random.random() < 0.85:
            arm_h = (1.1 + random.random() * 1.1) * scale
            attach_z = z + (1.35 + random.random() * 0.85) * scale
            bpy.ops.mesh.primitive_cylinder_add(vertices=7, radius=0.22 * scale, depth=0.95 * scale, location=(x + side * 0.55 * scale, y, attach_z))
            horiz = bpy.context.active_object
            horiz.rotation_euler = (0, math.pi / 2, 0)
            horiz.data.materials.append(mat_cactus)
            bpy.ops.mesh.primitive_cylinder_add(vertices=7, radius=0.22 * scale, depth=arm_h, location=(x + side * 0.95 * scale, y, attach_z + arm_h * 0.5))
            vert = bpy.context.active_object
            vert.data.materials.append(mat_cactus)
            bpy.ops.mesh.primitive_uv_sphere_add(segments=7, ring_count=5, radius=0.22 * scale, location=(x + side * 0.95 * scale, y, attach_z + arm_h))
            acap = bpy.context.active_object
            acap.data.materials.append(mat_cactus)

# 4. Helper: Dead Gnarled Desert Tree
def add_dead_tree(x, y, z, scale=1.0):
    bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=0.22 * scale, depth=2.6 * scale, location=(x, y, z + 1.2 * scale))
    trunk = bpy.context.active_object
    trunk.rotation_euler = ((random.random() - 0.5) * 0.25, (random.random() - 0.5) * 0.25, random.random() * math.pi)
    trunk.data.materials.append(mat_deadwood)
    for b in range(4):
        ang = (b / 4.0) * math.pi * 2 + random.random() * 0.5
        blen = (1.1 + random.random() * 0.9) * scale
        bpy.ops.mesh.primitive_cylinder_add(
            vertices=5,
            radius=0.1 * scale,
            depth=blen,
            location=(x + math.cos(ang) * 0.45 * scale, y + math.sin(ang) * 0.45 * scale, z + (2.0 + random.random() * 0.7) * scale)
        )
        branch = bpy.context.active_object
        branch.rotation_euler = (0.65 + random.random() * 0.35, 0, ang)
        branch.data.materials.append(mat_deadwood)

# 5. Helper: Dry Desert Scrub / Tumbleweed Clump
def add_dry_shrub(x, y, z, scale=1.0):
    for _ in range(5):
        bpy.ops.mesh.primitive_cone_add(
            vertices=5,
            radius1=0.22 * scale,
            depth=(0.55 + random.random() * 0.4) * scale,
            location=(x + (random.random() - 0.5) * 0.45 * scale, y + (random.random() - 0.5) * 0.45 * scale, z + 0.25 * scale)
        )
        twig = bpy.context.active_object
        twig.rotation_euler = ((random.random() - 0.5) * 0.7, (random.random() - 0.5) * 0.7, random.random() * math.pi)
        twig.data.materials.append(mat_shrub)

# 6. Helper: Layered Sandstone Boulder / Outcrop
def add_rock(x, y, z, sx=1.0, sy=1.0, sz=1.0):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.9, location=(x, y, z + 0.35 * sz))
    rock = bpy.context.active_object
    rock.scale = (sx, sy, sz)
    rock.rotation_euler = (random.random() * 0.4, random.random() * 0.4, random.random() * math.pi)
    rock.data.materials.append(mat_rock)

# 7. Populate both sides cleanly along the 30m chunk
for side in (-1, 1):
    # Saguaro cacti
    for _ in range(3):
        add_cactus(side * (9.8 + random.random() * 5.0), (random.random() - 0.5) * 26.0, 0.25, 0.78 + random.random() * 0.55)
    # Dead desert trees
    for _ in range(2):
        add_dead_tree(side * (10.5 + random.random() * 4.5), (random.random() - 0.5) * 26.0, 0.3, 0.85 + random.random() * 0.45)
    # Dry shrubs / dead bushes near road shoulder
    for _ in range(6):
        add_dry_shrub(side * (7.9 + random.random() * 4.5), (random.random() - 0.5) * 27.0, 0.1, 0.7 + random.random() * 0.65)
    # Sandstone boulders & rock clusters
    for _ in range(5):
        add_rock(side * (8.8 + random.random() * 6.5), (random.random() - 0.5) * 27.0, 0.12, 0.7 + random.random() * 1.4, 0.7 + random.random() * 1.4, 0.5 + random.random() * 1.1)
    # Roadside weathered concrete bollards
    for z_pos in (-10.0, 0.0, 10.0):
        bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=0.22, depth=1.05, location=(side * 7.85, z_pos, 0.5))
        bol = bpy.context.active_object
        bol.data.materials.append(mat_bollard)

# Select all & rotate so road length runs along Z in Three.js glTF export
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(
    filepath='desert_road.glb',
    export_format='GLB',
    use_selection=True,
    export_apply=True
)
print("✅ DONE! Exported desert_road.glb")
