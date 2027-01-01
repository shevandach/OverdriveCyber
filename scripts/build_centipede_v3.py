#!/usr/bin/env python3
"""
Builds Feral Taotie-inspired realistic Centipede Titan GLBs matching user concept art:
- public/models/cyber_titan_head.glb (crimson ridged carapace, amber mandibles, green fangs, long antennae, front legs)
- public/models/cyber_titan_seg.glb  (flattened glossy obsidian-black dorsal plate, flared spines, tan belly, long 3-jointed curved legs)
"""
import io
import json
import math
import os
import struct
import numpy as np
from PIL import Image


def make_chitin_normal(size=256):
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size
    rng = np.random.default_rng(19)
    # Organic chitin ridge striations + subtle dimples
    h = 0.5 + 0.14 * np.sin(xx * math.pi * 18.0 + 0.4 * np.sin(yy * math.pi * 8.0))
    h += 0.08 * np.sin(yy * math.pi * 24.0)
    h += rng.normal(0, 0.025, (size, size)).astype(np.float32)
    dhdx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * 2.2
    dhdy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * 2.2
    nx, ny, nz = -dhdx, dhdy, np.ones_like(h)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    rgb = np.stack([
        (nx * inv * 0.5 + 0.5) * 255,
        (ny * inv * 0.5 + 0.5) * 255,
        (nz * inv * 0.5 + 0.5) * 255,
    ], axis=-1).clip(0, 255).astype(np.uint8)
    buf = io.BytesIO()
    Image.fromarray(rgb).save(buf, format="PNG", optimize=True)
    return buf.getvalue()


