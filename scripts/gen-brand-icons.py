#!/usr/bin/env python3
"""Generate Desktop Assistant runtime icons from the approved brand kit.

The canonical approved source copies live in ``assets/icons/sources/``; this
script derives every runtime icon deterministically from them and can verify
the committed files with ``--check``.

Usage:
    python3 scripts/gen-brand-icons.py
    python3 scripts/gen-brand-icons.py --check
"""

from __future__ import annotations

import argparse
import hashlib
import io
import struct
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
ICONS_DIR = ROOT / "assets" / "icons"
SOURCES_DIR = ICONS_DIR / "sources"

# Approved brand-kit files vendored verbatim into assets/icons/sources/.
# Pin their SHA-256 so --check proves the generation inputs did not drift.
APPROVED_SOURCE_HASHES = {
    "square-512.png": "763c14b0ae8469ada12917719ed0fc9c4dbc959a5d77eccd460f4c7df7f515be",
    "web-favicon.svg": "da9ea26bebfaae9eb82e0691f4e4c5509c113b6a61d35b1d8c0f797c94391e22",
    "web-favicon.ico": "d2fa00ea46852508c3a84f8e13df21216cea19ee38045a29cc3fd3e84b51f369",
    "web-apple-touch-icon.png": "9b30cae431df5a2c604b23449a4a8f37e7a4ac345822b37c6687644c6b808e62",
    "mono-on-light.png": "2156ffd96db358d02043b2eed34b7a35cf0a83e3bffa099f0321e9062b0b079d",
    "mono-on-dark.png": "b507cbb2f5694332b4d09f4e1ec90147d2262f98692f6ecca54dcb6b94b4e8e7",
}

ICON_ICO_SIZES = (16, 24, 32, 48, 64, 128, 256)
ICON_32_ICO_SIZES = (16, 32, 48)
TRAY_ICO_SIZES = (16, 32, 48)

ICNS_CHUNKS = (
    (b"icp4", 16),
    (b"icp5", 32),
    (b"icp6", 64),
    (b"ic07", 128),
    (b"ic08", 256),
    (b"ic09", 512),
    (b"ic10", 1024),
)


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def png_bytes(image: Image.Image) -> bytes:
    buf = io.BytesIO()
    image.save(buf, format="PNG", compress_level=9, optimize=False)
    return buf.getvalue()


def resize_png(image: Image.Image, size: int) -> bytes:
    rgba = image.convert("RGBA")
    resized = rgba.resize((size, size), Image.Resampling.LANCZOS)
    return png_bytes(resized)


def ico_bytes(frames: list[tuple[int, bytes]]) -> bytes:
    count = len(frames)
    header = struct.pack("<HHH", 0, 1, count)
    offset = 6 + 16 * count
    entries = bytearray()
    payload = bytearray()
    for size, data in frames:
        dimension = 0 if size == 256 else size
        entries += struct.pack(
            "<BBBBHHII",
            dimension,
            dimension,
            0,
            0,
            1,
            32,
            len(data),
            offset,
        )
        payload += data
        offset += len(data)
    return bytes(header + entries + payload)


def icns_bytes(frames: list[tuple[bytes, bytes]]) -> bytes:
    body = bytearray()
    for chunk_type, data in frames:
        body += chunk_type + struct.pack(">I", len(data) + 8) + data
    return b"icns" + struct.pack(">I", len(body) + 8) + bytes(body)


def mono_layer(source: Image.Image, size: int, color: tuple[int, int, int]) -> Image.Image:
    alpha = source.convert("RGBA").getchannel("A").resize(
        (size, size), Image.Resampling.LANCZOS
    )
    layer = Image.new("RGBA", (size, size), (*color, 0))
    solid = Image.new("RGBA", (size, size), (*color, 255))
    layer.paste(solid, (0, 0), alpha)
    return layer


