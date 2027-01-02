#!/usr/bin/env python3
"""
Builds a rigged Diablos-inspired Desert Wyvern boss GLB (public/models/desert_wyvern.glb):
- Real 10-bone Linear Blend Skinning (LBS) armature:
  0: Root, 1: Spine, 2: Neck, 3: Head, 4: Jaw, 5: Wing_L, 6: Wing_R, 7: Tail_1, 8: Tail_2, 9: Tail_Club
- Embedded 512x512 4-quadrant PBR atlas:
  Q0: Armored sandstone hexagonal dragon scales
  Q1: Weathered striated curved bone horns & frill spikes
  Q2: Dark leathery veined bat-wing membrane (for SSS translucency)
  Q3: Dark slate legs/claws
- Tangent-space normal/bump map, GGX roughness map, and ambient occlusion (R=AO, G=Roughness, B=Metallic)
"""
import io
import json
import math
import os
import struct
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter


def make_wyvern_textures(size=512, seed=21):
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size

    h = np.full((size, size), 0.52, dtype=np.float32)
    h += gaussian_filter(rng.normal(0, 0.14, (size, size)).astype(np.float32), sigma=10)

    q0 = (xx < 0.5) & (yy < 0.5)
    su = xx * 18.0
    sv = yy * 20.0 + (np.floor(su) % 2) * 0.5
    d_scale = np.sqrt(((su % 1.0) - 0.5) ** 2 + ((sv % 1.0) - 0.5) ** 2)
    scales = np.clip(1.0 - d_scale * 2.1, 0.0, 1.0)
    h = np.where(q0, 0.35 + scales * 0.52, h)

    q1 = (xx >= 0.5) & (yy < 0.5)
    striations = np.sin(xx * math.pi * 56.0 + np.sin(yy * math.pi * 12.0) * 1.6) * 0.22
    rings = np.sin(yy * math.pi * 28.0) * 0.16
    h = np.where(q1, 0.56 + striations + rings, h)

    q2 = (xx < 0.5) & (yy >= 0.5)
    veins = np.exp(-((np.abs(np.sin(xx * math.pi * 14.0 + yy * 3.0))) ** 2) / 0.015) * 0.28
    wrinkles = np.sin(yy * math.pi * 40.0) * 0.08
    h = np.where(q2, 0.44 + veins + wrinkles, h)

    q3 = (xx >= 0.5) & (yy >= 0.5)
    crag = gaussian_filter(rng.normal(0.5, 0.25, (size, size)).astype(np.float32), sigma=2.2)
    h = np.where(q3, crag, h)

    h = np.clip(h, 0.0, 1.0)

    strength = 6.5
    dhdx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * 0.5 * strength
    dhdy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * 0.5 * strength
    nx, ny, nz = -dhdx, dhdy, np.ones_like(h)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    normal_rgb = np.stack([
        (nx * inv * 0.5 + 0.5) * 255,
        (ny * inv * 0.5 + 0.5) * 255,
        (nz * inv * 0.5 + 0.5) * 255,
    ], axis=-1).clip(0, 255).astype(np.uint8)

    albedo = np.zeros((size, size, 3), dtype=np.float32)
    albedo[q0] = np.stack([172 + h[q0] * 54, 136 + h[q0] * 44, 86 + h[q0] * 30], axis=-1)
    albedo[q1] = np.stack([132 + h[q1] * 78, 108 + h[q1] * 64, 72 + h[q1] * 44], axis=-1)
    albedo[q2] = np.stack([64 + h[q2] * 44, 48 + h[q2] * 32, 36 + h[q2] * 22], axis=-1)
    albedo[q3] = np.stack([82 + h[q3] * 44, 74 + h[q3] * 38, 66 + h[q3] * 32], axis=-1)

    ao = np.clip(0.45 + h * 0.65, 0.25, 1.0)
    rough = np.where(q1, 0.42 + (0.6 - h) * 0.35, 0.64 + (0.55 - h) * 0.32)
    rough = np.where(q2, 0.56 + (0.5 - h) * 0.22, rough)
    rough = np.clip(rough, 0.26, 0.90)
    metal = np.where(q1, 0.14, 0.06)

    mr_rgb = np.stack([
        (ao * 255).astype(np.uint8),
        (rough * 255).astype(np.uint8),
        (metal * 255).astype(np.uint8),
    ], axis=-1)

    def to_png(arr):
        buf = io.BytesIO()
        Image.fromarray(arr).save(buf, format="PNG", optimize=True)
        return buf.getvalue()

    return (
        to_png(np.clip(albedo, 0, 255).astype(np.uint8)),
        to_png(normal_rgb),
        to_png(mr_rgb),
        float(rough.mean()),
        float(ao.mean()),
        float((nz * inv).min()),
    )


