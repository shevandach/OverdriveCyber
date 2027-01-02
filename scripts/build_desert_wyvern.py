#!/usr/bin/env python3
"""
Builds a smooth, organic, realistic-skin Diablos-inspired Desert Wyvern GLB (public/models/desert_wyvern.glb):
- True averaged smooth vertex normals + Rodrigues twist-free parallel transport (ZERO boxy flat facets!)
- ONE continuous organic spine loft: spiked tail -> muscular torso -> arched neck -> skull!
- Curved billowing double-sided bat-wing membranes (no flat stiff quads!)
- 10-bone Linear Blend Skinning (Root, Spine, Neck, Head, Jaw, Wing_L, Wing_R, Tail_1, Tail_2, Tail_Club)
- Embedded 512x512 organic PBR scale/horn/vein atlas (albedo, tangent-space normal/bump, GGX roughness + AO)
"""
import io
import json
import math
import os
import struct
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter


def catmull_rom_chain(pts, subdivisions=3):
    pts = [np.array(p, dtype=np.float32) for p in pts]
    if len(pts) < 2:
        return pts
    ext = [pts[0] + (pts[0] - pts[1])] + pts + [pts[-1] + (pts[-1] - pts[-2])]
    out = []
    for i in range(1, len(ext) - 2):
        p0, p1, p2, p3 = ext[i - 1], ext[i], ext[i + 1], ext[i + 2]
        for s in range(subdivisions):
            t = s / subdivisions
            t2, t3 = t * t, t * t * t
            p = 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
            out.append(p)
    out.append(pts[-1])
    return out


def interp_radii(radii, total_len):
    return np.interp(np.linspace(0.0, 1.0, total_len), np.linspace(0.0, 1.0, len(radii)), radii).tolist()


def make_wyvern_textures(size=512, seed=21):
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size

    h = np.full((size, size), 0.52, dtype=np.float32)
    h += gaussian_filter(rng.normal(0, 0.14, (size, size)).astype(np.float32), sigma=10)
    pores = gaussian_filter(rng.normal(0, 0.08, (size, size)).astype(np.float32), sigma=1.2)

    q0 = (xx < 0.5) & (yy < 0.5)
    su = xx * 26.0
    sv = yy * 28.0 + (np.floor(su) % 2) * 0.5
    d_scale = np.sqrt(((su % 1.0) - 0.5) ** 2 + ((sv % 1.0) - 0.5) ** 2)
    scales = np.clip(1.0 - d_scale * 2.15, 0.0, 1.0)
    h = np.where(q0, 0.34 + scales * 0.52 + pores, h)

    q1 = (xx >= 0.5) & (yy < 0.5)
    striations = np.sin(xx * math.pi * 64.0 + np.sin(yy * math.pi * 12.0) * 1.6) * 0.24
    rings = np.sin(yy * math.pi * 30.0) * 0.16
    h = np.where(q1, 0.54 + striations + rings + pores * 0.4, h)

    q2 = (xx < 0.5) & (yy >= 0.5)
    veins = np.exp(-((np.abs(np.sin(xx * math.pi * 16.0 + yy * 3.2))) ** 2) / 0.015) * 0.30
    wrinkles = np.sin(yy * math.pi * 44.0) * 0.09
    h = np.where(q2, 0.44 + veins + wrinkles + pores * 0.5, h)

    q3 = (xx >= 0.5) & (yy >= 0.5)
    crag = gaussian_filter(rng.normal(0.5, 0.26, (size, size)).astype(np.float32), sigma=2.0)
    h = np.where(q3, crag + pores, h)
    h = np.clip(h, 0.0, 1.0)

    dhdx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * 4.2
    dhdy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * 4.2
    nx, ny, nz = -dhdx, dhdy, np.ones_like(h)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    normal_rgb = np.stack([(nx * inv * 0.5 + 0.5) * 255, (ny * inv * 0.5 + 0.5) * 255, (nz * inv * 0.5 + 0.5) * 255], axis=-1).clip(0, 255).astype(np.uint8)

    albedo = np.zeros((size, size, 3), dtype=np.float32)
    albedo[q0] = np.stack([168 + h[q0] * 58, 132 + h[q0] * 46, 84 + h[q0] * 32], axis=-1)
    albedo[q1] = np.stack([128 + h[q1] * 82, 104 + h[q1] * 68, 70 + h[q1] * 46], axis=-1)
    albedo[q2] = np.stack([66 + h[q2] * 46, 48 + h[q2] * 32, 36 + h[q2] * 24], axis=-1)
    albedo[q3] = np.stack([80 + h[q3] * 46, 72 + h[q3] * 40, 64 + h[q3] * 34], axis=-1)

    ao = np.clip(0.42 + h * 0.68, 0.25, 1.0)
    rough = np.where(q1, 0.38 + (0.6 - h) * 0.34, 0.56 + (0.55 - h) * 0.34)
    rough = np.where(q2, 0.48 + (0.5 - h) * 0.24, rough)
    rough = np.clip(rough, 0.24, 0.88)
    metal = np.where(q1, 0.14, 0.05)
    mr = np.stack([(ao * 255).astype(np.uint8), (rough * 255).astype(np.uint8), (metal * 255).astype(np.uint8)], axis=-1)

    def to_png(arr):
        buf = io.BytesIO()
        Image.fromarray(arr).save(buf, format="PNG", optimize=True)
        return buf.getvalue()

    return to_png(np.clip(albedo, 0, 255).astype(np.uint8)), to_png(normal_rgb), to_png(mr)


