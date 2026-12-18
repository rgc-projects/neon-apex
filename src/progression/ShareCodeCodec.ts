import { COSMETIC_PACKS } from './CosmeticManager';
import { currencyManager, makePartKey, pricedParts, type PricedPart } from './CurrencyManager';
import { LIVERY_PRESETS } from './LiveryPresets';
import {
  MECHANICAL_PARTS,
  MECHANICAL_SLOTS,
  TUNING_KEYS,
  TUNING_PRESETS,
  createDefaultMechanicalLoadout,
  sanitizeMechanicalLoadout,
  type VehicleMechanicalLoadout,
} from './VehicleMechanicalLoadout';
import {
  ALL_CAR_IDS,
  BODY_KIT_OPTIONS,
  CALIPER_COLOR_OPTIONS,
  CAMBER_OPTIONS,
  EXHAUST_STYLE_OPTIONS,
  FLAME_COLOR_OPTIONS,
  HEADLIGHT_TINT_OPTIONS,
  LIVERY_PATTERN_OPTIONS,
  PAINT_FINISH_OPTIONS,
  RIM_COLOR_OPTIONS,
  RIM_STYLE_OPTIONS,
  SMOKE_COLOR_OPTIONS,
  SPOILER_OPTIONS,
  STANCE_OPTIONS,
  TIRE_STYLE_OPTIONS,
  UNDERGLOW_COLOR_OPTIONS,
  WINDOW_TINT_OPTIONS,
  createDefaultLoadout,
  isValidCarId,
  sanitizeLoadout,
  type CarId,
  type VehicleVisualLoadout,
} from './VehicleVisualLoadout';

export type AeroHardware = Pick<VehicleVisualLoadout, 'spoiler' | 'bodyKit' | 'stance'>;
type Failure = { ok: false; reason: 'format' | 'checksum' | 'version' | 'car' };
type Livery = { ok: true; carId: CarId; loadout: VehicleVisualLoadout };
type Tune = { ok: true; carId: CarId; mech: VehicleMechanicalLoadout; aero: AeroHardware };
export type DecodedBuild = Livery | Tune | (Livery & Tune);

const V2_VERSION = 2;
const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const B32_MAP: Record<string, number> = {};
for (let i = 0; i < B32.length; i++) B32_MAP[B32[i]] = i;
B32_MAP['O'] = 0;
B32_MAP['I'] = 1;
B32_MAP['L'] = 1;

const packs = new Set(COSMETIC_PACKS.map((p) => p.id));

// Curated 32-entry fast color palette (5 bits instead of 24 bits for all standard swatches)
const FAST_PALETTE: number[] = Array.from(
  new Set<number>(
    [
      0x000000,
      0xffffff,
      ...RIM_COLOR_OPTIONS.map((o) => o.rgb),
      ...CALIPER_COLOR_OPTIONS.map((o) => o.rgb),
      ...UNDERGLOW_COLOR_OPTIONS.map((o) => o.rgb),
      ...FLAME_COLOR_OPTIONS.map((o) => o.rgb),
      ...SMOKE_COLOR_OPTIONS.map((o) => o.rgb),
    ].filter((c): c is number => c !== null)
  )
).slice(0, 32);

const FAST_PALETTE_INDEX = new Map<number, number>(FAST_PALETTE.map((rgb, i) => [rgb, i]));

// Pure cosmetic options in Livery codes (strictly separated from Performance/Aero spoiler, bodyKit, stance!)
const LIVERY_EXTRA_OPTIONS = [
  ['exhaustStyle', EXHAUST_STYLE_OPTIONS, 3],
  ['rimStyle', RIM_STYLE_OPTIONS, 4],
  ['tireStyle', TIRE_STYLE_OPTIONS, 3],
  ['camberDeg', CAMBER_OPTIONS, 2],
  ['windowTint', WINDOW_TINT_OPTIONS, 2],
  ['headlightTint', HEADLIGHT_TINT_OPTIONS, 2],
] as const;

