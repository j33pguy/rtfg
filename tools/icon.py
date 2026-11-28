#!/usr/bin/env python3
"""Write the 24x24 1-bit Even Hub store icon: a hand-simplified hitchhiker logo.

The logo (ring arc + thumbs-up) is redrawn by hand on a 12x12 grid and scaled 2x, so every
lit pixel sits in a 2x2 block, as the store requires. Downscaling the glyph would not pass.

Usage: python3 tools/icon.py   (needs Pillow)
"""
from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "assets" / "store-icon-24.png"
SIZE = 24

# 12x12 cells, '#' = lit. Thumb up top, fist below, ring arc sweeping lower-left to upper-right.
GRID = """
....##....##
....##...##.
....##..##..
...###.##...
..######....
..########..
.#.######...
#..########.
#..#######..
#..########.
.#.#######..
..#.........
""".strip().splitlines()


def build() -> Image.Image:
    assert len(GRID) == SIZE // 2 and all(len(r) == SIZE // 2 for r in GRID), "grid must be 12x12"
    img = Image.new("1", (SIZE, SIZE), 0)
    for y, row in enumerate(GRID):
        for x, c in enumerate(row):
            if c == "#":
                for dy in (0, 1):
                    for dx in (0, 1):
                        img.putpixel((2 * x + dx, 2 * y + dy), 1)
    return img


def every_lit_pixel_in_2x2(img: Image.Image) -> bool:
    w, h = img.size

    def lit(x: int, y: int) -> bool:
        return 0 <= x < w and 0 <= y < h and bool(img.getpixel((x, y)))

    for y in range(h):
        for x in range(w):
            if not lit(x, y):
                continue
            if not any(
                all(lit(x + ox + dx, y + oy + dy) for dx in (0, 1) for dy in (0, 1))
                for ox in (-1, 0)
                for oy in (-1, 0)
            ):
                return False
    return True


def main() -> int:
    img = build()
    if not every_lit_pixel_in_2x2(img):
        print("icon fails the 2x2 rule", file=sys.stderr)
        return 1
    OUT.parent.mkdir(parents=True, exist_ok=True)
    img.save(OUT, optimize=True)
    print(f"wrote {OUT.relative_to(ROOT)}: {SIZE}x{SIZE} 1-bit")
    return 0


if __name__ == "__main__":
    sys.exit(main())
