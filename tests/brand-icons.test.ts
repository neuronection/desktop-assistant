import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';
import { inflateSync } from 'zlib';

const iconsDir = join(process.cwd(), 'assets', 'icons');
const sourcesDir = join(iconsDir, 'sources');

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

interface PngInfo {
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
  interlace: number;
}

interface DecodedPng extends PngInfo {
  pixels: Buffer;
}

interface IcoFrame {
  width: number;
  height: number;
  data: Buffer;
}

function parsePngHeader(data: Buffer): PngInfo {
  expect(data.subarray(0, 8)).toEqual(PNG_SIGNATURE);
  expect(data.subarray(12, 16).toString('ascii')).toBe('IHDR');
  return {
    width: data.readUInt32BE(16),
    height: data.readUInt32BE(20),
    bitDepth: data[24],
    colorType: data[25],
    interlace: data[28],
  };
}

function decodeRgbaPng(data: Buffer): DecodedPng {
  const header = parsePngHeader(data);
  expect(header.bitDepth).toBe(8);
  expect(header.colorType).toBe(6);
  expect(header.interlace).toBe(0);

  const idat: Buffer[] = [];
  let offset = 8;
  while (offset < data.length) {
    const length = data.readUInt32BE(offset);
    const type = data.subarray(offset + 4, offset + 8).toString('ascii');
    const body = data.subarray(offset + 8, offset + 8 + length);
    if (type === 'IDAT') idat.push(body);
    offset += 12 + length;
  }

  const raw = inflateSync(Buffer.concat(idat));
  const { width, height } = header;
  const stride = width * 4;
  const pixels = Buffer.alloc(stride * height);
  let cursor = 0;

  for (let y = 0; y < height; y += 1) {
    const filter = raw[cursor];
    cursor += 1;
    const row = raw.subarray(cursor, cursor + stride);
    cursor += stride;
    for (let x = 0; x < stride; x += 1) {
      const left = x >= 4 ? pixels[y * stride + x - 4] : 0;
      const up = y > 0 ? pixels[(y - 1) * stride + x] : 0;
      const upLeft = x >= 4 && y > 0 ? pixels[(y - 1) * stride + x - 4] : 0;
      let value: number;
      if (filter === 0) {
        value = row[x];
      } else if (filter === 1) {
        value = row[x] + left;
      } else if (filter === 2) {
        value = row[x] + up;
      } else if (filter === 3) {
        value = row[x] + Math.floor((left + up) / 2);
      } else if (filter === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        const predictor = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
        value = row[x] + predictor;
      } else {
        throw new Error(`unsupported PNG filter ${filter}`);
      }
      pixels[y * stride + x] = value & 0xff;
    }
  }

  return { ...header, pixels };
}

function parseIco(relativePath: string): IcoFrame[] {
  const data = readFileSync(join(iconsDir, relativePath));
  expect(data.readUInt16LE(0)).toBe(0);
  expect(data.readUInt16LE(2)).toBe(1);
  const count = data.readUInt16LE(4);
  expect(count).toBeGreaterThan(0);
  const directoryEnd = 6 + count * 16;
  expect(data.length).toBeGreaterThanOrEqual(directoryEnd);

  const frames: IcoFrame[] = [];
  for (let i = 0; i < count; i += 1) {
    const entry = 6 + i * 16;
    const width = data[entry] === 0 ? 256 : data[entry];
    const height = data[entry + 1] === 0 ? 256 : data[entry + 1];
    expect(data.readUInt16LE(entry + 4)).toBe(1);
    expect(data.readUInt16LE(entry + 6)).toBe(32);
    const size = data.readUInt32LE(entry + 8);
    const offset = data.readUInt32LE(entry + 12);
    expect(offset).toBeGreaterThanOrEqual(directoryEnd);
    expect(offset + size).toBeLessThanOrEqual(data.length);
    const frame = data.subarray(offset, offset + size);
    const header = parsePngHeader(frame);
    expect(header.width).toBe(width);
    expect(header.height).toBe(height);
    frames.push({ width, height, data: frame });
  }
  return frames;
}

