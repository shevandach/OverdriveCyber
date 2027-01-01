# =====================================================================
# NEON OVERDRIVE: CYBER SWARM — ARC 3 (PADANG PASIR)
# V3 ARMORED MECHA-DESERT ENEMIES (Matches Arc Cybercity Detail Level!)
# Sharp faceted armor plating, gunmetal/obsidian/weathered-bronze PBR,
# narrow menacing visor eyes, razor wing-blades, hydraulic claws & vents!
# ZERO round cute spheres / ZERO toy ("boneka") shapes!
# =====================================================================

import bpy
import bmesh
import math
import os
import numpy as np

OUT_DIR = "/content"
TEX_DIR = "/tmp/desert_v3_tex"
os.makedirs(TEX_DIR, exist_ok=True)


def _fbm(size, freq=8, seed=42, octaves=3):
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
        layer = (
            grid[y0, x0]
            + (grid[y0, x1] - grid[y0, x0]) * u
            + (grid[y1, x0] - grid[y0, x0]) * v
            + (grid[y0, x0] - grid[y0, x1] - grid[y1, x0] + grid[y1, x1]) * u * v
        )
        acc += layer * amp
        norm += amp
        amp *= 0.5
    return acc / norm


def _save_png(path, arr_u8):
    h, w, _ = arr_u8.shape
    img = bpy.data.images.new(os.path.basename(path), width=w, height=h, alpha=True)
    img.pixels.foreach_set((arr_u8[::-1].astype(np.float32) / 255.0).ravel())
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    img.pack()
    return img


