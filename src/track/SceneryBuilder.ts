import { finishBuild } from './BuildSteps';
import { TriplanarTerrainMaterial } from '../render/terrain/TriplanarTerrainMaterial';
import { EnvironmentKitLoader } from '../render/assets/EnvironmentKitLoader';
import { createManxSurfaceSampler, createManxTerrainModel, createPlaneSampler, forwardT, gorgePlacements, manxPlantings, manxVillage } from './PilotRoadside';
import * as THREE from 'three';
import { getHardwareCapabilities, isMobileDevice, QualityPreset, settingsManager } from '../settings/SettingsManager';
import { createWaveNormal, WaterMaterial } from '../render/world/WaterMaterial';
import { getTrackLighting, isDaytimeTrack } from '../render/lighting/WorldLighting';
import { applyAerialPerspective, AerialPerspectiveConfig } from '../render/world/AerialPerspective';
import { loadWorldTexture, remapGeometryUvBand } from '../render/world/WorldMaterialLibrary';
import { SceneryLOD } from '../render/world/SceneryLOD';
import { buildSpatialInstancedBuckets } from './spatial/InstanceBuckets';
import { TrackSpline } from './TrackSpline';
import { createViaductSupports, GROUND_Y } from './ViaductSupports';
import { createCoasterSupports, HELIX_X, HELIX_Z } from './CoasterSupports';
import {
  createBuildingPBRTextures,
  createConcreteTexture,
  createOceanNormalTexture,
  createRealisticSkyTexture,
} from '../utils/textures';
import { clamp, createSeededRandom, lerp, smoothstep } from '../utils/math';

// Apply only to selected solids, before spatial partitioning. Exclude beacons and glow cards.
function castSunShadow(obj: THREE.Object3D): void {
  if (obj instanceof THREE.Mesh && !obj.material.transparent && !(obj.material instanceof THREE.MeshBasicMaterial)) {
    obj.castShadow = true;
  }
}

function addShadowCasters(group: THREE.Group, ...objects: THREE.Object3D[]): void {
  for (const obj of objects) obj.traverse(castSunShadow);
  group.add(...objects);
}

export interface SceneryBuildResult {
  kitsReady: Promise<void[]>;
  group: THREE.Group;
  update: (dt: number, elapsed: number, camPos: THREE.Vector3) => void;
  setQualityPreset?: (preset: QualityPreset, msaa: boolean) => void;
  dispose: () => void;
}

/**
 * Modern Photorealistic Scenery Builder for all circuits:
 * - city: Multi-tier architectural glass skyscrapers, concrete viaduct piers & Tokyo Bay dark water
 * - bridge: Animated normal-mapped golden-dusk ocean, A-frame concrete/steel cable-stayed towers & harbor skyline
 * - tunnel: Curved concrete arch highway tunnel vault, ceiling linear LEDs & jet ventilation fans
 * - mountain: Real sculpted 3D FBM terrain ridges, 520+ instanced layered pine trees & vermilion Torii gates
 * - island: 11.9km Grand Island multi-biome world (volcanic massif, Pacific ocean, twin suspension bridge towers,
 *           harbor skyline, cedar forest + Torii gates, vaulted mountain tunnel & rotating coastal lighthouse!)
 * - manx: 60.7km Isle of Man TT Snaefell Mountain Course (emerald rolling hills, purple-heather moorland,
 *         Douglas TT Grandstand & Timing Tower, whitewashed Manx cottages, Ballaugh stone bridge, Creg-ny-Baa pub,
 *         broadleaf lowland valleys & wild tree-free Snaefell summit!)
 */
export function buildScenery(spline: TrackSpline, msaa = false): SceneryBuildResult {
  return finishBuild(buildScenerySteps(spline, msaa));
}

export function* buildScenerySteps(spline: TrackSpline, msaa = false, preset = settingsManager.settings.graphics.qualityPreset): Generator<void, SceneryBuildResult> {
  const group = new THREE.Group();
  const disposables: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[] = [];
  const cfg = spline.config;
  const rand = createSeededRandom(cfg.id.length * 9137 + 109);

  // Compute track horizontal center for large-world ocean/sky alignment
  let tMinX = Infinity, tMaxX = -Infinity, tMinZ = Infinity, tMaxZ = -Infinity;
  for (let i = 0; i < spline.sampleCount; i += 4) {
    const p = spline.samples[i].pos;
    if (p.x < tMinX) tMinX = p.x;
    if (p.x > tMaxX) tMaxX = p.x;
    if (p.z < tMinZ) tMinZ = p.z;
    if (p.z > tMaxZ) tMaxZ = p.z;
  }
  const trackCenterX = (tMinX + tMaxX) * 0.5;
  const trackCenterZ = (tMinZ + tMaxZ) * 0.5;

  // 1. Photorealistic Atmospheric Sky Dome (natural clouds, twilight scattering, sunlit daytime & subtle stars)
  const isMegaSea = cfg.theme === 'island' || cfg.theme === 'manx' || cfg.theme === 'fjord';
  const isDaytime = isDaytimeTrack(cfg.theme);
  const isDusk = cfg.theme === 'bridge' || cfg.theme === 'island' || cfg.theme === 'fjord';
  const skyTex = createRealisticSkyTexture(
    cfg.skyTopHex,
    cfg.skyMidHex,
    cfg.skyHorizonHex,
    cfg.sunColorHex,
    isDusk,
    isDaytime
  );
  // Sky dome renders first behind all world geometry (depthWrite/depthTest disabled, centered at camPos),
  // so keeping radius strictly inside the nearest camera.far (1400m) prevents spherical far-plane black-hole clipping!
  const skyRadius = 480;
  const skyGeo = new THREE.SphereGeometry(skyRadius, 48, 28);
  const skyMat = new THREE.MeshBasicMaterial({
    map: skyTex,
    side: THREE.BackSide,
    fog: false,
    depthWrite: false,
    depthTest: false,
  });
  // The procedural sky stays visible until either the panorama or legacy horizon decodes.
  let disposed = false;
  const skyPath = getTrackLighting(cfg.theme).skyPath;
  if (skyPath && typeof window !== 'undefined' && typeof Image !== 'undefined') {
    const mountSky = (loaded: THREE.Texture) => {
      if (disposed) return;
      skyMat.map = loaded;
      water?.setSky(loaded);
      skyMat.needsUpdate = true;
    };
    const loadHorizon = () => {
      if (disposed) return;
      const id = cfg.theme === 'nujiang' ? 'nujiang-horizon' : 'manx-horizon';
      disposables.push(loadWorldTexture(id, { anisotropy: 2, onLoad: mountSky }));
    };
    const panorama = new THREE.TextureLoader().load(skyPath, mountSky, undefined, loadHorizon);
    panorama.colorSpace = THREE.SRGBColorSpace;
    panorama.anisotropy = 2;
    // Inside SphereGeometry, U runs opposite to Three's equirectangular PMREM lookup.
    panorama.repeat.x = -1;
    panorama.offset.x = 1;
    panorama.wrapS = THREE.RepeatWrapping;
    disposables.push(panorama);
  }
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.renderOrder = -10;
  skyDome.frustumCulled = false;
  group.add(skyDome);
  disposables.push(skyTex, skyGeo, skyMat);

  const sceneryLod = new SceneryLOD(preset);
  const kits = new EnvironmentKitLoader(group, sceneryLod, () => !disposed, msaa);
  const fullTerrain = (quality: QualityPreset) =>
    !getHardwareCapabilities().entryMobile && quality !== 'low' && quality !== 'medium';

  // 2. Base Ground / Realistic Shimmering Ocean or Glacial Gorge River Plane
  const lakeNormal = cfg.theme === 'akina' || cfg.theme === 'dune' || cfg.theme === 'sakura'
    ? createOceanNormalTexture() : undefined;
  if (lakeNormal) {
    const repeats = cfg.theme === 'akina' ? 28 : 18;
    lakeNormal.repeat.set(repeats, repeats);
    disposables.push(lakeNormal);
  }

  const groundSpan =
    cfg.theme === 'manx'
      ? 44000
      : cfg.theme === 'akina'
        ? 22000
        : cfg.theme === 'island' || cfg.theme === 'fjord'
          ? 16000
          : 7600;
  const groundGeo = new THREE.PlaneGeometry(groundSpan, groundSpan);
  groundGeo.rotateX(-Math.PI / 2);

  let water: WaterMaterial | undefined;
  let groundMat: THREE.Material;
  if (cfg.theme === 'bridge' || cfg.theme === 'city' || isMegaSea || cfg.theme === 'nujiang' || cfg.theme === 'coaster') {
    const normal = createWaveNormal();
    disposables.push(normal);
    water = new WaterMaterial(cfg.theme, normal, skyTex);
    groundMat = water;
  } else {
    groundMat = new THREE.MeshStandardMaterial({
      color:
        cfg.theme === 'sakura'
          ? 0x3f6e49
          : cfg.theme === 'dune'
            ? 0xd9a354
            : cfg.theme === 'canyon'
              ? 0xc87842
              : cfg.theme === 'mountain' || cfg.theme === 'akina'
                ? 0x0f171e
                : 0x0f1520,
      roughness: cfg.theme === 'canyon' || cfg.theme === 'dune' || cfg.theme === 'sakura' ? 0.94 : 0.92,
      metalness: 0.04,
    });
  }
  const groundPlane = new THREE.Mesh(groundGeo, groundMat);
  groundPlane.position.set(
    isMegaSea || cfg.theme === 'nujiang' || cfg.theme === 'akina' || cfg.theme === 'canyon' || cfg.theme === 'dune' || cfg.theme === 'sakura' || cfg.theme === 'coaster' ? trackCenterX : 0,
    GROUND_Y[cfg.theme],
    isMegaSea || cfg.theme === 'nujiang' || cfg.theme === 'akina' || cfg.theme === 'canyon' || cfg.theme === 'dune' || cfg.theme === 'sakura' || cfg.theme === 'coaster' ? trackCenterZ : 0
  );
  group.add(groundPlane);
  disposables.push(groundGeo, groundMat);

  // 3. Concrete Highway Arch Tunnel Vaults (for tunnel zones!)
  if (cfg.tunnelZones.length > 0) {
    buildRealisticConcreteTunnel(spline, group, disposables);
  }

  // 4. Concrete viaduct piers and bank-aligned crossbeams.
  const manxModel = cfg.theme === 'manx' ? createManxTerrainModel(spline, groundPlane.position.y) : undefined;
  const viaduct = createViaductSupports(spline, () => {
    const map = createConcreteTexture();
    const material = new THREE.MeshStandardMaterial({ map, color: 0x64748b, roughness: 0.84, metalness: 0.1 });
    disposables.push(map, material);
    return material;
  }, manxModel);
  if (viaduct) {
    addShadowCasters(group, viaduct.columns, viaduct.caps);
    disposables.push(viaduct.columns.geometry, viaduct.caps.geometry);
  }

  // All yield points precede kit acquisition and GPU upload. Superseded
  // construction can be dropped without keeping a reference to any kit.
  yield;
  // 5. Theme-Specific Photorealistic World Architecture
  const animatedFans: THREE.Object3D[] = [];
  const animatedBeacons: THREE.Object3D[] = [];
  const animatedAuroras: { mesh: THREE.Mesh; baseY: number; phase: number }[] = [];
  const animatedUpdaters: ((dt: number, elapsed: number) => void)[] = [];

  if (cfg.theme === 'city') {
    buildRealisticCitySkyline(spline, group, disposables, rand, groundPlane.position.y);
  } else if (cfg.theme === 'bridge') {
    buildRealisticSuspensionBridge(spline, group, disposables, rand, groundPlane.position.y);
  } else if (cfg.theme === 'mountain') {
    buildRealisticMountainPass(spline, group, disposables, rand, groundPlane.position.y);
  } else if (cfg.theme === 'island') {
    buildGrandIslandWorld(spline, group, disposables, rand, groundPlane.position.y, animatedBeacons);
  } else if (cfg.theme === 'manx') {
    yield* buildIsleOfManWorld(spline, group, disposables, rand, groundPlane.position.y, sceneryLod, kits, fullTerrain(preset), manxModel);
  } else if (cfg.theme === 'nujiang') {
    yield* buildNujiangGorgeWorld(spline, group, disposables, rand, groundPlane.position.y, animatedUpdaters, sceneryLod, kits, fullTerrain(preset));
  } else if (cfg.theme === 'fjord') {
    buildAuroraFjordWorld(
      spline,
      group,
      disposables,
      rand,
      groundPlane.position.y,
      animatedBeacons,
      animatedAuroras
    );
  } else if (cfg.theme === 'akina') {
    buildSuperAkinaWorld(spline, group, disposables, rand, groundPlane.position.y, lakeNormal!);
  } else if (cfg.theme === 'canyon') {
    buildRedrockCanyonWorld(spline, group, disposables, rand, groundPlane.position.y);
  } else if (cfg.theme === 'dune') {
    buildSolarDuneWorld(spline, group, disposables, rand, groundPlane.position.y, lakeNormal!, animatedBeacons);
  } else if (cfg.theme === 'sakura') {
    buildSakuraCloudlineWorld(spline, group, disposables, rand, groundPlane.position.y, lakeNormal!, animatedUpdaters);
  } else if (cfg.theme === 'coaster') {
    buildApexCoasterWorld(spline, group, disposables, rand, groundPlane.position.y, animatedUpdaters);
  } else {
    buildRealisticSubterraneanCavern(spline, group, disposables, rand, animatedFans);
  }

  // Smart spatial chunk frustum culling: ONLY split triangle-heavy map-wide InstancedMeshes
  // (>= 36K total triangles) into a coarse 3x3 quadrant grid so Three.js skips 60-75% of heavy
  // off-screen forests/rocks behind the camera without exploding Draw Calls on lightweight boxes!
  chunkLargeInstancedMeshes(group);
  // Include terrain, walls and all replacement buckets, excluding unlit sky and effects.
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh && (obj.material instanceof THREE.MeshStandardMaterial ||
        obj.material instanceof THREE.MeshLambertMaterial) && !obj.material.transparent) {
      obj.receiveShadow = true;
    }
  });

  // Off-track mobile optimization: downgrade background buildings/trees/mountains/concrete
  // from heavy per-pixel PBR+PMREM to fast MeshLambertMaterial while keeping Hero Cars & Road 100% full PBR!
  if (isMobileDevice()) {
    optimizeOffTrackSceneryForMobile(group, disposables);
  }

  return {
    group,
    kitsReady: kits.whenReady(),
    setQualityPreset: (preset, msaa) => {
      kits.setMSAA(msaa);
      for (const resource of disposables) {
        if (resource instanceof TriplanarTerrainMaterial) resource.setFullQuality(fullTerrain(preset));
      }
      sceneryLod.setPreset(preset);
    },
    update: (dt: number, elapsed: number, camPos: THREE.Vector3) => {
      skyDome.position.copy(camPos);
      kits.update(elapsed);
      sceneryLod.update(camPos);
      if (water) {
        water.update(elapsed);
      } else if (lakeNormal) {
        lakeNormal.offset.y += dt * 0.045;
        lakeNormal.offset.x = Math.sin(elapsed * 0.25) * 0.08;
      }
      for (const fn of animatedUpdaters) {
        fn(dt, elapsed);
      }
      for (const fan of animatedFans) {
        fan.rotation.z += dt * 7.5;
      }
      for (const beacon of animatedBeacons) {
        beacon.rotation.y += dt * 0.85;
      }
      for (const aur of animatedAuroras) {
        aur.mesh.position.y = aur.baseY + Math.sin(elapsed * 0.45 + aur.phase) * 18;
        const mat = aur.mesh.material as THREE.MeshBasicMaterial;
        mat.opacity = 0.65 + 0.18 * Math.sin(elapsed * 0.85 + aur.phase);
      }
    },
    dispose: () => {
      disposed = true;
      kits.dispose();
      group.traverse((obj) => {
        if (obj instanceof THREE.InstancedMesh) {
          obj.dispose();
        }
      });
      disposables.forEach((d) => d.dispose());
    },
  };
}

/**
 * Splits triangle-heavy map-wide InstancedMeshes (>= 36,000 total triangles) into a coarse
 * 3x3 spatial quadrant grid with tight bounding spheres. Lightweight box-based arrays (e.g.
 * 220 skyscrapers = 2.6K tris) stay as 1 single draw call instead of multiplying draw calls!
 */
function chunkLargeInstancedMeshes(root: THREE.Group): void {
  const candidates: THREE.InstancedMesh[] = [];
  root.traverse((obj) => {
    if (obj instanceof THREE.InstancedMesh && obj.name !== 'manx_loading_trees' && obj.count >= 64) {
      const geo = obj.geometry;
      const triCount = geo.index
        ? geo.index.count / 3
        : (geo.getAttribute('position')?.count ?? 0) / 3;
      if (triCount * obj.count >= 36000) {
        candidates.push(obj);
      } else {
        obj.computeBoundingSphere();
      }
    }
  });

  const mat4 = new THREE.Matrix4();

  for (const inst of candidates) {
    const parent = inst.parent;
    if (!parent) continue;

    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < inst.count; i++) {
      inst.getMatrixAt(i, mat4);
      const x = mat4.elements[12];
      const z = mat4.elements[14];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }

    const span = Math.max(maxX - minX, maxZ - minZ);
    if (span < 900) {
      inst.computeBoundingSphere();
      continue;
    }

    // For mega-maps (Isle of Man / Nujiang / Grand Island), partition into ~700m spatial buckets
    // so Three.js frustum-culls 85-95% of distant trees/rocks/buildings automatically!
    const matrices: THREE.Matrix4[] = [];
    const colors: THREE.Color[] | undefined = inst.instanceColor ? [] : undefined;
    for (let i = 0; i < inst.count; i++) {
      const m = new THREE.Matrix4();
      inst.getMatrixAt(i, m);
      matrices.push(m);
      if (colors) {
        const c = new THREE.Color();
        inst.getColorAt(i, c);
        colors.push(c);
      }
    }
    const cellSize = span > 3000 ? 700 : Math.max(450, Math.ceil(span / 3));
    const bucketed = buildSpatialInstancedBuckets(
      inst.geometry,
      inst.material as THREE.Material,
      matrices,
      {
        cellSize,
        colors,
        boundsPadding: 4.0,
      }
    );
    if (bucketed.bucketCount > 1) {
      for (const chunk of bucketed.meshes) {
        chunk.position.copy(inst.position);
        chunk.quaternion.copy(inst.quaternion);
        chunk.scale.copy(inst.scale);
        chunk.renderOrder = inst.renderOrder;
        chunk.castShadow = inst.castShadow;
        parent.add(chunk);
      }
      parent.remove(inst);
      inst.dispose();
    } else {
      for (const m of bucketed.meshes) {
        m.dispose();
      }
      inst.computeBoundingSphere();
    }
  }
}

/**
 * Industry-standard mobile off-track shader tiering:
 * Converts opaque non-normal-mapped off-track PBR materials (skyscrapers, mountains, trees,
 * concrete piers, tunnel arches, bridge towers/cables) into fast MeshLambertMaterial,
 * cutting mobile fragment GPU load on ~75% of screen pixels while leaving Hero Cars & Road untouched.
 */
function optimizeOffTrackSceneryForMobile(
  group: THREE.Group,
  disposables: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[]
): void {
  const matCache = new Map<THREE.MeshStandardMaterial, THREE.MeshLambertMaterial>();

  const convertMat = (mat: THREE.Material): THREE.Material => {
    if (mat.userData?.preserveShader) return mat;
    if (!(mat instanceof THREE.MeshStandardMaterial)) return mat;
    if (mat.normalMap) {
      // Keep animated ocean water normal-mapped, but disable costly HDR PMREM reflections on flat bay water
      mat.envMapIntensity = Math.min(mat.envMapIntensity, 0.45);
      return mat;
    }
    const existing = matCache.get(mat);
    if (existing) return existing;

    const lambert = new THREE.MeshLambertMaterial({
      color: mat.color.clone(),
      map: mat.map,
      emissive: mat.emissive.clone(),
      emissiveMap: mat.emissiveMap,
      emissiveIntensity: mat.emissiveIntensity,
      vertexColors: mat.vertexColors,
      transparent: mat.transparent,
      opacity: mat.opacity,
      side: mat.side,
      fog: mat.fog,
      flatShading: mat.flatShading,
    });
    matCache.set(mat, lambert);
    disposables.push(lambert);
    return lambert;
  };

  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      if (Array.isArray(obj.material)) {
        obj.material = obj.material.map(convertMat);
      } else if (obj.material) {
        obj.material = convertMat(obj.material);
      }
    }
  });
}

/** Realistic arched concrete expressway tunnel vault + recessed linear industrial LED ceiling luminaires */
function buildRealisticConcreteTunnel(
  spline: TrackSpline,
  group: THREE.Group,
  disposables: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[]
): void {
  const ribFrames: number[] = [];
  const step = 4; // tight spacing for continuous vaulted tunnel feel
  for (let i = 0; i < spline.sampleCount; i += step) {
    if (spline.isInTunnel(i / spline.sampleCount)) {
      ribFrames.push(i);
    }
  }
  if (ribFrames.length === 0) return;

  const radius = spline.halfWidth + 2.4;
  const outerR = radius + 1.8;
  const shape = new THREE.Shape();
  const segs = 22;

  for (let s = 0; s <= segs; s++) {
    const a = -0.05 + (s / segs) * (Math.PI + 0.1);
    const x = Math.cos(a) * outerR;
    const y = Math.sin(a) * (outerR * 0.72);
    if (s === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  for (let s = segs; s >= 0; s--) {
    const a = -0.05 + (s / segs) * (Math.PI + 0.1);
    shape.lineTo(Math.cos(a) * radius, Math.sin(a) * (radius * 0.72));
  }
  shape.closePath();

  const segDepth = (spline.totalLength / spline.sampleCount) * step * 1.08;
  const archGeo = new THREE.ExtrudeGeometry(shape, { depth: segDepth, bevelEnabled: false });
  archGeo.translate(0, 0, -segDepth * 0.5);

  const concreteTex = createConcreteTexture();
  const archMat = new THREE.MeshStandardMaterial({
    map: concreteTex,
    color: 0x3f4754,
    roughness: 0.76,
    metalness: 0.12,
  });

  // Twin industrial overhead white-amber LED roof fixture tubes inside tunnel ceiling
  const fixtureGeo = new THREE.BoxGeometry(0.45, 0.2, segDepth * 0.62);
  const fixtureMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xfff1d6).multiplyScalar(1.45),
    toneMapped: false,
  });

  // Tunnel cylindrical jet ventilation fan housings every 6th segment
  const fanHousingGeo = new THREE.CylinderGeometry(0.95, 0.95, 2.8, 12);
  fanHousingGeo.rotateX(Math.PI / 2);
  const fanMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    metalness: 0.75,
    roughness: 0.35,
  });

  const archInst = new THREE.InstancedMesh(archGeo, archMat, ribFrames.length);
  const fixL = new THREE.InstancedMesh(fixtureGeo, fixtureMat, ribFrames.length);
  const fixR = new THREE.InstancedMesh(fixtureGeo, fixtureMat, ribFrames.length);
  const fanInst = new THREE.InstancedMesh(fanHousingGeo, fanMat, Math.ceil(ribFrames.length / 5) + 1);

  const dummy = new THREE.Object3D();
  const basisMat = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  let fanIdx = 0;

  ribFrames.forEach((sampleIdx, idx) => {
    const f = spline.samples[sampleIdx];
    basisMat.makeBasis(f.right, f.up, f.tangent.clone().negate());
    q.setFromRotationMatrix(basisMat);

    dummy.position.copy(f.pos);
    dummy.quaternion.copy(q);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    archInst.setMatrixAt(idx, dummy.matrix);

    const ceilH = radius * 0.66;
    dummy.position.copy(f.pos).addScaledVector(f.right, -5.5).addScaledVector(f.up, ceilH);
    dummy.updateMatrix();
    fixL.setMatrixAt(idx, dummy.matrix);

    dummy.position.copy(f.pos).addScaledVector(f.right, 5.5).addScaledVector(f.up, ceilH);
    dummy.updateMatrix();
    fixR.setMatrixAt(idx, dummy.matrix);

    if (idx % 5 === 2 && fanIdx < fanInst.count) {
      dummy.position.copy(f.pos).addScaledVector(f.up, ceilH - 0.6);
      dummy.updateMatrix();
      fanInst.setMatrixAt(fanIdx++, dummy.matrix);
    }
  });
  fanInst.count = fanIdx;

  group.add(archInst, fixL, fixR, fanInst);
  disposables.push(archGeo, concreteTex, archMat, fixtureGeo, fixtureMat, fanHousingGeo, fanMat);
}

/** Realistic Tokyo Bayshore Multi-Tier Glass Skyscraper Skyline */
function buildRealisticCitySkyline(
  spline: TrackSpline,
  group: THREE.Group,
  disposables: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[],
  rand: () => number,
  floorY: number
): void {
  const bldgPBR = createBuildingPBRTextures();
  const bldgGeo = new THREE.BoxGeometry(1, 1, 1);
  const bldgMat = new THREE.MeshStandardMaterial({
    map: bldgPBR.map,
    emissive: 0xffe4b5,
    emissiveMap: bldgPBR.emissiveMap,
    emissiveIntensity: 0.95,
    roughness: 0.22,
    metalness: 0.72,
    envMapIntensity: 1.4,
  });

  const roofCapMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.6,
    metalness: 0.45,
  });
  const beaconGeo = new THREE.SphereGeometry(0.95, 8, 8);
  const beaconMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xef4444).multiplyScalar(1.9),
    toneMapped: false,
  });
  const spireGeo = new THREE.CylinderGeometry(0.18, 0.45, 22, 6);

  disposables.push(bldgPBR.map, bldgPBR.emissiveMap, bldgGeo, bldgMat, roofCapMat, beaconGeo, beaconMat, spireGeo);

  const placements: { x: number; z: number; w: number; d: number; h: number; tall: boolean }[] = [];
  let attempts = 0;
  while (placements.length < 220 && attempts < 2200) {
    attempts++;
    const x = -520 + rand() * 1950;
    const z = -1150 + rand() * 2250;
    const dist = spline.minHorizontalDistanceToTrack(x, z);
    const w = 26 + rand() * 48;
    const d = 26 + rand() * 48;
    const clearance = spline.halfWidth + Math.max(w, d) * 0.75 + 18;
    if (dist < clearance) continue;

    const h = dist > 150 ? 95 + rand() * 240 : 52 + rand() * 135;
    placements.push({ x, z, w, d, h, tall: h > 165 });
  }

  const mainInst = new THREE.InstancedMesh(bldgGeo, bldgMat, placements.length);
  const setbackInst = new THREE.InstancedMesh(bldgGeo, bldgMat, placements.length);
  const mechInst = new THREE.InstancedMesh(bldgGeo, roofCapMat, placements.length);
  const spireInst = new THREE.InstancedMesh(spireGeo, roofCapMat, placements.length);
  const beaconInst = new THREE.InstancedMesh(beaconGeo, beaconMat, placements.length);

  const dummy = new THREE.Object3D();
  let sCount = 0;

  placements.forEach((b, i) => {
    // Base skyscraper shaft
    dummy.position.set(b.x, floorY + b.h * 0.5, b.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(b.w, b.h, b.d);
    dummy.updateMatrix();
    mainInst.setMatrixAt(i, dummy.matrix);

    // Architectural stepped upper setback tier (authentic modern high-rise silhouette!)
    const tierH = b.h * 0.24;
    dummy.position.set(b.x, floorY + b.h + tierH * 0.5, b.z);
    dummy.scale.set(b.w * 0.68, tierH, b.d * 0.68);
    dummy.updateMatrix();
    setbackInst.setMatrixAt(i, dummy.matrix);

    // Rooftop mechanical penthouse
    dummy.position.set(b.x, floorY + b.h + tierH + 3.2, b.z);
    dummy.scale.set(b.w * 0.36, 6.4, b.d * 0.36);
    dummy.updateMatrix();
    mechInst.setMatrixAt(i, dummy.matrix);

    if (b.tall) {
      const topY = floorY + b.h + tierH + 6.4;
      dummy.position.set(b.x, topY + 11, b.z);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      spireInst.setMatrixAt(sCount, dummy.matrix);

      dummy.position.set(b.x, topY + 22.5, b.z);
      dummy.updateMatrix();
      beaconInst.setMatrixAt(sCount, dummy.matrix);
      sCount++;
    }
  });
  spireInst.count = sCount;
  beaconInst.count = sCount;
  group.add(mainInst, setbackInst, mechInst, spireInst, beaconInst);
}

/** Realistic Concrete & Steel A-Frame Cable-Stayed Suspension Bridge + Dusk Harbor Skyline */
function buildRealisticSuspensionBridge(
  spline: TrackSpline,
  group: THREE.Group,
  disposables: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[],
  rand: () => number,
  waterY: number
): void {
  const concreteTex = createConcreteTexture();
  const towerMat = new THREE.MeshStandardMaterial({
    map: concreteTex,
    color: 0xcbd5e1,
    metalness: 0.25,
    roughness: 0.62,
  });
  const cableMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.85,
    roughness: 0.22,
  });
  const aviationRed = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xef4444).multiplyScalar(2.0),
    toneMapped: false,
  });
  const archGlow = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xfff1d6).multiplyScalar(1.3),
    toneMapped: false,
  });
  disposables.push(concreteTex, towerMat, cableMat, aviationRed, archGlow);

  // Two colossal realistic cable-stayed bridge towers framing the main bay straight & menu view
  const pylonTs = [0.025, 0.115];
  const legGeo = new THREE.BoxGeometry(4.2, 148, 5.2);
  const braceGeo = new THREE.BoxGeometry(spline.roadWidth + 12, 3.8, 3.6);
  const beaconGeo = new THREE.SphereGeometry(1.8, 10, 10);
  const cableGeo = new THREE.CylinderGeometry(0.16, 0.16, 1, 6);
  disposables.push(legGeo, braceGeo, beaconGeo, cableGeo);

  for (const pt of pylonTs) {
    const f = spline.getFrameAtDistance(pt * spline.totalLength);
    const pylonGroup = new THREE.Group();
    pylonGroup.position.set(f.pos.x, waterY, f.pos.z);
    const basis = new THREE.Matrix4().makeBasis(f.flatRight, new THREE.Vector3(0, 1, 0), f.tangent.clone().negate());
    pylonGroup.quaternion.setFromRotationMatrix(basis);

    const halfSpan = spline.halfWidth + 4.2;
    const leftLeg = new THREE.Mesh(legGeo, towerMat);
    leftLeg.position.set(-halfSpan, 74, 0);
    const rightLeg = new THREE.Mesh(legGeo, towerMat);
    rightLeg.position.set(halfSpan, 74, 0);

    const brace1 = new THREE.Mesh(braceGeo, towerMat);
    brace1.position.set(0, 56, 0);
    const brace2 = new THREE.Mesh(braceGeo, towerMat);
    brace2.position.set(0, 108, 0);
    const brace3 = new THREE.Mesh(braceGeo, towerMat);
    brace3.position.set(0, 144, 0);

    const lightBar = new THREE.Mesh(new THREE.BoxGeometry(spline.roadWidth + 10, 0.45, 3.9), archGlow);
    lightBar.position.set(0, 108, 0);
    disposables.push(lightBar.geometry);

    const b1 = new THREE.Mesh(beaconGeo, aviationRed);
    b1.position.set(-halfSpan, 150, 0);
    const b2 = new THREE.Mesh(beaconGeo, aviationRed);
    b2.position.set(halfSpan, 150, 0);

    pylonGroup.add(leftLeg, rightLeg, brace1, brace2, brace3, lightBar, b1, b2);

    // Realistic steel stay cables batched into 1 InstancedMesh per pylon (cuts 32 draw calls -> 1!)
    const deckY = f.pos.y - waterY + 1.2;
    const cableInst = new THREE.InstancedMesh(cableGeo, cableMat, 32);
    const cableDummy = new THREE.Object3D();
    const upY = new THREE.Vector3(0, 1, 0);
    let cableIdx = 0;
    for (const side of [-1, 1]) {
      for (let c = 1; c <= 8; c++) {
        for (const dir of [-1, 1]) {
          const topPt = new THREE.Vector3(side * halfSpan, 78 + c * 8.2, 0);
          const botPt = new THREE.Vector3(side * (spline.halfWidth + 1.0), deckY, dir * c * 22);
          const delta = botPt.clone().sub(topPt);
          const len = delta.length();
          cableDummy.scale.set(1, len, 1);
          cableDummy.position.copy(topPt).addScaledVector(delta, 0.5);
          cableDummy.quaternion.setFromUnitVectors(upY, delta.normalize());
          cableDummy.updateMatrix();
          cableInst.setMatrixAt(cableIdx++, cableDummy.matrix);
        }
      }
    }
    pylonGroup.add(cableInst);
    addShadowCasters(group, pylonGroup);
  }

  // Distant illuminated coastal harbor skyline
  const bldgPBR = createBuildingPBRTextures();
  const bldgGeo = new THREE.BoxGeometry(1, 1, 1);
  const bldgMat = new THREE.MeshStandardMaterial({
    map: bldgPBR.map,
    emissive: 0xffe4b5,
    emissiveMap: bldgPBR.emissiveMap,
    emissiveIntensity: 0.85,
    roughness: 0.3,
    metalness: 0.65,
  });
  disposables.push(bldgPBR.map, bldgPBR.emissiveMap, bldgGeo, bldgMat);

  const skylineInst = new THREE.InstancedMesh(bldgGeo, bldgMat, 110);
  const dummy = new THREE.Object3D();
  let placed = 0;
  for (let i = 0; i < 800 && placed < 110; i++) {
    const angle = rand() * Math.PI * 2;
    const rad = 820 + rand() * 780;
    const x = 350 + Math.cos(angle) * rad;
    const z = -340 + Math.sin(angle) * rad;
    if (spline.minHorizontalDistanceToTrack(x, z) < 180) continue;
    const w = 34 + rand() * 58;
    const h = 55 + rand() * 230;
    dummy.position.set(x, waterY + h * 0.5, z);
    dummy.scale.set(w, h, w);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    skylineInst.setMatrixAt(placed++, dummy.matrix);
  }
  skylineInst.count = placed;
  group.add(skylineInst);
}

