#!/usr/bin/env python3
"""Generates 1024x1024 realistic battle-worn gunmetal PBR textures for Cybercity enemies."""
import os
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter


def build_realistic_enemy_pbr(out_dir: str, size: int = 1024, seed: int = 7) -> None:
    os.makedirs(out_dir, exist_ok=True)
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size

    h = np.full((size, size), 0.56, dtype=np.float32)
    h += gaussian_filter(rng.normal(0, 0.14, (size, size)).astype(np.float32), sigma=18) * 1.4
    h += gaussian_filter(rng.normal(0, 0.08, (size, size)).astype(np.float32), sigma=5) * 0.9

    streaks = gaussian_filter(rng.normal(0, 0.04, (size, size // 8)).astype(np.float32), sigma=(0.8, 3.0))
    streaks = np.array(Image.fromarray(streaks).resize((size, size), Image.BILINEAR))
    h += streaks * 0.55

    seam_mask = np.zeros((size, size), dtype=np.float32)
    for px in [0.18, 0.50, 0.82]:
        seam_mask = np.maximum(seam_mask, np.exp(-(np.abs(xx - px) * size / 2.4) ** 2))
    for py in [0.22, 0.54, 0.78]:
        seam_mask = np.maximum(seam_mask, np.exp(-(np.abs(yy - py) * size / 2.4) ** 2))
    h -= seam_mask * 0.32

    edge_wear = np.clip(gaussian_filter(seam_mask, sigma=5.0) - seam_mask * 0.85, 0, 1) * 2.2

    rivet_mask = np.zeros((size, size), dtype=np.float32)
    for px in [0.18, 0.50, 0.82]:
        for side in [-0.018, 0.018]:
            rx = xx - (px + side)
            ry = ((yy * 16.0) % 1.0 - 0.5) / 16.0
            rivet_mask = np.maximum(rivet_mask, np.exp(-((rx * size) ** 2 + (ry * size) ** 2) / (3.2 ** 2)))
    h += rivet_mask * 0.24

    dent_mask = np.zeros((size, size), dtype=np.float32)
    for _ in range(32):
        cx, cy = rng.uniform(0, 1), rng.uniform(0, 1)
        rad = rng.uniform(0.015, 0.048)
        dx = np.minimum(np.abs(xx - cx), 1.0 - np.abs(xx - cx))
        dy = np.minimum(np.abs(yy - cy), 1.0 - np.abs(yy - cy))
        d = np.sqrt(dx * dx + dy * dy) / rad
        crater = np.clip(1.0 - d * d, 0.0, 1.0)
        rim = np.exp(-((d - 1.05) ** 2) / 0.04) * 0.14
        h -= crater * 0.26 - rim
        dent_mask = np.maximum(dent_mask, crater)

    scratch_mask = np.zeros((size, size), dtype=np.float32)
    for _ in range(48):
        sx, sy = rng.uniform(0, size), rng.uniform(0, size)
        ang = rng.uniform(-np.pi, np.pi)
        length = int(rng.uniform(35, 160))
        dx, dy = np.cos(ang), np.sin(ang)
        for k in range(length):
            scratch_mask[int(sy + dy * k) % size, int(sx + dx * k) % size] = 1.0
    scratch_mask = np.clip(gaussian_filter(scratch_mask, sigma=0.7) * 1.9, 0.0, 1.0)
    h -= scratch_mask * 0.16

    h = np.clip(h, 0.0, 1.0)

    strength = 7.5
    dhdx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * 0.5 * strength
    dhdy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * 0.5 * strength
    nx, ny, nz = -dhdx, dhdy, np.ones_like(h)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    normal_rgb = np.stack([
        (nx * inv_len * 0.5 + 0.5) * 255,
        (ny * inv_len * 0.5 + 0.5) * 255,
        (nz * inv_len * 0.5 + 0.5) * 255,
    ], axis=-1).clip(0, 255).astype(np.uint8)

    grime = np.clip(seam_mask * 0.85 + dent_mask * 0.45 + gaussian_filter(rng.normal(0.15, 0.12, (size, size)), sigma=14), 0, 1)
    base = np.stack([48 + h * 36, 54 + h * 40, 66 + h * 48], axis=-1)
    base = base * (1.0 - grime[..., None] * 0.52) + np.array([18, 16, 20]) * (grime[..., None] * 0.52)
    wear = np.clip(scratch_mask * 0.95 + edge_wear * 0.45, 0, 1)
    albedo_rgb = (base * (1.0 - wear[..., None]) + np.array([168, 178, 192]) * wear[..., None]).clip(0, 255).astype(np.uint8)

    rough = np.clip(0.34 + grime * 0.44 + (0.55 - h) * 0.28 - wear * 0.24, 0.08, 0.88)
    metal = np.clip(0.90 - grime * 0.58 + wear * 0.45, 0.18, 1.0)

    Image.fromarray(albedo_rgb).save(os.path.join(out_dir, "cyber_armor_albedo.png"), optimize=True)
    Image.fromarray(normal_rgb).save(os.path.join(out_dir, "cyber_armor_normal.png"), optimize=True)
    Image.fromarray((rough * 255).astype(np.uint8)).save(os.path.join(out_dir, "cyber_armor_roughness.png"), optimize=True)
    Image.fromarray((metal * 255).astype(np.uint8)).save(os.path.join(out_dir, "cyber_armor_metalness.png"), optimize=True)
    print(f"Wrote 4x {size}x{size} PBR textures to {out_dir}")


if __name__ == "__main__":
    build_realistic_enemy_pbr(os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "public", "textures")))
