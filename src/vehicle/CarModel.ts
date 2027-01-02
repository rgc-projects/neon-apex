import * as THREE from 'three';
import type { TrackTheme } from '../types';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { getCarSignature } from '../config/carSignatures';
import { CosmeticPack } from '../progression/CosmeticManager';
import {
  BodyKitId,
  CamberPreset,
  ExhaustStyleId,
  HeadlightTintId,
  PaintFinish,
  RimStyleId,
  SpoilerId,
  StancePresetId,
  TireStyleId,
  VehicleVisualLoadout,
  WindowTintId,
} from '../progression/VehicleVisualLoadout';
import { isMobileDevice, settingsManager } from '../settings/SettingsManager';
import { CarSpec } from '../types';
import { BodyKitHandle, buildBodyKitPart } from './AeroKitBuilder';
import {
  getModelMountProfile,
  ModelMountProfile,
  WheelFit,
  WheelMountDescriptor,
} from './ModelMountProfiles';
import { sharedPartPool } from './SharedPartPool';
import { ChassisPaint } from './ChassisPaint';
import { resolveLightingRegime } from '../render/lighting/PhotometryResolver';
import { getHardwareCapabilities } from '../settings/SettingsManager';
import {
  buildVehicleLightingFragmentChunk,
  createVehicleLightingUniforms,
  VEHICLE_LIGHTING_DECLARATIONS_GLSL,
} from '../render/lighting/VehicleLighting';
import { buildExhaustPart, ExhaustHandle } from './ExhaustBuilder';
import { buildSpoilerPart, PartHandle } from './SpoilerBuilder';
import { supercarAssets } from './SupercarLoader';
import {
  buildCustomRimPart,
  buildTireSidewallPart,
  measureWheelFit,
  WheelPartHandle,
} from './WheelBuilder';

interface WheelRigRuntime {
  isFront: boolean;
  side: -1 | 1;
  baseCenter: THREE.Vector3;
  fit: WheelFit;
  steerPivot: THREE.Group;
  camberPivot: THREE.Group;
  spinPivot: THREE.Group;
  stockWheelFaceParts: THREE.Mesh[];
  customRimSlot: THREE.Group;
  customRimHandle: WheelPartHandle | null;
}

/**
 * Multi-chassis photorealistic GT3 / Hypercar 3D Vehicle Model.
 * - Tier-1 SupercarAssetManager owns GLB templates (never disposed by CarModel)
 * - Tier-2 CarModel owns per-instance PBR materials, fixed aero & batched body/wheel meshes
 * - Tier-3 PartHandle owns swappable spoiler geometries (detached & disposed on every swap)
 * - Tier-4 SharedPartPool owns shared procedural glow/shadow/beam/underglow textures
 */
export class CarModel {
  public readonly root = new THREE.Group();
  public readonly driftYawPivot = new THREE.Group();
  public readonly chassis = new THREE.Group();

  private readonly wheelContainer = new THREE.Group();
  private readonly bodySlot = new THREE.Group();
  private readonly fixedAeroSlot = new THREE.Group();
  private readonly bodyKitSlot = new THREE.Group();
  private readonly spoilerSlot = new THREE.Group();
  private readonly exhaustSlot = new THREE.Group();
  private exhaust!: ExhaustHandle;

  private frontLeftPivot: THREE.Object3D | null = null;
  private frontRightPivot: THREE.Object3D | null = null;
  private wheelSpinNodes: THREE.Object3D[] = [];
  private wheelRigs: WheelRigRuntime[] = [];
  private sidewalls: ReturnType<typeof buildTireSidewallPart> | null = null;
  private readonly sidewallSlot = new THREE.Group();
  private readonly paint = new ChassisPaint();
  declare private readonly wheelMounts: WheelMountDescriptor[];
  private steeringWheelNode: THREE.Object3D | null = null;
  private rearWingBlade: THREE.Object3D | null = null;
  private rearWingFlap: THREE.Object3D | null = null;
  private wingBaseAngle = 0.07;
  private activeSpoilerHandle: PartHandle | null = null;
  private activeSpoilerId: SpoilerId = 'stock';
  private activeBodyKitHandle: BodyKitHandle | null = null;
  private activeBodyKitId: BodyKitId = 'stock';
  private activeRimStyle: RimStyleId = 'stock';
  private activeTireStyle: TireStyleId = 'stock';
  private activeStance: StancePresetId = 'stock';
  private activeCamberDeg: CamberPreset = 0;
  private stanceDropY = 0;

  private readonly profile: ModelMountProfile;
  private readonly paintMat: THREE.MeshStandardMaterial;
  private readonly secondaryPaintMat: THREE.MeshStandardMaterial;
  private readonly carbonMat: THREE.MeshStandardMaterial;
  private readonly glassMat: THREE.MeshStandardMaterial;
  private readonly caliperMat: THREE.MeshStandardMaterial;
  private readonly trimAccentMat: THREE.MeshStandardMaterial;
  private readonly turnSignalMat: THREE.MeshStandardMaterial;
  private readonly brakeDiscMat: THREE.MeshStandardMaterial;
  private readonly headlightMat: THREE.MeshBasicMaterial;
  private headlightBeamMat: THREE.MeshBasicMaterial | null = null;
  private headlightBeamBaseOpacity = 0.16;
  private headlightBeamFactor = 1;
  private headlightTintHex = 0xeef5ff;
  private analyticalHeadlights = false;
  private headlightBeamL: THREE.Mesh | null = null;
  private headlightBeamR: THREE.Mesh | null = null;
  public readonly vehicleLighting = createVehicleLightingUniforms();
  private readonly wingGlowMat: THREE.MeshBasicMaterial;
  private readonly brakeLightMat: THREE.MeshStandardMaterial;
  private readonly rearBounceMat: THREE.MeshBasicMaterial;
  private readonly tailHaloMat: THREE.SpriteMaterial;
  private readonly tailHaloL: THREE.Sprite;
  private readonly tailHaloR: THREE.Sprite;
  private tailHaloStrength = .34;
  private daylight = false;
  private readonly rimMat: THREE.MeshStandardMaterial;
  private readonly alloyMat: THREE.MeshStandardMaterial;
  private readonly darkAlloyMat: THREE.MeshStandardMaterial;
  private readonly tireMat: THREE.MeshStandardMaterial;

  // Player-only lightweight Bloom-OFF safe Underglow (max +2 DC when active, 0 DC when OFF)
  private underglowGroundMesh: THREE.Mesh | null = null;
  private underglowGroundMat: THREE.MeshBasicMaterial | null = null;
  private underglowStripMesh: THREE.Mesh | null = null;
  private underglowStripMat: THREE.MeshBasicMaterial | null = null;
  private underglowRgb: number | null = null;
  private lowQualityMode = false;

  private readonly nitroFlameGroup = new THREE.Group();
  private readonly flameInnerMats: THREE.MeshBasicMaterial[] = [];
  private readonly flameOuterMats: THREE.MeshBasicMaterial[] = [];
  private readonly flameCones: THREE.InstancedMesh<THREE.ConeGeometry, THREE.MeshBasicMaterial>[] = [];
  private readonly cone = new THREE.Object3D();
  private readonly nitroPointLight: THREE.PointLight;

  // Local anchor positions (refined dynamically once wheel centers are detached)
  private readonly rearLeftContact = new THREE.Vector3(-0.96, 0.06, 1.56);
  private readonly rearRightContact = new THREE.Vector3(0.96, 0.06, 1.56);
  private readonly hoodCamLocal = new THREE.Vector3(0, 1.18, -0.35);

  private readonly disposables: (THREE.BufferGeometry | THREE.Material)[] = [];
  private readonly defaultRimHex: number;
  private readonly defaultCaliperHex: number;
  private flamePhase = Math.random() * 10;
  private underglowPhase = Math.random() * 6;
  private readonly _flameCoreColor = new THREE.Color();
  private static readonly _FLAME_WHITE = new THREE.Color(0xffffff);
  private static readonly partitionCache = new Map<
    string,
    { g0: THREE.BufferGeometry | null; g1: THREE.BufferGeometry | null }
  >();
  private static readonly bodyBatchCache = new Map<string, Map<string, THREE.BufferGeometry>>();
  private static readonly tailAnchors = new WeakMap<THREE.Group, THREE.Vector3>();

  public static isChassisPrewarmed(modelFile: string): boolean {
    return CarModel.bodyBatchCache.has(`${modelFile}:body`);
  }

  public static prewarmChassis(spec: CarSpec): void {
    if (CarModel.bodyBatchCache.has(`${spec.modelFile}:body`)) return;
    if (!supercarAssets.getCachedSync(spec.modelFile)) return;
    const tmp = new CarModel(spec, undefined, undefined, false);
    tmp.dispose();
  }
  private brakeHeat = 0;
  private heavyBrakeBlend = 0;
  private rearBounceMesh!: THREE.Mesh;
  private rearBounceBaseZ = 0;
  private backfireTimer = 0;
  private disposed = false;
  private customFlameHex: number | null = null;
  private customSmokeHex: number | null = null;
  private fallbackShellGeo: THREE.BufferGeometry | null = null;

  /** Live zero-rebuild PBR paint & thruster flame cosmetic override (backward compatible) */
  public applyCosmeticOverride(
    primaryColor: number | null,
    secondaryColor: number | null,
    flameColor: number | null
  ): void {
    this.paintMat.color.setHex(primaryColor ?? this.spec.primaryColor);
    this.secondaryPaintMat.color.setHex(secondaryColor ?? this.spec.secondaryColor);
    this.customFlameHex = flameColor;
  }

  /** Applies a full per-car Visual Loadout cleanly with zero GLB reload and strict part disposal */
  public applyVisualLoadout(loadout: VehicleVisualLoadout, pack: CosmeticPack): void {
    if (this.disposed) return;
    this.paintMat.color.setHex(loadout.primaryRgb ?? pack.primaryColor ?? this.spec.primaryColor);
    this.paint.setLivery(loadout.liveryPattern,
      loadout.liverySecondaryRgb ?? pack.secondaryColor ?? this.spec.secondaryColor,
      loadout.liveryAccentRgb ?? pack.neonColor ?? this.spec.neonColor, loadout.raceNumber);
    this.secondaryPaintMat.color.setHex(pack.secondaryColor ?? this.spec.secondaryColor);
    this.setPaintFinish(loadout.finish);
    this.setRimColor(loadout.rimRgb);
    this.setCaliperColor(loadout.caliperRgb);
    this.setUnderglow(loadout.underglowRgb);
    this.wingGlowMat.color.setHex(loadout.underglowRgb ?? pack.neonColor ?? this.spec.neonColor).multiplyScalar(1.55);
    this.customFlameHex = loadout.flameRgb ?? null;
    this.customSmokeHex = loadout.smokeRgb;
    this.setSpoiler(loadout.spoiler);
    this.setExhaustStyle(loadout.exhaustStyle ?? 'stock');
    this.setBodyKit(loadout.bodyKit ?? 'stock');
    this.setRimStyle(loadout.rimStyle ?? 'stock');
    this.setTireStyle(loadout.tireStyle ?? 'stock');
    this.setStance(loadout.stance ?? 'stock', loadout.camberDeg ?? 0);
    this.setWindowTint(loadout.windowTint ?? 'stock');
    this.setHeadlightTint(loadout.headlightTint ?? 'stock');
  }

  public setPaintFinish(finish: PaintFinish): void {
    this.paint.setFinish(finish, this.paintMat, false);
    this.paint.setFinish(finish, this.secondaryPaintMat, true);
  }

  public setTrackPaintProfile(theme: TrackTheme | null): void {
    this.daylight = theme !== null && resolveLightingRegime(theme) === 'DAYLIGHT';
    this.paint.setTrackPaintProfile(theme);
  }