/** Realistic Sculpted 3D Mountain Terrain + 350 Instanced Layered Pine Trees + Traditional Vermilion Torii Gates */
function buildRealisticMountainPass(
  spline: TrackSpline,
  group: THREE.Group,
  disposables: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[],
  rand: () => number,
  floorY: number
): void {
  // 1. Real Sculpted 3D FBM Mountain Terrain Heightfield around the entire 3.7km mountain pass!
  // Compute track bounding box
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const s of spline.samples) {
    if (s.pos.x < minX) minX = s.pos.x;
    if (s.pos.x > maxX) maxX = s.pos.x;
    if (s.pos.z < minZ) minZ = s.pos.z;
    if (s.pos.z > maxZ) maxZ = s.pos.z;
  }
  const margin = 460;
  const widthX = maxX - minX + margin * 2;
  const depthZ = maxZ - minZ + margin * 2;
  const centerX = (minX + maxX) * 0.5;
  const centerZ = (minZ + maxZ) * 0.5;

  const segX = 128;
  const segZ = 128;
  const terrainGeo = new THREE.PlaneGeometry(widthX, depthZ, segX, segZ);
  terrainGeo.rotateX(-Math.PI / 2);

  // Smooth trigonometric multi-octave FBM ridge noise (zero jagged artifacts)
  const fbm = (x: number, z: number): number => {
    const n1 = Math.sin(x * 0.0042 + 1.1) * Math.cos(z * 0.0038 - 0.7);
    const n2 = Math.sin(x * 0.0095 - z * 0.0072 + 2.3) * 0.5;
    const n3 = Math.cos(x * 0.019 + z * 0.017) * 0.22;
    return (n1 + n2 + n3) * 0.5 + 0.5; // ~0..1
  };

  // Pre-downsample spline samples (including banking!) for accurate roadbed carving beneath banked hairpins
  const coarseSamples: { x: number; y: number; z: number; bankDrop: number }[] = [];
  for (let i = 0; i < spline.sampleCount; i += 4) {
    const s = spline.samples[i];
    coarseSamples.push({
      x: s.pos.x,
      y: s.pos.y,
      z: s.pos.z,
      bankDrop: spline.halfWidth * Math.sin(Math.abs(s.bank)),
    });
  }

  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);
  const col = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i) + centerX;
    const vz = posAttr.getZ(i) + centerZ;

    // Find nearest road sample to carve a clean natural mountain roadbed beneath even 34° banked hairpins
    let minD2 = Infinity;
    let nearestY = floorY;
    let nearestBankDrop = 0;
    for (let k = 0; k < coarseSamples.length; k++) {
      const p = coarseSamples[k];
      const dx = vx - p.x;
      const dz = vz - p.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < minD2) {
        minD2 = d2;
        nearestY = p.y;
        nearestBankDrop = p.bankDrop;
      }
    }
    const dist = Math.sqrt(minD2);

    // Base sculpted mountain ridge elevation
    const ridgeNoise = fbm(vx, vz);
    const rawMountainY = floorY - 4 + ridgeNoise * 165 + Math.max(0, (dist - 120) * 0.22);

    // Carve generously below the lowest edge of the banked viaduct deck (NEVER pokes through asphalt!)
    const roadClearance = spline.halfWidth + 26;
    const blend = smoothstep(roadClearance, roadClearance + 82, dist);
    const carvedY = nearestY - nearestBankDrop - 8.5;
    const finalY = carvedY * (1 - blend) + rawMountainY * blend;

    posAttr.setXYZ(i, vx, finalY, vz);

    // Realistic dark nocturnal Japanese cedar-forest & volcanic basalt slope shading
    const elevNorm = clamp((finalY - floorY) / 170, 0, 1);
    const grain = ((Math.sin(vx * 0.14) * Math.cos(vz * 0.14)) * 0.5 + 0.5) * 0.025;
    if (elevNorm < 0.42) {
      col.setRGB(0.02 + grain * 0.5, 0.045 + grain, 0.032 + grain * 0.5); // deep cedar valley
    } else if (elevNorm < 0.78) {
      col.setRGB(0.03 + grain, 0.05 + grain, 0.045 + grain); // forested basalt mountainside
    } else {
      col.setRGB(0.055 + grain, 0.068 + grain, 0.088 + grain); // twilight alpine granite ridge
    }
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }

  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  // Procedural alpine forest & basalt cliff texture so slopes never look like smooth grey clay
  const terrainTex = createConcreteTexture();
  terrainTex.repeat.set(36, 36);
  const terrainMat = new THREE.MeshStandardMaterial({
    map: terrainTex,
    vertexColors: true,
    roughness: 0.96,
    metalness: 0.02,
    envMapIntensity: 0.16,
  });
  group.add(new THREE.Mesh(terrainGeo, terrainMat));
  disposables.push(terrainTex, terrainGeo, terrainMat);

  // 2. 520 Dense Japanese Cedar / Pine Trees lining the Mountain Pass (InstancedMesh!)
  const trunkGeo = new THREE.CylinderGeometry(0.32, 0.55, 4.5, 8);
  const foliageGeo1 = new THREE.ConeGeometry(3.4, 8.0, 12);
  const foliageGeo2 = new THREE.ConeGeometry(2.6, 7.0, 12);
  const foliageGeo3 = new THREE.ConeGeometry(1.7, 5.5, 12);

  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x34251b, roughness: 0.94, envMapIntensity: 0.22 });
  const pineMatDark = new THREE.MeshStandardMaterial({ color: 0x122f23, roughness: 0.91, envMapIntensity: 0.24 });
  const pineMatMid = new THREE.MeshStandardMaterial({ color: 0x193e2e, roughness: 0.89, envMapIntensity: 0.24 });
  disposables.push(trunkGeo, foliageGeo1, foliageGeo2, foliageGeo3, trunkMat, pineMatDark, pineMatMid);

  const trees: { x: number; y: number; z: number; s: number }[] = [];
  for (let i = 0; i < 2400 && trees.length < 520; i++) {
    // Cluster trees organically alongside the mountain pass road!
    const sample = spline.samples[Math.floor(rand() * spline.sampleCount)];
    const side = rand() > 0.5 ? 1 : -1;
    const offset = spline.halfWidth + 8 + rand() * 58;
    const tx = sample.pos.x + sample.flatRight.x * side * offset + (rand() - 0.5) * 14;
    const tz = sample.pos.z + sample.flatRight.z * side * offset + (rand() - 0.5) * 14;

    if (spline.minHorizontalDistanceToTrack(tx, tz) < spline.halfWidth + 9.5) continue;
    // Place naturally along embankment height
    const ty = sample.pos.y - 4.5 + (rand() - 0.35) * 6;
    trees.push({ x: tx, y: Math.max(floorY, ty), z: tz, s: 0.85 + rand() * 1.1 });
  }

  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, trees.length);
  const fol1Inst = new THREE.InstancedMesh(foliageGeo1, pineMatDark, trees.length);
  const fol2Inst = new THREE.InstancedMesh(foliageGeo2, pineMatMid, trees.length);
  const fol3Inst = new THREE.InstancedMesh(foliageGeo3, pineMatDark, trees.length);
  const dummy = new THREE.Object3D();

  trees.forEach((tr, i) => {
    const rotY = rand() * Math.PI * 2;
    dummy.rotation.set(0, rotY, 0);

    dummy.position.set(tr.x, tr.y + 2.2 * tr.s, tr.z);
    dummy.scale.setScalar(tr.s);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(tr.x, tr.y + 6.8 * tr.s, tr.z);
    dummy.updateMatrix();
    fol1Inst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(tr.x, tr.y + 10.6 * tr.s, tr.z);
    dummy.updateMatrix();
    fol2Inst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(tr.x, tr.y + 13.8 * tr.s, tr.z);
    dummy.updateMatrix();
    fol3Inst.setMatrixAt(i, dummy.matrix);
  });
  addShadowCasters(group, trunkInst, fol1Inst, fol2Inst, fol3Inst);

  // 3. Authentic Traditional Japanese Vermilion Shrine Torii Gates straddling Pass Overlooks
  const vermilionMat = new THREE.MeshStandardMaterial({
    color: 0xb91c1c,
    roughness: 0.52,
    metalness: 0.1,
  });
  const blackEaveMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.55,
    metalness: 0.2,
  });
  const warmLanternMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xffd28a).multiplyScalar(1.45),
    toneMapped: false,
  });
  const legGeo = new THREE.CylinderGeometry(0.65, 0.8, 14.5, 10);
  const kasagiGeo = new THREE.BoxGeometry(spline.roadWidth + 10.5, 1.1, 1.6);
  const capEaveGeo = new THREE.BoxGeometry(spline.roadWidth + 11.4, 0.45, 1.9);
  const nukiGeo = new THREE.BoxGeometry(spline.roadWidth + 6.0, 0.72, 1.0);
  const lanternGeo = new THREE.BoxGeometry(0.65, 1.1, 0.65);
  disposables.push(vermilionMat, blackEaveMat, warmLanternMat, legGeo, kasagiGeo, capEaveGeo, nukiGeo, lanternGeo);

  const basis = new THREE.Matrix4();
  const hw = spline.halfWidth + 2.2;

  for (const t of [0.06, 0.34, 0.68, 0.90]) {
    const f = spline.getFrameAtDistance(t * spline.totalLength);
    const gate = new THREE.Group();
    gate.position.copy(f.pos);
    basis.makeBasis(f.right, f.up, f.tangent.clone().negate());
    gate.quaternion.setFromRotationMatrix(basis);

    const lL = new THREE.Mesh(legGeo, vermilionMat);
    lL.position.set(-hw, 7.25, 0);
    const lR = new THREE.Mesh(legGeo, vermilionMat);
    lR.position.set(hw, 7.25, 0);
    const kasagi = new THREE.Mesh(kasagiGeo, vermilionMat);
    kasagi.position.set(0, 14.4, 0);
    const eave = new THREE.Mesh(capEaveGeo, blackEaveMat);
    eave.position.set(0, 15.1, 0);
    const nuki = new THREE.Mesh(nukiGeo, vermilionMat);
    nuki.position.set(0, 11.8, 0);

    const lanL = new THREE.Mesh(lanternGeo, warmLanternMat);
    lanL.position.set(-hw + 1.2, 10.6, 0);
    const lanR = new THREE.Mesh(lanternGeo, warmLanternMat);
    lanR.position.set(hw - 1.2, 10.6, 0);

    gate.add(lL, lR, kasagi, eave, nuki, lanL, lanR);
    group.add(gate);
  }
}

/** Realistic Concrete Subterranean Cavern & Industrial Infrastructure */
function buildRealisticSubterraneanCavern(
  spline: TrackSpline,
  group: THREE.Group,
  disposables: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[],
  rand: () => number,
  animatedFans: THREE.Object3D[]
): void {
  const concreteTex = createConcreteTexture();
  const pillarGeo = new THREE.BoxGeometry(1, 1, 1);
  const pillarMat = new THREE.MeshStandardMaterial({
    map: concreteTex,
    color: 0x334155,
    roughness: 0.78,
    metalness: 0.2,
  });
  const stripGeo = new THREE.BoxGeometry(1.04, 0.5, 1.04);
  const stripMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xf59e0b).multiplyScalar(1.3),
    toneMapped: false,
  });
  disposables.push(concreteTex, pillarGeo, pillarMat, stripGeo, stripMat);

  const monos: { x: number; y: number; z: number; w: number; h: number }[] = [];
  for (let i = 0; i < 1200 && monos.length < 140; i++) {
    const x = -1100 + rand() * 1450;
    const z = -950 + rand() * 1850;
    const d = spline.minHorizontalDistanceToTrack(x, z);
    if (d < spline.halfWidth + 24) continue;
    const w = 16 + rand() * 28;
    const h = 85 + rand() * 165;
    monos.push({ x, y: -56 + h * 0.5, z, w, h });
  }

  const monoInst = new THREE.InstancedMesh(pillarGeo, pillarMat, monos.length);
  const stripInst = new THREE.InstancedMesh(stripGeo, stripMat, monos.length);
  const dummy = new THREE.Object3D();

  monos.forEach((m, idx) => {
    dummy.position.set(m.x, m.y, m.z);
    dummy.rotation.set(0, rand() * Math.PI * 0.25, 0);
    dummy.scale.set(m.w, m.h, m.w);
    dummy.updateMatrix();
    monoInst.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(m.x, m.y + m.h * 0.14, m.z);
    dummy.scale.set(m.w, 1.4, m.w);
    dummy.updateMatrix();
    stripInst.setMatrixAt(idx, dummy.matrix);
  });
  group.add(monoInst, stripInst);

  // Giant spinning industrial ventilation turbines mounted cleanly HIGH overhead in the cavern
  const ringGeo = new THREE.TorusGeometry(21, 1.1, 10, 32);
  const bladeGeo = new THREE.BoxGeometry(38, 2.0, 0.5);
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    metalness: 0.8,
    roughness: 0.3,
  });
  disposables.push(ringGeo, bladeGeo, steelMat);

  for (const t of [0.30, 0.72]) {
    const f = spline.getFrameAtDistance(t * spline.totalLength);
    const hub = new THREE.Group();
    hub.position.copy(f.pos).addScaledVector(f.up, 44);
    const basis = new THREE.Matrix4().makeBasis(f.right, f.up, f.tangent.clone().negate());
    hub.quaternion.setFromRotationMatrix(basis);

    const frameRing = new THREE.Mesh(ringGeo, steelMat);
    const rotor = new THREE.Group();
    const b1 = new THREE.Mesh(bladeGeo, steelMat);
    const b2 = new THREE.Mesh(bladeGeo, steelMat);
    b2.rotation.z = Math.PI / 3;
    const b3 = new THREE.Mesh(bladeGeo, steelMat);
    b3.rotation.z = (Math.PI * 2) / 3;
    rotor.add(b1, b2, b3);
    hub.add(frameRing, rotor);
    group.add(hub);
    animatedFans.push(rotor);
  }
}

/**
 * Grand Island Multi-Biome World (11.9km Ultimate Loop):
 * - Sculpted 3D central volcanic island massif & coastal cliffs (strictly carved >=9.5m below roadbed!)
 * - Twin 150m cable-stayed suspension bridge towers over the North Strait
 * - Illuminated West Harbor coastal skyscraper skyline
 * - 660 instanced layered cedar/pine mountain forest trees + 4 vermilion Torii summit gates
 * - Animated 64m coastal headland Lighthouse with rotating volumetric sunset searchlight beams
 */
function buildGrandIslandWorld(
  spline: TrackSpline,
  group: THREE.Group,
  disposables: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[],
  rand: () => number,
  waterY: number,
  animatedBeacons: THREE.Object3D[]
): void {
  // 1. Sculpted 3D Central Volcanic Island Massif & Headlands
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const s of spline.samples) {
    if (s.pos.x < minX) minX = s.pos.x;
    if (s.pos.x > maxX) maxX = s.pos.x;
    if (s.pos.z < minZ) minZ = s.pos.z;
    if (s.pos.z > maxZ) maxZ = s.pos.z;
  }
  const margin = 240;
  const widthX = maxX - minX + margin * 2;
  const depthZ = maxZ - minZ + margin * 2;
  const centerX = (minX + maxX) * 0.5;
  const centerZ = (minZ + maxZ) * 0.5;

  const segX = 164;
  const segZ = 164;
  const terrainGeo = new THREE.PlaneGeometry(widthX, depthZ, segX, segZ);
  terrainGeo.rotateX(-Math.PI / 2);

  const fbm = (x: number, z: number): number => {
    const n1 = Math.sin(x * 0.0024 + 0.9) * Math.cos(z * 0.0022 - 0.6);
    const n2 = Math.sin(x * 0.0058 - z * 0.0049 + 2.1) * 0.5;
    const n3 = Math.cos(x * 0.0125 + z * 0.0112) * 0.24;
    return (n1 + n2 + n3) * 0.5 + 0.5; // ~0..1
  };

  // Pre-downsample spline samples (~13m spacing) for fast, exact zero-clipping roadbed carving
  const coarseSamples: { x: number; y: number; z: number; bankDrop: number }[] = [];
  for (let i = 0; i < spline.sampleCount; i += 5) {
    const s = spline.samples[i];
    coarseSamples.push({
      x: s.pos.x,
      y: s.pos.y,
      z: s.pos.z,
      bankDrop: spline.halfWidth * Math.sin(Math.abs(s.bank)),
    });
  }

  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);
  const col = new THREE.Color();
  const roadClearance = spline.halfWidth + 32; // 46.5m full clearance buffer

  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i) + centerX;
    const vz = posAttr.getZ(i) + centerZ;

    // Organic central island landmass mask (open Pacific ocean outside perimeter + open North Bridge Strait!)
    const coastNoise = (fbm(vx * 0.65, vz * 0.65) - 0.5) * 0.28;
    const u = (vx - 1260) / 1180;
    const v = (vz - -110) / 1320;
    const rad = Math.sqrt(u * u + v * v) + coastNoise;
    let landMask = smoothstep(1.06, 0.62, rad);

    // Keep North Strait Bridge Channel & West Harbor outer ocean wide open!
    const bridgeStraitCut = smoothstep(820, 420, vx) * smoothstep(-620, -960, vz);
    const westOceanCut = smoothstep(220, -40, vx);
    landMask *= (1 - bridgeStraitCut * 0.96) * (1 - westOceanCut * 0.92);

    // Towering Central Volcanic Peak + Northeast Mountain Massif right beside Sector 3!
    const peakDist = Math.hypot((vx - 1340) / 720, (vz - -520) / 680);
    const volcanicPeak = Math.pow(smoothstep(1.25, 0.0, peakDist), 1.65) * 235;
    const ridgeNoise = fbm(vx, vz);

    const rawIslandY =
      waterY - 14 + landMask * (26 + ridgeNoise * 108 + volcanicPeak);

    // Nearest road sample with fast bounding-box pre-rejection
    let minD2 = Infinity;
    let nearestY = waterY + 20;
    let nearestBankDrop = 0;
    for (let k = 0; k < coarseSamples.length; k++) {
      const p = coarseSamples[k];
      const dx = vx - p.x;
      if (dx > 180 || dx < -180) continue;
      const dz = vz - p.z;
      if (dz > 180 || dz < -180) continue;
      const d2 = dx * dx + dz * dz;
      if (d2 < minD2) {
        minD2 = d2;
        nearestY = p.y;
        nearestBankDrop = p.bankDrop;
      }
    }

    let finalY = rawIslandY;
    if (minD2 < 170 * 170) {
      const dist = Math.sqrt(minD2);
      const blend = smoothstep(roadClearance, roadClearance + 95, dist);
      // Use Math.min so ocean channels stay submerged while mountain slopes carve cleanly >=9.5m below roadbed!
      const carvedY = Math.min(rawIslandY, nearestY - nearestBankDrop - 9.5);
      finalY = carvedY * (1 - blend) + rawIslandY * blend;
    }

    posAttr.setXYZ(i, vx, finalY, vz);

    // Rich Pacific volcanic island coastal-to-alpine vertex shading
    const elev = finalY - waterY;
    const grain = ((Math.sin(vx * 0.11) * Math.cos(vz * 0.11)) * 0.5 + 0.5) * 0.025;
    if (elev < 1.5) {
      col.setRGB(0.03 + grain * 0.4, 0.09 + grain * 0.6, 0.12 + grain * 0.8); // coastal reef sand
    } else if (elev < 24) {
      col.setRGB(0.08 + grain, 0.09 + grain * 0.8, 0.075 + grain * 0.6); // twilight limestone shore
    } else if (elev < 115) {
      col.setRGB(0.025 + grain * 0.6, 0.068 + grain, 0.044 + grain * 0.6); // lush dark cedar slopes
    } else {
      col.setRGB(0.065 + grain, 0.062 + grain, 0.078 + grain); // volcanic basalt summit crags
    }
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }

  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const islandTex = createConcreteTexture();
  islandTex.repeat.set(64, 64);
  const islandMat = new THREE.MeshStandardMaterial({
    map: islandTex,
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.03,
    envMapIntensity: 0.2,
  });
  group.add(new THREE.Mesh(terrainGeo, islandMat));
  disposables.push(islandTex, terrainGeo, islandMat);

  // 2. Twin Colossal 150m Cable-Stayed Suspension Bridge Towers (Sector 2 North Strait!)
  const concreteTex = createConcreteTexture();
  const towerMat = new THREE.MeshStandardMaterial({
    map: concreteTex,
    color: 0xdbe4ef,
    metalness: 0.26,
    roughness: 0.58,
  });
  const cableMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.85,
    roughness: 0.22,
  });
  const aviationRed = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xef4444).multiplyScalar(2.0),
    toneMapped: false,
  });
  const archGlow = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xfff1d6).multiplyScalar(1.35),
    toneMapped: false,
  });
  const legGeo = new THREE.BoxGeometry(4.2, 152, 5.2);
  const braceGeo = new THREE.BoxGeometry(spline.roadWidth + 12, 3.8, 3.6);
  const beaconGeo = new THREE.SphereGeometry(1.8, 10, 10);
  const cableGeo = new THREE.CylinderGeometry(0.16, 0.16, 1, 6);
  const lightBarGeo = new THREE.BoxGeometry(spline.roadWidth + 10, 0.45, 3.9);
  disposables.push(concreteTex, towerMat, cableMat, aviationRed, archGlow, legGeo, braceGeo, beaconGeo, cableGeo, lightBarGeo);

  for (const pt of [0.095, 0.132]) {
    const f = spline.getFrameAtDistance(pt * spline.totalLength);
    const pylonGroup = new THREE.Group();
    pylonGroup.position.set(f.pos.x, waterY, f.pos.z);
    const basis = new THREE.Matrix4().makeBasis(f.flatRight, new THREE.Vector3(0, 1, 0), f.tangent.clone().negate());
    pylonGroup.quaternion.setFromRotationMatrix(basis);

    const halfSpan = spline.halfWidth + 4.2;
    const leftLeg = new THREE.Mesh(legGeo, towerMat);
    leftLeg.position.set(-halfSpan, 76, 0);
    const rightLeg = new THREE.Mesh(legGeo, towerMat);
    rightLeg.position.set(halfSpan, 76, 0);

    const brace1 = new THREE.Mesh(braceGeo, towerMat);
    brace1.position.set(0, 58, 0);
    const brace2 = new THREE.Mesh(braceGeo, towerMat);
    brace2.position.set(0, 112, 0);
    const brace3 = new THREE.Mesh(braceGeo, towerMat);
    brace3.position.set(0, 148, 0);

    const lightBar = new THREE.Mesh(lightBarGeo, archGlow);
    lightBar.position.set(0, 112, 0);

    const b1 = new THREE.Mesh(beaconGeo, aviationRed);
    b1.position.set(-halfSpan, 154, 0);
    const b2 = new THREE.Mesh(beaconGeo, aviationRed);
    b2.position.set(halfSpan, 154, 0);

    pylonGroup.add(leftLeg, rightLeg, brace1, brace2, brace3, lightBar, b1, b2);

    const deckY = f.pos.y - waterY + 1.2;
    for (const side of [-1, 1]) {
      for (let c = 1; c <= 8; c++) {
        for (const dir of [-1, 1]) {
          const topPt = new THREE.Vector3(side * halfSpan, 82 + c * 8.2, 0);
          const botPt = new THREE.Vector3(side * (spline.halfWidth + 1.0), deckY, dir * c * 22);
          const delta = botPt.clone().sub(topPt);
          const len = delta.length();
          const cable = new THREE.Mesh(cableGeo, cableMat);
          cable.scale.set(1, len, 1);
          cable.position.copy(topPt).addScaledVector(delta, 0.5);
          cable.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
          pylonGroup.add(cable);
        }
      }
    }
    addShadowCasters(group, pylonGroup);
  }

  // 3. West Harbor Waterfront Skyscraper Skyline (Sector 1 & 6 Marina District)
  const bldgPBR = createBuildingPBRTextures();
  const bldgGeo = new THREE.BoxGeometry(1, 1, 1);
  const bldgMat = new THREE.MeshStandardMaterial({
    map: bldgPBR.map,
    emissive: 0xffe4b5,
    emissiveMap: bldgPBR.emissiveMap,
    emissiveIntensity: 0.92,
    roughness: 0.24,
    metalness: 0.7,
    envMapIntensity: 1.35,
  });
  const roofCapMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.6,
    metalness: 0.45,
  });
  const spireGeo = new THREE.CylinderGeometry(0.18, 0.45, 22, 6);
  const bBeaconGeo = new THREE.SphereGeometry(0.95, 8, 8);
  disposables.push(bldgPBR.map, bldgPBR.emissiveMap, bldgGeo, bldgMat, roofCapMat, spireGeo, bBeaconGeo);

  const cityPlacements: { x: number; z: number; w: number; d: number; h: number; tall: boolean }[] = [];
  let cityAttempts = 0;
  while (cityPlacements.length < 145 && cityAttempts < 1800) {
    cityAttempts++;
    const x = 120 + rand() * 980;
    const z = -480 + rand() * 980;
    const dist = spline.minHorizontalDistanceToTrack(x, z);
    const w = 26 + rand() * 44;
    const d = 26 + rand() * 44;
    if (dist < spline.halfWidth + Math.max(w, d) * 0.78 + 26) continue;
    const h = dist > 180 ? 88 + rand() * 210 : 52 + rand() * 120;
    cityPlacements.push({ x, z, w, d, h, tall: h > 165 });
  }

  const mainInst = new THREE.InstancedMesh(bldgGeo, bldgMat, cityPlacements.length);
  const setbackInst = new THREE.InstancedMesh(bldgGeo, bldgMat, cityPlacements.length);
  const mechInst = new THREE.InstancedMesh(bldgGeo, roofCapMat, cityPlacements.length);
  const spireInst = new THREE.InstancedMesh(spireGeo, roofCapMat, cityPlacements.length);
  const bBeaconInst = new THREE.InstancedMesh(bBeaconGeo, aviationRed, cityPlacements.length);

  const dummy = new THREE.Object3D();
  let spireCount = 0;
  cityPlacements.forEach((b, i) => {
    dummy.position.set(b.x, waterY + b.h * 0.5, b.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(b.w, b.h, b.d);
    dummy.updateMatrix();
    mainInst.setMatrixAt(i, dummy.matrix);

    const tierH = b.h * 0.24;
    dummy.position.set(b.x, waterY + b.h + tierH * 0.5, b.z);
    dummy.scale.set(b.w * 0.68, tierH, b.d * 0.68);
    dummy.updateMatrix();
    setbackInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(b.x, waterY + b.h + tierH + 3.2, b.z);
    dummy.scale.set(b.w * 0.36, 6.4, b.d * 0.36);
    dummy.updateMatrix();
    mechInst.setMatrixAt(i, dummy.matrix);

    if (b.tall) {
      const topY = waterY + b.h + tierH + 6.4;
      dummy.position.set(b.x, topY + 11, b.z);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      spireInst.setMatrixAt(spireCount, dummy.matrix);

      dummy.position.set(b.x, topY + 22.5, b.z);
      dummy.updateMatrix();
      bBeaconInst.setMatrixAt(spireCount, dummy.matrix);
      spireCount++;
    }
  });
  spireInst.count = spireCount;
  bBeaconInst.count = spireCount;
  group.add(mainInst, setbackInst, mechInst, spireInst, bBeaconInst);

  // 4. 660 Pacific Cedar/Pine Forest Trees + 4 Traditional Vermilion Torii Gates (Sector 3 Mountain Pass!)
  const trunkGeo = new THREE.CylinderGeometry(0.32, 0.55, 4.5, 8);
  const fol1Geo = new THREE.ConeGeometry(3.4, 8.0, 10);
  const fol2Geo = new THREE.ConeGeometry(2.6, 7.0, 10);
  const fol3Geo = new THREE.ConeGeometry(1.7, 5.5, 10);

  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x34251b, roughness: 0.94, envMapIntensity: 0.22 });
  const pineDark = new THREE.MeshStandardMaterial({ color: 0x123225, roughness: 0.91, envMapIntensity: 0.24 });
  const pineMid = new THREE.MeshStandardMaterial({ color: 0x1a4231, roughness: 0.89, envMapIntensity: 0.24 });
  disposables.push(trunkGeo, fol1Geo, fol2Geo, fol3Geo, trunkMat, pineDark, pineMid);

  const trees: { x: number; y: number; z: number; s: number }[] = [];
  const mountainStartIdx = Math.floor(spline.sampleCount * 0.23);
  const mountainEndIdx = Math.floor(spline.sampleCount * 0.52);

  for (let i = 0; i < 3200 && trees.length < 660; i++) {
    const sampleIdx = mountainStartIdx + Math.floor(rand() * (mountainEndIdx - mountainStartIdx));
    const sample = spline.samples[sampleIdx];
    const side = rand() > 0.42 ? 1 : -1;
    const offset = spline.halfWidth + 11 + rand() * 72;
    const tx = sample.pos.x + sample.flatRight.x * side * offset + (rand() - 0.5) * 16;
    const tz = sample.pos.z + sample.flatRight.z * side * offset + (rand() - 0.5) * 16;
    if (spline.minHorizontalDistanceToTrack(tx, tz) < spline.halfWidth + 11.5) continue;
    const ty = sample.pos.y - 5.5 + (rand() - 0.3) * 8;
    if (ty < waterY + 5) continue; // Keep trees strictly on land above shoreline
    trees.push({ x: tx, y: ty, z: tz, s: 0.85 + rand() * 1.15 });
  }

  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, trees.length);
  const fol1Inst = new THREE.InstancedMesh(fol1Geo, pineDark, trees.length);
  const fol2Inst = new THREE.InstancedMesh(fol2Geo, pineMid, trees.length);
  const fol3Inst = new THREE.InstancedMesh(fol3Geo, pineDark, trees.length);

  trees.forEach((tr, i) => {
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.scale.setScalar(tr.s);

    dummy.position.set(tr.x, tr.y + 2.2 * tr.s, tr.z);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(tr.x, tr.y + 6.8 * tr.s, tr.z);
    dummy.updateMatrix();
    fol1Inst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(tr.x, tr.y + 10.6 * tr.s, tr.z);
    dummy.updateMatrix();
    fol2Inst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(tr.x, tr.y + 13.8 * tr.s, tr.z);
    dummy.updateMatrix();
    fol3Inst.setMatrixAt(i, dummy.matrix);
  });
  addShadowCasters(group, trunkInst, fol1Inst, fol2Inst, fol3Inst);

  // 4 Traditional Vermilion Mountain Torii Gates framing the Volcanic Pass
  const vermilionMat = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.52, metalness: 0.1 });
  const blackEaveMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.55, metalness: 0.2 });
  const warmLanternMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xffd28a).multiplyScalar(1.45),
    toneMapped: false,
  });
  const tLegGeo = new THREE.CylinderGeometry(0.65, 0.8, 14.5, 10);
  const kasagiGeo = new THREE.BoxGeometry(spline.roadWidth + 10.5, 1.1, 1.6);
  const capEaveGeo = new THREE.BoxGeometry(spline.roadWidth + 11.4, 0.45, 1.9);
  const nukiGeo = new THREE.BoxGeometry(spline.roadWidth + 6.0, 0.72, 1.0);
  const lanternGeo = new THREE.BoxGeometry(0.65, 1.1, 0.65);
  disposables.push(vermilionMat, blackEaveMat, warmLanternMat, tLegGeo, kasagiGeo, capEaveGeo, nukiGeo, lanternGeo);

  const basis = new THREE.Matrix4();
  const hw = spline.halfWidth + 2.2;
  for (const t of [0.285, 0.365, 0.435, 0.495]) {
    if (spline.isInTunnel(t)) continue;
    const f = spline.getFrameAtDistance(t * spline.totalLength);
    const gate = new THREE.Group();
    gate.position.copy(f.pos);
    basis.makeBasis(f.right, f.up, f.tangent.clone().negate());
    gate.quaternion.setFromRotationMatrix(basis);

    const lL = new THREE.Mesh(tLegGeo, vermilionMat);
    lL.position.set(-hw, 7.25, 0);
    const lR = new THREE.Mesh(tLegGeo, vermilionMat);
    lR.position.set(hw, 7.25, 0);
    const kasagi = new THREE.Mesh(kasagiGeo, vermilionMat);
    kasagi.position.set(0, 14.4, 0);
    const eave = new THREE.Mesh(capEaveGeo, blackEaveMat);
    eave.position.set(0, 15.1, 0);
    const nuki = new THREE.Mesh(nukiGeo, vermilionMat);
    nuki.position.set(0, 11.8, 0);
    const lanL = new THREE.Mesh(lanternGeo, warmLanternMat);
    lanL.position.set(-hw + 1.2, 10.6, 0);
    const lanR = new THREE.Mesh(lanternGeo, warmLanternMat);
    lanR.position.set(hw - 1.2, 10.6, 0);

    gate.add(lL, lR, kasagi, eave, nuki, lanL, lanR);
    group.add(gate);
  }

  // 5. Iconic Animated Coastal Headland Lighthouse overlooking Sector 5's Turn 9 Peninsula!
  const lhFrame = spline.getFrameAtDistance(0.757 * spline.totalLength);
  // Place cleanly 76m off the outer oceanward side of the Lighthouse Hairpin apex
  const lhPos = lhFrame.pos.clone().addScaledVector(lhFrame.flatRight, -76);
  if (spline.minHorizontalDistanceToTrack(lhPos.x, lhPos.z) >= spline.halfWidth + 32) {
    const lhGroup = new THREE.Group();
    lhGroup.position.set(lhPos.x, waterY, lhPos.z);

    const rockMat = new THREE.MeshStandardMaterial({ color: 0x262e36, roughness: 0.94, metalness: 0.04 });
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.55, metalness: 0.08 });
    const redMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.48, metalness: 0.12 });
    const glassLampMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xfff3c4).multiplyScalar(2.4),
      toneMapped: false,
    });
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xffe49e,
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const rockGeo = new THREE.CylinderGeometry(16, 26, 16, 12);
    const seg1Geo = new THREE.CylinderGeometry(5.6, 6.8, 16, 18);
    const seg2Geo = new THREE.CylinderGeometry(4.8, 5.6, 14, 18);
    const seg3Geo = new THREE.CylinderGeometry(4.1, 4.8, 14, 18);
    const seg4Geo = new THREE.CylinderGeometry(3.6, 4.1, 12, 18);
    const galleryGeo = new THREE.CylinderGeometry(5.4, 5.0, 1.4, 18);
    const lanternGlassGeo = new THREE.CylinderGeometry(3.1, 3.1, 5.8, 16);
    const roofGeo = new THREE.ConeGeometry(4.2, 6.2, 16);
    const beamGeo = new THREE.ConeGeometry(18, 220, 18, 1, true);
    beamGeo.translate(0, -110, 0);
    beamGeo.rotateX(Math.PI / 2);

    disposables.push(
      rockMat, whiteMat, redMat, glassLampMat, beamMat,
      rockGeo, seg1Geo, seg2Geo, seg3Geo, seg4Geo, galleryGeo, lanternGlassGeo, roofGeo, beamGeo
    );

    const rock = new THREE.Mesh(rockGeo, rockMat);
    rock.position.y = 8;
    const s1 = new THREE.Mesh(seg1Geo, whiteMat);
    s1.position.y = 22;
    const s2 = new THREE.Mesh(seg2Geo, redMat);
    s2.position.y = 37;
    const s3 = new THREE.Mesh(seg3Geo, whiteMat);
    s3.position.y = 51;
    const s4 = new THREE.Mesh(seg4Geo, redMat);
    s4.position.y = 64;
    const gallery = new THREE.Mesh(galleryGeo, blackEaveMat);
    gallery.position.y = 70.6;
    const lantern = new THREE.Mesh(lanternGlassGeo, glassLampMat);
    lantern.position.y = 74.2;
    const roof = new THREE.Mesh(roofGeo, redMat);
    roof.position.y = 80.2;

    // Rotating dual volumetric coastal searchlight beams
    const beaconPivot = new THREE.Group();
    beaconPivot.position.y = 74.2;
    const beamA = new THREE.Mesh(beamGeo, beamMat);
    const beamB = new THREE.Mesh(beamGeo, beamMat);
    beamB.rotation.y = Math.PI;
    beaconPivot.add(beamA, beamB);
    animatedBeacons.push(beaconPivot);

    lhGroup.add(rock, s1, s2, s3, s4, gallery, lantern, roof, beaconPivot);
    group.add(lhGroup);
  }
}