const LIVERY_PAINT_OPTIONS = [
  ['packId', COSMETIC_PACKS, 3],
  ['liveryPattern', LIVERY_PATTERN_OPTIONS, 4],
  ['finish', PAINT_FINISH_OPTIONS, 4],
] as const;

const AERO_OPTIONS = [
  ['spoiler', SPOILER_OPTIONS, 4],
  ['bodyKit', BODY_KIT_OPTIONS, 3],
  ['stance', STANCE_OPTIONS, 2],
] as const;

const MECH_BITS: readonly number[] = [3, 2, 2, 2, 2, 2];

const LIVERY_COLORS = [
  'primaryRgb',
  'liverySecondaryRgb',
  'liveryAccentRgb',
  'rimRgb',
  'caliperRgb',
  'underglowRgb',
  'flameRgb',
  'smokeRgb',
] as const;

const EXTRA_COLORS = ['rimRgb', 'caliperRgb', 'underglowRgb', 'flameRgb', 'smokeRgb'] as const;

class BitWriter {
  private readonly bits: number[] = [];
  push(value: number, width: number): void {
    for (let i = width - 1; i >= 0; i--) {
      this.bits.push((value >>> i) & 1);
    }
  }
  crc10(prefix: 'L' | 'T' | 'B'): number {
    let crc = 0x3ff;
    const feed = (bit: number) => {
      const xor = ((crc >>> 9) & 1) ^ bit;
      crc = ((crc << 1) & 0x3ff) ^ (xor ? 0x233 : 0);
    };
    if (prefix === 'L') feed(0);
    else if (prefix === 'T') feed(1);
    else {
      feed(1);
      feed(0);
    }
    for (const b of this.bits) feed(b);
    return crc;
  }
  finish(prefix: 'L' | 'T' | 'B'): string {
    const crc = this.crc10(prefix);
    this.push(crc, 10);
    let raw = '';
    for (let i = 0; i < this.bits.length; i += 5) {
      let chunk = 0;
      for (let j = 0; j < 5; j++) {
        chunk = (chunk << 1) | (this.bits[i + j] ?? 0);
      }
      raw += B32[chunk];
    }
    const grouped = raw.match(/.{1,4}/g)?.join('-') ?? raw;
    return `${prefix}-${grouped}`;
  }
}

class BitReader {
  private pos = 0;
  constructor(private readonly bits: number[]) {}
  remaining(): number {
    return this.bits.length - this.pos;
  }
  read(width: number): number | null {
    if (this.pos + width > this.bits.length) return null;
    let v = 0;
    for (let i = 0; i < width; i++) v = (v << 1) | this.bits[this.pos++];
    return v;
  }
}

function writeColor(w: BitWriter, rgb: number): void {
  const idx = FAST_PALETTE_INDEX.get(rgb);
  if (idx !== undefined) {
    w.push(0, 1);
    w.push(idx, 5);
  } else {
    w.push(1, 1);
    w.push(rgb & 0xffffff, 24);
  }
}

function readColor(r: BitReader): number | null {
  const full = r.read(1);
  if (full === null) return null;
  if (full === 0) {
    const idx = r.read(5);
    if (idx === null || idx >= FAST_PALETTE.length) return null;
    return FAST_PALETTE[idx];
  }
  return r.read(24);
}

function matchPresetIndex(v: VehicleVisualLoadout): number {
  if (v.packId !== 'stock') return -1;
  return LIVERY_PRESETS.findIndex((p) => {
    const r = p.recipe;
    return (
      v.primaryRgb === r.primaryRgb &&
      v.liveryPattern === r.liveryPattern &&
      v.liverySecondaryRgb === r.liverySecondaryRgb &&
      v.liveryAccentRgb === r.liveryAccentRgb &&
      v.finish === r.finish &&
      v.raceNumber === r.raceNumber
    );
  });
}

