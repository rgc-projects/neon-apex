import * as THREE from 'three';
import { resolveShowroomPhotometry } from '../render/lighting/PhotometryResolver';
import { computeShadowBiases } from '../render/lighting/SunShadowController';
import { createAutomotiveStudioEnvMap, ShowroomEnvVariant } from '../utils/textures';

const STUDIO_SHADOW_COVERAGE = 11;
const STUDIO_SHADOW_NEAR = 126;
const STUDIO_SHADOW_FAR = 154;

export type ShowroomBackdropMode = 'track' | 'bay' | 'dark' | 'light';

export interface ShowroomStageHost {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  hemiLight: THREE.HemisphereLight;
  dirKeyLight: THREE.DirectionalLight;
  dirRimLight: THREE.DirectionalLight;
  studioPointLights: readonly THREE.PointLight[];
  showcaseGroup: THREE.Group;
  getTrackWorldGroups: () => {
    track: THREE.Group | null;
    scenery: THREE.Group | null;
    destructibles: THREE.Group | null;
  };
  getBaseExposure: () => number;
  getTrackEnvironment?: () => THREE.Texture | null;
  onModeSettled?: (mode: ShowroomBackdropMode) => void;
}

/**
 * Production-ready Automotive Showroom & Tuning Bay Stage (`bay` | `dark` | `light` | `track`).
 * Shared cleanly by BOTH Player Garage and DEV Studio Lab:
 * - Real PMREM softbox lightformer environment maps (cached per variant, 0 KB external assets)
 * - Clean architectural Tuning Bay enclosure with overhead light gantry & side fill columns
 * - Tames harsh point-light specular glare and illuminates body sides, wheels, calipers & carbon aero
 * - Full transactional capture/restore so exiting Garage/Lab leaves the track lighting untouched
 */
export class ShowroomStage {
  private mode: ShowroomBackdropMode = 'track';
  private stageGroup: THREE.Group | null = null;
  private disposables: (THREE.BufferGeometry | THREE.Material)[] = [];
  private readonly envCache = new Map<ShowroomEnvVariant, THREE.WebGLRenderTarget>();

  private savedCaptured = false;
  private savedVisibility: boolean[] = [];
  private savedBg: THREE.Color | THREE.Texture | THREE.CubeTexture | null = null;
  private savedFog: THREE.Fog | THREE.FogExp2 | null = null;
  private savedEnv: THREE.Texture | null = null;
  private savedEnvIntensity = 1.0;
  private savedExposure = 1.24;
  private savedHemi = { color: 0xffffff, ground: 0x000000, intensity: 1.5 };
  private readonly savedKeyTarget = new THREE.Vector3();
  private savedKey = { color: 0xffffff, intensity: 2.0, pos: new THREE.Vector3() };
  private savedKeyShadow = { left: -32, right: 32, top: 32, bottom: -32, near: 5, far: 280, bias: -0.00015, normalBias: 0.06 };
  private savedRim = { color: 0xffffff, intensity: 0.7, pos: new THREE.Vector3() };
  private savedPointIntensities: number[] = [];

  declare labRaceRenderParity?: boolean;
  declare readonly setLabRaceRenderParity: (enabled: boolean) => void;

  constructor(private readonly host: ShowroomStageHost) {
    if (import.meta.env.DEV) {
      // Only the pedestal is mounted at construction, before any cars or studio meshes.
      const pedestal = host.showcaseGroup.children.slice();
      let fill: number[] = [];
      this.setLabRaceRenderParity = enabled => {
        if (enabled === !!this.labRaceRenderParity || this.mode !== 'track') return;
        this.labRaceRenderParity = enabled;
        if (enabled) fill = host.studioPointLights.map(light => light.intensity);
        host.studioPointLights.forEach((light, i) => { light.intensity = enabled ? 0 : fill[i]; });
        pedestal.forEach(part => { part.visible = !enabled; });
      };
    }
  }

  public getMode(): ShowroomBackdropMode {
    return this.mode;
  }

  public invalidateEnvCache(): void {
    this.setMode('track');
    for (const target of this.envCache.values()) target.dispose();
    this.envCache.clear();
  }

