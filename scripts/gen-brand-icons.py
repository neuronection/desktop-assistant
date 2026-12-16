#!/usr/bin/env python3
"""Generate Desktop Assistant runtime icons from the approved brand kit.

Only approved 3D matte PNG renders (plus the approved web favicon source)
are vendored under ``assets/icons/sources/``. This script derives every
runtime icon deterministically from the PNG sources and can verify the
committed files, source hashes/dimensions/modes, ICO/ICNS frames, tray
masks and the absence of SVG logo files with ``--check``.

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
    "web-favicon.ico": "d2fa00ea46852508c3a84f8e13df21216cea19ee38045a29cc3fd3e84b51f369",
    "web-apple-touch-icon.png": "9b30cae431df5a2c604b23449a4a8f37e7a4ac345822b37c6687644c6b808e62",
    "mono-on-light.png": "2156ffd96db358d02043b2eed34b7a35cf0a83e3bffa099f0321e9062b0b079d",
    "mono-on-dark.png": "b507cbb2f5694332b4d09f4e1ec90147d2262f98692f6ecca54dcb6b94b4e8e7",
}

# Approved PNG source dimensions/modes (all RGBA matte renders).
APPROVED_PNG_SPECS = {
    "square-512.png": ((512, 512), "RGBA"),
    "mono-on-light.png": ((256, 256), "RGBA"),
    "mono-on-dark.png": ((256, 256), "RGBA"),
    "web-apple-touch-icon.png": ((180, 180), "RGBA"),
}
APPROVED_FAVICON_ICO_SIZES = (16, 32, 48)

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


def open_png_rgba(data: bytes, label: str) -> Image.Image:
    try:
        image = Image.open(io.BytesIO(data))
    except Exception as exc:
        raise ValueError(f"{label}: invalid image ({exc})") from exc
    if image.format != "PNG":
        raise ValueError(f"{label}: expected PNG, got {image.format}")
    if image.mode != "RGBA":
        raise ValueError(f"{label}: expected RGBA mode, got {image.mode}")
    return image


def parse_ico_frames(data: bytes, label: str) -> list[tuple[int, bytes]]:
    if len(data) < 6:
        raise ValueError(f"{label}: truncated ICO header")
    reserved, kind, count = struct.unpack_from("<HHH", data, 0)
    if reserved != 0 or kind != 1 or count == 0:
        raise ValueError(
            f"{label}: invalid ICO header (reserved={reserved}, type={kind}, count={count})"
        )
    directory_end = 6 + count * 16
    if len(data) < directory_end:
        raise ValueError(f"{label}: truncated ICO directory")
    frames: list[tuple[int, bytes]] = []
    for index in range(count):
        entry = 6 + index * 16
        width = data[entry] or 256
        height = data[entry + 1] or 256
        bpp = struct.unpack_from("<H", data, entry + 6)[0]
        size, offset = struct.unpack_from("<II", data, entry + 8)
        if width != height:
            raise ValueError(f"{label}: non-square ICO frame {width}x{height}")
        if bpp != 32:
            raise ValueError(f"{label}: expected 32-bit ICO frame, got {bpp}")
        if size == 0 or offset < directory_end or offset + size > len(data):
            raise ValueError(f"{label}: invalid ICO frame bounds at index {index}")
        frames.append((width, data[offset : offset + size]))
    return frames


def parse_icns_frames(data: bytes, label: str) -> dict[bytes, bytes]:
    if len(data) < 8 or data[:4] != b"icns":
        raise ValueError(f"{label}: invalid ICNS header")
    declared = struct.unpack_from(">I", data, 4)[0]
    if declared != len(data):
        raise ValueError(
            f"{label}: ICNS length mismatch (header {declared}, file {len(data)})"
        )
    frames: dict[bytes, bytes] = {}
    offset = 8
    while offset < len(data):
        if offset + 8 > len(data):
            raise ValueError(f"{label}: truncated ICNS chunk header at {offset}")
        chunk_type = data[offset : offset + 4]
        length = struct.unpack_from(">I", data, offset + 4)[0]
        if length < 8 or offset + length > len(data):
            raise ValueError(f"{label}: invalid ICNS chunk length at {offset}")
        if chunk_type in frames:
            raise ValueError(f"{label}: duplicate ICNS chunk {chunk_type!r}")
        frames[chunk_type] = data[offset + 8 : offset + length]
        offset += length
    if offset != len(data):
        raise ValueError(f"{label}: trailing ICNS bytes")
    return frames


def expect_png_frame(data: bytes, size: int, label: str) -> None:
    image = open_png_rgba(data, label)
    if image.size != (size, size):
        raise ValueError(f"{label}: expected {size}x{size}, got {image.size}")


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


def validate_mono_png(
    data: bytes,
    size: int,
    expected_color: tuple[int, int, int],
    label: str,
    template: bool,
) -> None:
    image = open_png_rgba(data, label)
    if image.size != (size, size):
        raise ValueError(f"{label}: expected {size}x{size}, got {image.size}")
    width, height = image.size
    for corner in (
        (0, 0),
        (width - 1, 0),
        (0, height - 1),
        (width - 1, height - 1),
    ):
        if image.getpixel(corner)[3] != 0:
            raise ValueError(f"{label}: corner {corner} is not transparent")
    alphas: set[int] = set()
    for r, g, b, a in image.getdata():
        alphas.add(a)
        if template and (r, g, b) != (0, 0, 0):
            raise ValueError(f"{label}: template must be pure black, got {(r, g, b)}")
        if not template and a > 0 and (r, g, b) != expected_color:
            raise ValueError(
                f"{label}: visible colour {(r, g, b)} != approved {expected_color}"
            )
    if 0 not in alphas or 255 not in alphas:
        raise ValueError(f"{label}: expected both transparent and opaque pixels")


def build_outputs() -> dict[str, bytes]:
    square_bytes = (SOURCES_DIR / "square-512.png").read_bytes()
    square = open_png_rgba(square_bytes, "sources/square-512.png")
    if square.size != (512, 512):
        raise SystemExit(f"square-512.png must be 512x512, got {square.size}")

    mono_source = open_png_rgba(
        (SOURCES_DIR / "mono-on-light.png").read_bytes(),
        "sources/mono-on-light.png",
    )
    mono_color = approved_mono_color(mono_source)

    outputs: dict[str, bytes] = {}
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


def validate_outputs(outputs: dict[str, bytes], mono_color: tuple[int, int, int]) -> list[str]:
    problems: list[str] = []
    try:
        expect_png_frame(outputs["icon.png"], 512, "icon.png")
        expect_png_frame(outputs["icon-64.png"], 64, "icon-64.png")

        icon_frames = parse_ico_frames(outputs["icon.ico"], "icon.ico")
        if tuple(width for width, _ in icon_frames) != ICON_ICO_SIZES:
            raise ValueError("icon.ico: unexpected frame sizes")
        for width, frame in icon_frames:
            expect_png_frame(frame, width, f"icon.ico[{width}]")

        legacy_frames = parse_ico_frames(outputs["icon-32.ico"], "icon-32.ico")
        if tuple(width for width, _ in legacy_frames) != ICON_32_ICO_SIZES:
            raise ValueError("icon-32.ico: unexpected frame sizes")
        for width, frame in legacy_frames:
            expect_png_frame(frame, width, f"icon-32.ico[{width}]")

        icns_frames = parse_icns_frames(outputs["icon.icns"], "icon.icns")
        expected_chunks = {chunk: size for chunk, size in ICNS_CHUNKS}
        if icns_frames.keys() != expected_chunks.keys():
            raise ValueError(
                f"icon.icns: unexpected chunks {sorted(icns_frames.keys())}"
            )
        for chunk_type, size in ICNS_CHUNKS:
            expect_png_frame(
                icns_frames[chunk_type], size, f"icon.icns[{chunk_type.decode()}]"
            )

        validate_mono_png(
            outputs["tray-iconTemplate.png"],
            16,
            (0, 0, 0),
            "tray-iconTemplate.png",
            template=True,
        )
        validate_mono_png(
            outputs["tray-iconTemplate@2x.png"],
            32,
            (0, 0, 0),
            "tray-iconTemplate@2x.png",
            template=True,
        )
        validate_mono_png(
            outputs["tray-icon.png"],
            32,
            mono_color,
            "tray-icon.png",
            template=False,
        )
        tray_frames = parse_ico_frames(outputs["tray-icon.ico"], "tray-icon.ico")
        if tuple(width for width, _ in tray_frames) != TRAY_ICO_SIZES:
            raise ValueError("tray-icon.ico: unexpected frame sizes")
        for width, frame in tray_frames:
            validate_mono_png(
                frame,
                width,
                mono_color,
                f"tray-icon.ico[{width}]",
                template=False,
            )
    except ValueError as exc:
        problems.append(str(exc))
    return problems


def verify_sources() -> list[str]:
    problems: list[str] = []

    svg_files = sorted(
        str(path.relative_to(ROOT))
        for path in ICONS_DIR.rglob("*")
        if path.is_file() and path.suffix.lower() == ".svg"
    )
    for path in svg_files:
        problems.append(f"SVG logo files are not allowed under assets/icons: {path}")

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

    for name, (expected_size, expected_mode) in APPROVED_PNG_SPECS.items():
        path = SOURCES_DIR / name
        if not path.exists():
            continue
        try:
            image = open_png_rgba(path.read_bytes(), f"sources/{name}")
        except ValueError as exc:
            problems.append(str(exc))
            continue
        if image.mode != expected_mode:
            problems.append(
                f"source mode mismatch: sources/{name} (expected {expected_mode}, got {image.mode})"
            )
        if image.size != expected_size:
            problems.append(
                f"source size mismatch: sources/{name} "
                f"(expected {expected_size[0]}x{expected_size[1]}, got {image.size[0]}x{image.size[1]})"
            )

    favicon = SOURCES_DIR / "web-favicon.ico"
    if favicon.exists():
        try:
            frames = parse_ico_frames(favicon.read_bytes(), "sources/web-favicon.ico")
            if tuple(width for width, _ in frames) != APPROVED_FAVICON_ICO_SIZES:
                raise ValueError(
                    "sources/web-favicon.ico: unexpected frame sizes "
                    f"{tuple(width for width, _ in frames)}"
                )
            for width, frame in frames:
                expect_png_frame(frame, width, f"sources/web-favicon.ico[{width}]")
        except ValueError as exc:
            problems.append(str(exc))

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
    mono_source = open_png_rgba(
        (SOURCES_DIR / "mono-on-light.png").read_bytes(),
        "sources/mono-on-light.png",
    )
    mono_color = approved_mono_color(mono_source)
    problems = validate_outputs(outputs, mono_color)
    if problems:
        for problem in problems:
            print(f"ERROR: {problem}", file=sys.stderr)
        return 1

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
        print(f"OK: {len(outputs)} brand icons match approved sources (PNG-only)")
        return 0

    for name, data in outputs.items():
        (ICONS_DIR / name).write_bytes(data)
        print(f"wrote assets/icons/{name} ({len(data)} bytes, sha256 {sha256(data)})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
