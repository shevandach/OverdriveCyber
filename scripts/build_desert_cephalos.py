#!/usr/bin/env python3
"""
Builds a rigged Cephalos/Cephadrome hammerhead desert flying drake GLB (public/models/desert_cephalos.glb):
- 6-bone Linear Blend Skinning (LBS): Root, Head, Jaw, Wing_L, Wing_R, Tail
- Embedded 256x256 PBR textures: mottled sand-olive hide, salmon-pink scalloped ribbed fin membranes,
  tangent-space normal/bump map, GGX roughness + ambient occlusion.
"""
import io
import json
import math
import os
import struct
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter


def make_textures(size=256, seed=31):
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size

    mottle = gaussian_filter(rng.normal(0.5, 0.24, (size, size)).astype(np.float32), sigma=6)
    fine = gaussian_filter(rng.normal(0.0, 0.08, (size, size)).astype(np.float32), sigma=1.8)
    h_skin = np.clip(0.5 + (mottle - 0.5) * 0.8 + fine, 0.0, 1.0)

    rays = np.sin(xx * math.pi * 26.0) * 0.24
    h_fin = np.clip(0.52 + rays + fine * 0.5, 0.0, 1.0)

    is_fin = xx >= 0.5
    h = np.where(is_fin, h_fin, h_skin)

    dhdx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * 3.8
    dhdy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * 3.8
    nx, ny, nz = -dhdx, dhdy, np.ones_like(h)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    normal_rgb = np.stack([
        (nx * inv * 0.5 + 0.5) * 255,
        (ny * inv * 0.5 + 0.5) * 255,
        (nz * inv * 0.5 + 0.5) * 255,
    ], axis=-1).clip(0, 255).astype(np.uint8)

    # Albedo: mottled sand-olive hide (left) + gradient tan->salmon-red scalloped fin (right)
    albedo = np.zeros((size, size, 3), dtype=np.float32)
    albedo[~is_fin] = np.stack([
        128 + h_skin[~is_fin] * 78,
        118 + h_skin[~is_fin] * 68,
        82 + h_skin[~is_fin] * 48,
    ], axis=-1)
    edge_t = np.clip(yy * 1.15, 0.0, 1.0)
    albedo[is_fin] = np.stack([
        175 + edge_t[is_fin] * 45 + rays[is_fin] * 25,
        138 - edge_t[is_fin] * 58 + rays[is_fin] * 20,
        92 - edge_t[is_fin] * 28 + rays[is_fin] * 14,
    ], axis=-1)

    ao = np.clip(0.5 + h * 0.55, 0.3, 1.0)
    rough = np.clip(np.where(is_fin, 0.42 + (0.52 - h) * 0.25, 0.58 + (0.5 - h) * 0.3), 0.24, 0.88)
    metal = np.full((size, size), 0.08, dtype=np.float32)
    mr = np.stack([(ao * 255).astype(np.uint8), (rough * 255).astype(np.uint8), (metal * 255).astype(np.uint8)], axis=-1)

    def to_png(arr):
        buf = io.BytesIO()
        Image.fromarray(arr).save(buf, format="PNG", optimize=True)
        return buf.getvalue()

    return (
        to_png(np.clip(albedo, 0, 255).astype(np.uint8)),
        to_png(normal_rgb),
        to_png(mr),
    )


