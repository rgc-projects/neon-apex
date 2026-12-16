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