function parseIcns(relativePath: string): Map<string, PngInfo> {
  const data = readFileSync(join(iconsDir, relativePath));
  expect(data.subarray(0, 4).toString('ascii')).toBe('icns');
  expect(data.readUInt32BE(4)).toBe(data.length);
  const chunks = new Map<string, PngInfo>();
  let offset = 8;
  while (offset < data.length) {
    expect(offset + 8).toBeLessThanOrEqual(data.length);
    const type = data.subarray(offset, offset + 4).toString('ascii');
    const length = data.readUInt32BE(offset + 4);
    expect(length).toBeGreaterThanOrEqual(8);
    expect(offset + length).toBeLessThanOrEqual(data.length);
    const body = data.subarray(offset + 8, offset + length);
    chunks.set(type, parsePngHeader(body));
    offset += length;
  }
  expect(offset).toBe(data.length);
  return chunks;
}

function pixelAt(image: DecodedPng, x: number, y: number): [number, number, number, number] {
  const index = (y * image.width + x) * 4;
  return [
    image.pixels[index],
    image.pixels[index + 1],
    image.pixels[index + 2],
    image.pixels[index + 3],
  ];
}

function uniqueOpaqueColors(image: DecodedPng): string[] {
  const colors = new Set<string>();
  for (let i = 0; i < image.pixels.length; i += 4) {
    if (image.pixels[i + 3] !== 255) continue;
    colors.add(`${image.pixels[i]},${image.pixels[i + 1]},${image.pixels[i + 2]}`);
  }
  return [...colors].sort();
}

function uniqueVisibleColors(image: DecodedPng): string[] {
  const colors = new Set<string>();
  for (let i = 0; i < image.pixels.length; i += 4) {
    if (image.pixels[i + 3] === 0) continue;
    colors.add(`${image.pixels[i]},${image.pixels[i + 1]},${image.pixels[i + 2]}`);
  }
  return [...colors].sort();
}

function expectTransparentCorners(image: DecodedPng): void {
  const corners = [
    pixelAt(image, 0, 0),
    pixelAt(image, image.width - 1, 0),
    pixelAt(image, 0, image.height - 1),
    pixelAt(image, image.width - 1, image.height - 1),
  ];
  for (const corner of corners) {
    expect(corner[3]).toBe(0);
  }
}

const RUNTIME_FILES = [
  'icon.png',
  'icon-64.png',
  'icon.ico',
  'icon-32.ico',
  'icon.icns',
  'tray-iconTemplate.png',
  'tray-iconTemplate@2x.png',
  'tray-icon.png',
  'tray-icon.ico',
  'hud-style-card.png',
  'hud-style-card@2x.png',
  'hud-style-edge.png',
  'hud-style-edge@2x.png',
  'hud-style-dot.png',
  'hud-style-dot@2x.png',
];

const SOURCE_FILES = [
  'square-512.png',
  'web-favicon.ico',
  'web-apple-touch-icon.png',
  'mono-on-light.png',
  'mono-on-dark.png',
];

function listFilesRecursive(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...listFilesRecursive(path));
    } else if (entry.isFile()) {
      files.push(path);
    }
  }
  return files;
}

