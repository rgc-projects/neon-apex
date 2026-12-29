import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CAR_SPECS } from '../config/cars';
import { CURRENT_RULESET, makeRecordKey, RecordKeyParts, RecordView } from '../records/RecordsManager';
import { RaceMode, RulesetVersion, TrackDirection } from '../types';
import { getModelMountProfile } from '../vehicle/ModelMountProfiles';
import { supercarAssets } from '../vehicle/SupercarLoader';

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

/** Legacy v1 ghost recording (keyed only by routeId) */
export interface GhostRecording {
  routeId: string;
  totalTime: number;
  carId: string;
  updatedAt: number;
  /** Packed stride-8 float array: [t, x, y, z, qx, qy, qz, qw, ...] */
  packed: number[];
}

export type GhostRecordKey = Required<RecordKeyParts> & { view: RecordView };

/** v2 composite-key ghost recording with runId & tuningId binding */
export interface GhostRecordingV2 extends GhostRecordKey {
  runId: string;
  totalTime: number;
  carId: string;
  tuningId: string;
  updatedAt: number;
  /** Packed stride-8 float array: [t, x, y, z, qx, qy, qz, qw, ...] */
  packed: number[];
}

export const GHOST_DB_NAME = 'neon_apex_ghosts_v1';
export const GHOST_DB_VERSION = 3; // v2 payload, indexed by save time
export const LEGACY_STORE_NAME = 'ghosts';
export const STORE_NAME_V2 = 'ghosts_v2';
export const MAX_STORED_GHOSTS = 20;
const SAMPLE_INTERVAL_SEC = 1 / 12; // 12 Hz pose sampling
const MAX_SAMPLES_PER_RUN = 2400; // ~3.3 min cap to protect memory/storage on mega endurance tracks

export function makeGhostCompositeKey(key: GhostRecordKey): [
  string,
  string,
  TrackDirection,
  RaceMode,
  number,
  RulesetVersion,
  RecordView,
] {
  return [
    key.trackId,
    key.routeId,
    key.direction,
    key.mode,
    Math.max(1, Math.round(key.laps)),
    key.rulesetVersion ?? CURRENT_RULESET,
    key.view,
  ];
}

