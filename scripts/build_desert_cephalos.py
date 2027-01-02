#!/usr/bin/env python3
"""
Builds a smooth, organic, seamless-skin Cephalos Sand-Drake GLB (public/models/desert_cephalos.glb):
- True averaged smooth vertex normals (ZERO boxy flat facets!)
- High-resolution Catmull-Rom spline-interpolated continuous body -> neck -> hammerhead -> tail
- Curved multi-segment scalloped bat-wing membranes (no flat stiff quads!)
- 6-bone Linear Blend Skinning (Root, Head, Jaw, Wing_L, Wing_R, Tail)
- Embedded 512x512 organic mottled sand-scale & salmon-fin PBR textures (albedo, normal/bump, GGX roughness/AO)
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
    src_x = np.linspace(0.0, 1.0, len(radii))
    dst_x = np.linspace(0.0, 1.0, total_len)
    return np.interp(dst_x, src_x, radii).tolist()


def make_textures(size=512, seed=31):
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size

    # Organic sand-reptile skin with fine pores + overlapping micro-scales
    macro = gaussian_filter(rng.normal(0.5, 0.25, (size, size)).astype(np.float32), sigma=12)
    pores = gaussian_filter(rng.normal(0.0, 0.10, (size, size)).astype(np.float32), sigma=1.4)
    su = xx * 34.0
    sv = yy * 34.0 + (np.floor(su) % 2) * 0.5
    sd = np.sqrt(((su % 1.0) - 0.5) ** 2 + ((sv % 1.0) - 0.5) ** 2)
    scales = np.clip(1.0 - sd * 2.15, 0.0, 1.0)
    h_skin = np.clip(0.45 + (macro - 0.5) * 0.55 + scales * 0.32 + pores, 0.0, 1.0)

    # Ribbed fleshy salmon-red fin membrane with organic radial veins
    rays = np.sin(xx * math.pi * 32.0 + np.sin(yy * 6.0) * 0.3) * 0.26
    h_fin = np.clip(0.52 + rays + pores * 0.55, 0.0, 1.0)

    is_fin = xx >= 0.5
    h = np.where(is_fin, h_fin, h_skin)

    dhdx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * 4.5
    dhdy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * 4.5
    nx, ny, nz = -dhdx, dhdy, np.ones_like(h)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    normal_rgb = np.stack([
        (nx * inv * 0.5 + 0.5) * 255,
        (ny * inv * 0.5 + 0.5) * 255,
        (nz * inv * 0.5 + 0.5) * 255,
    ], axis=-1).clip(0, 255).astype(np.uint8)

    albedo = np.zeros((size, size, 3), dtype=np.float32)
    # Mottled warm olive-sand reptile hide (darker dorsal spots + pale warm belly)
    spot = np.clip((macro - 0.42) * 2.4, 0.0, 1.0)
    albedo[~is_fin] = np.stack([
        142 + h_skin[~is_fin] * 72 - spot[~is_fin] * 38,
        128 + h_skin[~is_fin] * 62 - spot[~is_fin] * 34,
        88 + h_skin[~is_fin] * 42 - spot[~is_fin] * 26,
    ], axis=-1)
    # Gradient sandy tan -> rich salmon-crimson webbed fin edge
    edge_t = np.clip(yy * 1.18, 0.0, 1.0)
    albedo[is_fin] = np.stack([
        180 + edge_t[is_fin] * 44 + rays[is_fin] * 22,
        136 - edge_t[is_fin] * 62 + rays[is_fin] * 18,
        92 - edge_t[is_fin] * 34 + rays[is_fin] * 14,
    ], axis=-1)

    ao = np.clip(0.42 + h * 0.68, 0.25, 1.0)
    rough = np.clip(np.where(is_fin, 0.36 + (0.55 - h) * 0.24, 0.48 + (0.5 - h) * 0.36), 0.22, 0.86)
    metal = np.full((size, size), 0.05, dtype=np.float32)
    mr = np.stack([(ao * 255).astype(np.uint8), (rough * 255).astype(np.uint8), (metal * 255).astype(np.uint8)], axis=-1)

    def to_png(arr):
        buf = io.BytesIO()
        Image.fromarray(arr).save(buf, format="PNG", optimize=True)
        return buf.getvalue()

    return to_png(np.clip(albedo, 0, 255).astype(np.uint8)), to_png(normal_rgb), to_png(mr)


class SmoothBuilder:
    def __init__(self, materials):
        self.materials = materials
        self.prims = [{"pos": [], "nrm": [], "uv": [], "jnt": [], "wgt": [], "idx": []} for _ in materials]

    def add_smooth_tube(self, mat_i, ctrl_pts, ctrl_radii, uv_rect, jnt_fn, segs=18, subdiv=3, sx=1.0, sy=1.0, cap_start=True, cap_end=True):
        """Continuous smooth-shaded organic loft with shared vertices & averaged vertex normals!"""
        pr = self.prims[mat_i]
        pts = catmull_rom_chain(ctrl_pts, subdiv)
        radii = interp_radii(ctrl_radii, len(pts))
        n = len(pts)
        u0, v0, u1, v1 = uv_rect
        base = len(pr["pos"])

        # Compute parallel-transport frame to prevent twisting along curves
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
                    # Rodrigues rotation for smooth twist-free skin!
                    side = side * cos_a + np.cross(axis, side) * sin_a + axis * np.dot(axis, side) * (1 - cos_a)
                    side /= np.linalg.norm(side) + 1e-6
                    up2 = np.cross(side, tangents[i])
            p = pts[i]
            r = radii[i]
            t_param = i / max(1, n - 1)
            j, w = jnt_fn(t_param)
            for k in range(segs):
                ang = 2.0 * math.pi * k / segs
                nrm_dir = side * (math.cos(ang) * sx) + up2 * (math.sin(ang) * sy)
                pos = p + nrm_dir * r
                nrm = nrm_dir / (np.linalg.norm(nrm_dir) + 1e-6)
                pr["pos"].append(pos.tolist())
                pr["nrm"].append(nrm.tolist())
                pr["uv"].append([u0 + (u1 - u0) * (k / segs), v0 + (v1 - v0) * t_param])
                pr["jnt"].append(j)
                pr["wgt"].append(w)

        for i in range(n - 1):
            r0 = base + i * segs
            r1 = base + (i + 1) * segs
            for k in range(segs):
                kn = (k + 1) % segs
                pr["idx"].extend([r0 + k, r0 + kn, r1 + kn, r0 + k, r1 + kn, r1 + k])

        if cap_start:
            c_idx = len(pr["pos"])
            jc, wc = jnt_fn(0.0)
            pr["pos"].append(pts[0].tolist()); pr["nrm"].append((-tangents[0]).tolist()); pr["uv"].append([(u0 + u1) * 0.5, v0]); pr["jnt"].append(jc); pr["wgt"].append(wc)
            for k in range(segs):
                pr["idx"].extend([c_idx, base + (k + 1) % segs, base + k])
        if cap_end:
            c_idx = len(pr["pos"])
            jc, wc = jnt_fn(1.0)
            last = base + (n - 1) * segs
            pr["pos"].append(pts[-1].tolist()); pr["nrm"].append(tangents[-1].tolist()); pr["uv"].append([(u0 + u1) * 0.5, v1]); pr["jnt"].append(jc); pr["wgt"].append(wc)
            for k in range(segs):
                pr["idx"].extend([c_idx, last + k, last + (k + 1) % segs])

    def add_smooth_membrane(self, mat_i, leading_pts, trailing_pts, uv_rect, jnt_fn, u_steps=10, v_steps=5):
        """Curved organic billowing webbed membrane with smooth normals (NO flat stiff quads!)."""
        pr = self.prims[mat_i]
        lead = catmull_rom_chain(leading_pts, max(2, u_steps // max(1, len(leading_pts) - 1)))
        trail = catmull_rom_chain(trailing_pts, max(2, u_steps // max(1, len(trailing_pts) - 1)))
        cols = min(len(lead), len(trail))
        u0, v0, u1, v1 = uv_rect
        base = len(pr["pos"])
        grid_pos = []
        for ic in range(cols):
            u = ic / max(1, cols - 1)
            j, w = jnt_fn(u)
            for ir in range(v_steps + 1):
                v = ir / v_steps
                p = lead[ic] * (1 - v) + trail[ic] * v
                # Subtle organic camber + scallop billow across the wing webbing
                p = p.copy()
                p[1] += math.sin(v * math.pi) * 0.08 * math.sin(u * math.pi)
                grid_pos.append(p)
                pr["pos"].append(p.tolist())
                pr["nrm"].append([0.0, 1.0, 0.0])
                pr["uv"].append([u0 + (u1 - u0) * u, v0 + (v1 - v0) * v])
                pr["jnt"].append(j)
                pr["wgt"].append(w)

        nrm_acc = np.zeros((cols * (v_steps + 1), 3), dtype=np.float32)
        for ic in range(cols - 1):
            for ir in range(v_steps):
                a = ic * (v_steps + 1) + ir
                b = (ic + 1) * (v_steps + 1) + ir
                c = b + 1
                d = a + 1
                fn = np.cross(grid_pos[b] - grid_pos[a], grid_pos[c] - grid_pos[a])
                nrm_acc[a] += fn; nrm_acc[b] += fn; nrm_acc[c] += fn; nrm_acc[d] += fn
                pr["idx"].extend([base + a, base + b, base + c, base + a, base + c, base + d])
        for idx_l in range(len(nrm_acc)):
            n = nrm_acc[idx_l]
            ln = np.linalg.norm(n)
            pr["nrm"][base + idx_l] = (n / ln).tolist() if ln > 1e-6 else [0.0, 1.0, 0.0]

    def write_glb(self, out_path, alb_b, nrm_b, mr_b):
        buf = bytearray()
        bv, acc = [], []
        def add_bv(data, target=None):
            buf.extend(b"\x00" * ((-len(buf)) % 4))
            off = len(buf); buf.extend(data)
            e = {"buffer": 0, "byteOffset": off, "byteLength": len(data)}
            if target is not None: e["target"] = target
            bv.append(e); return len(bv) - 1
        def add_acc(bvi, ct, cnt, tp, mn=None, mx=None):
            a = {"bufferView": bvi, "componentType": ct, "count": cnt, "type": tp}
            if mn is not None: a["min"] = mn; a["max"] = mx
            acc.append(a); return len(acc) - 1
        ibm = np.tile(np.eye(4, dtype=np.float32).flatten(order='F'), (6, 1)).astype(np.float32)
        a_ibm = add_acc(add_bv(ibm.tobytes()), 5126, 6, "MAT4")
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
            "asset": {"version": "2.0", "generator": "OverdriveCyber-Cephalos-Smooth-Builder"},
            "scene": 0, "scenes": [{"nodes": [0, 1]}],
            "nodes": [
                {"name": "Cephalos_Skinned", "mesh": 0, "skin": 0},
                {"name": "Root_Bone", "children": [2, 4, 5, 6]},
                {"name": "Head_Bone", "children": [3]},
                {"name": "Jaw_Bone"},
                {"name": "Wing_L_Bone"},
                {"name": "Wing_R_Bone"},
                {"name": "Tail_Bone"},
            ],
            "skins": [{"name": "Cephalos_Armature", "inverseBindMatrices": a_ibm, "skeleton": 1, "joints": [1, 2, 3, 4, 5, 6]}],
            "buffers": [{"byteLength": len(buf)}], "bufferViews": bv, "accessors": acc,
            "images": [
                {"bufferView": bv_a, "mimeType": "image/png", "name": "alb"},
                {"bufferView": bv_n, "mimeType": "image/png", "name": "nrm"},
                {"bufferView": bv_m, "mimeType": "image/png", "name": "mr"},
            ],
            "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}],
            "textures": [{"sampler": 0, "source": 0}, {"sampler": 0, "source": 1}, {"sampler": 0, "source": 2}],
            "materials": self.materials,
            "meshes": [{"name": "Cephalos_SmoothMesh", "primitives": prims}],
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


def build_cephalos(out_path):
    alb, nrm, mr = make_textures(512)
    mats = [
        {"name": "CephalosHide", "pbrMetallicRoughness": {"baseColorTexture": {"index": 0}, "metallicRoughnessTexture": {"index": 2}, "metallicFactor": 1.0, "roughnessFactor": 1.0}, "normalTexture": {"index": 1, "scale": 1.35}, "occlusionTexture": {"index": 2, "strength": 0.9}},
        {"name": "CephalosFinMembrane", "doubleSided": True, "pbrMetallicRoughness": {"baseColorTexture": {"index": 0}, "metallicRoughnessTexture": {"index": 2}, "metallicFactor": 0.08, "roughnessFactor": 0.85}, "normalTexture": {"index": 1, "scale": 1.15}},
        {"name": "CephalosMaw", "pbrMetallicRoughness": {"baseColorFactor": [0.68, 0.12, 0.16, 1.0], "metallicFactor": 0.05, "roughnessFactor": 0.22}},
        {"name": "CephalosEye", "pbrMetallicRoughness": {"baseColorFactor": [1.0, 0.84, 0.18, 1.0], "metallicFactor": 0.0, "roughnessFactor": 0.08}, "emissiveFactor": [1.0, 0.72, 0.12]},
    ]
    b = SmoothBuilder(mats)
    B_ROOT, B_HEAD, B_JAW, B_WL, B_WR, B_TAIL = range(6)
    UV_SKIN = (0.02, 0.02, 0.48, 0.98)
    UV_FIN = (0.52, 0.02, 0.98, 0.98)

    # ONE CONTINUOUS organic body spline: tail tip -> belly -> torso -> arched neck -> snout!
    spine_pts = [
        [0, -0.10, -2.05], [0, -0.18, -1.42], [0, -0.02, -0.82],
        [0, 0.08, -0.15],  [0, 0.18, 0.52],   [0, 0.30, 0.98], [0, 0.24, 1.34]
    ]
    spine_r = [0.06, 0.14, 0.24, 0.42, 0.34, 0.22, 0.19]
    b.add_smooth_tube(0, spine_pts, spine_r, UV_SKIN, lambda t: ([B_TAIL, B_ROOT, B_HEAD, 0], [max(0, 1 - t * 3), max(0, 1 - abs(t - 0.55) * 3), max(0, (t - 0.7) * 3.3), 0]), segs=18, subdiv=3, sx=1.05, sy=0.86)

    # Smooth sculpted hammerhead T-lobe seamlessly blending into skull
    b.add_smooth_tube(0, [[-0.72, 0.24, 1.20], [-0.34, 0.28, 1.34], [0, 0.28, 1.40], [0.34, 0.28, 1.34], [0.72, 0.24, 1.20]],
                      [0.09, 0.19, 0.24, 0.19, 0.09], UV_SKIN, lambda t: ([B_HEAD, 0, 0, 0], [1, 0, 0, 0]), segs=14, subdiv=3, sy=0.44)

    # Smooth open crimson maw under hammerhead
    b.add_smooth_tube(2, [[0, 0.10, 1.05], [0, 0.06, 1.24]], [0.18, 0.14], UV_SKIN, lambda t: ([B_JAW, 0, 0, 0], [1, 0, 0, 0]), segs=12, subdiv=2, sx=1.15, sy=0.55)

    # Smooth glossy amber eyes
    for s in (-1, 1):
        b.add_smooth_tube(3, [[s * 0.46, 0.27, 1.32], [s * 0.50, 0.27, 1.38]], [0.065, 0.045], UV_SKIN, lambda t: ([B_HEAD, 0, 0, 0], [1, 0, 0, 0]), segs=10, subdiv=2)

    # Smooth curved dorsal sand-fin with salmon-red webbing
    b.add_smooth_membrane(1, [[0, 0.28, 0.38], [0, 0.92, 0.08], [0, 1.16, -0.14]], [[0, 0.18, -0.52], [0, 0.42, -0.36], [0, 0.72, -0.26]], UV_FIN, lambda u: ([B_ROOT, 0, 0, 0], [1, 0, 0, 0]), u_steps=8, v_steps=4)

    # Smooth billowing pectoral bat-fin wings + organic leading fin rays!
    for s, wb in [(-1, B_WL), (1, B_WR)]:
        lead = [[s * 0.24, 0.18, 0.48], [s * 0.92, 0.38, 0.34], [s * 1.58, 0.52, 0.16], [s * 2.12, 0.44, -0.02]]
        trail = [[s * 0.22, -0.02, -0.34], [s * 0.85, 0.04, -0.46], [s * 1.48, 0.14, -0.58], [s * 1.92, 0.22, -0.52]]
        b.add_smooth_tube(0, lead, [0.13, 0.10, 0.07, 0.025], UV_SKIN, lambda t: ([B_ROOT, wb, 0, 0], [round(max(0, 1 - t * 1.5), 3), round(min(1, t * 1.5), 3), 0, 0]), segs=10, subdiv=3)
        b.add_smooth_membrane(1, lead, trail, UV_FIN, lambda u: ([B_ROOT, wb, 0, 0], [round(max(0, 1 - u * 1.3), 3), round(min(1, u * 1.3), 3), 0, 0]), u_steps=10, v_steps=5)

    # Broad curved scalloped caudal tail fin
    b.add_smooth_membrane(1, [[0, -0.08, -1.68], [0, 0.38, -2.18], [0, 0.62, -2.48]], [[0, -0.18, -1.72], [0, -0.38, -2.18], [0, -0.48, -2.42]], UV_FIN, lambda u: ([B_TAIL, 0, 0, 0], [1, 0, 0, 0]), u_steps=8, v_steps=4)

    # Smooth muscular dangling clawed hind legs
    for s in (-1, 1):
        b.add_smooth_tube(0, [[s * 0.20, -0.08, -0.22], [s * 0.34, -0.42, -0.42], [s * 0.28, -0.78, -0.18], [s * 0.26, -0.92, -0.02]],
                          [0.16, 0.11, 0.075, 0.03], UV_SKIN, lambda t: ([B_ROOT, 0, 0, 0], [1, 0, 0, 0]), segs=10, subdiv=3)

    b.write_glb(out_path, alb, nrm, mr)


if __name__ == "__main__":
    build_cephalos(os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "public", "models", "desert_cephalos.glb")))
