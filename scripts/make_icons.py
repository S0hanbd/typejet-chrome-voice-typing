"""Generate the extension icons without any image library.

Run from the project root:
    .venv\\Scripts\\python.exe -X utf8 scripts\\make_icons.py
"""
from __future__ import annotations

import math
import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "chrome-extension" / "icons"
SIZES = (16, 32, 48, 128)
SUPERSAMPLE = 4

TEAL = (13, 148, 136)
WHITE = (255, 255, 255)


def rounded_rect_distance(x, y, cx, cy, half_w, half_h, radius):
    qx = abs(x - cx) - (half_w - radius)
    qy = abs(y - cy) - (half_h - radius)
    return math.hypot(max(qx, 0.0), max(qy, 0.0)) + min(max(qx, qy), 0.0) - radius


def inside_background(x, y):
    return rounded_rect_distance(x, y, 0.5, 0.5, 0.5, 0.5, 0.22) <= 0


def inside_microphone(x, y):
    if rounded_rect_distance(x, y, 0.5, 0.39, 0.10, 0.19, 0.10) <= 0:
        return True

    distance = math.hypot(x - 0.5, y - 0.52)
    if y >= 0.52 and 0.215 <= distance <= 0.265:
        return True

    if rounded_rect_distance(x, y, 0.5, 0.80, 0.032, 0.045, 0.02) <= 0:
        return True

    return rounded_rect_distance(x, y, 0.5, 0.86, 0.14, 0.028, 0.028) <= 0


def render(size):
    pixels = bytearray(size * size * 4)
    samples = SUPERSAMPLE * SUPERSAMPLE

    for py in range(size):
        for px in range(size):
            alpha_sum = 0.0
            red = green = blue = 0.0

            for sy in range(SUPERSAMPLE):
                for sx in range(SUPERSAMPLE):
                    x = (px + (sx + 0.5) / SUPERSAMPLE) / size
                    y = (py + (sy + 0.5) / SUPERSAMPLE) / size

                    if inside_microphone(x, y):
                        color, alpha = WHITE, 1.0
                    elif inside_background(x, y):
                        color, alpha = TEAL, 1.0
                    else:
                        color, alpha = (0, 0, 0), 0.0

                    red += color[0] * alpha
                    green += color[1] * alpha
                    blue += color[2] * alpha
                    alpha_sum += alpha

            if alpha_sum:
                red, green, blue = red / alpha_sum, green / alpha_sum, blue / alpha_sum
            else:
                red = green = blue = 0.0

            offset = (py * size + px) * 4
            pixels[offset:offset + 4] = bytes(
                (
                    round(red),
                    round(green),
                    round(blue),
                    round(255 * alpha_sum / samples),
                )
            )

    return bytes(pixels)


def png_bytes(size, pixels):
    def chunk(tag, data):
        checksum = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", checksum)

    stride = size * 4
    raw = bytearray()
    for y in range(size):
        raw.append(0)
        raw.extend(pixels[y * stride:(y + 1) * stride])

    header = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(bytes(raw), 9))
        + chunk(b"IEND", b"")
    )


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for size in SIZES:
        target = OUT / f"icon{size}.png"
        target.write_bytes(png_bytes(size, render(size)))
        print(f"Wrote {target.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