def approved_mono_color(source: Image.Image) -> tuple[int, int, int]:
    pixels = {
        pixel[:3]
        for pixel in source.convert("RGBA").getdata()
        if pixel[3] == 255
    }
    if len(pixels) != 1:
        raise SystemExit(
            f"expected mono-on-light to have one opaque colour, got {sorted(pixels)}"
        )
    return next(iter(pixels))


def build_outputs() -> dict[str, bytes]:
    square_bytes = (SOURCES_DIR / "square-512.png").read_bytes()
    square = Image.open(io.BytesIO(square_bytes)).convert("RGBA")
    if square.size != (512, 512):
        raise SystemExit(f"square-512.png must be 512x512, got {square.size}")

    mono_source = Image.open(SOURCES_DIR / "mono-on-light.png")
    mono_color = approved_mono_color(mono_source)

    outputs: dict[str, bytes] = {}
    outputs["icon.svg"] = (SOURCES_DIR / "web-favicon.svg").read_bytes()
    outputs["icon.png"] = square_bytes
    outputs["icon-64.png"] = resize_png(square, 64)

    ico_frames = [(size, resize_png(square, size)) for size in ICON_ICO_SIZES]
    outputs["icon.ico"] = ico_bytes(ico_frames)
    outputs["icon-32.ico"] = ico_bytes(
        [(size, resize_png(square, size)) for size in ICON_32_ICO_SIZES]
    )

    icns_frames: list[tuple[bytes, bytes]] = []
    for chunk_type, size in ICNS_CHUNKS:
        data = square_bytes if size == 512 else resize_png(square, size)
        icns_frames.append((chunk_type, data))
    outputs["icon.icns"] = icns_bytes(icns_frames)

    outputs["tray-iconTemplate.png"] = png_bytes(mono_layer(mono_source, 16, (0, 0, 0)))
    outputs["tray-iconTemplate@2x.png"] = png_bytes(
        mono_layer(mono_source, 32, (0, 0, 0))
    )
    outputs["tray-icon.png"] = png_bytes(mono_layer(mono_source, 32, mono_color))
    outputs["tray-icon.ico"] = ico_bytes(
        [(size, png_bytes(mono_layer(mono_source, size, mono_color))) for size in TRAY_ICO_SIZES]
    )
    return outputs


def verify_sources() -> list[str]:
    problems: list[str] = []
    for name, expected in APPROVED_SOURCE_HASHES.items():
        path = SOURCES_DIR / name
        if not path.exists():
            problems.append(f"missing source copy: {path.relative_to(ROOT)}")
            continue
        actual = sha256(path.read_bytes())
        if actual != expected:
            problems.append(
                f"source hash mismatch: {path.relative_to(ROOT)} "
                f"(expected {expected}, got {actual})"
            )
    return problems


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate/check brand icons")
    parser.add_argument(
        "--check",
        action="store_true",
        help="verify committed icons match generated output without writing",
    )
    args = parser.parse_args()

    problems = verify_sources()
    if problems:
        for problem in problems:
            print(f"ERROR: {problem}", file=sys.stderr)
        return 1

    outputs = build_outputs()
    if args.check:
        for name, expected in outputs.items():
            path = ICONS_DIR / name
            if not path.exists():
                problems.append(f"missing generated icon: {path.relative_to(ROOT)}")
                continue
            actual = path.read_bytes()
            if actual != expected:
                problems.append(
                    f"generated icon mismatch: {path.relative_to(ROOT)} "
                    f"(expected {sha256(expected)}, got {sha256(actual)}; "
                    "re-run python3 scripts/gen-brand-icons.py)"
                )
        if problems:
            for problem in problems:
                print(f"ERROR: {problem}", file=sys.stderr)
            return 1
        print(f"OK: {len(outputs)} brand icons match approved sources")
        return 0

    for name, data in outputs.items():
        (ICONS_DIR / name).write_bytes(data)
        print(f"wrote assets/icons/{name} ({len(data)} bytes, sha256 {sha256(data)})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
