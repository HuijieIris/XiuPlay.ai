import { deflateSync } from 'node:zlib';

/**
 * Deterministic, dependency-free artwork and audio for the Monogatari story
 * template.
 *
 * The XiuPlay.ai image gate requires a host-produced image asset
 * (`public/assets/images/*.{png,jpg,webp}`) that real production code loads.
 * The story template therefore ships host-built PNG scenery, character
 * portraits and UI overlays instead of asking the player to import artwork just
 * to reach a playable demo.
 *
 * Every file is generated from fixed inputs with no randomness, so two hosts
 * produce byte-identical output and the workspace stays diff-stable.
 */

export interface StoryTemplateAsset {
  /** Project-relative path. */
  path: string;
  /** MIME type implied by the extension. */
  contentType: string;
  /** Asset-pack role used later by the asset coverage gate. */
  role: 'background' | 'character' | 'ui' | 'audio';
  /** Stable subject identity for downstream coverage checks. */
  subjectId: string;
  data: Buffer;
}

interface Color {
  r: number;
  g: number;
  b: number;
}

interface Raster {
  width: number;
  height: number;
  pixels: Float32Array;
}

const SCENE_WIDTH = 960;
const SCENE_HEIGHT = 540;
const PORTRAIT_WIDTH = 480;
const PORTRAIT_HEIGHT = 720;

/** CRC table shared by every PNG chunk written here. */
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value;
  }
  return table;
})();

function crc32(buffer: Buffer): number {
  let crc = -1;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ -1) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBytes = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])), 0);
  return Buffer.concat([length, typeBytes, data, crc]);
}

/** Encodes an RGB buffer as a PNG using filter type 0 for every scanline. */
export function encodePng(width: number, height: number, rgb: Uint8Array): Buffer {
  if (rgb.length !== width * height * 3) {
    throw new Error(`PNG buffer must be ${width}x${height}x3 bytes, received ${rgb.length}`);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // colour type: truecolour
  header[10] = 0; // deflate
  header[11] = 0; // adaptive filtering
  header[12] = 0; // no interlace
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    Buffer.from(rgb.buffer, rgb.byteOffset + y * stride, stride).copy(
      raw,
      y * (stride + 1) + 1,
    );
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function createRaster(width: number, height: number): Raster {
  return { width, height, pixels: new Float32Array(width * height * 3) };
}

function paintPixel(raster: Raster, x: number, y: number, color: Color): void {
  if (x < 0 || y < 0 || x >= raster.width || y >= raster.height) return;
  const offset = (y * raster.width + x) * 3;
  raster.pixels[offset] = color.r;
  raster.pixels[offset + 1] = color.g;
  raster.pixels[offset + 2] = color.b;
}

/** Alpha-blends a colour over a pixel so gradients stay smooth. */
function blendPixel(raster: Raster, x: number, y: number, color: Color, alpha: number): void {
  if (x < 0 || y < 0 || x >= raster.width || y >= raster.height) return;
  const weight = Math.min(1, Math.max(0, alpha));
  if (weight <= 0) return;
  const offset = (y * raster.width + x) * 3;
  raster.pixels[offset] += (color.r - raster.pixels[offset]!) * weight;
  raster.pixels[offset + 1] += (color.g - raster.pixels[offset + 1]!) * weight;
  raster.pixels[offset + 2] += (color.b - raster.pixels[offset + 2]!) * weight;
}

function mixColors(from: Color, to: Color, amount: number): Color {
  return {
    r: from.r + (to.r - from.r) * amount,
    g: from.g + (to.g - from.g) * amount,
    b: from.b + (to.b - from.b) * amount,
  };
}

function fillVerticalGradient(
  raster: Raster,
  top: Color,
  bottom: Color,
  yStart = 0,
  yEnd = raster.height,
): void {
  const span = Math.max(1, yEnd - yStart - 1);
  for (let y = yStart; y < yEnd; y += 1) {
    const color = mixColors(top, bottom, (y - yStart) / span);
    for (let x = 0; x < raster.width; x += 1) paintPixel(raster, x, y, color);
  }
}

function fillRadialGlow(
  raster: Raster,
  centerX: number,
  centerY: number,
  radius: number,
  color: Color,
  intensity: number,
): void {
  const minY = Math.max(0, Math.floor(centerY - radius));
  const maxY = Math.min(raster.height - 1, Math.ceil(centerY + radius));
  const minX = Math.max(0, Math.floor(centerX - radius));
  const maxX = Math.min(raster.width - 1, Math.ceil(centerX + radius));
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const distance = Math.hypot(x - centerX, y - centerY) / radius;
      if (distance >= 1) continue;
      const falloff = (1 - distance) ** 2;
      blendPixel(raster, x, y, color, falloff * intensity);
    }
  }
}