describe('brand icons', () => {
  it('ships the approved canonical source copies', () => {
    for (const name of SOURCE_FILES) {
      const path = join(sourcesDir, name);
      expect(statSync(path).isFile()).toBe(true);
      expect(readFileSync(path).length).toBeGreaterThan(0);
    }
  });

  it('has no stale or unexpected runtime icon files', () => {
    const entries = readdirSync(iconsDir).filter((entry) => !entry.startsWith('.'));
    expect(entries.sort()).toEqual([...RUNTIME_FILES, 'sources'].sort());
    for (const name of SOURCE_FILES) {
      expect(statSync(join(sourcesDir, name)).isFile()).toBe(true);
    }
  });

  it('exposes no SVG logo files anywhere under assets/icons', () => {
    const svgFiles = listFilesRecursive(iconsDir)
      .filter((path) => path.toLowerCase().endsWith('.svg'))
      .map((path) => path.slice(iconsDir.length + 1));
    expect(svgFiles).toEqual([]);
  });

  it('ships approved matte PNG sources with expected dimensions and RGBA mode', () => {
    const expected: Record<string, { width: number; height: number }> = {
      'square-512.png': { width: 512, height: 512 },
      'mono-on-light.png': { width: 256, height: 256 },
      'mono-on-dark.png': { width: 256, height: 256 },
      'web-apple-touch-icon.png': { width: 180, height: 180 },
    };
    for (const [name, size] of Object.entries(expected)) {
      const header = parsePngHeader(readFileSync(join(sourcesDir, name)));
      expect({ width: header.width, height: header.height }).toEqual(size);
      expect(header.bitDepth).toBe(8);
      expect(header.colorType).toBe(6);
      expect(header.interlace).toBe(0);
    }
  });

  it('ships the approved 512 px icon and a 64 px derived icon', () => {
    const iconPng = readFileSync(join(iconsDir, 'icon.png'));
    const sourcePng = readFileSync(join(sourcesDir, 'square-512.png'));
    expect(iconPng.equals(sourcePng)).toBe(true);
    const icon = parsePngHeader(iconPng);
    expect({ width: icon.width, height: icon.height }).toEqual({ width: 512, height: 512 });
    const small = parsePngHeader(readFileSync(join(iconsDir, 'icon-64.png')));
    expect({ width: small.width, height: small.height }).toEqual({ width: 64, height: 64 });
  });

  it('ships valid multi-size Windows ICOs from the approved 512 render', () => {
    const iconFrames = parseIco('icon.ico');
    expect(iconFrames.map((frame) => frame.width)).toEqual([16, 24, 32, 48, 64, 128, 256]);
    for (const frame of iconFrames) {
      expect(frame.height).toBe(frame.width);
    }

    const legacyFrames = parseIco('icon-32.ico');
    expect(legacyFrames.map((frame) => frame.width)).toEqual([16, 32, 48]);
    for (const frame of legacyFrames) {
      expect(frame.height).toBe(frame.width);
    }
  });

  it('ships a valid ICNS with PNG chunks for every required size', () => {
    const chunks = parseIcns('icon.icns');
    const expected: Record<string, number> = {
      icp4: 16,
      icp5: 32,
      icp6: 64,
      ic07: 128,
      ic08: 256,
      ic09: 512,
      ic10: 1024,
    };
    expect([...chunks.keys()].sort()).toEqual(Object.keys(expected).sort());
    for (const [type, size] of Object.entries(expected)) {
      const chunk = chunks.get(type);
      expect(chunk, `missing ICNS chunk ${type}`).toBeDefined();
      expect(chunk?.width).toBe(size);
      expect(chunk?.height).toBe(size);
    }
  });

  it('ships pure-black transparent macOS template tray icons at 16 and 32 px', () => {
    const expected: Record<string, number> = {
      'tray-iconTemplate.png': 16,
      'tray-iconTemplate@2x.png': 32,
    };
    for (const [name, size] of Object.entries(expected)) {
      const image = decodeRgbaPng(readFileSync(join(iconsDir, name)));
      expect({ width: image.width, height: image.height }).toEqual({ width: size, height: size });
      expectTransparentCorners(image);
      const alphas = new Set<number>();
      for (let i = 0; i < image.pixels.length; i += 4) {
        expect(image.pixels[i]).toBe(0);
        expect(image.pixels[i + 1]).toBe(0);
        expect(image.pixels[i + 2]).toBe(0);
        alphas.add(image.pixels[i + 3]);
      }
      expect(alphas.has(0)).toBe(true);
      expect(alphas.has(255)).toBe(true);
    }
  });

  it('ships transparent monochrome Windows/Linux tray icons from the approved mono mark', () => {
    const monoSource = decodeRgbaPng(readFileSync(join(sourcesDir, 'mono-on-light.png')));
    const approvedColors = uniqueOpaqueColors(monoSource);
    expect(approvedColors).toHaveLength(1);

    const trayPng = decodeRgbaPng(readFileSync(join(iconsDir, 'tray-icon.png')));
    expect({ width: trayPng.width, height: trayPng.height }).toEqual({ width: 32, height: 32 });
    expectTransparentCorners(trayPng);
    expect(uniqueOpaqueColors(trayPng)).toEqual(approvedColors);
    expect(uniqueVisibleColors(trayPng)).toEqual(approvedColors);

    const trayIco = parseIco('tray-icon.ico');
    expect(trayIco.map((frame) => frame.width)).toEqual([16, 32, 48]);
    for (const frame of trayIco) {
      expect(frame.height).toBe(frame.width);
      const image = decodeRgbaPng(frame.data);
      expect({ width: image.width, height: image.height }).toEqual({
        width: frame.width,
        height: frame.height,
      });
      expectTransparentCorners(image);
      expect(uniqueOpaqueColors(image)).toEqual(approvedColors);
      expect(uniqueVisibleColors(image)).toEqual(approvedColors);
    }
  });
});
