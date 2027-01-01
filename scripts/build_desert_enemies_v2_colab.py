# =====================================================================
# NEON OVERDRIVE: CYBER SWARM — ARC 3 (PADANG PASIR)
# V2 REALISTIC ORGANIC PBR DESERT ENEMIES GENERATOR (Blender 4.x Colab)
# ---------------------------------------------------------------------
# Exports 4 mid-poly GLB assets with EMBEDDED PBR textures (Albedo,
# Roughness, Normal maps) + clean naming for Three.js animation pivots:
#   1) desert_owl.glb      (Mottled desert plumage, roughness 0.85-0.92)
#   2) desert_eagle.glb    (Dark bronze raptor plumage, roughness 0.82-0.90)
#   3) desert_meerkat.glb  (Short sandy-tan fur, roughness 0.80-0.95)
#   4) desert_scorpion.glb (Dark reddish-brown chitin, roughness 0.35-0.50)
#
# Eyes keep subtle emissive glow ONLY so enemies pop in the sandstorm!
# Facing convention: Blender -Y -> Three.js +Z (facing the player!)
# =====================================================================

import bpy
import bmesh
import math
import os
import numpy as np

OUT_DIR = "/content" if os.path.isdir("/content") else "."
TEX_DIR = "/tmp/desert_enemy_tex"
os.makedirs(TEX_DIR, exist_ok=True)


# ---------------------------------------------------------------------
# 1. Procedural Tileable PBR Texture Synthesizer (numpy -> packed PNG)
# ---------------------------------------------------------------------
def _fbm(size, freq=6, seed=42, octaves=3):
    rng = np.random.default_rng(seed)
    acc = np.zeros((size, size), dtype=np.float32)
    amp = 0.5
    norm = 0.0
    yy, xx = np.mgrid[0:size, 0:size]
    for o in range(octaves):
        f = freq * (2 ** o)
        grid = rng.random((f, f), dtype=np.float32)
        gy = (yy / size) * f
        gx = (xx / size) * f
        y0 = np.floor(gy).astype(np.int32) % f
        x0 = np.floor(gx).astype(np.int32) % f
        y1 = (y0 + 1) % f
        x1 = (x0 + 1) % f
        fy = gy - np.floor(gy)
        fx = gx - np.floor(gx)
        u = fx * fx * (3.0 - 2.0 * fx)
        v = fy * fy * (3.0 - 2.0 * fy)
        a = grid[y0, x0]
        b = grid[y0, x1]
        c = grid[y1, x0]
        d = grid[y1, x1]
        layer = a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
        acc += layer * amp
        norm += amp
        amp *= 0.5
    return acc / norm


def _save_rgba_png(path, arr_u8):
    h, w, _ = arr_u8.shape
    img = bpy.data.images.new(os.path.basename(path), width=w, height=h, alpha=True)
    # Blender expects float32 bottom-to-top
    flat = (arr_u8[::-1].astype(np.float32) / 255.0).ravel()
    img.pixels.foreach_set(flat)
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    img.pack()
    return img