def make_metal_pbr(name, c_hi, c_lo, r_min=0.22, r_max=0.46, metallic=0.86, seed=7):
    size = 256
    noise = _fbm(size, freq=8, seed=seed, octaves=4)
    yy, xx = np.mgrid[0:size, 0:size]
    # Brushed armor streaks + subtle panel seam lines
    brush = 0.5 + 0.5 * np.sin((yy / size * 60.0 + noise * 1.4) * math.pi * 2.0)
    seam_x = ((xx % 64) < 2).astype(np.float32)
    seam_y = ((yy % 64) < 2).astype(np.float32)
    seam = np.maximum(seam_x, seam_y)
    mix_t = np.clip(noise * 0.65 + brush * 0.35 - seam * 0.45, 0.0, 1.0)
    hmap = np.clip(noise * 0.55 + brush * 0.25 - seam * 0.5, 0.0, 1.0)

    col = np.array(c_lo)[None, None, :] + (np.array(c_hi) - np.array(c_lo))[None, None, :] * mix_t[..., None]
    rgba = np.zeros((size, size, 4), dtype=np.uint8)
    rgba[..., :3] = np.clip(col * 255.0, 0, 255).astype(np.uint8)
    rgba[..., 3] = 255
    alb = _save_png(os.path.join(TEX_DIR, f"{name}_alb.png"), rgba)

    r_arr = np.clip(r_min + (r_max - r_min) * (1.0 - mix_t * 0.55 + seam * 0.35), 0.12, 0.92)
    rg = np.clip(r_arr * 255.0, 0, 255).astype(np.uint8)
    rgh = _save_png(os.path.join(TEX_DIR, f"{name}_rgh.png"), np.stack([rg, rg, rg, np.full_like(rg, 255)], axis=-1))
    rgh.colorspace_settings.name = "Non-Color"

    dx = (np.roll(hmap, -1, axis=1) - np.roll(hmap, 1, axis=1)) * 3.0
    dy = (np.roll(hmap, -1, axis=0) - np.roll(hmap, 1, axis=0)) * 3.0
    dz = np.ones_like(hmap)
    inv = 1.0 / np.sqrt(dx * dx + dy * dy + dz * dz + 1e-8)
    nm = np.zeros((size, size, 4), dtype=np.uint8)
    nm[..., 0] = np.clip((-dx * inv * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
    nm[..., 1] = np.clip((-dy * inv * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
    nm[..., 2] = np.clip((dz * inv * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
    nm[..., 3] = 255
    nrm = _save_png(os.path.join(TEX_DIR, f"{name}_nrm.png"), nm)
    nrm.colorspace_settings.name = "Non-Color"

    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Metallic"].default_value = metallic
    t_a = nt.nodes.new("ShaderNodeTexImage"); t_a.image = alb
    t_r = nt.nodes.new("ShaderNodeTexImage"); t_r.image = rgh
    t_n = nt.nodes.new("ShaderNodeTexImage"); t_n.image = nrm
    nn = nt.nodes.new("ShaderNodeNormalMap"); nn.inputs["Strength"].default_value = 0.72
    nt.links.new(t_a.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(t_r.outputs["Color"], bsdf.inputs["Roughness"])
    nt.links.new(t_n.outputs["Color"], nn.inputs["Color"])
    nt.links.new(nn.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def make_glow(name, rgb, strength=3.2):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*rgb, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.15
    if "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = (*rgb, 1.0)
        bsdf.inputs["Emission Strength"].default_value = strength
    return mat


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def auto_uv(obj):
    m = obj.data
    if not m.uv_layers:
        m.uv_layers.new(name="UVMap")
    uvs = m.uv_layers.active.data
    for p in m.polygons:
        n = p.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for li in p.loop_indices:
            v = m.vertices[m.loops[li].vertex_index].co
            if az >= ax and az >= ay:
                uvs[li].uv = (v.x * 0.7 + 0.5, v.y * 0.7 + 0.5)
            elif ax >= ay:
                uvs[li].uv = (v.y * 0.7 + 0.5, v.z * 0.7 + 0.5)
            else:
                uvs[li].uv = (v.x * 0.7 + 0.5, v.z * 0.7 + 0.5)


def finalize(obj, mat, bevel=0.025, smooth=False):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    if bevel > 0:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 1
        mod.limit_method = "ANGLE"
        mod.angle_limit = math.radians(28)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)
    auto_uv(obj)
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    for p in obj.data.polygons:
        p.use_smooth = smooth
    return obj


def add_plate(name, size, loc, rot=(0, 0, 0), mat=None, bevel=0.022):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finalize(o, mat, bevel=bevel, smooth=False)


def add_wedge(name, r1, r2, depth, loc, rot=(0, 0, 0), verts=6, mat=None):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=depth, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    return finalize(o, mat, bevel=0.012, smooth=False)


def add_strut(name, r, depth, loc, rot=(0, 0, 0), verts=8, mat=None):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    return finalize(o, mat, bevel=0.008, smooth=False)


def export_glb(filename):
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    out = os.path.join(OUT_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=out, export_format="GLB", use_selection=False,
        export_yup=True, export_apply=True, export_texcoords=True,
        export_normals=True, export_materials="EXPORT",
    )
    print(f"[OK] {out} ({os.path.getsize(out)/1024:.1f} KB)")


# =====================================================================
# 1. ARMORED DESERT WAR-OWL (desert_owl.glb) — matches Cybercity Drone!
# =====================================================================
def build_desert_owl():
    reset_scene()
    m_dark = make_metal_pbr("OwlObsidian", (0.20, 0.16, 0.14), (0.07, 0.05, 0.04), 0.22, 0.40, 0.90, 11)
    m_bronze = make_metal_pbr("OwlBronze", (0.58, 0.40, 0.22), (0.26, 0.16, 0.08), 0.28, 0.48, 0.84, 22)
    m_amber = make_glow("OwlEyeVisor", (1.0, 0.48, 0.05), 3.6)

    # Sharp faceted stealth fuselage (NO round egg body!)
    add_wedge("Owl_Hull", 0.56, 0.18, 1.38, (0, 0.08, 0.05), rot=(1.42, 0, 0), verts=6, mat=m_dark)
    add_plate("Owl_ChestArmor", (0.68, 0.54, 0.42), (0, -0.22, 0.02), rot=(0.24, 0, 0), mat=m_bronze)
    add_strut("Owl_ReactorCore", 0.18, 0.22, (0, -0.46, 0.04), rot=(1.57, 0, 0), verts=6, mat=m_amber)

    # Aggressive angular mecha owl cowl + razor ear-horns
    add_plate("Owl_HeadHelm", (0.66, 0.56, 0.42), (0, -0.28, 0.42), rot=(-0.18, 0, 0), mat=m_dark)
    add_plate("Owl_CrownPlate", (0.54, 0.44, 0.12), (0, -0.24, 0.65), rot=(0.22, 0, 0), mat=m_bronze)
    add_wedge("Owl_Beak", 0.16, 0.02, 0.38, (0, -0.68, 0.28), rot=(-1.65, 0, 0), verts=4, mat=m_bronze)

    # Menacing NARROW angled visor eyes (zero cute big round eyes!)
    for sx in (-1, 1):
        add_plate(f"Owl_EyeSlit_{sx}", (0.24, 0.06, 0.065), (sx * 0.19, -0.58, 0.44), rot=(0.12, sx * -0.28, sx * 0.22), mat=m_amber, bevel=0.005)
        add_wedge(f"Owl_Horn_{sx}", 0.11, 0.015, 0.52, (sx * 0.34, -0.10, 0.72), rot=(-0.38, sx * 0.42, 0), verts=4, mat=m_dark)
        add_wedge(f"Owl_Talon_{sx}", 0.11, 0.018, 0.44, (sx * 0.24, -0.26, -0.34), rot=(-0.65, 0, 0), verts=4, mat=m_dark)

    # Sharp swept RAZOR WING-BLADES (tagged _-1 / _1 for live flapping!)
    for sx in (-1, 1):
        add_plate(f"Owl_WingArm_{sx}", (0.98, 0.24, 0.10), (sx * 0.78, 0.0, 0.22), rot=(0.18, sx * -0.18, sx * 0.14), mat=m_dark)
        for f in range(5):
            add_plate(
                f"Owl_Feather_{sx}_{f}",
                (0.95 - f * 0.06, 0.15, 0.045),
                (sx * (1.02 + f * 0.09), 0.08 + f * 0.18, 0.22 - f * 0.03),
                rot=(0.10, sx * -0.06, sx * (-0.36 + f * 0.14)),
                mat=m_bronze if f % 2 == 0 else m_dark,
                bevel=0.008,
            )

    # Twin swept stabilizer tail fins
    for sx in (-1, 1):
        add_plate(f"Owl_Tail_{sx}", (0.14, 0.72, 0.06), (sx * 0.26, 0.78, 0.12), rot=(0.24, sx * 0.16, sx * -0.22), mat=m_bronze)
    export_glb("desert_owl.glb")


# =====================================================================
# 2. ARMORED SOLAR RAPTOR EAGLE (desert_eagle.glb) — matches Cybercity Spider!
# =====================================================================
def build_desert_eagle():
    reset_scene()
    m_dark = make_metal_pbr("EagleObsidian", (0.16, 0.13, 0.12), (0.05, 0.04, 0.03), 0.20, 0.36, 0.92, 33)
    m_copper = make_metal_pbr("EagleCopper", (0.64, 0.38, 0.18), (0.28, 0.14, 0.06), 0.26, 0.44, 0.86, 44)
    m_glow = make_glow("EagleEyeCore", (1.0, 0.62, 0.05), 3.6)

    # Stealth-fighter angular fuselage + dorsal spine
    add_wedge("Eagle_Hull", 0.48, 0.16, 1.85, (0, 0.0, 0.0), rot=(1.57, 0, 0), verts=6, mat=m_dark)
    add_plate("Eagle_Spine", (0.22, 1.45, 0.32), (0, 0.12, 0.30), mat=m_copper)
    add_strut("Eagle_ChestCore", 0.22, 0.24, (0, -0.58, 0.06), rot=(1.57, 0, 0), verts=6, mat=m_glow)

    # Razor hooked armored head & narrow visor eyes
    add_wedge("Eagle_Head", 0.34, 0.12, 0.78, (0, -0.96, 0.24), rot=(-1.42, 0, 0), verts=5, mat=m_copper)
    add_wedge("Eagle_Beak", 0.14, 0.015, 0.48, (0, -1.36, 0.16), rot=(-1.82, 0, 0), verts=4, mat=m_dark)
    for sx in (-1, 1):
        add_plate(f"Eagle_Eye_{sx}", (0.20, 0.055, 0.05), (sx * 0.17, -1.10, 0.30), rot=(0.12, sx * -0.35, sx * 0.25), mat=m_glow, bevel=0.005)
        add_wedge(f"Eagle_Talon_{sx}", 0.12, 0.018, 0.56, (sx * 0.30, -0.52, -0.34), rot=(-0.82, 0, 0), verts=4, mat=m_dark)
        add_strut(f"Eagle_Thruster_{sx}", 0.13, 0.42, (sx * 0.32, 0.92, 0.12), rot=(1.57, 0, 0), verts=8, mat=m_dark)

    # Wide bladed mechanical wings (tagged _-1 / _1 for live flapping!)
    for sx in (-1, 1):
        add_plate(f"Eagle_WingSpar_{sx}", (1.35, 0.28, 0.11), (sx * 1.05, -0.05, 0.20), rot=(0.08, sx * -0.14, sx * -0.12), mat=m_dark)
        for f in range(6):
            add_plate(
                f"Eagle_Primary_{sx}_{f}",
                (1.18 - f * 0.05, 0.16, 0.045),
                (sx * (1.42 + f * 0.16), 0.02 + f * 0.18, 0.26 - f * 0.02),
                rot=(0.06, sx * -0.14, sx * (-0.30 + f * 0.10)),
                mat=m_copper if f % 2 == 0 else m_dark,
                bevel=0.008,
            )

    # Razor fanned tail blades
    for t in (-1, 0, 1):
        add_plate(f"Eagle_Tail_{t}", (0.20, 0.95, 0.05), (t * 0.24, 1.15, 0.06), rot=(0.14, 0, t * -0.22), mat=m_dark if t != 0 else m_copper)
    export_glb("desert_eagle.glb")


# =====================================================================
# 3. ARMORED SAND-STALKER MEERKAT (desert_meerkat.glb) — matches Cybercity Mantis!
# =====================================================================
def build_desert_meerkat():
    reset_scene()
    m_dark = make_metal_pbr("MK_Obsidian", (0.20, 0.16, 0.13), (0.06, 0.04, 0.03), 0.22, 0.42, 0.90, 55)
    m_sand = make_metal_pbr("MK_DesertArmor", (0.62, 0.46, 0.28), (0.30, 0.20, 0.11), 0.28, 0.46, 0.80, 66)
    m_blade = make_glow("MK_HeatBlade", (1.0, 0.36, 0.04), 3.4)
    m_eye = make_glow("MK_EyeVisor", (1.0, 0.62, 0.08), 3.6)

    # Sharp angular armored torso & waist pistons (ZERO pill/capsule!)
    add_plate("MK_Chest", (0.68, 0.50, 0.66), (0, -0.04, 0.34), rot=(0.16, 0, 0), mat=m_sand)
    add_plate("MK_Pelvis", (0.48, 0.40, 0.36), (0, 0.06, -0.26), mat=m_dark)
    add_strut("MK_SpinePiston", 0.12, 0.48, (0, 0.04, 0.04), verts=6, mat=m_dark)
    add_plate("MK_CoreVent", (0.30, 0.08, 0.24), (0, -0.32, 0.34), rot=(0.16, 0, 0), mat=m_blade, bevel=0.006)

    # Predatory angular wolf/meerkat tactical helmet + snout + visor
    add_plate("MK_Head", (0.52, 0.58, 0.38), (0, -0.10, 0.92), rot=(0.10, 0, 0), mat=m_dark)
    add_wedge("MK_Snout", 0.20, 0.05, 0.48, (0, -0.52, 0.86), rot=(-1.62, 0, 0), verts=4, mat=m_sand)
    for sx in (-1, 1):
        add_plate(f"MK_Eye_{sx}", (0.19, 0.055, 0.055), (sx * 0.16, -0.40, 0.97), rot=(0.08, sx * -0.32, sx * 0.22), mat=m_eye, bevel=0.004)
        add_wedge(f"MK_Ear_{sx}", 0.09, 0.015, 0.28, (sx * 0.26, 0.02, 1.18), rot=(-0.22, sx * 0.28, 0), verts=4, mat=m_dark)
        # Heavy shoulder pauldrons
        add_plate(f"MK_Shoulder_{sx}", (0.28, 0.42, 0.26), (sx * 0.48, -0.02, 0.58), rot=(0, sx * 0.28, 0), mat=m_sand)
        # Articulated arms + glowing serrated HEAT-BLADES (replaces cute rounded paws!)
        add_strut(f"MK_Arm_{sx}", 0.09, 0.56, (sx * 0.54, -0.26, 0.32), rot=(-0.92, sx * 0.18, 0), verts=6, mat=m_dark)
        add_plate(f"MK_Blade_{sx}", (0.06, 0.92, 0.16), (sx * 0.56, -0.78, 0.18), rot=(0.24, 0, 0), mat=m_blade, bevel=0.008)
        # Digitigrade armored runner legs
        add_strut(f"MK_Leg_{sx}", 0.12, 0.68, (sx * 0.28, 0.02, -0.68), rot=(0.22, 0, 0), verts=6, mat=m_sand)
        add_plate(f"MK_Foot_{sx}", (0.22, 0.42, 0.12), (sx * 0.28, -0.14, -1.04), mat=m_dark)

    # Segmented armored whip-tail with blade tip
    add_wedge("MK_Tail", 0.12, 0.02, 1.38, (0, 0.78, -0.58), rot=(-0.92, 0, 0), verts=5, mat=m_dark)
    export_glb("desert_meerkat.glb")


# =====================================================================
# 4. DREADNOUGHT DUNE-SCORPION TITAN (desert_scorpion.glb)
# =====================================================================
def build_desert_scorpion():
    reset_scene()
    m_dark = make_metal_pbr("SC_Obsidian", (0.16, 0.10, 0.08), (0.05, 0.03, 0.02), 0.20, 0.38, 0.92, 77)
    m_bronze = make_metal_pbr("SC_WeatheredBronze", (0.52, 0.26, 0.11), (0.22, 0.10, 0.04), 0.28, 0.46, 0.84, 88)
    m_core = make_glow("SC_PlasmaCore", (1.0, 0.32, 0.02), 4.0)

    # Heavy beveled dreadnought carapace plates
    add_plate("SC_HeadBlock", (3.1, 2.2, 1.25), (0, -0.95, 0.92), rot=(0.12, 0, 0), mat=m_bronze, bevel=0.14)
    add_plate("SC_BrowHood", (2.6, 1.2, 0.52), (0, -1.78, 1.52), rot=(0.32, 0, 0), mat=m_dark, bevel=0.08)
    for i in range(5):
        add_plate(f"SC_Plate_{i}", (3.0 - i * 0.28, 0.72, 1.15 - i * 0.08), (0, 0.35 + i * 0.70, 1.05 + i * 0.06), rot=(0.12, 0, 0), mat=m_dark if i % 2 == 0 else m_bronze, bevel=0.10)

    # Glowing furnace reactor weakpoint & menacing narrow eyes + mandibles
    add_strut("SC_WeakCore", 0.72, 0.45, (0, -2.08, 0.88), rot=(1.57, 0, 0), verts=8, mat=m_core)
    for sx in (-1, 1):
        add_plate(f"SC_Eye_{sx}", (0.48, 0.12, 0.12), (sx * 0.72, -2.08, 1.38), rot=(0.15, sx * -0.35, sx * 0.22), mat=m_core, bevel=0.01)
        add_wedge(f"SC_Mandible_{sx}", 0.24, 0.03, 1.15, (sx * 0.52, -2.62, 0.62), rot=(-1.48, 0, sx * 0.32), verts=4, mat=m_dark)

    # Twin giant hydraulic serrated crusher-claws
    for sx in (-1, 1):
        add_plate(f"SC_UpperArm_{sx}", (0.68, 1.85, 0.62), (sx * 2.15, -1.45, 1.18), rot=(0.32, 0, sx * -0.68), mat=m_bronze, bevel=0.08)
        add_strut(f"SC_Joint_{sx}", 0.38, 0.68, (sx * 2.68, -2.18, 1.36), verts=8, mat=m_dark)
        add_plate(f"SC_ClawBase_{sx}", (1.15, 1.95, 0.92), (sx * 2.35, -3.28, 1.48), rot=(0, 0, sx * 0.28), mat=m_dark, bevel=0.12)
        add_wedge(f"SC_ClawTop_{sx}", 0.34, 0.04, 1.55, (sx * 2.02, -4.48, 1.74), rot=(-1.36, 0, sx * 0.38), verts=4, mat=m_bronze)
        add_wedge(f"SC_ClawBot_{sx}", 0.28, 0.04, 1.32, (sx * 2.08, -4.38, 1.18), rot=(-1.62, 0, sx * 0.34), verts=4, mat=m_dark)
        add_plate(f"SC_ClawGlow_{sx}", (0.14, 1.25, 0.14), (sx * 2.35, -3.28, 1.98), rot=(0, 0, sx * 0.28), mat=m_core, bevel=0.01)

    # 8 heavy mechanical piston legs
    for sx in (-1, 1):
        for li, ly in enumerate((-0.82, 0.06, 0.94, 1.82)):
            add_strut(f"SC_Femur_{sx}_{li}", 0.20, 1.92, (sx * 2.08, ly, 1.04), rot=(0, sx * 1.14, (li - 1.5) * 0.12), verts=6, mat=m_bronze)
            add_plate(f"SC_Knee_{sx}_{li}", (0.42, 0.42, 0.42), (sx * 2.94, ly - 0.06, 1.22), mat=m_dark, bevel=0.06)
            add_wedge(f"SC_Tibia_{sx}_{li}", 0.18, 0.03, 1.86, (sx * 3.12, ly - 0.14, 0.22), rot=(0, sx * 0.20, 0), verts=6, mat=m_dark)

    # 6-segment armored cannon tail + razor plasma-stinger lance
    pts = [
        (0, 3.05, 1.36, 0.85), (0, 3.55, 2.38, 0.74), (0, 3.36, 3.52, 0.64),
        (0, 2.66, 4.48, 0.56), (0, 1.56, 5.02, 0.48), (0, 0.30, 4.88, 0.44),
    ]
    for i, (tx, ty, tz, r) in enumerate(pts):
        add_plate(f"SC_TailSeg_{i}", (r * 1.9, r * 1.85, r * 1.5), (tx, ty, tz), rot=(0.45 * (i - 2.5), 0, 0), mat=m_dark if i % 2 == 0 else m_bronze, bevel=0.10)
    add_plate("SC_StingerPod", (0.98, 1.25, 0.86), (0, -0.45, 4.38), rot=(0.35, 0, 0), mat=m_bronze, bevel=0.10)
    add_wedge("SC_StingerLance", 0.26, 0.02, 1.85, (0, -1.58, 3.68), rot=(-2.12, 0, 0), verts=4, mat=m_core)
    export_glb("desert_scorpion.glb")


if __name__ == "__main__":
    build_desert_owl()
    build_desert_eagle()
    build_desert_meerkat()
    build_desert_scorpion()
    print("[DONE] V3 Armored Cyber-Desert Enemies exported!")