function fillRect(
  raster: Raster,
  x: number,
  y: number,
  width: number,
  height: number,
  color: Color,
  alpha = 1,
): void {
  for (let row = y; row < y + height; row += 1) {
    for (let column = x; column < x + width; column += 1) {
      blendPixel(raster, column, row, color, alpha);
    }
  }
}

/** Draws a soft-edged filled ellipse, used for heads, shoulders and lamps. */
function fillEllipse(
  raster: Raster,
  centerX: number,
  centerY: number,
  radiusX: number,
  radiusY: number,
  color: Color,
  alpha = 1,
  feather = 1.5,
): void {
  const minY = Math.max(0, Math.floor(centerY - radiusY - feather));
  const maxY = Math.min(raster.height - 1, Math.ceil(centerY + radiusY + feather));
  const minX = Math.max(0, Math.floor(centerX - radiusX - feather));
  const maxX = Math.min(raster.width - 1, Math.ceil(centerX + radiusX + feather));
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const normalized = Math.hypot((x - centerX) / radiusX, (y - centerY) / radiusY);
      const edge = 1 - (normalized - 1) / (feather / Math.max(radiusX, radiusY));
      if (normalized > 1 + feather / Math.max(radiusX, radiusY)) continue;
      blendPixel(raster, x, y, color, alpha * Math.min(1, Math.max(0, edge)));
    }
  }
}

/** Deterministic value noise so background grain never depends on randomness. */
function valueNoise(x: number, y: number, seed: number): number {
  const raw = Math.sin((x * 127.1 + y * 311.7 + seed * 74.7) * 0.017) * 43758.5453;
  return raw - Math.floor(raw);
}

function addGrain(raster: Raster, seed: number, amount: number): void {
  for (let y = 0; y < raster.height; y += 1) {
    for (let x = 0; x < raster.width; x += 1) {
      const noise = (valueNoise(x, y, seed) - 0.5) * amount;
      const offset = (y * raster.width + x) * 3;
      raster.pixels[offset] = Math.min(255, Math.max(0, raster.pixels[offset]! + noise));
      raster.pixels[offset + 1] = Math.min(255, Math.max(0, raster.pixels[offset + 1]! + noise));
      raster.pixels[offset + 2] = Math.min(255, Math.max(0, raster.pixels[offset + 2]! + noise));
    }
  }
}

function rasterToPng(raster: Raster): Buffer {
  const rgb = new Uint8Array(raster.width * raster.height * 3);
  for (let index = 0; index < rgb.length; index += 1) {
    rgb[index] = Math.min(255, Math.max(0, Math.round(raster.pixels[index]!)));
  }
  return encodePng(raster.width, raster.height, rgb);
}