def _height_to_normal_img(name, hmap, strength=2.2):
    dx = (np.roll(hmap, -1, axis=1) - np.roll(hmap, 1, axis=1)) * strength
    dy = (np.roll(hmap, -1, axis=0) - np.roll(hmap, 1, axis=0)) * strength
    dz = np.ones_like(hmap)
    inv_len = 1.0 / np.sqrt(dx * dx + dy * dy + dz * dz + 1e-8)
    n = np.zeros((hmap.shape[0], hmap.shape[1], 4), dtype=np.uint8)
    n[..., 0] = np.clip((-dx * inv_len * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
    n[..., 1] = np.clip((-dy * inv_len * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
    n[..., 2] = np.clip((dz * inv_len * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
    n[..., 3] = 255
    img = _save_rgba_png(os.path.join(TEX_DIR, f"{name}_normal.png"), n)
    img.colorspace_settings.name = "Non-Color"
    return img


def _gray_to_img(name, arr, suffix):
    g = np.clip(arr * 255.0, 0, 255).astype(np.uint8)
    rgba = np.stack([g, g, g, np.full_like(g, 255)], axis=-1)
    img = _save_rgba_png(os.path.join(TEX_DIR, f"{name}_{suffix}.png"), rgba)
    img.colorspace_settings.name = "Non-Color"
    return img


def make_pbr_mat(name, base_rgb, dark_rgb, r_min, r_max, metallic=0.06, pattern="feather", seed=1, normal_str=0.55):
    size = 256
    noise = _fbm(size, freq=6, seed=seed, octaves=4)
    yy, xx = np.mgrid[0:size, 0:size]
    u = xx / size
    v = yy / size

    if pattern == "feather":
        # Fine diagonal feather barbs + mottled desert plumage patches
        barb = 0.5 + 0.5 * np.sin((v * 34.0 + np.abs(u - 0.5) * 14.0 + noise * 0.8) * math.pi * 2.0)
        mottle = _fbm(size, freq=4, seed=seed + 19, octaves=3)
        mix_t = np.clip(mottle * 0.65 + barb * 0.35, 0.0, 1.0)
        hmap = barb * 0.58 + noise * 0.42
    elif pattern == "fur":
        # Directional short sandy-tan fur strands
        strand = _fbm(size, freq=14, seed=seed + 7, octaves=2)
        streak = 0.5 + 0.5 * np.sin((u * 48.0 + noise * 2.4) * math.pi * 2.0)
        mix_t = np.clip(noise * 0.55 + strand * 0.28 + streak * 0.17, 0.0, 1.0)
        hmap = streak * 0.45 + strand * 0.55
    else:  # chitin
        # Armored exoskeleton pitting + subtle organic sheen variation
        pit = _fbm(size, freq=10, seed=seed + 31, octaves=4)
        ridge = 0.5 + 0.5 * np.sin((v * 10.0 + pit * 0.9) * math.pi * 2.0)
        mix_t = np.clip(pit * 0.7 + ridge * 0.3, 0.0, 1.0)
        hmap = pit * 0.65 + ridge * 0.35

    c0 = np.array(dark_rgb, dtype=np.float32)
    c1 = np.array(base_rgb, dtype=np.float32)
    col = c0[None, None, :] + (c1 - c0)[None, None, :] * mix_t[..., None]
    rgba = np.zeros((size, size, 4), dtype=np.uint8)
    rgba[..., :3] = np.clip(col * 255.0, 0, 255).astype(np.uint8)
    rgba[..., 3] = 255

    albedo_img = _save_rgba_png(os.path.join(TEX_DIR, f"{name}_albedo.png"), rgba)
    rough_arr = r_min + (r_max - r_min) * (1.0 - mix_t * 0.65)
    rough_img = _gray_to_img(name, rough_arr, "rough")
    norm_img = _height_to_normal_img(name, hmap, strength=2.6)

    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Metallic"].default_value = metallic

    t_alb = nt.nodes.new("ShaderNodeTexImage")
    t_alb.image = albedo_img
    nt.links.new(t_alb.outputs["Color"], bsdf.inputs["Base Color"])

    t_rgh = nt.nodes.new("ShaderNodeTexImage")
    t_rgh.image = rough_img
    nt.links.new(t_rgh.outputs["Color"], bsdf.inputs["Roughness"])

    t_nrm = nt.nodes.new("ShaderNodeTexImage")
    t_nrm.image = norm_img
    n_node = nt.nodes.new("ShaderNodeNormalMap")
    n_node.inputs["Strength"].default_value = normal_str
    nt.links.new(t_nrm.outputs["Color"], n_node.inputs["Color"])
    nt.links.new(n_node.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def make_eye_mat(name, rgb, strength=2.4):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*rgb, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.14
    bsdf.inputs["Metallic"].default_value = 0.05
    if "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = (*rgb, 1.0)
        bsdf.inputs["Emission Strength"].default_value = strength
    return mat


# ---------------------------------------------------------------------
# 2. Geometry Helpers (UV-unwrapped box-projected mid-poly shapes)
# ---------------------------------------------------------------------
def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def auto_uv(obj):
    # Clean deterministic triplanar-style UV projection so PBR textures never smear
    mesh = obj.data
    if not mesh.uv_layers:
        mesh.uv_layers.new(name="UVMap")
    uv_layer = mesh.uv_layers.active.data
    for poly in mesh.polygons:
        n = poly.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for li in poly.loop_indices:
            v = mesh.vertices[mesh.loops[li].vertex_index].co
            if az >= ax and az >= ay:
                uv_layer[li].uv = (v.x * 0.8 + 0.5, v.y * 0.8 + 0.5)
            elif ax >= ay:
                uv_layer[li].uv = (v.y * 0.8 + 0.5, v.z * 0.8 + 0.5)
            else:
                uv_layer[li].uv = (v.x * 0.8 + 0.5, v.z * 0.8 + 0.5)


def finalize(obj, mat, bevel=0.0, smooth=True):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    if bevel > 0.0:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 2
        mod.limit_method = "ANGLE"
        mod.angle_limit = math.radians(34)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)
    auto_uv(obj)
    if not obj.data.materials:
        obj.data.materials.append(mat)
    else:
        obj.data.materials[0] = mat
    for p in obj.data.polygons:
        p.use_smooth = smooth
    return obj


def add_sculpted_ellipsoid(name, scale, loc, rot=(0, 0, 0), segs=16, rings=12, taper_y=0.0, arch_z=0.0, mat=None):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=rings, radius=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    for v in obj.data.vertices:
        # Organic tapering & spine arching instead of smooth pill/capsule shapes!
        t = 1.0 - taper_y * v.co.y * 0.45
        v.co.x *= scale[0] * max(0.35, t)
        v.co.y *= scale[1]
        v.co.z = v.co.z * scale[2] * max(0.4, t) + arch_z * (1.0 - v.co.y * v.co.y)
    return finalize(obj, mat, smooth=True)


def add_feather_card(name, length, width, loc, rot=(0, 0, 0), curve=0.08, mat=None):
    """Tapered curved feather blade for layered anatomical wings & tails."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    segs = 4
    rows = []
    for i in range(segs + 1):
        t = i / segs
        w = width * math.sin(t * math.pi * 0.88 + 0.12) * (1.0 - t * 0.35)
        y = t * length
        z = -curve * t * t
        v0 = bm.verts.new((-w * 0.5, y, z))
        v1 = bm.verts.new((0.0, y, z + 0.018))
        v2 = bm.verts.new((w * 0.5, y, z))
        rows.append((v0, v1, v2))
    for i in range(segs):
        r0, r1 = rows[i], rows[i + 1]
        bm.faces.new([r0[0], r0[1], r1[1], r1[0]])
        bm.faces.new([r0[1], r0[2], r1[2], r1[1]])
    bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=0.028)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.rotation_euler = rot
    bpy.context.collection.objects.link(obj)
    return finalize(obj, mat, smooth=True)


def add_cone(name, r1, r2, depth, loc, rot=(0, 0, 0), verts=10, mat=None, smooth=True):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    return finalize(obj, mat, smooth=smooth)


def add_cyl(name, r, depth, loc, rot=(0, 0, 0), verts=10, mat=None, smooth=True):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    return finalize(obj, mat, smooth=smooth)


def add_box(name, size, loc, rot=(0, 0, 0), mat=None, bevel=0.018):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finalize(obj, mat, bevel=bevel, smooth=False)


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
# 1. DESERT OWL (desert_owl.glb) — mottled plumage, layered wing fans
# =====================================================================
def build_desert_owl():
    reset_scene()
    m_sand = make_pbr_mat("OwlSandPlumage", (0.72, 0.56, 0.36), (0.36, 0.25, 0.14), 0.85, 0.92, metallic=0.02, pattern="feather", seed=11)
    m_dark = make_pbr_mat("OwlDarkFeather", (0.38, 0.25, 0.14), (0.18, 0.11, 0.06), 0.86, 0.92, metallic=0.02, pattern="feather", seed=23)
    m_cream = make_pbr_mat("OwlCreamBreast", (0.86, 0.77, 0.62), (0.58, 0.45, 0.30), 0.85, 0.92, metallic=0.01, pattern="feather", seed=37)
    m_beak = make_pbr_mat("OwlBeak", (0.20, 0.16, 0.13), (0.08, 0.06, 0.05), 0.38, 0.55, metallic=0.25, pattern="chitin", seed=41)
    m_eye = make_eye_mat("OwlEye", (1.0, 0.74, 0.08), strength=2.6)

    # Sculpted anatomical owl torso (tapered chest -> narrow tail base)
    add_sculpted_ellipsoid("Owl_Body", (0.48, 0.42, 0.68), (0, 0.04, 0.0), taper_y=-0.35, arch_z=0.06, mat=m_sand)
    add_sculpted_ellipsoid("Owl_Breast", (0.38, 0.25, 0.52), (0, -0.25, -0.04), taper_y=-0.25, mat=m_cream)

    # Sculpted head + brow ridge + heart-shaped facial disc
    add_sculpted_ellipsoid("Owl_Head", (0.43, 0.38, 0.35), (0, -0.18, 0.62), mat=m_sand)
    for sx in (-1, 1):
        add_sculpted_ellipsoid(f"Owl_Disc_{sx}", (0.20, 0.09, 0.22), (sx * 0.17, -0.47, 0.61), mat=m_cream)
        # Defined fierce brow ridge overhanging eye
        add_box(f"Owl_Brow_{sx}", (0.22, 0.10, 0.055), (sx * 0.17, -0.52, 0.74), rot=(0.25, sx * -0.28, 0), mat=m_dark, bevel=0.012)
        add_sculpted_ellipsoid(f"Owl_Eye_{sx}", (0.09, 0.075, 0.09), (sx * 0.17, -0.54, 0.63), segs=12, rings=8, mat=m_eye)
        # Swept feathered ear tufts
        add_feather_card(f"Owl_Tuft_{sx}", 0.34, 0.13, (sx * 0.28, -0.16, 0.88), rot=(1.35, sx * 0.34, sx * -0.2), curve=0.07, mat=m_dark)
        # Tucked articulated talons
        add_cone(f"Owl_Leg_{sx}", 0.075, 0.04, 0.22, (sx * 0.18, -0.14, -0.62), rot=(0.35, 0, 0), mat=m_beak)
        for toe in (-0.06, 0.0, 0.06):
            add_cone(f"Owl_Talon_{sx}_{toe:.2f}", 0.025, 0.006, 0.14, (sx * 0.18 + toe, -0.22, -0.72), rot=(-1.25, 0, toe * 2.5), mat=m_beak)

    # Tapered curved hooked beak pointing at player (-Y)
    add_cone("Owl_Beak", 0.08, 0.012, 0.24, (0, -0.62, 0.52), rot=(-1.32, 0, 0), verts=8, mat=m_beak)

    # Layered anatomical feather wing fans (named _-1 / _1 so Three.js flaps them cleanly!)
    for sx in (-1, 1):
        add_sculpted_ellipsoid(f"Owl_WingShoulder_{sx}", (0.52, 0.28, 0.12), (sx * 0.72, 0.02, 0.20), rot=(0.12, sx * -0.18, 0), mat=m_dark)
        for f in range(6):
            spread = f * 0.11
            add_feather_card(
                f"Owl_Feather_{sx}_{f}",
                length=0.92 + (5 - abs(f - 2)) * 0.10,
                width=0.22,
                loc=(sx * (0.62 + f * 0.08), 0.04 + f * 0.08, 0.19 - f * 0.015),
                rot=(0.10, sx * -0.08, sx * (-1.38 + spread)),
                curve=0.11,
                mat=m_dark if f % 2 == 0 else m_sand,
            )

    # Layered fanned tail feathers
    for t in range(-2, 3):
        add_feather_card(
            f"Owl_Tail_{t}",
            length=0.64,
            width=0.18,
            loc=(t * 0.09, 0.42, -0.22),
            rot=(-0.38, 0, t * -0.16),
            curve=0.06,
            mat=m_dark if t % 2 == 0 else m_sand,
        )

    export_glb("desert_owl.glb")


# =====================================================================
# 2. DESERT EAGLE (desert_eagle.glb) — raptor silhouette, layered feathers
# =====================================================================
def build_desert_eagle():
    reset_scene()
    m_bronze = make_pbr_mat("EagleBronze", (0.44, 0.28, 0.15), (0.20, 0.12, 0.06), 0.82, 0.90, metallic=0.04, pattern="feather", seed=51)
    m_dark = make_pbr_mat("EagleDarkTip", (0.22, 0.14, 0.08), (0.09, 0.06, 0.04), 0.85, 0.92, metallic=0.04, pattern="feather", seed=63)
    m_gold = make_pbr_mat("EagleGoldHead", (0.80, 0.60, 0.28), (0.48, 0.34, 0.14), 0.78, 0.88, metallic=0.08, pattern="feather", seed=77)
    m_beak = make_pbr_mat("EagleBeak", (0.82, 0.58, 0.16), (0.46, 0.30, 0.08), 0.36, 0.52, metallic=0.18, pattern="chitin", seed=85)
    m_eye = make_eye_mat("EagleEye", (1.0, 0.78, 0.10), strength=2.4)

    # Streamlined arched raptor body
    add_sculpted_ellipsoid("Eagle_Body", (0.42, 0.88, 0.38), (0, 0.0, 0.0), rot=(0.14, 0, 0), taper_y=0.32, arch_z=0.08, mat=m_bronze)
    add_sculpted_ellipsoid("Eagle_Chest", (0.36, 0.44, 0.33), (0, -0.44, 0.12), mat=m_gold)

    # Fierce golden head, sharp brow ridge & hooked curved beak
    add_sculpted_ellipsoid("Eagle_Head", (0.28, 0.38, 0.26), (0, -0.82, 0.32), mat=m_gold)
    add_cone("Eagle_Beak", 0.12, 0.015, 0.40, (0, -1.24, 0.23), rot=(-1.78, 0, 0), verts=8, mat=m_beak)
    for sx in (-1, 1):
        add_box(f"Eagle_Brow_{sx}", (0.16, 0.24, 0.055), (sx * 0.15, -0.88, 0.47), rot=(0.16, sx * 0.28, 0), mat=m_dark, bevel=0.01)
        add_sculpted_ellipsoid(f"Eagle_Eye_{sx}", (0.062, 0.062, 0.062), (sx * 0.19, -0.95, 0.37), segs=10, rings=8, mat=m_eye)
        # Forward-tucked sharp talons
        add_cone(f"Eagle_Talon_{sx}", 0.09, 0.016, 0.36, (sx * 0.22, -0.44, -0.38), rot=(-0.82, 0, 0), mat=m_beak)

    # Wide soaring wings with individual layered primary flight feathers
    for sx in (-1, 1):
        add_sculpted_ellipsoid(f"Eagle_WingInner_{sx}", (0.98, 0.42, 0.11), (sx * 0.92, -0.06, 0.16), rot=(0.06, sx * -0.14, sx * -0.06), mat=m_bronze)
        for f in range(7):
            add_feather_card(
                f"Eagle_Primary_{sx}_{f}",
                length=1.18 + (6 - abs(f - 3)) * 0.14,
                width=0.22,
                loc=(sx * (0.95 + f * 0.12), -0.04 + f * 0.12, 0.22 + (f * 0.02)),
                rot=(0.08, sx * -0.16, sx * (-1.42 + f * 0.09)),
                curve=0.14,
                mat=m_dark if f % 2 == 0 else m_bronze,
            )

    # Layered wedge tail fan
    for t in range(-2, 3):
        add_feather_card(
            f"Eagle_Tail_{t}",
            length=0.84,
            width=0.21,
            loc=(t * 0.11, 0.68, -0.08),
            rot=(0.08, 0, t * -0.18),
            curve=0.07,
            mat=m_dark if abs(t) == 2 else m_bronze,
        )

    export_glb("desert_eagle.glb")


# =====================================================================
# 3. DESERT MEERKAT (desert_meerkat.glb) — slender torso, fur PBR, claws
# =====================================================================
def build_desert_meerkat():
    reset_scene()
    m_fur = make_pbr_mat("MeerkatFur", (0.76, 0.59, 0.39), (0.48, 0.34, 0.20), 0.80, 0.95, metallic=0.01, pattern="fur", seed=91)
    m_belly = make_pbr_mat("MeerkatBelly", (0.86, 0.76, 0.58), (0.62, 0.50, 0.34), 0.82, 0.95, metallic=0.01, pattern="fur", seed=103)
    m_mask = make_pbr_mat("MeerkatDarkFur", (0.24, 0.16, 0.10), (0.10, 0.06, 0.04), 0.82, 0.94, metallic=0.02, pattern="fur", seed=117)
    m_scarf = make_pbr_mat("MeerkatScarf", (0.68, 0.22, 0.12), (0.40, 0.10, 0.05), 0.85, 0.94, metallic=0.0, pattern="fur", seed=129)
    m_eye = make_eye_mat("MeerkatEye", (1.0, 0.76, 0.16), strength=2.2)

    # Slender arched torso (NO fat pill/capsule!)
    add_sculpted_ellipsoid("MK_Torso", (0.31, 0.28, 0.78), (0, 0.02, 0.0), taper_y=-0.38, arch_z=0.10, mat=m_fur)
    add_sculpted_ellipsoid("MK_Belly", (0.23, 0.17, 0.56), (0, -0.17, -0.06), mat=m_belly)
    # Subtle dusty desert scarf band around neck
    add_cyl("MK_Scarf", 0.26, 0.14, (0, -0.04, 0.64), verts=14, mat=m_scarf)

    # Refined head + elongated snout + dusty muzzle
    add_sculpted_ellipsoid("MK_Head", (0.29, 0.32, 0.27), (0, -0.08, 0.92), mat=m_fur)
    add_cone("MK_Snout", 0.14, 0.042, 0.34, (0, -0.40, 0.86), rot=(-1.62, 0, 0), verts=10, mat=m_belly)
    add_sculpted_ellipsoid("MK_Nose", (0.05, 0.045, 0.04), (0, -0.56, 0.88), segs=10, rings=8, mat=m_mask)

    for sx in (-1, 1):
        # Iconic dark eye-mask patches + glowing eyes
        add_sculpted_ellipsoid(f"MK_Mask_{sx}", (0.11, 0.07, 0.09), (sx * 0.12, -0.31, 0.96), mat=m_mask)
        add_sculpted_ellipsoid(f"MK_Eye_{sx}", (0.048, 0.048, 0.048), (sx * 0.13, -0.36, 0.97), segs=10, rings=8, mat=m_eye)
        # Rounded dark-rimmed ears
        add_sculpted_ellipsoid(f"MK_Ear_{sx}", (0.085, 0.045, 0.085), (sx * 0.27, 0.02, 0.98), mat=m_mask)
        # Articulated forelimbs + clawed paws (tagged _-1 / _1 for running swing!)
        add_cyl(f"MK_Arm_{sx}", 0.085, 0.52, (sx * 0.36, -0.24, 0.34), rot=(-0.82, sx * 0.22, 0), verts=10, mat=m_fur)
        add_sculpted_ellipsoid(f"MK_Paw_{sx}", (0.09, 0.11, 0.075), (sx * 0.40, -0.48, 0.20), mat=m_mask)
        # Articulated hind legs + feet with claws
        add_cyl(f"MK_Leg_{sx}", 0.11, 0.58, (sx * 0.20, 0.04, -0.78), rot=(0.14, 0, 0), verts=10, mat=m_fur)
        add_box(f"MK_Foot_{sx}", (0.16, 0.34, 0.09), (sx * 0.20, -0.08, -1.06), mat=m_mask, bevel=0.02)

    # Tapered balancing tail curving behind (+Y)
    add_cone("MK_Tail", 0.11, 0.024, 1.18, (0, 0.66, -0.64), rot=(-0.84, 0, 0), verts=10, mat=m_fur)

    export_glb("desert_meerkat.glb")


# =====================================================================
# 4. GIANT DESERT SCORPION (desert_scorpion.glb) — glossy dark chitin PBR
# =====================================================================
def build_desert_scorpion():
    reset_scene()
    m_chitin = make_pbr_mat("ScorpionChitin", (0.34, 0.15, 0.08), (0.10, 0.04, 0.02), 0.35, 0.50, metallic=0.45, pattern="chitin", seed=151, normal_str=0.8)
    m_obsidian = make_pbr_mat("ScorpionObsidian", (0.18, 0.09, 0.06), (0.06, 0.03, 0.02), 0.32, 0.46, metallic=0.58, pattern="chitin", seed=167, normal_str=0.85)
    m_core = make_eye_mat("ScorpionCore", (1.0, 0.46, 0.05), strength=3.0)

    # Armored cephalothorax & layered overlapping carapace plates
    add_sculpted_ellipsoid("SC_HeadPlate", (1.58, 1.32, 0.80), (0, -0.78, 0.85), arch_z=0.14, mat=m_chitin)
    for i in range(5):
        yy = 0.22 + i * 0.64
        sc = 1.50 - i * 0.15
        add_box(f"SC_Plate_{i}", (sc * 1.9, 0.62, 0.72 - i * 0.05), (0, yy, 0.90 + i * 0.06), rot=(0.08, 0, 0), mat=m_obsidian if i % 2 == 0 else m_chitin, bevel=0.12)

    # Glowing chest core & eyes ONLY (harsh desert sun catches the glossy chitin!)
    add_sculpted_ellipsoid("SC_WeakCore", (0.64, 0.44, 0.52), (0, -1.94, 0.86), mat=m_core)
    for sx in (-1, 1):
        add_sculpted_ellipsoid(f"SC_Eye_{sx}", (0.16, 0.14, 0.14), (sx * 0.52, -1.86, 1.34), mat=m_core)
        add_cone(f"SC_Fang_{sx}", 0.19, 0.03, 0.90, (sx * 0.42, -2.36, 0.64), rot=(-1.42, 0, sx * 0.28), mat=m_obsidian)

    # Twin chunky serrated crusher pincers/claws
    for sx in (-1, 1):
        add_cyl(f"SC_UpperArm_{sx}", 0.34, 1.65, (sx * 1.95, -1.35, 1.15), rot=(0.45, 0, sx * -0.78), verts=10, mat=m_chitin)
        add_sculpted_ellipsoid(f"SC_Elbow_{sx}", (0.42, 0.42, 0.36), (sx * 2.55, -2.02, 1.42), mat=m_obsidian)
        add_sculpted_ellipsoid(f"SC_PincerBase_{sx}", (0.76, 1.22, 0.56), (sx * 2.25, -3.08, 1.48), rot=(0, 0, sx * 0.35), mat=m_chitin)
        add_cone(f"SC_ClawTop_{sx}", 0.28, 0.035, 1.32, (sx * 1.95, -4.18, 1.72), rot=(-1.35, 0, sx * 0.42), mat=m_obsidian)
        add_cone(f"SC_ClawBot_{sx}", 0.22, 0.035, 1.10, (sx * 2.02, -4.08, 1.22), rot=(-1.62, 0, sx * 0.38), mat=m_chitin)
        # Serration teeth along inner pincer jaw
        for ti in range(3):
            add_cone(f"SC_Tooth_{sx}_{ti}", 0.065, 0.012, 0.24, (sx * (1.88 + ti * 0.06), -3.72 - ti * 0.24, 1.48), rot=(0, 0, 0), mat=m_obsidian)

    # 8 articulated multi-jointed arachnid legs
    for sx in (-1, 1):
        for li, ly in enumerate((-0.78, 0.04, 0.86, 1.68)):
            add_cyl(f"SC_Femur_{sx}_{li}", 0.16, 1.76, (sx * 1.92, ly, 0.96), rot=(0, sx * 1.12, (li - 1.5) * 0.14), verts=8, mat=m_chitin)
            add_sculpted_ellipsoid(f"SC_Knee_{sx}_{li}", (0.19, 0.19, 0.19), (sx * 2.74, ly - 0.05, 1.16), mat=m_obsidian)
            add_cone(f"SC_Tibia_{sx}_{li}", 0.14, 0.03, 1.72, (sx * 2.90, ly - 0.12, 0.22), rot=(0, sx * 0.20, 0), verts=8, mat=m_obsidian)

    # Towering 6-segment arched exoskeleton stinger tail + sharp curved barb
    tail_pts = [
        (0, 2.82, 1.26, 0.70),
        (0, 3.32, 2.18, 0.60),
        (0, 3.16, 3.26, 0.52),
        (0, 2.50, 4.20, 0.44),
        (0, 1.48, 4.76, 0.38),
        (0, 0.30, 4.66, 0.34),
    ]
    for i, (tx, ty, tz, rad) in enumerate(tail_pts):
        add_box(f"SC_TailSeg_{i}", (rad * 1.8, rad * 2.0, rad * 1.6), (tx, ty, tz), rot=(0.45 * (i - 2.5), 0, 0), mat=m_obsidian if i % 2 == 0 else m_chitin, bevel=0.14)
    add_sculpted_ellipsoid("SC_StingerBulb", (0.56, 0.74, 0.50), (0, -0.38, 4.22), mat=m_chitin)
    add_cone("SC_StingerBarb", 0.22, 0.025, 1.42, (0, -1.32, 3.66), rot=(-2.12, 0, 0), mat=m_obsidian)

    export_glb("desert_scorpion.glb")


if __name__ == "__main__":
    build_desert_owl()
    build_desert_eagle()
    build_desert_meerkat()
    build_desert_scorpion()
    print("[DONE] V2 Realistic PBR Desert Enemies exported with embedded textures!")