  private getStudioEnv(variant: ShowroomEnvVariant): THREE.Texture {
    let target = this.envCache.get(variant);
    if (!target) {
      target = createAutomotiveStudioEnvMap(this.host.renderer, variant);
      this.envCache.set(variant, target);
    }
    return target.texture;
  }

  public setMode(next: ShowroomBackdropMode): void {
    if (this.mode === next) return;
    try {
      if (import.meta.env.DEV) this.setLabRaceRenderParity(false);
      if (this.mode === 'track') this.captureWorldState();
      this.clearStageMeshes();
      this.mode = 'track';
      if (next === 'track') {
        this.restoreWorldState();
        return;
      }
      try {
        this.buildStudio(next);
        for (const group of Object.values(this.host.getTrackWorldGroups())) {
          if (group) group.visible = false;
        }
        this.mode = next;
      } catch (error) {
        this.clearStageMeshes();
        this.restoreWorldState();
        console.warn('Showroom unavailable; restored track', error);
      }
    } finally {
      this.host.onModeSettled?.(this.mode);
    }
  }

  private buildStudio(next: ShowroomEnvVariant): void {
    // Apply real PMREM softbox environment map so car paint, glass, rims & carbon reflect studio lightformers
    this.host.scene.environment = this.getStudioEnv(next);

    // Build showcase-local world positions for directional lights so lighting angle is identical on EVERY track!
    this.host.showcaseGroup.updateMatrixWorld(true);
    const keyWorld = new THREE.Vector3(14, 18, 16).applyMatrix4(this.host.showcaseGroup.matrixWorld);
    const rimWorld = new THREE.Vector3(-18, 12, -16).applyMatrix4(this.host.showcaseGroup.matrixWorld);
    const origin = new THREE.Vector3().setFromMatrixPosition(this.host.showcaseGroup.matrixWorld);
    this.host.dirKeyLight.target.position.copy(origin);
    this.host.dirKeyLight.target.updateMatrixWorld();
    this.host.dirKeyLight.position.copy(keyWorld).sub(origin).normalize().multiplyScalar(140).add(origin);
    this.host.dirRimLight.position.copy(rimWorld).sub(origin).normalize().multiplyScalar(180);
    this.syncShadowFrustum();

    const profile = resolveShowroomPhotometry(next);
    this.host.scene.background = new THREE.Color(profile.backgroundHex);
    this.host.scene.fog = new THREE.FogExp2(profile.backgroundHex, profile.fogDensity);
    this.host.scene.environmentIntensity = profile.envIntensity;
    this.host.renderer.toneMappingExposure = profile.exposure;

    this.host.hemiLight.color.setHex(profile.hemiSkyHex);
    this.host.hemiLight.groundColor.setHex(profile.hemiGroundHex);
    this.host.hemiLight.intensity = profile.hemiIntensity;
    this.host.dirKeyLight.color.setHex(profile.keyHex);
    this.host.dirKeyLight.intensity = profile.keyIntensity;
    this.host.dirRimLight.color.setHex(profile.rimHex);
    this.host.dirRimLight.intensity = profile.rimIntensity;
    this.host.studioPointLights.forEach((l, i) => {
      l.intensity = profile.pointIntensities[i] ?? profile.pointIntensities[profile.pointIntensities.length - 1];
    });

    this.buildArchitecturalEnclosure(next);
  }

