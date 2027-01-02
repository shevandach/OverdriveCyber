# =====================================================================
# NEON OVERDRIVE: CYBER SWARM — ARC 3 (PADANG PASIR)
# MONSTER DESERT EAGLE (Blender 4.0.2 Colab -> desert_eagle.glb)
# Matches user reference: broad arched muscular wings, bony wrist spurs,
# dual backward-swept horns, jagged brow ridges, open shrieking hooked
# beak, spiked neck ruff, layered primary/secondary feathers, fan tail,
# and articulated 4-toed scaled talons!
#
# Embedded PBR Textures (Albedo + Roughness + Normal):
#   - Matte feathers: roughness 0.85-0.92 (dusty brown / burnt ochre / obsidian)
#   - Glossy keratin (beak, horns, spurs, claws): roughness 0.40-0.50
#   - Glowing amber-gold emissive eyes ONLY for sandstorm visibility!
#
# Cara pakai di Google Colab (1 cell):
#   !apt-get -qq update && apt-get -qq install -y blender python3-numpy
#   (upload file ini ke /content/)
#   !blender --background --python /content/build_monster_eagle_colab.py
#   from google.colab import files
#   files.download('/content/desert_monster_eagle.glb')
# =====================================================================

import bpy
import bmesh
import math
import os
import numpy as np

OUT_DIR = "/content" if os.path.isdir("/content") else "."
TEX_DIR = "/tmp/monster_eagle_tex"
os.makedirs(TEX_DIR, exist_ok=True)

# Coordinate convention (glTF export_yup=True):
#   Blender +X -> Three.js +X (right)
#   Blender +Z -> Three.js +Y (up)
#   Blender -Y -> Three.js +Z (FACING THE PLAYER CAMERA!)


def _fbm(size, freq=6, seed=42, octaves=4):
    rng = np.random.default_rng(seed)
    acc = np.zeros((size, size), dtype=np.float32)
    amp, norm = 0.5, 0.0
    yy, xx = np.mgrid[0:size, 0:size]
    for o in range(octaves):
        f = freq * (2 ** o)
        grid = rng.random((f, f), dtype=np.float32)
        gy, gx = (yy / size) * f, (xx / size) * f
        y0, x0 = np.floor(gy).astype(np.int32) % f, np.floor(gx).astype(np.int32) % f
        y1, x1 = (y0 + 1) % f, (x0 + 1) % f
        fy, fx = gy - np.floor(gy), gx - np.floor(gx)
        u, v = fx * fx * (3.0 - 2.0 * fx), fy * fy * (3.0 - 2.0 * fy)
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