function writeLiveryPayload(w: BitWriter, v: VehicleVisualLoadout): void {
  const presetIdx = matchPresetIndex(v);
  if (presetIdx >= 0) {
    w.push(1, 1);
    w.push(presetIdx, 4);
    // Encode only extra colors that differ from the preset's defaults
    const pr = LIVERY_PRESETS[presetIdx].recipe;
    let colMask = 0;
    const diffColors: (number | null)[] = [];
    EXTRA_COLORS.forEach((key, i) => {
      const defVal = key === 'rimRgb' ? pr.rimRgb : key === 'caliperRgb' ? pr.caliperRgb : null;
      if (v[key] !== defVal) {
        colMask |= 1 << i;
        diffColors.push(v[key]);
      }
    });
    w.push(colMask, EXTRA_COLORS.length);
    for (const c of diffColors) {
      if (c === null) {
        w.push(0, 1); // explicit reset to null/stock
      } else {
        w.push(1, 1);
        writeColor(w, c);
      }
    }
  } else {
    w.push(0, 1);
    let paintMask = 0;
    const paintVals: [number, number][] = [];
    LIVERY_PAINT_OPTIONS.forEach(([key, list, bits], i) => {
      const idx = list.findIndex((o) => o.id === v[key]);
      if (idx > 0) {
        paintMask |= 1 << i;
        paintVals.push([idx, bits]);
      }
    });
    const hasNum = v.raceNumber !== 7;
    if (hasNum) paintMask |= 1 << LIVERY_PAINT_OPTIONS.length;
    w.push(paintMask, LIVERY_PAINT_OPTIONS.length + 1);
    for (const [idx, bits] of paintVals) w.push(idx, bits);
    if (hasNum) w.push(v.raceNumber, 7);

    let colMask = 0;
    const colVals: number[] = [];
    LIVERY_COLORS.forEach((key, i) => {
      const rgb = v[key];
      if (rgb !== null) {
        colMask |= 1 << i;
        colVals.push(rgb);
      }
    });
    w.push(colMask, LIVERY_COLORS.length);
    for (const rgb of colVals) writeColor(w, rgb);
  }

  // Pure visual hardware (exhaust geometry, rims, tires, camber, glass, headlights)
  let extMask = 0;
  const extVals: [number, number][] = [];
  LIVERY_EXTRA_OPTIONS.forEach(([key, list, bits], i) => {
    const idx = list.findIndex((o) => o.id === v[key]);
    if (idx > 0) {
      extMask |= 1 << i;
      extVals.push([idx, bits]);
    }
  });
  w.push(extMask, LIVERY_EXTRA_OPTIONS.length);
  for (const [idx, bits] of extVals) w.push(idx, bits);
}

function writeTunePayload(w: BitWriter, v: VehicleVisualLoadout, setup: VehicleMechanicalLoadout): void {
  let aeroMask = 0;
  const aeroVals: [number, number][] = [];
  AERO_OPTIONS.forEach(([key, list, bits], i) => {
    const idx = list.findIndex((o) => o.id === v[key]);
    if (idx > 0) {
      aeroMask |= 1 << i;
      aeroVals.push([idx, bits]);
    }
  });
  w.push(aeroMask, AERO_OPTIONS.length);
  for (const [idx, bits] of aeroVals) w.push(idx, bits);

  let mechMask = 0;
  const mechVals: [number, number][] = [];
  MECHANICAL_SLOTS.forEach((slot, i) => {
    const idx = Object.keys(MECHANICAL_PARTS[slot]).indexOf(setup[slot]);
    if (idx > 0) {
      mechMask |= 1 << i;
      mechVals.push([idx, MECH_BITS[i]]);
    }
  });
  w.push(mechMask, MECHANICAL_SLOTS.length);
  for (const [idx, bits] of mechVals) w.push(idx, bits);

  let tuneMask = 0;
  const tuneVals: number[] = [];
  TUNING_KEYS.forEach((key, i) => {
    if (setup.tuning[key] !== 0) {
      tuneMask |= 1 << i;
      tuneVals.push(setup.tuning[key] + 10);
    }
  });
  w.push(tuneMask, TUNING_KEYS.length);
  for (const tv of tuneVals) w.push(tv, 5);
}

/**
 * Encodes a compact, pure-cosmetic Livery share code (`L-XXXX-XXXX`).
 * Strictly excludes performance/aero parts (`spoiler`, `bodyKit`, `stance`) so importing
 * a livery NEVER overwrites a player's tuned aero setup.
 */