class SkinnedMeshBuilder:
    def __init__(self, materials):
        self.materials = materials
        self.prims = [{"pos": [], "nrm": [], "uv": [], "jnt": [], "wgt": [], "idx": []} for _ in materials]

    def add_quad(self, mat_i, p0, p1, p2, p3, uv_rect, jnt, wgt, double_sided=False):
        pr = self.prims[mat_i]
        v0, v1, v2, v3 = [np.array(p, dtype=np.float32) for p in (p0, p1, p2, p3)]
        n = np.cross(v1 - v0, v2 - v0)
        ln = np.linalg.norm(n)
        n = n / ln if ln > 1e-6 else np.array([0.0, 1.0, 0.0], dtype=np.float32)
        u0, w0, u1, w1 = uv_rect
        b = len(pr["pos"])
        for p, t in zip((v0, v1, v2, v3), ((u0, w0), (u1, w0), (u1, w1), (u0, w1))):
            pr["pos"].append(p.tolist())
            pr["nrm"].append(n.tolist())
            pr["uv"].append([float(t[0]), float(t[1])])
            pr["jnt"].append(jnt)
            pr["wgt"].append(wgt)
        pr["idx"].extend([b, b + 1, b + 2, b, b + 2, b + 3])
        if double_sided:
            b2 = len(pr["pos"])
            for p, t in zip((v0, v3, v2, v1), ((u0, w0), (u0, w1), (u1, w1), (u1, w0))):
                pr["pos"].append(p.tolist())
                pr["nrm"].append((-n).tolist())
                pr["uv"].append([float(t[0]), float(t[1])])
                pr["jnt"].append(jnt)
                pr["wgt"].append(wgt)
            pr["idx"].extend([b2, b2 + 1, b2 + 2, b2, b2 + 2, b2 + 3])

    def add_tube(self, mat_i, points, radii, uv_rect, jnt_fn, segs=10, cap_start=False, cap_end=False, squash_x=1.0, squash_y=1.0):
        rings = []
        jw = []
        n_pts = len(points)
        for i in range(n_pts):
            p = np.array(points[i], dtype=np.float32)
            if i == 0:
                t = np.array(points[1], dtype=np.float32) - p
            elif i == n_pts - 1:
                t = p - np.array(points[i - 1], dtype=np.float32)
            else:
                t = np.array(points[i + 1], dtype=np.float32) - np.array(points[i - 1], dtype=np.float32)
            t = t / (np.linalg.norm(t) + 1e-6)
            up = np.array([0.0, 1.0, 0.0], dtype=np.float32)
            if abs(np.dot(t, up)) > 0.92:
                up = np.array([1.0, 0.0, 0.0], dtype=np.float32)
            side = np.cross(t, up)
            side /= np.linalg.norm(side) + 1e-6
            up2 = np.cross(side, t)
            r = radii[i]
            ring = []
            for j in range(segs):
                ang = 2.0 * math.pi * j / segs
                ring.append((p + side * (math.cos(ang) * r * squash_x) + up2 * (math.sin(ang) * r * squash_y)).tolist())
            rings.append(ring)
            jw.append(jnt_fn(i / max(1, n_pts - 1)))

        u0, v0, u1, v1 = uv_rect
        for i in range(n_pts - 1):
            j_cur, w_cur = jw[i]
            for j in range(segs):
                jn = (j + 1) % segs
                su0 = u0 + (u1 - u0) * (j / segs)
                su1 = u0 + (u1 - u0) * ((j + 1) / segs)
                sv0 = v0 + (v1 - v0) * (i / max(1, n_pts - 1))
                sv1 = v0 + (v1 - v0) * ((i + 1) / max(1, n_pts - 1))
                self.add_quad(mat_i, rings[i][j], rings[i][jn], rings[i + 1][jn], rings[i + 1][j], (su0, sv0, su1, sv1), j_cur, w_cur)

        if cap_start:
            c = points[0]
            jc, wc = jw[0]
            for j in range(segs):
                jn = (j + 1) % segs
                self.add_quad(mat_i, c, rings[0][jn], rings[0][j], c, uv_rect, jc, wc)
        if cap_end:
            c = points[-1]
            jc, wc = jw[-1]
            for j in range(segs):
                jn = (j + 1) % segs
                self.add_quad(mat_i, c, rings[-1][j], rings[-1][jn], c, uv_rect, jc, wc)

    def add_wing(self, side, wing_bone, spine_bone, uv_arm, uv_mem):
        """Broad Diablos wyvern bat-wing with thick clawed arm + veined LBS membrane."""
        # Muscular armored wing arm leading edge (shoulder -> elbow -> wrist -> wingtip)
        arm_pts = [
            [side * 1.45, 0.75, 0.85],
            [side * 3.4,  2.15, 0.65],
            [side * 5.6,  2.85, 1.35],
            [side * 8.2,  1.65, -0.35],
        ]
        arm_r = [0.68, 0.48, 0.42, 0.14]
        self.add_tube(0, arm_pts, arm_r, uv_arm, lambda t: ([spine_bone, wing_bone, 0, 0], [max(0.0, 1 - t * 1.6), min(1.0, t * 1.6), 0, 0]), segs=8, cap_start=True, cap_end=True)

        # Clawed wing thumb spikes at wrist
        w = arm_pts[2]
        self.add_tube(0, [w, [w[0] + side * 0.65, w[1] + 0.55, w[2] + 0.95], [w[0] + side * 0.95, w[1] + 0.25, w[2] + 1.55]], [0.22, 0.12, 0.02], uv_arm, lambda t: ([wing_bone, 0, 0, 0], [1, 0, 0, 0]), segs=6, cap_end=True)

        # Trailing dark leathery bat-wing membrane panels (double-sided!)
        ribs = [
            [[side * 1.35, 0.2, -0.95], [side * 3.2, -0.55, -2.05]],
            [[side * 3.4,  2.15, 0.65], [side * 4.5,  0.15, -2.65]],
            [[side * 5.6,  2.85, 1.35], [side * 6.4,  0.35, -2.85]],
            [[side * 8.2,  1.65, -0.35], [side * 8.6,  0.75, -1.95]],
        ]
        for i in range(len(ribs) - 1):
            p0, p3 = ribs[i][0], ribs[i][1]
            p1, p2 = ribs[i + 1][0], ribs[i + 1][1]
            w_bone = 0.45 + 0.55 * (i / (len(ribs) - 1))
            jnt = [spine_bone, wing_bone, 0, 0]
            wgt = [round(1 - w_bone, 3), round(w_bone, 3), 0.0, 0.0]
            self.add_quad(1, p0, p1, p2, p3, uv_mem, jnt, wgt, double_sided=True)

            # Wing finger bone strut
            self.add_tube(0, [p1, p2], [0.14, 0.03], uv_arm, lambda t: (jnt, wgt), segs=5, cap_end=True)

    def write_glb(self, out_path, alb_b, nrm_b, mr_b):
        bin_buf = bytearray()
        bv = []
        accessors = []

        def add_bv(data: bytes, target=None):
            pad = (-len(bin_buf)) % 4
            bin_buf.extend(b"\x00" * pad)
            off = len(bin_buf)
            bin_buf.extend(data)
            entry = {"buffer": 0, "byteOffset": off, "byteLength": len(data)}
            if target is not None:
                entry["target"] = target
            bv.append(entry)
            return len(bv) - 1

        def add_acc(bv_i, comp_type, count, typ, mn=None, mx=None):
            a = {"bufferView": bv_i, "componentType": comp_type, "count": count, "type": typ}
            if mn is not None:
                a["min"] = mn
            if mx is not None:
                a["max"] = mx
            accessors.append(a)
            return len(accessors) - 1

        # 10 bones identity inverse bind matrices (mesh built in rest pose)
        ibm = np.tile(np.eye(4, dtype=np.float32).flatten(order='F'), (10, 1)).astype(np.float32)
        acc_ibm = add_acc(add_bv(ibm.tobytes()), 5126, 10, "MAT4")

        bv_alb = add_bv(alb_b)
        bv_nrm = add_bv(nrm_b)
        bv_mr = add_bv(mr_b)

        primitives = []
        total_v = 0
        total_t = 0
        for mat_i, pr in enumerate(self.prims):
            if not pr["pos"]:
                continue
            pos = np.array(pr["pos"], dtype=np.float32)
            nrm = np.array(pr["nrm"], dtype=np.float32)
            uv = np.array(pr["uv"], dtype=np.float32)
            jnt = np.array(pr["jnt"], dtype=np.uint8)
            wgt = np.array(pr["wgt"], dtype=np.float32)
            idx = np.array(pr["idx"], dtype=np.uint16)

            a_pos = add_acc(add_bv(pos.tobytes(), 34962), 5126, len(pos), "VEC3", pos.min(0).tolist(), pos.max(0).tolist())
            a_nrm = add_acc(add_bv(nrm.tobytes(), 34962), 5126, len(nrm), "VEC3")
            a_uv = add_acc(add_bv(uv.tobytes(), 34962), 5126, len(uv), "VEC2")
            a_jnt = add_acc(add_bv(jnt.tobytes(), 34962), 5121, len(jnt), "VEC4")
            a_wgt = add_acc(add_bv(wgt.tobytes(), 34962), 5126, len(wgt), "VEC4")
            a_idx = add_acc(add_bv(idx.tobytes(), 34963), 5123, len(idx), "SCALAR")

            primitives.append({
                "attributes": {"POSITION": a_pos, "NORMAL": a_nrm, "TEXCOORD_0": a_uv, "JOINTS_0": a_jnt, "WEIGHTS_0": a_wgt},
                "indices": a_idx,
                "material": mat_i,
            })
            total_v += len(pos)
            total_t += len(idx) // 3

        while len(bin_buf) % 4 != 0:
            bin_buf.append(0)

        gltf = {
            "asset": {"version": "2.0", "generator": "OverdriveCyber-DiablosWyvern-Builder"},
            "scene": 0,
            "scenes": [{"nodes": [0, 1]}],
            "nodes": [
                {"name": "DesertWyvern_Skinned", "mesh": 0, "skin": 0},
                {"name": "Root_Bone", "children": [2]},
                {"name": "Spine_Bone", "children": [3, 6, 7, 8]},
                {"name": "Neck_Bone", "children": [4]},
                {"name": "Head_Bone", "children": [5]},
                {"name": "Jaw_Bone"},
                {"name": "Wing_L_Bone"},
                {"name": "Wing_R_Bone"},
                {"name": "Tail_1_Bone", "children": [9]},
                {"name": "Tail_2_Bone", "children": [10]},
                {"name": "Tail_Club_Bone"},
            ],
            "skins": [{
                "name": "Wyvern_Armature",
                "inverseBindMatrices": acc_ibm,
                "skeleton": 1,
                "joints": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
            }],
            "buffers": [{"byteLength": len(bin_buf)}],
            "bufferViews": bv,
            "accessors": accessors,
            "images": [
                {"bufferView": bv_alb, "mimeType": "image/png", "name": "wyvern_albedo"},
                {"bufferView": bv_nrm, "mimeType": "image/png", "name": "wyvern_normal"},
                {"bufferView": bv_mr, "mimeType": "image/png", "name": "wyvern_mr"},
            ],
            "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}],
            "textures": [{"sampler": 0, "source": 0}, {"sampler": 0, "source": 1}, {"sampler": 0, "source": 2}],
            "materials": self.materials,
            "meshes": [{"name": "DesertWyvern_Mesh", "primitives": primitives}],
        }
        jb = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
        while len(jb) % 4 != 0:
            jb += b" "
        total_len = 12 + 8 + len(jb) + 8 + len(bin_buf)
        os.makedirs(os.path.dirname(out_path), exist_ok=True)
        with open(out_path, "wb") as f:
            f.write(struct.pack("<III", 0x46546C67, 2, total_len))
            f.write(struct.pack("<II", len(jb), 0x4E4F534A))
            f.write(jb)
            f.write(struct.pack("<II", len(bin_buf), 0x004E4942))
            f.write(bin_buf)
        print(f"Wrote {out_path} ({total_len/1024:.1f} KB, {total_v} verts, {total_t} tris, 10 LBS bones)")


