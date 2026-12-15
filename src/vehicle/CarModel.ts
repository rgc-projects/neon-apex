import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { getCarSignature } from '../config/carSignatures';
import { CosmeticPack } from '../progression/CosmeticManager';
import {
  PaintFinish,
  SpoilerId,
  VehicleVisualLoadout,
} from '../progression/VehicleVisualLoadout';
import { isMobileDevice, settingsManager } from '../settings/SettingsManager';
import { CarSpec } from '../types';
import {
  getModelMountProfile,
  ModelMountProfile,
  WheelMountDescriptor,
} from './ModelMountProfiles';
import { sharedPartPool } from './SharedPartPool';
import { buildSpoilerPart, PartHandle } from './SpoilerBuilder';
import { supercarAssets } from './SupercarLoader';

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
  private readonly spoilerSlot = new THREE.Group();

  private frontLeftPivot: THREE.Object3D | null = null;
  private frontRightPivot: THREE.Object3D | null = null;
  private wheelSpinNodes: THREE.Object3D[] = [];
  declare private readonly wheelMounts: WheelMountDescriptor[];
  private steeringWheelNode: THREE.Object3D | null = null;
  private rearWingBlade: THREE.Object3D | null = null;
  private rearWingFlap: THREE.Object3D | null = null;
  private wingBaseAngle = 0.07;
  private activeSpoilerHandle: PartHandle | null = null;
  private activeSpoilerId: SpoilerId = 'stock';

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
  private readonly brakeLightMat: THREE.MeshStandardMaterial;
  private readonly rearBounceMat: THREE.MeshBasicMaterial;
  private readonly tailHaloMat: THREE.SpriteMaterial;
  private readonly tailHaloL: THREE.Sprite;
  private readonly tailHaloR: THREE.Sprite;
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
  private readonly flameCones: THREE.Mesh[] = [];
  private readonly nitroPointLight: THREE.PointLight;

  // Local anchor positions (refined dynamically once wheel centers are detached)
  private readonly rearLeftContact = new THREE.Vector3(-0.96, 0.06, 1.56);
  private readonly rearRightContact = new THREE.Vector3(0.96, 0.06, 1.56);
  private readonly exhaustLeftLocal = new THREE.Vector3(-0.36, 0.34, 2.46);
  private readonly exhaustRightLocal = new THREE.Vector3(0.36, 0.34, 2.46);
  private readonly hoodCamLocal = new THREE.Vector3(0, 1.18, -0.35);

  private readonly disposables: (THREE.BufferGeometry | THREE.Material)[] = [];
  private readonly defaultRimHex: number;
  private readonly defaultCaliperHex: number;
  private flamePhase = Math.random() * 10;
  private underglowPhase = Math.random() * 6;
  private brakeHeat = 0;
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

  /** Applies a full per-car Visual Loadout cleanly with zero GLB reload and strict spoiler disposal */
  public applyVisualLoadout(loadout: VehicleVisualLoadout, pack: CosmeticPack): void {
    if (this.disposed) return;
    this.paintMat.color.setHex(pack.primaryColor ?? this.spec.primaryColor);
    this.secondaryPaintMat.color.setHex(pack.secondaryColor ?? this.spec.secondaryColor);
    this.setPaintFinish(loadout.finish);
    this.setRimColor(loadout.rimRgb);
    this.setCaliperColor(loadout.caliperRgb);
    this.setUnderglow(loadout.underglowRgb);
    this.customFlameHex = loadout.flameRgb ?? pack.neonColor ?? null;
    this.customSmokeHex = loadout.smokeRgb;
    this.setSpoiler(loadout.spoiler);
  }

  public setPaintFinish(finish: PaintFinish): void {
    const apply = (mat: THREE.MeshStandardMaterial, isSecondary: boolean): void => {
      const phys = mat as THREE.MeshPhysicalMaterial;
      const hasClearcoat = 'clearcoat' in phys;
      if (finish === 'matte') {
        mat.metalness = isSecondary ? 0.24 : 0.28;
        mat.roughness = isSecondary ? 0.68 : 0.64;
        mat.envMapIntensity = 0.72;
        if (hasClearcoat) {
          phys.clearcoat = 0.0;
          phys.clearcoatRoughness = 0.65;
        }
      } else if (finish === 'satin') {
        mat.metalness = isSecondary ? 0.56 : 0.62;
        mat.roughness = isSecondary ? 0.38 : 0.34;
        mat.envMapIntensity = 1.25;
        if (hasClearcoat) {
          phys.clearcoat = 0.35;
          phys.clearcoatRoughness = 0.28;
        }
      } else if (finish === 'metallic') {
        mat.metalness = isSecondary ? 0.92 : 0.96;
        mat.roughness = isSecondary ? 0.14 : 0.11;
        mat.envMapIntensity = 2.15;
        if (hasClearcoat) {
          phys.clearcoat = 1.0;
          phys.clearcoatRoughness = 0.03;
        }
      } else {
        // Factory stock clearcoat
        mat.metalness = isSecondary ? 0.78 : 0.84;
        mat.roughness = isSecondary ? 0.19 : 0.15;
        mat.envMapIntensity = isSecondary ? 1.6 : 1.85;
        if (hasClearcoat) {
          phys.clearcoat = isSecondary ? 0.9 : 1.0;
          phys.clearcoatRoughness = isSecondary ? 0.08 : 0.04;
        }
      }
      mat.needsUpdate = true;
    };
    apply(this.paintMat, false);
    apply(this.secondaryPaintMat, true);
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
    if (!this.underglowGroundMesh || !this.underglowStripMesh) return;
    if (rgb === null) {
      this.underglowGroundMesh.visible = false;
      this.underglowStripMesh.visible = false;
      return;
    }
    this.underglowGroundMat?.color.setHex(rgb);
    this.underglowStripMat?.color.setHex(rgb).multiplyScalar(1.55);
    this.underglowStripMesh.visible = true;
    this.underglowGroundMesh.visible = !this.lowQualityMode;
  }

  public setLowQualityMode(low: boolean): void {
    this.lowQualityMode = low;
    if (this.underglowGroundMesh) {
      this.underglowGroundMesh.visible = this.underglowRgb !== null && !low;
    }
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
    });
    this.activeSpoilerHandle = handle;
    this.activeSpoilerId = spoilerId;
    this.rearWingBlade = handle.wingBlade;
    this.rearWingFlap = handle.wingFlap;
    this.wingBaseAngle = handle.wingBaseAngle;
    this.spoilerSlot.add(handle.group);
  }

  declare readonly inspection: Readonly<{
    wheelMounts: readonly WheelMountDescriptor[];
    wheels: THREE.Group;
    spoiler: THREE.Group;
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
    this.exhaustLeftLocal.set(-0.36, this.profile.exhaust.y, this.profile.exhaust.z + 0.06);
    this.exhaustRightLocal.set(0.36, this.profile.exhaust.y, this.profile.exhaust.z + 0.06);
    this.defaultRimHex = spec.modelFile === 'eclipse-concept.glb' ? 0x5c6675 : 0xcfd6df;
    this.defaultCaliperHex = overrideAccent ?? spec.neonColor;
    this.lowQualityMode = settingsManager.settings.graphics.qualityPreset === 'low';

    this.root.add(this.driftYawPivot);
    this.driftYawPivot.add(this.chassis);
    this.driftYawPivot.add(this.wheelContainer);
    this.chassis.add(this.bodySlot, this.fixedAeroSlot, this.spoilerSlot);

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
          metalness: 0.86,
          roughness: 0.14,
          envMapIntensity: 1.85,
        })
      : new THREE.MeshPhysicalMaterial({
          color: bodyHex,
          metalness: 0.82,
          roughness: 0.15,
          clearcoat: 1.0,
          clearcoatRoughness: 0.04,
          envMapIntensity: 1.85,
        });

    // Secondary Accent Trim Paint
    this.secondaryPaintMat = mobileGpu
      ? new THREE.MeshStandardMaterial({
          color: spec.secondaryColor,
          metalness: 0.8,
          roughness: 0.18,
          envMapIntensity: 1.6,
        })
      : new THREE.MeshPhysicalMaterial({
          color: spec.secondaryColor,
          metalness: 0.78,
          roughness: 0.2,
          clearcoat: 0.9,
          clearcoatRoughness: 0.08,
          envMapIntensity: 1.6,
        });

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
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.tailHaloL = new THREE.Sprite(this.tailHaloMat);
    this.tailHaloR = new THREE.Sprite(this.tailHaloMat);
    const tl = this.profile.taillights;
    this.tailHaloL.position.set(-tl.x, tl.y, tl.z);
    this.tailHaloR.position.set(tl.x, tl.y, tl.z);
    this.tailHaloL.scale.set(0.86, 0.58, 1);
    this.tailHaloR.scale.set(0.86, 0.58, 1);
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
      this.brakeLightMat,
      this.rearBounceMat,
      this.tailHaloMat,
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
    rearBounce.position.set(0, 0.07, this.profile.exhaust.z + 0.65);
    this.chassis.add(rearBounce);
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
      const beamL = new THREE.Mesh(beamGeo, beamMat);
      beamL.position.set(-0.82, 0.09, -11.2);
      const beamR = new THREE.Mesh(beamGeo, beamMat);
      beamR.position.set(0.82, 0.09, -11.2);
      this.chassis.add(beamL, beamR);
      this.disposables.push(beamGeo, beamMat);

      this.buildUnderglow();
    }

    // Build Fixed Carbon Aero + Initial Swappable Spoiler + Afterburner Exhaust Thrusters
    this.buildFixedAeroKit();
    this.setSpoiler('stock');
    this.nitroPointLight = new THREE.PointLight(0xff9a3c, 0, 15, 1.6);
    this.buildNitroThrusters();

    if (import.meta.env.DEV) {
      this.wheelMounts = [];
      this.inspection = {
        wheelMounts: this.wheelMounts, wheels: this.wheelContainer, spoiler: this.spoilerSlot,
        solids: [this.bodySlot, this.fixedAeroSlot, this.spoilerSlot, this.wheelContainer],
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

    const sideLen = ug.stripHalfZ * 2;
    const frontLen = ug.stripHalfX * 1.65;
    const sL = new THREE.BoxGeometry(0.036, 0.028, sideLen);
    sL.translate(-ug.stripHalfX, ug.stripY, 0.04);
    const sR = new THREE.BoxGeometry(0.036, 0.028, sideLen);
    sR.translate(ug.stripHalfX, ug.stripY, 0.04);
    const sF = new THREE.BoxGeometry(frontLen, 0.028, 0.036);
    sF.translate(0, ug.stripY, -ug.stripHalfZ - 0.12);
    const sB = new THREE.BoxGeometry(frontLen, 0.028, 0.036);
    sB.translate(0, ug.stripY, ug.stripHalfZ + 0.16);
    const mergedStrip = mergeGeometries([sL, sR, sF, sB], false);
    sL.dispose();
    sR.dispose();
    sF.dispose();
    sB.dispose();

    this.underglowStripMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0x00f2ff).multiplyScalar(1.55),
      toneMapped: false,
    });
    if (mergedStrip) {
      this.underglowStripMesh = new THREE.Mesh(mergedStrip, this.underglowStripMat);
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

      if (obj instanceof THREE.Mesh) {
        this.applyMeshMaterial(obj, modelFile);
      }
    });

    localRoot.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(clone);
    if (!bounds.isEmpty()) {
      const centerX = (bounds.min.x + bounds.max.x) * 0.5;
      const centerZ = (bounds.min.z + bounds.max.z) * 0.5;
      wrapper.position.set(-centerX, -bounds.min.y, this.profile.centerZOffset - centerZ);
      localRoot.updateMatrixWorld(true);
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
    this.batchStaticBodyMeshes(wrapper, preservedNodes);

    this.bodySlot.add(wrapper);
    const pivots = [...localWheelsGroup.children];
    for (const p of pivots) {
      this.wheelContainer.add(p);
    }
  }

  private batchStaticBodyMeshes(wrapper: THREE.Group, extraProtected?: (THREE.Object3D | null)[]): void {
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

    const relMatrix = new THREE.Matrix4();

    for (const [mat, entry] of groups.entries()) {
      if (entry.meshes.length < 2) continue;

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

      for (const m of entry.meshes) {
        const src = m.geometry;
        const g = src.index ? src.toNonIndexed() : src.clone();
        relMatrix.multiplyMatrices(invWrapper, m.matrixWorld);
        g.applyMatrix4(relMatrix);

        if (relMatrix.determinant() < 0) {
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

      const merged = mergeGeometries(prepared, false);
      prepared.forEach((g) => g.dispose());
      if (!merged) continue;

      const batchedMesh = new THREE.Mesh(merged, mat);
      batchedMesh.name = `batched_${mat.name || 'part'}`;
      wrapper.add(batchedMesh);
      this.disposables.push(merged);

      for (const m of entry.meshes) {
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
        if (matName.includes('turn_signal') || matName.includes('projector') || name === 'leds') return this.headlightMat;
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
        if (matName.includes('mm_lights')) return name.includes('chassis') ? this.headlightMat : this.brakeLightMat;
        if (matName.includes('mm_wheel')) return this.rimMat;
        if (matName.includes('mm_tyre')) return this.tireMat;
        if (matName.includes('mm_rotor')) return this.brakeDiscMat;
        if (matName.includes('mm_chassis') || matName.includes('mm_misc') || matName.includes('mm_badges')) {
          return this.carbonMat;
        }
        return mat;
      }

      if (modelFile === 'katana-m4.glb') {
        if (matName === 'meshesbody151mtl') return this.paintMat;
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
          matName === 'mesheszx1mtl' ||
          matName === 'meshesengine51mtl'
        ) {
          return this.carbonMat;
        }
        return mat;
      }

      if (modelFile === 'valkyrie-aventador.glb') {
        if (name.includes('discrotor')) return this.brakeDiscMat;
        if (matName.includes('mt_body') || matName.includes('mt_mirrorcover')) return this.paintMat;
        if (matName.includes('mt_windscreens') || matName.includes('mt_glass')) return this.glassMat;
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
        if (matName === 'headlight' || matName === 'signallight' || name.includes('headlight')) return this.headlightMat;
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
      caliperGeo = new THREE.BoxGeometry(0.08, 0.16, 0.12);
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
      if (import.meta.env.DEV) {
        const size = box.getSize(new THREE.Vector3());
        const radius = Math.max(0.28, (size.y + size.z) * 0.25);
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

      const spinPivot = new THREE.Group();
      steerPivot.add(spinPivot);
      steerPivot.updateMatrixWorld(true);

      if (hasSeparatedCalipers) {
        const children = [...wheelNode.children];
        for (const ch of children) {
          const cname = ch.name.toLowerCase();
          if (cname.includes('caliper') || cname.includes('brakepad')) {
            steerPivot.attach(ch);
          } else {
            spinPivot.attach(ch);
          }
        }
        wheelNode.removeFromParent();
      } else {
        spinPivot.attach(wheelNode);
        if (discGeo) {
          const disc = new THREE.Mesh(discGeo, this.brakeDiscMat);
          disc.position.set(side * 0.04, 0, 0);
          steerPivot.add(disc);
        }
        if (caliperGeo) {
          const caliper = new THREE.Mesh(caliperGeo, this.caliperMat);
          caliper.position.set(side * 0.06, 0.03, isFront ? 0.14 : -0.14);
          steerPivot.add(caliper);
        }
      }

      this.batchStaticBodyMeshes(spinPivot);

      this.wheelSpinNodes.push(spinPivot);
      if (isFront) {
        if (side < 0) this.frontLeftPivot = steerPivot;
        else this.frontRightPivot = steerPivot;
      }
    }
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

      const splitGeo = new THREE.BoxGeometry(aero.splitterW, 0.04, 0.36);
      const splitter = new THREE.Mesh(splitGeo, this.carbonMat);
      splitter.position.set(0, 0.15, aero.splitterZ);

      const strakeGeo = new THREE.BoxGeometry(0.032, 0.17, 0.34);
      for (const sx of [-0.6, -0.22, 0.22, 0.6]) {
        const strake = new THREE.Mesh(strakeGeo, this.carbonMat);
        strake.position.set(sx, 0.2, aero.diffuserZ);
        this.fixedAeroSlot.add(strake);
      }

      this.fixedAeroSlot.add(skirtL, skirtR, splitter);
      this.disposables.push(skirtGeo, splitGeo, strakeGeo);
    }

    this.batchStaticBodyMeshes(this.fixedAeroSlot);
  }

  private buildNitroThrusters(): void {
    const flameOuterGeo = new THREE.ConeGeometry(0.15, 1.85, 10, 1, true);
    flameOuterGeo.rotateX(Math.PI / 2);
    flameOuterGeo.translate(0, 0, 0.92);
    const flameInnerGeo = new THREE.ConeGeometry(0.08, 1.18, 8, 1, true);
    flameInnerGeo.rotateX(Math.PI / 2);
    flameInnerGeo.translate(0, 0, 0.59);
    this.disposables.push(flameOuterGeo, flameInnerGeo);

    const { y, z, offsets } = this.profile.exhaust;
    for (const ex of offsets) {
      const outerMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(0xff8c2b).multiplyScalar(1.45),
        transparent: true,
        opacity: 0.84,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      });
      const innerMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(0x93d5ff).multiplyScalar(1.65),
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      });
      this.flameOuterMats.push(outerMat);
      this.flameInnerMats.push(innerMat);
      this.disposables.push(outerMat, innerMat);

      const outerCone = new THREE.Mesh(flameOuterGeo, outerMat);
      outerCone.position.set(ex, y, z);
      const innerCone = new THREE.Mesh(flameInnerGeo, innerMat);
      innerCone.position.set(ex, y, z);
      this.nitroFlameGroup.add(outerCone, innerCone);
      this.flameCones.push(outerCone, innerCone);
    }

    this.nitroFlameGroup.visible = false;
    this.chassis.add(this.nitroFlameGroup);

    this.nitroPointLight.position.set(0, 0.55, z + 0.7);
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

    if (this.steeringWheelNode) {
      this.steeringWheelNode.rotation.y = wheelSteerRad * 1.6;
    }

    this.driftYawPivot.rotation.y = -visualSlipAngle;
    this.chassis.rotation.z = bodyRoll;
    this.chassis.rotation.x = bodyPitch;
    this.chassis.position.y = suspensionY;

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

    this.brakeLightMat.emissiveIntensity = isBraking ? 3.2 : isDrifting ? 1.95 : 1.0;
    this.rearBounceMat.opacity = isBraking ? 0.28 : isDrifting ? 0.18 : 0.09;
    this.tailHaloMat.opacity = isBraking ? 0.72 : isDrifting ? 0.48 : 0.28;
    const haloScaleX = isBraking ? 1.38 : isDrifting ? 1.06 : 0.84;
    const haloScaleY = isBraking ? 0.92 : isDrifting ? 0.7 : 0.56;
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
      const innerHex = this.customFlameHex !== null ? 0xffffff : isSuperNitro ? vfx.superInner : vfx.flameInner;

      for (const m of this.flameOuterMats) {
        m.color.setHex(outerHex).multiplyScalar(1.48);
      }
      for (const m of this.flameInnerMats) {
        m.color.setHex(innerHex).multiplyScalar(1.68);
      }
      for (let i = 0; i < this.flameCones.length; i++) {
        this.flameCones[i].scale.set(radScale, radScale, lenScale);
      }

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
    outLeft.copy(this.exhaustLeftLocal).applyMatrix4(this.chassis.matrixWorld);
    outRight.copy(this.exhaustRightLocal).applyMatrix4(this.chassis.matrixWorld);
  }

  public getHoodCameraPos(out: THREE.Vector3): THREE.Vector3 {
    this.chassis.updateWorldMatrix(true, false);
    return out.copy(this.hoodCamLocal).applyMatrix4(this.chassis.matrixWorld);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.activeSpoilerHandle) {
      this.activeSpoilerHandle.dispose();
      this.activeSpoilerHandle = null;
    }
    if (this.fallbackShellGeo) {
      this.fallbackShellGeo.dispose();
      this.fallbackShellGeo = null;
    }
    this.disposables.forEach((d) => d.dispose());
    this.disposables.length = 0;
  }
}
