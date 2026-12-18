import type { StorageLike } from '../records/RecordsManager';
import { decodeLiveryShareCode, decodeTuneShareCode, encodeLiveryShareCode, encodeTuneShareCode } from './ShareCodeCodec';
import type { VehicleMechanicalLoadout } from './VehicleMechanicalLoadout';
import type { CarId, VehicleVisualLoadout } from './VehicleVisualLoadout';

export const BUILD_LIMIT = 6;
export interface Build { carId: CarId; visual: VehicleVisualLoadout; mech: VehicleMechanicalLoadout }
export type SavedBuild = Build & { name: string };

export function cleanBuildName(value: unknown) {
  if (typeof value !== 'string') return '';
  return [...value.replace(/[<>\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,'').trim()].slice(0,32).join('');
}

let liveStorage: StorageLike | undefined;
export function bindBuilds(storage: StorageLike) { liveStorage = storage; }
export const buildKey = (id: CarId) => `neon_apex_builds_v1_${id}`;
export function readBuilds(id: CarId, storage?: StorageLike): SavedBuild[] {
  const builds: SavedBuild[] = [];
  try {
    const raw = (storage ?? liveStorage ?? localStorage).getItem(buildKey(id));
    if (!raw || raw.length>8192) return [];
    const rows = JSON.parse(raw);
    if (!Array.isArray(rows)) return [];
    for (const row of rows.slice(0,BUILD_LIMIT)) {
      const name = cleanBuildName(row?.name);
      if (!name || builds.some(b => b.name===name)) continue;
      const v = decodeLiveryShareCode(row.livery), m = decodeTuneShareCode(row.tune);
      if (!v.ok || !m.ok || v.carId!==id || m.carId!==id) continue;
      builds.push({ name, carId:id, visual:{ ...v.loadout, ...m.aero }, mech:m.mech });
    }
  } catch { return []; }
  return builds;
}

export function writeBuilds(id: CarId, builds: SavedBuild[], storage?: StorageLike): boolean {
  if (builds.length>BUILD_LIMIT || builds.some(b=>b.carId!==id)) return false;
  try {
    const rows = builds.map(b => ({ name:cleanBuildName(b.name), livery:encodeLiveryShareCode(id,b.visual),
      tune:encodeTuneShareCode(id,b.visual,b.mech) }));
    if (rows.some(r=>!r.name) || new Set(rows.map(r=>r.name)).size!==rows.length) return false;
    (storage ?? liveStorage ?? localStorage).setItem(buildKey(id),JSON.stringify(rows));
    return true;
  } catch { return false; }
}

const slotOrderKey = (id: CarId) => `neon_apex_build_slots_v1_${id}`;

function readSlotOrder(id: CarId): (string | null)[] {
  const empty: (string | null)[] = Array(BUILD_LIMIT).fill(null);
  try {
    const raw = localStorage.getItem(slotOrderKey(id));
    if (!raw) return empty;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return empty;
    for (let i = 0; i < BUILD_LIMIT; i++) {
      const val = parsed[i];
      empty[i] = typeof val === 'string' && val.length ? val : null;
    }
  } catch { /* ignore private storage */ }
  return empty;
}

function writeSlotOrder(id: CarId, order: (string | null)[]): void {
  try {
    localStorage.setItem(slotOrderKey(id), JSON.stringify(order.slice(0, BUILD_LIMIT)));
  } catch { /* ignore private storage */ }
}

/**
 * Fixed 6-slot view (`0..5`) reconciled with Profile V2 `readBuilds(id)`.
 * Preserves stable slot numbering across overwrite, rename, clear, and cloud restore.
 */
export function readBuildSlots(id: CarId, storage?: StorageLike): (SavedBuild | null)[] {
  const builds = readBuilds(id, storage);
  const byName = new Map(builds.map((b) => [b.name, b]));
  const slots: (SavedBuild | null)[] = Array(BUILD_LIMIT).fill(null);
  const placed = new Set<string>();
  const savedOrder = storage ? Array<string | null>(BUILD_LIMIT).fill(null) : readSlotOrder(id);

  for (let i = 0; i < BUILD_LIMIT; i++) {
    const name = savedOrder[i];
    if (name && byName.has(name) && !placed.has(name)) {
      slots[i] = byName.get(name)!;
      placed.add(name);
    }
  }

  // Place any unmapped builds (e.g. cloud-synced or legacy) in natural name order into remaining free slots.
  const remaining = builds
    .filter((b) => !placed.has(b.name))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  for (const b of remaining) {
    const freeIdx = slots.indexOf(null);
    if (freeIdx === -1) break;
    slots[freeIdx] = b;
  }

  if (!storage) {
    const nextOrder = slots.map((s) => s?.name ?? null);
    if (nextOrder.some((v, i) => v !== savedOrder[i])) writeSlotOrder(id, nextOrder);
  }
  return slots;
}

export function writeBuildSlots(id: CarId, slots: (SavedBuild | null)[], storage?: StorageLike): boolean {
  const normalized = Array.from({ length: BUILD_LIMIT }, (_, i) => slots[i] ?? null);
  const builds = normalized.filter((s): s is SavedBuild => s !== null);
  if (!writeBuilds(id, builds, storage)) return false;
  if (!storage) writeSlotOrder(id, normalized.map((s) => s?.name ?? null));
  return true;
}

export function saveBuildToSlot(
  id: CarId,
  slotIndex: number,
  build: Build,
  name: string,
  storage?: StorageLike
): { ok: true; saved: SavedBuild } | { ok: false; reason: 'invalid' | 'duplicate' | 'storage' } {
  if (slotIndex < 0 || slotIndex >= BUILD_LIMIT || build.carId !== id) return { ok: false, reason: 'invalid' };
  const clean = cleanBuildName(name);
  if (!clean) return { ok: false, reason: 'invalid' };
  const slots = readBuildSlots(id, storage);
  if (slots.some((s, i) => i !== slotIndex && s?.name === clean)) {
    return { ok: false, reason: 'duplicate' };
  }
  const saved: SavedBuild = { ...build, name: clean };
  slots[slotIndex] = saved;
  if (!writeBuildSlots(id, slots, storage)) return { ok: false, reason: 'storage' };
  return { ok: true, saved };
}

export function renameBuildSlot(
  id: CarId,
  slotIndex: number,
  newName: string,
  storage?: StorageLike
): { ok: true; saved: SavedBuild } | { ok: false; reason: 'invalid' | 'duplicate' | 'storage' } {
  if (slotIndex < 0 || slotIndex >= BUILD_LIMIT) return { ok: false, reason: 'invalid' };
  const slots = readBuildSlots(id, storage);
  const existing = slots[slotIndex];
  if (!existing) return { ok: false, reason: 'invalid' };
  return saveBuildToSlot(id, slotIndex, existing, newName, storage);
}

export function clearBuildSlot(id: CarId, slotIndex: number, storage?: StorageLike): boolean {
  if (slotIndex < 0 || slotIndex >= BUILD_LIMIT) return false;
  const slots = readBuildSlots(id, storage);
  if (!slots[slotIndex]) return true;
  slots[slotIndex] = null;
  return writeBuildSlots(id, slots, storage);
}