def build_wyvern(out_path):
    alb_b, nrm_b, mr_b, r_m, ao_m, nz_m = make_wyvern_textures(512)
    materials = [
        # 0: Armored sandstone wyvern scales / horns / frill / legs
        {
            "name": "WyvernArmor",
            "pbrMetallicRoughness": {"baseColorTexture": {"index": 0}, "metallicRoughnessTexture": {"index": 2}, "metallicFactor": 1.0, "roughnessFactor": 1.0},
            "normalTexture": {"index": 1, "scale": 1.4},
            "occlusionTexture": {"index": 2, "strength": 0.9},
        },
        # 1: Dark leathery veined bat-wing membrane (double-sided, slight warm amber sheen)
        {
            "name": "WyvernWingMembrane",
            "doubleSided": True,
            "pbrMetallicRoughness": {"baseColorTexture": {"index": 0}, "metallicRoughnessTexture": {"index": 2}, "metallicFactor": 0.2, "roughnessFactor": 0.95},
            "normalTexture": {"index": 1, "scale": 1.1},
        },
        # 2: Crimson roaring maw & tongue
        {
            "name": "WyvernMawCrimson",
            "pbrMetallicRoughness": {"baseColorFactor": [0.58, 0.14, 0.16, 1.0], "metallicFactor": 0.05, "roughnessFactor": 0.28},
        },
        # 3: Glowing amber predator eye
        {
            "name": "WyvernEyeGlow",
            "pbrMetallicRoughness": {"baseColorFactor": [1.0, 0.65, 0.08, 1.0], "metallicFactor": 0.0, "roughnessFactor": 0.1},
            "emissiveFactor": [1.0, 0.58, 0.05],
        },
    ]

    mb = SkinnedMeshBuilder(materials)
    B_ROOT, B_SPINE, B_NECK, B_HEAD, B_JAW, B_WING_L, B_WING_R, B_TAIL1, B_TAIL2, B_CLUB = range(10)

    UV_SCALE = (0.02, 0.02, 0.48, 0.48)
    UV_HORN  = (0.52, 0.02, 0.98, 0.48)
    UV_MEM   = (0.02, 0.52, 0.48, 0.98)
    UV_LEG   = (0.52, 0.52, 0.98, 0.98)

    # Massive armored sandstone torso (chest -> pelvis)
    torso_pts = [[0, 0.2, -2.2], [0, 0.35, -0.6], [0, 0.65, 1.1], [0, 0.95, 2.2]]
    torso_r = [1.35, 1.65, 1.85, 1.42]
    mb.add_tube(0, torso_pts, torso_r, UV_SCALE, lambda t: ([B_SPINE, 0, 0, 0], [1, 0, 0, 0]), segs=12, cap_start=True, cap_end=True, squash_x=1.08, squash_y=0.92)

    # Arched muscular neck
    neck_pts = [[0, 0.95, 2.0], [0, 1.65, 2.95], [0, 2.35, 3.65]]
    mb.add_tube(0, neck_pts, [1.25, 1.02, 0.88], UV_SCALE, lambda t: ([B_SPINE, B_NECK, 0, 0], [round(1 - t, 3), round(t, 3), 0, 0]), segs=10, cap_end=True)

    # Head skull
    mb.add_tube(0, [[0, 2.35, 3.45], [0, 2.45, 4.35], [0, 2.25, 5.15]], [0.95, 0.88, 0.46], UV_SCALE, lambda t: ([B_HEAD, 0, 0, 0], [1, 0, 0, 0]), segs=10, cap_start=True, cap_end=True, squash_x=1.1, squash_y=0.82)

    # Wide flared spiky Diablos neck frill / crest!
    for side in (-1, 1):
        for i, ang in enumerate([0.25, 0.55, 0.85, 1.15]):
            sx = side * (0.95 + math.sin(ang) * 1.45)
            sy = 2.65 + math.cos(ang) * 1.25
            sz = 3.25 - i * 0.12
            mb.add_tube(0, [[side * 0.55, 2.35, 3.35], [sx, sy, sz], [sx * 1.18, sy + 0.35, sz - 0.15]], [0.42, 0.28, 0.04], UV_HORN, lambda t: ([B_HEAD, 0, 0, 0], [1, 0, 0, 0]), segs=6, cap_end=True)

    # Twin MASSIVE forward-curving Diablos bull horns!
    for side in (-1, 1):
        horn = [
            [side * 0.62, 2.75, 3.75],
            [side * 1.45, 3.25, 4.25],
            [side * 1.95, 3.05, 5.45],
            [side * 1.65, 3.35, 6.75],
            [side * 1.12, 4.05, 7.55],
        ]
        mb.add_tube(0, horn, [0.46, 0.38, 0.28, 0.16, 0.03], UV_HORN, lambda t: ([B_HEAD, 0, 0, 0], [1, 0, 0, 0]), segs=9, cap_start=True, cap_end=True)

        # Glowing amber eye under armored brow
        mb.add_tube(3, [[side * 0.72, 2.55, 4.18], [side * 0.82, 2.55, 4.38]], [0.16, 0.12], UV_HORN, lambda t: ([B_HEAD, 0, 0, 0], [1, 0, 0, 0]), segs=8, cap_start=True, cap_end=True)

    # Lower roaring jaw + tusks + crimson maw/tongue (bound to Jaw_Bone for facial roar!)
    mb.add_tube(0, [[0, 1.92, 3.75], [0, 1.45, 4.45], [0, 1.25, 5.05]], [0.68, 0.56, 0.26], UV_SCALE, lambda t: ([B_JAW, 0, 0, 0], [1, 0, 0, 0]), segs=8, cap_start=True, cap_end=True, squash_x=1.15, squash_y=0.55)
    mb.add_tube(2, [[0, 1.85, 3.95], [0, 1.62, 4.85]], [0.36, 0.12], UV_SCALE, lambda t: ([B_JAW, 0, 0, 0], [1, 0, 0, 0]), segs=7, cap_end=True)
    for side in (-1, 1):
        tusk = [[side * 0.52, 1.72, 4.25], [side * 0.88, 1.85, 4.85], [side * 0.72, 2.15, 5.38]]
        mb.add_tube(0, tusk, [0.16, 0.10, 0.02], UV_HORN, lambda t: ([B_JAW, 0, 0, 0], [1, 0, 0, 0]), segs=6, cap_end=True)

    # Huge sweeping bat-like wyvern wings (LBS bent across Spine -> Wing_L / Wing_R!)
    mb.add_wing(-1.0, B_WING_L, B_SPINE, UV_SCALE, UV_MEM)
    mb.add_wing(1.0, B_WING_R, B_SPINE, UV_SCALE, UV_MEM)

    # Thick clawed bipedal hind legs
    for side in (-1, 1):
        leg = [
            [side * 1.15, 0.15, -0.55],
            [side * 1.55, -1.15, -0.95],
            [side * 1.38, -2.55, -0.25],
            [side * 1.32, -2.95, 0.45],
        ]
        mb.add_tube(0, leg, [0.76, 0.56, 0.42, 0.48], UV_LEG, lambda t: ([B_ROOT, 0, 0, 0], [1, 0, 0, 0]), segs=9, cap_start=True, cap_end=True)
        for tx in (-0.35, 0.0, 0.35):
            mb.add_tube(0, [[side * 1.32 + tx, -2.95, 0.45], [side * 1.32 + tx * 1.2, -3.15, 1.15]], [0.16, 0.03], UV_HORN, lambda t: ([B_ROOT, 0, 0, 0], [1, 0, 0, 0]), segs=5, cap_end=True)

    # Long muscular tail + heavy spiked Diablos clubbed mace!
    tail_pts = [[0, 0.15, -2.1], [0, -0.15, -3.8], [0, -0.25, -5.6], [0, 0.1, -7.2], [0, 0.35, -8.4]]
    mb.add_tube(0, tail_pts, [1.15, 0.85, 0.62, 0.45, 0.38], UV_SCALE, lambda t: ([B_TAIL1, B_TAIL2, 0, 0], [round(1 - t, 3), round(t, 3), 0, 0]), segs=9, cap_end=True)
    # Heavy spiked bone club tail
    mb.add_tube(0, [[0, 0.35, -8.1], [0, 0.45, -9.1], [0, 0.45, -9.8]], [0.55, 1.05, 0.42], UV_HORN, lambda t: ([B_CLUB, 0, 0, 0], [1, 0, 0, 0]), segs=10, cap_start=True, cap_end=True)
    for ang in [0, 1.25, 2.5, 3.75, 5.0]:
        sx = math.cos(ang)
        sy = math.sin(ang)
        mb.add_tube(0, [[sx * 0.78, 0.45 + sy * 0.78, -9.0], [sx * 1.48, 0.45 + sy * 1.48, -9.05]], [0.22, 0.03], UV_HORN, lambda t: ([B_CLUB, 0, 0, 0], [1, 0, 0, 0]), segs=6, cap_end=True)

    mb.write_glb(out_path, alb_b, nrm_b, mr_b)
    print(f"  PBR stats: Rough mean={r_m:.3f}, AO mean={ao_m:.3f}, Normal NZ min={nz_m:.3f}")


if __name__ == "__main__":
    out = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "public", "models", "desert_wyvern.glb"))
    build_wyvern(out)