export function encodeLiveryShareCode(carId: string, loadout: VehicleVisualLoadout): string {
  if (!isValidCarId(carId)) throw new RangeError('car');
  const v = sanitizeLoadout(loadout, packs);
  const w = new BitWriter();
  w.push(V2_VERSION, 2);
  w.push(ALL_CAR_IDS.indexOf(carId), 3);
  writeLiveryPayload(w, v);
  return w.finish('L');
}

/**
 * Encodes a compact Performance & Aero Tune share code (`T-XXXX-XXXX`).
 * Captures all 6 mechanical upgrade slots, all 5 tuning sliders, and performance aero (`spoiler`, `bodyKit`, `stance`).
 */
export function encodeTuneShareCode(
  carId: string,
  visual: VehicleVisualLoadout,
  mech: VehicleMechanicalLoadout
): string {
  if (!isValidCarId(carId)) throw new RangeError('car');
  const v = sanitizeLoadout(visual, packs);
  const setup = sanitizeMechanicalLoadout(mech, v);
  const w = new BitWriter();
  w.push(V2_VERSION, 2);
  w.push(ALL_CAR_IDS.indexOf(carId), 3);
  writeTunePayload(w, v, setup);
  return w.finish('T');
}

/**
 * Encodes a unified Full Build share code (`B-XXXX-XXXX-...`).
 * Captures the complete vehicle configuration: paint, livery, rims, exhaust, aero, all 6 mechanical slots & 5 tuning sliders.
 */
export function encodeBuildShareCode(
  carId: string,
  visual: VehicleVisualLoadout,
  mech: VehicleMechanicalLoadout
): string {
  if (!isValidCarId(carId)) throw new RangeError('car');
  const v = sanitizeLoadout(visual, packs);
  const setup = sanitizeMechanicalLoadout(mech, v);
  const w = new BitWriter();
  w.push(V2_VERSION, 2);
  w.push(ALL_CAR_IDS.indexOf(carId), 3);
  writeLiveryPayload(w, v);
  writeTunePayload(w, v, setup);
  return w.finish('B');
}

function parseV2Bits(code: string, expected: 'L' | 'T' | 'B'): Failure | { ok: true; bits: number[] } {
  const clean = code.trim().toUpperCase().replace(/\s+/g, '');
  const m = /^([LTB])-([0-9A-Z-]+)$/.exec(clean);
  if (!m || m[1] !== expected) return { ok: false, reason: 'format' };
  const payload = m[2].replace(/-/g, '');
  const maxLen = expected === 'B' ? 88 : 64;
  if (payload.length < 4 || payload.length > maxLen) return { ok: false, reason: 'format' };
  const bits: number[] = [];
  for (const ch of payload) {
    const v = B32_MAP[ch];
    if (v === undefined) return { ok: false, reason: 'format' };
    for (let i = 4; i >= 0; i--) bits.push((v >>> i) & 1);
  }
  return { ok: true, bits };
}

function verifyV2Checksum(allBits: number[], consumedBits: number, expected: 'L' | 'T' | 'B'): boolean {
  const pad = allBits.length - (consumedBits + 10);
  if (pad < 0 || pad >= 5) return false;
  for (let i = consumedBits + 10; i < allBits.length; i++) {
    if (allBits[i] !== 0) return false;
  }
  let crc = 0x3ff;
  const feed = (bit: number) => {
    const xor = ((crc >>> 9) & 1) ^ bit;
    crc = ((crc << 1) & 0x3ff) ^ (xor ? 0x233 : 0);
  };
  if (expected === 'L') feed(0);
  else if (expected === 'T') feed(1);
  else {
    feed(1);
    feed(0);
  }
  for (let i = 0; i < consumedBits; i++) feed(allBits[i]);
  let stored = 0;
  for (let i = 0; i < 10; i++) stored = (stored << 1) | allBits[consumedBits + i];
  return crc === stored;
}

