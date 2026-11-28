#!/usr/bin/env python3
"""Render the j33pguy "hitchhiker" glyph (U+E300) to a 1-bit PNG for the Home screen.

The G2 cannot load fonts, so the glyph is rasterised here and shipped as an image.

Usage:
  python3 tools/logo.py --font path/to/MesloLGS_NF_Hitchhiker.ttf
  python3 tools/logo.py            # downloads the font from the public j33pguy/fonts repo

Needs fontTools + Pillow (see tools/requirements-logo.txt). Not run in CI: the PNG is committed.
"""
from __future__ import annotations

import argparse
import sys
import tempfile
import urllib.request
from pathlib import Path

from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "app" / "src" / "assets" / "logo.png"
FONT_URL = "https://raw.githubusercontent.com/j33pguy/fonts/main/MesloLGS_NF_Hitchhiker.ttf"
CODEPOINT = 0xE300
TARGET_HEIGHT = 128
MAX_W, MAX_H = 288, 144  # G2 image container limits
THRESHOLD = 128


def fetch_font(dest: Path) -> Path:
    with urllib.request.urlopen(FONT_URL, timeout=30) as r:  # noqa: S310 - fixed https URL
        dest.write_bytes(r.read())
    return dest


def render(font_path: Path, height: int = TARGET_HEIGHT) -> Image.Image:
    cmap = TTFont(str(font_path)).getBestCmap()
    if CODEPOINT not in cmap:
        raise SystemExit(f"U+{CODEPOINT:04X} not in {font_path.name}")
    ch = chr(CODEPOINT)
    # Find the point size whose ink box is `height` px tall.
    size = height
    for _ in range(8):
        font = ImageFont.truetype(str(font_path), size)
        l, t, r, b = font.getbbox(ch)
        ink_h = b - t
        if ink_h == height:
            break
        size = max(8, round(size * height / max(ink_h, 1)))
    font = ImageFont.truetype(str(font_path), size)
    l, t, r, b = font.getbbox(ch)
    img = Image.new("L", (r - l + 4, b - t + 4), 0)
    ImageDraw.Draw(img).text((2 - l, 2 - t), ch, font=font, fill=255)
    bw = img.point(lambda v: 255 if v >= THRESHOLD else 0).convert("1")
    bbox = bw.getbbox()
    if bbox is None:
        raise SystemExit("glyph rendered empty")
    bw = bw.crop(bbox)
    if bw.width > MAX_W or bw.height > MAX_H:
        raise SystemExit(f"logo {bw.size} exceeds {MAX_W}x{MAX_H}")
    return bw


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--font", type=Path, help="local MesloLGS_NF_Hitchhiker.ttf (default: download)")
    ap.add_argument("--out", type=Path, default=OUT)
    ap.add_argument("--height", type=int, default=TARGET_HEIGHT)
    args = ap.parse_args()
    with tempfile.TemporaryDirectory() as tmp:
        font_path = args.font or fetch_font(Path(tmp) / "font.ttf")
        img = render(font_path, args.height)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    img.save(args.out, optimize=True)
    print(f"wrote {args.out}: {img.width}x{img.height} 1-bit")
    return 0


if __name__ == "__main__":
    sys.exit(main())