class Builder:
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

    def add_tube(self, mat_i, points, radii, uv_rect, jnt_fn, segs=8, cap_start=False, cap_end=False, sx=1.0, sy=1.0):
        rings, jw = [], []
        n = len(points)
        for i in range(n):
            p = np.array(points[i], dtype=np.float32)
            t = (np.array(points[1]) - p) if i == 0 else ((p - np.array(points[-2])) if i == n - 1 else (np.array(points[i + 1]) - np.array(points[i - 1])))
            t = t / (np.linalg.norm(t) + 1e-6)
            up = np.array([0.0, 1.0, 0.0], dtype=np.float32)
            if abs(np.dot(t, up)) > 0.92:
                up = np.array([1.0, 0.0, 0.0], dtype=np.float32)
            side = np.cross(t, up); side /= np.linalg.norm(side) + 1e-6
            up2 = np.cross(side, t)
            r = radii[i]
            rings.append([(p + side * (math.cos(2 * math.pi * j / segs) * r * sx) + up2 * (math.sin(2 * math.pi * j / segs) * r * sy)).tolist() for j in range(segs)])
            jw.append(jnt_fn(i / max(1, n - 1)))
        u0, v0, u1, v1 = uv_rect
        for i in range(n - 1):
            jc, wc = jw[i]
            for j in range(segs):
                jn = (j + 1) % segs
                self.add_quad(mat_i, rings[i][j], rings[i][jn], rings[i + 1][jn], rings[i + 1][j],
                              (u0 + (u1 - u0) * (j / segs), v0 + (v1 - v0) * (i / max(1, n - 1)), u0 + (u1 - u0) * ((j + 1) / segs), v0 + (v1 - v0) * ((i + 1) / max(1, n - 1))),
                              jc, wc)
        if cap_start:
            c, (jc, wc) = points[0], jw[0]
            for j in range(segs):
                self.add_quad(mat_i, c, rings[0][(j + 1) % segs], rings[0][j], c, uv_rect, jc, wc)
        if cap_end:
            c, (jc, wc) = points[-1], jw[-1]
            for j in range(segs):
                self.add_quad(mat_i, c, rings[-1][j], rings[-1][(j + 1) % segs], c, uv_rect, jc, wc)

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
            "asset": {"version": "2.0", "generator": "OverdriveCyber-Cephalos-Builder"},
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
            "meshes": [{"name": "Cephalos_Mesh", "primitives": prims}],
        }
        jb = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
        jb += b" " * ((-len(jb)) % 4)
        total = 12 + 8 + len(jb) + 8 + len(buf)
        os.makedirs(os.path.dirname(out_path), exist_ok=True)
        with open(out_path, "wb") as f:
            f.write(struct.pack("<III", 0x46546C67, 2, total))
            f.write(struct.pack("<II", len(jb), 0x4E4F534A)); f.write(jb)
            f.write(struct.pack("<II", len(buf), 0x004E4942)); f.write(buf)
        print(f"Wrote {out_path} ({total/1024:.1f} KB, {tv} verts, {tt} tris, 6 LBS bones)")