function readLiveryPayload(r: BitReader): VehicleVisualLoadout | null {
  const loadout = createDefaultLoadout();
  const isPreset = r.read(1);
  if (isPreset === null) return null;

  if (isPreset === 1) {
    const presetIdx = r.read(4);
    if (presetIdx === null || presetIdx >= LIVERY_PRESETS.length) return null;
    Object.assign(loadout, LIVERY_PRESETS[presetIdx].recipe);
    const colMask = r.read(EXTRA_COLORS.length);
    if (colMask === null) return null;
    for (let i = 0; i < EXTRA_COLORS.length; i++) {
      if (!(colMask & (1 << i))) continue;
      const hasVal = r.read(1);
      if (hasVal === null) return null;
      if (hasVal === 0) {
        loadout[EXTRA_COLORS[i]] = null;
      } else {
        const rgb = readColor(r);
        if (rgb === null) return null;
        loadout[EXTRA_COLORS[i]] = rgb;
      }
    }
  } else {
    const paintMask = r.read(LIVERY_PAINT_OPTIONS.length + 1);
    if (paintMask === null) return null;
    for (let i = 0; i < LIVERY_PAINT_OPTIONS.length; i++) {
      if (!(paintMask & (1 << i))) continue;
      const [key, list, width] = LIVERY_PAINT_OPTIONS[i];
      const idx = r.read(width);
      if (idx === null || idx >= list.length) return null;
      Object.assign(loadout, { [key]: list[idx].id });
    }
    if (paintMask & (1 << LIVERY_PAINT_OPTIONS.length)) {
      const num = r.read(7);
      if (num === null || num > 99) return null;
      loadout.raceNumber = num;
    }
    const colMask = r.read(LIVERY_COLORS.length);
    if (colMask === null) return null;
    for (let i = 0; i < LIVERY_COLORS.length; i++) {
      if (!(colMask & (1 << i))) continue;
      const rgb = readColor(r);
      if (rgb === null) return null;
      loadout[LIVERY_COLORS[i]] = rgb;
    }
  }

  const extMask = r.read(LIVERY_EXTRA_OPTIONS.length);
  if (extMask === null) return null;
  for (let i = 0; i < LIVERY_EXTRA_OPTIONS.length; i++) {
    if (!(extMask & (1 << i))) continue;
    const [key, list, width] = LIVERY_EXTRA_OPTIONS[i];
    const idx = r.read(width);
    if (idx === null || idx >= list.length) return null;
    Object.assign(loadout, { [key]: list[idx].id });
  }
  return loadout;
}

function readTunePayload(r: BitReader): { aero: AeroHardware; mech: VehicleMechanicalLoadout } | null {
  const aero: AeroHardware = { spoiler: 'stock', bodyKit: 'stock', stance: 'stock' };
  const aeroMask = r.read(AERO_OPTIONS.length);
  if (aeroMask === null) return null;
  for (let i = 0; i < AERO_OPTIONS.length; i++) {
    if (!(aeroMask & (1 << i))) continue;
    const [key, list, width] = AERO_OPTIONS[i];
    const idx = r.read(width);
    if (idx === null || idx >= list.length) return null;
    Object.assign(aero, { [key]: list[idx].id });
  }

  const mech = createDefaultMechanicalLoadout();
  const mechMask = r.read(MECHANICAL_SLOTS.length);
  if (mechMask === null) return null;
  for (let i = 0; i < MECHANICAL_SLOTS.length; i++) {
    if (!(mechMask & (1 << i))) continue;
    const slot = MECHANICAL_SLOTS[i];
    const idx = r.read(MECH_BITS[i]);
    const keys = Object.keys(MECHANICAL_PARTS[slot]);
    if (idx === null || idx >= keys.length) return null;
    Object.assign(mech, { [slot]: keys[idx] });
  }

  const tuneMask = r.read(TUNING_KEYS.length);
  if (tuneMask === null) return null;
  for (let i = 0; i < TUNING_KEYS.length; i++) {
    if (!(tuneMask & (1 << i))) continue;
    const raw = r.read(5);
    if (raw === null || raw > 20) return null;
    mech.tuning[TUNING_KEYS[i]] = raw - 10;
  }
  return { aero, mech };
}