  private buildArchitecturalEnclosure(variant: ShowroomEnvVariant): void {
    const g = new THREE.Group();
    g.name = '__showroom_architectural_bay__';

    const isBay = variant === 'bay';
    const isDark = variant === 'dark';
    const isLight = variant === 'light';

    if (isLight) {
      // 1. Seamless automotive white-studio curved cyclorama (replaces flat floor + harsh grid)
      // Profile reversed from top wall -> cove -> center so LatheGeometry normals face cleanly inward/upward.
      const profilePts: THREE.Vector2[] = [
        new THREE.Vector2(14.0, 12.015),
        new THREE.Vector2(14.0, 7.215),
      ];
      const coveSegs = 12;
      for (let i = coveSegs; i >= 0; i--) {
        const theta = (i / coveSegs) * (Math.PI * 0.5);
        profilePts.push(new THREE.Vector2(10.0 + 4.0 * Math.sin(theta), 0.015 + 4.0 * (1.0 - Math.cos(theta))));
      }
      profilePts.push(new THREE.Vector2(5.0, 0.015), new THREE.Vector2(0.0, 0.015));

      const cycGeo = new THREE.LatheGeometry(profilePts, 64);
      const posAttr = cycGeo.getAttribute('position');
      const vColors = new Float32Array(posAttr.count * 3);
      const floorCol = new THREE.Color(0xc2ccd8);
      const wallCol = new THREE.Color(0xe6edf4);
      const tmpCol = new THREE.Color();
      for (let i = 0; i < posAttr.count; i++) {
        const y = posAttr.getY(i);
        const blend = THREE.MathUtils.smoothstep(y, 0.05, 5.8);
        tmpCol.copy(floorCol).lerp(wallCol, blend);
        vColors[i * 3] = tmpCol.r;
        vColors[i * 3 + 1] = tmpCol.g;
        vColors[i * 3 + 2] = tmpCol.b;
      }
      cycGeo.setAttribute('color', new THREE.BufferAttribute(vColors, 3));
      const cycMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.78,
        metalness: 0.0,
        side: THREE.FrontSide,
      });
      const cyclorama = new THREE.Mesh(cycGeo, cycMat);
      cyclorama.name = 'showroom_cyclorama';
      cyclorama.receiveShadow = true;
      g.add(cyclorama);
      this.disposables.push(cycGeo, cycMat);
    } else {
      // 1. Honed Architectural Studio Floor (low visual noise, smooth specular falloff)
      const floorGeo = new THREE.CircleGeometry(42, 48);
      floorGeo.rotateX(-Math.PI / 2);
      const floorMat = new THREE.MeshStandardMaterial({
        color: isBay ? 0x1e2636 : 0x0b101d,
        metalness: isBay ? 0.34 : 0.52,
        roughness: isBay ? 0.38 : 0.28,
      });
      const floor = new THREE.Mesh(floorGeo, floorMat);
      floor.receiveShadow = true;
      floor.position.y = 0.015;
      g.add(floor);
      this.disposables.push(floorGeo, floorMat);
    }

    // 2. Clean Floor Ring Accents (Bay gets recessed gallery rings; Dark keeps metric grid; Light uses pure cyclorama)
    if (isBay) {
      const outerRingGeo = new THREE.RingGeometry(5.6, 5.69, 64);
      outerRingGeo.rotateX(-Math.PI / 2);
      const outerRingMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
      });
      const outerRing = new THREE.Mesh(outerRingGeo, outerRingMat);
      outerRing.position.y = 0.025;
      g.add(outerRing);

      const midRingGeo = new THREE.RingGeometry(9.4, 9.48, 64);
      midRingGeo.rotateX(-Math.PI / 2);
      const midRingMat = new THREE.MeshBasicMaterial({
        color: 0x94a3b8,
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
      });
      const midRing = new THREE.Mesh(midRingGeo, midRingMat);
      midRing.position.y = 0.024;
      g.add(midRing);

      // Curved Architectural Gallery Wall (clean dark-slate surround blocking horizon clutter)
      const wallGeo = new THREE.CylinderGeometry(21, 21, 13, 36, 1, true);
      const wallMat = new THREE.MeshStandardMaterial({
        color: 0x182132,
        metalness: 0.22,
        roughness: 0.72,
        side: THREE.BackSide,
      });
      const wall = new THREE.Mesh(wallGeo, wallMat);
      wall.position.y = 6.2;
      g.add(wall);

      // Architectural Vertical Light Pillars (soft modern motorsport paddock bays, placed far at r=19.8m so camera never clips)
      const pillarGeo = new THREE.BoxGeometry(0.16, 7.2, 0.16);
      const pillarMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(0xdbeafe).multiplyScalar(1.08),
        toneMapped: false,
      });
      const trimMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(0x38bdf8).multiplyScalar(0.92),
        toneMapped: false,
      });
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2 + Math.PI / 8;
        const p = new THREE.Mesh(pillarGeo, i % 2 === 0 ? pillarMat : trimMat);
        p.position.set(Math.cos(ang) * 19.8, 3.8, Math.sin(ang) * 19.8);
        g.add(p);
      }

      // Subtle architectural ceiling ring framing the overhead softbox gantry
      const ceilRingGeo = new THREE.TorusGeometry(8.2, 0.06, 8, 48);
      ceilRingGeo.rotateX(Math.PI / 2);
      const ceilRingMat = new THREE.MeshStandardMaterial({
        color: 0x334155,
        metalness: 0.75,
        roughness: 0.3,
      });
      const ceilRing = new THREE.Mesh(ceilRingGeo, ceilRingMat);
      ceilRing.position.y = 5.95;
      g.add(ceilRing);

      this.disposables.push(
        outerRingGeo,
        outerRingMat,
        midRingGeo,
        midRingMat,
        wallGeo,
        wallMat,
        pillarGeo,
        pillarMat,
        trimMat,
        ceilRingGeo,
        ceilRingMat
      );
    } else if (isDark) {
      const grid = new THREE.GridHelper(36, 36, 0x0ea5e9, 0x1e293b);
      grid.position.y = 0.025;
      g.add(grid);
      this.disposables.push(
        grid.geometry,
        ...(Array.isArray(grid.material) ? grid.material : [grid.material])
      );
    }

    // 3. Overhead 3-Strip Automotive Softbox Array (visual ceiling rig matching the PMREM softbox reflections!)
    const stripGeo = new THREE.PlaneGeometry(1.15, 7.4);
    stripGeo.rotateX(Math.PI / 2);
    const stripMat = new THREE.MeshBasicMaterial({
      color: isDark ? 0xe0f2fe : 0xf8fafc,
      toneMapped: false,
      side: THREE.DoubleSide,
    });
    const frameGeo = new THREE.BoxGeometry(1.28, 0.06, 7.56);
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      metalness: 0.65,
      roughness: 0.35,
    });
    const offsets = isBay ? [-2.7, 0, 2.7] : [-2.6, 2.6];
    for (const ox of offsets) {
      const panel = new THREE.Mesh(stripGeo, stripMat);
      panel.position.set(ox, 5.9, 0);
      const tilt = ox === 0 ? 0 : ox < 0 ? 0.16 : -0.16;
      panel.rotation.z = tilt;
      g.add(panel);
      if (isBay) {
        const housing = new THREE.Mesh(frameGeo, frameMat);
        housing.position.set(ox, 5.96, 0);
        housing.rotation.z = tilt;
        g.add(housing);
      }
    }
    this.disposables.push(stripGeo, stripMat, frameGeo, frameMat);

    this.stageGroup = g;
    this.host.showcaseGroup.add(g);
  }

  /** Fits the key light's shadow frustum tightly around the turntable car for studio-grade acne-free shadows. */
  public syncShadowFrustum(): void {
    const shadow = this.host.dirKeyLight.shadow;
    const cam = shadow.camera;
    const half = STUDIO_SHADOW_COVERAGE / 2;
    cam.left = cam.bottom = -half;
    cam.right = cam.top = half;
    cam.near = STUDIO_SHADOW_NEAR;
    cam.far = STUDIO_SHADOW_FAR;
    cam.updateProjectionMatrix();
    const biases = computeShadowBiases(
      STUDIO_SHADOW_COVERAGE,
      shadow.mapSize.x,
      STUDIO_SHADOW_NEAR,
      STUDIO_SHADOW_FAR
    );
    shadow.bias = biases.bias;
    shadow.normalBias = biases.normalBias;
  }

  private captureWorldState(): void {
    this.savedVisibility = Object.values(this.host.getTrackWorldGroups()).map((g) => !!g?.visible);
    this.savedBg = this.host.scene.background;
    this.savedFog = this.host.scene.fog;
    this.savedEnv = this.host.scene.environment;
    this.savedEnvIntensity = this.host.scene.environmentIntensity;
    this.savedExposure = this.host.renderer.toneMappingExposure;
    this.savedHemi = {
      color: this.host.hemiLight.color.getHex(),
      ground: this.host.hemiLight.groundColor.getHex(),
      intensity: this.host.hemiLight.intensity,
    };
    this.savedKeyTarget.copy(this.host.dirKeyLight.target.position);
    this.savedKey = {
      color: this.host.dirKeyLight.color.getHex(),
      intensity: this.host.dirKeyLight.intensity,
      pos: this.host.dirKeyLight.position.clone(),
    };
    const keyShadow = this.host.dirKeyLight.shadow;
    const keyCam = keyShadow.camera;
    this.savedKeyShadow = {
      left: keyCam.left,
      right: keyCam.right,
      top: keyCam.top,
      bottom: keyCam.bottom,
      near: keyCam.near,
      far: keyCam.far,
      bias: keyShadow.bias,
      normalBias: keyShadow.normalBias,
    };
    this.savedRim = {
      color: this.host.dirRimLight.color.getHex(),
      intensity: this.host.dirRimLight.intensity,
      pos: this.host.dirRimLight.position.clone(),
    };
    this.savedPointIntensities = this.host.studioPointLights.map((l) => l.intensity);
    this.savedCaptured = true;
  }

  private restoreWorldState(): void {
    if (!this.savedCaptured) return;
    Object.values(this.host.getTrackWorldGroups()).forEach((group, i) => {
      if (group) group.visible = this.savedVisibility[i] ?? true;
    });
    this.host.scene.background = this.savedBg;
    this.host.scene.fog = this.savedFog;
    // A pending track HDR may have finished while this stage owned the scene.
    this.host.scene.environment = this.host.getTrackEnvironment ? this.host.getTrackEnvironment() : this.savedEnv;
    this.host.scene.environmentIntensity = this.savedEnvIntensity;
    this.host.renderer.toneMappingExposure = this.savedExposure;
    this.host.hemiLight.color.setHex(this.savedHemi.color);
    this.host.hemiLight.groundColor.setHex(this.savedHemi.ground);
    this.host.hemiLight.intensity = this.savedHemi.intensity;
    this.host.dirKeyLight.color.setHex(this.savedKey.color);
    this.host.dirKeyLight.intensity = this.savedKey.intensity;
    this.host.dirKeyLight.position.copy(this.savedKey.pos);
    this.host.dirKeyLight.target.position.copy(this.savedKeyTarget);
    this.host.dirKeyLight.target.updateMatrixWorld();
    const keyShadow = this.host.dirKeyLight.shadow;
    const keyCam = keyShadow.camera;
    keyCam.left = this.savedKeyShadow.left;
    keyCam.right = this.savedKeyShadow.right;
    keyCam.top = this.savedKeyShadow.top;
    keyCam.bottom = this.savedKeyShadow.bottom;
    keyCam.near = this.savedKeyShadow.near;
    keyCam.far = this.savedKeyShadow.far;
    keyCam.updateProjectionMatrix();
    keyShadow.bias = this.savedKeyShadow.bias;
    keyShadow.normalBias = this.savedKeyShadow.normalBias;
    this.host.dirRimLight.color.setHex(this.savedRim.color);
    this.host.dirRimLight.intensity = this.savedRim.intensity;
    this.host.dirRimLight.position.copy(this.savedRim.pos);
    this.host.studioPointLights.forEach((l, i) => {
      if (this.savedPointIntensities[i] !== undefined) {
        l.intensity = this.savedPointIntensities[i];
      }
    });
    this.savedEnv = this.savedBg = this.savedFog = null;
    this.savedCaptured = false;
  }

  private clearStageMeshes(): void {
    if (this.stageGroup) {
      this.stageGroup.removeFromParent();
      this.stageGroup = null;
    }
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
  }

  public dispose(): void {
    if (this.mode !== 'track') {
      this.setMode('track');
    } else {
      this.clearStageMeshes();
    }
    this.invalidateEnvCache();
  }
}
