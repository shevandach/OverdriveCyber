#!/usr/bin/env python3
"""Generates a glossy dripping black venom ink splatter windshield overlay PNG."""
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter


def make_ink_splatter(out_path: str, w: int = 1024, h: int = 576, seed: int = 13) -> None:
    rng = np.random.default_rng(seed)
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    centers = [
        (0.22, 0.34, 145), (0.52, 0.48, 175), (0.78, 0.32, 140),
        (0.36, 0.62, 125), (0.68, 0.66, 130), (0.14, 0.68, 110),
        (0.86, 0.64, 115), (0.48, 0.22, 115),
    ]
    for cx, cy, rad in centers:
        px, py = cx * w, cy * h
        for _ in range(9):
            ox = rng.normal(0, rad * 0.42)
            oy = rng.normal(0, rad * 0.36)
            r = rad * rng.uniform(0.32, 0.72)
            draw.ellipse([px + ox - r, py + oy - r, px + ox + r, py + oy + r], fill=(6, 7, 10, 244))
        for _ in range(6):
            dx = rng.uniform(-rad * 0.85, rad * 0.85)
            drip_len = rng.uniform(80, 260)
            dw = rng.uniform(5, 16)
            x0 = px + dx
            y0 = py + rng.uniform(0, rad * 0.3)
            draw.rounded_rectangle([x0 - dw / 2, y0, x0 + dw / 2, y0 + drip_len], radius=dw / 2, fill=(4, 5, 8, 240))
            draw.ellipse([x0 - dw * 0.75, y0 + drip_len - dw * 0.6, x0 + dw * 0.75, y0 + drip_len + dw * 0.8], fill=(4, 5, 8, 245))

    for _ in range(260):
        sx = rng.uniform(0, w)
        sy = rng.uniform(0, h)
        sr = rng.uniform(2, 13)
        alpha = int(rng.uniform(175, 248))
        draw.ellipse([sx - sr, sy - sr, sx + sr, sy + sr], fill=(5, 6, 9, alpha))

    sheen = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    sdraw = ImageDraw.Draw(sheen)
    for cx, cy, rad in centers[:5]:
        px, py = cx * w, cy * h
        sdraw.arc([px - rad * 0.65, py - rad * 0.55, px + rad * 0.65, py + rad * 0.45], 200, 320, fill=(42, 72, 60, 105), width=6)
    sheen = sheen.filter(ImageFilter.GaussianBlur(4))
    img = Image.alpha_composite(img, sheen)

    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    img.save(out_path, optimize=True)
    print(f"Wrote {out_path} ({os.path.getsize(out_path)/1024:.1f} KB)")


if __name__ == "__main__":
    out = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "public", "textures", "boss_ink_splatter.png"))
    make_ink_splatter(out)