function decodeV2Livery(code: string): Livery | Failure {
  const parsed = parseV2Bits(code, 'L');
  if (!parsed.ok) return parsed;
  const { bits } = parsed;
  const r = new BitReader(bits);
  const ver = r.read(2);
  if (ver === null) return { ok: false, reason: 'format' };
  if (ver !== V2_VERSION) return { ok: false, reason: 'version' };
  const carIdx = r.read(3);
  if (carIdx === null || carIdx >= ALL_CAR_IDS.length) return { ok: false, reason: 'car' };
  const carId = ALL_CAR_IDS[carIdx];

  const loadout = readLiveryPayload(r);
  if (!loadout) return { ok: false, reason: 'format' };

  const consumed = bits.length - r.remaining();
  if (!verifyV2Checksum(bits, consumed, 'L')) return { ok: false, reason: 'checksum' };
  return { ok: true, carId, loadout };
}

function decodeV2Tune(code: string): Tune | Failure {
  const parsed = parseV2Bits(code, 'T');
  if (!parsed.ok) return parsed;
  const { bits } = parsed;
  const r = new BitReader(bits);
  const ver = r.read(2);
  if (ver === null) return { ok: false, reason: 'format' };
  if (ver !== V2_VERSION) return { ok: false, reason: 'version' };
  const carIdx = r.read(3);
  if (carIdx === null || carIdx >= ALL_CAR_IDS.length) return { ok: false, reason: 'car' };
  const carId = ALL_CAR_IDS[carIdx];

  const tuneData = readTunePayload(r);
  if (!tuneData) return { ok: false, reason: 'format' };
  const { aero, mech } = tuneData;

  const consumed = bits.length - r.remaining();
  if (!verifyV2Checksum(bits, consumed, 'T')) return { ok: false, reason: 'checksum' };
  const clean = sanitizeMechanicalLoadout(mech, aero);
  if (TUNING_KEYS.some((k) => clean.tuning[k] !== mech.tuning[k])) return { ok: false, reason: 'format' };
  return { ok: true, carId, mech, aero };
}

export function decodeBuildShareCode(code: string): (Livery & Tune) | Failure {
  if (typeof code !== 'string') return { ok: false, reason: 'format' };
  const parsed = parseV2Bits(code, 'B');
  if (!parsed.ok) return parsed;
  const { bits } = parsed;
  const r = new BitReader(bits);
  const ver = r.read(2);
  if (ver === null) return { ok: false, reason: 'format' };
  if (ver !== V2_VERSION) return { ok: false, reason: 'version' };
  const carIdx = r.read(3);
  if (carIdx === null || carIdx >= ALL_CAR_IDS.length) return { ok: false, reason: 'car' };
  const carId = ALL_CAR_IDS[carIdx];

  const livery = readLiveryPayload(r);
  if (!livery) return { ok: false, reason: 'format' };
  const tuneData = readTunePayload(r);
  if (!tuneData) return { ok: false, reason: 'format' };
  const { aero, mech } = tuneData;

  const consumed = bits.length - r.remaining();
  if (!verifyV2Checksum(bits, consumed, 'B')) return { ok: false, reason: 'checksum' };
  const clean = sanitizeMechanicalLoadout(mech, aero);
  if (TUNING_KEYS.some((k) => clean.tuning[k] !== mech.tuning[k])) return { ok: false, reason: 'format' };
  return { ok: true, carId, loadout: { ...livery, ...aero }, aero, mech };
}

// ── Legacy v1 (`NA-LIV-...` / `NA-TUNE-...`) backward-compatible decoder ──
const V1_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const v1Aero = { spoiler: SPOILER_OPTIONS, bodyKit: BODY_KIT_OPTIONS, stance: STANCE_OPTIONS };
const v1Visual = {
  ...v1Aero,
  packId: COSMETIC_PACKS,
  liveryPattern: LIVERY_PATTERN_OPTIONS,
  exhaustStyle: EXHAUST_STYLE_OPTIONS,
  finish: PAINT_FINISH_OPTIONS,
  rimStyle: RIM_STYLE_OPTIONS,
  tireStyle: TIRE_STYLE_OPTIONS,
  camberDeg: CAMBER_OPTIONS,
  windowTint: WINDOW_TINT_OPTIONS,
  headlightTint: HEADLIGHT_TINT_OPTIONS,
};

