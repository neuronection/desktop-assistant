import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';

const MB = 1024 * 1024;
const SIZES = [1, 4.3, 12.5];
const ROUNDS = 7;

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function time(fn) {
  const started = performance.now();
  fn();
  return performance.now() - started;
}

function medianOf(fn) {
  const samples = [];
  for (let round = 0; round < ROUNDS; round += 1) {
    samples.push(time(fn));
  }
  return median(samples);
}

const dir = mkdtempSync(join(tmpdir(), 'da-tts-bench-'));
const rows = [];

for (const size of SIZES) {
  const bytes = Math.round(size * MB);
  const audio = Buffer.alloc(bytes, 7);
  const base64 = audio.toString('base64');
  const dataUrl = `data:audio/wav;base64,${base64}`;
  const file = join(dir, `chunk-${bytes}.wav`);

  const encode = medianOf(() => audio.toString('base64'));
  const clone = medianOf(() => structuredClone(dataUrl));
  const decode = medianOf(() => Buffer.from(base64, 'base64'));
  const write = medianOf(() => writeFileSync(file, audio));
  const read = medianOf(() => readFileSync(file));
  const cached = readFileSync(file);
  const responseCopy = medianOf(() => new Response(new Uint8Array(cached)));
  const responseDirect = medianOf(() => new Response(cached));

  rows.push({
    'raw MB': size.toFixed(1),
    'encode ms': encode.toFixed(1),
    'ipc clone ms': clone.toFixed(1),
    'decode ms': decode.toFixed(1),
    'data path ms': (encode + clone + decode).toFixed(1),
    'write ms': write.toFixed(1),
    'read ms': read.toFixed(1),
    'resp copy ms': responseCopy.toFixed(1),
    'resp direct ms': responseDirect.toFixed(1),
  });
}

rmSync(dir, { recursive: true, force: true });
console.table(rows);
console.log('Node-side approximation only: encode/clone/decode stand in for the main');
console.log('process, the IPC structured clone, and Chromium base64 parsing; disk and');
console.log('demux cost are machine-specific. Median of', ROUNDS, 'rounds.');