/**
 * Authentic Isle of Man TT Snaefell Mountain Course World (60.7km / 37.73-mile tribute):
 * - 3D sculpted emerald rolling Manx pastures, windswept golden-gorse & purple-heather moorland + 350m Snaefell peak
 * - Iconic Douglas TT Grandstand, pit-lane garages & Manx crimson/white Timing Tower at Glencrutchery Road
 * - Historic Ballaugh Bridge weathered stone arch parapets flanking the flying humpback jump
 * - Instanced whitewashed Manx cottages with dark slate roofs & glowing windows + Creg-ny-Baa Pub landmark
 * - Broadleaf woodland in lowland valleys (leaving the A18 Snaefell Mountain authentically tree-free!)
 * - Classic black-and-white Manx coastal lighthouse overlooking Ramsey Bay
 */
export function* buildIsleOfManWorld(
  spline: TrackSpline,
  group: THREE.Group,
  disposables: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[],
  rand: () => number,
  waterY: number,
  sceneryLod: SceneryLOD,
  kits: EnvironmentKitLoader,
  fullTerrain: boolean,
  manxModel = createManxTerrainModel(spline, waterY)
): Generator<void> {
  // 1. Dual-Layer 60.7km Isle of Man 3D Terrain:
  //    Layer A: Rolling lowland hills with a gap across the mountain viaduct.
  //    Layer B: Whole-island terrain carved below road corridors.
  const { centerX, centerZ, spanX, spanZ, rawY: computeRawManxY, viaductFactorAt, townGradeAt } = manxModel;

  const col = new THREE.Color();
  // Sunlit golden-hour British Isles vertex tinting (calibrated to multiply cleanly with manx-terrain.webp!)
  const shadeManx = (vx: number, vz: number, finalY: number, outArr: Float32Array | number[], baseIdx: number) => {
    const elev = finalY - waterY;
    const grain = ((Math.sin(vx * 0.055) * Math.cos(vz * 0.055)) * 0.5 + 0.5) * 0.09;
    const hedgerowPatch = ((Math.sin(vx * 0.011) * Math.sin(vz * 0.011)) * 0.5 + 0.5) * 0.11;
    if (elev < 3.0) {
      // Damp coastal shingle & weathered grey-brown tidal rock
      col.setRGB(0.42 + grain * 0.4, 0.44 + grain * 0.4, 0.46 + grain * 0.5);
    } else if (elev < 72) {
      // Sunlit Manx emerald meadows & golden gorse hedgerow patches
      col.setRGB(
        0.54 + grain * 0.7 + hedgerowPatch * 0.6,
        0.74 + grain * 0.8 + hedgerowPatch * 0.4,
        0.46 + grain * 0.4
      );
    } else if (elev < 195) {
      // Highland purple-heather & russet bracken moorland
      const m = clamp((elev - 72) / 123, 0, 1);
      col.setRGB(
        0.58 + m * 0.14 + grain,
        0.64 - m * 0.14 + grain * 0.7,
        0.52 + m * 0.14 + grain * 0.8
      );
    } else {
      // Wind-swept Snaefell granite & slate massif
      col.setRGB(0.56 + grain, 0.57 + grain, 0.62 + grain);
    }
    outArr[baseIdx] = col.r;
    outArr[baseIdx + 1] = col.g;
    outArr[baseIdx + 2] = col.b;
  };

  const manxAerial: AerialPerspectiveConfig = {
    mistColor: 0x8294ad,
    sunColor: 0xffc684,
    sunDir: getTrackLighting('manx').sunDir,
    baseHeight: waterY + 18,
    heightFalloff: 155,
    nearStart: 240,
    farEnd: 1750,
    maxDensity: 0.64,
    sunScatterStrength: 0.52,
  };

  const manxTerrainMat = new TriplanarTerrainMaterial('manx', manxAerial, fullTerrain);
  disposables.push(manxTerrainMat);

  yield;
  // Layer B: Macro 240x240 Whole-Island Massif + 621m Snaefell Summit (carved strictly >=14.5m below road!)
  const margin = 650;
  const widthX = spanX + margin * 2;
  const depthZ = spanZ + margin * 2;
  const segX = 240;
  const segZ = 240;
  const terrainGeo = new THREE.PlaneGeometry(widthX, depthZ, segX, segZ);
  terrainGeo.rotateX(-Math.PI / 2);

  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);
  const macroClearance = Math.max(spline.halfWidth + 95, (widthX / segX) * 1.65);

  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i) + centerX;
    const vz = posAttr.getZ(i) + centerZ;
    if (i && i % 8192 === 0) yield;
    const rawManxY = computeRawManxY(vx, vz);

    let finalY = rawManxY;
    const near = spline.getNearestRoadInfo(vx, vz, macroClearance + 145);
    if (near) {
      const blend = smoothstep(macroClearance, macroClearance + 140, near.dist);
      const carvedY = Math.min(rawManxY, near.y - near.bankDrop - 15.0);
      finalY = carvedY * (1 - blend) + rawManxY * blend;
    }

    posAttr.setXYZ(i, vx, finalY, vz);
    shadeManx(vx, vz, finalY, colors, i * 3);
  }

  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();
  const island = new THREE.Mesh(terrainGeo, manxTerrainMat);
  island.name = 'manx_island';
  group.add(island);
  disposables.push(terrainGeo);

  yield;
  const sampleIsland = createPlaneSampler(terrainGeo);
  // Layer A follows the lowlands and merges into the carved island at its edges.
  const ribStep = spline.sampleCount > 14000 ? 5 : 4;
  const ribIndices: number[] = [];
  for (let i = 0; i < spline.sampleCount; i += ribStep) ribIndices.push(i);
  const ribRows = ribIndices.length;
  // Separate the buried deck edge from the lawn. A single centre-to-lawn
  // triangle would cut straight through the girder beneath the apron.
  const latProfile = [-180, -135, -82, -48, -26, -15.5, -15, 0, 15, 15.5, 26, 48, 82, 135, 180];
  const cols = latProfile.length;

  const ribVertCount = (ribRows + 1) * cols;
  const ribPos = new Float32Array(ribVertCount * 3);
  const ribCol = new Float32Array(ribVertCount * 3);
  const ribUv = new Float32Array(ribVertCount * 2);
  const ribIdx: number[] = [];

  for (let r = 0; r <= ribRows; r++) {
    if (r && r % 1024 === 0) yield;
    const sampleIdx = ribIndices[r % ribRows];
    const s = spline.samples[sampleIdx];
    const bankDrop = spline.halfWidth * Math.sin(Math.abs(s.bank));
    const roadY = s.pos.y - bankDrop;
    const bedY = roadY - 10.5;
    const tg = townGradeAt(sampleIdx);
    const vf = viaductFactorAt(sampleIdx);
    const nextVf = viaductFactorAt(ribIndices[(r + 1) % ribRows]);
    const radial = ((s.pos.x - centerX) * s.flatRight.x + (s.pos.z - centerZ) * s.flatRight.z) / spanX;
    const absK = Math.abs(s.curvature);
    const turnSign = Math.sign(s.curvature); // >0 turning right => +lat is inside of curve
    const maxInsideSpan = absK > 0.002 ? Math.max(30, 0.72 / absK) : 180;
    const vUv = (r === ribRows ? spline.totalLength : s.s) / 90;

    for (let c = 0; c < cols; c++) {
      let lat = latProfile[c];
      // Prevent inner-wing self-folding on tight 180° hairpins!
      if (turnSign !== 0 && lat * turnSign > 0 && Math.abs(lat) > maxInsideSpan) {
        lat = Math.sign(lat) * maxInsideSpan;
      }
      const wx = s.pos.x + s.flatRight.x * lat;
      const wz = s.pos.z + s.flatRight.z * lat;

      const absLat = Math.abs(lat);
      const rawY = computeRawManxY(wx, wz);
      const innerY = lerp(bedY, Math.min(bedY, rawY), vf);
      // Retain the valley floor on both sides. Roll off earlier towards
      // open sea, leaving room for pasture on the inland side of the road.
      const coast = smoothstep(-0.05, 0.32, Math.sign(lat) * radial) * (1 - smoothstep(waterY, waterY + 12, rawY));
      const rise = Math.min(rawY, s.pos.y + (absLat - 28) * 0.28);
      const pasture = bedY + 5 + 3 * Math.sin(wx * 0.022) * Math.cos(wz * 0.019);
      const wing = lerp(Math.max(pasture, rise), rise, coast);
      let countryY = lerp(innerY, wing, smoothstep(28, 112, absLat));
      const near = absLat > 28 || tg > 0 ? spline.getNearestRoadInfo(wx, wz, 130) : null;
      if (near && absLat > 28) {
        const safeCap = near.y - near.bankDrop - 10.5;
        const clrBlend = smoothstep(spline.halfWidth + 20, spline.halfWidth + 75, near.dist);
        countryY = lerp(Math.min(countryY, safeCap), countryY, clrBlend);
      }

      let fy = countryY;
      if (tg > 0 && absLat < 135) {
        let townY = roadY - 4.1;
        if (absLat >= 15.5) {
          const lawn = 0.18 * Math.sin(wx * 0.061) * Math.cos(wz * 0.048);
          const rise = absLat <= 26 ? lerp(-0.55, -0.35, (absLat - 15.5) / 10.5)
            : lerp(-0.35, 0.45 + lawn, smoothstep(26, 48, absLat));
          townY = lerp(roadY + rise, countryY, smoothstep(48, 135, absLat));
        }
        fy = lerp(countryY, townY, tg);
      }

      // Sink the outer seam and the two ends into the actual macro mesh,
      // including shortened rows on the inside of a hairpin.
      const reach = lat * turnSign > 0 ? Math.min(maxInsideSpan, 180) : 180;
      const join = Math.max(smoothstep(reach * 0.48, reach, absLat), smoothstep(0.72, 0.975, vf));
      if (join > 0) fy = lerp(fy, (sampleIsland(wx, wz)?.y ?? rawY) - 2, join);
      // Apply after the seam blend too, including hairpins near another leg.
      if (near && near.dist < spline.halfWidth + 3) {
        const clearance = near.dist < spline.halfWidth + 1.2 ? 3.6 : 0.45;
        fy = Math.min(fy, near.y - near.bankDrop - clearance);
      }

      const vi = r * cols + c;
      ribPos[vi * 3] = wx;
      ribPos[vi * 3 + 1] = fy;
      ribPos[vi * 3 + 2] = wz;
      ribUv[vi * 2] = c / (cols - 1);
      ribUv[vi * 2 + 1] = vUv;
      shadeManx(wx, wz, fy, ribCol, vi * 3);
    }

    if (r < ribRows && vf < 0.98 && nextVf < 0.98) {
      for (let c = 0; c < cols - 1; c++) {
        const a = r * cols + c;
        const b = a + cols;
        ribIdx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
  }

  const ribGeo = new THREE.BufferGeometry();
  ribGeo.setAttribute('position', new THREE.BufferAttribute(ribPos, 3));
  ribGeo.setAttribute('color', new THREE.BufferAttribute(ribCol, 3));
  ribGeo.setAttribute('uv', new THREE.BufferAttribute(ribUv, 2));
  ribGeo.setIndex(ribIdx);
  ribGeo.computeVertexNormals();
  const hills = new THREE.Mesh(ribGeo, manxTerrainMat);
  hills.name = 'manx_hills';
  group.add(hills);
  disposables.push(ribGeo);

  yield;
  const sampleSurface = createManxSurfaceSampler(ribGeo, terrainGeo, waterY);
  const sites: { x: number; z: number; radius: number }[] = [];
  function reserve(group: THREE.Group) {
    const bounds = new THREE.Box3().setFromObject(group);
    const { x, z } = bounds.getCenter(new THREE.Vector3());
    sites.push({ x, z, radius: Math.hypot(bounds.max.x - x, bounds.max.z - z) });
  }
  // Shared Manx Architectural Materials backed by shared-trim.webp + normal map + aerial perspective
  const trimTex = loadWorldTexture('shared-trim', { repeatX: 1, repeatY: 1, anisotropy: 4 });
  const trimNorm = loadWorldTexture('shared-trim-norm', { repeatX: 1, repeatY: 1, anisotropy: 4 });
  const trimWallMat = new THREE.MeshStandardMaterial({
    map: trimTex,
    normalMap: trimNorm,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.82,
    metalness: 0.04,
  });
  applyAerialPerspective(trimWallMat, manxAerial, undefined, 'manx_trim');

  const whitewashMat = new THREE.MeshStandardMaterial({ color: 0xe8e2d5, roughness: 0.78, metalness: 0.04 });
  const slateRoofMat = new THREE.MeshStandardMaterial({ color: 0x262d38, roughness: 0.68, metalness: 0.15 });
  const manxCrimsonMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.48, metalness: 0.14 });
  const darkIronMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.52, metalness: 0.6 });
  const stoneWallMat = new THREE.MeshStandardMaterial({
    map: trimTex,
    normalMap: trimNorm,
    normalScale: new THREE.Vector2(1.05, 1.05),
    roughness: 0.90,
    metalness: 0.04,
  });
  applyAerialPerspective(whitewashMat, manxAerial, undefined, 'manx_arch');
  applyAerialPerspective(slateRoofMat, manxAerial, undefined, 'manx_arch');
  applyAerialPerspective(stoneWallMat, manxAerial, undefined, 'manx_trim');
  const warmWindowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xffdfa0).multiplyScalar(1.35),
    toneMapped: false,
  });
  const racingGoldMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xfacc15).multiplyScalar(1.35),
    toneMapped: false,
  });
  disposables.push(
    trimTex, trimNorm, trimWallMat,
    whitewashMat, slateRoofMat, manxCrimsonMat, darkIronMat, stoneWallMat, warmWindowMat, racingGoldMat
  );

  const basis = new THREE.Matrix4();

  // 2. Iconic Douglas TT Grandstand, Pit Garages & Manx Crimson-White Timing Tower (Glencrutchery Road, t=0.000!)
  const startF = spline.getFrameAtDistance(12);
  const gsGroup = new THREE.Group();
  gsGroup.position.copy(startF.pos);
  basis.makeBasis(startF.right, startF.up, startF.tangent.clone().negate());
  gsGroup.quaternion.setFromRotationMatrix(basis);

  const gsOffset = spline.halfWidth + 13.5;
  const gsBaseGeo = new THREE.BoxGeometry(11, 8.5, 68);
  const gsRoofGeo = new THREE.BoxGeometry(15.5, 1.2, 70);
  const gsFasciaGeo = new THREE.BoxGeometry(0.6, 1.8, 70.2);
  const gsLightGeo = new THREE.BoxGeometry(0.45, 0.45, 64);
  const gsPitGeo = new THREE.BoxGeometry(7.5, 4.8, 62);
  const towerBodyGeo = new THREE.BoxGeometry(7.2, 22, 7.2);
  const towerBandGeo = new THREE.BoxGeometry(7.6, 2.2, 7.6);
  const towerGlassGeo = new THREE.BoxGeometry(7.5, 3.6, 7.5);
  const towerRoofGeo = new THREE.BoxGeometry(8.6, 0.9, 8.6);
  disposables.push(
    gsBaseGeo, gsRoofGeo, gsFasciaGeo, gsLightGeo, gsPitGeo,
    towerBodyGeo, towerBandGeo, towerGlassGeo, towerRoofGeo
  );

  // Main covered spectator grandstand on right shoulder
  const gsBase = new THREE.Mesh(gsBaseGeo, slateRoofMat);
  gsBase.position.set(gsOffset + 3.5, 4.25, -8);
  const gsRoof = new THREE.Mesh(gsRoofGeo, darkIronMat);
  gsRoof.position.set(gsOffset + 1.5, 11.4, -8);
  const gsFascia = new THREE.Mesh(gsFasciaGeo, manxCrimsonMat);
  gsFascia.position.set(gsOffset - 6.1, 11.1, -8);
  const gsGlow = new THREE.Mesh(gsLightGeo, warmWindowMat);
  gsGlow.position.set(gsOffset - 5.2, 10.2, -8);
  const gsAccent = new THREE.Mesh(gsLightGeo, racingGoldMat);
  gsAccent.position.set(gsOffset - 6.3, 12.1, -8);

  // Opposite pit-lane garages & historic Douglas TT Timing Tower on left shoulder!
  const pitBlock = new THREE.Mesh(gsPitGeo, whitewashMat);
  pitBlock.position.set(-(gsOffset + 1.5), 2.4, -6);
  const pitRoof = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.7, 63), slateRoofMat);
  pitRoof.position.set(-(gsOffset + 1.5), 5.1, -6);
  const pitStripe = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.9, 62.4), manxCrimsonMat);
  pitStripe.position.set(-(gsOffset - 2.3), 4.6, -6);
  disposables.push(pitRoof.geometry, pitStripe.geometry);

  const towerBody = new THREE.Mesh(towerBodyGeo, whitewashMat);
  towerBody.position.set(-(gsOffset + 2.5), 11, -36);
  const towerBand = new THREE.Mesh(towerBandGeo, manxCrimsonMat);
  towerBand.position.set(-(gsOffset + 2.5), 15.6, -36);
  const towerGlass = new THREE.Mesh(towerGlassGeo, warmWindowMat);
  towerGlass.position.set(-(gsOffset + 2.5), 19.2, -36);
  const towerRoof = new THREE.Mesh(towerRoofGeo, slateRoofMat);
  towerRoof.position.set(-(gsOffset + 2.5), 22.3, -36);

  gsGroup.add(
    gsBase, gsRoof, gsFascia, gsGlow, gsAccent,
    pitBlock, pitRoof, pitStripe,
    towerBody, towerBand, towerGlass, towerRoof
  );
  // Continue the grandstand, pits and tower down to the valley floor.
  for (const block of [gsBase, pitBlock, towerBody]) {
    const { width, depth } = block.geometry.parameters;
    const foundation = new THREE.Mesh(new THREE.BoxGeometry(width, 18, depth), stoneWallMat);
    foundation.position.set(block.position.x, -8.95, block.position.z);
    gsGroup.add(foundation);
    disposables.push(foundation.geometry);
  }
  reserve(gsGroup);
  group.add(gsGroup);

  // 3. Historic Ballaugh Bridge Weathered Stone Parapets framing Jump Ramp #2 (t = 0.391..0.3926)
  const bbFrame = spline.getFrameAtDistance(forwardT(spline, 0.3918) * spline.totalLength);
  const bbGroup = new THREE.Group();
  bbGroup.position.copy(bbFrame.pos);
  basis.makeBasis(bbFrame.right, bbFrame.up, bbFrame.tangent.clone().negate());
  bbGroup.quaternion.setFromRotationMatrix(basis);

  const parapetGeo = new THREE.BoxGeometry(1.1, 3.6, 94);
  const copingGeo = new THREE.BoxGeometry(1.4, 0.38, 95);
  const pierButtGeo = new THREE.BoxGeometry(3.2, 18, 4.2);
  disposables.push(parapetGeo, copingGeo, pierButtGeo);
  for (const side of [-1, 1]) {
    const wall = new THREE.Mesh(parapetGeo, stoneWallMat);
    wall.position.set(side * (spline.halfWidth + 1.55), 1.6, 0);
    const coping = new THREE.Mesh(copingGeo, whitewashMat);
    coping.position.set(side * (spline.halfWidth + 1.55), 3.55, 0);
    const butt = new THREE.Mesh(pierButtGeo, stoneWallMat);
    butt.position.set(side * (spline.halfWidth + 2.2), -8.5, 0);
    bbGroup.add(wall, coping, butt);
  }
  reserve(bbGroup);
  addShadowCasters(group, bbGroup);

  // Iconic Creg-ny-Baa Pub Landmark perched overlooking the sweeping Creg-ny-Baa corner (t = 0.900)!
  const cnbFrame = spline.getFrameAtDistance(forwardT(spline, 0.900) * spline.totalLength);
  const cnbPos = cnbFrame.pos.clone().addScaledVector(cnbFrame.flatRight, spline.config.isReverseVariant ? 38 : -38);
  if (spline.minHorizontalDistanceToTrack(cnbPos.x, cnbPos.z) >= spline.halfWidth + 16) {
    const pubGroup = new THREE.Group();
    pubGroup.position.set(cnbPos.x, cnbFrame.pos.y - 2.5, cnbPos.z);
    pubGroup.rotation.y = Math.atan2(cnbFrame.tangent.x, cnbFrame.tangent.z);

    const pBody = new THREE.Mesh(new THREE.BoxGeometry(24, 11.5, 13), whitewashMat);
    pBody.position.y = 5.75;
    const pRoof = new THREE.Mesh(new THREE.ConeGeometry(16, 6.5, 4), slateRoofMat);
    pRoof.rotation.y = Math.PI / 4;
    pRoof.scale.set(1.22, 1, 0.72);
    pRoof.position.y = 14.75;
    const pFascia = new THREE.Mesh(new THREE.BoxGeometry(24.4, 1.5, 13.4), manxCrimsonMat);
    pFascia.position.y = 9.8;
    const pWin1 = new THREE.Mesh(new THREE.BoxGeometry(24.3, 1.5, 13.3), warmWindowMat);
    pWin1.position.y = 6.8;
    const pWin2 = new THREE.Mesh(new THREE.BoxGeometry(24.3, 1.5, 13.3), warmWindowMat);
    pWin2.position.y = 3.2;
    disposables.push(pBody.geometry, pRoof.geometry, pFascia.geometry, pWin1.geometry, pWin2.geometry);
    pubGroup.add(pBody, pRoof, pFascia, pWin1, pWin2);
    const base = new THREE.Mesh(new THREE.BoxGeometry(24.4, 22, 13.4), stoneWallMat);
    base.position.y = -10.95;
    disposables.push(base.geometry);
    pubGroup.add(base);
    reserve(pubGroup);
    group.add(pubGroup);
  }

  // 6. Classic Black-and-White Manx Coastal Lighthouses (Peel West Coast, Ramsey Bay & Douglas Head!)
  const glassLampMat = new THREE.MeshStandardMaterial({
    color: 0xdce7f0, roughness: 0.14, metalness: 0.25, envMapIntensity: 1.0,
  });
  glassLampMat.userData.preserveShader = true;
  const rockGeo = new THREE.CylinderGeometry(15, 24, 15, 12);
  remapGeometryUvBand(rockGeo, 0.18, 0.375, 9, 0.012);
  const towerGeo = new THREE.CylinderGeometry(3.8, 6.2, 54, 18);
  const blackBandGeo = new THREE.CylinderGeometry(4.6, 5.2, 13, 18);
  const lanternGeo = new THREE.CylinderGeometry(3.0, 3.0, 5.4, 16);
  const roofGeo = new THREE.ConeGeometry(4.0, 5.6, 16);
  disposables.push(glassLampMat, rockGeo, towerGeo, blackBandGeo, lanternGeo, roofGeo);

  for (const [lhT, lhOffset] of [
    [0.335, -140],
    [0.580, -135],
    [0.975, -165],
  ] as const) {
    const f = spline.getFrameAtDistance(forwardT(spline, lhT) * spline.totalLength);
    const lhPos = f.pos.clone().addScaledVector(f.flatRight, spline.config.isReverseVariant ? -lhOffset : lhOffset);
    if (spline.minHorizontalDistanceToTrack(lhPos.x, lhPos.z) < spline.halfWidth + 45) continue;

    const lhGroup = new THREE.Group();
    lhGroup.position.set(lhPos.x, sampleSurface(lhPos.x, lhPos.z)?.y ?? waterY, lhPos.z);

    const rock = new THREE.Mesh(rockGeo, stoneWallMat);
    rock.position.y = 7.5;
    const tower = new THREE.Mesh(towerGeo, whitewashMat);
    tower.position.y = 40;
    const band = new THREE.Mesh(blackBandGeo, darkIronMat);
    band.position.y = 43;
    const lantern = new THREE.Mesh(lanternGeo, glassLampMat);
    lantern.position.y = 69.5;
    const roof = new THREE.Mesh(roofGeo, darkIronMat);
    roof.position.y = 75.0;

    lhGroup.name = 'manx_lighthouse';
    lhGroup.add(rock, tower, band, lantern, roof);
    reserve(lhGroup);
    group.add(lhGroup);
  }

  // 4. Grounded Traditional Manx Stone & Lime-Plaster Cottages (Trim-sheet Georgian windows + Slate Gable Roofs!)
  const cotWallGeo = new THREE.BoxGeometry(1, 1, 1);
  remapGeometryUvBand(cotWallGeo, 0.375, 0.75, 1, 0.012); // Band 1: lime plaster + Georgian paned windows + stone plinth

  // Deep weathered dry-stone basement foundation skirt so NO cottage ever floats on sloped hillsides!
  const cotPlinthGeo = new THREE.BoxGeometry(1.02, 1, 1.02);
  remapGeometryUvBand(cotPlinthGeo, 0.18, 0.375, 1, 0.012); // Band 2: British dry-stone masonry

  // Authentic pitched British gable roof (triangular prism, NOT a floating pyramid UFO!)
  const roofShape = new THREE.Shape();
  roofShape.moveTo(-0.56, 0);
  roofShape.lineTo(0.56, 0);
  roofShape.lineTo(0, 0.52);
  roofShape.closePath();
  const cotRoofGeo = new THREE.ExtrudeGeometry(roofShape, { depth: 1.08, bevelEnabled: false });
  cotRoofGeo.translate(0, 0, -0.54);
  remapGeometryUvBand(cotRoofGeo, 0.75, 1.0, 1.2, 0.015); // Band 0: Welsh slate roof shingles

  const cotChimGeo = new THREE.BoxGeometry(0.15, 0.42, 0.15);
  remapGeometryUvBand(cotChimGeo, 0.18, 0.375, 0.5, 0.015);
  disposables.push(cotWallGeo, cotPlinthGeo, cotRoofGeo, cotChimGeo);

  const cottages = manxVillage(spline, rand, sampleSurface, waterY, sites, townGradeAt);
  const cotWallInst = new THREE.InstancedMesh(cotWallGeo, trimWallMat, cottages.length);
  const cotPlinthInst = new THREE.InstancedMesh(cotPlinthGeo, stoneWallMat, cottages.length);
  const cotRoofInst = new THREE.InstancedMesh(cotRoofGeo, trimWallMat, cottages.length);
  const cotChimInst = new THREE.InstancedMesh(cotChimGeo, stoneWallMat, cottages.length);
  const dummy = new THREE.Object3D();

  cottages.forEach((c, idx) => {
    dummy.rotation.set(0, c.rotY, 0);

    // Main 2-story Manx lime-plaster cottage body (Georgian paned windows baked cleanly into trim sheet)
    dummy.position.set(c.x, c.y + c.h * 0.5, c.z);
    dummy.scale.set(c.w, c.h, c.d);
    dummy.updateMatrix();
    cotWallInst.setMatrixAt(idx, dummy.matrix);

    const plinthH = c.y + 0.15 - (c.minY - 2.1);
    dummy.position.set(c.x, c.y - plinthH * 0.5 + 0.15, c.z);
    dummy.scale.set(c.w, plinthH, c.d);
    dummy.updateMatrix();
    cotPlinthInst.setMatrixAt(idx, dummy.matrix);

    // Pitched Welsh slate gable roof
    const roofH = c.h * 0.58;
    dummy.position.set(c.x, c.y + c.h - 0.08, c.z);
    dummy.scale.set(c.w, roofH, c.d);
    dummy.updateMatrix();
    cotRoofInst.setMatrixAt(idx, dummy.matrix);

    // Stone chimney perched cleanly on gable ridge
    dummy.position.set(c.x, c.y + c.h + roofH * 0.55, c.z);
    dummy.scale.set(c.w * 0.85, c.h, c.d * 0.85);
    dummy.updateMatrix();
    cotChimInst.setMatrixAt(idx, dummy.matrix);
  });
  cotWallInst.name = 'manx_cottages';
  cotPlinthInst.name = 'manx_plinths';
  addShadowCasters(group, cotWallInst, cotPlinthInst, cotRoofInst, cotChimInst);

  // Keep only a small instanced stand-in during decode. It never enters the
  // long-lived LOD registry and is retired atomically with the first tree mount.
  const { trees, shrubs } = manxPlantings(spline, rand, sampleSurface, waterY, sites);
  const fallbackGeo = new THREE.ConeGeometry(0.34, 1, 5).translate(0, 0.5, 0);
  const fallbackMat = new THREE.MeshLambertMaterial({ color: 0x35522b });
  const fallback = new THREE.InstancedMesh(fallbackGeo, fallbackMat, trees.length);
  fallback.name = 'manx_loading_trees';
  trees.forEach((matrix, i) => fallback.setMatrixAt(i, matrix));
  group.add(fallback);
  fallback.addEventListener('dispose', () => {
    fallbackGeo.dispose();
    fallbackMat.dispose();
  });
  void kits.mount('island_tree_01', trees, manxAerial, 'near', 0xffffff, () => {
    group.remove(fallback);
    fallback.dispose();
  });
  void kits.mount('shrub_04', shrubs, manxAerial, 'detail', 0xffffff);
}