function v1Checksum(text: string): string {
  let crc = 0xffff;
  for (const ch of text) {
    crc ^= ch.charCodeAt(0) << 8;
    for (let i = 0; i < 8; i++) crc = ((crc << 1) ^ (crc & 0x8000 ? 0x1021 : 0)) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function decodeV1(code: string, kind: 'LIV' | 'TUNE'): Failure | { ok: true; carId: CarId; fields: number[] } {
  const invalid = { ok: false, reason: 'format' } as const;
  if (typeof code !== 'string' || code.length > 100) return invalid;
  const text = code.trim();
  const m = /^NA-(LIV|TUNE)-([A-Za-z0-9_-]+)-([0-9A-Fa-f]{4})$/.exec(text);
  if (!m || m[1] !== kind) return invalid;
  if (v1Checksum(text.slice(0, -5)) !== m[3].toUpperCase()) return { ok: false, reason: 'checksum' };
  const data: number[] = [];
  let bits = 0;
  let value = 0;
  for (const ch of m[2]) {
    value = (value << 6) | V1_ALPHABET.indexOf(ch);
    bits += 6;
    if (bits >= 8) data.push((value >>> (bits -= 8)) & 255);
  }
  if (bits >= 6 || value & ((1 << bits) - 1) || data.length < 2) return invalid;
  if (data[0] !== 1) return { ok: false, reason: 'version' };
  const carId = ALL_CAR_IDS[data[1]];
  if (!carId) return { ok: false, reason: 'car' };
  return { ok: true, carId, fields: data.slice(2) };
}

export function isBuildShareCode(code: string): boolean {
  const clean = code.trim().toUpperCase();
  return clean.startsWith('B-');
}

export function isTuneShareCode(code: string): boolean {
  const clean = code.trim().toUpperCase();
  return clean.startsWith('T-') || clean.startsWith('NA-TUNE-');
}

export function isLiveryShareCode(code: string): boolean {
  const clean = code.trim().toUpperCase();
  return clean.startsWith('L-') || clean.startsWith('NA-LIV-');
}

export function decodeAnyShareCode(code: string): DecodedBuild | Failure {
  if (typeof code !== 'string') return { ok: false, reason: 'format' };
  if (isBuildShareCode(code)) return decodeBuildShareCode(code);
  if (isTuneShareCode(code)) return decodeTuneShareCode(code);
  return decodeLiveryShareCode(code);
}

export function decodeLiveryShareCode(code: string): Livery | Failure {
  if (typeof code !== 'string') return { ok: false, reason: 'format' };
  const trimmed = code.trim();
  if (trimmed.toUpperCase().startsWith('NA-LIV-')) {
    const res = decodeV1(trimmed, 'LIV');
    if (!res.ok) return res;
    const { carId, fields } = res;
    const loadout = createDefaultLoadout();
    for (const [key, list] of Object.entries(v1Visual)) {
      const opt = list[fields.shift()!];
      if (!opt) return { ok: false, reason: 'format' };
      Object.assign(loadout, { [key]: opt.id });
    }
    if (fields.length < 2 || fields[0] > 99) return { ok: false, reason: 'format' };
    loadout.raceNumber = fields.shift()!;
    const mask = fields.shift()!;
    for (const [i, key] of LIVERY_COLORS.entries()) {
      if (mask & (1 << i)) {
        if (fields.length < 3) return { ok: false, reason: 'format' };
        loadout[key] = (fields.shift()! << 16) | (fields.shift()! << 8) | fields.shift()!;
      }
    }
    if (fields.length) return { ok: false, reason: 'format' };
    // Strip aero from legacy livery codes too so livery import never overwrites aero
    loadout.spoiler = 'stock';
    loadout.bodyKit = 'stock';
    loadout.stance = 'stock';
    return { ok: true, carId, loadout };
  }
  return decodeV2Livery(trimmed);
}

export function decodeTuneShareCode(code: string): Tune | Failure {
  if (typeof code !== 'string') return { ok: false, reason: 'format' };
  const trimmed = code.trim();
  if (trimmed.toUpperCase().startsWith('NA-TUNE-')) {
    const res = decodeV1(trimmed, 'TUNE');
    if (!res.ok) return res;
    const { carId, fields } = res;
    const aero: AeroHardware = { spoiler: 'stock', bodyKit: 'stock', stance: 'stock' };
    for (const [key, list] of Object.entries(v1Aero)) {
      const opt = list[fields.shift()!];
      if (!opt) return { ok: false, reason: 'format' };
      Object.assign(aero, { [key]: opt.id });
    }
    if (fields.length !== MECHANICAL_SLOTS.length + TUNING_KEYS.length) return { ok: false, reason: 'format' };
    const mech = createDefaultMechanicalLoadout();
    for (const k of MECHANICAL_SLOTS) {
      const id = Object.keys(MECHANICAL_PARTS[k])[fields.shift()!];
      if (!id) return { ok: false, reason: 'format' };
      Object.assign(mech, { [k]: id });
    }
    for (const k of TUNING_KEYS) mech.tuning[k] = fields.shift()! - 10;
    const clean = sanitizeMechanicalLoadout(mech, aero);
    if (TUNING_KEYS.some((k) => clean.tuning[k] !== mech.tuning[k])) return { ok: false, reason: 'format' };
    return { ok: true, carId, mech, aero };
  }
  return decodeV2Tune(trimmed);
}

export function computeShareCodeCheckoutDiff(
  carId: string,
  decoded: DecodedBuild,
  ownedSet: ReadonlySet<string>,
  balance = currencyManager.getBalance()
) {
  if (!decoded.ok || !isValidCarId(carId) || decoded.carId !== carId) throw new RangeError('car');
  const ownedItems: PricedPart[] = [];
  const missingItems: PricedPart[] = [];
  const parts = pricedParts(
    'loadout' in decoded ? decoded.loadout : decoded.aero,
    'mech' in decoded ? decoded.mech : undefined
  );
  let totalMissingCost = 0;
  for (const p of parts) {
    if (!p.price || ownedSet.has(makePartKey(p.slot, p.value))) ownedItems.push({ ...p, price: 0 });
    else {
      missingItems.push(p);
      totalMissingCost += p.price;
    }
  }
  return { ownedItems, missingItems, totalMissingCost, canAfford: balance >= totalMissingCost };
}

const grip = { ...createDefaultLoadout(), spoiler: 'gt-carbon', bodyKit: 'gt-wide', stance: 'sport' } as const;
const track = {
  ...createDefaultMechanicalLoadout(),
  tires: 'race-slick',
  transmission: 'race-sequential',
  nitro: 'race-dual-stage',
  tuning: TUNING_PRESETS.grip,
} as const;
export const FEATURED_SHARE_CODES = [
  {
    label: 'featureBay',
    code: encodeLiveryShareCode('apex-v12', {
      ...createDefaultLoadout(),
      ...LIVERY_PRESETS[0].recipe,
      rimStyle: 'gt3-yspoke',
    }),
  },
  {
    label: 'featureGold',
    code: encodeLiveryShareCode('phantom-x', {
      ...createDefaultLoadout(),
      ...LIVERY_PRESETS[1].recipe,
      rimStyle: 'deep-dish-star',
      exhaustStyle: 'pagani-quad-center',
    }),
  },
  {
    label: 'featureGrip',
    code: encodeTuneShareCode('apex-v12', grip, { ...track, engine: 'apex-gt3', exhaust: 'sport-flow' }),
  },
  {
    label: 'featureDrift',
    code: encodeTuneShareCode(
      'drift-k',
      { ...grip, bodyKit: 'stock' },
      { ...track, tires: 'drift-compound', aspiration: 'twin-turbo', tuning: TUNING_PRESETS.drift }
    ),
  },
] as const;