/** The archive reading room: tall shelves, hanging lamps, cold night light. */
function renderArchiveScene(): Buffer {
  const raster = createRaster(SCENE_WIDTH, SCENE_HEIGHT);
  fillVerticalGradient(raster, { r: 26, g: 30, b: 44 }, { r: 10, g: 12, b: 20 });
  // Wall panelling behind the shelves.
  fillRect(raster, 0, 90, SCENE_WIDTH, 360, { r: 32, g: 36, b: 52 }, 0.9);
  for (let index = 0; index < 7; index += 1) {
    const shelfX = 40 + index * 130;
    fillRect(raster, shelfX, 120, 104, 300, { r: 48, g: 38, b: 32 });
    fillRect(raster, shelfX + 6, 126, 92, 288, { r: 22, g: 22, b: 28 });
    for (let shelf = 0; shelf < 5; shelf += 1) {
      const shelfY = 140 + shelf * 56;
      fillRect(raster, shelfX + 6, shelfY + 44, 92, 6, { r: 58, g: 46, b: 36 });
      for (let book = 0; book < 9; book += 1) {
        const bookHeight = 26 + Math.round(valueNoise(index, shelf * 9 + book, 5) * 14);
        const palette: Color[] = [
          { r: 92, g: 46, b: 44 },
          { r: 44, g: 66, b: 78 },
          { r: 78, g: 72, b: 44 },
          { r: 54, g: 52, b: 72 },
        ];
        const color = palette[(index + shelf + book) % palette.length]!;
        fillRect(raster, shelfX + 8 + book * 10, shelfY + 44 - bookHeight, 8, bookHeight, color, 0.92);
      }
    }
  }
  // Two hanging lamps with warm pools of light.
  for (const lampX of [280, 660]) {
    fillRect(raster, lampX - 2, 0, 4, 74, { r: 60, g: 56, b: 50 });
    fillEllipse(raster, lampX, 84, 26, 16, { r: 248, g: 216, b: 150 }, 1);
    fillRadialGlow(raster, lampX, 96, 230, { r: 246, g: 208, b: 140 }, 0.34);
  }
  // Reading table and an open folder on it.
  fillRect(raster, 180, 430, 600, 26, { r: 62, g: 48, b: 38 });
  fillRect(raster, 300, 456, 22, 84, { r: 46, g: 34, b: 28 });
  fillRect(raster, 640, 456, 22, 84, { r: 46, g: 34, b: 28 });
  fillRect(raster, 372, 404, 216, 30, { r: 214, g: 204, b: 176 }, 0.95);
  fillRect(raster, 372, 404, 216, 3, { r: 158, g: 148, b: 124 }, 0.95);
  // Rain streaks on the window at the back.
  for (let index = 0; index < 90; index += 1) {
    const x = Math.round(valueNoise(index, 3, 11) * SCENE_WIDTH);
    const y = Math.round(valueNoise(index, 7, 13) * 300);
    fillRect(raster, x, y, 1, 14, { r: 150, g: 178, b: 208 }, 0.18);
  }
  addGrain(raster, 17, 9);
  return rasterToPng(raster);
}

/** The harbour lighthouse: night sky, sea, tower beam. */
function renderLighthouseScene(): Buffer {
  const raster = createRaster(SCENE_WIDTH, SCENE_HEIGHT);
  fillVerticalGradient(raster, { r: 16, g: 24, b: 46 }, { r: 40, g: 62, b: 88 });
  // Moon and stars.
  fillEllipse(raster, 760, 96, 40, 40, { r: 236, g: 240, b: 226 }, 1);
  fillRadialGlow(raster, 760, 96, 150, { r: 200, g: 216, b: 236 }, 0.28);
  for (let index = 0; index < 130; index += 1) {
    const x = Math.round(valueNoise(index, 1, 21) * SCENE_WIDTH);
    const y = Math.round(valueNoise(index, 2, 23) * 240);
    const brightness = 0.18 + valueNoise(index, 3, 25) * 0.5;
    fillRect(raster, x, y, 1, 1, { r: 236, g: 240, b: 255 }, brightness);
  }
  // Distant cliffs.
  for (let x = 0; x < SCENE_WIDTH; x += 1) {
    const ridge = 300 + Math.sin(x * 0.006) * 28 + Math.sin(x * 0.021) * 12;
    fillRect(raster, x, Math.round(ridge), 1, SCENE_HEIGHT - Math.round(ridge), { r: 22, g: 30, b: 40 });
  }
  // Sea with light banding.
  for (let y = 352; y < SCENE_HEIGHT; y += 1) {
    const depth = (y - 352) / (SCENE_HEIGHT - 352);
    const color = mixColors({ r: 30, g: 58, b: 84 }, { r: 12, g: 24, b: 38 }, depth);
    fillRect(raster, 0, y, SCENE_WIDTH, 1, color);
  }
  for (let index = 0; index < 42; index += 1) {
    const y = 366 + Math.round(valueNoise(index, 5, 31) * 160);
    const x = Math.round(valueNoise(index, 6, 33) * SCENE_WIDTH);
    const length = 24 + Math.round(valueNoise(index, 7, 35) * 70);
    fillRect(raster, x, y, length, 2, { r: 180, g: 206, b: 226 }, 0.22);
  }
  // Lighthouse tower.
  const towerX = 214;
  fillRect(raster, towerX - 34, 196, 68, 176, { r: 226, g: 228, b: 224 });
  fillRect(raster, towerX - 34, 262, 68, 22, { r: 176, g: 66, b: 58 });
  fillRect(raster, towerX - 34, 314, 68, 22, { r: 176, g: 66, b: 58 });
  fillRect(raster, towerX - 46, 372, 92, 16, { r: 150, g: 152, b: 148 });
  fillRect(raster, towerX - 30, 150, 60, 48, { r: 44, g: 46, b: 50 });
  fillRect(raster, towerX - 22, 158, 44, 34, { r: 250, g: 232, b: 160 }, 0.95);
  // Rotating beam.
  fillRadialGlow(raster, towerX, 174, 190, { r: 252, g: 236, b: 168 }, 0.3);
  for (let step = 0; step < 220; step += 1) {
    const progress = step / 220;
    const x = towerX + 20 + progress * 420;
    const y = 172 - progress * 66;
    fillRect(raster, Math.round(x), Math.round(y), 2, Math.round(2 + progress * 12), { r: 250, g: 238, b: 176 }, 0.22 * (1 - progress));
  }
  addGrain(raster, 41, 8);
  return rasterToPng(raster);
}