/**
 * 怒江 72 拐 // G318 Yela Mountain & Nujiang Gorge Tibetan Highland World:
 * - Sculpted 200x200 ochre-terracotta Hengduan mountain canyon & snow-capped outer 360m peaks,
 *   with strict multi-tier roadbed carving (>= 9.5m below EVERY stacked switchback shelf -> 0% clipping!).
 * - Shimmering emerald-turquoise Nujiang River flowing through the central chasm beneath the red-steel Gorge Bridge.
 * - Fluttering 5-color Tibetan Prayer Flag spans strung high across Yela Pass & key switchback overlooks.
 * - Traditional Tibetan White Chorten (Stupa) with golden spire at Yela Mountain Pass & Tongni Overlook.
 * - Sparse weathered ochre boulders & high-altitude plateau scrub tufts (InstancedMesh).
 */
export function* buildNujiangGorgeWorld(
  spline: TrackSpline,
  group: THREE.Group,
  disposables: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[],
  rand: () => number,
  waterY: number,
  animatedUpdaters: ((dt: number, elapsed: number) => void)[],
  sceneryLod: SceneryLOD,
  kits: EnvironmentKitLoader,
  fullTerrain: boolean
): Generator<void> {
  // 1. Build fast 80m local spatial grid over all spline samples (stride 2) for multi-tier zero-clipping carving!
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const s of spline.samples) {
    if (s.pos.x < minX) minX = s.pos.x;
    if (s.pos.x > maxX) maxX = s.pos.x;
    if (s.pos.z < minZ) minZ = s.pos.z;
    if (s.pos.z > maxZ) maxZ = s.pos.z;
  }

  const cellSize = 80;
  const gridMap = new Map<number, number[]>();
  for (let i = 0; i < spline.sampleCount; i += 2) {
    const p = spline.samples[i].pos;
    const gx = Math.floor(p.x / cellSize);
    const gz = Math.floor(p.z / cellSize);
    const key = ((gx + 2048) << 12) | (gz + 2048);
    let bucket = gridMap.get(key);
    if (!bucket) {
      bucket = [];
      gridMap.set(key, bucket);
    }
    bucket.push(i);
  }

  const queryRoadEnvelope = (wx: number, wz: number): { minDist: number; strictSafeFloor: number; nearestY: number } => {
    const gx = Math.floor(wx / cellSize);
    const gz = Math.floor(wz / cellSize);
    let minDistSq = Infinity;
    let nearestY = 60;
    let strictSafeFloor = Infinity;
    const hardRadiusSq = (spline.halfWidth + 24) * (spline.halfWidth + 24);

    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const key = ((gx + ox + 2048) << 12) | (gz + oz + 2048);
        const bucket = gridMap.get(key);
        if (!bucket) continue;
        for (let k = 0; k < bucket.length; k++) {
          const s = spline.samples[bucket[k]];
          const dx = s.pos.x - wx;
          const dz = s.pos.z - wz;
          const dSq = dx * dx + dz * dz;
          if (dSq < minDistSq) {
            minDistSq = dSq;
            nearestY = s.pos.y;
          }
          if (dSq < hardRadiusSq) {
            const bankDrop = spline.halfWidth * Math.sin(Math.abs(s.bank));
            const floor = s.pos.y - bankDrop - 9.5;
            if (floor < strictSafeFloor) strictSafeFloor = floor;
          }
        }
      }
    }
    return {
      minDist: minDistSq === Infinity ? 999 : Math.sqrt(minDistSq),
      strictSafeFloor,
      nearestY,
    };
  };

  // 2. Sculpted 260x260 Eroded Hengduan Canyon & Layered Ridged Himalayan Massifs
  const margin = 460;
  const widthX = maxX - minX + margin * 2;
  const depthZ = maxZ - minZ + margin * 2;
  const centerX = (minX + maxX) * 0.5;
  const centerZ = (minZ + maxZ) * 0.5;
  const segs = 260;

  const terrGeo = new THREE.PlaneGeometry(widthX, depthZ, segs, segs);
  terrGeo.rotateX(-Math.PI / 2);
  const posAttr = terrGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);

  const cRiverBed = new THREE.Color(0x4b5c62);
  const cGorgeRock = new THREE.Color(0x887d73);
  const cOchreEarth = new THREE.Color(0xcab098);
  const cRustSlope = new THREE.Color(0xb8967c);
  const cAlpineSlate = new THREE.Color(0x959aa4);
  const cSnowPeak = new THREE.Color(0xb8bec8);
  const tmpColor = new THREE.Color();

  const evalTerrainHeight = (wx: number, wz: number): number => {
    const backdrop = smoothstep(-540, -800, wx) * smoothstep(-1060, -1320, wz);
    // Domain-warped coordinates break up regular grid-aligned sine blobs into organic eroded Himalayan spurs & gullies!
    const warpX = wx + Math.sin(wz * 0.0046 + 0.5) * 82 + Math.cos((wx - wz) * 0.0082) * 34;
    const warpZ = wz + Math.cos(wx * 0.0043 - 0.7) * 82 + Math.sin((wx + wz) * 0.0078) * 34;

    const a = Math.sin(warpX * 0.0031 + warpZ * 0.0024);
    const b = Math.cos(warpX * 0.0062 - warpZ * 0.0054 + 0.8);
    const c = Math.sin(warpX * 0.0128 + warpZ * 0.0112 - 0.4);
    const d = Math.cos(warpX * 0.0255 - warpZ * 0.0224 + 1.4);

    // Smooth-crested ridged multifractal octaves (sharp alpine spines without sharp C0 triangle-grid needle artifacts)
    const ridge1 = 1 - Math.sqrt(a * a + 0.055);
    const ridge2 = 1 - Math.sqrt(b * b + 0.045);
    const gully3 = 1 - Math.sqrt(c * c + 0.08);
    const crag4 = d * (0.55 + 0.45 * ridge2);

    const fbm =
      (ridge1 * ridge1 - 0.34) * 76 +
      (ridge2 * (0.45 + 0.55 * ridge1) - 0.28) * 42 +
      (gully3 - 0.45) * 19 +
      crag4 * 8.5 +
      Math.sin(wx * 0.0042) * Math.cos(wz * 0.0038) * 26;

    // Central Nujiang River Gorge carved deep below waterY=4 along x ≈ -85 (z < -180)
    const riverAxisX = -85 + Math.sin(wz * 0.0032) * 38;
    const distFromRiver = Math.abs(wx - riverAxisX);
    const northFactor = smoothstep(-80, -340, wz);
    const riverCarve = (1 - smoothstep(26, 145, distFromRiver)) * northFactor;

    // Domain-warped outer canyon rims so mountain walls have irregular rocky shoulders & side ravines instead of smooth ramps
    const slopeNorthToSouth = clamp((wz + 1220) / 1420, 0, 1.2) * 168;
    const rimEast = smoothstep(270, 880, wx + Math.sin(wz * 0.0055) * 75) * 188;
    const rimWest = smoothstep(-310, -920, wx + Math.cos(wz * 0.0051) * 75) * 194;
    const rimSouth = smoothstep(50, 520, wz + Math.sin(wx * 0.005) * 65) * 162;
    const rimNorth = smoothstep(-1160, -1660, wz + Math.cos(wx * 0.0048) * 70) * 195;

    let h = 14 + slopeNorthToSouth + rimEast + rimWest + rimSouth + rimNorth + fbm;
    // Subtle rocky bench terracing on high mountain slopes (authentic sedimentary Himalayan strata!)
    const rimWeight = smoothstep(80, 220, h);
    h += rimWeight * Math.sin(h * 0.14 + ridge2 * 3.0) * 3.2;

    if (backdrop > 0) {
      // Roll down behind a broad, asymmetric alpine massif before the mesh ends.
      const west = wx - (minX - margin), north = wz - (minZ - margin);
      const summit = Math.exp(-(((west - 155) / 135) ** 2 + ((north - 122) / 115) ** 2));
      const shoulder = Math.exp(-(((west - 78) / 80) ** 2 + ((north - 204) / 70) ** 2));
      const folds = Math.sin(warpX * 0.028 + warpZ * 0.019) * Math.cos(warpZ * 0.032 - warpX * 0.012);
      h += backdrop * (74 * summit + 62 * shoulder + 14 * folds
        - 76 * smoothstep(90, 0, west) - 65 * smoothstep(78, 0, north));
    }
    // Deepen the central Nujiang River gorge channel so turquoise water flows visibly down the canyon floor!
    h = h * (1 - riverCarve) + (waterY - 6.5) * riverCarve;

    const env = queryRoadEnvelope(wx, wz);
    const clearInner = spline.halfWidth + 15;
    const clearOuter = spline.halfWidth + 56;
    if (env.minDist < clearOuter) {
      const targetFloor =
        env.strictSafeFloor < Infinity ? env.strictSafeFloor : env.nearestY - 12.5;
      const blend = smoothstep(clearInner, clearOuter, env.minDist);
      h = Math.min(h, targetFloor + (Math.max(h, targetFloor) - targetFloor) * blend);
    }
    if (env.strictSafeFloor < Infinity) {
      h = Math.min(h, env.strictSafeFloor);
    }
    return h;
  };

  for (let i = 0; i < posAttr.count; i++) {
    const lx = posAttr.getX(i);
    const lz = posAttr.getZ(i);
    const wx = lx + centerX;
    const wz = lz + centerZ;
    if (i && i % 8192 === 0) yield;
    const h = evalTerrainHeight(wx, wz);
    posAttr.setY(i, h);

    // Rich Tibetan Hengduan elevation-stratified vertex coloring
    const patch = 0.5 + 0.5 * Math.sin(wx * 0.017 + wz * 0.014);
    if (h < 12) {
      tmpColor.copy(cRiverBed).lerp(cGorgeRock, clamp((h + 4) / 16, 0, 1));
    } else if (h < 58) {
      tmpColor.copy(cGorgeRock).lerp(cRustSlope, clamp((h - 12) / 46, 0, 1));
    } else if (h < 178) {
      tmpColor.copy(cRustSlope).lerp(cOchreEarth, patch * 0.72 + clamp((h - 58) / 140, 0, 0.28));
    } else if (h < 248) {
      tmpColor.copy(cOchreEarth).lerp(cAlpineSlate, clamp((h - 178) / 70, 0, 1));
    } else {
      tmpColor.copy(cAlpineSlate).lerp(cSnowPeak, clamp((h - 248) / 52, 0, 1));
    }
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }

  yield;
  const nujiangAerial: AerialPerspectiveConfig = {
    mistColor: 0x9c827b,
    sunColor: 0xffbc78,
    sunDir: getTrackLighting('nujiang').sunDir,
    baseHeight: waterY + 25,
    heightFalloff: 175,
    nearStart: 200,
    farEnd: 1550,
    maxDensity: 0.68,
    sunScatterStrength: 0.56,
  };

  const njTrimTex = loadWorldTexture('shared-trim', { repeatX: 1, repeatY: 1, anisotropy: 4 });
  const njTrimNorm = loadWorldTexture('shared-trim-norm', { repeatX: 1, repeatY: 1, anisotropy: 4 });

  terrGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrGeo.computeVertexNormals();
  const terrMat = new TriplanarTerrainMaterial('nujiang', nujiangAerial, fullTerrain);
  const terrain = createPlaneSampler(terrGeo, centerX, centerZ);
  const sampleMeshTerrainY = (x: number, z: number) => terrain(x, z)?.y ?? -Infinity;
  const rocks = gorgePlacements(spline, rand, sampleMeshTerrainY, waterY);
  const terrMesh = new THREE.Mesh(terrGeo, terrMat);
  terrMesh.name = 'nujiang_terrain';
  terrMesh.position.set(centerX, 0, centerZ);
  group.add(terrMesh);
  disposables.push(terrGeo, terrMat, njTrimTex, njTrimNorm);

  yield;
  // 3. Nujiang River Red-Steel Canyon Bridge (spanning the turquoise river at t = 0.498..0.528!)
  const bridgeRedMat = new THREE.MeshStandardMaterial({
    color: 0xb91c1c,
    metalness: 0.58,
    roughness: 0.36,
  });
  applyAerialPerspective(bridgeRedMat, nujiangAerial, undefined, 'nujiang_bridge');
  const cableSteelMat = new THREE.MeshStandardMaterial({
    color: 0xdbeafe,
    metalness: 0.85,
    roughness: 0.25,
  });
  const pylonGeo = new THREE.BoxGeometry(2.8, 72, 3.2);
  const crossGeo = new THREE.BoxGeometry(spline.roadWidth + 7.4, 2.8, 2.8);
  const cableGeo = new THREE.CylinderGeometry(0.16, 0.16, 1, 6);
  disposables.push(bridgeRedMat, cableSteelMat, pylonGeo, crossGeo, cableGeo);

  const basis = new THREE.Matrix4();
  const hw = spline.halfWidth;
  for (const towerT of [0.502, 0.526]) {
    const f = spline.getFrameAtDistance(forwardT(spline, towerT) * spline.totalLength);
    const tower = new THREE.Group();
    tower.position.set(f.pos.x, waterY, f.pos.z);
    basis.makeBasis(f.flatRight, new THREE.Vector3(0, 1, 0), f.tangent.clone().negate());
    tower.quaternion.setFromRotationMatrix(basis);

    const deckH = f.pos.y - waterY;
    for (const side of [-1, 1] as const) {
      const leg = new THREE.Mesh(pylonGeo, bridgeRedMat);
      leg.position.set(side * (hw + 2.6), 36, 0);
      tower.add(leg);
    }
    const lowCross = new THREE.Mesh(crossGeo, bridgeRedMat);
    lowCross.position.set(0, deckH + 17, 0);
    const topCross = new THREE.Mesh(crossGeo, bridgeRedMat);
    topCross.position.set(0, 68, 0);
    tower.add(lowCross, topCross);

    // Crisp fanned steel stay cables anchored cleanly outside road shoulders
    const upVec = new THREE.Vector3(0, 1, 0);
    for (const side of [-1, 1] as const) {
      for (const dir of [-1, 1] as const) {
        for (let c = 1; c <= 4; c++) {
          const topPt = new THREE.Vector3(side * (hw + 2.4), 66 - c * 4.8, 0);
          const botPt = new THREE.Vector3(side * (hw + 1.4), deckH + 0.8, dir * (c * 14));
          const span = botPt.clone().sub(topPt);
          const len = span.length();
          const cable = new THREE.Mesh(cableGeo, cableSteelMat);
          cable.position.copy(topPt).addScaledVector(span, 0.5);
          cable.scale.set(1, len, 1);
          cable.quaternion.setFromUnitVectors(upVec, span.normalize());
          tower.add(cable);
        }
      }
    }
    addShadowCasters(group, tower);
  }

  // A through truss follows the actual deck, even on the reversed route.
  const members: THREE.Matrix4[] = [];
  const member = new THREE.Object3D();
  const axis = new THREE.Vector3(0, 1, 0);
  const span = new THREE.Vector3();
  const brace = (a: THREE.Vector3, b: THREE.Vector3, thickness: number) => {
    span.subVectors(b, a);
    member.position.lerpVectors(a, b, 0.5);
    member.scale.set(thickness, span.length(), thickness);
    member.quaternion.setFromUnitVectors(axis, span.normalize());
    member.updateMatrix();
    members.push(member.matrix.clone());
  };
  const bays = Math.ceil(0.024 * spline.totalLength / 14);
  const anchor = (i: number, side: number, height: number) => {
    const t = forwardT(spline, 0.502 + i * 0.024 / bays);
    const f = spline.getFrameAtDistance(t * spline.totalLength);
    return f.pos.clone().addScaledVector(f.right, side * (hw + 2.65)).addScaledVector(f.up, height);
  };
  for (let i = 0; i < bays; i++) {
    for (const side of [-1, 1]) {
      const a = anchor(i, side, -0.45), b = anchor(i + 1, side, -0.45);
      const c = anchor(i, side, 10.8), d = anchor(i + 1, side, 10.8);
      brace(a, b, 1.4);
      brace(c, d, 0.64);
      brace(a, c, 0.55);
      brace(a, d, 0.36);
      brace(c, b, 0.36);
      brace(c, anchor(i + 1, -side, 10.8), 0.35);
    }
    brace(anchor(i, -1, 10.8), anchor(i, 1, 10.8), 0.55);
  }
  const memberGeo = new THREE.BoxGeometry();
  const truss = new THREE.InstancedMesh(memberGeo, bridgeRedMat, members.length);
  truss.name = 'nujiang_red_truss';
  members.forEach((matrix, i) => truss.setMatrixAt(i, matrix));
  addShadowCasters(group, truss);
  disposables.push(memberGeo);

  // 4. Fluttering 5-Color Tibetan Prayer Flag Spans (batched into 1 GPU-animated InstancedMesh: 90 DC -> 1 DC!)
  const poleWoodMat = new THREE.MeshStandardMaterial({
    color: 0x5c4033,
    roughness: 0.9,
    metalness: 0.05,
  });
  const ropeMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0 });
  const flagColors = [0x1d4ed8, 0xf8fafc, 0xdc2626, 0x16a34a, 0xeab308]; // Traditional Tibetan Blue-White-Red-Green-Yellow
  const flagTimeUniform = { value: 0 };
  const flagMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.72,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  flagMat.userData.preserveShader = true;
  flagMat.onBeforeCompile = (shader) => {
    shader.uniforms.uFlagTime = flagTimeUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute float aFlagPhase;
uniform float uFlagTime;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
float flagSwing = sin(uFlagTime * 4.2 + aFlagPhase + position.x * 1.4) * 0.22 * clamp(-position.y / 1.65, 0.0, 1.0);
transformed.z += flagSwing * 1.15;
transformed.y += abs(flagSwing) * 0.12;`
      );
  };
  flagMat.customProgramCacheKey = () => 'nujiang_prayer_flag_v1';

  const flagPoleGeo = new THREE.CylinderGeometry(0.18, 0.24, 15.0, 7);
  const flagGeo = new THREE.PlaneGeometry(1.35, 1.65, 1, 3);
  flagGeo.translate(0, -0.825, 0); // Pivot at top edge so flags flutter downward naturally!
  const ropeGeo = new THREE.CylinderGeometry(0.04, 0.04, spline.roadWidth + 2.4, 6);
  ropeGeo.rotateZ(Math.PI / 2);
  disposables.push(poleWoodMat, ropeMat, flagMat, flagPoleGeo, flagGeo, ropeGeo);

  const flagSpanTs = [0.010, 0.150, 0.308, 0.468, 0.725, 0.968];
  const numFlagsPerSpan = 15;
  const totalFlags = flagSpanTs.length * numFlagsPerSpan;
  const flagPhases = new Float32Array(totalFlags);
  const flagInst = new THREE.InstancedMesh(flagGeo, flagMat, totalFlags);
  const flagDummy = new THREE.Object3D();
  const flagColorTmp = new THREE.Color();
  const spanQuat = new THREE.Quaternion();
  const flagLocalPos = new THREE.Vector3();
  let flagIdx = 0;

  for (const [idx, flagT] of flagSpanTs.entries()) {
    const f = spline.getFrameAtDistance(forwardT(spline, flagT) * spline.totalLength);
    const spanGroup = new THREE.Group();
    spanGroup.position.copy(f.pos);
    basis.makeBasis(f.right, f.up, f.tangent.clone().negate());
    spanQuat.setFromRotationMatrix(basis);
    spanGroup.quaternion.copy(spanQuat);

    for (const side of [-1, 1] as const) {
      const pole = new THREE.Mesh(flagPoleGeo, poleWoodMat);
      pole.position.set(side * (hw + 1.08), 7.38, 0);
      spanGroup.add(pole);
    }

    const rope = new THREE.Mesh(ropeGeo, ropeMat);
    rope.position.set(0, 14.2, 0);
    spanGroup.add(rope);
    group.add(spanGroup);

    const totalW = spline.roadWidth + 1.6;
    for (let k = 0; k < numFlagsPerSpan; k++) {
      const u = (k + 0.5) / numFlagsPerSpan;
      const fx = (u - 0.5) * totalW;
      const sag = Math.sin(u * Math.PI) * 1.15;
      flagLocalPos.set(fx, 14.2 - sag, 0).applyQuaternion(spanQuat).add(f.pos);
      flagDummy.position.copy(flagLocalPos);
      flagDummy.quaternion.copy(spanQuat);
      flagDummy.scale.set(1, 1, 1);
      flagDummy.updateMatrix();
      flagInst.setMatrixAt(flagIdx, flagDummy.matrix);
      flagColorTmp.setHex(flagColors[(k + idx) % flagColors.length]);
      flagInst.setColorAt(flagIdx, flagColorTmp);
      flagPhases[flagIdx] = idx * 1.7 + k * 0.55;
      flagIdx++;
    }
  }
  flagGeo.setAttribute('aFlagPhase', new THREE.InstancedBufferAttribute(flagPhases, 1));
  flagInst.instanceMatrix.needsUpdate = true;
  if (flagInst.instanceColor) flagInst.instanceColor.needsUpdate = true;
  flagInst.computeBoundingSphere();
  group.add(flagInst);
  animatedUpdaters.push((_dt, elapsed) => {
    flagTimeUniform.value = elapsed;
  });

  // 5. Sculpted Multi-Tier Tibetan White Chorten (Stupa) Landmarks at Yela Pass & Tongni Overlook!
  const stupaWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xe9e4db,
    roughness: 0.84,
    metalness: 0.04,
  });
  const stupaStoneMat = new THREE.MeshStandardMaterial({
    map: njTrimTex,
    normalMap: njTrimNorm,
    normalScale: new THREE.Vector2(1.0, 1.0),
    color: 0x9c8e80,
    roughness: 0.90,
    metalness: 0.05,
  });
  const stupaGoldMat = new THREE.MeshStandardMaterial({
    color: 0xeab308,
    emissive: 0x854d0e,
    emissiveIntensity: 0.14,
    metalness: 0.84,
    roughness: 0.26,
  });
  const stupaRedMat = new THREE.MeshStandardMaterial({ color: 0x8c2420, roughness: 0.72, metalness: 0.06 });
  applyAerialPerspective(stupaWhiteMat, nujiangAerial, undefined, 'stupa_w');
  applyAerialPerspective(stupaStoneMat, nujiangAerial, undefined, 'stupa_s');
  applyAerialPerspective(stupaRedMat, nujiangAerial, undefined, 'stupa_r');

  // Retaining mountain-stone terrace + 3-stepped masonry throne + sculpted LatheGeometry bumpa & 13-ring spire
  const sTerraceGeo = new THREE.BoxGeometry(11.4, 5.6, 11.4);
  const sStep1Geo = new THREE.BoxGeometry(8.6, 1.5, 8.6);
  const sRedBandGeo = new THREE.BoxGeometry(8.8, 0.34, 8.8);
  const sStep2Geo = new THREE.BoxGeometry(7.2, 1.15, 7.2);
  const sStep3Geo = new THREE.BoxGeometry(5.9, 0.85, 5.9);
  const sHarmikaGeo = new THREE.BoxGeometry(2.55, 1.15, 2.55);
  const sHarmikaCapGeo = new THREE.BoxGeometry(3.05, 0.28, 3.05);
  const sNicheGeo = new THREE.BoxGeometry(1.15, 1.75, 0.28);
  const sBollardGeo = new THREE.BoxGeometry(0.65, 1.05, 0.65);

  // Classical curved Tibetan bell-shaped bumpa (vase dome)
  const bumpaProfile: THREE.Vector2[] = [
    new THREE.Vector2(2.75, 0.0),
    new THREE.Vector2(2.45, 0.35),
    new THREE.Vector2(2.22, 0.78),
    new THREE.Vector2(2.58, 1.65),
    new THREE.Vector2(2.82, 2.65),
    new THREE.Vector2(2.68, 3.55),
    new THREE.Vector2(2.20, 4.25),
    new THREE.Vector2(1.52, 4.65),
    new THREE.Vector2(1.38, 4.85),
  ];
  const sBumpaGeo = new THREE.LatheGeometry(bumpaProfile, 24);

  // Authentic 13-ring conical chokhor spire + lotus parasol + finial
  const spireProfile: THREE.Vector2[] = [new THREE.Vector2(1.22, 0.0)];
  for (let r = 0; r < 13; r++) {
    const u0 = r / 13;
    const u1 = (r + 0.55) / 13;
    const u2 = (r + 1) / 13;
    const radOuter = 1.16 * (1 - u0 * 0.72);
    const radInner = radOuter * 0.84;
    spireProfile.push(
      new THREE.Vector2(radOuter, u0 * 3.85),
      new THREE.Vector2(radOuter, u1 * 3.85),
      new THREE.Vector2(radInner, u2 * 3.85)
    );
  }
  spireProfile.push(
    new THREE.Vector2(0.82, 4.02),
    new THREE.Vector2(0.96, 4.24),
    new THREE.Vector2(0.32, 4.55),
    new THREE.Vector2(0.42, 4.92),
    new THREE.Vector2(0.12, 5.45),
    new THREE.Vector2(0.01, 5.75)
  );
  const sSpireGeo = new THREE.LatheGeometry(spireProfile, 20);

  disposables.push(
    stupaWhiteMat,
    stupaStoneMat,
    stupaGoldMat,
    stupaRedMat,
    sTerraceGeo,
    sStep1Geo,
    sRedBandGeo,
    sStep2Geo,
    sStep3Geo,
    sHarmikaGeo,
    sHarmikaCapGeo,
    sNicheGeo,
    sBollardGeo,
    sBumpaGeo,
    sSpireGeo
  );

  for (const [stupaT, side] of [
    [0.014, 1],
    [0.304, 1],
    [0.985, -1],
  ] as const) {
    const f = spline.getFrameAtDistance(forwardT(spline, stupaT) * spline.totalLength);
    const outward = spline.config.isReverseVariant ? -side : side;
    // Sit on the flatter part of the existing shelf. A centre-only sample
    // can bury the uphill steps where the canyon starts to rise.
    const pos = f.pos.clone().addScaledVector(f.flatRight, outward * (hw + 17));
    if (spline.minHorizontalDistanceToTrack(pos.x, pos.z) < hw + 15) continue;
    const stupa = new THREE.Group();
    stupa.name = 'nujiang_chorten';
    stupa.rotation.y = Math.atan2(-f.flatRight.x * outward, -f.flatRight.z * outward);
    const probe = new THREE.Vector3();
    let low = Infinity, high = -Infinity;
    for (const dx of [-5.7, 0, 5.7]) for (const dz of [-5.7, 0, 5.7]) {
      probe.set(dx, 0, dz).applyQuaternion(stupa.quaternion).add(pos);
      const y = sampleMeshTerrainY(probe.x, probe.z);
      low = Math.min(low, y);
      high = Math.max(high, y);
    }
    if (low <= waterY) continue;
    stupa.position.set(pos.x, high, pos.z);

    const terrace = new THREE.Mesh(sTerraceGeo, stupaStoneMat);
    const height = Math.max(5.6, high - low + 1.4);
    terrace.scale.y = height / 5.6;
    terrace.position.y = 0.4 - height / 2;
    terrace.castShadow = terrace.receiveShadow = true;
    const step1 = new THREE.Mesh(sStep1Geo, stupaWhiteMat);
    step1.position.y = 1.15;
    step1.castShadow = step1.receiveShadow = true;
    const redBand = new THREE.Mesh(sRedBandGeo, stupaRedMat);
    redBand.position.y = 1.92;
    const step2 = new THREE.Mesh(sStep2Geo, stupaWhiteMat);
    step2.position.y = 2.62;
    const step3 = new THREE.Mesh(sStep3Geo, stupaWhiteMat);
    step3.position.y = 3.62;
    const bumpa = new THREE.Mesh(sBumpaGeo, stupaWhiteMat);
    bumpa.position.y = 4.02;
    bumpa.castShadow = bumpa.receiveShadow = true;
    const niche = new THREE.Mesh(sNicheGeo, stupaGoldMat);
    niche.position.set(0, 6.45, 2.74);
    const harmika = new THREE.Mesh(sHarmikaGeo, stupaRedMat);
    harmika.position.y = 9.42;
    const harmikaCap = new THREE.Mesh(sHarmikaCapGeo, stupaGoldMat);
    harmikaCap.position.y = 10.12;
    const spire = new THREE.Mesh(sSpireGeo, stupaGoldMat);
    spire.position.y = 10.26;
    stupa.add(terrace, step1, redBand, step2, step3, bumpa, niche, harmika, harmikaCap, spire);

    for (const bx of [-4.9, 4.9]) {
      for (const bz of [-4.9, 4.9]) {
        const bollard = new THREE.Mesh(sBollardGeo, stupaStoneMat);
        bollard.position.set(bx, 0.92, bz);
        stupa.add(bollard);
      }
    }
    group.add(stupa);
  }

  void kits.mount('mountainside', rocks.mountainside, nujiangAerial, 'mid', 0xffc69e);
  void kits.mount('coastal_cliff_01', rocks.coastal, nujiangAerial, 'mid', 0xffddbb);
  void kits.mount('boulder_01', rocks.boulders, nujiangAerial, 'near', 0xffc399);

  // Weathered Sichuan-Tibet highway concrete rock-fall retaining buttresses (Band 3 of shared-trim.webp)
  const retainGeo = new THREE.BoxGeometry(1.6, 4.6, 12.0);
  remapGeometryUvBand(retainGeo, 0.0, 0.18, 1.8, 0.015);
  const retainMat = new THREE.MeshStandardMaterial({
    map: njTrimTex,
    normalMap: njTrimNorm,
    normalScale: new THREE.Vector2(1.1, 1.1),
    color: 0xd6c7b8,
    roughness: 0.88,
    metalness: 0.05,
  });
  applyAerialPerspective(retainMat, nujiangAerial, undefined, 'nujiang_trim');
  disposables.push(retainGeo, retainMat);

  const dummy = new THREE.Object3D();

  // Place weathered Sichuan-Tibet highway concrete rock-fall retaining buttresses along mountain bends
  const retainMatrices: THREE.Matrix4[] = [];
  const retainQuat = new THREE.Quaternion();
  const negTanRet = new THREE.Vector3();
  for (let s = 40; s < spline.totalLength - 40; s += 26) {
    const f = spline.getFrameAtDistance(s);
    if (Math.abs(f.curvature) < 0.0025 && (Math.floor(s / 26) % 2 !== 0)) continue;
    negTanRet.copy(f.tangent).negate();
    basis.makeBasis(f.right, f.up, negTanRet);
    retainQuat.setFromRotationMatrix(basis);

    // Check which side has rising mountain slope and hug that shoulder with a concrete retaining wall
    for (const side of [-1, 1] as const) {
      const rx = f.pos.x + f.flatRight.x * side * (hw + 2.8);
      const rz = f.pos.z + f.flatRight.z * side * (hw + 2.8);
      const probeX = f.pos.x + f.flatRight.x * side * (hw + 22);
      const probeZ = f.pos.z + f.flatRight.z * side * (hw + 22);
      if (sampleMeshTerrainY(probeX, probeZ) < f.pos.y + 1.5 ||
          sampleMeshTerrainY(rx, rz) < f.pos.y - 1) continue;
      if (spline.minHorizontalDistanceToTrack(rx, rz) < hw + 1.9) continue;

      dummy.position.set(rx, f.pos.y + 1.2, rz);
      dummy.quaternion.copy(retainQuat);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      retainMatrices.push(dummy.matrix.clone());
    }
  }
  if (retainMatrices.length > 0) {
    const rBuckets = buildSpatialInstancedBuckets(retainGeo, retainMat, retainMatrices, {
      cellSize: 450,
      boundsPadding: 4.0,
      parent: group,
      namePrefix: 'nj_retaining',
    });
    rBuckets.meshes.forEach(castSunShadow);
    sceneryLod.addInstancedBuckets(rBuckets.meshes, 'near');
  }
}

/**
 * 极光星湾 24 弯迷宫 // AURORA FJORD ARCHIPELAGO (20.8 km Radial Starfish Drift Labyrinth):
 * - Sculpted 220x220 dark volcanic basalt sea-peninsulas rising out of shimmering sapphire Arctic fjords,
 *   with a towering 210m snow-crowned central caldera volcano and zero-clipping multi-sample roadbed carving (>= 9.5m).
 * - 3 animated emerald-cyan-violet Aurora Borealis curtains shimmering softly across the Nordic night sky!
 * - Instanced Nordic red-timber Rorbuer coastal cabins with warm glowing windows, snow-dusted spruce pines,
 *   dark basalt sea stacks jutting out of the fjord inlets, and a rotating headland lighthouse!
 */
function buildAuroraFjordWorld(
  spline: TrackSpline,
  group: THREE.Group,
  disposables: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[],
  rand: () => number,
  waterY: number,
  animatedBeacons: THREE.Object3D[],
  animatedAuroras: { mesh: THREE.Mesh; baseY: number; phase: number }[]
): void {
  // 1. Fast 90m local spatial grid over all spline samples (stride 2) for strict zero-clipping peninsula carving!
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const s of spline.samples) {
    if (s.pos.x < minX) minX = s.pos.x;
    if (s.pos.x > maxX) maxX = s.pos.x;
    if (s.pos.z < minZ) minZ = s.pos.z;
    if (s.pos.z > maxZ) maxZ = s.pos.z;
  }

  const cellSize = 90;
  const gridMap = new Map<number, number[]>();
  for (let i = 0; i < spline.sampleCount; i += 2) {
    const p = spline.samples[i].pos;
    const gx = Math.floor(p.x / cellSize);
    const gz = Math.floor(p.z / cellSize);
    const key = ((gx + 2048) << 12) | (gz + 2048);
    let b = gridMap.get(key);
    if (!b) {
      b = [];
      gridMap.set(key, b);
    }
    b.push(i);
  }

  const hw = spline.halfWidth;
  const queryRoadEnvelope = (wx: number, wz: number) => {
    const gx = Math.floor(wx / cellSize);
    const gz = Math.floor(wz / cellSize);
    let minDistSq = Infinity;
    let nearestY = 30;
    let strictSafeFloor = Infinity;
    const hardRadiusSq = (hw + 24) * (hw + 24);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const bucket = gridMap.get(((gx + ox + 2048) << 12) | (gz + oz + 2048));
        if (!bucket) continue;
        for (let k = 0; k < bucket.length; k++) {
          const s = spline.samples[bucket[k]];
          const dx = s.pos.x - wx;
          const dz = s.pos.z - wz;
          const dSq = dx * dx + dz * dz;
          if (dSq < minDistSq) {
            minDistSq = dSq;
            nearestY = s.pos.y;
          }
          if (dSq < hardRadiusSq) {
            const bankDrop = hw * Math.sin(Math.abs(s.bank));
            const floor = s.pos.y - bankDrop - 9.5;
            if (floor < strictSafeFloor) strictSafeFloor = floor;
          }
        }
      }
    }
    return {
      minDist: minDistSq === Infinity ? 999 : Math.sqrt(minDistSq),
      strictSafeFloor,
      nearestY,
    };
  };

  // 2. Sculpted 220x220 Basalt Fjord Archipelago + Central Snow-Crowned Caldera Volcano
  const margin = 520;
  const widthX = maxX - minX + margin * 2;
  const depthZ = maxZ - minZ + margin * 2;
  const centerX = (minX + maxX) * 0.5;
  const centerZ = (minZ + maxZ) * 0.5;
  const segs = 220;

  const terrGeo = new THREE.PlaneGeometry(widthX, depthZ, segs, segs);
  terrGeo.rotateX(-Math.PI / 2);
  const posAttr = terrGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);
  const terrHeights = new Float32Array((segs + 1) * (segs + 1));

  const cSeabed = new THREE.Color(0x0c1520);
  const cBasalt = new THREE.Color(0x1f2835);
  const cNordicMoss = new THREE.Color(0x26443a);
  const cGlacialSlate = new THREE.Color(0x475a72);
  const cSnow = new THREE.Color(0xe2eefc);
  const tmpColor = new THREE.Color();

  // Central snow-crowned caldera summit sits safely inside the ring of inner valleys around (-120, -240)
  const hubX = -120;
  const hubZ = -240;

  for (let i = 0; i < posAttr.count; i++) {
    const wx = posAttr.getX(i) + centerX;
    const wz = posAttr.getZ(i) + centerZ;
    const env = queryRoadEnvelope(wx, wz);

    const fbm =
      Math.sin(wx * 0.0036) * Math.cos(wz * 0.0034) * 32 +
      Math.sin(wx * 0.0092 + 1.1) * Math.sin(wz * 0.0088 + 0.6) * 14 +
      Math.cos((wx - wz) * 0.017) * 6;

    // Central caldera volcanic massif rising majestically between the 11 starfish fingers!
    const distHub = Math.hypot(wx - hubX, wz - hubZ);
    const hubPeak = Math.exp(-(distHub * distHub) / (340 * 340)) * 225;

    // Distant fjord mountain ring framing the northern/eastern/western horizon across the water
    const distEdge = Math.hypot((wx - centerX) / (widthX * 0.44), (wz - centerZ) / (depthZ * 0.44));
    const outerFjordRim = smoothstep(0.92, 1.24, distEdge) * (155 + Math.max(0, fbm * 1.4));

    // Sea inlets naturally stay submerged (below waterY=0) between fingers unless near central caldera or fjord rim,
    // while gentle rocky shelves rise modestly beneath peninsula road corridors!
    const peninsulaShelf =
      env.minDist < 120 ? (1 - smoothstep(32, 120, env.minDist)) * Math.max(0, env.nearestY - 12) : 0;

    let h = waterY - 10 + hubPeak + outerFjordRim + peninsulaShelf + fbm * 0.42;

    // Strict multi-sample zero-clipping road corridor carve (>= 9.5m below every road deck!)
    const clearInner = hw + 15;
    const clearOuter = hw + 58;
    if (env.minDist < clearOuter) {
      const targetFloor = env.strictSafeFloor < Infinity ? env.strictSafeFloor : env.nearestY - 12.5;
      const blend = smoothstep(clearInner, clearOuter, env.minDist);
      h = Math.min(h, targetFloor + (Math.max(h, targetFloor) - targetFloor) * blend);
    }
    if (env.strictSafeFloor < Infinity) {
      h = Math.min(h, env.strictSafeFloor);
    }

    posAttr.setY(i, h);
    terrHeights[i] = h;

    const mossMix = 0.5 + 0.5 * Math.sin(wx * 0.014 + wz * 0.011);
    if (h < 4) {
      tmpColor.copy(cSeabed).lerp(cBasalt, clamp((h + 8) / 12, 0, 1));
    } else if (h < 56) {
      tmpColor.copy(cBasalt).lerp(cNordicMoss, mossMix * 0.65);
    } else if (h < 122) {
      tmpColor.copy(cNordicMoss).lerp(cGlacialSlate, clamp((h - 56) / 66, 0, 1));
    } else {
      tmpColor.copy(cGlacialSlate).lerp(cSnow, clamp((h - 122) / 48, 0, 1));
    }
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }

  terrGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrGeo.computeVertexNormals();
  const terrMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.08,
  });
  const terrMesh = new THREE.Mesh(terrGeo, terrMat);
  terrMesh.position.set(centerX, 0, centerZ);
  group.add(terrMesh);
  disposables.push(terrGeo, terrMat);

  const sampleMeshY = (wx: number, wz: number): number => {
    const fx = ((wx - (centerX - widthX * 0.5)) / widthX) * segs;
    const fz = ((wz - (centerZ - depthZ * 0.5)) / depthZ) * segs;
    const ix = clamp(Math.floor(fx), 0, segs - 1);
    const iz = clamp(Math.floor(fz), 0, segs - 1);
    const tx = clamp(fx - ix, 0, 1);
    const tz = clamp(fz - iz, 0, 1);
    const stride = segs + 1;
    const h00 = terrHeights[iz * stride + ix];
    const h10 = terrHeights[iz * stride + ix + 1];
    const h01 = terrHeights[(iz + 1) * stride + ix];
    const h11 = terrHeights[(iz + 1) * stride + ix + 1];
    return (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
  };

  // 3. Animated Shimmering Aurora Borealis Sky Curtains (Soft Gaussian-feathered vertical rays -> ZERO hard plane edges!)
  const aurCanvas = document.createElement('canvas');
  aurCanvas.width = 512;
  aurCanvas.height = 256;
  const aurCtx = aurCanvas.getContext('2d')!;
  aurCtx.fillStyle = '#000000';
  aurCtx.fillRect(0, 0, 512, 256);
  // Draw soft vertical aurora ray curtains tapering cleanly to 0 at all 4 canvas edges
  for (let x = 24; x < 488; x += 5) {
    const u = x / 512;
    const hMask = Math.pow(Math.sin(u * Math.PI), 2.4);
    const rayNoise = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(x * 0.13) * Math.cos(x * 0.047 + 1.2));
    const alpha = hMask * rayNoise * 0.52;
    if (alpha < 0.01) continue;
    const g = aurCtx.createLinearGradient(0, 256, 0, 0);
    g.addColorStop(0.0, 'rgba(0,0,0,0)');
    g.addColorStop(0.18, `rgba(0, 255, 175, ${(alpha * 0.95).toFixed(3)})`);
    g.addColorStop(0.42, `rgba(0, 220, 255, ${(alpha * 0.72).toFixed(3)})`);
    g.addColorStop(0.72, `rgba(147, 51, 234, ${(alpha * 0.36).toFixed(3)})`);
    g.addColorStop(1.0, 'rgba(0,0,0,0)');
    aurCtx.fillStyle = g;
    aurCtx.fillRect(x, 0, 6, 256);
  }
  const aurTex = new THREE.CanvasTexture(aurCanvas);
  aurTex.colorSpace = THREE.SRGBColorSpace;
  disposables.push(aurTex);

  const aurConfigs = [
    { x: centerX - 180, y: 460, z: centerZ - 1650, rotY: 0.12, span: 3400, height: 420, phase: 0.0 },
    { x: centerX + 780, y: 520, z: centerZ - 1150, rotY: -0.58, span: 3000, height: 380, phase: 2.1 },
    { x: centerX - 1020, y: 490, z: centerZ - 520, rotY: 0.78, span: 2900, height: 370, phase: 4.3 },
  ];

  for (const ac of aurConfigs) {
    const aSegs = 48;
    const aGeo = new THREE.PlaneGeometry(ac.span, ac.height, aSegs, 8);
    const aPos = aGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < aPos.count; i++) {
      const lx = aPos.getX(i);
      const u = lx / ac.span + 0.5;
      // Gentle, broad sky-curtain undulation (no sharp self-folding creases)
      const waveZ = Math.sin(u * Math.PI * 2.5 + ac.phase) * 110 + Math.cos(u * Math.PI * 4.5) * 35;
      aPos.setZ(i, waveZ);
    }
    const aMat = new THREE.MeshBasicMaterial({
      map: aurTex,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      fog: false,
    });
    const aMesh = new THREE.Mesh(aGeo, aMat);
    aMesh.position.set(ac.x, ac.y, ac.z);
    aMesh.rotation.y = ac.rotY;
    group.add(aMesh);
    disposables.push(aGeo, aMat);
    animatedAuroras.push({ mesh: aMesh, baseY: ac.y, phase: ac.phase });
  }

  // 4. Instanced Basalt Sea Stacks, Frost-Dusted Nordic Spruce Trees & Red-Timber Rorbuer Cabins
  const stackGeo = new THREE.CylinderGeometry(3.2, 6.2, 26, 6);
  const stackMat = new THREE.MeshStandardMaterial({ color: 0x1b232e, roughness: 0.88, metalness: 0.14 });
  const pineTrunkGeo = new THREE.CylinderGeometry(0.45, 0.72, 4.5, 6);
  const pineCrown1Geo = new THREE.ConeGeometry(3.4, 8.5, 7);
  const pineCrown2Geo = new THREE.ConeGeometry(2.5, 6.5, 7);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x3b2c20, roughness: 0.92 });
  const spruceMat = new THREE.MeshStandardMaterial({ color: 0x1e3f38, roughness: 0.86 });
  const frostTipMat = new THREE.MeshStandardMaterial({ color: 0xbcd4e6, roughness: 0.8 });

  const cabinWallGeo = new THREE.BoxGeometry(8.5, 5.2, 11.0);
  const cabinRoofGeo = new THREE.ConeGeometry(7.6, 3.8, 4);
  cabinRoofGeo.rotateY(Math.PI / 4);
  const cabinWinGeo = new THREE.BoxGeometry(8.7, 1.5, 6.2);
  const cabinRedMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.75 });
  const cabinRoofMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.65 });
  const cabinWinMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xffd27d).multiplyScalar(1.6),
    toneMapped: false,
  });

  disposables.push(
    stackGeo,
    stackMat,
    pineTrunkGeo,
    pineCrown1Geo,
    pineCrown2Geo,
    trunkMat,
    spruceMat,
    frostTipMat,
    cabinWallGeo,
    cabinRoofGeo,
    cabinWinGeo,
    cabinRedMat,
    cabinRoofMat,
    cabinWinMat
  );

  const stacks: { x: number; z: number; sx: number; sy: number; sz: number }[] = [];
  const pines: { x: number; y: number; z: number; s: number }[] = [];
  const cabins: { x: number; y: number; z: number; rotY: number }[] = [];

  for (let i = 0; i < 4200 && (stacks.length < 130 || pines.length < 400 || cabins.length < 75); i++) {
    const wx = minX - 320 + rand() * (maxX - minX + 640);
    const wz = minZ - 320 + rand() * (maxZ - minZ + 640);
    const env = queryRoadEnvelope(wx, wz);
    if (env.minDist < hw + 22) continue;
    const wy = sampleMeshY(wx, wz);

    if (wy < waterY + 1 && env.minDist > hw + 44 && stacks.length < 130) {
      stacks.push({
        x: wx,
        z: wz,
        sx: 0.9 + rand() * 2.4,
        sy: 0.65 + rand() * 2.1,
        sz: 0.9 + rand() * 2.4,
      });
    } else if (wy > waterY + 6 && wy < 118 && pines.length < 400 && rand() < 0.72) {
      pines.push({ x: wx, y: wy - 0.5, z: wz, s: 0.8 + rand() * 1.15 });
    } else if (wy > waterY + 4 && wy < 62 && env.minDist > hw + 28 && env.minDist < hw + 130 && cabins.length < 75) {
      cabins.push({ x: wx, y: wy - 0.4, z: wz, rotY: rand() * Math.PI * 2 });
    }
  }

  const dummy = new THREE.Object3D();
  if (stacks.length > 0) {
    const inst = new THREE.InstancedMesh(stackGeo, stackMat, stacks.length);
    stacks.forEach((st, idx) => {
      dummy.position.set(st.x, waterY + 6 * st.sy, st.z);
      dummy.rotation.set(0, rand() * Math.PI, 0);
      dummy.scale.set(st.sx, st.sy, st.sz);
      dummy.updateMatrix();
      inst.setMatrixAt(idx, dummy.matrix);
    });
    group.add(inst);
  }

  if (pines.length > 0) {
    const tInst = new THREE.InstancedMesh(pineTrunkGeo, trunkMat, pines.length);
    const c1Inst = new THREE.InstancedMesh(pineCrown1Geo, spruceMat, pines.length);
    const c2Inst = new THREE.InstancedMesh(pineCrown2Geo, frostTipMat, pines.length);
    pines.forEach((p, idx) => {
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.setScalar(p.s);
      dummy.position.set(p.x, p.y + 2.2 * p.s, p.z);
      dummy.updateMatrix();
      tInst.setMatrixAt(idx, dummy.matrix);
      dummy.position.set(p.x, p.y + 7.0 * p.s, p.z);
      dummy.updateMatrix();
      c1Inst.setMatrixAt(idx, dummy.matrix);
      dummy.position.set(p.x, p.y + 11.4 * p.s, p.z);
      dummy.updateMatrix();
      c2Inst.setMatrixAt(idx, dummy.matrix);
    });
    addShadowCasters(group, tInst, c1Inst, c2Inst);
  }

  if (cabins.length > 0) {
    const wInst = new THREE.InstancedMesh(cabinWallGeo, cabinRedMat, cabins.length);
    const rInst = new THREE.InstancedMesh(cabinRoofGeo, cabinRoofMat, cabins.length);
    const gInst = new THREE.InstancedMesh(cabinWinGeo, cabinWinMat, cabins.length);
    cabins.forEach((c, idx) => {
      dummy.rotation.set(0, c.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.position.set(c.x, c.y + 2.6, c.z);
      dummy.updateMatrix();
      wInst.setMatrixAt(idx, dummy.matrix);
      dummy.position.set(c.x, c.y + 7.0, c.z);
      dummy.updateMatrix();
      rInst.setMatrixAt(idx, dummy.matrix);
      dummy.position.set(c.x, c.y + 2.8, c.z);
      dummy.updateMatrix();
      gInst.setMatrixAt(idx, dummy.matrix);
    });
    addShadowCasters(group, wInst, rInst, gInst);
  }

  // 5. Rotating Arctic Headland Lighthouse on the tall North-East Spire overlooking the entire fjord!
  const lhGlassMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0x9be7ff).multiplyScalar(2.4),
    toneMapped: false,
  });
  const lhBeamMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.16,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const lhTowerGeo = new THREE.CylinderGeometry(3.4, 5.6, 52, 16);
  const lhLanternGeo = new THREE.CylinderGeometry(2.8, 2.8, 5.0, 14);
  const lhBeamGeo = new THREE.ConeGeometry(16, 260, 16, 1, true);
  lhBeamGeo.translate(0, -130, 0);
  lhBeamGeo.rotateX(Math.PI / 2);
  disposables.push(lhGlassMat, lhBeamMat, lhTowerGeo, lhLanternGeo, lhBeamGeo);

  const lhPos = new THREE.Vector3(hubX, sampleMeshY(hubX, hubZ) - 4, hubZ);
  if (queryRoadEnvelope(lhPos.x, lhPos.z).minDist > hw + 45) {
    const lhGroup = new THREE.Group();
    lhGroup.position.copy(lhPos);
    const tower = new THREE.Mesh(lhTowerGeo, cabinRedMat);
    tower.position.y = 26;
    const lantern = new THREE.Mesh(lhLanternGeo, lhGlassMat);
    lantern.position.y = 54.5;
    const pivot = new THREE.Group();
    pivot.position.y = 54.5;
    const b1 = new THREE.Mesh(lhBeamGeo, lhBeamMat);
    const b2 = new THREE.Mesh(lhBeamGeo, lhBeamMat);
    b2.rotation.y = Math.PI;
    pivot.add(b1, b2);
    animatedBeacons.push(pivot);
    lhGroup.add(tower, lantern, pivot);
    group.add(lhGroup);
  }
}

/**
 * 超级秋名山 · 蛇形天道 // SUPER AKINA MOUNT HARUNA GRAND TOUGE WORLD (27.25 km):
 * - Sculpted 240x240 Mount Haruna nocturnal volcanic massif + towering 455m Mt. Haruna Fuji central cone,
 *   moonlit alpine Lake Haruna crater lake (Y=196m) beside Sector 1, and strict multi-sample zero-clipping
 *   roadbed carving (>= 9.5m clearance below EVERY serpentine ribbon & hairpin deck!).
 * - Iconic Akina Summit Water Tower & warm-lit Timber Pass Pavilion framing the Start/Finish straight.
 * - 9 traditional vermilion Shinto Torii gates with glowing lanterns across key serpentine & summit gateways.
 * - 1,100 instanced Japanese cedar pines & autumn crimson-gold Momiji maple trees seated cleanly on mesh height.
 * - 160 glowing Ikaho Onsen foothill Japanese Ryokan inns lining Sector 4's 2.55km valley super-straight!
 */
function buildSuperAkinaWorld(
  spline: TrackSpline,
  group: THREE.Group,
  disposables: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[],
  rand: () => number,
  floorY: number,
  lakeNormal: THREE.CanvasTexture
): void {
  // 1. Fast 90m local spatial grid over all spline samples (stride 2) for strict zero-clipping roadbed carving!
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const s of spline.samples) {
    if (s.pos.x < minX) minX = s.pos.x;
    if (s.pos.x > maxX) maxX = s.pos.x;
    if (s.pos.z < minZ) minZ = s.pos.z;
    if (s.pos.z > maxZ) maxZ = s.pos.z;
  }

  const cellSize = 90;
  const gridMap = new Map<number, number[]>();
  for (let i = 0; i < spline.sampleCount; i += 2) {
    const p = spline.samples[i].pos;
    const gx = Math.floor(p.x / cellSize);
    const gz = Math.floor(p.z / cellSize);
    const key = ((gx + 4096) << 13) | (gz + 4096);
    let b = gridMap.get(key);
    if (!b) {
      b = [];
      gridMap.set(key, b);
    }
    b.push(i);
  }

  const hw = spline.halfWidth;
  const queryRoadEnvelope = (wx: number, wz: number) => {
    const gx = Math.floor(wx / cellSize);
    const gz = Math.floor(wz / cellSize);
    let minDistSq = Infinity;
    let nearestY = 120;
    let strictSafeFloor = Infinity;
    const hardRadiusSq = (hw + 25) * (hw + 25);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const bucket = gridMap.get(((gx + ox + 4096) << 13) | (gz + oz + 4096));
        if (!bucket) continue;
        for (let k = 0; k < bucket.length; k++) {
          const s = spline.samples[bucket[k]];
          const dx = s.pos.x - wx;
          const dz = s.pos.z - wz;
          const dSq = dx * dx + dz * dz;
          if (dSq < minDistSq) {
            minDistSq = dSq;
            nearestY = s.pos.y;
          }
          if (dSq < hardRadiusSq) {
            const bankDrop = hw * Math.sin(Math.abs(s.bank));
            // Extra 10.5m clearance margin guarantees zero terrain clipping even under 35° banked -12.6% plunges!
            const floor = s.pos.y - bankDrop - 10.5;
            if (floor < strictSafeFloor) strictSafeFloor = floor;
          }
        }
      }
    }
    return {
      minDist: minDistSq === Infinity ? 999 : Math.sqrt(minDistSq),
      strictSafeFloor,
      nearestY,
    };
  };

  // 2. Sculpted 240x240 Dramatic Nocturnal Akina Canyon Gorge + Mt. Haruna Fuji Peak + Lake Haruna Crater
  // Faithfully captures original Akina's intimate, towering V-shaped dark mountain walls rising steeply beside the road!
  const margin = 640;
  const widthX = maxX - minX + margin * 2;
  const depthZ = maxZ - minZ + margin * 2;
  const centerX = (minX + maxX) * 0.5;
  const centerZ = (minZ + maxZ) * 0.5;
  const segs = 240;

  const terrGeo = new THREE.PlaneGeometry(widthX, depthZ, segs, segs);
  terrGeo.rotateX(-Math.PI / 2);
  const posAttr = terrGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);
  const terrHeights = new Float32Array((segs + 1) * (segs + 1));

  // Iconic Mount Haruna geography inside the vast central bowl
  const peakX = 1620;
  const peakZ = -940;
  const lakeX = 640;
  const lakeZ = -960;
  const lakeY = 204;
  const lakeRadius = 460;

  const cCedarValley = new THREE.Color(0x07120e);
  const cBasaltSlope = new THREE.Color(0x0c1916);
  const cDarkRidge = new THREE.Color(0x132028);
  const cAlpineGranite = new THREE.Color(0x1f2b3a);
  const tmpColor = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const wx = posAttr.getX(i) + centerX;
    const wz = posAttr.getZ(i) + centerZ;
    const env = queryRoadEnvelope(wx, wz);

    // Multi-octave craggy Japanese alpine ridge noise (matches original Akina's sculpted mountain silhouettes!)
    const fbm01 =
      (Math.sin(wx * 0.0038 + 1.1) * Math.cos(wz * 0.0035 - 0.7) +
        Math.sin(wx * 0.0088 - wz * 0.0071 + 2.3) * 0.52 +
        Math.cos(wx * 0.017 + wz * 0.015) * 0.24) *
        0.5 +
      0.5; // ~0..1

    // Steep, looming dark mountain canyon walls rising sharply right outside BOTH sides of every serpentine pass!
    const canyonLift = smoothstep(hw + 20, hw + 115, env.minDist) * (135 + fbm01 * 155);

    // Towering Mount Haruna Fuji volcanic peak + dramatic outer mountain walls framing the dark indigo night sky!
    const distPeak = Math.hypot(wx - peakX, wz - peakZ);
    const harunaPeak = Math.exp(-(distPeak * distPeak) / (560 * 560)) * 270;
    const rimNorth = smoothstep(-2150, -2850, wz) * 180;
    const rimEast = smoothstep(3620, 4350, wx) * 190;
    const rimWest = smoothstep(-2380, -3050, wx) * 185;
    const rimSouth = smoothstep(2620, 3300, wz) * 165;

    // Anchor steep gorge walls directly relative to local road elevation so EVERY sector (high summit AND deep valley)
    // feels intimately enclosed by towering nocturnal Akina cliffs!
    const roadBase = env.minDist < 420 ? env.nearestY - 12 : 45 + smoothstep(2350, -1400, wz) * 175;
    let h = roadBase + canyonLift + harunaPeak + rimNorth + rimEast + rimWest + rimSouth;

    // Sculpt smooth volcanic crater depression for Lake Haruna beneath lakeY=204m!
    const distLake = Math.hypot(wx - lakeX, wz - lakeZ);
    if (distLake < lakeRadius + 150) {
      const basinMask = 1 - smoothstep(lakeRadius - 65, lakeRadius + 145, distLake);
      const lakeBed = lakeY - 22;
      h = h * (1 - basinMask) + Math.min(h, lakeBed) * basinMask;
    }

    // Strict multi-sample zero-clipping roadbed carve (>= 10.5m below lowest banked edge!)
    const clearInner = hw + 17;
    const clearOuter = hw + 62;
    if (env.minDist < clearOuter) {
      const targetFloor = env.strictSafeFloor < Infinity ? env.strictSafeFloor : env.nearestY - 13.5;
      const blend = smoothstep(clearInner, clearOuter, env.minDist);
      h = Math.min(h, targetFloor + (Math.max(h, targetFloor) - targetFloor) * blend);
    }
    if (env.strictSafeFloor < Infinity) {
      h = Math.min(h, env.strictSafeFloor);
    }

    posAttr.setY(i, h);
    terrHeights[i] = h;

    // Authentic moody nocturnal Japanese cedar & dark volcanic basalt shading (matches original Akina Pass!)
    const relElev = clamp((h - (roadBase - 15)) / 240, 0, 1);
    const grain = (Math.sin(wx * 0.13) * Math.cos(wz * 0.13) * 0.5 + 0.5) * 0.022;
    if (relElev < 0.36) {
      tmpColor.copy(cCedarValley).lerp(cBasaltSlope, relElev / 0.36);
    } else if (relElev < 0.74) {
      tmpColor.copy(cBasaltSlope).lerp(cDarkRidge, (relElev - 0.36) / 0.38);
    } else {
      tmpColor.copy(cDarkRidge).lerp(cAlpineGranite, (relElev - 0.74) / 0.26);
    }
    colors[i * 3] = tmpColor.r + grain * 0.6;
    colors[i * 3 + 1] = tmpColor.g + grain;
    colors[i * 3 + 2] = tmpColor.b + grain * 0.8;
  }

  terrGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrGeo.computeVertexNormals();

  const terrTex = createConcreteTexture();
  terrTex.repeat.set(84, 84);
  const terrMat = new THREE.MeshStandardMaterial({
    map: terrTex,
    vertexColors: true,
    roughness: 0.96,
    metalness: 0.02,
    envMapIntensity: 0.15,
  });
  const terrMesh = new THREE.Mesh(terrGeo, terrMat);
  terrMesh.position.set(centerX, 0, centerZ);
  group.add(terrMesh);
  disposables.push(terrTex, terrGeo, terrMat);

  const sampleMeshY = (wx: number, wz: number): number => {
    const fx = ((wx - (centerX - widthX * 0.5)) / widthX) * segs;
    const fz = ((wz - (centerZ - depthZ * 0.5)) / depthZ) * segs;
    const ix = clamp(Math.floor(fx), 0, segs - 1);
    const iz = clamp(Math.floor(fz), 0, segs - 1);
    const tx = clamp(fx - ix, 0, 1);
    const tz = clamp(fz - iz, 0, 1);
    const stride = segs + 1;
    const h00 = terrHeights[iz * stride + ix];
    const h10 = terrHeights[iz * stride + ix + 1];
    const h01 = terrHeights[(iz + 1) * stride + ix];
    const h11 = terrHeights[(iz + 1) * stride + ix + 1];
    return (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
  };

  // 3. Shimmering Moonlit Alpine Lake Haruna Water Surface (nestled cleanly inside the summit crater!)
  const lakeGeo = new THREE.CircleGeometry(lakeRadius, 56);
  lakeGeo.rotateX(-Math.PI / 2);
  const lakeMat = new THREE.MeshStandardMaterial({
    color: 0x09203a,
    normalMap: lakeNormal,
    normalScale: new THREE.Vector2(0.65, 0.65),
    roughness: 0.18,
    metalness: 0.62,
    envMapIntensity: 1.35,
  });
  const lakeMesh = new THREE.Mesh(lakeGeo, lakeMat);
  lakeMesh.position.set(lakeX, lakeY, lakeZ);
  group.add(lakeMesh);
  disposables.push(lakeGeo, lakeMat);

  // 4. Iconic Akina Summit Water Tower & Pass Overlook Tea Pavilion right beside Start/Finish!
  const steelTowerMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.45, metalness: 0.68 });
  const tankMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.5, metalness: 0.25 });
  const redBandMat = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.52, metalness: 0.14 });
  const darkTimberMat = new THREE.MeshStandardMaterial({ color: 0x2a1f19, roughness: 0.88 });
  const kawaraRoofMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.62, metalness: 0.25 });
  const warmShojiMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xffcc70).multiplyScalar(1.65),
    toneMapped: false,
  });
  const beaconAmberMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xf97316).multiplyScalar(2.2),
    toneMapped: false,
  });
  disposables.push(steelTowerMat, tankMat, redBandMat, darkTimberMat, kawaraRoofMat, warmShojiMat, beaconAmberMat);

  // Summit Water Tower on the West shoulder of Start Straight (s = 82m, d = -42m)
  const wtFrame = spline.getFrameAtDistance(82);
  const wtPos = wtFrame.pos.clone().addScaledVector(wtFrame.flatRight, -42);
  if (queryRoadEnvelope(wtPos.x, wtPos.z).minDist > hw + 18) {
    const wtGroup = new THREE.Group();
    const wtBaseY = Math.max(floorY, wtFrame.pos.y - 6);
    wtGroup.position.set(wtPos.x, wtBaseY, wtPos.z);

    const wtLegGeo = new THREE.CylinderGeometry(0.45, 0.65, 24, 8);
    const wtTankGeo = new THREE.CylinderGeometry(5.6, 5.6, 9.2, 20);
    const wtBandGeo = new THREE.CylinderGeometry(5.72, 5.72, 1.8, 20);
    const wtDomeGeo = new THREE.ConeGeometry(5.8, 3.4, 20);
    const wtLampGeo = new THREE.SphereGeometry(0.8, 8, 8);
    disposables.push(wtLegGeo, wtTankGeo, wtBandGeo, wtDomeGeo, wtLampGeo);

    for (const [lx, lz] of [
      [-3.4, -3.4],
      [3.4, -3.4],
      [-3.4, 3.4],
      [3.4, 3.4],
    ]) {
      const leg = new THREE.Mesh(wtLegGeo, steelTowerMat);
      leg.position.set(lx, 12, lz);
      wtGroup.add(leg);
    }
    const tank = new THREE.Mesh(wtTankGeo, tankMat);
    tank.position.y = 28.4;
    const band = new THREE.Mesh(wtBandGeo, redBandMat);
    band.position.y = 28.4;
    const dome = new THREE.Mesh(wtDomeGeo, steelTowerMat);
    dome.position.y = 34.7;
    const lamp = new THREE.Mesh(wtLampGeo, beaconAmberMat);
    lamp.position.y = 36.8;
    wtGroup.add(tank, band, dome, lamp);
    group.add(wtGroup);
  }

  // Warm-lit Akina Pass Timber Rest Pavilion on the East overlook facing Lake Haruna (s = 128m, d = +40m)
  const pavFrame = spline.getFrameAtDistance(128);
  const pavPos = pavFrame.pos.clone().addScaledVector(pavFrame.flatRight, 40);
  if (queryRoadEnvelope(pavPos.x, pavPos.z).minDist > hw + 18) {
    const pavGroup = new THREE.Group();
    pavGroup.position.set(pavPos.x, Math.max(floorY, pavFrame.pos.y - 4.5), pavPos.z);
    pavGroup.rotation.y = Math.atan2(pavFrame.tangent.x, pavFrame.tangent.z);

    const pBody = new THREE.Mesh(new THREE.BoxGeometry(16, 6.2, 10), darkTimberMat);
    pBody.position.y = 3.1;
    const pWin = new THREE.Mesh(new THREE.BoxGeometry(16.25, 2.2, 8.2), warmShojiMat);
    pWin.position.y = 3.4;
    const pRoof = new THREE.Mesh(new THREE.ConeGeometry(12.2, 4.6, 4), kawaraRoofMat);
    pRoof.rotation.y = Math.PI / 4;
    pRoof.scale.set(1.18, 1, 0.78);
    pRoof.position.y = 8.5;
    disposables.push(pBody.geometry, pWin.geometry, pRoof.geometry);
    pavGroup.add(pBody, pWin, pRoof);
    group.add(pavGroup);
  }

  // 5. 9 Traditional Vermilion Shinto Torii Gates (鳥居) straddling Key Serpentine & Summit Gateways!
  const blackEaveMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.55, metalness: 0.2 });
  const tLegGeo = new THREE.CylinderGeometry(0.65, 0.82, 15.0, 10);
  const tKasagiGeo = new THREE.BoxGeometry(spline.roadWidth + 10.6, 1.15, 1.6);
  const tEaveGeo = new THREE.BoxGeometry(spline.roadWidth + 11.6, 0.45, 1.9);
  const tNukiGeo = new THREE.BoxGeometry(spline.roadWidth + 6.0, 0.74, 1.0);
  const tLanternGeo = new THREE.BoxGeometry(0.7, 1.25, 0.7);
  disposables.push(blackEaveMat, tLegGeo, tKasagiGeo, tEaveGeo, tNukiGeo, tLanternGeo);

  const basis = new THREE.Matrix4();
  const gateHalfW = hw + 2.2;
  for (const gt of [0.072, 0.155, 0.248, 0.352, 0.472, 0.682, 0.778, 0.875, 0.986]) {
    if (spline.isInTunnel(gt)) continue;
    const f = spline.getFrameAtDistance(gt * spline.totalLength);
    const gate = new THREE.Group();
    gate.position.copy(f.pos);
    basis.makeBasis(f.right, f.up, f.tangent.clone().negate());
    gate.quaternion.setFromRotationMatrix(basis);

    const lL = new THREE.Mesh(tLegGeo, redBandMat);
    lL.position.set(-gateHalfW, 7.5, 0);
    const lR = new THREE.Mesh(tLegGeo, redBandMat);
    lR.position.set(gateHalfW, 7.5, 0);
    const kasagi = new THREE.Mesh(tKasagiGeo, redBandMat);
    kasagi.position.set(0, 14.9, 0);
    const eave = new THREE.Mesh(tEaveGeo, blackEaveMat);
    eave.position.set(0, 15.6, 0);
    const nuki = new THREE.Mesh(tNukiGeo, redBandMat);
    nuki.position.set(0, 12.1, 0);
    const lanL = new THREE.Mesh(tLanternGeo, warmShojiMat);
    lanL.position.set(-gateHalfW + 1.3, 10.9, 0);
    const lanR = new THREE.Mesh(tLanternGeo, warmShojiMat);
    lanR.position.set(gateHalfW - 1.3, 10.9, 0);

    gate.add(lL, lR, kasagi, eave, nuki, lanL, lanR);
    group.add(gate);
  }

  // 6. 1,650 Dense 3-Tier Layered Japanese Cedar Pines + Subtle Nocturnal Autumn Maples framing the Gorge Walls!
  const trunkGeo = new THREE.CylinderGeometry(0.36, 0.58, 4.8, 7);
  const pine1Geo = new THREE.ConeGeometry(3.8, 8.8, 10);
  const pine2Geo = new THREE.ConeGeometry(2.9, 7.6, 10);
  const pine3Geo = new THREE.ConeGeometry(1.9, 6.0, 10);
  const mapleCrownGeo = new THREE.DodecahedronGeometry(3.6, 1);

  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x302118, roughness: 0.94, envMapIntensity: 0.2 });
  const pineDarkMat = new THREE.MeshStandardMaterial({ color: 0x122f23, roughness: 0.91, envMapIntensity: 0.24 });
  const pineMidMat = new THREE.MeshStandardMaterial({ color: 0x193e2e, roughness: 0.89, envMapIntensity: 0.24 });
  const mapleRedMat = new THREE.MeshStandardMaterial({ color: 0x7c2520, roughness: 0.87, envMapIntensity: 0.22 });
  disposables.push(
    trunkGeo,
    pine1Geo,
    pine2Geo,
    pine3Geo,
    mapleCrownGeo,
    trunkMat,
    pineDarkMat,
    pineMidMat,
    mapleRedMat
  );

  const cedars: { x: number; y: number; z: number; s: number }[] = [];
  const maplesRed: { x: number; y: number; z: number; s: number }[] = [];

  for (let i = 0; i < 9200 && cedars.length + maplesRed.length < 1650; i++) {
    const sample = spline.samples[Math.floor(rand() * spline.sampleCount)];
    const side = rand() > 0.5 ? 1 : -1;
    // Perched closely along the steep canyon slopes just like original Akina Pass!
    const offset = hw + 11.5 + rand() * 72;
    const wx = sample.pos.x + sample.flatRight.x * side * offset + (rand() - 0.5) * 16;
    const wz = sample.pos.z + sample.flatRight.z * side * offset + (rand() - 0.5) * 16;

    if (Math.hypot(wx - lakeX, wz - lakeZ) < lakeRadius + 28) continue;
    const env = queryRoadEnvelope(wx, wz);
    if (env.minDist < hw + 12.0) continue;

    const wy = sampleMeshY(wx, wz);
    if (wy < floorY + 2 || wy > 460) continue;

    const sc = 0.95 + rand() * 1.35;
    if (rand() < 0.86) {
      cedars.push({ x: wx, y: wy - 1.2, z: wz, s: sc });
    } else {
      maplesRed.push({ x: wx, y: wy - 1.0, z: wz, s: sc * 0.92 });
    }
  }

  const dummy = new THREE.Object3D();
  if (cedars.length > 0) {
    const tInst = new THREE.InstancedMesh(trunkGeo, trunkMat, cedars.length);
    const c1Inst = new THREE.InstancedMesh(pine1Geo, pineDarkMat, cedars.length);
    const c2Inst = new THREE.InstancedMesh(pine2Geo, pineMidMat, cedars.length);
    const c3Inst = new THREE.InstancedMesh(pine3Geo, pineDarkMat, cedars.length);
    cedars.forEach((tr, idx) => {
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.setScalar(tr.s);
      dummy.position.set(tr.x, tr.y + 2.4 * tr.s, tr.z);
      dummy.updateMatrix();
      tInst.setMatrixAt(idx, dummy.matrix);
      dummy.position.set(tr.x, tr.y + 7.2 * tr.s, tr.z);
      dummy.updateMatrix();
      c1Inst.setMatrixAt(idx, dummy.matrix);
      dummy.position.set(tr.x, tr.y + 11.4 * tr.s, tr.z);
      dummy.updateMatrix();
      c2Inst.setMatrixAt(idx, dummy.matrix);
      dummy.position.set(tr.x, tr.y + 15.0 * tr.s, tr.z);
      dummy.updateMatrix();
      c3Inst.setMatrixAt(idx, dummy.matrix);
    });
    addShadowCasters(group, tInst, c1Inst, c2Inst, c3Inst);
  }

  if (maplesRed.length > 0) {
    const tInst = new THREE.InstancedMesh(trunkGeo, trunkMat, maplesRed.length);
    const mInst = new THREE.InstancedMesh(mapleCrownGeo, mapleRedMat, maplesRed.length);
    maplesRed.forEach((tr, idx) => {
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.setScalar(tr.s);
      dummy.position.set(tr.x, tr.y + 2.3 * tr.s, tr.z);
      dummy.updateMatrix();
      tInst.setMatrixAt(idx, dummy.matrix);
      dummy.position.set(tr.x, tr.y + 6.4 * tr.s, tr.z);
      dummy.scale.set(tr.s * 1.12, tr.s * 0.86, tr.s * 1.12);
      dummy.updateMatrix();
      mInst.setMatrixAt(idx, dummy.matrix);
    });
    addShadowCasters(group, tInst, mInst);
  }

  // 7. Glowing Ikaho Onsen Night Town (160 Japanese Timber Ryokan Inns lining Sector 4's 2.55km Super-Straight!)
  const innWallGeo = new THREE.BoxGeometry(1, 1, 1);
  const innRoofGeo = new THREE.ConeGeometry(0.78, 0.52, 4);
  innRoofGeo.rotateY(Math.PI / 4);
  const innWinGeo = new THREE.BoxGeometry(1.03, 0.18, 1.03);
  disposables.push(innWallGeo, innRoofGeo, innWinGeo);

  const inns: { x: number; y: number; z: number; w: number; h: number; d: number; rotY: number }[] = [];
  for (let i = 0; i < 1600 && inns.length < 160; i++) {
    const t = 0.604 + rand() * 0.066; // Right along Ikaho Valley Super-Straight #2 after Tunnel #1!
    const f = spline.getFrameAtDistance(t * spline.totalLength);
    const side = rand() > 0.5 ? 1 : -1;
    const w = 10 + rand() * 9;
    const d = 8.5 + rand() * 7;
    const h = 7.5 + rand() * 8.5;
    const offset = hw + 20 + Math.max(w, d) * 0.55 + rand() * 95;
    const ix = f.pos.x + f.flatRight.x * side * offset + (rand() - 0.5) * 18;
    const iz = f.pos.z + f.flatRight.z * side * offset + (rand() - 0.5) * 18;
    if (queryRoadEnvelope(ix, iz).minDist < hw + Math.max(w, d) * 0.72 + 12) continue;
    const iy = Math.max(floorY, sampleMeshY(ix, iz) - 0.6);
    inns.push({
      x: ix,
      y: iy,
      z: iz,
      w,
      h,
      d,
      rotY: Math.atan2(f.tangent.x, f.tangent.z) + (rand() - 0.5) * 0.18,
    });
  }

  if (inns.length > 0) {
    const wInst = new THREE.InstancedMesh(innWallGeo, darkTimberMat, inns.length);
    const rInst = new THREE.InstancedMesh(innRoofGeo, kawaraRoofMat, inns.length);
    const l1Inst = new THREE.InstancedMesh(innWinGeo, warmShojiMat, inns.length);
    const l2Inst = new THREE.InstancedMesh(innWinGeo, warmShojiMat, inns.length);
    inns.forEach((b, idx) => {
      dummy.rotation.set(0, b.rotY, 0);
      dummy.position.set(b.x, b.y + b.h * 0.5, b.z);
      dummy.scale.set(b.w, b.h, b.d);
      dummy.updateMatrix();
      wInst.setMatrixAt(idx, dummy.matrix);

      const roofH = b.h * 0.44;
      dummy.position.set(b.x, b.y + b.h + roofH * 0.5, b.z);
      dummy.scale.set(b.w * 1.15, roofH, b.d * 1.15);
      dummy.updateMatrix();
      rInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(b.x, b.y + b.h * 0.34, b.z);
      dummy.scale.set(b.w, b.h, b.d);
      dummy.updateMatrix();
      l1Inst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(b.x, b.y + b.h * 0.72, b.z);
      dummy.scale.set(b.w, b.h, b.d);
      dummy.updateMatrix();
      l2Inst.setMatrixAt(idx, dummy.matrix);
    });
    group.add(wInst, rInst, l1Inst, l2Inst);
  }
}


/**
 * Solar Redrock Canyon Daytime Desert World (`theme === 'canyon'`):
 * - 160x160 zero-clipping sculpted stratified red-sandstone canyon & desert dunes terrain
 * - 24 iconic Monument-Valley flat-topped layered mesas along outer horizon
 * - 4 massive natural redrock stone arches spanning high above the highway (clearance +24m)
 * - 320 instanced saguaro cacti + 180 desert boulders/hoodoos + sunlit solar race tower
 */
function buildRedrockCanyonWorld(
  spline: TrackSpline,
  group: THREE.Group,
  disposables: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[],
  rand: () => number,
  floorY: number
): void {
  const hw = spline.halfWidth;

  // Compute track bounding box
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < spline.sampleCount; i += 3) {
    const p = spline.samples[i].pos;
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  const cx = (minX + maxX) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  const spanX = Math.max(maxX - minX + 1800, 3200);
  const spanZ = Math.max(maxZ - minZ + 1800, 3200);

  // Coarse road sample array for fast exact clearance carving
  const roadSamples: { x: number; y: number; z: number; bankDrop: number }[] = [];
  for (let i = 0; i < spline.sampleCount; i += 3) {
    const s = spline.samples[i];
    roadSamples.push({
      x: s.pos.x,
      y: s.pos.y,
      z: s.pos.z,
      bankDrop: hw * Math.sin(Math.abs(s.bank)),
    });
  }

  const queryRoad = (x: number, z: number): { minDist: number; roadY: number; bankDrop: number } => {
    let bestSq = Infinity;
    let best = roadSamples[0];
    for (let i = 0; i < roadSamples.length; i++) {
      const r = roadSamples[i];
      const dx = r.x - x;
      const dz = r.z - z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestSq) {
        bestSq = dSq;
        best = r;
      }
    }
    return { minDist: Math.sqrt(bestSq), roadY: best.y, bankDrop: best.bankDrop };
  };

  // Stratified terrace noise for realistic southwestern canyon geology
  const fbmCanyon = (x: number, z: number): number => {
    const n1 = Math.sin(x * 0.0028 + 0.7) * Math.cos(z * 0.0026 - 0.4);
    const n2 = Math.sin(x * 0.0063 - z * 0.0051) * 0.55;
    const n3 = Math.cos(x * 0.013 + z * 0.011) * 0.25;
    const raw = (n1 + n2 + n3 + 1.8) * 0.34;
    // Terraced sandstone shelves
    const stepped = Math.floor(raw * 5.2) / 5.2 + ((raw * 5.2) % 1) * 0.38 / 5.2;
    return Math.max(0, stepped);
  };

  // 1. Stratified Red-Sandstone Terrain Mesh (150x150, strict >= 9.5m under-road clearance!)
  const segs = 150;
  const terrGeo = new THREE.PlaneGeometry(spanX, spanZ, segs, segs);
  terrGeo.rotateX(-Math.PI / 2);
  const posAttr = terrGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);

  const cSand = new THREE.Color(0xd9965b);
  const cOchre = new THREE.Color(0xc46032);
  const cCrimson = new THREE.Color(0xa63f22);
  const cMesaTop = new THREE.Color(0x8e331c);
  const cSunRidge = new THREE.Color(0xe68449);
  const cTmp = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const wx = posAttr.getX(i) + cx;
    const wz = posAttr.getZ(i) + cz;
    const info = queryRoad(wx, wz);

    // Zero-clipping highway corridor excavation
    const safeClear = hw + 25;
    const rimDist = hw + 135;
    const corridorT = smoothstep(safeClear, rimDist, info.minDist);

    const hNoise = fbmCanyon(wx, wz);
    const canyonWalls = (18 + hNoise * 135) * corridorT;
    const safeFloor = info.roadY - info.bankDrop - 9.5;
    const wy =
      info.minDist < safeClear
        ? Math.min(safeFloor, floorY + 2)
        : Math.max(floorY - 2, safeFloor * (1 - corridorT) + (floorY + canyonWalls) * corridorT);

    posAttr.setXYZ(i, wx, wy, wz);

    // Horizontal sedimentary rock strata bands by elevation
    const band = Math.sin(wy * 0.24) * 0.5 + 0.5;
    if (wy < 10) {
      cTmp.copy(cSand).lerp(cOchre, clamp((wy - floorY) / 22, 0, 0.55));
    } else if (wy < 46) {
      cTmp.copy(cOchre).lerp(cCrimson, band * 0.72);
    } else if (wy < 88) {
      cTmp.copy(cCrimson).lerp(cSunRidge, band * 0.65);
    } else {
      cTmp.copy(cMesaTop).lerp(cSunRidge, band * 0.45);
    }
    colors[i * 3] = cTmp.r;
    colors[i * 3 + 1] = cTmp.g;
    colors[i * 3 + 2] = cTmp.b;
  }

  terrGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrGeo.computeVertexNormals();
  const terrMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.04,
  });
  const terrMesh = new THREE.Mesh(terrGeo, terrMat);
  group.add(terrMesh);
  disposables.push(terrGeo, terrMat);

  // 2. Monument-Valley Flat-Topped Sandstone Mesas & Buttes (24 dramatic outer silhouettes)
  const mesaBaseGeo = new THREE.CylinderGeometry(0.68, 1.0, 1.0, 7);
  const mesaCapGeo = new THREE.CylinderGeometry(0.56, 0.66, 0.42, 7);
  const mesaBodyMat = new THREE.MeshStandardMaterial({
    color: 0xb94d29,
    roughness: 0.9,
    metalness: 0.04,
  });
  const mesaCapMat = new THREE.MeshStandardMaterial({
    color: 0x8d321c,
    roughness: 0.88,
    metalness: 0.05,
  });
  disposables.push(mesaBaseGeo, mesaCapGeo, mesaBodyMat, mesaCapMat);

  const mesas: { x: number; z: number; r: number; h: number; rotY: number }[] = [];
  for (let attempt = 0; attempt < 220 && mesas.length < 24; attempt++) {
    const angle = (attempt / 24) * Math.PI * 2 + (rand() - 0.5) * 0.45;
    const dist = 680 + rand() * 980;
    const mx = cx + Math.cos(angle) * dist;
    const mz = cz + Math.sin(angle) * dist;
    const r = 65 + rand() * 95;
    const roadInfo = queryRoad(mx, mz);
    if (roadInfo.minDist < hw + r + 55) continue;
    mesas.push({ x: mx, z: mz, r, h: 75 + rand() * 125, rotY: rand() * Math.PI * 2 });
  }
  if (mesas.length > 0) {
    const mBaseInst = new THREE.InstancedMesh(mesaBaseGeo, mesaBodyMat, mesas.length);
    const mCapInst = new THREE.InstancedMesh(mesaCapGeo, mesaCapMat, mesas.length);
    const dummy = new THREE.Object3D();
    mesas.forEach((m, idx) => {
      dummy.position.set(m.x, floorY + m.h * 0.45, m.z);
      dummy.rotation.set(0, m.rotY, 0);
      dummy.scale.set(m.r, m.h, m.r * (0.78 + (idx % 3) * 0.14));
      dummy.updateMatrix();
      mBaseInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(m.x, floorY + m.h * 0.96, m.z);
      dummy.scale.set(m.r * 0.96, m.h * 0.55, m.r * (0.76 + (idx % 3) * 0.14));
      dummy.updateMatrix();
      mCapInst.setMatrixAt(idx, dummy.matrix);
    });
    group.add(mBaseInst, mCapInst);
  }

  // 3. Four Iconic Natural Redrock Stone Arches Spanning High Above the Highway (+24m clearance!)
  // Sculpt organic irregular sandstone vertices so arches read as weathered natural bridges instead of smooth rings
  const archTs = [0.085, 0.355, 0.725, 0.905];
  const archRockMat = new THREE.MeshStandardMaterial({
    color: 0xb94d26,
    roughness: 0.94,
    metalness: 0.04,
    flatShading: true,
  });
  const archSpanGeo = new THREE.TorusGeometry(hw + 12, 5.8, 6, 16, Math.PI);
  {
    const ap = archSpanGeo.attributes.position as THREE.BufferAttribute;
    for (let vi = 0; vi < ap.count; vi++) {
      const vx = ap.getX(vi);
      const vy = ap.getY(vi);
      const vz = ap.getZ(vi);
      const n = Math.sin(vx * 0.23 + vz * 0.41) * 1.45 + Math.cos(vy * 0.37 - vx * 0.17) * 1.15;
      // Slightly flatten top crown & thicken shoulders like real Utah sandstone arches
      const crownFlat = vy > hw + 4 ? 0.84 : 1.0;
      ap.setXYZ(vi, vx + n * 0.55, vy * crownFlat + n * 0.7, vz * 1.35 + n * 0.65);
    }
    archSpanGeo.computeVertexNormals();
  }
  const archPillarGeo = new THREE.CylinderGeometry(6.2, 10.5, 36, 7);
  disposables.push(archRockMat, archSpanGeo, archPillarGeo);

  const basis = new THREE.Matrix4();
  for (const at of archTs) {
    if (spline.isInTunnel(at)) continue;
    const f = spline.getFrameAtDistance(at * spline.totalLength);
    const ag = new THREE.Group();
    ag.position.copy(f.pos);
    basis.makeBasis(f.flatRight, new THREE.Vector3(0, 1, 0), f.tangent.clone().negate());
    ag.quaternion.setFromRotationMatrix(basis);

    const span = new THREE.Mesh(archSpanGeo, archRockMat);
    span.position.set(0, 7.5, 0);
    span.scale.set(1.02, 0.82, 1.18);

    const pL = new THREE.Mesh(archPillarGeo, archRockMat);
    pL.position.set(-(hw + 13.0), -4, 0);
    const pR = new THREE.Mesh(archPillarGeo, archRockMat);
    pR.position.set(hw + 13.0, -4, 0);

    ag.add(span, pL, pR);
    group.add(ag);
  }

  // 4. Instanced Saguaro Cacti & Weathered Desert Boulders (strictly outside road + 12m!)
  const cactusMat = new THREE.MeshStandardMaterial({
    color: 0x2f6b3c,
    roughness: 0.85,
    metalness: 0.04,
  });
  const cactusTrunkGeo = new THREE.CylinderGeometry(0.42, 0.52, 6.2, 6);
  const cactusArmGeo = new THREE.CylinderGeometry(0.28, 0.32, 2.4, 6);
  const boulderMat = new THREE.MeshStandardMaterial({
    color: 0xb85630,
    roughness: 0.93,
    metalness: 0.04,
  });
  const boulderGeo = new THREE.DodecahedronGeometry(3.8, 0);
  disposables.push(cactusMat, cactusTrunkGeo, cactusArmGeo, boulderMat, boulderGeo);

  const cacti: { x: number; y: number; z: number; s: number; rotY: number }[] = [];
  const boulders: { x: number; y: number; z: number; sx: number; sy: number; sz: number; rotY: number }[] = [];

  for (let i = 0; i < spline.sampleCount; i += 4) {
    const f = spline.samples[i];
    if (spline.isInTunnel(f.t)) continue;
    for (const side of [-1, 1] as const) {
      if (cacti.length < 320 && rand() < 0.55) {
        const off = hw + 13 + rand() * 88;
        const x = f.pos.x + f.flatRight.x * side * off + (rand() - 0.5) * 16;
        const z = f.pos.z + f.flatRight.z * side * off + (rand() - 0.5) * 16;
        const rq = queryRoad(x, z);
        if (rq.minDist >= hw + 12) {
          const y = Math.max(floorY, rq.roadY - rq.bankDrop - 8.5);
          cacti.push({ x, y, z, s: 0.75 + rand() * 0.85, rotY: rand() * Math.PI * 2 });
        }
      }
      if (boulders.length < 180 && rand() < 0.35) {
        const off = hw + 15 + rand() * 110;
        const x = f.pos.x + f.flatRight.x * side * off + (rand() - 0.5) * 20;
        const z = f.pos.z + f.flatRight.z * side * off + (rand() - 0.5) * 20;
        const rq = queryRoad(x, z);
        if (rq.minDist >= hw + 14) {
          const y = Math.max(floorY, rq.roadY - rq.bankDrop - 8.0);
          boulders.push({
            x,
            y,
            z,
            sx: 0.9 + rand() * 2.2,
            sy: 0.7 + rand() * 1.9,
            sz: 0.9 + rand() * 2.2,
            rotY: rand() * Math.PI * 2,
          });
        }
      }
    }
  }

  const dummy = new THREE.Object3D();
  if (cacti.length > 0) {
    const trunkInst = new THREE.InstancedMesh(cactusTrunkGeo, cactusMat, cacti.length);
    const armLInst = new THREE.InstancedMesh(cactusArmGeo, cactusMat, cacti.length);
    const armRInst = new THREE.InstancedMesh(cactusArmGeo, cactusMat, cacti.length);
    cacti.forEach((c, idx) => {
      dummy.position.set(c.x, c.y + 3.0 * c.s, c.z);
      dummy.rotation.set(0, c.rotY, 0);
      dummy.scale.set(c.s, c.s, c.s);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(c.x + Math.cos(c.rotY) * 0.9 * c.s, c.y + 3.6 * c.s, c.z - Math.sin(c.rotY) * 0.9 * c.s);
      dummy.rotation.set(0, c.rotY, -0.35);
      dummy.updateMatrix();
      armLInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(c.x - Math.cos(c.rotY) * 0.85 * c.s, c.y + 2.9 * c.s, c.z + Math.sin(c.rotY) * 0.85 * c.s);
      dummy.rotation.set(0, c.rotY, 0.38);
      dummy.updateMatrix();
      armRInst.setMatrixAt(idx, dummy.matrix);
    });
    group.add(trunkInst, armLInst, armRInst);
  }

  if (boulders.length > 0) {
    const bInst = new THREE.InstancedMesh(boulderGeo, boulderMat, boulders.length);
    boulders.forEach((b, idx) => {
      // Embed boulders solidly into canyon sand so none ever appear floating on slopes
      dummy.position.set(b.x, b.y - b.sy * 0.35, b.z);
      dummy.rotation.set(0, b.rotY, 0);
      dummy.scale.set(b.sx, b.sy, b.sz);
      dummy.updateMatrix();
      bInst.setMatrixAt(idx, dummy.matrix);
    });
    group.add(bInst);
  }

  // 5. Futuristic Solar Grandstand & Control Tower near Start/Finish Straight
  const sf = spline.getFrameAtDistance(28);
  const towerGroup = new THREE.Group();
  const towerX = sf.pos.x + sf.flatRight.x * (hw + 24);
  const towerZ = sf.pos.z + sf.flatRight.z * (hw + 24);
  towerGroup.position.set(towerX, sf.pos.y - 4, towerZ);
  const towerBaseGeo = new THREE.BoxGeometry(14, 34, 14);
  const towerDeckGeo = new THREE.BoxGeometry(22, 6, 18);
  const solarPanelGeo = new THREE.BoxGeometry(26, 0.6, 12);
  const whiteSteelMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.38, metalness: 0.65 });
  const solarBlueMat = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.22, metalness: 0.82 });
  const towerBase = new THREE.Mesh(towerBaseGeo, whiteSteelMat);
  towerBase.position.y = 17;
  const towerDeck = new THREE.Mesh(towerDeckGeo, whiteSteelMat);
  towerDeck.position.y = 35;
  const solarRoof = new THREE.Mesh(solarPanelGeo, solarBlueMat);
  solarRoof.position.y = 40;
  solarRoof.rotation.x = 0.22;
  towerGroup.add(towerBase, towerDeck, solarRoof);
  group.add(towerGroup);
  disposables.push(towerBaseGeo, towerDeckGeo, solarPanelGeo, whiteSteelMat, solarBlueMat);
}

/**
 * Solar Dune Mirage Futuristic Golden Desert & Glass Pyramid World (`theme === 'dune'`):
 * - Fast spatial-grid carved 132x132 luminous golden Sahara dune field (strict >= 9.5m under-road clearance)
 * - Colossal Drive-Through Glass & Gold Exoskeleton Pyramid Atrium straddling the main straight (open 46m x 26m portals)
 * - Shimmering turquoise desert Oasis Mirror Lake nestled inside the 32° banked bowl + instanced date palms
 * - 2 colossal golden horizon Twin Pyramids + 20 hovering futuristic energy obelisks + 4 solar arch gates
 */
function buildSolarDuneWorld(
  spline: TrackSpline,
  group: THREE.Group,
  disposables: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[],
  rand: () => number,
  floorY: number,
  waterNormal: THREE.CanvasTexture,
  animatedBeacons: THREE.Object3D[]
): void {
  const hw = spline.halfWidth;

  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < spline.sampleCount; i += 3) {
    const p = spline.samples[i].pos;
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  const cx = (minX + maxX) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  const spanX = Math.max(maxX - minX + 2000, 3400);
  const spanZ = Math.max(maxZ - minZ + 2000, 3400);

  // Fast 110m spatial hash grid over road samples for O(1) terrain carving (<15ms build!)
  const cellSize = 110;
  type RoadCellSample = { x: number; y: number; z: number; bankDrop: number };
  const grid = new Map<string, RoadCellSample[]>();
  const roadSamples: RoadCellSample[] = [];
  for (let i = 0; i < spline.sampleCount; i += 3) {
    const s = spline.samples[i];
    const entry: RoadCellSample = {
      x: s.pos.x,
      y: s.pos.y,
      z: s.pos.z,
      bankDrop: hw * Math.sin(Math.abs(s.bank)),
    };
    roadSamples.push(entry);
    const key = `${Math.floor(entry.x / cellSize)}_${Math.floor(entry.z / cellSize)}`;
    let bucket = grid.get(key);
    if (!bucket) {
      bucket = [];
      grid.set(key, bucket);
    }
    bucket.push(entry);
  }

  const queryRoad = (x: number, z: number): { minDist: number; roadY: number; bankDrop: number } => {
    const gx = Math.floor(x / cellSize);
    const gz = Math.floor(z / cellSize);
    let bestSq = Infinity;
    let best: RoadCellSample | null = null;
    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        const bucket = grid.get(`${gx + dx}_${gz + dz}`);
        if (!bucket) continue;
        for (let k = 0; k < bucket.length; k++) {
          const r = bucket[k];
          const ex = r.x - x;
          const ez = r.z - z;
          const dSq = ex * ex + ez * ez;
          if (dSq < bestSq) {
            bestSq = dSq;
            best = r;
          }
        }
      }
    }
    if (!best) return { minDist: 260, roadY: 20, bankDrop: 0 };
    return { minDist: Math.sqrt(bestSq), roadY: best.y, bankDrop: best.bankDrop };
  };

  // Sculpted sweeping Sahara crescent dune noise
  const fbmDunes = (x: number, z: number): number => {
    const ridge1 = Math.sin(x * 0.0031 + z * 0.0019 + Math.sin(z * 0.0016) * 1.4);
    const ridge2 = Math.cos(x * 0.0017 - z * 0.0034) * 0.62;
    const ripple = Math.sin(x * 0.0095 + z * 0.0065) * 0.18;
    // Sharpen dune crests slightly like wind-sculpted barchan dunes
    const v = (ridge1 + ridge2 + ripple + 1.8) * 0.28;
    return Math.max(0, Math.pow(Math.max(0, v), 1.35));
  };

  // Turquoise Oasis Basin nestled cleanly inside the 32° Oasis Mirror Bowl!
  const oasisX = 835;
  const oasisZ = -580;
  const oasisWaterY = 6.2;

  // 1. Sculpted Golden Sahara Sand Dune Terrain (132x132, zero road clipping)
  const segs = 132;
  const terrGeo = new THREE.PlaneGeometry(spanX, spanZ, segs, segs);
  terrGeo.rotateX(-Math.PI / 2);
  const posAttr = terrGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);

  const cWetSand = new THREE.Color(0xc49553);
  const cLightGold = new THREE.Color(0xf2cb7c);
  const cAmberDune = new THREE.Color(0xdba04c);
  const cDeepOchre = new THREE.Color(0xbd7934);
  const cOasisShore = new THREE.Color(0x6fb392);
  const cTmp = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const wx = posAttr.getX(i) + cx;
    const wz = posAttr.getZ(i) + cz;
    const info = queryRoad(wx, wz);

    const safeClear = hw + 26;
    const rimDist = hw + 130;
    const corridorT = smoothstep(safeClear, rimDist, info.minDist);

    const duneH = (10 + fbmDunes(wx, wz) * 112) * corridorT;
    const safeFloor = info.roadY - info.bankDrop - 9.5;
    let wy =
      info.minDist < safeClear
        ? Math.min(safeFloor, floorY + 6)
        : Math.max(floorY - 2, safeFloor * (1 - corridorT) + (floorY + duneH) * corridorT);

    // Carve gentle Oasis Basin so turquoise water sparkles inside the 32° Oasis Bowl
    const dOasis = Math.hypot(wx - oasisX, wz - oasisZ);
    if (dOasis < 235) {
      const basinT = smoothstep(235, 115, dOasis);
      wy = lerp(wy, oasisWaterY - 4.5, basinT);
    }

    posAttr.setXYZ(i, wx, wy, wz);

    // Sunlit golden dune shading + lush oasis shoreline tint
    const crest = clamp((wy - floorY) / 88, 0, 1);
    const windBand = Math.sin(wx * 0.014 + wz * 0.011) * 0.5 + 0.5;
    cTmp.copy(cWetSand).lerp(cAmberDune, clamp(crest * 1.4, 0, 1)).lerp(cLightGold, windBand * 0.45 + crest * 0.3);
    if (crest > 0.65) {
      cTmp.lerp(cDeepOchre, (crest - 0.65) * 0.45);
    }
    if (dOasis < 235 && wy < oasisWaterY + 5.5) {
      const shoreT = smoothstep(235, 155, dOasis) * smoothstep(oasisWaterY + 5.5, oasisWaterY + 0.5, wy);
      cTmp.lerp(cOasisShore, shoreT * 0.68);
    }
    colors[i * 3] = cTmp.r;
    colors[i * 3 + 1] = cTmp.g;
    colors[i * 3 + 2] = cTmp.b;
  }

  terrGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrGeo.computeVertexNormals();
  const terrMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.04,
  });
  group.add(new THREE.Mesh(terrGeo, terrMat));
  disposables.push(terrGeo, terrMat);

  // 2. Shimmering Turquoise Desert Oasis Mirror Lake (inside 32° Bowl!) & Courtyard Reflection Pool
  const oasisGeo = new THREE.CircleGeometry(195, 48);
  oasisGeo.rotateX(-Math.PI / 2);
  const oasisMat = new THREE.MeshStandardMaterial({
    color: 0x0ea5a8,
    normalMap: waterNormal,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.16,
    metalness: 0.42,
    envMapIntensity: 1.25,
  });
  const oasisMesh = new THREE.Mesh(oasisGeo, oasisMat);
  oasisMesh.position.set(oasisX, oasisWaterY, oasisZ);
  group.add(oasisMesh);
  disposables.push(oasisGeo, oasisMat);

  // Courtyard Reflection Pool under Jump Ramp #1 (z ~ -560) & Energy Canal under Jump Ramp #2
  const poolGeo = new THREE.PlaneGeometry(118, 92);
  poolGeo.rotateX(-Math.PI / 2);
  const pool1 = new THREE.Mesh(poolGeo, oasisMat);
  pool1.position.set(0, 10.5, -575);
  group.add(pool1);
  const pool2 = new THREE.Mesh(poolGeo, oasisMat);
  pool2.position.set(275, 14.5, 745);
  pool2.rotation.y = 0.62;
  group.add(pool2);
  disposables.push(poolGeo);

  // Shared Architectural Futuristic Gold / Sandstone / Glass / Cyan Glow Materials
  const goldMetalMat = new THREE.MeshStandardMaterial({
    color: 0xf4c44e,
    roughness: 0.28,
    metalness: 0.84,
    envMapIntensity: 1.35,
  });
  const obsidianMat = new THREE.MeshStandardMaterial({
    color: 0x1e2430,
    roughness: 0.42,
    metalness: 0.68,
  });
  const warmStoneMat = new THREE.MeshStandardMaterial({
    color: 0xdcb46e,
    roughness: 0.76,
    metalness: 0.1,
  });
  const pyramidGlassMat = new THREE.MeshStandardMaterial({
    color: 0x67e8f9,
    emissive: 0x0c4a6e,
    emissiveIntensity: 0.42,
    roughness: 0.14,
    metalness: 0.72,
    transparent: true,
    opacity: 0.46,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const cyanGlowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0x38f9ff).multiplyScalar(1.55),
    toneMapped: false,
  });
  const goldGlowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xfde047).multiplyScalar(1.45),
    toneMapped: false,
  });
  disposables.push(goldMetalMat, obsidianMat, warmStoneMat, pyramidGlassMat, cyanGlowMat, goldGlowMat);

  // 3. SIGNATURE LANDMARK: Colossal Drive-Through Grand Solar Glass Pyramid!
  // Locate the straight sample closest to (0, 22, -316) so BOTH forward & reverse variants align perfectly!
  let pyrSample = spline.samples[0];
  let pyrBestSq = Infinity;
  for (let i = 0; i < spline.sampleCount; i += 2) {
    const p = spline.samples[i].pos;
    const dSq = p.x * p.x + (p.z + 316) * (p.z + 316);
    if (dSq < pyrBestSq) {
      pyrBestSq = dSq;
      pyrSample = spline.samples[i];
    }
  }
  const pyrGroup = new THREE.Group();
  pyrGroup.position.set(pyrSample.pos.x, pyrSample.pos.y, pyrSample.pos.z);
  const pyrForward = new THREE.Vector3(pyrSample.tangent.x, 0, pyrSample.tangent.z).normalize();
  const pyrRight = new THREE.Vector3().crossVectors(pyrForward, new THREE.Vector3(0, 1, 0)).normalize();
  pyrGroup.quaternion.setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(pyrRight, new THREE.Vector3(0, 1, 0), pyrForward.clone().negate())
  );

  // Pyramid dimensions (local Y=0 is road deck; base extends down to Y=-34 into dunes; crown at Y=+92)
  const baseHalf = 82;
  const topHalf = 16;
  const baseY = -34;
  const crownY = 92;
  const portalHalfW = hw + 8.5; // ~24m half-width -> 48m wide open highway gateway!
  const portalH = 26;           // 26m tall open clearance above road!

  // Helper to build a sloped quad face from 4 3D vertices
  const makeQuadGeo = (a: number[], b: number[], c: number[], d: number[]): THREE.BufferGeometry => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...d], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.computeVertexNormals();
    disposables.push(g);
    return g;
  };

  // Left (-X) & Right (+X) full sloped translucent glass walls (completely outside the highway!)
  const leftGlassGeo = makeQuadGeo(
    [-baseHalf, baseY, baseHalf],
    [-baseHalf, baseY, -baseHalf],
    [-topHalf, crownY, -topHalf],
    [-topHalf, crownY, topHalf]
  );
  const rightGlassGeo = makeQuadGeo(
    [baseHalf, baseY, -baseHalf],
    [baseHalf, baseY, baseHalf],
    [topHalf, crownY, topHalf],
    [topHalf, crownY, -topHalf]
  );
  pyrGroup.add(new THREE.Mesh(leftGlassGeo, pyramidGlassMat), new THREE.Mesh(rightGlassGeo, pyramidGlassMat));

  // Front (+Z) & Rear (-Z) sloped glass faces split around the 48m x 26m open drive-through portals!
  // Compute slope Z at portalH (y = 26): tPortal = (26 - (-34)) / (92 - (-34)) = 60 / 126
  const tPortal = (portalH - baseY) / (crownY - baseY);
  const zPortal = lerp(baseHalf, topHalf, tPortal);
  const xPortalEdge = lerp(baseHalf, topHalf, tPortal);
  for (const dir of [-1, 1] as const) {
    // Upper glass gable strictly ABOVE portalH (26m..92m)
    const upperGeo = makeQuadGeo(
      [-xPortalEdge, portalH, dir * zPortal],
      [xPortalEdge, portalH, dir * zPortal],
      [topHalf, crownY, dir * topHalf],
      [-topHalf, crownY, dir * topHalf]
    );
    // Left flanking lower wing strictly outside -portalHalfW
    const wingLGeo = makeQuadGeo(
      [-baseHalf, baseY, dir * baseHalf],
      [-portalHalfW, baseY, dir * baseHalf],
      [-portalHalfW, portalH, dir * zPortal],
      [-xPortalEdge, portalH, dir * zPortal]
    );
    // Right flanking lower wing strictly outside +portalHalfW
    const wingRGeo = makeQuadGeo(
      [portalHalfW, baseY, dir * baseHalf],
      [baseHalf, baseY, dir * baseHalf],
      [xPortalEdge, portalH, dir * zPortal],
      [portalHalfW, portalH, dir * zPortal]
    );
    pyrGroup.add(
      new THREE.Mesh(upperGeo, pyramidGlassMat),
      new THREE.Mesh(wingLGeo, pyramidGlassMat),
      new THREE.Mesh(wingRGeo, pyramidGlassMat)
    );
  }

  // 4 Monumental Golden Exoskeleton Corner Ribs rising from desert base to truncated crown
  const ribCorners: [number, number][] = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  const ribGeo = new THREE.BoxGeometry(3.2, 1, 3.2);
  const ribStart = new THREE.Vector3();
  const ribEnd = new THREE.Vector3();
  const ribDir = new THREE.Vector3();
  const yUp = new THREE.Vector3(0, 1, 0);
  for (const [sx, sz] of ribCorners) {
    ribStart.set(sx * baseHalf, baseY, sz * baseHalf);
    ribEnd.set(sx * topHalf, crownY, sz * topHalf);
    ribDir.subVectors(ribEnd, ribStart);
    const ribLen = ribDir.length();
    const rib = new THREE.Mesh(ribGeo, goldMetalMat);
    rib.position.copy(ribStart).add(ribEnd).multiplyScalar(0.5);
    rib.scale.set(1, ribLen, 1);
    rib.quaternion.setFromUnitVectors(yUp, ribDir.normalize());
    pyrGroup.add(rib);
  }
  disposables.push(ribGeo);

  // Truncated Crown Frame + Hovering Rotating Golden Apex Capstone Crystal!
  const crownBeamGeo = new THREE.BoxGeometry(topHalf * 2 + 3.2, 2.8, 2.8);
  const crownSideGeo = new THREE.BoxGeometry(2.8, 2.8, topHalf * 2 + 3.2);
  for (const s of [-1, 1]) {
    const b1 = new THREE.Mesh(crownBeamGeo, goldMetalMat);
    b1.position.set(0, crownY, s * topHalf);
    const b2 = new THREE.Mesh(crownSideGeo, goldMetalMat);
    b2.position.set(s * topHalf, crownY, 0);
    pyrGroup.add(b1, b2);
  }
  const capPivot = new THREE.Group();
  capPivot.position.set(0, crownY + 18, 0);
  const capGeo = new THREE.ConeGeometry(15.5, 22, 4);
  capGeo.rotateY(Math.PI * 0.25);
  const capMesh = new THREE.Mesh(capGeo, goldMetalMat);
  const haloRingGeo = new THREE.TorusGeometry(20, 0.85, 8, 32);
  haloRingGeo.rotateX(Math.PI * 0.5);
  const haloRing = new THREE.Mesh(haloRingGeo, cyanGlowMat);
  haloRing.position.y = -11;
  capPivot.add(capMesh, haloRing);
  pyrGroup.add(capPivot);
  animatedBeacons.push(capPivot);
  disposables.push(crownBeamGeo, crownSideGeo, capGeo, haloRingGeo);

  // 5 Interior Golden-Cyan Atrium Portal Arches framing the highway drive-through!
  const archLegGeo = new THREE.BoxGeometry(2.4, portalH, 2.8);
  const archTopGeo = new THREE.BoxGeometry(portalHalfW * 2 + 2.4, 2.2, 2.8);
  const archGlowGeo = new THREE.BoxGeometry(portalHalfW * 2 - 2.0, 0.65, 0.65);
  for (const zOff of [-52, -26, 0, 26, 52]) {
    const legL = new THREE.Mesh(archLegGeo, obsidianMat);
    legL.position.set(-portalHalfW, portalH * 0.5, zOff);
    const legR = new THREE.Mesh(archLegGeo, obsidianMat);
    legR.position.set(portalHalfW, portalH * 0.5, zOff);
    const topB = new THREE.Mesh(archTopGeo, goldMetalMat);
    topB.position.set(0, portalH, zOff);
    const glowB = new THREE.Mesh(archGlowGeo, zOff === 0 ? goldGlowMat : cyanGlowMat);
    glowB.position.set(0, portalH - 1.35, zOff);
    pyrGroup.add(legL, legR, topB, glowB);
  }
  disposables.push(archLegGeo, archTopGeo, archGlowGeo);
  group.add(pyrGroup);

  // 4. Two Colossal Golden Horizon Twin Pyramids in the distant dunes
  const horizonPyramids = [
    { x: 1460, z: 420, baseR: 220, height: 215, rot: 0.35 },
    { x: -640, z: -980, baseR: 185, height: 180, rot: 0.78 },
    { x: -720, z: 680, baseR: 155, height: 148, rot: 0.15 },
  ];
  const distPyrGeo = new THREE.ConeGeometry(1, 1, 4);
  const distCapGeo = new THREE.ConeGeometry(0.24, 0.24, 4);
  for (const hp of horizonPyramids) {
    const body = new THREE.Mesh(distPyrGeo, warmStoneMat);
    body.position.set(hp.x, floorY + hp.height * 0.45, hp.z);
    body.scale.set(hp.baseR, hp.height, hp.baseR);
    body.rotation.y = hp.rot;
    const cap = new THREE.Mesh(distCapGeo, goldMetalMat);
    cap.position.set(hp.x, floorY + hp.height * 0.45 + hp.height * 0.382, hp.z);
    cap.scale.set(hp.baseR, hp.height, hp.baseR);
    cap.rotation.y = hp.rot;
    group.add(body, cap);
  }
  disposables.push(distPyrGeo, distCapGeo);

  // 5. Hovering Futuristic Energy Obelisks flanking the desert speedway (InstancedMesh!)
  const obeliskPlacements: { x: number; y: number; z: number; h: number; rotY: number }[] = [];
  for (let i = 70; i < spline.sampleCount - 70; i += 95) {
    const s = spline.samples[i];
    // Skip right next to the Grand Glass Pyramid footprint
    if (Math.hypot(s.pos.x, s.pos.z + 316) < 155) continue;
    const side = ((i / 95) | 0) % 2 === 0 ? 1 : -1;
    const dist = hw + 28 + rand() * 14;
    const ox = s.pos.x + s.flatRight.x * side * dist;
    const oz = s.pos.z + s.flatRight.z * side * dist;
    if (queryRoad(ox, oz).minDist < hw + 22) continue;
    obeliskPlacements.push({
      x: ox,
      y: s.pos.y - 4,
      z: oz,
      h: 22 + rand() * 14,
      rotY: rand() * Math.PI,
    });
  }

  if (obeliskPlacements.length > 0) {
    const pedGeo = new THREE.BoxGeometry(6.5, 5.5, 6.5);
    const shaftGeo = new THREE.CylinderGeometry(1.1, 2.4, 1, 4);
    const tipGeo = new THREE.ConeGeometry(1.1, 3.6, 4);
    const bandGeo = new THREE.BoxGeometry(3.8, 0.9, 3.8);
    const pedInst = new THREE.InstancedMesh(pedGeo, warmStoneMat, obeliskPlacements.length);
    const shaftInst = new THREE.InstancedMesh(shaftGeo, obsidianMat, obeliskPlacements.length);
    const tipInst = new THREE.InstancedMesh(tipGeo, goldMetalMat, obeliskPlacements.length);
    const bandInst = new THREE.InstancedMesh(bandGeo, cyanGlowMat, obeliskPlacements.length);
    const dummy = new THREE.Object3D();

    obeliskPlacements.forEach((o, idx) => {
      dummy.position.set(o.x, o.y + 1.5, o.z);
      dummy.rotation.set(0, o.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      pedInst.setMatrixAt(idx, dummy.matrix);

      // Hovering 5m above pedestal!
      const shaftBaseY = o.y + 9.2;
      dummy.position.set(o.x, shaftBaseY + o.h * 0.5, o.z);
      dummy.scale.set(1, o.h, 1);
      dummy.updateMatrix();
      shaftInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(o.x, shaftBaseY + o.h + 1.8, o.z);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      tipInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(o.x, shaftBaseY + o.h * 0.68, o.z);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      bandInst.setMatrixAt(idx, dummy.matrix);
    });
    group.add(pedInst, shaftInst, tipInst, bandInst);
    disposables.push(pedGeo, shaftGeo, tipGeo, bandGeo);
  }

  // 6. Four Monumental Futuristic Solar Arch Gates spanning high above the highway (+22m clearance)
  const gateTs = [0.22, 0.49, 0.72, 0.87];
  const sLegGeo = new THREE.BoxGeometry(2.6, 28, 3.2);
  const sSpanGeo = new THREE.BoxGeometry(hw * 2 + 12, 2.4, 3.4);
  const sNeonGeo = new THREE.BoxGeometry(hw * 2 + 8, 0.65, 0.75);
  for (const gt of gateTs) {
    const f = spline.getFrameAtDistance(gt * spline.totalLength);
    if (Math.hypot(f.pos.x, f.pos.z + 316) < 140) continue;
    const gObj = new THREE.Group();
    gObj.position.copy(f.pos);
    const fwd = new THREE.Vector3(f.tangent.x, 0, f.tangent.z).normalize();
    const rgt = new THREE.Vector3().crossVectors(fwd, yUp).normalize();
    gObj.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(rgt, yUp, fwd.clone().negate()));

    const lL = new THREE.Mesh(sLegGeo, goldMetalMat);
    lL.position.set(-(hw + 5.2), 11, 0);
    lL.rotation.z = -0.14;
    const lR = new THREE.Mesh(sLegGeo, goldMetalMat);
    lR.position.set(hw + 5.2, 11, 0);
    lR.rotation.z = 0.14;
    const span = new THREE.Mesh(sSpanGeo, obsidianMat);
    span.position.set(0, 23.5, 0);
    const glow = new THREE.Mesh(sNeonGeo, gt === 0.49 ? cyanGlowMat : goldGlowMat);
    glow.position.set(0, 22.1, 0);
    gObj.add(lL, lR, span, glow);
    group.add(gObj);
  }
  disposables.push(sLegGeo, sSpanGeo, sNeonGeo);

  // 7. Instanced Desert Date Palms around the Turquoise Oasis Shore & Reflection Pools
  const palms: { x: number; y: number; z: number; s: number; rotY: number }[] = [];
  for (let i = 0; i < 110; i++) {
    const ang = (i / 110) * Math.PI * 2 + (rand() - 0.5) * 0.08;
    const rad = 186 + rand() * 52;
    const px = oasisX + Math.cos(ang) * rad;
    const pz = oasisZ + Math.sin(ang) * rad;
    const roadInfo = queryRoad(px, pz);
    if (roadInfo.minDist < hw + 18) continue;
    palms.push({
      x: px,
      y: oasisWaterY + 0.5 + rand() * 2.5,
      z: pz,
      s: 0.85 + rand() * 0.55,
      rotY: rand() * Math.PI * 2,
    });
  }
  // Additional palms flanking the Pyramid Courtyard pool
  for (let i = 0; i < 24; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const px = side * (hw + 24 + rand() * 22);
    const pz = -520 - (i >> 1) * 14 + (rand() - 0.5) * 6;
    if (queryRoad(px, pz).minDist < hw + 18) continue;
    palms.push({
      x: px,
      y: 12.5,
      z: pz,
      s: 0.9 + rand() * 0.4,
      rotY: rand() * Math.PI * 2,
    });
  }

  if (palms.length > 0) {
    // Sculpted 6-frond arched desert palm canopy (single merged geometry -> 2 InstancedMeshes total!)
    const pTrunkGeo = new THREE.CylinderGeometry(0.22, 0.44, 10.5, 6);
    const frondPos: number[] = [];
    const frondIdx: number[] = [];
    const frondCount = 6;
    for (let f = 0; f < frondCount; f++) {
      const ang = (f / frondCount) * Math.PI * 2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const px = -sa;
      const pz = ca;
      const baseV = frondPos.length / 3;
      // 4 cross-sections arching outward and drooping gently like real date palm fronds
      const rings: [number, number, number][] = [
        [0.0, 0.35, 0.25],
        [1.8, 1.25, 0.85],
        [3.8, 0.95, 0.65],
        [5.4, -0.35, 0.12],
      ];
      for (const [r, y, hwF] of rings) {
        frondPos.push(ca * r - px * hwF, y, sa * r - pz * hwF);
        frondPos.push(ca * r + px * hwF, y, sa * r + pz * hwF);
      }
      for (let s = 0; s < rings.length - 1; s++) {
        const a = baseV + s * 2;
        frondIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const pCanopyGeo = new THREE.BufferGeometry();
    pCanopyGeo.setAttribute('position', new THREE.Float32BufferAttribute(frondPos, 3));
    pCanopyGeo.setIndex(frondIdx);
    pCanopyGeo.computeVertexNormals();

    const pTrunkMat = new THREE.MeshStandardMaterial({ color: 0x7c5838, roughness: 0.92, metalness: 0.02 });
    const pLeafMat = new THREE.MeshStandardMaterial({
      color: 0x2f8f46,
      roughness: 0.74,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    const trunkInst = new THREE.InstancedMesh(pTrunkGeo, pTrunkMat, palms.length);
    const canopyInst = new THREE.InstancedMesh(pCanopyGeo, pLeafMat, palms.length);
    const dummy = new THREE.Object3D();

    palms.forEach((p, idx) => {
      dummy.position.set(p.x, p.y + 4.8 * p.s, p.z);
      dummy.rotation.set(0.08, p.rotY, 0.06);
      dummy.scale.setScalar(p.s);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(p.x, p.y + 9.8 * p.s, p.z);
      dummy.rotation.set(0.06, p.rotY, 0.04);
      dummy.scale.setScalar(p.s);
      dummy.updateMatrix();
      canopyInst.setMatrixAt(idx, dummy.matrix);
    });
    addShadowCasters(group, trunkInst, canopyInst);
    disposables.push(pTrunkGeo, pCanopyGeo, pTrunkMat, pLeafMat);
  }
}

/**
 * Sakura Cloudline Bright Springtime Cherry Blossom & Alpine Lake World (`theme === 'sakura'`):
 * - Fast spatial-grid carved 132x132 spring hillside & turquoise highland lake basin (zero road clipping)
 * - Colossal Snow-Capped Mt. Fuji horizon peak + floating sunlit cloud collar framed on the main straight
 * - Sunlit Sakura Blossom Canopy Corridor (240+ instanced flowering cherry trees + arched overhead blossom boughs)
 * - Lightweight 220-petal drifting sakura snow InstancedMesh (1 draw call, zero per-frame allocations)
 * - Iconic Vermilion Floating Lakeside Torii, 2 highway shrine Torii gates & hilltop Five-Story Pagoda
 */
function buildSakuraCloudlineWorld(
  spline: TrackSpline,
  group: THREE.Group,
  disposables: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[],
  rand: () => number,
  floorY: number,
  waterNormal: THREE.CanvasTexture,
  animatedUpdaters: ((dt: number, elapsed: number) => void)[]
): void {
  const hw = spline.halfWidth;

  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < spline.sampleCount; i += 3) {
    const p = spline.samples[i].pos;
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  const cx = (minX + maxX) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  const spanX = Math.max(maxX - minX + 2000, 3400);
  const spanZ = Math.max(maxZ - minZ + 2000, 3400);

  // Fast 110m spatial hash grid for O(1) road clearance queries
  const cellSize = 110;
  type RoadCellSample = { x: number; y: number; z: number; bankDrop: number };
  const grid = new Map<string, RoadCellSample[]>();
  for (let i = 0; i < spline.sampleCount; i += 3) {
    const s = spline.samples[i];
    const entry: RoadCellSample = {
      x: s.pos.x,
      y: s.pos.y,
      z: s.pos.z,
      bankDrop: hw * Math.sin(Math.abs(s.bank)),
    };
    const key = `${Math.floor(entry.x / cellSize)}_${Math.floor(entry.z / cellSize)}`;
    let bucket = grid.get(key);
    if (!bucket) {
      bucket = [];
      grid.set(key, bucket);
    }
    bucket.push(entry);
  }

  const queryRoad = (x: number, z: number): { minDist: number; roadY: number; bankDrop: number } => {
    const gx = Math.floor(x / cellSize);
    const gz = Math.floor(z / cellSize);
    let bestSq = Infinity;
    let best: RoadCellSample | null = null;
    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        const bucket = grid.get(`${gx + dx}_${gz + dz}`);
        if (!bucket) continue;
        for (let k = 0; k < bucket.length; k++) {
          const r = bucket[k];
          const ex = r.x - x;
          const ez = r.z - z;
          const dSq = ex * ex + ez * ez;
          if (dSq < bestSq) {
            bestSq = dSq;
            best = r;
          }
        }
      }
    }
    if (!best) return { minDist: 260, roadY: 18, bankDrop: 0 };
    return { minDist: Math.sqrt(bestSq), roadY: best.y, bankDrop: best.bankDrop };
  };

  // Shimmering Highland Lake basin nestled cleanly in the Western Valley below the downhill mountain ridge
  const lakeX = -780;
  const lakeZ = -480;
  const lakeWaterY = 4.2;

  const fbmSpring = (x: number, z: number): number => {
    const n1 = Math.sin(x * 0.0022 + 0.5) * Math.cos(z * 0.0020 - 0.6);
    const n2 = Math.sin(x * 0.0048 - z * 0.0042) * 0.52;
    const n3 = Math.cos(x * 0.0095 + z * 0.0085) * 0.22;
    return Math.max(0, (n1 + n2 + n3 + 1.65) * 0.34);
  };

  // 1. Terraced Ascending Sakura Mountain & Western Valley Lake Terrain (140x140, strict >= 8.5m road clearance!)
  const segs = 140;
  const terrGeo = new THREE.PlaneGeometry(spanX, spanZ, segs, segs);
  terrGeo.rotateX(-Math.PI / 2);
  const posAttr = terrGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);

  const cMeadow = new THREE.Color(0x529457);
  const cPineSlope = new THREE.Color(0x2d6044);
  const cRidge = new THREE.Color(0x5e7c6a);
  const cBlossomPatch = new THREE.Color(0xe6a6c6);
  const cShore = new THREE.Color(0x88b09c);
  const cTmp = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const wx = posAttr.getX(i) + cx;
    const wz = posAttr.getZ(i) + cz;
    const info = queryRoad(wx, wz);

    // Real terraced mountain slope rising smoothly northward from the valley (z=+250) to the 138m summit (z=-1150)
    const northSlope = smoothstep(260, -1180, wz);
    const eastRidge = smoothstep(-520, 480, wx);
    const mountainBaseY = floorY + 8 + northSlope * (105 + eastRidge * 52) + fbmSpring(wx, wz) * 44;

    const safeClear = hw + 22;
    const rimDist = hw + 115;
    const corridorT = smoothstep(safeClear, rimDist, info.minDist);
    const safeFloor = info.roadY - info.bankDrop - 8.5;

    let wy =
      info.minDist < safeClear
        ? safeFloor
        : lerp(safeFloor, mountainBaseY, corridorT);

    // Carve broad scenic Azure Highland Lake basin cleanly in the western valley (strictly clear of road!)
    const dLake = Math.hypot(wx - lakeX, wz - lakeZ);
    if (dLake < 395 && info.minDist > hw + 28) {
      const basinT = smoothstep(395, 220, dLake) * smoothstep(hw + 28, hw + 75, info.minDist);
      wy = lerp(wy, lakeWaterY - 5.5, basinT);
    }

    posAttr.setXYZ(i, wx, wy, wz);

    const elevT = clamp((wy - floorY) / 155, 0, 1);
    const blossomPatch = smoothstep(0.50, 0.84, Math.sin(wx * 0.0085) * Math.cos(wz * 0.0075) * 0.5 + 0.5);
    cTmp.copy(cMeadow).lerp(cPineSlope, clamp(elevT * 1.35, 0, 1)).lerp(cRidge, Math.max(0, elevT - 0.58) * 1.15);
    if (wy > 6 && wy < 138) {
      cTmp.lerp(cBlossomPatch, blossomPatch * 0.34);
    }
    if (dLake < 395 && wy < lakeWaterY + 5) {
      cTmp.lerp(cShore, smoothstep(lakeWaterY + 5, lakeWaterY + 0.4, wy) * 0.65);
    }
    colors[i * 3] = cTmp.r;
    colors[i * 3 + 1] = cTmp.g;
    colors[i * 3 + 2] = cTmp.b;
  }

  terrGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrGeo.computeVertexNormals();
  const terrMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.04,
  });
  group.add(new THREE.Mesh(terrGeo, terrMat));
  disposables.push(terrGeo, terrMat);

  // 2. Crystal Azure Valley Lake + Sunlit Floating Cloud-Sea Mist Banks (above Tier 1 so summit climbs ABOVE clouds!)
  const lakeGeo = new THREE.CircleGeometry(340, 56);
  lakeGeo.rotateX(-Math.PI / 2);
  const lakeMat = new THREE.MeshStandardMaterial({
    color: 0x228be6,
    normalMap: waterNormal,
    normalScale: new THREE.Vector2(0.5, 0.5),
    roughness: 0.16,
    metalness: 0.38,
    envMapIntensity: 1.25,
  });
  const lakeMesh = new THREE.Mesh(lakeGeo, lakeMat);
  lakeMesh.position.set(lakeX, lakeWaterY, lakeZ);
  group.add(lakeMesh);
  disposables.push(lakeGeo, lakeMat);

  const mistGeo = new THREE.CircleGeometry(1, 32);
  mistGeo.rotateX(-Math.PI / 2);
  const mistMat = new THREE.MeshBasicMaterial({
    color: 0xfff4f9,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  const cloudBanks: [number, number, number, number, number][] = [
    [-820, 52, -620, 420, 290],
    [-220, 62, -1680, 780, 340],
    [920, 58, -740, 380, 310],
  ];
  for (const [mx, my, mz, rx, rz] of cloudBanks) {
    const m = new THREE.Mesh(mistGeo, mistMat);
    m.position.set(mx, my, mz);
    m.scale.set(rx, 1, rz);
    group.add(m);
  }
  disposables.push(mistGeo, mistMat);

  // 3. SIGNATURE HORIZON LANDMARK: Majestic Snow-Capped Mt. Fuji Peak (830m+ clear of EVERY road point!)
  const fujiGroup = new THREE.Group();
  fujiGroup.position.set(-260, floorY - 12, -2680);
  const fujiBaseGeo = new THREE.CylinderGeometry(96, 760, 760, 32, 1, false);
  const fujiSnowGeo = new THREE.CylinderGeometry(100, 412, 298, 32, 1, false);
  const fujiSlopeMat = new THREE.MeshStandardMaterial({
    color: 0x3b527c,
    roughness: 0.86,
    metalness: 0.04,
    fog: false,
  });
  const fujiSnowMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xe0f2fe,
    emissiveIntensity: 0.18,
    roughness: 0.56,
    metalness: 0.04,
    fog: false,
  });
  const fujiBase = new THREE.Mesh(fujiBaseGeo, fujiSlopeMat);
  fujiBase.position.y = 380;
  const fujiSnow = new THREE.Mesh(fujiSnowGeo, fujiSnowMat);
  fujiSnow.position.y = 612;
  // Soft luminous sunlit cloud sea ring wrapping Mt. Fuji's mid-slope
  const cloudRingGeo = new THREE.TorusGeometry(590, 52, 8, 36);
  cloudRingGeo.rotateX(Math.PI * 0.5);
  const cloudRingMat = new THREE.MeshBasicMaterial({
    color: 0xfff5f9,
    transparent: true,
    opacity: 0.46,
    depthWrite: false,
    fog: false,
  });
  const cloudRing = new THREE.Mesh(cloudRingGeo, cloudRingMat);
  cloudRing.position.y = 225;
  cloudRing.scale.set(1.18, 0.34, 1.0);
  fujiGroup.add(fujiBase, fujiSnow, cloudRing);
  group.add(fujiGroup);
  disposables.push(fujiBaseGeo, fujiSnowGeo, fujiSlopeMat, fujiSnowMat, cloudRingGeo, cloudRingMat);

  // 4. Vermilion Lake Torii + 3 Deep-Grounded Mountain Shrine Torii Portals (clearance +21m)
  const vermilionMat = new THREE.MeshStandardMaterial({ color: 0xd93829, roughness: 0.44, metalness: 0.14 });
  const blackCapMat = new THREE.MeshStandardMaterial({ color: 0x1e222b, roughness: 0.48, metalness: 0.25 });
  const goldTrimMat = new THREE.MeshStandardMaterial({ color: 0xf5c542, roughness: 0.32, metalness: 0.78 });
  disposables.push(vermilionMat, blackCapMat, goldTrimMat);

  const buildTorii = (spanW: number, pillarH: number, extendBelow = 0): THREE.Group => {
    const tg = new THREE.Group();
    const totalPillarH = pillarH + extendBelow;
    const pGeo = new THREE.CylinderGeometry(pillarH * 0.045, pillarH * 0.062, totalPillarH, 10);
    const topGeo = new THREE.BoxGeometry(spanW * 1.32, pillarH * 0.085, pillarH * 0.11);
    const capGeo = new THREE.BoxGeometry(spanW * 1.36, pillarH * 0.045, pillarH * 0.125);
    const subGeo = new THREE.BoxGeometry(spanW * 1.12, pillarH * 0.06, pillarH * 0.085);
    const plaqueGeo = new THREE.BoxGeometry(pillarH * 0.14, pillarH * 0.16, pillarH * 0.09);
    disposables.push(pGeo, topGeo, capGeo, subGeo, plaqueGeo);

    const pCenterY = pillarH - totalPillarH * 0.5;
    const pL = new THREE.Mesh(pGeo, vermilionMat);
    pL.position.set(-spanW * 0.5, pCenterY, 0);
    const pR = new THREE.Mesh(pGeo, vermilionMat);
    pR.position.set(spanW * 0.5, pCenterY, 0);
    const top = new THREE.Mesh(topGeo, vermilionMat);
    top.position.set(0, pillarH, 0);
    const cap = new THREE.Mesh(capGeo, blackCapMat);
    cap.position.set(0, pillarH + pillarH * 0.065, 0);
    const sub = new THREE.Mesh(subGeo, vermilionMat);
    sub.position.set(0, pillarH * 0.82, 0);
    const plaque = new THREE.Mesh(plaqueGeo, goldTrimMat);
    plaque.position.set(0, pillarH * 0.91, 0);
    tg.add(pL, pR, top, cap, sub, plaque);
    return tg;
  };

  // Giant Floating Lakeside Torii gleaming in the western valley lake below the downhill ridge
  const lakeTorii = buildTorii(32, 36, 14);
  lakeTorii.position.set(lakeX + 105, lakeWaterY - 1, lakeZ + 25);
  lakeTorii.rotation.y = 0.65;
  group.add(lakeTorii);

  // Three monumental Mountain Shrine Torii Portals (Valley Gate, 138m Summit Sanctuary Gate, Downhill Gate)
  const yUp = new THREE.Vector3(0, 1, 0);
  for (const gt of [0.022, 0.525, 0.835]) {
    const f = spline.getFrameAtDistance(gt * spline.totalLength);
    const gate = buildTorii(hw * 2 + 12, 23, 56);
    gate.position.set(f.pos.x, f.pos.y - 1.5, f.pos.z);
    const fwd = new THREE.Vector3(f.tangent.x, 0, f.tangent.z).normalize();
    const rgt = new THREE.Vector3().crossVectors(fwd, yUp).normalize();
    gate.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(rgt, yUp, fwd.clone().negate()));
    group.add(gate);
  }

  // 5. Cloud-Sea Summit Five-Story Vermilion & White Pagoda crowning the 138m Peak Overlook!
  const pagoda = new THREE.Group();
  pagoda.position.set(60, 130, -1205);
  const pagWallMat = new THREE.MeshStandardMaterial({ color: 0xf8f3ee, roughness: 0.72 });
  const pagRoofGeo = new THREE.ConeGeometry(1, 0.42, 4);
  pagRoofGeo.rotateY(Math.PI * 0.25);
  const pagCoreGeo = new THREE.BoxGeometry(1, 1, 1);
  const spireGeo = new THREE.CylinderGeometry(0.22, 0.55, 16, 8);
  disposables.push(pagWallMat, pagRoofGeo, pagCoreGeo, spireGeo);
  for (let tier = 0; tier < 5; tier++) {
    const w = 18 - tier * 2.0;
    const y = tier * 9.2;
    const core = new THREE.Mesh(pagCoreGeo, tier % 2 === 0 ? vermilionMat : pagWallMat);
    core.position.y = y + 4.4;
    core.scale.set(w * 0.72, 8.4, w * 0.72);
    const roof = new THREE.Mesh(pagRoofGeo, blackCapMat);
    roof.position.y = y + 9.4;
    roof.scale.set(w * 1.18, w * 0.56, w * 1.18);
    pagoda.add(core, roof);
  }
  const pagSpire = new THREE.Mesh(spireGeo, goldTrimMat);
  pagSpire.position.y = 5 * 9.2 + 8.5;
  pagoda.add(pagSpire);
  group.add(pagoda);

  // 6. Organic Multi-Cluster Sakura Cherry Trees lining EVERY Winding Mountain Tier & Summit (3 InstancedMeshes!)
  const sakuraTrees: { x: number; y: number; z: number; s: number; rotY: number; archIn: number }[] = [];
  for (let i = 8; i < spline.sampleCount - 8; i += 10) {
    const f = spline.samples[i];
    const onBlossomCorridor =
      (Math.abs(f.pos.x) < 35 && f.pos.z < -25 && f.pos.z > -200) ||
      (f.pos.y > 130 && f.pos.z < -1050);
    const sides = onBlossomCorridor ? ([-1, 1] as const) : [((i / 10) | 0) % 2 === 0 ? -1 : 1];
    for (const side of sides) {
      const dist = onBlossomCorridor ? hw + 9.0 + rand() * 3.0 : hw + 11.5 + rand() * 19;
      const tx = f.pos.x + f.flatRight.x * side * dist;
      const tz = f.pos.z + f.flatRight.z * side * dist;
      if (Math.hypot(tx - lakeX, tz - lakeZ) < 335) continue;
      if (queryRoad(tx, tz).minDist < hw + 8.0) continue;
      sakuraTrees.push({
        x: tx,
        y: f.pos.y - 3.0,
        z: tz,
        s: onBlossomCorridor ? 1.18 + rand() * 0.25 : 0.92 + rand() * 0.52,
        rotY: rand() * Math.PI * 2,
        archIn: onBlossomCorridor ? -side : 0,
      });
    }
  }

  if (sakuraTrees.length > 0) {
    const mergeNonIndexed = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
      const converted = parts.map((p) => (p.index ? p.toNonIndexed() : p));
      let totalVerts = 0;
      for (const p of converted) totalVerts += p.attributes.position.count;
      const posArr = new Float32Array(totalVerts * 3);
      const normArr = new Float32Array(totalVerts * 3);
      let cursor = 0;
      for (const p of converted) {
        if (!p.attributes.normal) p.computeVertexNormals();
        posArr.set(p.attributes.position.array as Float32Array, cursor * 3);
        normArr.set(p.attributes.normal.array as Float32Array, cursor * 3);
        cursor += p.attributes.position.count;
        p.dispose();
      }
      const out = new THREE.BufferGeometry();
      out.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
      out.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
      return out;
    };

    // Sculpted forked cherry trunk (main trunk + 2 spreading boughs, deeply rooted)
    const trunkMain = new THREE.CylinderGeometry(0.34, 0.72, 11.5, 7);
    trunkMain.translate(0, 2.2, 0);
    const branchL = new THREE.CylinderGeometry(0.18, 0.34, 5.2, 6);
    branchL.rotateZ(0.55);
    branchL.translate(-1.8, 7.6, 0.5);
    const branchR = new THREE.CylinderGeometry(0.18, 0.34, 5.0, 6);
    branchR.rotateZ(-0.52);
    branchR.rotateY(0.9);
    branchR.translate(1.7, 7.8, -0.8);
    const trunkGeo = mergeNonIndexed([trunkMain, branchL, branchR]);

    // Organic 6-puff cherry blossom cluster (soft petal pink)
    const pinkPuffs: THREE.BufferGeometry[] = [];
    const pinkSpecs: [number, number, number, number, number, number][] = [
      [0, 0.4, 0, 4.4, 2.9, 4.2],
      [-3.4, -0.4, 1.4, 3.3, 2.3, 3.1],
      [3.5, -0.3, -1.2, 3.4, 2.4, 3.2],
      [1.2, 1.1, 2.9, 3.0, 2.2, 2.9],
      [-1.8, 0.8, -2.8, 3.1, 2.2, 3.0],
      [0.4, 2.3, 0.2, 2.8, 2.0, 2.7],
    ];
    for (const [px, py, pz, sx, sy, sz] of pinkSpecs) {
      const g = new THREE.IcosahedronGeometry(1, 0);
      g.scale(sx, sy, sz);
      g.translate(px, py, pz);
      pinkPuffs.push(g);
    }
    const crownPinkGeo = mergeNonIndexed(pinkPuffs);

    // Lighter sunlit sakura-white upper highlight blossoms (4 airy clusters)
    const lightPuffs: THREE.BufferGeometry[] = [];
    const lightSpecs: [number, number, number, number, number, number][] = [
      [-2.1, 1.8, 1.7, 2.5, 1.7, 2.4],
      [2.4, 1.6, -1.5, 2.6, 1.8, 2.5],
      [0.2, 2.6, -1.8, 2.3, 1.6, 2.2],
      [2.6, 0.3, 2.1, 2.2, 1.6, 2.1],
    ];
    for (const [px, py, pz, sx, sy, sz] of lightSpecs) {
      const g = new THREE.IcosahedronGeometry(1, 0);
      g.scale(sx, sy, sz);
      g.translate(px, py, pz);
      lightPuffs.push(g);
    }
    const crownLightGeo = mergeNonIndexed(lightPuffs);

    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x453024, roughness: 0.94, metalness: 0.02 });
    const sakuraPinkMat = new THREE.MeshStandardMaterial({
      color: 0xf79ac0,
      roughness: 0.74,
      metalness: 0.02,
      flatShading: true,
    });
    const sakuraWhiteMat = new THREE.MeshStandardMaterial({
      color: 0xffe4f0,
      roughness: 0.66,
      metalness: 0.02,
      flatShading: true,
    });

    const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, sakuraTrees.length);
    const pinkInst = new THREE.InstancedMesh(crownPinkGeo, sakuraPinkMat, sakuraTrees.length);
    const whiteInst = new THREE.InstancedMesh(crownLightGeo, sakuraWhiteMat, sakuraTrees.length);
    const dummy = new THREE.Object3D();

    sakuraTrees.forEach((tr, idx) => {
      dummy.position.set(tr.x, tr.y, tr.z);
      dummy.rotation.set(0, tr.rotY, tr.archIn * 0.18);
      dummy.scale.setScalar(tr.s);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(idx, dummy.matrix);

      // Lean sculpted blossom clusters gracefully inward high above the corridor (+14m..+18m clearance!)
      const leanX = tr.archIn * 4.8 * tr.s;
      dummy.position.set(tr.x + leanX, tr.y + 10.6 * tr.s, tr.z);
      dummy.rotation.set(0, tr.rotY, 0);
      dummy.scale.setScalar(tr.s);
      dummy.updateMatrix();
      pinkInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(tr.x + leanX * 1.15, tr.y + 11.4 * tr.s, tr.z);
      dummy.rotation.set(0, tr.rotY + 0.5, 0);
      dummy.scale.setScalar(tr.s);
      dummy.updateMatrix();
      whiteInst.setMatrixAt(idx, dummy.matrix);
    });
    addShadowCasters(group, trunkInst, pinkInst, whiteInst);
    disposables.push(trunkGeo, crownPinkGeo, crownLightGeo, trunkMat, sakuraPinkMat, sakuraWhiteMat);
  }

  // 7. Lightweight Drifting Sakura Petals (1 single InstancedMesh, 220 petals, zero per-frame allocs!)
  const petalCount = 220;
  const petalGeo = new THREE.PlaneGeometry(0.46, 0.3);
  const petalMat = new THREE.MeshBasicMaterial({
    color: 0xfbcfe8,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.88,
  });
  const petalInst = new THREE.InstancedMesh(petalGeo, petalMat, petalCount);
  const petalSeeds = new Float32Array(petalCount * 6);
  for (let i = 0; i < petalCount; i++) {
    const sample = spline.samples[Math.floor(rand() * spline.sampleCount)];
    const off = i * 6;
    petalSeeds[off + 0] = sample.pos.x + (rand() - 0.5) * 44;
    petalSeeds[off + 1] = sample.pos.y + 2 + rand() * 16;
    petalSeeds[off + 2] = sample.pos.z + (rand() - 0.5) * 44;
    petalSeeds[off + 3] = rand() * Math.PI * 2; // phase
    petalSeeds[off + 4] = 1.6 + rand() * 2.2;   // fall speed
    petalSeeds[off + 5] = sample.pos.y + 1.5;   // base floor Y
  }
  const petalDummy = new THREE.Object3D();
  const updatePetals = (_dt: number, elapsed: number) => {
    for (let i = 0; i < petalCount; i++) {
      const off = i * 6;
      const bx = petalSeeds[off + 0];
      const by = petalSeeds[off + 1];
      const bz = petalSeeds[off + 2];
      const ph = petalSeeds[off + 3];
      const spd = petalSeeds[off + 4];
      const floor = petalSeeds[off + 5];
      const span = 18;
      const y = floor + (((by - floor - elapsed * spd) % span) + span) % span;
      const x = bx + Math.sin(elapsed * 1.4 + ph) * 3.8;
      const z = bz + Math.cos(elapsed * 1.1 + ph * 1.3) * 3.2;
      petalDummy.position.set(x, y, z);
      petalDummy.rotation.set(elapsed * 2.1 + ph, elapsed * 1.7 + ph, Math.sin(elapsed + ph));
      petalDummy.updateMatrix();
      petalInst.setMatrixAt(i, petalDummy.matrix);
    }
    petalInst.instanceMatrix.needsUpdate = true;
  };
  updatePetals(0, 0);
  petalInst.frustumCulled = false;
  group.add(petalInst);
  disposables.push(petalGeo, petalMat);
  animatedUpdaters.push(updatePetals);
}

/**
 * Apex Sky Coaster World (Neon Sky-Park 360° Vertical Loop & Ascending Sky Helix):
 * - Glowing tubular steel rib arches & outer A-frame buttresses framing the true 146m 360° vertical loop
 * - 145m illuminated central Sky-Helix Spire Tower with radial cantilever struts (zero pier clipping!)
 * - Giant 162m animated rotating Neon Ferris Wheel overlooking the bay and vertical loop
 * - Overlap-safe brushed-steel tubular coaster pylons with glowing neon collars
 * - Distant neon amusement-park harbor skyline & twinkling midnight starfield
 */
function buildApexCoasterWorld(
  spline: TrackSpline,
  group: THREE.Group,
  disposables: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[],
  rand: () => number,
  waterY: number,
  animatedUpdaters: ((dt: number, elapsed: number) => void)[]
): void {
  const hw = spline.halfWidth;
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x263147,
    roughness: 0.38,
    metalness: 0.78,
  });
  const titaniumMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    roughness: 0.34,
    metalness: 0.84,
  });
  const cyanGlowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0x00f0ff).multiplyScalar(1.65),
    toneMapped: false,
  });
  const magentaGlowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xff2a9d).multiplyScalar(1.65),
    toneMapped: false,
  });
  const goldGlowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xfbbf24).multiplyScalar(1.55),
    toneMapped: false,
  });
  disposables.push(steelMat, titaniumMat, cyanGlowMat, magentaGlowMat, goldGlowMat);

  // 1. Banked steel caps, vertical pylons and radial helix struts.
  const supports = createCoasterSupports(spline, waterY, steelMat, titaniumMat, cyanGlowMat, magentaGlowMat);
  group.add(...Object.values(supports));
  // Both ring colours share a single geometry.
  disposables.push(supports.columns.geometry, supports.caps.geometry, supports.cyanRings.geometry, supports.struts.geometry);

  // 2. SIGNATURE 360° VERTICAL LOOP: Glowing Neon Steel Rib Arches + Outer A-Frame Buttresses!
  const loopArchRadius = hw + 3.4;
  const outerRibGeo = new THREE.TorusGeometry(loopArchRadius, 0.75, 8, 28, Math.PI * 1.12);
  const innerNeonGeo = new THREE.TorusGeometry(loopArchRadius - 0.85, 0.34, 8, 28, Math.PI * 1.08);
  disposables.push(outerRibGeo, innerNeonGeo);

  const basis = new THREE.Matrix4();
  const loopRibSamples: number[] = [];
  for (let i = 0; i < spline.sampleCount; i += 14) {
    if (spline.samples[i].up.y < 0.88) {
      loopRibSamples.push(i);
    }
  }
  loopRibSamples.forEach((sIdx, idx) => {
    const f = spline.samples[sIdx];
    const ribGroup = new THREE.Group();
    ribGroup.position.copy(f.pos).addScaledVector(f.up, 2.2);
    basis.makeBasis(f.right, f.up, f.tangent.clone().negate());
    ribGroup.quaternion.setFromRotationMatrix(basis);

    const steelArch = new THREE.Mesh(outerRibGeo, titaniumMat);
    steelArch.rotation.z = -Math.PI * 0.06;
    const neonArch = new THREE.Mesh(innerNeonGeo, idx % 2 === 0 ? cyanGlowMat : magentaGlowMat);
    neonArch.rotation.z = -Math.PI * 0.04;
    ribGroup.add(steelArch, neonArch);
    group.add(ribGroup);
  });

  // 4 Monumental Steel A-Frame Buttress Legs flanking the outer shoulders of the 360° loop (strictly outside x=0 & x=44!)
  const buttressGeo = new THREE.CylinderGeometry(1.4, 2.8, 1, 10);
  const beaconCapGeo = new THREE.OctahedronGeometry(2.6, 0);
  disposables.push(buttressGeo, beaconCapGeo);
  const buttressSpecs: [number, number, number, number, number, number][] = [
    [-46, waterY, -535, -18, 86, -514],
    [-46, waterY, -365, -18, 86, -386],
    [90, waterY, -535, 62, 86, -514],
    [90, waterY, -365, 62, 86, -386],
  ];
  const vFrom = new THREE.Vector3();
  const vTo = new THREE.Vector3();
  const vDir = new THREE.Vector3();
  const vUp = new THREE.Vector3(0, 1, 0);
  buttressSpecs.forEach(([x0, y0, z0, x1, y1, z1], idx) => {
    vFrom.set(x0, y0, z0);
    vTo.set(x1, y1, z1);
    const len = vFrom.distanceTo(vTo);
    vDir.subVectors(vTo, vFrom).normalize();
    const leg = new THREE.Mesh(buttressGeo, steelMat);
    leg.position.copy(vFrom).addScaledVector(vDir, len * 0.5);
    leg.quaternion.setFromUnitVectors(vUp, vDir);
    leg.scale.set(1, len, 1);
    const cap = new THREE.Mesh(beaconCapGeo, idx < 2 ? cyanGlowMat : magentaGlowMat);
    cap.position.copy(vTo);
    group.add(leg, cap);
  });

  // 3. 360° ASCENDING SKY HELIX: 145m Illuminated Central Spire Tower + Radial Cantilever Struts!
  const spireGroup = new THREE.Group();
  spireGroup.position.set(HELIX_X, waterY, HELIX_Z);
  const spireCoreGeo = new THREE.CylinderGeometry(6.5, 16.5, 146, 12);
  const spireTipGeo = new THREE.ConeGeometry(6.5, 28, 12);
  const spireRingGeo = new THREE.TorusGeometry(19, 0.85, 8, 28);
  spireRingGeo.rotateX(Math.PI * 0.5);
  const spireCore = new THREE.Mesh(spireCoreGeo, steelMat);
  spireCore.position.y = 73;
  const spireTip = new THREE.Mesh(spireTipGeo, cyanGlowMat);
  spireTip.position.y = 160;
  spireGroup.add(spireCore, spireTip);
  for (let r = 0; r < 6; r++) {
    const ring = new THREE.Mesh(spireRingGeo, r % 2 === 0 ? cyanGlowMat : magentaGlowMat);
    ring.position.y = 22 + r * 20;
    const sc = 1.0 - r * 0.08;
    ring.scale.set(sc, 1, sc);
    spireGroup.add(ring);
  }
  group.add(spireGroup);
  disposables.push(spireCoreGeo, spireTipGeo, spireRingGeo);

  // 4. GIANT ANIMATED ROTATING NEON FERRIS WHEEL (162m tall overlooking the 360° Loop & Bay!)
  const ferrisGroup = new THREE.Group();
  ferrisGroup.position.set(-225, waterY, -560);
  ferrisGroup.rotation.y = 0.42;

  const wheelR = 72;
  const hubY = 88;
  const fLegGeo = new THREE.CylinderGeometry(1.8, 3.0, 96, 10);
  const fRimOuterGeo = new THREE.TorusGeometry(wheelR, 1.6, 10, 48);
  const fRimInnerGeo = new THREE.TorusGeometry(wheelR * 0.68, 0.95, 8, 36);
  const fSpokeGeo = new THREE.CylinderGeometry(0.45, 0.45, wheelR * 2, 6);
  const fHubGeo = new THREE.CylinderGeometry(5.5, 5.5, 8, 16);
  fHubGeo.rotateX(Math.PI * 0.5);
  const fPodGeo = new THREE.BoxGeometry(5.8, 4.4, 5.8);
  const pierDeckGeo = new THREE.CylinderGeometry(42, 48, 4, 24);
  disposables.push(fLegGeo, fRimOuterGeo, fRimInnerGeo, fSpokeGeo, fHubGeo, fPodGeo, pierDeckGeo);

  const pierDeck = new THREE.Mesh(pierDeckGeo, steelMat);
  pierDeck.position.y = 2;
  ferrisGroup.add(pierDeck);

  // Four A-frame legs anchored on the bay pier supporting the giant Ferris hub
  const legPairs: [number, number, number][] = [
    [-22, -10, 0.24],
    [22, -10, -0.24],
    [-22, 10, 0.24],
    [22, 10, -0.24],
  ];
  for (const [lx, lz, rz] of legPairs) {
    const leg = new THREE.Mesh(fLegGeo, titaniumMat);
    leg.position.set(lx, 44, lz);
    leg.rotation.z = rz;
    ferrisGroup.add(leg);
  }

  const wheelPivot = new THREE.Group();
  wheelPivot.position.y = hubY;
  const rimF = new THREE.Mesh(fRimOuterGeo, magentaGlowMat);
  rimF.position.z = 3.5;
  const rimB = new THREE.Mesh(fRimOuterGeo, cyanGlowMat);
  rimB.position.z = -3.5;
  const rimInner = new THREE.Mesh(fRimInnerGeo, goldGlowMat);
  const hubMesh = new THREE.Mesh(fHubGeo, cyanGlowMat);
  wheelPivot.add(rimF, rimB, rimInner, hubMesh);

  for (let s = 0; s < 8; s++) {
    const spoke = new THREE.Mesh(fSpokeGeo, titaniumMat);
    spoke.rotation.z = (s / 8) * Math.PI;
    wheelPivot.add(spoke);
  }
  for (let p = 0; p < 16; p++) {
    const a = (p / 16) * Math.PI * 2;
    const pod = new THREE.Mesh(fPodGeo, p % 2 === 0 ? cyanGlowMat : goldGlowMat);
    pod.position.set(Math.cos(a) * wheelR, Math.sin(a) * wheelR, 0);
    wheelPivot.add(pod);
  }
  ferrisGroup.add(wheelPivot);
  group.add(ferrisGroup);

  // Smooth Ferris Wheel rotation via animatedUpdaters (zero allocations!)
  animatedUpdaters.push((dt) => {
    wheelPivot.rotation.z += dt * 0.22;
  });

  // 5. Glowing Sky-Park Neon Portal Hoops along flat/high-speed sections (+17m clear!)
  const portalOuterGeo = new THREE.TorusGeometry(hw + 5.2, 0.65, 8, 32, Math.PI * 1.16);
  const portalInnerGeo = new THREE.TorusGeometry(hw + 4.3, 0.3, 8, 32, Math.PI * 1.12);
  disposables.push(portalOuterGeo, portalInnerGeo);
  for (const [idx, pt] of [0.04, 0.21, 0.67, 0.89].entries()) {
    const f = spline.getFrameAtDistance(pt * spline.totalLength);
    if (f.up.y < 0.85) continue;
    const portal = new THREE.Group();
    portal.position.copy(f.pos).addScaledVector(f.up, 2.4);
    basis.makeBasis(f.right, f.up, f.tangent.clone().negate());
    portal.quaternion.setFromRotationMatrix(basis);
    const pOut = new THREE.Mesh(portalOuterGeo, titaniumMat);
    pOut.rotation.z = -Math.PI * 0.08;
    const pIn = new THREE.Mesh(portalInnerGeo, idx % 2 === 0 ? cyanGlowMat : magentaGlowMat);
    pIn.rotation.z = -Math.PI * 0.06;
    portal.add(pOut, pIn);
    group.add(portal);
  }

  // 6. Distant Starlight Theme-Park Harbor Towers (1 InstancedMesh + glowing crown strips)
  const bldgPbr = createBuildingPBRTextures();
  const bldgMat = new THREE.MeshStandardMaterial({
    map: bldgPbr.map,
    emissive: 0xffffff,
    emissiveMap: bldgPbr.emissiveMap,
    emissiveIntensity: 0.9,
    roughness: 0.42,
    metalness: 0.48,
  });
  const bldgGeo = new THREE.BoxGeometry(1, 1, 1);
  const crownGeo = new THREE.BoxGeometry(1, 2.4, 1);
  disposables.push(bldgPbr.map, bldgPbr.emissiveMap, bldgMat, bldgGeo, crownGeo);

  const towers: { x: number; z: number; w: number; h: number; d: number; isCyan: boolean }[] = [];
  for (let k = 0; k < 220 && towers.length < 78; k++) {
    const angle = (k / 220) * Math.PI * 2 + rand() * 0.14;
    const dist = 760 + rand() * 580;
    const tx = 440 + Math.cos(angle) * dist;
    const tz = -420 + Math.sin(angle) * dist;
    if (spline.minHorizontalDistanceToTrack(tx, tz) < hw + 55) continue;
    if (Math.hypot(tx + 225, tz + 560) < 120) continue; // Keep Ferris wheel bay clear
    towers.push({
      x: tx,
      z: tz,
      w: 24 + rand() * 28,
      h: 55 + rand() * 145,
      d: 24 + rand() * 28,
      isCyan: rand() > 0.5,
    });
  }
  if (towers.length > 0) {
    const tInst = new THREE.InstancedMesh(bldgGeo, bldgMat, towers.length);
    const cCyan = new THREE.InstancedMesh(crownGeo, cyanGlowMat, towers.length);
    const cMag = new THREE.InstancedMesh(crownGeo, magentaGlowMat, towers.length);
    const dummy = new THREE.Object3D();
    let cc = 0;
    let cm = 0;
    towers.forEach((b, idx) => {
      dummy.position.set(b.x, waterY + b.h * 0.5, b.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(b.w, b.h, b.d);
      dummy.updateMatrix();
      tInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(b.x, waterY + b.h + 1.4, b.z);
      dummy.scale.set(b.w * 0.92, 1, b.d * 0.92);
      dummy.updateMatrix();
      if (b.isCyan) cCyan.setMatrixAt(cc++, dummy.matrix);
      else cMag.setMatrixAt(cm++, dummy.matrix);
    });
    cCyan.count = cc;
    cMag.count = cm;
    group.add(tInst, cCyan, cMag);
  }

  // 7. Crisp Midnight Sky-Park Starfield Dome (1 single Points draw call, fog: false)
  const starCount = 360;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const theta = rand() * Math.PI * 2;
    const phi = rand() * Math.PI * 0.44;
    const r = 1650 + rand() * 450;
    starPos[i * 3] = 360 + Math.sin(phi) * Math.cos(theta) * r;
    starPos[i * 3 + 1] = 160 + Math.cos(phi) * r * 0.58;
    starPos[i * 3 + 2] = -420 + Math.sin(phi) * Math.sin(theta) * r;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const starMat = new THREE.PointsMaterial({
    color: 0xe2e8f0,
    size: 7.5,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.85,
    fog: false,
  });
  const stars = new THREE.Points(starGeo, starMat);
  stars.frustumCulled = false;
  group.add(stars);
  disposables.push(starGeo, starMat);
}