def make_pbr(name, c_hi, c_lo, r_min, r_max, metallic=0.05, kind="feather", seed=17, nrm_str=0.85):
    size = 256
    noise = _fbm(size, freq=6, seed=seed, octaves=4)
    yy, xx = np.mgrid[0:size, 0:size]
    u, v = xx / size, yy / size

    if kind == "feather":
        # Layered mottled desert plumage with crisp V-shaped feather barbs
        barb = 0.5 + 0.5 * np.sin((v * 38.0 + np.abs(u - 0.5) * 18.0 + noise * 0.9) * math.pi * 2.0)
        mottle = _fbm(size, freq=4, seed=seed + 13, octaves=3)
        mix_t = np.clip(mottle * 0.62 + barb * 0.38, 0.0, 1.0)
        hmap = barb * 0.62 + noise * 0.38
    elif kind == "scale":
        # Reptilian leg scales
        sx = np.abs(np.sin(u * 14.0 * math.pi))
        sy = np.abs(np.sin((v * 18.0 + (np.floor(u * 14.0) % 2) * 0.5) * math.pi))
        cell = np.clip(sx * sy, 0.0, 1.0)
        mix_t = np.clip(cell * 0.65 + noise * 0.35, 0.0, 1.0)
        hmap = mix_t
    else:  # keratin (horns, beak, spurs, claws)
        ridge = 0.5 + 0.5 * np.sin((v * 22.0 + noise * 1.1) * math.pi * 2.0)
        mix_t = np.clip(noise * 0.55 + ridge * 0.45, 0.0, 1.0)
        hmap = mix_t

    col = np.array(c_lo)[None, None, :] + (np.array(c_hi) - np.array(c_lo))[None, None, :] * mix_t[..., None]
    rgba = np.zeros((size, size, 4), dtype=np.uint8)
    rgba[..., :3] = np.clip(col * 255.0, 0, 255).astype(np.uint8)
    rgba[..., 3] = 255
    alb = _save_png(os.path.join(TEX_DIR, f"{name}_alb.png"), rgba)

    rg = np.clip((r_min + (r_max - r_min) * (1.0 - mix_t * 0.55)) * 255.0, 0, 255).astype(np.uint8)
    rgh = _save_png(os.path.join(TEX_DIR, f"{name}_rgh.png"), np.stack([rg, rg, rg, np.full_like(rg, 255)], axis=-1))
    rgh.colorspace_settings.name = "Non-Color"

    dx = (np.roll(hmap, -1, axis=1) - np.roll(hmap, 1, axis=1)) * 2.8
    dy = (np.roll(hmap, -1, axis=0) - np.roll(hmap, 1, axis=0)) * 2.8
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
    nn = nt.nodes.new("ShaderNodeNormalMap"); nn.inputs["Strength"].default_value = nrm_str
    nt.links.new(t_a.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(t_r.outputs["Color"], bsdf.inputs["Roughness"])
    nt.links.new(t_n.outputs["Color"], nn.inputs["Color"])
    nt.links.new(nn.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def make_eye_mat(name, rgb, strength=3.4):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*rgb, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.14
    if "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = (*rgb, 1.0)
        bsdf.inputs["Emission Strength"].default_value = strength
    return mat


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
                uvs[li].uv = (v.x * 0.75 + 0.5, v.y * 0.75 + 0.5)
            elif ax >= ay:
                uvs[li].uv = (v.y * 0.75 + 0.5, v.z * 0.75 + 0.5)
            else:
                uvs[li].uv = (v.x * 0.75 + 0.5, v.z * 0.75 + 0.5)


def finalize(obj, mat, smooth=True):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    auto_uv(obj)
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    for p in obj.data.polygons:
        p.use_smooth = smooth
    return obj


def add_sculpted_body(name, scale, loc, rot=(0, 0, 0), segs=16, rings=12, taper_y=0.0, arch_z=0.0, mat=None):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=rings, radius=1.0, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    for v in o.data.vertices:
        t = 1.0 - taper_y * v.co.y * 0.45
        v.co.x *= scale[0] * max(0.32, t)
        v.co.y *= scale[1]
        v.co.z = v.co.z * scale[2] * max(0.38, t) + arch_z * (1.0 - v.co.y * v.co.y)
    return finalize(o, mat, smooth=True)


def add_feather(name, length, width, loc, rot=(0, 0, 0), curve=0.14, mat=None):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    segs = 4
    rows = []
    for i in range(segs + 1):
        t = i / segs
        w = width * math.sin(t * math.pi * 0.85 + 0.15) * (1.0 - t * 0.36)
        y = t * length
        z = -curve * t * t
        v0 = bm.verts.new((-w * 0.5, y, z))
        v1 = bm.verts.new((0.0, y, z + 0.022))
        v2 = bm.verts.new((w * 0.5, y, z))
        rows.append((v0, v1, v2))
    for i in range(segs):
        r0, r1 = rows[i], rows[i + 1]
        bm.faces.new([r0[0], r0[1], r1[1], r1[0]])
        bm.faces.new([r0[1], r0[2], r1[2], r1[1]])
    bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=0.032)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    o = bpy.data.objects.new(name, mesh)
    o.location = loc
    o.rotation_euler = rot
    bpy.context.collection.objects.link(o)
    return finalize(o, mat, smooth=True)


def add_horn(name, length, r_base, loc, rot=(0, 0, 0), curve=0.22, segs=6, mat=None):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    rings = []
    sides = 7
    for i in range(segs + 1):
        t = i / segs
        r = r_base * (1.0 - t * 0.92)
        y = t * length
        z = curve * t * t
        ring = []
        for s in range(sides):
            ang = (s / sides) * math.pi * 2.0
            ring.append(bm.verts.new((math.cos(ang) * r, y, z + math.sin(ang) * r)))
        rings.append(ring)
    for i in range(segs):
        for s in range(sides):
            sn = (s + 1) % sides
            bm.faces.new([rings[i][s], rings[i][sn], rings[i + 1][sn], rings[i + 1][s]])
    bm.faces.new(list(reversed(rings[0])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    o = bpy.data.objects.new(name, mesh)
    o.location = loc
    o.rotation_euler = rot
    bpy.context.collection.objects.link(o)
    return finalize(o, mat, smooth=True)


def add_cone(name, r1, r2, depth, loc, rot=(0, 0, 0), verts=8, mat=None):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=depth, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    return finalize(o, mat, smooth=True)


def build_monster_eagle():
    bpy.ops.wm.read_factory_settings(use_empty=True)

    # PBR Materials matching the reference photo!
    m_plumage = make_pbr("EaglePlumage", (0.38, 0.29, 0.21), (0.14, 0.10, 0.08), 0.85, 0.92, 0.03, "feather", 11, 0.92)
    m_ochre = make_pbr("EagleOchre", (0.58, 0.42, 0.26), (0.26, 0.17, 0.10), 0.85, 0.92, 0.03, "feather", 23, 0.88)
    m_dark = make_pbr("EagleObsidian", (0.22, 0.16, 0.13), (0.07, 0.05, 0.04), 0.86, 0.92, 0.04, "feather", 37, 0.95)
    m_bone = make_pbr("EagleHornBone", (0.76, 0.67, 0.50), (0.40, 0.31, 0.20), 0.40, 0.50, 0.08, "keratin", 49, 0.75)
    m_beak = make_pbr("EagleBeakClaw", (0.20, 0.18, 0.17), (0.06, 0.05, 0.05), 0.38, 0.48, 0.22, "keratin", 61, 0.72)
    m_scale = make_pbr("EagleLegScale", (0.64, 0.48, 0.24), (0.34, 0.24, 0.11), 0.58, 0.74, 0.08, "scale", 73, 0.90)
    m_mouth = make_pbr("EagleMouth", (0.48, 0.14, 0.14), (0.22, 0.05, 0.06), 0.32, 0.48, 0.02, "keratin", 83, 0.45)
    m_eye = make_eye_mat("EagleEyeAmber", (1.0, 0.64, 0.08), 3.6)

    # --- 1. Muscular Raptor Torso & Spiked Shoulder/Chest Ruff ---
    add_sculpted_body("Eagle_Body", (0.62, 1.05, 0.58), (0, 0.08, 0.10), rot=(0.24, 0, 0), taper_y=0.28, arch_z=0.14, mat=m_plumage)
    add_sculpted_body("Eagle_Chest", (0.56, 0.58, 0.54), (0, -0.42, 0.28), mat=m_dark)

    # Jagged spiked ruff mane feathers encircling neck & upper back
    for i in range(10):
        ang = (i / 10.0) * math.pi * 2.0
        add_feather(
            f"Eagle_NeckRuff_{i}",
            length=0.52 + (i % 2) * 0.16,
            width=0.24,
            loc=(math.cos(ang) * 0.44, -0.58 + math.sin(ang) * 0.18, 0.52 + math.sin(ang) * 0.24),
            rot=(0.45, math.cos(ang) * 0.4, ang - math.pi * 0.5),
            curve=0.10,
            mat=m_ochre if i % 2 == 0 else m_plumage,
        )

    # Bony dorsal armor spikes along upper back & shoulders
    for sx in (-1, 1):
        for si in range(3):
            add_horn(
                f"Eagle_BackSpike_{sx}_{si}",
                length=0.26 - si * 0.04,
                r_base=0.065,
                loc=(sx * (0.42 - si * 0.08), -0.32 + si * 0.26, 0.64 - si * 0.04),
                rot=(0.45, sx * 0.35, 0),
                curve=0.06,
                mat=m_bone,
            )

    # --- 2. Fierce Horned Head, Open Shrieking Hooked Beak & Glowing Amber Eyes ---
    add_sculpted_body("Eagle_Head", (0.38, 0.50, 0.36), (0, -0.96, 0.62), mat=m_ochre)
    # Upper curved hooked beak + lower open shrieking jaw + tongue
    add_horn("Eagle_BeakUpper", 0.58, 0.17, (0, -1.28, 0.62), rot=(-2.92, 0, 0), curve=-0.26, mat=m_beak)
    add_horn("Eagle_BeakLower", 0.42, 0.12, (0, -1.22, 0.44), rot=(2.48, 0, 0), curve=0.12, mat=m_beak)
    add_sculpted_body("Eagle_Tongue", (0.075, 0.22, 0.045), (0, -1.32, 0.50), rot=(0.42, 0, 0), mat=m_mouth)

    for sx in (-1, 1):
        # Jagged horned brow ridge overhanging blazing amber eyes
        add_horn(f"Eagle_Brow_{sx}", 0.42, 0.085, (sx * 0.18, -1.04, 0.78), rot=(0.18, sx * 0.34, sx * 0.24), curve=0.09, mat=m_ochre)
        # Dual backward-swept bone horns (iconic Monster Eagle silhouette!)
        add_horn(f"Eagle_Horn_{sx}", 0.62, 0.11, (sx * 0.26, -0.82, 0.84), rot=(0.68, sx * 0.42, sx * -0.18), curve=0.18, mat=m_bone)
        add_horn(f"Eagle_SubHorn_{sx}", 0.34, 0.065, (sx * 0.36, -0.78, 0.68), rot=(0.55, sx * 0.62, sx * -0.22), curve=0.10, mat=m_bone)
        # Glowing narrow amber-gold slit eye + ember streak
        add_sculpted_body(f"Eagle_Eye_{sx}", (0.085, 0.055, 0.052), (sx * 0.24, -1.10, 0.68), rot=(0.15, sx * -0.28, sx * 0.22), segs=10, rings=8, mat=m_eye)

    # --- 3. Broad Arched Muscular Wings + Bony Wrist Spurs + Layered Feathers ---
    # (Named _-1 / _1 with 'wing'/'primary' so Three.js automatically builds wingL/wingR flap pivots!)
    for sx in (-1, 1):
        # Muscular inner wing arm arching upward like reference photo
        add_sculpted_body(f"Eagle_WingArm_{sx}", (1.15, 0.38, 0.24), (sx * 1.15, -0.02, 0.72), rot=(0.16, sx * -0.52, sx * -0.10), mat=m_plumage)
        add_sculpted_body(f"Eagle_WingFore_{sx}", (1.05, 0.30, 0.18), (sx * 2.15, -0.06, 1.12), rot=(0.10, sx * 0.28, sx * -0.18), mat=m_dark)

        # Iconic curved BONY SPUR spikes erupting from the wing wrist joint!
        add_horn(f"Eagle_WingSpur_{sx}", 0.56, 0.105, (sx * 1.88, -0.22, 1.48), rot=(0.35, sx * -0.42, sx * 0.18), curve=0.22, mat=m_bone)
        add_horn(f"Eagle_WingSpurSub_{sx}", 0.28, 0.06, (sx * 1.72, -0.18, 1.38), rot=(0.42, sx * -0.22, sx * 0.10), curve=0.10, mat=m_bone)

        # Inner row of layered covert feathers (rich textured volume!)
        for c in range(6):
            add_feather(
                f"Eagle_WingCovert_{sx}_{c}",
                length=0.88 + (c % 2) * 0.12,
                width=0.30,
                loc=(sx * (0.95 + c * 0.26), -0.04 + c * 0.06, 0.72 + c * 0.08),
                rot=(0.12, sx * -0.24, sx * (-1.58 + c * 0.09)),
                curve=0.16,
                mat=m_ochre if c % 2 == 0 else m_plumage,
            )

        # Outer broad fan of splayed primary flight feathers
        for f in range(8):
            ang_fan = -1.78 + f * 0.22
            add_feather(
                f"Eagle_Primary_{sx}_{f}",
                length=1.42 + (7 - abs(f - 3)) * 0.18,
                width=0.25,
                loc=(sx * (1.88 + math.sin(f * 0.25) * 0.85), -0.10 + f * 0.08, 1.24 - f * 0.12),
                rot=(0.10, sx * -0.18, sx * ang_fan),
                curve=0.20,
                mat=m_dark if f % 2 == 0 else m_plumage,
            )

    # --- 4. Broad Layered Fan-Shaped Tail ---
    for t in range(-3, 4):
        add_feather(
            f"Eagle_Tail_{t}",
            length=1.08 + (3 - abs(t)) * 0.10,
            width=0.24,
            loc=(t * 0.13, 0.82, -0.04),
            rot=(0.24, 0, t * -0.20),
            curve=0.10,
            mat=m_dark if abs(t) >= 2 else m_plumage,
        )

    # --- 5. Muscular Thighs, Scaled Legs, Rear Spurs & Articulated 4-Toed Talons ---
    for sx in (-1, 1):
        add_sculpted_body(f"Eagle_Thigh_{sx}", (0.30, 0.34, 0.44), (sx * 0.48, -0.14, -0.34), rot=(-0.28, 0, sx * 0.12), mat=m_plumage)
        add_cone(f"Eagle_Leg_{sx}", 0.13, 0.095, 0.62, (sx * 0.50, -0.24, -0.78), rot=(0.26, 0, 0), verts=10, mat=m_scale)
        # Rear spur spike on ankle
        add_horn(f"Eagle_LegSpur_{sx}", 0.24, 0.045, (sx * 0.50, 0.02, -0.78), rot=(0.55, 0, 0), curve=0.06, mat=m_bone)
        # 3 forward splayed toes + 1 rear gripping claw
        for toe_x, toe_yaw in ((-0.16, 0.35), (0.0, 0.0), (0.16, -0.35)):
            add_horn(f"Eagle_Talon_{sx}_{toe_x:.2f}", 0.42, 0.062, (sx * 0.50 + toe_x, -0.34, -1.06), rot=(-2.65, 0, toe_yaw), curve=-0.16, mat=m_scale)
            add_horn(f"Eagle_Claw_{sx}_{toe_x:.2f}", 0.24, 0.036, (sx * 0.50 + toe_x * 1.4, -0.68, -1.16), rot=(-2.35, 0, toe_yaw), curve=-0.20, mat=m_beak)
        add_horn(f"Eagle_ClawRear_{sx}", 0.26, 0.038, (sx * 0.50, -0.06, -1.10), rot=(0.65, 0, 0), curve=0.18, mat=m_beak)

    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    out = os.path.join(OUT_DIR, "desert_monster_eagle.glb")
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


if __name__ == "__main__":
    build_monster_eagle()