interface PortraitOptions {
  backdrop: Color;
  backdropDeep: Color;
  coat: Color;
  coatShadow: Color;
  hair: Color;
  hairShadow: Color;
  skin: Color;
  accent: Color;
  /** 0 = short crop, 1 = shoulder length. */
  hairLength: number;
  /** 0 = level collar, 1 = raised scarf. */
  collarLift: number;
  /** Adds a thin pair of spectacles. */
  glasses: boolean;
}

function renderPortrait(options: PortraitOptions): Buffer {
  const raster = createRaster(PORTRAIT_WIDTH, PORTRAIT_HEIGHT);
  fillVerticalGradient(raster, options.backdrop, options.backdropDeep);
  fillRadialGlow(raster, PORTRAIT_WIDTH / 2, 230, 300, options.accent, 0.16);

  const centerX = PORTRAIT_WIDTH / 2;
  const headCenterY = 300;
  const headRadiusY = 148;
  const shoulderY = 520;
  // Neck first, so the head and collar can trim it into a natural shape.
  fillRect(raster, centerX - 40, headCenterY + 40, 80, 150, options.skin, 1);
  fillRect(raster, centerX - 40, headCenterY + 84, 80, 60, options.coatShadow, 0.2);

  // Shoulders / coat reach the bottom edge so the bust reads as a portrait.
  fillEllipse(raster, centerX, shoulderY + 150, 250, 200, options.coatShadow, 1, 5);
  fillEllipse(raster, centerX, shoulderY + 162, 212, 178, options.coat, 1, 5);

  // Collar sitting on the shoulder line.
  const collarY = shoulderY - options.collarLift * 34;
  fillEllipse(raster, centerX, collarY, 152, 46, options.accent, 0.94);
  fillEllipse(raster, centerX, headCenterY + 116, 56, 34, options.coatShadow, 0.95);

  // Head drawn over the neck and collar edge.
  fillEllipse(raster, centerX, headCenterY, 122, headRadiusY, options.skin, 1, 2.5);
  // Jaw shading.
  fillEllipse(raster, centerX, headCenterY + 80, 96, 66, options.skin, 0.6, 3);

  // Hair: a cap plus optional length down both sides.
  const hairCapY = headCenterY - 92;
  fillEllipse(raster, centerX, hairCapY, 132, 104, options.hairShadow, 1, 3);
  fillEllipse(raster, centerX, hairCapY - 10, 126, 96, options.hair, 1, 3);
  if (options.hairLength > 0.05) {
    const length = 120 + options.hairLength * 230;
    fillEllipse(
      raster,
      centerX - 110,
      hairCapY + length / 2,
      34,
      length / 2,
      options.hairShadow,
      0.96,
      3,
    );
    fillEllipse(
      raster,
      centerX + 110,
      hairCapY + length / 2,
      34,
      length / 2,
      options.hairShadow,
      0.96,
      3,
    );
  }
  // Fringe sits inside the cap rather than below it.
  fillEllipse(raster, centerX - 40, hairCapY + 34, 58, 32, options.hair, 0.98, 3);
  fillEllipse(raster, centerX + 42, hairCapY + 30, 54, 28, options.hair, 0.98, 3);

  // Eyes.
  const eyeY = headCenterY + 20;
  for (const eyeX of [centerX - 46, centerX + 46]) {
    fillEllipse(raster, eyeX, eyeY, 24, 15, { r: 248, g: 248, b: 250 }, 1);
    fillEllipse(raster, eyeX, eyeY, 11, 12, options.hairShadow, 1);
    fillEllipse(raster, eyeX - 3, eyeY - 4, 4, 4, { r: 252, g: 252, b: 255 }, 0.9);
  }
  // Brows sit clearly above the eyes rather than clipping them.
  fillEllipse(raster, centerX - 46, eyeY - 34, 24, 4, options.hairShadow, 0.9);
  fillEllipse(raster, centerX + 46, eyeY - 34, 24, 4, options.hairShadow, 0.9);
  // Mouth.
  fillRect(raster, centerX - 14, headCenterY + 88, 28, 4, { r: 150, g: 88, b: 88 }, 0.85);

  if (options.glasses) {
    fillEllipse(raster, centerX - 46, eyeY, 30, 22, options.accent, 0.2);
    fillEllipse(raster, centerX + 46, eyeY, 30, 22, options.accent, 0.2);
    fillRect(raster, centerX - 20, eyeY - 2, 40, 3, options.accent, 0.75);
    fillRect(raster, centerX - 76, eyeY - 4, 6, 3, options.accent, 0.75);
    fillRect(raster, centerX + 70, eyeY - 4, 6, 3, options.accent, 0.75);
  }

  addGrain(raster, 61, 6);
  return rasterToPng(raster);
}