export function openGhostDb(idbFactory?: IDBFactory | null): Promise<IDBDatabase | null> {
  const factory = idbFactory === undefined ? (typeof indexedDB !== 'undefined' ? indexedDB : null) : idbFactory;
  if (!factory) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = factory.open(GHOST_DB_NAME, GHOST_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(LEGACY_STORE_NAME)) {
          db.createObjectStore(LEGACY_STORE_NAME, { keyPath: 'routeId' });
        }
        const store = db.objectStoreNames.contains(STORE_NAME_V2)
          ? req.transaction!.objectStore(STORE_NAME_V2)
          : db.createObjectStore(STORE_NAME_V2, {
            keyPath: ['trackId', 'routeId', 'direction', 'mode', 'laps', 'rulesetVersion', 'view'],
          });
        if (!store.indexNames.contains('updatedAt')) store.createIndex('updatedAt', 'updatedAt');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Loads a v2 ghost matching the exact composite key and required `expectedRunId`.
 * Falls back to legacy v1 `ghosts` ONLY if `legacyExpectedTimeSec` provably matches
 * the legacy recording's totalTime within 50ms (prevents mismatched lap/mode playback).
 */
export async function loadGhostRecordingV2(
  key: GhostRecordKey,
  options?: {
    expectedRunId?: string | null;
    legacyExpectedTimeSec?: number | null;
    idbFactory?: IDBFactory | null;
  }
): Promise<GhostRecordingV2 | null> {
  const runId = options?.expectedRunId;
  if (!runId) return null;
  const db = await openGhostDb(options?.idbFactory);
  if (!db) return null;

  const composite = makeGhostCompositeKey(key);
  const v2Rec = await new Promise<GhostRecordingV2 | null>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME_V2, 'readonly');
      const req = tx.objectStore(STORE_NAME_V2).get(composite);
      req.onsuccess = () => {
        const val = req.result as GhostRecordingV2 | undefined;
        if (!val || !Array.isArray(val.packed) || val.packed.length < 16) {
          resolve(null);
          return;
        }
        if (val.runId !== runId) {
          resolve(null);
          return;
        }
        resolve(val);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  if (v2Rec) {
    db.close();
    return v2Rec;
  }

  // Safe, provable fallback to read-only legacy v1 store
  const legacyTime = options?.legacyExpectedTimeSec;
  if (runId !== `legacy_race_${makeRecordKey(key)}` || legacyTime == null ||
      !Number.isFinite(legacyTime) || !db.objectStoreNames.contains(LEGACY_STORE_NAME)) {
    db.close();
    return null;
  }

  const legacyMatch = await new Promise<GhostRecordingV2 | null>((resolve) => {
    try {
      const tx = db.transaction(LEGACY_STORE_NAME, 'readonly');
      const req = tx.objectStore(LEGACY_STORE_NAME).get(key.routeId);
      req.onsuccess = () => {
        const leg = req.result as GhostRecording | undefined;
        if (
          leg &&
          Array.isArray(leg.packed) &&
          leg.packed.length >= 16 &&
          Math.abs(leg.totalTime - legacyTime) < 0.05
        ) {
          resolve({
            ...key,
            laps: Math.max(1, Math.round(key.laps)),
            runId,
            totalTime: leg.totalTime,
            carId: leg.carId || 'legacy',
            tuningId: 'stock',
            updatedAt: leg.updatedAt || 0,
            packed: leg.packed,
          });
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  db.close();
  return legacyMatch;
}

/**
 * Persists a v2 ghost recording into `ghosts_v2`, enforcing the 20-ghost LRU budget.
 * Resolves `true` ONLY when the IndexedDB transaction commits cleanly.
 */
export async function saveGhostRecordingV2(
  rec: GhostRecordingV2,
  idbFactory?: IDBFactory | null
): Promise<boolean> {
  const db = await openGhostDb(idbFactory);
  if (!db) return false;
  const normalized: GhostRecordingV2 = {
    ...rec,
    laps: Math.max(1, Math.round(rec.laps)),
  };

  const ok = await new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME_V2, 'readwrite');
      const store = tx.objectStore(STORE_NAME_V2);
      store.put(normalized);

      const count = store.count();
      count.onsuccess = () => {
        let excess = count.result - MAX_STORED_GHOSTS;
        if (excess <= 0) return;
        const savedKey = makeGhostCompositeKey(normalized);
        const oldest = store.index('updatedAt').openKeyCursor();
        oldest.onsuccess = () => {
          const cursor = oldest.result;
          if (!cursor) return tx.abort();
          // A clock rollback can put the new PB first. Skip it without consuming the quota.
          if ((cursor.primaryKey as IDBValidKey[]).some((v, i) => v !== savedKey[i])) {
            store.delete(cursor.primaryKey);
            excess--;
          }
          if (excess > 0) cursor.continue();
        };
      };
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });

  db.close();
  return ok;
}

/** Backward-compatible v1 helper (reads legacy store) */
export async function loadGhostRecording(routeId: string): Promise<GhostRecording | null> {
  const db = await openGhostDb();
  if (!db) return null;
  const rec = await new Promise<GhostRecording | null>((resolve) => {
    try {
      const tx = db.transaction(LEGACY_STORE_NAME, 'readonly');
      const req = tx.objectStore(LEGACY_STORE_NAME).get(routeId);
      req.onsuccess = () => {
        const val = req.result as GhostRecording | undefined;
        resolve(val && Array.isArray(val.packed) && val.packed.length >= 16 ? val : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  db.close();
  return rec;
}

/**
 * Pure pose recorder (12 Hz) with zero per-frame object allocations.
 */
export class GhostRecorder {
  private readonly packed: number[] = [];
  private nextSampleTime = 0;
  private capped = false;
  private frozen = false;

  public reset(): void {
    this.packed.length = 0;
    this.nextSampleTime = 0;
    this.capped = false;
    this.frozen = false;
  }

  public freeze(time: number, pos: THREE.Vector3, quat: THREE.Quaternion): void {
    if (this.frozen) return;
    // A sector finish may interpolate to just before this step's regular sample.
    const end = Math.round(time * 1000) / 1000;
    while (this.packed.length && this.packed[this.packed.length - 8] >= end) this.packed.length -= 8;
    this.capture(time, pos, quat, true);
    this.frozen = true;
  }

  public capture(raceTime: number, pos: THREE.Vector3, quat: THREE.Quaternion, force = false): void {
    if (this.capped || this.frozen) return;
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

  public buildRecordingV2(
    key: GhostRecordKey,
    params: { runId: string; totalTime: number; carId: string; tuningId?: string }
  ): GhostRecordingV2 | null {
    if (this.packed.length < 16 || this.capped) return null;
    return {
      ...key,
      laps: Math.max(1, Math.round(key.laps)),
      runId: params.runId,
      totalTime: params.totalTime,
      carId: params.carId,
      tuningId: params.tuningId ?? 'stock',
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

  constructor(recording: Pick<GhostRecording, 'packed'>) {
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
    this._qA.set(this.packed[a + 4], this.packed[a + 5], this.packed[a + 6], this.packed[a + 7]).normalize();
    this._qB.set(this.packed[b + 4], this.packed[b + 5], this.packed[b + 6], this.packed[b + 7]).normalize();

    outPos.lerpVectors(this._pA, this._pB, alpha);
    outQuat.copy(this._qA).slerp(this._qB, alpha);
    return true;
  }
}

/**
 * AAA Two-Pass Fresnel Holographic Ghost Car (Gran Turismo / Forza Horizon / Trackmania style):
 * - Reuses the real cached GLB supercar BufferGeometries (zero extra GPU geometry VRAM!)
 * - Pass 1 (depth pre-pass, colorWrite=false) prevents internal mesh transparency sorting glitches
 * - Pass 2 (view-space Fresnel rim + subtle scanlines, NormalBlending so Bloom never blows out to white)
 * - Smooth proximity fade (< 5m invisible -> 14m full opacity) so it NEVER clips your car at the start line or while overtaking!
 */
export class GhostCarVisual {
  public readonly root = new THREE.Group();
  private readonly shellSlot = new THREE.Group();
  private readonly depthMat: THREE.MeshBasicMaterial;
  private readonly holoMat: THREE.ShaderMaterial;
  private readonly fallbackDisposables: THREE.BufferGeometry[] = [];
  private readonly localSphere = new THREE.Sphere(new THREE.Vector3(0, 0.65, 0), 3.8);
  private readonly _worldSphere = new THREE.Sphere();
  private readonly _frustum = new THREE.Frustum();
  private readonly _projScreenMatrix = new THREE.Matrix4();
  private activeCarId = '';
  private loadSeq = 0;

  constructor() {
    this.depthMat = new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: true,
      depthTest: true,
      side: THREE.FrontSide,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });

    this.holoMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: true,
      depthFunc: THREE.LessEqualDepth,
      blending: THREE.NormalBlending,
      side: THREE.FrontSide,
      uniforms: {
        uTime: { value: 0 },
        uFade: { value: 0 },
        uCoreColor: { value: new THREE.Color(0x0d5c82) },
        uRimColor: { value: new THREE.Color(0x56f7ff) },
      },
      vertexShader: /* glsl */ `
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        varying float vWorldY;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vec4 mvPos = viewMatrix * worldPos;
          vNormalView = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          vWorldY = worldPos.y;
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uFade;
        uniform vec3 uCoreColor;
        uniform vec3 uRimColor;
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        varying float vWorldY;
        void main() {
          if (uFade <= 0.005) discard;
          float ndv = clamp(abs(dot(normalize(vNormalView), normalize(vViewDir))), 0.0, 1.0);
          float fresnel = pow(1.0 - ndv, 2.0);
          float scan = 0.90 + 0.10 * sin(vWorldY * 36.0 - uTime * 4.2);
          vec3 col = mix(uCoreColor, uRimColor, clamp(fresnel * 1.25, 0.0, 1.0)) * scan;
          float alpha = clamp(0.16 + fresnel * 0.72, 0.0, 0.84) * uFade;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    this.root.add(this.shellSlot);
    this.mountFallbackShell();
    this.root.visible = false;
  }

  private clearShell(): void {
    this.shellSlot.clear();
    for (const g of this.fallbackDisposables) g.dispose();
    this.fallbackDisposables.length = 0;
  }

  private mountFallbackShell(): void {
    this.clearShell();
    // Sleek low-profile coupe silhouette (only shown transiently before GLB resolves)
    const hull = new THREE.BoxGeometry(1.96, 0.44, 4.45);
    const cabin = new THREE.BoxGeometry(1.38, 0.36, 1.9);
    this.fallbackDisposables.push(hull, cabin);

    const makePair = (geo: THREE.BufferGeometry, y: number, z: number) => {
      const depthMesh = new THREE.Mesh(geo, this.depthMat);
      depthMesh.position.set(0, y, z);
      depthMesh.renderOrder = 20;
      const holoMesh = new THREE.Mesh(geo, this.holoMat);
      holoMesh.position.set(0, y, z);
      holoMesh.renderOrder = 21;
      this.shellSlot.add(depthMesh, holoMesh);
    };
    makePair(hull, 0.48, 0);
    makePair(cabin, 0.86, 0.14);
    this.localSphere.center.set(0, 0.65, 0);
    this.localSphere.radius = 3.8;
  }

  private static readonly mergedCache = new Map<string, { geo: THREE.BufferGeometry; sphere: THREE.Sphere }>();

  private mountTemplate(template: THREE.Group, modelFile: string): void {
    this.clearShell();
    const cachedMerged = GhostCarVisual.mergedCache.get(modelFile);
    if (cachedMerged) {
      this.localSphere.copy(cachedMerged.sphere);
      const dMesh = new THREE.Mesh(cachedMerged.geo, this.depthMat);
      dMesh.frustumCulled = false;
      dMesh.renderOrder = 20;
      const hMesh = new THREE.Mesh(cachedMerged.geo, this.holoMat);
      hMesh.frustumCulled = false;
      hMesh.renderOrder = 21;
      this.shellSlot.add(dMesh, hMesh);
      return;
    }

    const profile = getModelMountProfile(modelFile);

    // Measure aligned template bounds identically to CarModel so tires kiss asphalt
    const probe = template.clone(true);
    const wrapper = new THREE.Group();
    probe.rotation.y = profile.rotY;
    probe.scale.setScalar(profile.scale);
    wrapper.add(probe);
    wrapper.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(probe);
    if (!bounds.isEmpty()) {
      const cx = (bounds.min.x + bounds.max.x) * 0.5;
      const cz = (bounds.min.z + bounds.max.z) * 0.5;
      wrapper.position.set(-cx, -bounds.min.y, profile.centerZOffset - cz);
      wrapper.updateMatrixWorld(true);
      const alignedBounds = new THREE.Box3().setFromObject(wrapper);
      if (!alignedBounds.isEmpty()) {
        alignedBounds.getBoundingSphere(this.localSphere);
        // Conservative +1.5m margin prevents any nose/wing edge pop-in while culling off-screen ghosts
        this.localSphere.radius += 1.5;
      }
    }

    // Statically batch all sub-meshes into 1 unified position+normal BufferGeometry -> 2 total draw calls!
    const parts: THREE.BufferGeometry[] = [];
    probe.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !obj.geometry) return;
      const name = obj.name.toLowerCase();
      if (name.includes('shadow_plane') || name.includes('shadow')) return;

      const src = obj.geometry;
      const posAttr = src.getAttribute('position');
      if (!posAttr || posAttr.count === 0) return;

      const baked = src.index ? src.toNonIndexed() : src.clone();
      if (!baked.getAttribute('normal')) {
        baked.computeVertexNormals();
      }
      // Strip all attributes except position + normal so mergeGeometries succeeds across heterogenous GLB nodes
      for (const attrKey of Object.keys(baked.attributes)) {
        if (attrKey !== 'position' && attrKey !== 'normal') {
          baked.deleteAttribute(attrKey);
        }
      }
      baked.morphAttributes = {};
      baked.applyMatrix4(obj.matrixWorld);
      parts.push(baked);
    });

    const merged = parts.length > 0 ? mergeGeometries(parts, false) : null;
    for (const p of parts) p.dispose();

    if (merged) {
      GhostCarVisual.mergedCache.set(modelFile, {
        geo: merged,
        sphere: this.localSphere.clone(),
      });
      const dMesh = new THREE.Mesh(merged, this.depthMat);
      dMesh.frustumCulled = false;
      dMesh.renderOrder = 20;
      const hMesh = new THREE.Mesh(merged, this.holoMat);
      hMesh.frustumCulled = false;
      hMesh.renderOrder = 21;
      this.shellSlot.add(dMesh, hMesh);
      return;
    }

    // Safe fallback if a GLB has degenerate attributes
    const depthRoot = new THREE.Group();
    const holoRoot = new THREE.Group();
    const mat4 = new THREE.Matrix4();
    probe.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !obj.geometry) return;
      const name = obj.name.toLowerCase();
      if (name.includes('shadow_plane') || name.includes('shadow')) return;
      mat4.copy(obj.matrixWorld);
      const dMesh = new THREE.Mesh(obj.geometry, this.depthMat);
      dMesh.matrixAutoUpdate = false;
      dMesh.matrix.copy(mat4);
      dMesh.frustumCulled = false;
      dMesh.renderOrder = 20;
      depthRoot.add(dMesh);

      const hMesh = new THREE.Mesh(obj.geometry, this.holoMat);
      hMesh.matrixAutoUpdate = false;
      hMesh.matrix.copy(mat4);
      hMesh.frustumCulled = false;
      hMesh.renderOrder = 21;
      holoRoot.add(hMesh);
    });
    this.shellSlot.add(depthRoot, holoRoot);
  }

  public setCarModel(carId: string): void {
    const spec = CAR_SPECS.find((c) => c.id === carId) ?? CAR_SPECS[0];
    if (!spec || this.activeCarId === spec.id) return;
    this.activeCarId = spec.id;
    const seq = ++this.loadSeq;

    const cached = supercarAssets.getCachedSync(spec.modelFile);
    if (cached) {
      this.mountTemplate(cached, spec.modelFile);
      return;
    }
    void supercarAssets
      .loadModel(spec.modelFile)
      .then((tpl) => {
        if (seq !== this.loadSeq) return;
        this.mountTemplate(tpl, spec.modelFile);
      })
      .catch(() => {
        // Keep sleek fallback shell
      });
  }

  /**
   * Update hologram animation and smooth proximity fade so ghost NEVER clips the player car or camera.
   * Returns whether the ghost should remain visible this frame.
   */
  public update(timeSec: number, minDistanceMeters: number): boolean {
    const fadeStart = 5.0;
    const fadeFull = 14.5;
    const t = Math.max(0, Math.min(1, (minDistanceMeters - fadeStart) / (fadeFull - fadeStart)));
    const smooth = t * t * (3 - 2 * t);
    this.holoMat.uniforms.uTime.value = timeSec;
    this.holoMat.uniforms.uFade.value = smooth;
    this.root.visible = smooth > 0.01;
    return this.root.visible;
  }

  /**
   * Whole-vehicle conservative frustum culling run after camera update so off-screen ghosts
   * skip all 70–272 two-pass GLB draw calls with zero visual pop-in.
   */
  public applyFrustumCull(camera: THREE.Camera): void {
    if (!this.root.visible) return;
    camera.updateMatrixWorld();
    this._projScreenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this._frustum.setFromProjectionMatrix(this._projScreenMatrix);
    this._worldSphere.copy(this.localSphere);
    this._worldSphere.center.applyQuaternion(this.root.quaternion).add(this.root.position);
    if (!this._frustum.intersectsSphere(this._worldSphere)) {
      this.root.visible = false;
    }
  }

  public dispose(): void {
    this.loadSeq++;
    this.clearShell();
    this.depthMat.dispose();
    this.holoMat.dispose();
  }
}