class SmoothWyvernBuilder:
    def __init__(self, materials):
        self.materials = materials
        self.prims = [{"pos": [], "nrm": [], "uv": [], "jnt": [], "wgt": [], "idx": []} for _ in materials]

    def add_smooth_tube(self, mat_i, ctrl_pts, ctrl_radii, uv_rect, jnt_fn, segs=18, subdiv=3, sx=1.0, sy=1.0, cap_start=True, cap_end=True):
        pr = self.prims[mat_i]
        pts = catmull_rom_chain(ctrl_pts, subdiv)
        radii = interp_radii(ctrl_radii, len(pts))
        n = len(pts)
        u0, v0, u1, v1 = uv_rect
        base = len(pr["pos"])

        tangents = []
        for i in range(n):
            t = (pts[1] - pts[0]) if i == 0 else ((pts[-1] - pts[-2]) if i == n - 1 else (pts[i + 1] - pts[i - 1]))
            tangents.append(t / (np.linalg.norm(t) + 1e-6))

        up = np.array([0.0, 1.0, 0.0], dtype=np.float32)
        if abs(np.dot(tangents[0], up)) > 0.9:
            up = np.array([1.0, 0.0, 0.0], dtype=np.float32)
        side = np.cross(tangents[0], up); side /= np.linalg.norm(side) + 1e-6
        up2 = np.cross(side, tangents[0])

        for i in range(n):
            if i > 0:
                axis = np.cross(tangents[i - 1], tangents[i])
                sin_a = np.linalg.norm(axis)
                if sin_a > 1e-5:
                    axis /= sin_a
                    cos_a = float(np.clip(np.dot(tangents[i - 1], tangents[i]), -1.0, 1.0))
                    side = side * cos_a + np.cross(axis, side) * sin_a + axis * np.dot(axis, side) * (1 - cos_a)
                    side /= np.linalg.norm(side) + 1e-6
                    up2 = np.cross(side, tangents[i])
            p, r = pts[i], radii[i]
            tp = i / max(1, n - 1)
            j, w = jnt_fn(tp)
            for k in range(segs):
                ang = 2.0 * math.pi * k / segs
                nrm_dir = side * (math.cos(ang) * sx) + up2 * (math.sin(ang) * sy)
                pos = p + nrm_dir * r
                nrm = nrm_dir / (np.linalg.norm(nrm_dir) + 1e-6)
                pr["pos"].append(pos.tolist())
                pr["nrm"].append(nrm.tolist())
                pr["uv"].append([u0 + (u1 - u0) * (k / segs), v0 + (v1 - v0) * tp])
                pr["jnt"].append(j)
                pr["wgt"].append(w)

        for i in range(n - 1):
            r0 = base + i * segs
            r1 = base + (i + 1) * segs
            for k in range(segs):
                kn = (k + 1) % segs
                pr["idx"].extend([r0 + k, r0 + kn, r1 + kn, r0 + k, r1 + kn, r1 + k])
        if cap_start:
            c = len(pr["pos"]); j, w = jnt_fn(0.0)
            pr["pos"].append(pts[0].tolist()); pr["nrm"].append((-tangents[0]).tolist()); pr["uv"].append([(u0 + u1) * 0.5, v0]); pr["jnt"].append(j); pr["wgt"].append(w)
            for k in range(segs): pr["idx"].extend([c, base + (k + 1) % segs, base + k])
        if cap_end:
            c = len(pr["pos"]); j, w = jnt_fn(1.0); last = base + (n - 1) * segs
            pr["pos"].append(pts[-1].tolist()); pr["nrm"].append(tangents[-1].tolist()); pr["uv"].append([(u0 + u1) * 0.5, v1]); pr["jnt"].append(j); pr["wgt"].append(w)
            for k in range(segs): pr["idx"].extend([c, last + k, last + (k + 1) % segs])

    def add_smooth_membrane(self, mat_i, leading_pts, trailing_pts, uv_rect, jnt_fn, u_steps=12, v_steps=5):
        pr = self.prims[mat_i]
        lead = catmull_rom_chain(leading_pts, max(2, u_steps // max(1, len(leading_pts) - 1)))
        trail = catmull_rom_chain(trailing_pts, max(2, u_steps // max(1, len(trailing_pts) - 1)))
        cols = min(len(lead), len(trail))
        u0, v0, u1, v1 = uv_rect
        base = len(pr["pos"])
        gpos = []
        for ic in range(cols):
            u = ic / max(1, cols - 1)
            j, w = jnt_fn(u)
            for ir in range(v_steps + 1):
                v = ir / v_steps
                p = lead[ic] * (1 - v) + trail[ic] * v
                p = p.copy()
                p[1] += math.sin(v * math.pi) * 0.28 * math.sin(u * math.pi)
                gpos.append(p)
                pr["pos"].append(p.tolist())
                pr["nrm"].append([0.0, 1.0, 0.0])
                pr["uv"].append([u0 + (u1 - u0) * u, v0 + (v1 - v0) * v])
                pr["jnt"].append(j)
                pr["wgt"].append(w)
        nrm_acc = np.zeros((cols * (v_steps + 1), 3), dtype=np.float32)
        for ic in range(cols - 1):
            for ir in range(v_steps):
                a = ic * (v_steps + 1) + ir; b = (ic + 1) * (v_steps + 1) + ir; c = b + 1; d = a + 1
                fn = np.cross(gpos[b] - gpos[a], gpos[c] - gpos[a])
                nrm_acc[a] += fn; nrm_acc[b] += fn; nrm_acc[c] += fn; nrm_acc[d] += fn
                pr["idx"].extend([base + a, base + b, base + c, base + a, base + c, base + d])
        for i in range(len(nrm_acc)):
            n = nrm_acc[i]; ln = np.linalg.norm(n)
            pr["nrm"][base + i] = (n / ln).tolist() if ln > 1e-6 else [0.0, 1.0, 0.0]

    def write_glb(self, out_path, alb_b, nrm_b, mr_b):
        buf = bytearray(); bv, acc = [], []
        def add_bv(data, target=None):
            buf.extend(b"\x00" * ((-len(buf)) % 4)); off = len(buf); buf.extend(data)
            e = {"buffer": 0, "byteOffset": off, "byteLength": len(data)}
            if target is not None: e["target"] = target
            bv.append(e); return len(bv) - 1
        def add_acc(bvi, ct, cnt, tp, mn=None, mx=None):
            a = {"bufferView": bvi, "componentType": ct, "count": cnt, "type": tp}
            if mn is not None: a["min"] = mn; a["max"] = mx
            acc.append(a); return len(acc) - 1
        ibm = np.tile(np.eye(4, dtype=np.float32).flatten(order='F'), (10, 1)).astype(np.float32)
        a_ibm = add_acc(add_bv(ibm.tobytes()), 5126, 10, "MAT4")
        bv_a, bv_n, bv_m = add_bv(alb_b), add_bv(nrm_b), add_bv(mr_b)
        prims, tv, tt = [], 0, 0
        for mi, pr in enumerate(self.prims):
            if not pr["pos"]: continue
            pos = np.array(pr["pos"], np.float32); nrm = np.array(pr["nrm"], np.float32)
            uv = np.array(pr["uv"], np.float32); jnt = np.array(pr["jnt"], np.uint8)
            wgt = np.array(pr["wgt"], np.float32); idx = np.array(pr["idx"], np.uint16)
            prims.append({
                "attributes": {
                    "POSITION": add_acc(add_bv(pos.tobytes(), 34962), 5126, len(pos), "VEC3", pos.min(0).tolist(), pos.max(0).tolist()),
                    "NORMAL": add_acc(add_bv(nrm.tobytes(), 34962), 5126, len(nrm), "VEC3"),
                    "TEXCOORD_0": add_acc(add_bv(uv.tobytes(), 34962), 5126, len(uv), "VEC2"),
                    "JOINTS_0": add_acc(add_bv(jnt.tobytes(), 34962), 5121, len(jnt), "VEC4"),
                    "WEIGHTS_0": add_acc(add_bv(wgt.tobytes(), 34962), 5126, len(wgt), "VEC4"),
                },
                "indices": add_acc(add_bv(idx.tobytes(), 34963), 5123, len(idx), "SCALAR"),
                "material": mi,
            })
            tv += len(pos); tt += len(idx) // 3
        buf.extend(b"\x00" * ((-len(buf)) % 4))
        gltf = {
            "asset": {"version": "2.0", "generator": "OverdriveCyber-DiablosWyvern-Smooth"},
            "scene": 0, "scenes": [{"nodes": [0, 1]}],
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
            "skins": [{"name": "Wyvern_Armature", "inverseBindMatrices": a_ibm, "skeleton": 1, "joints": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]}],
            "buffers": [{"byteLength": len(buf)}], "bufferViews": bv, "accessors": acc,
            "images": [{"bufferView": bv_a, "mimeType": "image/png", "name": "alb"}, {"bufferView": bv_n, "mimeType": "image/png", "name": "nrm"}, {"bufferView": bv_m, "mimeType": "image/png", "name": "mr"}],
            "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}],
            "textures": [{"sampler": 0, "source": 0}, {"sampler": 0, "source": 1}, {"sampler": 0, "source": 2}],
            "materials": self.materials,
            "meshes": [{"name": "DesertWyvern_SmoothMesh", "primitives": prims}],
        }
        jb = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
        jb += b" " * ((-len(jb)) % 4)
        total = 12 + 8 + len(jb) + 8 + len(buf)
        os.makedirs(os.path.dirname(out_path), exist_ok=True)
        with open(out_path, "wb") as f:
            f.write(struct.pack("<III", 0x46546C67, 2, total))
            f.write(struct.pack("<II", len(jb), 0x4E4F534A)); f.write(jb)
            f.write(struct.pack("<II", len(buf), 0x004E4942)); f.write(buf)
        print(f"Wrote {out_path} ({total/1024:.1f} KB, {tv} verts, {tt} tris, smooth normals)")


def build_wyvern(out_path):
    alb, nrm, mr = make_wyvern_textures(512)
    mats = [
        {"name": "WyvernArmor", "pbrMetallicRoughness": {"baseColorTexture": {"index": 0}, "metallicRoughnessTexture": {"index": 2}, "metallicFactor": 1.0, "roughnessFactor": 1.0}, "normalTexture": {"index": 1, "scale": 1.45}, "occlusionTexture": {"index": 2, "strength": 0.9}},
        {"name": "WyvernWingMembrane", "doubleSided": True, "pbrMetallicRoughness": {"baseColorTexture": {"index": 0}, "metallicRoughnessTexture": {"index": 2}, "metallicFactor": 0.12, "roughnessFactor": 0.9}, "normalTexture": {"index": 1, "scale": 1.2}},
        {"name": "WyvernMawCrimson", "pbrMetallicRoughness": {"baseColorFactor": [0.60, 0.12, 0.15, 1.0], "metallicFactor": 0.04, "roughnessFactor": 0.24}},
        {"name": "WyvernEyeGlow", "pbrMetallicRoughness": {"baseColorFactor": [1.0, 0.65, 0.08, 1.0], "metallicFactor": 0.0, "roughnessFactor": 0.08}, "emissiveFactor": [1.0, 0.58, 0.06]},
    ]
    mb = SmoothWyvernBuilder(mats)
    B_ROOT, B_SPINE, B_NECK, B_HEAD, B_JAW, B_WING_L, B_WING_R, B_TAIL1, B_TAIL2, B_CLUB = range(10)
    UV_SCALE = (0.02, 0.02, 0.48, 0.48)
    UV_HORN  = (0.52, 0.02, 0.98, 0.48)
    UV_MEM   = (0.02, 0.52, 0.48, 0.98)
    UV_LEG   = (0.52, 0.52, 0.98, 0.98)

    # ONE CONTINUOUS organic body spline: tail -> pelvis -> torso -> arched neck -> head -> snout!
    spine_pts = [
        [0, 0.42, -9.2], [0, 0.15, -7.2], [0, -0.22, -5.2], [0, -0.05, -2.6],
        [0, 0.32, -0.6], [0, 0.72, 1.15], [0, 1.25, 2.25], [0, 2.05, 3.25],
        [0, 2.45, 4.15], [0, 2.25, 5.15],
    ]
    spine_r = [0.42, 0.58, 0.78, 1.25, 1.72, 1.88, 1.38, 0.96, 0.88, 0.44]
    def spine_jnt(t):
        if t < 0.28: return ([B_TAIL2, B_TAIL1, 0, 0], [round(1 - t / 0.28, 3), round(t / 0.28, 3), 0, 0])
        if t < 0.65: return ([B_SPINE, 0, 0, 0], [1, 0, 0, 0])
        if t < 0.82: u = (t - 0.65) / 0.17; return ([B_SPINE, B_NECK, 0, 0], [round(1 - u, 3), round(u, 3), 0, 0])
        u = min(1.0, (t - 0.82) / 0.18); return ([B_NECK, B_HEAD, 0, 0], [round(1 - u, 3), round(u, 3), 0, 0])
    mb.add_smooth_tube(0, spine_pts, spine_r, UV_SCALE, spine_jnt, segs=20, subdiv=3, sx=1.08, sy=0.92)

    # Flared smooth Diablos neck frill spikes
    for side in (-1, 1):
        for i, ang in enumerate([0.28, 0.58, 0.88, 1.18]):
            sx = side * (1.0 + math.sin(ang) * 1.48)
            sy = 2.65 + math.cos(ang) * 1.28
            sz = 3.28 - i * 0.12
            mb.add_smooth_tube(0, [[side * 0.52, 2.32, 3.32], [sx, sy, sz], [sx * 1.15, sy + 0.34, sz - 0.12]], [0.42, 0.26, 0.04], UV_HORN, lambda t: ([B_HEAD, 0, 0, 0], [1, 0, 0, 0]), segs=10, subdiv=2)

    # Smooth massive curved forward Diablos bull horns
    for side in (-1, 1):
        horn = [[side * 0.62, 2.72, 3.72], [side * 1.48, 3.28, 4.30], [side * 1.98, 3.05, 5.52], [side * 1.65, 3.38, 6.82], [side * 1.12, 4.08, 7.62]]
        mb.add_smooth_tube(0, horn, [0.48, 0.39, 0.29, 0.17, 0.03], UV_HORN, lambda t: ([B_HEAD, 0, 0, 0], [1, 0, 0, 0]), segs=14, subdiv=3)
        mb.add_smooth_tube(3, [[side * 0.72, 2.55, 4.22], [side * 0.82, 2.55, 4.42]], [0.16, 0.11], UV_HORN, lambda t: ([B_HEAD, 0, 0, 0], [1, 0, 0, 0]), segs=10, subdiv=2)

    # Smooth lower roaring jaw + crimson tongue + curved tusks
    mb.add_smooth_tube(0, [[0, 1.92, 3.72], [0, 1.48, 4.48], [0, 1.26, 5.10]], [0.70, 0.56, 0.24], UV_SCALE, lambda t: ([B_JAW, 0, 0, 0], [1, 0, 0, 0]), segs=12, subdiv=2, sx=1.12, sy=0.55)
    mb.add_smooth_tube(2, [[0, 1.84, 3.92], [0, 1.60, 4.86]], [0.36, 0.12], UV_SCALE, lambda t: ([B_JAW, 0, 0, 0], [1, 0, 0, 0]), segs=10, subdiv=2)
    for side in (-1, 1):
        mb.add_smooth_tube(0, [[side * 0.52, 1.72, 4.22], [side * 0.88, 1.86, 4.88], [side * 0.70, 2.18, 5.42]], [0.16, 0.10, 0.02], UV_HORN, lambda t: ([B_JAW, 0, 0, 0], [1, 0, 0, 0]), segs=8, subdiv=2)

    # Smooth billowing bat-like wyvern wings
    for side, wb in [(-1.0, B_WING_L), (1.0, B_WING_R)]:
        lead = [[side * 1.4, 0.85, 0.85], [side * 3.45, 2.22, 0.65], [side * 5.65, 2.92, 1.38], [side * 8.35, 1.72, -0.35]]
        trail = [[side * 1.3, 0.15, -0.95], [side * 3.85, -0.15, -2.55], [side * 6.25, 0.35, -2.85], [side * 8.55, 0.85, -1.92]]
        mb.add_smooth_tube(0, lead, [0.72, 0.50, 0.42, 0.13], UV_SCALE, lambda t: ([B_SPINE, wb, 0, 0], [round(max(0, 1 - t * 1.5), 3), round(min(1, t * 1.5), 3), 0, 0]), segs=14, subdiv=3)
        mb.add_smooth_membrane(1, lead, trail, UV_MEM, lambda u: ([B_SPINE, wb, 0, 0], [round(max(0, 1 - u * 1.4), 3), round(min(1, u * 1.4), 3), 0, 0]), u_steps=14, v_steps=6)

    # Muscular smooth bipedal hind legs + claws
    for side in (-1, 1):
        leg = [[side * 1.15, 0.18, -0.55], [side * 1.58, -1.12, -0.95], [side * 1.38, -2.55, -0.22], [side * 1.32, -2.95, 0.50]]
        mb.add_smooth_tube(0, leg, [0.80, 0.58, 0.42, 0.48], UV_LEG, lambda t: ([B_ROOT, 0, 0, 0], [1, 0, 0, 0]), segs=14, subdiv=3)
        for tx in (-0.35, 0.0, 0.35):
            mb.add_smooth_tube(0, [[side * 1.32 + tx, -2.95, 0.48], [side * 1.32 + tx * 1.2, -3.15, 1.18]], [0.16, 0.03], UV_HORN, lambda t: ([B_ROOT, 0, 0, 0], [1, 0, 0, 0]), segs=8, subdiv=2)

    # Heavy spiked bone club tail
    mb.add_smooth_tube(0, [[0, 0.38, -8.3], [0, 0.46, -9.2], [0, 0.46, -9.9]], [0.58, 1.08, 0.42], UV_HORN, lambda t: ([B_CLUB, 0, 0, 0], [1, 0, 0, 0]), segs=16, subdiv=2)
    for ang in [0, 1.25, 2.5, 3.75, 5.0]:
        sx, sy = math.cos(ang), math.sin(ang)
        mb.add_smooth_tube(0, [[sx * 0.78, 0.46 + sy * 0.78, -9.1], [sx * 1.52, 0.46 + sy * 1.52, -9.15]], [0.22, 0.03], UV_HORN, lambda t: ([B_CLUB, 0, 0, 0], [1, 0, 0, 0]), segs=8, subdiv=2)

    mb.write_glb(out_path, alb, nrm, mr)


if __name__ == "__main__":
    build_wyvern(os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "public", "models", "desert_wyvern.glb")))
