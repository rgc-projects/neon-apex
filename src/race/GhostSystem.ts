import * as THREE from 'three';

export interface GhostSample {
  t: number;
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
}

export interface GhostRecording {
  routeId: string;
  totalTime: number;
  carId: string;
  updatedAt: number;
  /** Packed stride-8 float array: [t, x, y, z, qx, qy, qz, qw, ...] */
  packed: number[];
}

const DB_NAME = 'neon_apex_ghosts_v1';
const STORE_NAME = 'ghosts';
const MAX_STORED_GHOSTS = 20;
const SAMPLE_INTERVAL_SEC = 1 / 12; // 12 Hz pose sampling
const MAX_SAMPLES_PER_RUN = 2400;   // ~3.3 min cap to protect memory/storage on mega endurance tracks

function openGhostDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'routeId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadGhostRecording(routeId: string): Promise<GhostRecording | null> {
  const db = await openGhostDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(routeId);
      req.onsuccess = () => {
        const val = req.result as GhostRecording | undefined;
        resolve(val && Array.isArray(val.packed) && val.packed.length >= 16 ? val : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveGhostRecording(rec: GhostRecording): Promise<void> {
  const db = await openGhostDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(rec);

      // Evict oldest ghosts if exceeding budget
      const allReq = store.getAll();
      allReq.onsuccess = () => {
        const list = (allReq.result as GhostRecording[]) || [];
        if (list.length > MAX_STORED_GHOSTS) {
          list.sort((a, b) => (a.updatedAt ?? 0) - (b.updatedAt ?? 0));
          const excess = list.length - MAX_STORED_GHOSTS;
          for (let i = 0; i < excess; i++) {
            if (list[i].routeId !== rec.routeId) {
              store.delete(list[i].routeId);
            }
          }
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Pure pose recorder (12 Hz) with zero per-frame object allocations.
 */
export class GhostRecorder {
  private readonly packed: number[] = [];
  private nextSampleTime = 0;
  private capped = false;

  public reset(): void {
    this.packed.length = 0;
    this.nextSampleTime = 0;
    this.capped = false;
  }

  public capture(raceTime: number, pos: THREE.Vector3, quat: THREE.Quaternion, force = false): void {
    if (this.capped) return;
    if (!force && raceTime < this.nextSampleTime) return;
    if (this.packed.length / 8 >= MAX_SAMPLES_PER_RUN) {
      this.capped = true;
      return;
    }
    this.packed.push(
      Math.round(raceTime * 1000) / 1000,
      Math.round(pos.x * 100) / 100,
      Math.round(pos.y * 100) / 100,
      Math.round(pos.z * 100) / 100,
      Math.round(quat.x * 10000) / 10000,
      Math.round(quat.y * 10000) / 10000,
      Math.round(quat.z * 10000) / 10000,
      Math.round(quat.w * 10000) / 10000
    );
    this.nextSampleTime = raceTime + SAMPLE_INTERVAL_SEC;
  }

  public buildRecording(routeId: string, totalTime: number, carId: string): GhostRecording | null {
    if (this.packed.length < 16 || this.capped) return null;
    return {
      routeId,
      totalTime,
      carId,
      updatedAt: Date.now(),
      packed: this.packed.slice(),
    };
  }
}

/**
 * Pure timestamp pose interpolator for Ghost playback (works identically across 30/60/90/120Hz).
 */
export class GhostPlayer {
  private readonly packed: number[];
  private readonly count: number;
  private cursor = 0;

  private readonly _pA = new THREE.Vector3();
  private readonly _pB = new THREE.Vector3();
  private readonly _qA = new THREE.Quaternion();
  private readonly _qB = new THREE.Quaternion();

  constructor(recording: GhostRecording) {
    this.packed = recording.packed;
    this.count = Math.floor(this.packed.length / 8);
  }

  public get duration(): number {
    return this.count > 0 ? this.packed[(this.count - 1) * 8] : 0;
  }

  public reset(): void {
    this.cursor = 0;
  }

  public sampleAt(raceTime: number, outPos: THREE.Vector3, outQuat: THREE.Quaternion): boolean {
    if (this.count < 2) return false;
    const lastIdx = this.count - 1;
    const t0 = this.packed[0];
    const tEnd = this.packed[lastIdx * 8];
    if (raceTime <= t0) {
      outPos.set(this.packed[1], this.packed[2], this.packed[3]);
      outQuat.set(this.packed[4], this.packed[5], this.packed[6], this.packed[7]).normalize();
      return true;
    }
    if (raceTime >= tEnd) {
      const base = lastIdx * 8;
      outPos.set(this.packed[base + 1], this.packed[base + 2], this.packed[base + 3]);
      outQuat.set(this.packed[base + 4], this.packed[base + 5], this.packed[base + 6], this.packed[base + 7]).normalize();
      return false;
    }

    if (this.cursor > 0 && this.packed[this.cursor * 8] > raceTime) {
      this.cursor = 0;
    }
    while (this.cursor < lastIdx - 1 && this.packed[(this.cursor + 1) * 8] <= raceTime) {
      this.cursor++;
    }

    const a = this.cursor * 8;
    const b = (this.cursor + 1) * 8;
    const ta = this.packed[a];
    const tb = this.packed[b];
    const alpha = tb > ta ? (raceTime - ta) / (tb - ta) : 0;

    this._pA.set(this.packed[a + 1], this.packed[a + 2], this.packed[a + 3]);
    this._pB.set(this.packed[b + 1], this.packed[b + 2], this.packed[b + 3]);
    outPos.lerpVectors(this._pA, this._pB, alpha);

    this._qA.set(this.packed[a + 4], this.packed[a + 5], this.packed[a + 6], this.packed[a + 7]).normalize();
    this._qB.set(this.packed[b + 4], this.packed[b + 5], this.packed[b + 6], this.packed[b + 7]).normalize();
    outQuat.slerpQuaternions(this._qA, this._qB, alpha);
    return true;
  }
}

/**
 * Lightweight Holographic Ghost Car Visual (zero extra GLB load, zero physics collision).
 */
export class GhostCarVisual {
  public readonly root = new THREE.Group();
  private readonly disposables: (THREE.BufferGeometry | THREE.Material)[] = [];

  constructor() {
    const bodyMat = new THREE.MeshBasicMaterial({
      color: 0x00f2ff,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const wireMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      wireframe: true,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const tailMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      toneMapped: false,
    });

    const chassisGeo = new THREE.BoxGeometry(1.96, 0.56, 4.55);
    const cabinGeo = new THREE.BoxGeometry(1.48, 0.42, 2.05);
    const wingGeo = new THREE.BoxGeometry(1.95, 0.08, 0.38);
    const tailGeo = new THREE.BoxGeometry(1.64, 0.14, 0.08);

    const chassis = new THREE.Mesh(chassisGeo, bodyMat);
    chassis.position.set(0, 0.48, 0);
    const chassisWire = new THREE.Mesh(chassisGeo, wireMat);
    chassisWire.position.copy(chassis.position);

    const cabin = new THREE.Mesh(cabinGeo, bodyMat);
    cabin.position.set(0, 0.92, 0.15);
    const cabinWire = new THREE.Mesh(cabinGeo, wireMat);
    cabinWire.position.copy(cabin.position);

    const wing = new THREE.Mesh(wingGeo, tailMat);
    wing.position.set(0, 1.08, 2.08);

    const tailBar = new THREE.Mesh(tailGeo, tailMat);
    tailBar.position.set(0, 0.62, 2.28);

    this.root.add(chassis, chassisWire, cabin, cabinWire, wing, tailBar);
    this.root.visible = false;
    this.disposables.push(bodyMat, wireMat, tailMat, chassisGeo, cabinGeo, wingGeo, tailGeo);
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