/** Translucent dialog-surface overlay so the text box reads over any scene. */
function renderDialogOverlay(): Buffer {
  const raster = createRaster(SCENE_WIDTH, 220);
  fillVerticalGradient(raster, { r: 10, g: 12, b: 20 }, { r: 18, g: 20, b: 30 });
  fillRect(raster, 0, 0, SCENE_WIDTH, 3, { r: 214, g: 176, b: 96 }, 0.9);
  fillRect(raster, 0, 3, SCENE_WIDTH, 1, { r: 214, g: 176, b: 96 }, 0.35);
  addGrain(raster, 73, 6);
  return rasterToPng(raster);
}

/**
 * Deterministic ambient loop rendered as PCM16 WAV.
 *
 * A slow arpeggio over a steady drone keeps the demo audible without shipping
 * binary audio the repository owner has no rights to. The waveform is periodic
 * inside the file so looping playback does not click.
 */
export function encodeAmbientMusic(options: {
  seconds: number;
  sampleRate: number;
  /** Root frequency in Hz. */
  root: number;
  /** Semitone offsets of the arpeggio, one per beat. */
  pattern: readonly number[];
  beatSeconds: number;
}): Buffer {
  const { seconds, sampleRate, root, pattern, beatSeconds } = options;
  if (!(seconds > 0) || !(sampleRate > 0) || pattern.length === 0) {
    throw new Error('Ambient music requires positive duration, sample rate and pattern');
  }
  const totalSamples = Math.round(seconds * sampleRate);
  const samples = Buffer.alloc(totalSamples * 2);
  const fadeSamples = Math.round(Math.min(0.02, seconds / 8) * sampleRate);
  for (let index = 0; index < totalSamples; index += 1) {
    const time = index / sampleRate;
    const beatIndex = Math.floor(time / beatSeconds) % pattern.length;
    const beatPhase = (time % beatSeconds) / beatSeconds;
    const semitones = pattern[beatIndex]!;
    const arpeggio = Math.sin(2 * Math.PI * root * 2 ** (semitones / 12) * time);
    // Percussive envelope that decays within each beat.
    const envelope = Math.exp(-beatPhase * 4.2);
    const drone = Math.sin(2 * Math.PI * (root / 2) * time) * 0.35
      + Math.sin(2 * Math.PI * (root / 4) * time) * 0.22;
    const tremolo = 0.85 + 0.15 * Math.sin(2 * Math.PI * 0.5 * time);
    let value = (arpeggio * envelope * 0.32 + drone * 0.5) * tremolo * 0.42;
    // Gentle edge fades keep a looped buffer from clicking.
    if (index < fadeSamples) value *= index / fadeSamples;
    if (index >= totalSamples - fadeSamples) value *= (totalSamples - index - 1) / fadeSamples;
    const int16 = Math.max(-32768, Math.min(32767, Math.round(value * 32767)));
    samples.writeInt16LE(int16, index * 2);
  }
  return Buffer.concat([wavHeader(totalSamples * 2, sampleRate), samples]);
}