def build_cephalos(out_path):
    alb, nrm, mr = make_textures(256)
    mats = [
        {"name": "CephalosHide", "pbrMetallicRoughness": {"baseColorTexture": {"index": 0}, "metallicRoughnessTexture": {"index": 2}, "metallicFactor": 1.0, "roughnessFactor": 1.0}, "normalTexture": {"index": 1, "scale": 1.25}, "occlusionTexture": {"index": 2, "strength": 0.85}},
        {"name": "CephalosFinMembrane", "doubleSided": True, "pbrMetallicRoughness": {"baseColorTexture": {"index": 0}, "metallicRoughnessTexture": {"index": 2}, "metallicFactor": 0.1, "roughnessFactor": 0.9}, "normalTexture": {"index": 1, "scale": 1.0}},
        {"name": "CephalosMaw", "pbrMetallicRoughness": {"baseColorFactor": [0.68, 0.12, 0.16, 1.0], "metallicFactor": 0.05, "roughnessFactor": 0.25}},
        {"name": "CephalosEye", "pbrMetallicRoughness": {"baseColorFactor": [1.0, 0.82, 0.18, 1.0], "metallicFactor": 0.0, "roughnessFactor": 0.1}, "emissiveFactor": [1.0, 0.72, 0.12]},
    ]
    b = Builder(mats)
    B_ROOT, B_HEAD, B_JAW, B_WL, B_WR, B_TAIL = range(6)
    UV_SKIN = (0.02, 0.02, 0.48, 0.98)
    UV_FIN = (0.52, 0.02, 0.98, 0.98)

    # Streamlined sand-shark body
    b.add_tube(0, [[0, 0, -0.95], [0, 0.05, -0.15], [0, 0.15, 0.62]], [0.22, 0.38, 0.30], UV_SKIN, lambda t: ([B_ROOT, 0, 0, 0], [1, 0, 0, 0]), segs=8, cap_start=True, cap_end=True, sx=1.0, sy=0.82)
    # Arched neck + signature flat hammerhead/T-head!
    b.add_tube(0, [[0, 0.15, 0.55], [0, 0.28, 0.98], [0, 0.22, 1.28]], [0.26, 0.20, 0.18], UV_SKIN, lambda t: ([B_ROOT, B_HEAD, 0, 0], [round(1 - t, 3), round(t, 3), 0, 0]), segs=8, cap_end=True)
    # Hammerhead T-wings
    b.add_tube(0, [[-0.68, 0.24, 1.22], [-0.3, 0.26, 1.32], [0.0, 0.26, 1.38], [0.3, 0.26, 1.32], [0.68, 0.24, 1.22]], [0.10, 0.18, 0.22, 0.18, 0.10], UV_SKIN, lambda t: ([B_HEAD, 0, 0, 0], [1, 0, 0, 0]), segs=6, cap_start=True, cap_end=True, sy=0.45)
    # Gaping crimson mouth + lower jaw (animated via Jaw_Bone)
    b.add_quad(2, [-0.18, 0.14, 1.22], [0.18, 0.14, 1.22], [0.14, -0.12, 1.02], [-0.14, -0.12, 1.02], UV_SKIN, [B_JAW, 0, 0, 0], [1, 0, 0, 0], double_sided=True)
    # Glowing amber eyes on hammerhead tips
    for s in (-1, 1):
        b.add_tube(3, [[s * 0.44, 0.26, 1.28], [s * 0.48, 0.26, 1.36]], [0.06, 0.04], UV_SKIN, lambda t: ([B_HEAD, 0, 0, 0], [1, 0, 0, 0]), segs=6, cap_start=True, cap_end=True)

    # Tall spiky dorsal fin (salmon-red edged)
    b.add_quad(1, [0, 0.22, 0.28], [0, 1.08, -0.02], [0, 0.68, -0.35], [0, 0.18, -0.45], UV_FIN, [B_ROOT, 0, 0, 0], [1, 0, 0, 0], double_sided=True)

    # Broad scalloped wing-like sand fins (LBS bent across Root -> Wing_L/R!)
    for s, wb in [(-1, B_WL), (1, B_WR)]:
        b.add_quad(1, [s * 0.28, 0.12, 0.45], [s * 1.95, 0.48, 0.08], [s * 1.72, 0.18, -0.58], [s * 0.24, -0.04, -0.38], UV_FIN, [B_ROOT, wb, 0, 0], [0.25, 0.75, 0, 0], double_sided=True)
        # Bony leading fin ray
        b.add_tube(0, [[s * 0.25, 0.14, 0.45], [s * 1.15, 0.34, 0.28], [s * 1.98, 0.48, 0.08]], [0.11, 0.08, 0.025], UV_SKIN, lambda t: ([B_ROOT, wb, 0, 0], [round(1 - t, 3), round(t, 3), 0, 0]), segs=6, cap_end=True)

    # Sweeping tail + broad scalloped salmon caudal fin
    b.add_tube(0, [[0, 0.0, -0.85], [0, -0.15, -1.42], [0, -0.1, -1.95]], [0.20, 0.13, 0.07], UV_SKIN, lambda t: ([B_TAIL, 0, 0, 0], [1, 0, 0, 0]), segs=6, cap_end=True)
    b.add_quad(1, [0, -0.05, -1.62], [0.05, 0.58, -2.35], [-0.04, -0.15, -2.52], [0, -0.45, -2.18], UV_FIN, [B_TAIL, 0, 0, 0], [1, 0, 0, 0], double_sided=True)

    # Dangling clawed hind legs
    for s in (-1, 1):
        b.add_tube(0, [[s * 0.22, -0.12, -0.22], [s * 0.30, -0.52, -0.38], [s * 0.26, -0.82, -0.15]], [0.13, 0.09, 0.045], UV_SKIN, lambda t: ([B_ROOT, 0, 0, 0], [1, 0, 0, 0]), segs=6, cap_end=True)

    b.write_glb(out_path, alb, nrm, mr)


if __name__ == "__main__":
    build_cephalos(os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "public", "models", "desert_cephalos.glb")))