class MeshSet:
    def __init__(self, materials):
        self.materials = materials
        self.prims = [self._new_prim() for _ in materials]

    def _new_prim(self):
        return {"pos": [], "nrm": [], "uv": [], "idx": []}

    def add_quad(self, mat_i, p0, p1, p2, p3, uv_rect=(0, 0, 1, 1)):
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
        pr["idx"].extend([b, b + 1, b + 2, b, b + 2, b + 3])

    def add_tube(self, mat_i, points, radii, segs=10, cap_start=False, cap_end=False, flatten_y=1.0):
        rings = []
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
                offset = side * (math.cos(ang) * r) + up2 * (math.sin(ang) * r * flatten_y)
                ring.append((p + offset).tolist())
            rings.append(ring)

        for i in range(n_pts - 1):
            for j in range(segs):
                jn = (j + 1) % segs
                self.add_quad(
                    mat_i,
                    rings[i][j], rings[i][jn], rings[i + 1][jn], rings[i + 1][j],
                    (j / segs, i / max(1, n_pts - 1), (j + 1) / segs, (i + 1) / max(1, n_pts - 1)),
                )
        if cap_start:
            c = points[0]
            for j in range(segs):
                jn = (j + 1) % segs
                self.add_quad(mat_i, c, rings[0][jn], rings[0][j], c)
        if cap_end:
            c = points[-1]
            for j in range(segs):
                jn = (j + 1) % segs
                self.add_quad(mat_i, c, rings[-1][j], rings[-1][jn], c)

    def add_arched_plate(self, mat_i, width, depth, height, z_center=0.0, y_base=0.0, arch_segs=10, z_segs=4):
        """Flattened overlapping centipede dorsal tergite armor plate (wide arch, NOT a sphere!)."""
        grid = []
        for iz in range(z_segs + 1):
            vz = iz / z_segs
            z = z_center + (vz - 0.5) * depth
            # Slight front-back taper & overlap flare
            w_scale = 0.88 + 0.16 * math.sin(vz * math.pi)
            h_scale = 0.84 + 0.22 * math.sin(vz * math.pi)
            row = []
            for ix in range(arch_segs + 1):
                ux = ix / arch_segs
                ang = (ux - 0.5) * math.pi * 1.12
                x = math.sin(ang) * width * 0.5 * w_scale
                y = y_base + math.pow(max(0.0, math.cos(ang * 0.88)), 0.72) * height * h_scale
                row.append([x, y, z])
            grid.append(row)

        for iz in range(z_segs):
            for ix in range(arch_segs):
                self.add_quad(
                    mat_i,
                    grid[iz][ix], grid[iz][ix + 1], grid[iz + 1][ix + 1], grid[iz + 1][ix],
                    (ix / arch_segs, iz / z_segs, (ix + 1) / arch_segs, (iz + 1) / z_segs),
                )
        # Close thick underside rim so silhouette is solid from below
        for iz in range(z_segs):
            self.add_quad(mat_i, grid[iz][0], grid[iz + 1][0], grid[iz + 1][arch_segs], grid[iz][arch_segs])
        # Front & back end caps
        for ix in range(arch_segs):
            self.add_quad(mat_i, grid[0][ix + 1], grid[0][ix], [0, y_base, z_center - depth * 0.5], [0, y_base, z_center - depth * 0.5])
            self.add_quad(mat_i, grid[z_segs][ix], grid[z_segs][ix + 1], [0, y_base, z_center + depth * 0.5], [0, y_base, z_center + depth * 0.5])

    def add_centipede_leg(self, mat_i, side, z_off=0.0, scale=1.0):
        """Long sharp 3-jointed raptorial centipede leg (bone-tan chitin)."""
        pts = [
            [side * 1.15 * scale, -0.05 * scale, z_off],
            [side * 1.95 * scale,  0.32 * scale, z_off + 0.12 * scale],
            [side * 2.55 * scale, -0.58 * scale, z_off - 0.18 * scale],
            [side * 2.72 * scale, -1.65 * scale, z_off - 0.52 * scale],
            [side * 2.38 * scale, -2.55 * scale, z_off - 0.85 * scale],
        ]
        radii = [0.22 * scale, 0.19 * scale, 0.15 * scale, 0.095 * scale, 0.02 * scale]
        self.add_tube(mat_i, pts, radii, segs=7, cap_start=True, cap_end=True)

    def write_glb(self, out_path, normal_png):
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

        bv_nrm_img = add_bv(normal_png)
        primitives = []
        total_verts = 0
        total_tris = 0

        for mat_i, pr in enumerate(self.prims):
            if not pr["pos"]:
                continue
            pos = np.array(pr["pos"], dtype=np.float32)
            nrm = np.array(pr["nrm"], dtype=np.float32)
            uv = np.array(pr["uv"], dtype=np.float32)
            idx = np.array(pr["idx"], dtype=np.uint16)

            a_pos = add_acc(add_bv(pos.tobytes(), 34962), 5126, len(pos), "VEC3", pos.min(0).tolist(), pos.max(0).tolist())
            a_nrm = add_acc(add_bv(nrm.tobytes(), 34962), 5126, len(nrm), "VEC3")
            a_uv = add_acc(add_bv(uv.tobytes(), 34962), 5126, len(uv), "VEC2")
            a_idx = add_acc(add_bv(idx.tobytes(), 34963), 5123, len(idx), "SCALAR")
            primitives.append({
                "attributes": {"POSITION": a_pos, "NORMAL": a_nrm, "TEXCOORD_0": a_uv},
                "indices": a_idx,
                "material": mat_i,
            })
            total_verts += len(pos)
            total_tris += len(idx) // 3

        while len(bin_buf) % 4 != 0:
            bin_buf.append(0)

        gltf = {
            "asset": {"version": "2.0", "generator": "OverdriveCyber-FeralTaotie-Builder"},
            "scene": 0,
            "scenes": [{"nodes": [0]}],
            "nodes": [{"name": os.path.basename(out_path), "mesh": 0}],
            "buffers": [{"byteLength": len(bin_buf)}],
            "bufferViews": bv,
            "accessors": accessors,
            "images": [{"bufferView": bv_nrm_img, "mimeType": "image/png", "name": "chitin_normal"}],
            "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}],
            "textures": [{"sampler": 0, "source": 0}],
            "materials": self.materials,
            "meshes": [{"name": "Mesh", "primitives": primitives}],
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
        print(f"Wrote {out_path} ({total_len/1024:.1f} KB, {total_verts} verts, {total_tris} tris)")


def build_materials():
    return [
        # 0: Crimson red armored head carapace (glossy chitin)
        {
            "name": "TaotieCrimsonCarapace",
            "pbrMetallicRoughness": {"baseColorFactor": [0.58, 0.10, 0.09, 1.0], "metallicFactor": 0.25, "roughnessFactor": 0.34},
            "normalTexture": {"index": 0, "scale": 1.4},
        },
        # 1: Glossy obsidian-black dorsal armor plates
        {
            "name": "TaotieObsidianPlate",
            "pbrMetallicRoughness": {"baseColorFactor": [0.06, 0.065, 0.075, 1.0], "metallicFactor": 0.42, "roughnessFactor": 0.24},
            "normalTexture": {"index": 0, "scale": 1.2},
        },
        # 2: Pale bone-tan segmented belly & raptorial legs
        {
            "name": "TaotieBoneTan",
            "pbrMetallicRoughness": {"baseColorFactor": [0.68, 0.56, 0.34, 1.0], "metallicFactor": 0.08, "roughnessFactor": 0.58},
            "normalTexture": {"index": 0, "scale": 0.9},
        },
        # 3: Amber-orange mandibles, antennae & tail pincers
        {
            "name": "TaotieAmberChitin",
            "pbrMetallicRoughness": {"baseColorFactor": [0.76, 0.36, 0.14, 1.0], "metallicFactor": 0.18, "roughnessFactor": 0.40},
            "normalTexture": {"index": 0, "scale": 1.0},
        },
        # 4: Glowing toxic-green eyes & venom fang tips
        {
            "name": "TaotieVenomGreen",
            "pbrMetallicRoughness": {"baseColorFactor": [0.16, 1.0, 0.40, 1.0], "metallicFactor": 0.0, "roughnessFactor": 0.15},
            "emissiveFactor": [0.14, 0.85, 0.32],
        },
    ]


def build_head(out_path, normal_png):
    ms = MeshSet(build_materials())
    # Sculpted flattened crimson-red armored head carapace (facing +Z toward player)
    ms.add_arched_plate(0, width=3.5, depth=3.6, height=1.65, z_center=0.1, y_base=-0.2, arch_segs=12, z_segs=6)
    ms.add_arched_plate(0, width=3.0, depth=2.0, height=1.15, z_center=1.25, y_base=-0.1, arch_segs=10, z_segs=4)
    # Flared lateral crimson cheek spines
    for side in (-1, 1):
        for sz, sr in [(-0.8, 1.0), (0.0, 0.92), (0.85, 0.8)]:
            pts = [[side * 1.45, 0.15, sz], [side * 2.15 * sr, 0.25, sz - 0.35], [side * 2.5 * sr, 0.18, sz - 0.72]]
            ms.add_tube(0, pts, [0.34, 0.18, 0.02], segs=7, cap_end=True)

    # Tan ventral jaw base
    ms.add_arched_plate(2, width=2.4, depth=2.6, height=0.65, z_center=0.5, y_base=-0.65, arch_segs=8, z_segs=3)

    # Angry glowing green eyes recessed under brow ridge
    for side in (-1, 1):
        ms.add_tube(4, [[side * 0.98, 0.42, 1.65], [side * 1.08, 0.42, 1.98]], [0.22, 0.16], segs=8, cap_start=True, cap_end=True)

    # Heavy curved amber-ochre venomous mandibles (forcipules) + glowing green venom tips
    for side in (-1, 1):
        pts = [
            [side * 1.15, -0.25, 1.35],
            [side * 1.55, -0.55, 2.35],
            [side * 1.12, -0.42, 3.25],
            [side * 0.58, -0.22, 3.68],
        ]
        ms.add_tube(3, pts, [0.42, 0.32, 0.20, 0.09], segs=9, cap_start=True, cap_end=True)
        fang = [pts[-1], [side * 0.22, -0.10, 3.92]]
        ms.add_tube(4, fang, [0.095, 0.015], segs=7, cap_end=True)

        # Secondary smaller lower pincer
        sub = [[side * 0.65, -0.55, 1.6], [side * 0.85, -0.78, 2.45], [side * 0.42, -0.62, 2.95]]
        ms.add_tube(3, sub, [0.22, 0.14, 0.03], segs=7, cap_start=True, cap_end=True)

        # Long curved sweeping orange-ochre antennae arching high & gracefully
        ant = [
            [side * 0.62, 0.55, 1.95],
            [side * 1.15, 1.25, 3.25],
            [side * 1.68, 2.35, 3.65],
            [side * 1.35, 3.45, 2.85],
            [side * 1.95, 4.15, 2.35],
        ]
        ms.add_tube(3, ant, [0.14, 0.11, 0.085, 0.06, 0.025], segs=7, cap_start=True, cap_end=True)

        # Forward raptorial legs
        ms.add_centipede_leg(2, side, z_off=-0.65, scale=1.05)

    ms.write_glb(out_path, normal_png)


def build_segment(out_path, normal_png):
    ms = MeshSet(build_materials())
    # Wide flattened glossy obsidian-black dorsal armor plate (NO round ball!)
    ms.add_arched_plate(1, width=3.1, depth=2.7, height=1.22, z_center=0.0, y_base=-0.05, arch_segs=12, z_segs=4)

    # Sharp flared lateral black carapace spines on each side
    for side in (-1, 1):
        sp = [[side * 1.32, 0.05, 0.1], [side * 1.92, -0.02, -0.35], [side * 2.25, -0.10, -0.78]]
        ms.add_tube(1, sp, [0.28, 0.15, 0.02], segs=6, cap_end=True)

    # Pale bone-tan segmented ventral underbelly
    ms.add_arched_plate(2, width=2.45, depth=2.4, height=0.62, z_center=0.0, y_base=-0.52, arch_segs=8, z_segs=3)

    # Pair of long sharp 3-jointed curved tan centipede legs
    for side in (-1, 1):
        ms.add_centipede_leg(2, side, z_off=0.0, scale=0.95)

    ms.write_glb(out_path, normal_png)


if __name__ == "__main__":
    models_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "public", "models"))
    normal_png = make_chitin_normal(256)
    build_head(os.path.join(models_dir, "cyber_titan_head.glb"), normal_png)
    build_segment(os.path.join(models_dir, "cyber_titan_seg.glb"), normal_png)