  public setRimColor(rgb: number | null): void {
    this.rimMat.color.setHex(rgb ?? this.defaultRimHex);
    const isDark = rgb !== null && ((rgb >> 16) & 0xff) + ((rgb >> 8) & 0xff) + (rgb & 0xff) < 160;
    this.rimMat.roughness = isDark ? 0.28 : 0.2;
    this.rimMat.metalness = isDark ? 0.85 : 0.92;
  }

  public setCaliperColor(rgb: number | null): void {
    this.caliperMat.color.setHex(rgb ?? this.defaultCaliperHex);
  }

  public setUnderglow(rgb: number | null): void {
    this.underglowRgb = rgb;
    this.wingGlowMat.color.setHex(rgb ?? this.spec.neonColor).multiplyScalar(1.55);
    if (!this.underglowGroundMesh || !this.underglowStripMesh) return;
    if (rgb === null) {
      this.underglowGroundMesh.visible = false;
      this.underglowStripMesh.visible = false;
      return;
    }
    this.underglowGroundMat?.color.setHex(rgb);
    this.underglowStripMat?.color.setHex(rgb).multiplyScalar(1.22);
    this.underglowStripMesh.visible = true;
    this.underglowGroundMesh.visible = !this.lowQualityMode;
  }

  public setLowQualityMode(low: boolean): void {
    if (this.lowQualityMode === low) return;
    this.lowQualityMode = low;
    if (this.activeBodyKitId === 'gt-wide') this.setBodyKit(this.activeBodyKitId, true);
    if (this.activeTireStyle !== 'stock') this.setTireStyle(this.activeTireStyle, true);
    if (this.underglowGroundMesh) {
      this.underglowGroundMesh.visible = this.underglowRgb !== null && !low;
    }
  }