function wavHeader(dataBytes: number, sampleRate: number): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + dataBytes, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(dataBytes, 40);
  return header;
}

/**
 * Every asset the demo story needs, in a stable order.
 *
 * Paths deliberately follow the host image convention
 * (`public/assets/images/<name>.png`) so the existing image attestation and
 * visual-coverage gates can validate them without any special casing.
 */
export function storyTemplateAssets(): StoryTemplateAsset[] {
  return [
    {
      path: 'public/assets/images/archive-reading-room.png',
      contentType: 'image/png',
      role: 'background',
      subjectId: 'scene-archive',
      data: renderArchiveScene(),
    },
    {
      path: 'public/assets/images/lighthouse-night.png',
      contentType: 'image/png',
      role: 'background',
      subjectId: 'scene-lighthouse',
      data: renderLighthouseScene(),
    },
    {
      path: 'public/assets/images/lin-wanqing.png',
      contentType: 'image/png',
      role: 'character',
      subjectId: 'character-lin',
      data: renderPortrait({
        backdrop: { r: 34, g: 40, b: 58 },
        backdropDeep: { r: 14, g: 18, b: 28 },
        coat: { r: 68, g: 92, b: 122 },
        coatShadow: { r: 40, g: 56, b: 78 },
        hair: { r: 46, g: 40, b: 52 },
        hairShadow: { r: 28, g: 24, b: 32 },
        skin: { r: 236, g: 206, b: 186 },
        accent: { r: 126, g: 178, b: 214 },
        hairLength: 0.18,
        collarLift: 0.1,
        glasses: false,
      }),
    },
    {
      path: 'public/assets/images/shen-mu.png',
      contentType: 'image/png',
      role: 'character',
      subjectId: 'character-shen',
      data: renderPortrait({
        backdrop: { r: 58, g: 36, b: 40 },
        backdropDeep: { r: 26, g: 14, b: 18 },
        coat: { r: 132, g: 64, b: 60 },
        coatShadow: { r: 88, g: 40, b: 40 },
        hair: { r: 62, g: 34, b: 34 },
        hairShadow: { r: 36, g: 18, b: 20 },
        skin: { r: 244, g: 214, b: 194 },
        accent: { r: 226, g: 168, b: 96 },
        hairLength: 0.92,
        collarLift: 0.8,
        glasses: false,
      }),
    },
    {
      path: 'public/assets/images/zhou-xubai.png',
      contentType: 'image/png',
      role: 'character',
      subjectId: 'character-zhou',
      data: renderPortrait({
        backdrop: { r: 40, g: 46, b: 40 },
        backdropDeep: { r: 18, g: 22, b: 18 },
        coat: { r: 96, g: 104, b: 116 },
        coatShadow: { r: 62, g: 68, b: 78 },
        hair: { r: 208, g: 208, b: 202 },
        hairShadow: { r: 150, g: 152, b: 148 },
        skin: { r: 230, g: 200, b: 178 },
        accent: { r: 150, g: 196, b: 160 },
        hairLength: 0.08,
        collarLift: 0.25,
        glasses: true,
      }),
    },
    {
      path: 'public/assets/images/dialog-overlay.png',
      contentType: 'image/png',
      role: 'ui',
      subjectId: 'ui-dialog',
      data: renderDialogOverlay(),
    },
    {
      path: 'public/assets/audio/suspense-theme.wav',
      contentType: 'audio/wav',
      role: 'audio',
      subjectId: 'music-suspense',
      data: encodeAmbientMusic({
        seconds: 16,
        sampleRate: 22_050,
        root: 196,
        beatSeconds: 0.8,
        pattern: [0, 3, 7, 10, 7, 3, -2, 1],
      }),
    },
  ];
}