  // Run after batching and on part swaps, never in the visual update loop.
  private configurePlayerShadows(root: THREE.Object3D): void {
    if (!this.isPlayer) return;
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !obj.visible || obj.name.toLowerCase().includes('shadow_plane')) return;
      const mat = obj.material;
      if (!(mat instanceof THREE.MeshStandardMaterial) || mat.transparent || mat === this.glassMat ||
          mat === this.brakeLightMat) return;
      obj.castShadow = true;
      obj.receiveShadow = true;
    });
  }

  /** Swaps procedural spoiler cleanly with immediate disposal of previous PartHandle geometries */
  public setSpoiler(spoilerId: SpoilerId): void {
    if (this.disposed) return;
    if (this.activeSpoilerHandle && this.activeSpoilerId === spoilerId) return;

    if (this.activeSpoilerHandle) {
      this.activeSpoilerHandle.dispose();
      this.activeSpoilerHandle = null;
    }

    const handle = buildSpoilerPart(this.spec, this.profile, spoilerId, {
      paintMat: this.paintMat,
      secondaryPaintMat: this.secondaryPaintMat,
      carbonMat: this.carbonMat,
      glowMat: this.wingGlowMat,
    });
    this.activeSpoilerHandle = handle;
    this.activeSpoilerId = spoilerId;
    this.rearWingBlade = handle.wingBlade;
    this.rearWingFlap = handle.wingFlap;
    this.wingBaseAngle = handle.wingBaseAngle;
    this.spoilerSlot.add(handle.group);
    this.configurePlayerShadows(handle.group);
  }

  /** Swaps procedural front splitter / side skirts / diffuser / canards kit cleanly */
  public setBodyKit(kitId: BodyKitId, force = false): void {
    if (this.disposed) return;
    if (!force && this.activeBodyKitHandle && this.activeBodyKitId === kitId) return;
    this.fixedAeroSlot.visible = kitId === 'stock' ||
      (!this.profile.aero.addAeroSkirts && !(this.spec.bodyStyle === 'katana' && kitId === 'gt-wide'));

    if (this.activeBodyKitHandle) {
      this.activeBodyKitHandle.dispose();
      this.activeBodyKitHandle = null;
    }

    const handle = buildBodyKitPart(this.spec, this.profile, kitId, {
      carbonMat: this.carbonMat,
      secondaryPaintMat: this.secondaryPaintMat,
      darkAlloyMat: this.darkAlloyMat,
    }, this.lowQualityMode);
    this.activeBodyKitHandle = handle;
    this.activeBodyKitId = kitId;
    this.bodyKitSlot.add(handle.group);
    this.configurePlayerShadows(handle.group);
  }

  /** Swaps procedural forged wheel rim geometry across all 4 wheels with zero GLB reload */
  public setRimStyle(style: RimStyleId, force = false): void {
    if (this.disposed) return;
    if (!force && this.activeRimStyle === style) return;
    this.activeRimStyle = style;
    if (this.rimMat.vertexColors !== (style !== 'stock')) {
      this.rimMat.vertexColors = style !== 'stock';
      this.rimMat.needsUpdate = true;
    }

    for (const rig of this.wheelRigs) {
      if (rig.customRimHandle) {
        rig.customRimHandle.dispose();
        rig.customRimHandle = null;
      }
      const showStock = style === 'stock';
      for (const m of rig.stockWheelFaceParts) {
        m.visible = showStock;
      }
      if (!showStock) {
        const handle = buildCustomRimPart({
          style,
          fit: rig.fit,
          side: rig.side,
          mats: { rimMat: this.rimMat },
        });
        rig.customRimHandle = handle;
        rig.customRimSlot.add(handle.group);
      }
    }
  }

  /** Swaps procedural tire sidewall lettering / FIA stripe rings across all 4 wheels */
  /** Borrowed production wheel including the rotor, caliper and WheelBuilder rim.
   * Only detach on a disposable studio model. CarModel owns all resources. */
  public takeStudioWheel(): THREE.Group {
    const rig = this.wheelRigs.find(w => w.isFront && w.side === 1)!;
    const c = this.rimMat.color;
    if (Math.max(c.r, c.g, c.b) < .055) c.addScalar(.045);
    return rig.steerPivot.removeFromParent();
  }

  public setTireStyle(style: TireStyleId, force = false): void {
    if (this.disposed) return;
    if (!force && this.activeTireStyle === style) return;
    this.activeTireStyle = style;

    this.sidewalls?.dispose();
    this.sidewalls = null;
    if (style !== 'stock' && this.wheelRigs.length) {
      this.sidewalls = buildTireSidewallPart(style, this.wheelRigs, this.lowQualityMode);
      this.sidewallSlot.add(this.sidewalls.group);
    }
  }

  /** Applies safe clamped ride-height drop, subtle flush track offset & negative wheel camber */
  public setStance(stance: StancePresetId, camberDeg: CamberPreset): void {
    if (this.disposed) return;
    this.activeStance = stance;
    this.activeCamberDeg = camberDeg;

    this.stanceDropY = stance === 'slammed' ? -0.038 : stance === 'sport' ? -0.022 : 0;
    const trackOut = stance === 'slammed' ? 0.026 : stance === 'sport' ? 0.014 : 0;
    const camberRad = (camberDeg * Math.PI) / 180;

    for (const rig of this.wheelRigs) {
      rig.steerPivot.position.set(
        rig.baseCenter.x + rig.side * trackOut,
        rig.fit.supportY[camberDeg / 2],
        rig.baseCenter.z
      );
      rig.camberPivot.rotation.z = rig.side * camberRad;
      if (!rig.isFront) {
        const contact = rig.side < 0 ? this.rearLeftContact : this.rearRightContact;
        contact.x = rig.steerPivot.position.x;
      }
    }
    this.sidewalls?.sync();
    this.chassis.position.y = this.stanceDropY;
  }

  public setWindowTint(tint: WindowTintId): void {
    if (this.disposed) return;
    const mobileGpu = isMobileDevice();
    if (tint === 'dark-smoke') {
      this.glassMat.color.setHex(0x070b12);
      this.glassMat.opacity = 0.92;
      this.glassMat.metalness = 0.24;
      this.glassMat.roughness = 0.05;
    } else if (tint === 'limo-black') {
      this.glassMat.color.setHex(0x030508);
      this.glassMat.opacity = 0.98;
      this.glassMat.metalness = 0.2;
      this.glassMat.roughness = 0.04;
    } else if (tint === 'cyber-blue') {
      this.glassMat.color.setHex(0x0b3954);
      this.glassMat.opacity = 0.9;
      this.glassMat.metalness = 0.65;
      this.glassMat.roughness = 0.06;
    } else {
      this.glassMat.color.setHex(0x0a1320);
      this.glassMat.opacity = 0.82;
      this.glassMat.metalness = mobileGpu ? 0.28 : 0.15;
      this.glassMat.roughness = mobileGpu ? 0.08 : 0.05;
    }
    this.glassMat.needsUpdate = true;
  }

  public setHeadlightTint(tint: HeadlightTintId): void {
    if (this.disposed) return;
    const projHex =
      tint === 'le-mans-yellow'
        ? 0xffa800
        : tint === 'ice-cyan'
          ? 0x00e5ff
          : tint === 'crimson-devil'
            ? 0xff1744
            : 0xf4f8ff;
    const beamHex =
      tint === 'le-mans-yellow'
        ? 0xffcc29
        : tint === 'ice-cyan'
          ? 0x22d3ee
          : tint === 'crimson-devil'
            ? 0xff2a54
            : 0xeef5ff;
    // Keep tinted projectors richly saturated (avoid >1.5x clipping to white under ACES + Bloom)
    const mult = tint === 'stock' ? 1.55 : 1.28;
    this.headlightTintHex = beamHex;
    this.headlightMat.color.setHex(projHex).multiplyScalar(mult);
    if (this.headlightBeamMat) {
      this.headlightBeamBaseOpacity = tint === 'stock' ? 0.16 : 0.28;
      this.headlightBeamMat.color.setHex(beamHex);
      this.headlightBeamMat.opacity = this.headlightBeamBaseOpacity * this.headlightBeamFactor;
    }
  }

  public setAnalyticalHeadlightsActive(active: boolean): void {
    this.analyticalHeadlights = active;
    const showLegacyQuads = !active && this.headlightBeamFactor > 0.005;
    if (this.headlightBeamL) this.headlightBeamL.visible = showLegacyQuads;
    if (this.headlightBeamR) this.headlightBeamR.visible = showLegacyQuads;
  }

  public getHeadlightTintHex(): number {
    return this.headlightTintHex;
  }

  public getHeadlightBeamFactor(): number {
    return this.headlightBeamFactor;
  }

  public getHeadlightMountHalfWidth(): number {
    return Math.min(0.84, Math.max(0.66, this.profile.aero.splitterW * 0.37));
  }

  public getHeadlightNoseZ(): number {
    return Math.abs(this.profile.aero.splitterZ) + 0.06;
  }

  public setHeadlightBeamFactor(factor: number): void {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(factor) ? factor : 0));
    this.headlightBeamFactor = clamped;
    const visible = !this.analyticalHeadlights && clamped > 0.005;
    if (this.headlightBeamMat) {
      this.headlightBeamMat.opacity = this.headlightBeamBaseOpacity * clamped;
    }
    if (this.headlightBeamL) this.headlightBeamL.visible = visible;
    if (this.headlightBeamR) this.headlightBeamR.visible = visible;
  }

  public setHeadlightBeamsVisible(visible: boolean): void {
    this.setHeadlightBeamFactor(visible ? 1 : 0);
  }

  declare readonly inspection: Readonly<{
    wheelMounts: readonly WheelMountDescriptor[];
    wheels: THREE.Group;
    sidewalls: THREE.Group;
    spoiler: THREE.Group;
    exhaust: THREE.Group;
    flames: THREE.Group;
    nozzles: () => ExhaustHandle['nozzles'];
    solids: readonly THREE.Group[];
    profile: ModelMountProfile;
    materials: Readonly<Record<'paint' | 'rim' | 'caliper' | 'carbon' | 'glass' | 'brakeLight' | 'turnSignal' | 'disc' | 'tire', THREE.MeshStandardMaterial>>;
    spoilerId: () => SpoilerId;
    phases: () => number[];
    setPhases: (values: number[]) => void;
  }>;

  public getCustomSmokeHex(): number | null {
    return this.customSmokeHex;
  }

  public getCustomFlameHex(): number | null {
    return this.customFlameHex;
  }

  /** Briefly flashes exhaust flame cones (synced with upshift / overrun pop / garage rev blip) */
  public triggerBackfire(duration = 0.11): void {
    this.backfireTimer = Math.max(this.backfireTimer, duration);
  }

  constructor(
    public readonly spec: CarSpec,
    overridePrimary?: number,
    overrideAccent?: number,
    private readonly isPlayer = false
  ) {
    this.profile = getModelMountProfile(spec.modelFile);
    this.hoodCamLocal.set(...this.profile.hoodCam);
    this.defaultRimHex = spec.modelFile === 'eclipse-concept.glb' ? 0x5c6675 : 0xcfd6df;
    this.defaultCaliperHex = overrideAccent ?? spec.neonColor;
    this.lowQualityMode = settingsManager.settings.graphics.qualityPreset === 'low';

    this.root.add(this.driftYawPivot);
    this.driftYawPivot.add(this.chassis);
    this.driftYawPivot.add(this.wheelContainer, this.sidewallSlot);
    this.chassis.add(this.bodySlot, this.fixedAeroSlot, this.bodyKitSlot, this.spoilerSlot);

    const shadowTex = sharedPartPool.getContactShadowTexture();
    const glowTex = sharedPartPool.getGlowTexture();
    const beamTex = sharedPartPool.getHeadlightBeamTexture();

    const bodyHex = overridePrimary ?? spec.primaryColor;
    const accentHex = overrideAccent ?? spec.neonColor;
    const mobileGpu = isMobileDevice();

    // Automotive Metallic Clearcoat Paint
    this.paintMat = mobileGpu
      ? new THREE.MeshStandardMaterial({
          color: bodyHex,
          metalness: 0.68,
          roughness: 0.2,
          envMapIntensity: 1.85,
        })
      : new THREE.MeshPhysicalMaterial({
          color: bodyHex,
          metalness: 0.68,
          roughness: 0.2,
          clearcoat: 1.0,
          clearcoatRoughness: 0.04,
          envMapIntensity: 1.85,
        });

    // Secondary Accent Trim Paint
    this.secondaryPaintMat = mobileGpu
      ? new THREE.MeshStandardMaterial({
          color: spec.secondaryColor,
          metalness: 0.62,
          roughness: 0.24,
          envMapIntensity: 1.6,
        })
      : new THREE.MeshPhysicalMaterial({
          color: spec.secondaryColor,
          metalness: 0.62,
          roughness: 0.24,
          clearcoat: 0.9,
          clearcoatRoughness: 0.08,
          envMapIntensity: 1.6,
        });

    const dynamicVehicleLights = !getHardwareCapabilities().entryMobile;
    this.paint.install(this.paintMat, this.chassis, spec.id, this.vehicleLighting, dynamicVehicleLights);
    this.paint.installTrim(this.secondaryPaintMat, this.chassis, this.vehicleLighting, dynamicVehicleLights);
    // Dry-Weave Satin Motorsport Carbon Fiber
    this.carbonMat = new THREE.MeshStandardMaterial({
      color: 0x181b24,
      metalness: 0.42,
      roughness: 0.44,
      envMapIntensity: 1.1,
    });

    // Tinted Laminated Automotive Cockpit Glass
    this.glassMat = mobileGpu
      ? new THREE.MeshStandardMaterial({
          color: 0x0a1320,
          metalness: 0.28,
          roughness: 0.08,
          transparent: true,
          opacity: 0.82,
          envMapIntensity: 1.95,
        })
      : new THREE.MeshPhysicalMaterial({
          color: 0x0a1320,
          metalness: 0.15,
          roughness: 0.05,
          clearcoat: 1.0,
          transparent: true,
          opacity: 0.82,
          envMapIntensity: 2.1,
        });
    if (dynamicVehicleLights) {
      const vl = this.vehicleLighting;
      this.glassMat.customProgramCacheKey = () => 'neon-apex-glass-vlight-v1';
      this.glassMat.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, vl);
        shader.fragmentShader =
          VEHICLE_LIGHTING_DECLARATIONS_GLSL +
          shader.fragmentShader
            .replace('#include <lights_fragment_end>', buildVehicleLightingFragmentChunk(true))
            .replace('#include <opaque_fragment>', 'outgoingLight = min(outgoingLight, vec3(65000.0));\n#include <opaque_fragment>');
      };
    }

    // Semantically isolated Performance Brake Calipers ONLY
    this.caliperMat = new THREE.MeshStandardMaterial({
      color: accentHex,
      metalness: 0.58,
      roughness: 0.28,
      envMapIntensity: 1.35,
    });

    // Semantically isolated Factory Trim Accent (APEX yellow trim, never affected by caliper color)
    this.trimAccentMat = new THREE.MeshStandardMaterial({
      color: spec.neonColor,
      metalness: 0.52,
      roughness: 0.28,
      envMapIntensity: 1.3,
    });

    // Semantically isolated Amber Turn Signals (VALKYRIE mt_turnlights, never affected by caliper color)
    this.turnSignalMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 0.75,
      metalness: 0.2,
      roughness: 0.22,
    });

    // Ventilated Carbon-Ceramic Brake Rotors
    this.brakeDiscMat = new THREE.MeshStandardMaterial({
      color: 0x525866,
      emissive: 0xff3b0a,
      emissiveIntensity: 0,
      metalness: 0.88,
      roughness: 0.32,
    });

    // Crisp Xenon / Laser Headlight Projectors
    this.headlightMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xf4f8ff).multiplyScalar(1.6),
      toneMapped: false,
    });

    // Cyber Blade Wing Neon Light Strip Material
    this.wingGlowMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(accentHex).multiplyScalar(1.55),
      toneMapped: false,
    });

    // Realistic Deep LED Crimson Taillights
    this.brakeLightMat = new THREE.MeshStandardMaterial({
      color: 0xb80d22,
      emissive: 0xff162c,
      emissiveIntensity: 1.1,
      roughness: 0.18,
      metalness: 0.15,
      toneMapped: false,
    });

    // Subtle crimson taillight reflection wash on damp asphalt behind car
    this.rearBounceMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      color: 0xff1f2d,
      transparent: true,
      opacity: 0.12,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    // Lightweight additive crimson taillight glow halos
    this.tailHaloMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: 0xff1d38,
      transparent: true,
      opacity: this.tailHaloStrength,
      blending: THREE.AdditiveBlending,
      depthTest: true,
      depthWrite: false,
    });
    this.tailHaloL = new THREE.Sprite(this.tailHaloMat);
    // Separate opacity uniforms, same program and shared glow texture.
    this.tailHaloR = new THREE.Sprite(this.tailHaloMat.clone());
    const tl = this.profile.taillights;
    this.tailHaloL.position.set(-tl.x, tl.y, tl.z);
    this.tailHaloR.position.set(tl.x, tl.y, tl.z);
    this.tailHaloL.scale.set(0.86, 0.58, 1);
    this.tailHaloR.scale.set(0.86, 0.58, 1);
    // Depth testing hides the lamp center behind a fender, but the outside
    // edge of a billboard can still peek around it. Fade the far side first.
    const rear = new THREE.Vector3(), right = new THREE.Vector3();
    const eye = new THREE.Vector3(), midpoint = new THREE.Vector3();
    this.tailHaloL.onBeforeRender = this.tailHaloR.onBeforeRender = (_renderer, _scene, camera) => {
      const world = this.chassis.matrixWorld;
      rear.setFromMatrixColumn(world, 2).normalize();
      right.setFromMatrixColumn(world, 0).normalize();
      midpoint.copy(this.tailHaloR.position).setX(0).applyMatrix4(world);
      eye.setFromMatrixPosition(camera.matrixWorld).sub(midpoint).normalize();
      const gain = this.tailHaloStrength * THREE.MathUtils.smoothstep(rear.dot(eye), .14, .65);
      const lateral = right.dot(eye);
      this.tailHaloL.material.opacity = gain * (1 - THREE.MathUtils.smoothstep(lateral, .42, .84));
      this.tailHaloR.material.opacity = gain * (1 - THREE.MathUtils.smoothstep(-lateral, .42, .84));
    };
    this.chassis.add(this.tailHaloL, this.tailHaloR);

    // Semantically isolated Wheel Rim Material (only wheel rims — never body chrome!)
    this.rimMat = new THREE.MeshStandardMaterial({
      color: this.defaultRimHex,
      metalness: 0.92,
      roughness: 0.2,
      envMapIntensity: 1.7,
    });

    // Body Chrome & Satin Metal Materials
    this.alloyMat = new THREE.MeshStandardMaterial({
      color: 0xcfd6df,
      metalness: 0.92,
      roughness: 0.2,
      envMapIntensity: 1.7,
    });

    this.darkAlloyMat = new THREE.MeshStandardMaterial({
      color: 0x5c6675,
      metalness: 0.88,
      roughness: 0.28,
      envMapIntensity: 1.45,
    });

    this.tireMat = new THREE.MeshStandardMaterial({
      color: 0x17191e,
      roughness: 0.86,
      metalness: 0.06,
    });

    if (spec.modelFile === 'katana-m4.glb') {
      // katana-m4.glb exports exterior body/glass/trim primitives with doubleSided=true
      // (front hood/bumper triangles have inverted winding); preserve DoubleSide so custom paint/carbon never culls the nose.
      this.paintMat.side = THREE.DoubleSide;
      this.carbonMat.side = THREE.DoubleSide;
      this.glassMat.side = THREE.DoubleSide;
      this.alloyMat.side = THREE.DoubleSide;
      this.headlightMat.side = THREE.DoubleSide;
      this.brakeLightMat.side = THREE.DoubleSide;
    }

    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });

    this.disposables.push(
      this.paintMat,
      this.secondaryPaintMat,
      this.carbonMat,
      this.glassMat,
      this.caliperMat,
      this.trimAccentMat,
      this.turnSignalMat,
      this.brakeDiscMat,
      this.headlightMat,
      this.wingGlowMat,
      this.brakeLightMat,
      this.rearBounceMat,
      this.tailHaloMat,
      this.tailHaloR.material,
      this.rimMat,
      this.alloyMat,
      this.darkAlloyMat,
      this.tireMat,
      shadowMat
    );

    const shadowGeo = new THREE.PlaneGeometry(3.1, 5.75);
    shadowGeo.rotateX(-Math.PI / 2);
    const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
    contactShadow.position.set(0, 0.045, 0.06);
    this.driftYawPivot.add(contactShadow);
    this.disposables.push(shadowGeo);

    const bounceGeo = new THREE.PlaneGeometry(3.6, 4.4);
    bounceGeo.rotateX(-Math.PI / 2);
    const rearBounce = new THREE.Mesh(bounceGeo, this.rearBounceMat);
    this.rearBounceBaseZ = this.profile.exhaust.z + 0.65;
    rearBounce.position.set(0, 0.07, this.rearBounceBaseZ);
    rearBounce.name = 'rearBounce';
    this.rearBounceMesh = rearBounce;
    this.driftYawPivot.add(rearBounce);
    this.disposables.push(bounceGeo);

    // Player-only Headlight Beams + Lightweight Mobile Bloom-OFF Underglow
    if (isPlayer) {
      const beamGeo = new THREE.PlaneGeometry(2.4, 18);
      beamGeo.rotateX(-Math.PI / 2);
      const beamMat = new THREE.MeshBasicMaterial({
        map: beamTex,
        color: 0xeef5ff,
        transparent: true,
        opacity: 0.16,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.headlightBeamMat = beamMat;
      const beamL = new THREE.Mesh(beamGeo, beamMat);
      beamL.position.set(-0.82, 0.09, -11.2);
      const beamR = new THREE.Mesh(beamGeo, beamMat);
      beamR.position.set(0.82, 0.09, -11.2);
      beamL.name = 'headlightBeamL';
      beamR.name = 'headlightBeamR';
      this.headlightBeamL = beamL;
      this.headlightBeamR = beamR;
      this.driftYawPivot.add(beamL, beamR);
      this.disposables.push(beamGeo, beamMat);

      this.buildUnderglow();
    }

    // Build Fixed Carbon Aero + Initial Swappable BodyKit/Spoiler + Afterburner Exhaust Thrusters
    this.buildFixedAeroKit();
    this.configurePlayerShadows(this.fixedAeroSlot);
    this.setBodyKit('stock');
    this.setSpoiler('stock');
    this.nitroPointLight = new THREE.PointLight(0xff9a3c, 0, 15, 1.6);
    this.chassis.add(this.exhaustSlot, this.nitroFlameGroup);
    this.setExhaustStyle('stock');
    this.mountNitroLight();

    if (import.meta.env.DEV) {
      this.wheelMounts = [];
      this.inspection = {
        wheelMounts: this.wheelMounts, wheels: this.wheelContainer, spoiler: this.spoilerSlot, sidewalls: this.sidewallSlot,
        solids: [this.bodySlot, this.fixedAeroSlot, this.bodyKitSlot, this.spoilerSlot, this.wheelContainer, this.exhaustSlot],
        exhaust: this.exhaustSlot, flames: this.nitroFlameGroup, nozzles: () => this.exhaust.nozzles,
        profile: this.profile, spoilerId: () => this.activeSpoilerId,
        materials: { paint: this.paintMat, rim: this.rimMat, caliper: this.caliperMat,
          carbon: this.carbonMat, glass: this.glassMat, brakeLight: this.brakeLightMat,
          turnSignal: this.turnSignalMat, disc: this.brakeDiscMat, tire: this.tireMat },
        phases: () => [this.flamePhase, this.underglowPhase, this.brakeHeat, this.backfireTimer,
          this.rearWingBlade?.rotation.x ?? 0, this.rearWingFlap?.rotation.x ?? 0,
          ...this.wheelSpinNodes.map(w => w.rotation.x)],
        setPhases: values => {
          [this.flamePhase, this.underglowPhase, this.brakeHeat, this.backfireTimer] = values;
          if (this.rearWingBlade) this.rearWingBlade.rotation.x = values[4];
          if (this.rearWingFlap) this.rearWingFlap.rotation.x = values[5];
          this.wheelSpinNodes.forEach((w, i) => { w.rotation.x = values[6 + i] ?? 0; });
          this.sidewalls?.sync();
        },
      };
    }

    // Mount dedicated supercar GLB immediately if cached, else mount fallback & swap cleanly
    const cached = supercarAssets.getCachedSync(spec.modelFile);
    if (cached) {
      this.mountRealSupercar(cached);
    } else {
      this.buildQuickFallbackShell();
      supercarAssets
        .loadModel(spec.modelFile)
        .then((tpl) => {
          if (!this.disposed) {
            this.mountRealSupercar(tpl);
          }
        })
        .catch(() => {
          // Fallback shell remains cleanly rendered if GLB fails
        });
    }
  }

  /**
   * Mobile Bloom-OFF safe Underglow:
   * - 1 additive ground glow quad on driftYawPivot (never clips through road on suspension compression)
   * - 1 merged 4-side LED perimeter strip on chassis (`toneMapped: false`)
   * Total cost: <= 2 DC when active, 0 DC when OFF, 0 realtime lights.
   */
  private buildUnderglow(): void {
    const ug = this.profile.underglow;
    const ugTex = sharedPartPool.getUnderglowTexture();

    const groundGeo = new THREE.PlaneGeometry(ug.glowW, ug.glowL);
    groundGeo.rotateX(-Math.PI / 2);
    this.underglowGroundMat = new THREE.MeshBasicMaterial({
      map: ugTex,
      color: 0x00f2ff,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthTest: true,
      depthWrite: false,
      toneMapped: false,
    });
    this.underglowGroundMesh = new THREE.Mesh(groundGeo, this.underglowGroundMat);
    this.underglowGroundMesh.position.set(0, 0.056, 0.06);
    this.underglowGroundMesh.visible = false;
    this.driftYawPivot.add(this.underglowGroundMesh);

    const aero = this.profile.aero;
    // Recessed 4-segment underbody LED channels strictly tucked inside the sill & bumper underside:
    // - Left/Right sill strips sit strictly between front & rear wheel wells (never piercing tires/arches!)
    // - Front/Rear strips tuck inboard under the nose & diffuser center.
    const sideLen = Math.max(1.2, aero.skirtLen - 0.14);
    const sideX = Math.max(0.68, aero.skirtX - 0.15);
    const frontLen = Math.max(0.95, aero.splitterW * 0.54);
    const rearLen = Math.max(0.9, aero.splitterW * 0.50);
    const frontZ = aero.splitterZ + 0.24;
    const rearZ = aero.diffuserZ - 0.22;
    const tubeY = Math.max(0.148, ug.stripY);

    const sL = new THREE.BoxGeometry(0.018, 0.012, sideLen);
    sL.translate(-sideX, tubeY, 0.08);
    const sR = new THREE.BoxGeometry(0.018, 0.012, sideLen);
    sR.translate(sideX, tubeY, 0.08);
    const sF = new THREE.BoxGeometry(frontLen, 0.012, 0.018);
    sF.translate(0, tubeY, frontZ);
    const sB = new THREE.BoxGeometry(rearLen, 0.012, 0.018);
    sB.translate(0, tubeY, rearZ);
    const mergedStrip = mergeGeometries([sL, sR, sF, sB], false);
    sL.dispose();
    sR.dispose();
    sF.dispose();
    sB.dispose();

    this.underglowStripMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0x00f2ff).multiplyScalar(1.22),
      transparent: true,
      opacity: 0.78,
      toneMapped: false,
    });
    if (mergedStrip) {
      this.underglowStripMesh = new THREE.Mesh(mergedStrip, this.underglowStripMat);
      this.underglowStripMesh.name = 'underglowStrip';
      this.underglowStripMesh.position.y = 0;
      this.underglowStripMesh.visible = false;
      this.chassis.add(this.underglowStripMesh);
      this.disposables.push(mergedStrip);
    }

    this.disposables.push(groundGeo, this.underglowGroundMat, this.underglowStripMat);
  }

  private mountRealSupercar(template: THREE.Group): void {
    if (this.disposed) return;

    this.bodySlot.clear();
    if (this.fallbackShellGeo) {
      this.fallbackShellGeo.dispose();
      this.fallbackShellGeo = null;
    }
    for (const rig of this.wheelRigs) {
      rig.customRimHandle?.dispose();
    }
    this.sidewalls?.dispose();
    this.sidewalls = null;
    this.wheelRigs = [];
    this.wheelContainer.clear();
    this.wheelSpinNodes = [];
    if (import.meta.env.DEV) this.wheelMounts.length = 0;
    this.frontLeftPivot = null;
    this.frontRightPivot = null;
    this.steeringWheelNode = null;

    const modelFile = this.spec.modelFile;
    const clone = template.clone(true);

    const localRoot = new THREE.Group();
    const wrapper = new THREE.Group();
    clone.rotation.y = this.profile.rotY;
    clone.scale.setScalar(this.profile.scale);
    wrapper.add(clone);
    localRoot.add(wrapper);

    const wheelCandidates: THREE.Object3D[] = [];
    const preservedNodes: THREE.Object3D[] = [];
    const preservedPatterns = this.profile.preservedNodeNames ?? [];

    clone.traverse((obj) => {
      const name = obj.name.toLowerCase();

      for (const pat of preservedPatterns) {
        if (name.includes(pat)) {
          preservedNodes.push(obj);
          break;
        }
      }

      if (modelFile === 'supercar.glb') {
        if (name === 'wheel_fl' || name === 'wheel_fr' || name === 'wheel_rl' || name === 'wheel_rr') {
          wheelCandidates.push(obj);
        }
        if (name === 'steering_wheel') this.steeringWheelNode = obj;
      } else if (modelFile === 'phantom-p1.glb') {
        if (name.startsWith('lod_a_wheel_mm_wheel')) {
          wheelCandidates.push(obj);
        }
        if (name.includes('steering_wheel')) this.steeringWheelNode = obj;
      } else if (modelFile === 'katana-m4.glb') {
        if (name === 'wheel_q0' || name === 'wheel_q1' || name === 'wheel_q2' || name === 'wheel_q3') {
          wheelCandidates.push(obj);
        }
      } else if (modelFile === 'valkyrie-aventador.glb') {
        if (name.startsWith('obj_wheelhub_')) {
          wheelCandidates.push(obj);
        }
        if (name.includes('shadow_plane')) {
          obj.visible = false;
        }
      } else if (modelFile === 'eclipse-concept.glb') {
        if (
          name === 'wheelfrontl' ||
          name === 'wheelfrontr' ||
          name === 'wheelrearl' ||
          name === 'wheelrearr'
        ) {
          obj.quaternion.identity();
          wheelCandidates.push(obj);
        }
      }

    });

    localRoot.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(clone);
    if (!bounds.isEmpty()) {
      this.paint.normalizeLength(bounds.max.z - bounds.min.z);
      const centerX = (bounds.min.x + bounds.max.x) * 0.5;
      const centerZ = (bounds.min.z + bounds.max.z) * 0.5;
      wrapper.position.set(-centerX, -bounds.min.y, this.profile.centerZOffset - centerZ);
      localRoot.updateMatrixWorld(true);
    }

    // Resolve mixed front/rear lamp primitives only after normalizing the model to -Z forward.
    const mixedLights: THREE.Mesh[] = [];
    const mixedPanels: THREE.Mesh[] = [];
    clone.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      const mat = o.material.name?.toLowerCase() ?? '';
      if (mat.includes('mm_lights') || mat === 'meshesheadlight51mtl') mixedLights.push(o);
      else if (modelFile === 'katana-m4.glb' && mat === 'mesheszx1mtl') mixedPanels.push(o);
      else this.applyMeshMaterial(o, modelFile);
    });
    for (const mesh of mixedLights) {
      this.partitionMesh(mesh, this.headlightMat, this.brakeLightMat, center => center.z < 0);
    }
    // Both doors and the upper quarters share a primitive with interior carbon.
    for (const mesh of mixedPanels) {
      this.partitionMesh(mesh, this.paintMat, this.carbonMat, p => Math.abs(p.x) > .865 && p.y > .305);
    }
    const localWheelsGroup = new THREE.Group();
    localRoot.add(localWheelsGroup);
    localRoot.updateMatrixWorld(true);
    // Multi-primitive glTF nodes can give each child the same prefix as its hub.
    const hubs = new Set(wheelCandidates);
    const roots = wheelCandidates.filter(node => {
      for (let p = node.parent; p; p = p.parent) if (hubs.has(p)) return false;
      return true;
    });
    this.mountWheelsUniversal(roots, modelFile, localWheelsGroup);

    // Protect animated steering wheel & preserved factory wing nodes (e.g. PHANTOM-X) from batching!
    this.batchStaticBodyMeshes(wrapper, preservedNodes, `${modelFile}:body`);

    // Still under the identity localRoot, independent of any live race pose.
    const anchor = CarModel.tailAnchors.get(template) ?? this.measureTailAnchor(wrapper);
    if (anchor) {
      CarModel.tailAnchors.set(template, anchor);
      this.tailHaloL.position.copy(anchor).setX(-anchor.x);
      this.tailHaloR.position.copy(anchor);
    }
    this.bodySlot.add(wrapper);
    this.configurePlayerShadows(wrapper);
    const pivots = [...localWheelsGroup.children];
    for (const p of pivots) {
      this.wheelContainer.add(p);
    }

    // Re-apply active rim/tire/stance customization if loadout arrived before async GLB finished
    if (this.activeRimStyle !== 'stock') this.setRimStyle(this.activeRimStyle, true);
    if (this.activeTireStyle !== 'stock') this.setTireStyle(this.activeTireStyle, true);
    this.setStance(this.activeStance, this.activeCamberDeg);
  }

  /** Fit the outer LEDs in normalized chassis metres, once per GLB template. */
  private measureTailAnchor(wrapper: THREE.Group): THREE.Vector3 | undefined {
    wrapper.updateMatrixWorld(true);
    const lamps: THREE.Mesh[] = [];
    wrapper.traverseVisible(node => {
      if (node instanceof THREE.Mesh && node.material === this.brakeLightMat) lamps.push(node);
    });
    const side = () => ({ target: new THREE.Vector3(), area: 0, rear: -Infinity,
      point: new THREE.Vector3(), distanceSq: Infinity });
    const left = side(), right = side();
    const tri = new THREE.Triangle(), center = new THREE.Vector3(), point = new THREE.Vector3();
    const { a, b, c } = tri;
    const visit = (project: boolean) => {
      for (const mesh of lamps) {
        const { index, attributes: { position } } = mesh.geometry;
        const read = (v: THREE.Vector3, i: number) =>
          v.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld);
        for (let i = 0; i < (index?.count ?? position.count); i += 3) {
          read(a, i);
          read(b, i + 1);
          read(c, i + 2);
          tri.getMidpoint(center);
          // Exclude center stop bars, cabin details and low bumper reflectors
          // that share the red material. Weight by rear projected area, not vertex count.
          if (Math.abs(center.x) < .35 || center.y < .58 || center.z < 1.4) continue;
          const lamp = center.x < 0 ? left : right;
          if (!project) {
            const area = Math.abs((b.x-a.x)*(c.y-a.y) - (b.y-a.y)*(c.x-a.x));
            lamp.target.addScaledVector(center, area);
            lamp.area += area;
            lamp.rear = Math.max(lamp.rear, a.z, b.z, c.z);
          } else {
            tri.closestPointToPoint(lamp.target, point);
            const d = point.distanceToSquared(lamp.target);
            if (d < lamp.distanceSq) {
              lamp.distanceSq = d;
              lamp.point.copy(point);
            }
          }
        }
      }
    };
    visit(false);
    if (!left.area || !right.area) return;
    // A curved or hollow strip can leave the centroid in empty space. Snap
    // from its rear envelope to a real triangle before adding 20 mm clearance.
    for (const lamp of [left, right]) lamp.target.divideScalar(lamp.area).setZ(lamp.rear);
    visit(true);
    if (!Number.isFinite(left.distanceSq + right.distanceSq)) return;
    const anchor = right.point.lerp(left.point.setX(-left.point.x), .5);
    anchor.z += .020;
    return anchor;
  }

  /** Split by triangle centroid in normalized model space. Cached per chassis GLB to avoid per-race CPU stalls. */
  private partitionMesh(mesh: THREE.Mesh, first: THREE.Material, second: THREE.Material,
    predicate: (center: THREE.Vector3) => boolean): void {
    const src = mesh.geometry;
    const cacheKey = `${this.spec.modelFile}|${mesh.name}|${src.uuid}`;
    const cached = CarModel.partitionCache.get(cacheKey);
    if (cached) {
      if (cached.g0 && cached.g1) {
        mesh.material = first;
        mesh.geometry = cached.g0;
        const other = mesh.clone(false);
        other.material = second;
        other.geometry = cached.g1;
        mesh.parent!.add(other);
      } else {
        mesh.material = cached.g0 ? first : second;
      }
      return;
    }

    const positions = src.getAttribute('position');
    const center = new THREE.Vector3(), v = new THREE.Vector3();
    const buckets: number[][] = [[], []];
    const count = src.index?.count ?? positions.count;
    for (let i = 0; i < count; i += 3) {
      const a = src.index?.getX(i) ?? i, b = src.index?.getX(i+1) ?? i+1, c = src.index?.getX(i+2) ?? i+2;
      center.fromBufferAttribute(positions, a).add(v.fromBufferAttribute(positions, b))
        .add(v.fromBufferAttribute(positions, c)).multiplyScalar(1/3).applyMatrix4(mesh.matrixWorld);
      buckets[predicate(center) ? 0 : 1].push(a, b, c);
    }
    mesh.material = buckets[0].length ? first : second;
    if (!buckets[0].length || !buckets[1].length) {
      CarModel.partitionCache.set(cacheKey, {
        g0: buckets[0].length ? src : null,
        g1: buckets[1].length ? src : null,
      });
      return;
    }
    const other = mesh.clone(false);
    other.material = second;
    mesh.parent!.add(other);
    const parts: THREE.BufferGeometry[] = [];
    [mesh, other].forEach((part, i) => {
      const indexed = new THREE.BufferGeometry();
      for (const key of ['position', 'normal']) indexed.setAttribute(key, src.getAttribute(key));
      indexed.setIndex(buckets[i]);
      const nonIndexed = indexed.toNonIndexed();
      indexed.dispose();
      part.geometry = nonIndexed;
      parts.push(nonIndexed);
    });
    CarModel.partitionCache.set(cacheKey, { g0: parts[0], g1: parts[1] });
  }

  private getMaterialCacheKey(mat: THREE.Material): string {
    if (mat === this.paintMat) return 'paint';
    if (mat === this.secondaryPaintMat) return 'secondaryPaint';
    if (mat === this.carbonMat) return 'carbon';
    if (mat === this.glassMat) return 'glass';
    if (mat === this.caliperMat) return 'caliper';
    if (mat === this.trimAccentMat) return 'trimAccent';
    if (mat === this.turnSignalMat) return 'turnSignal';
    if (mat === this.brakeDiscMat) return 'brakeDisc';
    if (mat === this.headlightMat) return 'headlight';
    if (mat === this.brakeLightMat) return 'brakeLight';
    if (mat === this.rimMat) return 'rim';
    if (mat === this.alloyMat) return 'alloy';
    if (mat === this.darkAlloyMat) return 'darkAlloy';
    if (mat === this.tireMat) return 'tire';
    return `glb:${mat.uuid}`;
  }

  private batchStaticBodyMeshes(
    wrapper: THREE.Group,
    extraProtected?: (THREE.Object3D | null)[],
    cacheScope?: string
  ): void {
    wrapper.updateMatrixWorld(true);
    const invWrapper = wrapper.matrixWorld.clone().invert();

    const protectedSet = new Set<THREE.Object3D>();
    if (this.steeringWheelNode) {
      this.steeringWheelNode.traverse((o) => protectedSet.add(o));
    }
    if (extraProtected) {
      for (const node of extraProtected) {
        if (node) node.traverse((o) => protectedSet.add(o));
      }
    }

    const groups = new Map<THREE.Material, { meshes: THREE.Mesh[]; geos: THREE.BufferGeometry[] }>();
    wrapper.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !obj.visible || protectedSet.has(obj)) return;
      if (Array.isArray(obj.material) || !obj.material || !obj.geometry) return;
      if (!obj.geometry.getAttribute('position')) return;
      const mat = obj.material;
      let entry = groups.get(mat);
      if (!entry) {
        entry = { meshes: [], geos: [] };
        groups.set(mat, entry);
      }
      entry.meshes.push(obj);
    });

    let scopeCache: Map<string, THREE.BufferGeometry> | undefined;
    if (cacheScope) {
      scopeCache = CarModel.bodyBatchCache.get(cacheScope);
      if (!scopeCache) {
        scopeCache = new Map<string, THREE.BufferGeometry>();
        CarModel.bodyBatchCache.set(cacheScope, scopeCache);
      }
    }

    const relMatrix = new THREE.Matrix4();

    for (const [mat, entry] of groups.entries()) {
      if (entry.meshes.length < 2) continue;

      const slotKey = this.getMaterialCacheKey(mat);
      let merged = scopeCache?.get(slotKey);

      if (!merged) {
        const hasTex = Boolean((mat as THREE.MeshStandardMaterial).map || (mat as THREE.MeshStandardMaterial).normalMap);
        let allHaveUv = hasTex;
        if (allHaveUv) {
          for (const m of entry.meshes) {
            if (!m.geometry.getAttribute('uv')) {
              allHaveUv = false;
              break;
            }
          }
        }

        const prepared: THREE.BufferGeometry[] = [];
        let canMerge = true;
        // Preserve indexed geometry only when every mesh in this material batch is indexed
        // and already carries vertex normals (Three.js mergeGeometries rejects mixed inputs).
        const useIndexedBatch = entry.meshes.every((m) =>
          Boolean(m.geometry.index && m.geometry.getAttribute('normal'))
        );

        for (const m of entry.meshes) {
          const src = m.geometry;
          const g = useIndexedBatch ? src.clone() : (src.index ? src.toNonIndexed() : src.clone());
          relMatrix.multiplyMatrices(invWrapper, m.matrixWorld);
          g.applyMatrix4(relMatrix);

          if (relMatrix.determinant() < 0) {
            if (useIndexedBatch && g.index) {
              const idx = g.index;
              for (let i = 0; i < idx.count; i += 3) {
                const b = idx.getX(i + 1);
                idx.setX(i + 1, idx.getX(i + 2));
                idx.setX(i + 2, b);
              }
              idx.needsUpdate = true;
            } else {
              const posAttr = g.getAttribute('position');
              const normAttr = g.getAttribute('normal');
              const uvAttr = g.getAttribute('uv');
              for (let i = 0; i < posAttr.count; i += 3) {
                const x1 = posAttr.getX(i + 1), y1 = posAttr.getY(i + 1), z1 = posAttr.getZ(i + 1);
                posAttr.setXYZ(i + 1, posAttr.getX(i + 2), posAttr.getY(i + 2), posAttr.getZ(i + 2));
                posAttr.setXYZ(i + 2, x1, y1, z1);
                if (normAttr) {
                  const nx1 = normAttr.getX(i + 1), ny1 = normAttr.getY(i + 1), nz1 = normAttr.getZ(i + 1);
                  normAttr.setXYZ(i + 1, normAttr.getX(i + 2), normAttr.getY(i + 2), normAttr.getZ(i + 2));
                  normAttr.setXYZ(i + 2, nx1, ny1, nz1);
                }
                if (uvAttr) {
                  const u1 = uvAttr.getX(i + 1), v1 = uvAttr.getY(i + 1);
                  uvAttr.setXY(i + 1, uvAttr.getX(i + 2), uvAttr.getY(i + 2));
                  uvAttr.setXY(i + 2, u1, v1);
                }
              }
            }
          }

          if (!g.getAttribute('normal')) {
            g.computeVertexNormals();
          }

          for (const attrName of Object.keys(g.attributes)) {
            if (attrName === 'position' || attrName === 'normal') continue;
            if (attrName === 'uv' && allHaveUv) continue;
            g.deleteAttribute(attrName);
          }
          g.morphAttributes = {};
          g.clearGroups();

          if (!g.getAttribute('position') || !g.getAttribute('normal')) {
            g.dispose();
            canMerge = false;
            break;
          }
          prepared.push(g);
        }

        if (!canMerge || prepared.length < 2) {
          prepared.forEach((g) => g.dispose());
          continue;
        }

        merged = mergeGeometries(prepared, false) ?? undefined;
        prepared.forEach((g) => g.dispose());
        if (!merged) continue;
        if (scopeCache) scopeCache.set(slotKey, merged);
        else this.disposables.push(merged);
      }

      if (!merged) continue;

      const batchedMesh = new THREE.Mesh(merged, mat);
      batchedMesh.name = `batched_${mat.name || 'part'}`;
      wrapper.add(batchedMesh);

      for (const m of entry.meshes) {
        // ECLIPSE parents independent lamp primitives to body meshes that are batched away.
        for (const child of [...m.children]) wrapper.attach(child);
        m.removeFromParent();
      }
    }
  }

  /**
   * Semantically isolated material mapping:
   * - `rimMat` maps strictly to wheel rims
   * - `caliperMat` maps strictly to brake calipers
   * - `trimAccentMat` & `turnSignalMat` stay isolated from caliper recoloring
   */
  private applyMeshMaterial(mesh: THREE.Mesh, modelFile: string): void {
    const name = mesh.name.toLowerCase();
    const mapSingleMat = (mat: THREE.Material | undefined): THREE.Material | undefined => {
      const matName = (mat?.name || '').toLowerCase();

      if (modelFile === 'supercar.glb') {
        if (matName.includes('body_color') || name === 'body') return this.paintMat;
        if (matName.includes('glass_gray') || name === 'glass') return this.glassMat;
        if (matName.includes('taillight') || name === 'lights_red' || name === 'brakes') return this.brakeLightMat;
        if (/^brake(?:_\d+)?$/.test(name)) return this.brakeDiscMat;
        if (matName.includes('turn_signal')) return this.turnSignalMat;
        if (matName.includes('projector') || name === 'leds') return this.headlightMat;
        if (matName.includes('carbon_fiber') || name.includes('carbon')) return this.carbonMat;
        if (matName.includes('metal_chrome') || matName.includes('metal_gray')) {
          return name.includes('rim') ? this.rimMat : this.darkAlloyMat;
        }
        // Isolated yellow trim (no longer shared with caliperMat!)
        if (matName.includes('yellow') || name === 'yellow_trim') return this.trimAccentMat;
        if (matName.includes('tires')) return this.tireMat;
        return mat;
      }

      if (modelFile === 'phantom-p1.glb') {
        if (name.includes('headlight')) return this.headlightMat;
        if (name.includes('taillight') || name.includes('brakes')) return this.brakeLightMat;
        if (matName.includes('mm_ext')) return this.paintMat;
        if (matName.includes('mm_windows')) return this.glassMat;
        if (matName.includes('mm_wheel')) return this.rimMat;
        if (matName.includes('mm_tyre')) return this.tireMat;
        if (matName.includes('mm_rotor')) return this.brakeDiscMat;
        if (matName.includes('mm_chassis') || matName.includes('mm_misc') || matName.includes('mm_badges')) {
          return this.carbonMat;
        }
        return mat;
      }

      if (modelFile === 'katana-m4.glb') {
        // The Katana's door skins are a separate factory livery primitive.
        if (matName === 'meshesbody151mtl' || matName === 'mesheslivery1mtl') return this.paintMat;
        if (matName === 'mesheswindows1mtl') return this.glassMat;
        if (matName === 'meshesredlight1mtl') return this.brakeLightMat;
        if (matName === 'meshesled111mtl') return this.headlightMat;
        if (matName === 'caliper1mtl') return this.caliperMat;
        if (matName === 'meshesm8rim1mtl') return this.rimMat;
        if (matName === 'mesheschrome51mtl') return this.alloyMat;
        if (matName === 'meshesm8rim0011mtl') return this.tireMat;
        if (
          matName === 'meshesblack161mtl' ||
          matName === 'meshespiggrill1mtl' ||
          matName === 'meshespillars1mtl' ||
          matName === 'meshesengine51mtl'
        ) {
          return this.carbonMat;
        }
        return mat;
      }

      if (modelFile === 'valkyrie-aventador.glb') {
        if (name.includes('discrotor')) return this.brakeDiscMat;
        if (matName.includes('mt_body') || matName.includes('mt_mirrorcover')) return this.paintMat;
        if (matName.includes('mt_windscreens') || (matName.includes('mt_glass') && name.includes('interrior'))) return this.glassMat;
        if (
          matName.includes('mt_tail_light') ||
          matName.includes('reflector_bl') ||
          matName.includes('reflector_rl') ||
          matName.includes('reflector_tl')
        ) {
          return this.brakeLightMat;
        }
        if (matName.includes('mt_light_emissive')) return this.headlightMat;
        // Isolated amber turn signals (no longer shared with caliperMat!)
        if (matName.includes('mt_turnlights')) return this.turnSignalMat;
        if (matName === 'mt_brakecaliper') return this.caliperMat;
        if (matName === 'mt_metal_brushed' || matName === 'mt_metal_black_glossy' || matName === 'mt_alloywheels') {
          let rim = false;
          for (let p: THREE.Object3D | null = mesh; p; p = p.parent) {
            if (/^obj_rim_t0[ab]_/i.test(p.name)) rim = true;
            if (rim && /^obj_wheelhub_/i.test(p.name)) return this.rimMat;
          }
        }
        if (matName.includes('mt_chrome') || matName.includes('mt_metal_brushed')) return this.alloyMat;
        if (matName.includes('mt_tyres') || name.includes('tyre')) return this.tireMat;
        if (matName.includes('mt_abs_black') || matName.includes('mt_metal_black')) return this.carbonMat;
        return mat;
      }

      if (modelFile === 'eclipse-concept.glb') {
        if (matName.startsWith('paint 1')) return this.paintMat;
        if (matName.startsWith('paint 2')) return this.secondaryPaintMat;
        if (matName === 'glass') return this.glassMat;
        if (matName === 'brakelight' || name.includes('taillight')) return this.brakeLightMat;
        if (matName === 'signallight' || name.includes('turnsignals')) return this.turnSignalMat;
        if (matName === 'headlight' || name.includes('headlight')) return this.headlightMat;
        if (matName === 'brake' || name.includes('brakepad')) return this.caliperMat;
        if (matName === 'disc' || name.includes('brakedisc')) return this.brakeDiscMat;
        // Both Rim1 & Rim2 map to rimMat (never caliperMat!)
        if (matName === 'rim1' || matName === 'rim2') return this.rimMat;
        if (matName === 'tireside' || matName === 'tiretread') return this.tireMat;
        if (matName === 'mechanical' || matName === 'hardware' || matName === 'panel sides') return this.carbonMat;
        return mat;
      }

      return mat;
    };

    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map((m) => mapSingleMat(m) ?? m);
    } else {
      const mapped = mapSingleMat(mesh.material);
      if (mapped) mesh.material = mapped;
    }
  }

  private mountWheelsUniversal(
    wheelNodes: THREE.Object3D[],
    modelFile: string,
    localWheelsGroup: THREE.Group
  ): void {
    if (wheelNodes.length === 0) return;

    const hasSeparatedCalipers =
      modelFile === 'valkyrie-aventador.glb' ||
      modelFile === 'eclipse-concept.glb' ||
      modelFile === 'katana-m4.glb';

    // Respect split discSource & caliperSource so models with built-in rotors (APEX, PHANTOM)
    // only receive procedural painted calipers without duplicate overlapping discs!
    let discGeo: THREE.CylinderGeometry | null = null;
    let caliperGeo: THREE.BoxGeometry | null = null;
    if (this.profile.discSource === 'procedural') {
      discGeo = new THREE.CylinderGeometry(0.21, 0.21, 0.036, 20);
      discGeo.rotateZ(Math.PI / 2);
      this.disposables.push(discGeo);
    }
    if (this.profile.caliperSource === 'procedural') {
      caliperGeo = new THREE.BoxGeometry(0.058, 0.16, 0.12);
      this.disposables.push(caliperGeo);
    }

    const box = new THREE.Box3();
    const localCenter = new THREE.Vector3();

    for (const wheelNode of wheelNodes) {
      box.makeEmpty();
      if (hasSeparatedCalipers) {
        for (const ch of wheelNode.children) {
          const cname = ch.name.toLowerCase();
          if (cname.includes('caliper') || cname.includes('brakepad')) continue;
          box.expandByObject(ch);
        }
      }
      if (box.isEmpty()) {
        box.setFromObject(wheelNode);
      }
      if (box.isEmpty()) continue;

      box.getCenter(localCenter);

      const isFront = localCenter.z < 0;
      const side: -1 | 1 = localCenter.x < 0 ? -1 : 1;
      const size = box.getSize(new THREE.Vector3());
      const radius = Math.max(0.28, (size.y + size.z) * 0.25);
      if (import.meta.env.DEV) {
        this.wheelMounts.push({
          isFront, side,
          center: [
            Math.round(localCenter.x * 1000) / 1000,
            Math.round(localCenter.y * 1000) / 1000,
            Math.round(localCenter.z * 1000) / 1000,
          ],
          radius: Math.round(radius * 1000) / 1000,
        });
      }

      if (!isFront) {
        if (side < 0) {
          this.rearLeftContact.set(localCenter.x, 0.06, localCenter.z);
        } else {
          this.rearRightContact.set(localCenter.x, 0.06, localCenter.z);
        }
      }

      const steerPivot = new THREE.Group();
      steerPivot.position.copy(localCenter);
      localWheelsGroup.add(steerPivot);

      const camberPivot = new THREE.Group();
      steerPivot.add(camberPivot);

      const spinPivot = new THREE.Group();
      const caliperGroup = new THREE.Group();
      camberPivot.add(spinPivot, caliperGroup);
      steerPivot.updateMatrixWorld(true);

      if (hasSeparatedCalipers) {
        const children = [...wheelNode.children];
        for (const ch of children) {
          const cname = ch.name.toLowerCase();
          if (cname.includes('caliper') || cname.includes('brakepad')) {
            caliperGroup.attach(ch);
          } else {
            spinPivot.attach(ch);
          }
        }
        wheelNode.removeFromParent();
      } else {
        spinPivot.attach(wheelNode);
        if (modelFile === 'phantom-p1.glb') {
          // phantom-p1.glb bakes its dark-grey factory caliper/knuckle (mm_misc -> carbonMat)
          // inside the wheel mesh. Strip it from spinPivot so it never orbits inside the spokes
          // alongside the stationary procedural caliper.
          const staleMisc: THREE.Object3D[] = [];
          spinPivot.traverse((o) => {
            if (o instanceof THREE.Mesh && o.material === this.carbonMat) staleMisc.push(o);
          });
          for (const m of staleMisc) m.removeFromParent();
        }
        if (discGeo) {
          const disc = new THREE.Mesh(discGeo, this.brakeDiscMat);
          disc.position.set(side * 0.04, 0, 0);
          spinPivot.add(disc);
        }
        if (caliperGeo) {
          const caliper = new THREE.Mesh(caliperGeo, this.caliperMat);
          caliper.position.set(side * 0.071, 0.03, isFront ? 0.14 : -0.14);
          caliperGroup.add(caliper);
        }
      }

      // KATANA packages its rotor and wheel face in a single primitive. Keep the actual
      // inboard disc on both stock and custom wheels, including its brake-heat material.
      steerPivot.updateMatrixWorld(true);
      if (modelFile === 'katana-m4.glb') {
        const combined = spinPivot.getObjectByProperty('material', this.rimMat) as THREE.Mesh;
        this.partitionMesh(combined, this.brakeDiscMat, this.rimMat, v =>
          side * (v.x - localCenter.x) < 0.04 && Math.hypot(v.y - localCenter.y, v.z - localCenter.z) < 0.24);
        combined.name = 'rim_rotor_backing';
      }
      if (hasSeparatedCalipers) {
        // These GLBs have solid calipers. Recess the disc behind the inboard face in
        // hub space, without changing its diameter, winding or shared GLB buffers.
        const rotor = spinPivot.getObjectByProperty('material', this.brakeDiscMat)!;
        // VALKYRIE exports both rim variants and the tire as children of the rotor.
        for (const child of [...rotor.children]) spinPivot.attach(child);
        const carrier = new THREE.Group();
        spinPivot.add(carrier);
        carrier.attach(rotor);
        const brakeBox = new THREE.Box3().setFromObject(caliperGroup, true);
        const discBox = new THREE.Box3().setFromObject(carrier, true);
        const innerX = (side < 0 ? brakeBox.max.x : brakeBox.min.x) - localCenter.x;
        const outerX = (side < 0 ? discBox.min.x : discBox.max.x) - localCenter.x;
        carrier.scale.x = Math.min(1, 0.016 / (discBox.max.x - discBox.min.x));
        carrier.position.x = innerX - side * 0.004 - outerX * carrier.scale.x;
      }
      // Collect original node semantics before batching can erase names or fold badges into trim.
      const stockWheelFaceParts: THREE.Mesh[] = [];
      spinPivot.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        if (o.material === this.rimMat || /^(wheel|centre|nuts)(?:_\d+)?$|^mesh_rim_/i.test(o.name)) {
          stockWheelFaceParts.push(o);
        }
      });
      const stockFace = new THREE.Group();
      stockFace.name = 'stock_wheel_face';
      spinPivot.add(stockFace);
      for (const part of stockWheelFaceParts) stockFace.attach(part);
      const wheelKey = `${isFront ? 'F' : 'R'}${side < 0 ? 'L' : 'R'}`;
      this.batchStaticBodyMeshes(stockFace, undefined, `${modelFile}:wheelFace:${wheelKey}`);
      this.batchStaticBodyMeshes(spinPivot, [stockFace], `${modelFile}:wheelSpin:${wheelKey}`);
      const fit = measureWheelFit(camberPivot, side, this.tireMat, this.brakeDiscMat, caliperGroup);

      const customRimSlot = new THREE.Group();
      customRimSlot.name = 'custom_rim_slot';
      spinPivot.add(customRimSlot);

      this.wheelRigs.push({
        isFront,
        side,
        baseCenter: localCenter.clone(),
        fit,
        steerPivot,
        camberPivot,
        spinPivot,
        stockWheelFaceParts: stockFace.children as THREE.Mesh[],
        customRimSlot,
        customRimHandle: null,
      });

      this.wheelSpinNodes.push(spinPivot);
      if (isFront) {
        if (side < 0) this.frontLeftPivot = steerPivot;
        else this.frontRightPivot = steerPivot;
      }
    }
  }

  /** Build a symmetric bumper-contour-following indexed carbon front lip (28 lateral segments). */
  private static buildContouredSplitterGeometry(
    contour: readonly (readonly [number, number])[],
    yBottom = 0.13,
    thickness = 0.04,
    segments = 28
  ): THREE.BufferGeometry {
    const maxX = contour[contour.length - 1][0];
    const sampleFrontZ = (absX: number): number => {
      if (absX <= contour[0][0]) return contour[0][1];
      for (let i = 1; i < contour.length; i++) {
        const [x1, z1] = contour[i];
        if (absX <= x1 || i === contour.length - 1) {
          const [x0, z0] = contour[i - 1];
          const t = x1 > x0 ? Math.max(0, Math.min(1, (absX - x0) / (x1 - x0))) : 0;
          return z0 + (z1 - z0) * t;
        }
      }
      return contour[contour.length - 1][1];
    };

    const yTop = yBottom + thickness;
    const cols = segments + 1;
    // 4 vertices per lateral station: 0=frontBottom, 1=frontTop, 2=backTop, 3=backBottom
    const positions = new Float32Array(cols * 4 * 3);
    const indices: number[] = [];

    for (let i = 0; i < cols; i++) {
      const u = i / segments;
      const x = -maxX + u * (maxX * 2);
      const absX = Math.abs(x);
      const zFront = sampleFrontZ(absX);
      const tipFrac = Math.min(1, absX / Math.max(0.01, maxX));
      // Taper lip chord smoothly toward outer fender arch while anchoring securely beneath the undertray
      const chord = 0.34 - 0.18 * tipFrac * tipFrac;
      const zBack = Math.min(-2.02, zFront + chord);
      const base = i * 12;
      // 0: frontBottom
      positions[base + 0] = x;
      positions[base + 1] = yBottom;
      positions[base + 2] = zFront;
      // 1: frontTop (subtle 12mm chamfered nose)
      positions[base + 3] = x;
      positions[base + 4] = yTop;
      positions[base + 5] = zFront + 0.012;
      // 2: backTop
      positions[base + 6] = x;
      positions[base + 7] = yTop;
      positions[base + 8] = zBack;
      // 3: backBottom
      positions[base + 9] = x;
      positions[base + 10] = yBottom;
      positions[base + 11] = zBack;

      if (i < segments) {
        const a = i * 4;
        const b = (i + 1) * 4;
        // Top face (1 -> 2)
        indices.push(a + 1, a + 2, b + 1, b + 1, a + 2, b + 2);
        // Bottom face (0 -> 3)
        indices.push(a + 0, b + 0, a + 3, b + 0, b + 3, a + 3);
        // Front beveled lip (0 -> 1)
        indices.push(a + 0, a + 1, b + 0, b + 0, a + 1, b + 1);
        // Back face (2 -> 3)
        indices.push(a + 2, a + 3, b + 2, b + 2, a + 3, b + 3);
      }
    }
    // Left (-X) & right (+X) closed end caps
    indices.push(0, 3, 1, 1, 3, 2);
    const last = segments * 4;
    indices.push(last + 0, last + 1, last + 3, last + 1, last + 2, last + 3);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  /** Fixed model-specific aero (front canards, carbon skirts/splitter/diffuser), isolated from spoilerSlot */
  private buildFixedAeroKit(): void {
    const style = this.spec.bodyStyle;
    const { aero } = this.profile;

    if (style === 'katana') {
      const canardGeo = new THREE.BoxGeometry(0.22, 0.028, 0.34);
      const cL = new THREE.Mesh(canardGeo, this.carbonMat);
      cL.position.set(-0.98, 0.34, -2.18);
      cL.rotation.z = 0.26;
      const cR = new THREE.Mesh(canardGeo, this.carbonMat);
      cR.position.set(0.98, 0.34, -2.18);
      cR.rotation.z = -0.26;
      this.fixedAeroSlot.add(cL, cR);
      this.disposables.push(canardGeo);
    }

    if (aero.addAeroSkirts) {
      const skirtGeo = new THREE.BoxGeometry(0.11, 0.048, aero.skirtLen);
      const skirtL = new THREE.Mesh(skirtGeo, this.carbonMat);
      skirtL.position.set(-aero.skirtX, 0.16, 0.12);
      const skirtR = new THREE.Mesh(skirtGeo, this.carbonMat);
      skirtR.position.set(aero.skirtX, 0.16, 0.12);

      const splitGeo = aero.splitterContour
        ? CarModel.buildContouredSplitterGeometry(aero.splitterContour, 0.13, 0.04, 28)
        : new THREE.BoxGeometry(aero.splitterW, 0.04, 0.36);
      const splitter = new THREE.Mesh(splitGeo, this.carbonMat);
      if (!aero.splitterContour) {
        splitter.position.set(0, 0.15, aero.splitterZ);
      }

      const strakeGeo = new THREE.BoxGeometry(0.032, 0.17, 0.34);
      for (const sx of [-0.6, -0.22, 0.22, 0.6]) {
        const strake = new THREE.Mesh(strakeGeo, this.carbonMat);
        strake.position.set(sx, 0.2, aero.diffuserZ);
        this.fixedAeroSlot.add(strake);
      }

      this.fixedAeroSlot.add(skirtL, skirtR, splitter);
      this.disposables.push(skirtGeo, splitGeo, strakeGeo);
    }

    this.batchStaticBodyMeshes(this.fixedAeroSlot, undefined, `${this.spec.modelFile}:fixedAero`);
  }

  private disposeThrusters(): void {
    this.exhaust?.dispose();
    this.nitroFlameGroup.clear();
    for (const mesh of this.flameCones) {
      mesh.dispose();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.flameCones.length = this.flameInnerMats.length = this.flameOuterMats.length = 0;
  }

  public setExhaustStyle(style: ExhaustStyleId): void {
    if (this.disposed || this.exhaust?.style === style) return;
    this.disposeThrusters();
    this.exhaust = buildExhaustPart(this.profile, style);
    this.exhaustSlot.add(this.exhaust.group);
    for (const inner of [false,true]) {
      const length = inner ? 1.18 : 1.85;
      const geometry = new THREE.ConeGeometry(inner ? .08 : .15, length, inner ? 8 : 10, 1, true);
      geometry.rotateX(Math.PI / 2).translate(0,0,length / 2);
      const mat = new THREE.MeshBasicMaterial({
        color: inner ? 0xffedbb : 0xff8c2b, transparent: true, opacity: inner ? .95 : .84,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
        forceSinglePass: true, toneMapped: false,
      });
      (inner ? this.flameInnerMats : this.flameOuterMats).push(mat);
      const batch = new THREE.InstancedMesh(geometry, mat, this.exhaust.nozzles.length);
      batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      batch.frustumCulled = false;
      this.flameCones.push(batch);
      this.nitroFlameGroup.add(batch);
    }
    this.scaleThrusters(1,1);
    this.nitroFlameGroup.visible = false;
    this.nitroPointLight.position.set(0, .55, this.exhaust.nozzles[0].pos[2] + .7);
  }

  private scaleThrusters(radius: number, length: number): void {
    const { cone } = this;
    const { nozzles } = this.exhaust;
    for (let i = 0; i < nozzles.length; i++) {
      const nozzle = nozzles[i];
      const r = radius * nozzle.radiusScale;
      cone.position.fromArray(nozzle.pos);
      cone.rotation.y = nozzle.yawRad;
      cone.scale.set(r, r, length * nozzle.lenScale);
      cone.updateMatrix();
      this.flameCones[0].setMatrixAt(i, cone.matrix);
      this.flameCones[1].setMatrixAt(i, cone.matrix);
    }
    this.flameCones[0].instanceMatrix.needsUpdate = this.flameCones[1].instanceMatrix.needsUpdate = true;
  }

  private mountNitroLight(): void {
    // Keep PointLight permanently visible (intensity = 0 when idle) so Three.js NEVER mutates
    // NUM_POINT_LIGHTS and triggers a synchronous full-scene PBR shader recompile mid-race!
    this.nitroPointLight.visible = true;
    this.nitroPointLight.intensity = 0;
    if (this.isPlayer && !isMobileDevice()) {
      this.chassis.add(this.nitroPointLight);
    }
  }

  private buildQuickFallbackShell(): void {
    const geo = new THREE.BoxGeometry(2.05, 0.72, 4.65);
    const mesh = new THREE.Mesh(geo, this.paintMat);
    mesh.position.set(0, 0.62, 0.1);
    this.bodySlot.add(mesh);
    this.configurePlayerShadows(mesh);
    this.fallbackShellGeo = geo;
  }

  public updateVisuals(params: {
    dt: number;
    speed: number;
    steerVisual: number;
    visualSlipAngle: number;
    bodyRoll: number;
    bodyPitch: number;
    suspensionY: number;
    isBraking: boolean;
    isDrifting: boolean;
    boostIntensity: number;
    isSuperNitro: boolean;
    overdriveStage?: 0 | 1 | 2;
    isAirborne?: boolean;
  }): void {
    const {
      dt,
      speed,
      steerVisual,
      visualSlipAngle,
      bodyRoll,
      bodyPitch,
      suspensionY,
      isBraking,
      isDrifting,
      boostIntensity,
      isSuperNitro,
      overdriveStage = 0,
      isAirborne = false,
    } = params;

    const wheelDelta = (speed / 0.4) * dt;
    for (const w of this.wheelSpinNodes) {
      w.rotation.x -= wheelDelta;
    }

    const wheelSteerRad = -steerVisual * 0.44 + visualSlipAngle * 0.64;
    if (this.frontLeftPivot) this.frontLeftPivot.rotation.y = wheelSteerRad;
    if (this.frontRightPivot) this.frontRightPivot.rotation.y = wheelSteerRad;
    this.sidewalls?.sync();

    if (this.steeringWheelNode) {
      this.steeringWheelNode.rotation.y = wheelSteerRad * 1.6;
    }

    this.driftYawPivot.rotation.y = -visualSlipAngle;
    // Authentic GT3/supercar stiff coilover + anti-roll visual envelope:
    // Soft-limit visual roll (~±2.1°) and pitch (-1.6° dive / +1.15° squat) so extreme high-speed
    // drift slip angles never tilt the body like an SUV or force anti-clip lift to detach the chassis from the wheels.
    const visualRoll = 0.036 * Math.tanh(bodyRoll / 0.065);
    const visualPitch =
      bodyPitch < 0
        ? -0.028 * Math.tanh(-bodyPitch / 0.045)
        : 0.020 * Math.tanh(bodyPitch / 0.035);
    this.chassis.rotation.z = visualRoll;
    this.chassis.rotation.x = visualPitch;
    // Lower support of a conservative sill box after XYZ roll then pitch, in road space.
    // Guard the rear strakes separately: their bottom is lower than the front splitter.
    const aero = this.profile.aero;
    const front = visualPitch < 0;
    const reach = front ? -aero.splitterZ + 0.19 : aero.diffuserZ + 0.18;
    const floor = this.fixedAeroSlot.visible && aero.addAeroSkirts ? (front ? 0.13 : 0.115) : 0.134;
    const sinPitch = Math.sin(visualPitch), cosPitch = Math.cos(visualPitch);
    const yScale = Math.cos(visualRoll) * cosPitch;
    const rollDrop = 1.24 * Math.abs(Math.sin(visualRoll)) * cosPitch;
    let lowY = floor * yScale - rollDrop - reach * Math.abs(sinPitch);
    const hull = this.profile.floorSupports;
    if (hull) for (let i = 0; i < hull.length; i++) {
      lowY = Math.min(lowY, hull[i][0] * yScale - rollDrop - hull[i][1] * sinPitch);
    }
    // Keep relative chassis-to-wheel suspension travel within realistic supercar travel (-3.5 cm bump / +2.6 cm rebound).
    // When airborne with large positive suspensionY (e.g. Lab airborne pose), lift driftYawPivot (chassis + wheels together)
    // so wheels droop realistically (~3.2 cm) rather than separating 24 cm below the chassis.
    const airPivotY = isAirborne && suspensionY > 0.032 ? suspensionY - 0.032 : 0;
    this.driftYawPivot.position.y = airPivotY;
    const clampedSuspY = isAirborne
      ? Math.max(-0.035, Math.min(0.032, suspensionY - airPivotY))
      : Math.max(-0.035, Math.min(0.026, suspensionY * 0.35));
    this.chassis.position.y = Math.max(clampedSuspY + this.stanceDropY, 0.006 - lowY);

    // Subtle breathing pulse on underglow & automatic airborne fade-out for ground halo
    if (this.underglowRgb !== null && this.underglowGroundMat && this.underglowGroundMesh) {
      this.underglowPhase += dt * 3.2;
      const pulse = 0.88 + Math.sin(this.underglowPhase) * 0.12;
      const airFade = isAirborne ? 0.08 : 1.0;
      this.underglowGroundMesh.visible = !this.lowQualityMode && airFade > 0.1;
      this.underglowGroundMat.opacity = 0.72 * pulse * airFade;
    }

    // Active Aero DRS Rear Wing (flattens during Overdrive, tilts up as air-brake under braking)
    if (this.rearWingBlade) {
      const targetWingX =
        overdriveStage >= 2
          ? -0.09
          : overdriveStage === 1
            ? -0.04
            : isBraking && speed > 30
              ? this.wingBaseAngle + 0.22
              : this.wingBaseAngle;
      this.rearWingBlade.rotation.x += (targetWingX - this.rearWingBlade.rotation.x) * Math.min(1, dt * 10);
    }
    if (this.rearWingFlap) {
      const targetFlapX = overdriveStage >= 1 ? 0.0 : isBraking && speed > 30 ? 0.42 : 0.2;
      this.rearWingFlap.rotation.x += (targetFlapX - this.rearWingFlap.rotation.x) * Math.min(1, dt * 10);
    }

    // Smooth heavy-braking taillight & ground red-bounce surge (55 ms attack / 140 ms release, airborne fade)
    const speedBrake = Math.max(0, Math.min(1, (speed - 12) / 45));
    const diveBrake = bodyPitch < 0 ? Math.max(0, Math.min(1, -bodyPitch / 0.035)) : 0;
    const heavyBrakeTarget = isBraking ? Math.max(0.22, Math.min(1, speedBrake * 0.72 + diveBrake * 0.45)) : 0;
    const brakeTau = heavyBrakeTarget > this.heavyBrakeBlend ? 0.055 : 0.14;
    this.heavyBrakeBlend += (heavyBrakeTarget - this.heavyBrakeBlend) * (1 - Math.exp(-Math.max(0, dt) / brakeTau));
    const heavy = this.heavyBrakeBlend;
    const bounceAirFade = isAirborne ? 0.12 : 1.0;

    this.brakeLightMat.emissiveIntensity = isBraking
      ? 3.2 + 0.95 * heavy
      : isDrifting
        ? Math.max(1.95, 1.0 + 2.2 * heavy)
        : 1.0 + 2.2 * heavy;
    const daylightIdle = this.daylight && !isBraking && !isDrifting;
    const idleBounce = daylightIdle ? .025 : .09;
    const baseBounceOpacity = isBraking ? 0.28 + 0.08 * heavy : isDrifting ? Math.max(0.18, 0.09 + 0.22 * heavy) : idleBounce + 0.22 * heavy;
    this.rearBounceMat.opacity = baseBounceOpacity * bounceAirFade;
    const extraBounceLen = 2.0 * heavy; // 4.4 m -> 6.4 m under heavy braking
    this.rearBounceMesh.scale.set(1, 1, (4.4 + extraBounceLen) / 4.4);
    this.rearBounceMesh.position.z = this.rearBounceBaseZ + extraBounceLen * 0.5;
    this.tailHaloStrength = isBraking
      ? 0.72 + 0.06 * heavy
      : isDrifting
        ? Math.max(0.48, 0.28 + 0.44 * heavy)
        : (daylightIdle ? .10 : .28) + 0.44 * heavy;
    this.tailHaloMat.opacity = this.tailHaloR.material.opacity = this.tailHaloStrength;
    const haloScaleX = isBraking ? 1.38 + 0.12 * heavy : isDrifting ? 1.06 : daylightIdle ? .62 : .84;
    const haloScaleY = isBraking ? 0.92 + 0.06 * heavy : isDrifting ? 0.7 : daylightIdle ? .38 : .56;
    this.tailHaloL.scale.set(haloScaleX, haloScaleY, 1);
    this.tailHaloR.scale.set(haloScaleX, haloScaleY, 1);

    const targetHeat = isBraking && speed > 18 ? 1.8 : isDrifting ? 0.55 : 0;
    this.brakeHeat += (targetHeat - this.brakeHeat) * Math.min(1, dt * (targetHeat > this.brakeHeat ? 5.5 : 2.2));
    this.brakeDiscMat.emissiveIntensity = this.brakeHeat;

    if (this.backfireTimer > 0) {
      this.backfireTimer = Math.max(0, this.backfireTimer - dt);
    }
    const effectiveBoost = Math.max(boostIntensity, this.backfireTimer > 0 ? 0.62 : 0);

    if (effectiveBoost > 0.05) {
      this.flamePhase += dt * 46;
      this.nitroFlameGroup.visible = true;
      const flicker = 0.85 + Math.sin(this.flamePhase) * 0.22 + Math.cos(this.flamePhase * 1.7) * 0.1;
      const vfx = getCarSignature(this.spec).vfx;
      const [radMul, lenMul] = vfx.flameScale;
      const isPopOnly = boostIntensity <= 0.05 && this.backfireTimer > 0;
      const lenScale = (0.5 + effectiveBoost * 1.1) * flicker * lenMul * (isPopOnly ? 0.68 : 1.0);
      const radScale = (0.72 + effectiveBoost * 0.3) * radMul;

      const outerHex =
        this.customFlameHex !== null
          ? this.customFlameHex
          : isSuperNitro
            ? vfx.superOuter
            : isPopOnly
              ? vfx.backfireHex
              : vfx.flameOuter;

      if (this.customFlameHex !== null) {
        // Keep custom flame colors deeply saturated under ACES + Bloom so emerald/crimson/violet/gold
        // match the swatch accurately instead of clipping to pure white!
        this._flameCoreColor.setHex(outerHex).lerp(CarModel._FLAME_WHITE, 0.28).multiplyScalar(1.22);
        for (const m of this.flameOuterMats) {
          m.color.setHex(outerHex).multiplyScalar(1.12);
        }
        for (const m of this.flameInnerMats) {
          m.color.copy(this._flameCoreColor);
        }
      } else {
        const innerHex = isSuperNitro ? vfx.superInner : vfx.flameInner;
        for (const m of this.flameOuterMats) {
          m.color.setHex(outerHex).multiplyScalar(1.26);
        }
        for (const m of this.flameInnerMats) {
          m.color.setHex(innerHex).multiplyScalar(1.36);
        }
      }
      this.scaleThrusters(radScale, lenScale);

      this.nitroPointLight.color.setHex(outerHex);
      this.nitroPointLight.intensity = 2.4 * effectiveBoost * flicker;
    } else {
      this.nitroFlameGroup.visible = false;
      this.nitroPointLight.intensity = 0;
    }
  }

  public getRearWheelWorldPositions(outLeft: THREE.Vector3, outRight: THREE.Vector3): void {
    this.driftYawPivot.updateWorldMatrix(true, false);
    outLeft.copy(this.rearLeftContact).applyMatrix4(this.driftYawPivot.matrixWorld);
    outRight.copy(this.rearRightContact).applyMatrix4(this.driftYawPivot.matrixWorld);
  }

  public getExhaustWorldPositions(outLeft: THREE.Vector3, outRight: THREE.Vector3): void {
    this.chassis.updateWorldMatrix(true, false);
    const ports = this.exhaust.nozzles;
    outLeft.fromArray(ports[0].pos).applyMatrix4(this.chassis.matrixWorld);
    outRight.fromArray(ports[ports.length - 1].pos).applyMatrix4(this.chassis.matrixWorld);
  }

  public getExhaustNozzlesWorld(out: { pos: THREE.Vector3; dir: THREE.Vector3 }[]): number {
    this.chassis.updateWorldMatrix(true, false);
    const { nozzles } = this.exhaust;
    for (let i = 0; i < nozzles.length; i++) {
      const port = nozzles[i];
      const target = out[i] ??= { pos: new THREE.Vector3(), dir: new THREE.Vector3() };
      target.pos.fromArray(port.pos).applyMatrix4(this.chassis.matrixWorld);
      target.dir.set(Math.sin(port.yawRad), 0, Math.cos(port.yawRad)).transformDirection(this.chassis.matrixWorld);
    }
    return nozzles.length;
  }

  public getHoodCameraPos(out: THREE.Vector3): THREE.Vector3 {
    this.chassis.updateWorldMatrix(true, false);
    return out.copy(this.hoodCamLocal).applyMatrix4(this.chassis.matrixWorld);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.disposeThrusters();
    if (this.activeSpoilerHandle) {
      this.activeSpoilerHandle.dispose();
      this.activeSpoilerHandle = null;
    }
    if (this.activeBodyKitHandle) {
      this.activeBodyKitHandle.dispose();
      this.activeBodyKitHandle = null;
    }
    for (const rig of this.wheelRigs) {
      rig.customRimHandle?.dispose();
    }
    this.sidewalls?.dispose();
    this.sidewalls = null;
    this.wheelRigs = [];
    if (this.fallbackShellGeo) {
      this.fallbackShellGeo.dispose();
      this.fallbackShellGeo = null;
    }
    this.disposables.forEach((d) => d.dispose());
    this.disposables.length = 0;
  }
}
