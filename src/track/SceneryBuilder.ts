import { buildAuroraFjordWorld, buildCoasterHarbor } from './SpectacleScenery';
import { installNightSky, installTougeNightSky, NIGHT_CLOUD_STARS_GLSL } from '../render/world/NightSky';
import { buildUrbanScenery } from './UrbanScenery';
import { buildUrbanTunnel } from './UrbanTunnel';
import { buildContinuousConcreteTunnel } from '../render/lighting/TunnelLighting';
import { buildSuperAkinaWorld, buildRealisticMountainPass, buildGrandIslandWorld, buildRealisticSuspensionBridge } from './TwilightScenery';
import { kasagi } from './TwilightLandmarks';
export { buildSuperAkinaWorld, buildRealisticMountainPass, buildGrandIslandWorld, buildRealisticSuspensionBridge };
import { buildDaytimeTerrain, lake, oasis, pools, scatter, WorldResources } from './DaytimeTerrain';
import {
  GroveAnchor,
  OccupancyHash,
  sampleContourTangent,
  tintTerrainUnderGroves,
  tryGroundBroadleaf,
  tryGroundRock,
} from './BiomeDressing';
import { buildManxRegionalProps, buildSakuraRegionalProps } from './RegionalProps';
import { ScenerySightlines } from './ScenerySightlines';
import { batchLandmark, fujiGeometry, mistTexture, palmGeometry, saguaroGeometry, sandstone, vertexTint } from './DaytimeLandmarks';
import { finishBuild } from './BuildSteps';
import { TriplanarTerrainMaterial } from '../render/terrain/TriplanarTerrainMaterial';
import { EnvironmentKitLoader } from '../render/assets/EnvironmentKitLoader';
import { createManxSurfaceSampler, createManxTerrainModel, createPlaneSampler, forwardT, gorgePlacements, manxPlantings, manxVillage } from './PilotRoadside';
import * as THREE from 'three';
import { getHardwareCapabilities, isMobileDevice, QualityPreset, settingsManager } from '../settings/SettingsManager';
import { createWaveNormal, WaterMaterial } from '../render/world/WaterMaterial';
import { getTrackLighting, isDaytimeTrack } from '../render/lighting/WorldLighting';
import { URBAN_ATMOSPHERE_GLSL } from '../render/world/UrbanAtmosphere';
import { applyAerialPerspective, AerialPerspectiveConfig } from '../render/world/AerialPerspective';
import { loadWorldTexture, remapGeometryUvBand } from '../render/world/WorldMaterialLibrary';
import { SceneryLOD } from '../render/world/SceneryLOD';
import { buildSpatialInstancedBuckets } from './spatial/InstanceBuckets';
import { TrackSpline } from './TrackSpline';
import { createViaductSupports, GROUND_Y } from './ViaductSupports';
import { createCoasterSupports, HELIX_X, HELIX_Z } from './CoasterSupports';
import {
  createPbrConcreteTexture,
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
  updateVisibility?: (camera: THREE.Camera) => void;
  group: THREE.Group;
  update: (dt: number, elapsed: number, camPos: THREE.Vector3) => void;
  setQualityPreset?: (preset: QualityPreset, msaa: boolean) => void;
  dispose: () => void;
}

/**
 * Modern Photorealistic Scenery Builder for all circuits:
 * - city: Tokyo financial district and terraced Monaco waterfront
 * - bridge: Animated normal-mapped golden-dusk ocean, tiered concrete/steel cable-stayed towers & harbor skyline
 * - tunnel: Curved concrete arch highway tunnel vault, ceiling linear LEDs & jet ventilation fans
 * - mountain: Volcanic ridges, 520 instanced cedar trees & vermilion Torii gates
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
  const isDusk = cfg.theme === 'bridge' || cfg.theme === 'island';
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
  let skyClock: { value: number } | null = null;
  if (cfg.theme === 'city' || cfg.theme === 'tunnel') {
    skyClock = { value: 0 };
    const urbanClock = skyClock;
    skyMat.onBeforeCompile = shader => {
      shader.uniforms.uSkyTime = urbanClock;
      shader.uniforms.uMoon = { value: getTrackLighting(cfg.theme).sunDir };
      shader.vertexShader = 'varying vec3 vUrbanSkyDir;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\nvUrbanSkyDir = position;'
      );
      shader.fragmentShader = URBAN_ATMOSPHERE_GLSL + '\n' + NIGHT_CLOUD_STARS_GLSL + '\nvarying vec3 vUrbanSkyDir;\nuniform vec3 uMoon;\nuniform float uSkyTime;\n' +
        shader.fragmentShader.replace(
          '#include <map_fragment>',
          `#include <map_fragment>
          vec3 uDir = normalize(vUrbanSkyDir);
          vec3 uBase = urbanSkyWithAtmosphere(diffuseColor.rgb, uDir, vMapUv.y);
          diffuseColor.rgb = applyMoonlitNightCloudsAndStars(
            uBase, uDir, vMapUv, uMoon, uSkyTime,
            0.48, 0.56,
            vec3(0.055, 0.088, 0.165),
            vec3(0.18, 0.24, 0.36)
          );`
        );
    };
    skyMat.customProgramCacheKey = () => 'urban_sky_v3';
  } else if (cfg.theme === 'akina' || cfg.theme === 'mountain') {
    skyClock = installTougeNightSky(skyMat, cfg.theme);
  } else if (cfg.theme === 'fjord' || cfg.theme === 'coaster') {
    skyClock = installNightSky(skyMat, cfg.theme);
  }
  // The procedural sky stays visible until either the panorama or legacy horizon decodes.
  let disposed = false;
  let water: WaterMaterial | undefined;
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
      if (cfg.theme !== 'nujiang' && cfg.theme !== 'manx') return;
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
  const polarLastPass = cfg.theme === 'fjord' || cfg.theme === 'coaster';
  skyDome.renderOrder = polarLastPass ? 10 : -10;
  skyDome.frustumCulled = false;
  group.add(skyDome);
  disposables.push(skyTex, skyGeo, skyMat);

  const sceneryLod = new SceneryLOD(preset);
  const compact = ['canyon', 'dune', 'sakura', 'akina', 'mountain', 'bridge', 'island', 'fjord'].includes(cfg.theme);
  const kits = new EnvironmentKitLoader(group, sceneryLod, () => !disposed, msaa, compact);
  const fullTerrain = (quality: QualityPreset) =>
    !getHardwareCapabilities().entryMobile && quality !== 'low' && quality !== 'medium';

  // 2. Base Ground / Realistic Shimmering Ocean or Glacial Gorge River Plane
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

  let groundMat: THREE.Material;
  if (cfg.theme === 'bridge' || cfg.theme === 'city' || isMegaSea || cfg.theme === 'nujiang' || cfg.theme === 'coaster') {
    const normal = createWaveNormal();
    disposables.push(normal);
    water = new WaterMaterial(cfg.theme, normal, skyMat.map!);
    groundMat = water;
  } else {
    // Local pools and lakes share a wave field and follow the same sky swap as oceans.
    if (cfg.theme === 'dune' || cfg.theme === 'sakura' || cfg.theme === 'akina') {
      const normal = createWaveNormal();
      water = new WaterMaterial(cfg.theme, normal, skyMat.map!);
      disposables.push(normal, water);
    }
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
    GROUND_Y[cfg.theme] - (cfg.id === 'neo-tokyo' || cfg.id === 'sub-zero' ? 1 : 0),
    isMegaSea || cfg.theme === 'nujiang' || cfg.theme === 'akina' || cfg.theme === 'canyon' || cfg.theme === 'dune' || cfg.theme === 'sakura' || cfg.theme === 'coaster' ? trackCenterZ : 0
  );
  if (polarLastPass) groundPlane.renderOrder = 9;
  // Let the opaque parcels and towers reject hidden wave/reflection fragments.
  if (cfg.id === 'neo-tokyo') groundPlane.renderOrder = 3;
  group.add(groundPlane);
  disposables.push(groundGeo, groundMat);

  // 3. Concrete Highway Arch Tunnel Vaults (unified continuous CIE 88 lighting across all 11 zones!)
  if (cfg.tunnelZones.length > 0) {
    if (cfg.theme === 'city' || cfg.theme === 'tunnel') buildUrbanTunnel(spline, group, disposables);
    else buildContinuousConcreteTunnel(spline, group, disposables);
  }

  // 4. Concrete viaduct piers and bank-aligned crossbeams.
  const manxModel = cfg.theme === 'manx' ? createManxTerrainModel(spline, groundPlane.position.y) : undefined;
  const viaduct = createViaductSupports(spline, () => {
    const map = createPbrConcreteTexture();
    const material = new THREE.MeshStandardMaterial({ map, color: 0xc2cbd6, roughness: 0.84, metalness: 0.06 });
    disposables.push(map, material);
    return material;
  }, manxModel);
  if (viaduct) {
    viaduct.columns.name = 'viaduct_columns';
    viaduct.caps.name = 'viaduct_caps';
    addShadowCasters(group, viaduct.columns, viaduct.caps);
    disposables.push(viaduct.columns.geometry, viaduct.caps.geometry);
  }

  // All yield points precede kit acquisition and GPU upload. Superseded
  // construction can be dropped without keeping a reference to any kit.
  yield;
  // 5. Theme-Specific Photorealistic World Architecture
  const animatedBeacons: THREE.Object3D[] = [];
  const animatedUpdaters: ((dt: number, elapsed: number) => void)[] = [];

  if (cfg.theme === 'city' || cfg.theme === 'tunnel') {
    buildUrbanScenery(spline, group, disposables, getHardwareCapabilities().entryMobile, animatedUpdaters);
  } else if (cfg.theme === 'bridge') {
    yield* buildRealisticSuspensionBridge(spline, group, disposables, rand, groundPlane.position.y,
      sceneryLod, kits, fullTerrain(preset), groundGeo);
  } else if (cfg.theme === 'mountain') {
    yield* buildRealisticMountainPass(spline, group, disposables, rand, groundPlane.position.y,
      sceneryLod, kits, fullTerrain(preset));
  } else if (cfg.theme === 'island') {
    yield* buildGrandIslandWorld(spline, group, disposables, rand, groundPlane.position.y,
      sceneryLod, kits, fullTerrain(preset), animatedBeacons);
  } else if (cfg.theme === 'manx') {
    yield* buildIsleOfManWorld(spline, group, disposables, rand, groundPlane.position.y, sceneryLod, kits, fullTerrain(preset), manxModel);
  } else if (cfg.theme === 'nujiang') {
    yield* buildNujiangGorgeWorld(spline, group, disposables, rand, groundPlane.position.y, animatedUpdaters, sceneryLod, kits, fullTerrain(preset));
  } else if (cfg.theme === 'fjord') {
    yield* buildAuroraFjordWorld(spline, group, disposables, rand, groundPlane.position.y,
      animatedBeacons, sceneryLod, kits, fullTerrain(preset), getHardwareCapabilities().entryMobile);
  } else if (cfg.theme === 'akina') {
    yield* buildSuperAkinaWorld(spline, group, disposables, rand, groundPlane.position.y,
      sceneryLod, kits, fullTerrain(preset), water!);
  } else if (cfg.theme === 'canyon') {
    yield* buildRedrockCanyonWorld(spline, group, disposables, rand, groundPlane.position.y,
      sceneryLod, kits, fullTerrain(preset));
  } else if (cfg.theme === 'dune') {
    yield* buildSolarDuneWorld(spline, group, disposables, rand, groundPlane.position.y,
      sceneryLod, kits, fullTerrain(preset), water!, animatedBeacons);
  } else if (cfg.theme === 'sakura') {
    yield* buildSakuraCloudlineWorld(spline, group, disposables, rand, groundPlane.position.y,
      sceneryLod, kits, fullTerrain(preset), water!, animatedUpdaters);
  } else if (cfg.theme === 'coaster') {
    buildApexCoasterWorld(spline, group, disposables, rand, groundPlane.position.y, animatedUpdaters);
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
    updateVisibility: compact ? camera => sceneryLod.updateVisibility(camera) : undefined,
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
      }
      for (const fn of animatedUpdaters) {
        fn(dt, elapsed);
      }
      for (const beacon of animatedBeacons) {
        beacon.rotation.y += dt * 0.85;
      }
      if (skyClock) skyClock.value = elapsed;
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
    if (obj instanceof THREE.InstancedMesh && obj.name !== 'manx_loading_trees' && !obj.name.startsWith('sugi_') && obj.count >= 64) {
      const geo = obj.geometry;
      const triCount = geo.index
        ? geo.index.count / 3
        : (geo.getAttribute('position')?.count ?? 0) / 3;
      // Buckets copy only matrices and colors. Keep custom attributes in instance order.
      if (triCount * obj.count >= 36000 && !Object.values(geo.attributes).some(
        attr => attr instanceof THREE.InstancedBufferAttribute)) {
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
    const grain = ((Math.sin(vx * 0.055) * Math.cos(vz * 0.055)) * 0.5 + 0.5) * 0.10;
    const hedgerowPatch = ((Math.sin(vx * 0.011 + Math.cos(vz * 0.008) * 1.4) * Math.cos(vz * 0.013 - vx * 0.006)) * 0.5 + 0.5) * 0.18;
    if (elev < 3.0) {
      // Damp coastal shingle & weathered grey-brown tidal rock
      col.setRGB(0.42 + grain * 0.4, 0.44 + grain * 0.4, 0.46 + grain * 0.5);
    } else if (elev < 72) {
      // Sunlit Manx emerald meadows & golden gorse hedgerow patches
      col.setRGB(
        0.50 + grain * 0.65 + hedgerowPatch * 0.72,
        0.70 + grain * 0.75 + hedgerowPatch * 0.52,
        0.43 + grain * 0.38 + hedgerowPatch * 0.16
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
    mistColor: 0x758fad,
    sunColor: 0xffc684,
    sunDir: getTrackLighting('manx').sunDir,
    baseHeight: waterY + 18,
    heightFalloff: 155,
    nearStart: 300,
    farEnd: 2400,
    maxDensity: 0.48,
    sunScatterStrength: 0.34,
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
    let hillMask = 1.0;
    if (near) {
      const blend = smoothstep(macroClearance, macroClearance + 140, near.dist);
      const carvedY = Math.min(rawManxY, near.y - near.bankDrop - 15.0);
      finalY = carvedY * (1 - blend) + rawManxY * blend;
      hillMask = smoothstep(macroClearance + 15, macroClearance + 135, near.dist);
    }
    if (finalY > waterY + 10) {
      const elevFade = smoothstep(waterY + 10, waterY + 38, finalY);
      const ridgeWave =
        14.5 * Math.sin(vx * 0.0082 + vz * 0.0061 + 0.9 * Math.cos(vz * 0.0045)) +
        9.5 * Math.cos(vx * 0.0155 - vz * 0.0128) +
        5.5 * Math.sin(vx * 0.027 + vz * 0.022);
      finalY += ridgeWave * elevFade * hillMask;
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
      // Organic low-frequency Manx rolling hills outside 50m town lawn (preserves street grade & clearance invariants)
      const hillRoll = smoothstep(50, 128, absLat) * (
        10.5 * Math.sin(wx * 0.0115 + wz * 0.0088 + 0.8 * Math.cos(wz * 0.007)) +
        6.8 * Math.cos(wx * 0.021 - wz * 0.0175) +
        3.4 * Math.sin(wx * 0.039 + wz * 0.031)
      );
      let countryY = lerp(innerY, wing, smoothstep(28, 112, absLat)) + hillRoll;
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
          townY = lerp(roadY + rise, countryY, smoothstep(48, 118, absLat));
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
  // Realistic sunlit architectural glass & painted racing-gold trim (no glowing lightbulb windows in daylight)
  const warmWindowMat = new THREE.MeshStandardMaterial({
    color: 0x2a3545,
    emissive: 0x3a2e1a,
    emissiveIntensity: 0.22,
    roughness: 0.18,
    metalness: 0.42,
  });
  const racingGoldMat = new THREE.MeshStandardMaterial({
    color: 0xd9a116,
    roughness: 0.38,
    metalness: 0.35,
  });
  applyAerialPerspective(warmWindowMat, manxAerial, undefined, 'manx_arch');
  applyAerialPerspective(racingGoldMat, manxAerial, undefined, 'manx_arch');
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
  const wallTints = [0xf6f0e4, 0xe8dcc8, 0xdce2d6, 0xede3d2, 0xdcd5cb, 0xf2e6cf];
  const roofTints = [0xc2ccd6, 0xa8b4c2, 0xd2d6dc, 0x9aa6b4];
  const instTint = new THREE.Color();

  cottages.forEach((c, idx) => {
    dummy.rotation.set(0, c.rotY, 0);

    // Main 2-story Manx lime-plaster cottage body (Georgian paned windows baked cleanly into trim sheet)
    dummy.position.set(c.x, c.y + c.h * 0.5, c.z);
    dummy.scale.set(c.w, c.h, c.d);
    dummy.updateMatrix();
    cotWallInst.setMatrixAt(idx, dummy.matrix);
    cotWallInst.setColorAt(idx, instTint.setHex(wallTints[idx % wallTints.length]));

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
    cotRoofInst.setColorAt(idx, instTint.setHex(roofTints[(idx * 3) % roofTints.length]));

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
  // Wave 2: Traditional Manx dry-stone roadside walls (isolated RNG preserves 100% of existing tree/shrub positions)
  buildManxRegionalProps(
    spline, sampleSurface, waterY, sites, viaductFactorAt, stoneWallMat, group, disposables, createSeededRandom(0x4d414e58)
  );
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
  // Wave 2: Zero-extra-triangle Golden Manx Gorse blossom split (~30% clustered warm yellow Ulex bushes)
  const greenShrubs: THREE.Matrix4[] = [];
  const gorseShrubs: THREE.Matrix4[] = [];
  for (const m of shrubs) {
    const sx = m.elements[12], sz = m.elements[14];
    const gorsePatch = 0.5 + 0.5 * Math.sin(sx * 0.011 + sz * 0.009 + 1.3 * Math.cos(sz * 0.007 - sx * 0.008));
    if (gorsePatch > 0.68) gorseShrubs.push(m);
    else greenShrubs.push(m);
  }
  void kits.mount('shrub_04', greenShrubs, manxAerial, 'detail', 0xffffff);
  if (gorseShrubs.length > 0) {
    void kits.mount('shrub_04', gorseShrubs, manxAerial, 'detail', 0xffffff, undefined, {
      leafTint: 0xe6b626,
      translucency: 0.24,
      translucencyColor: 0xffe478,
    });
  }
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
  const cGorgeRock = new THREE.Color(0x827b75);
  const cOchreEarth = new THREE.Color(0xa69c92);
  const cRustSlope = new THREE.Color(0x96877c);
  const cAlpineSlate = new THREE.Color(0x9298a2);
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
    mistColor: 0x98796e,
    sunColor: 0xffbc78,
    sunDir: getTrackLighting('nujiang').sunDir,
    baseHeight: waterY + 25,
    heightFalloff: 175,
    nearStart: 280,
    farEnd: 2300,
    maxDensity: 0.50,
    sunScatterStrength: 0.36,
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

  void kits.mount('mountainside', [...rocks.mountainside, ...rocks.coastal], nujiangAerial, 'mid', 0xdcd0c4);
  void kits.mount('boulder_01', rocks.boulders, nujiangAerial, 'near', 0xd6c8bc);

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

// Keep road-spanning landmarks fixed in world space on both variants.
function landmarkFrame(spline: TrackSpline, t: number) {
  const f = spline.getFrameAtDistance(forwardT(spline, t) * spline.totalLength);
  const anchor = new THREE.Group();
  anchor.position.copy(f.pos);
  anchor.rotation.y = Math.atan2(-f.flatRight.z, f.flatRight.x);
  return anchor;
}

export function* buildRedrockCanyonWorld(spline: TrackSpline, group: THREE.Group, disposables: WorldResources,
  rand: () => number, floorY: number, sceneryLod: SceneryLOD, kits: EnvironmentKitLoader, fullTerrain: boolean) {
  const hw = spline.halfWidth;
  const land = yield* buildDaytimeTerrain('canyon', spline, group, disposables, floorY, fullTerrain);
  const mesas: { x: number; z: number; r: number }[] = [];
  for (let i = 0; i < 480 && mesas.length < 24; i++) {
    const angle = (i + rand() * 0.6) * Math.PI / 12;
    const dist = 690 + rand() * 840;
    const x = land.cx + dist * Math.cos(angle), z = land.cz + dist * Math.sin(angle);
    const r = 62 + rand() * 85;
    if (!land.clear(x, z, r * 1.15 + 50) ||
        mesas.some(m => Math.hypot(m.x - x, m.z - z) < 1.12 * (m.r + r))) continue;
    mesas.push({ x, z, r });
    // Three-tier Monument Valley mesa hierarchy: lower near-canyon silhouettes opening vistas,
    // stepped mid-canyon walls, and dramatic distant ridge peaks concentrated along 3 azimuth clusters.
    const hRoll = rand();
    const peakCluster = Math.max(
      Math.cos(angle - 0.55),
      Math.cos(angle - 2.65),
      Math.cos(angle - 4.75)
    );
    const mesaH = dist < 960
      ? 135 + hRoll * 40
      : dist < 1240
        ? 170 + hRoll * 45
        : 215 + hRoll * (peakCluster > 0.6 ? 40 : 24);
    const mesa = sandstone(land, x, z, r, mesaH, angle);
    mesa.name = 'canyon_mesa';
    mesa.position.set(x, land.height(x, z), z);
    group.add(mesa);
    disposables.push(mesa.geometry);
  }

  // A broad, shallow crown above separately grounded eroded abutments with per-arch erosion phases.
  const radius = hw + 19;
  const archTs = [0.085, 0.355, 0.725, 0.905];
  for (let ai = 0; ai < archTs.length; ai++) {
    const at = archTs[ai];
    const crown = new THREE.TorusGeometry(radius, 6.4, 16, 48, Math.PI);
    const p = crown.getAttribute('position');
    const phase = ai * 1.47;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const n = 0.85 * Math.sin(x * 0.69 + z * 0.35 + phase) + 0.52 * Math.cos(y * 1.35 - x * 0.16 - phase * 0.7);
      p.setXYZ(i, x + n * 0.72, y * 0.56 + n, z * 1.52 + n);
    }
    crown.computeVertexNormals();
    vertexTint(crown, 0xffe4d6);
    disposables.push(crown);
    const arch = landmarkFrame(spline, at);
    arch.name = 'canyon_arch';
    const span = new THREE.Mesh(crown, land.material);
    span.position.y = 24;
    arch.add(span);
    for (const side of [-1, 1]) {
      const foot = arch.localToWorld(new THREE.Vector3(side * radius, 0, 0));
      foot.y = land.height(foot.x, foot.z);
      const pillar = sandstone(land, foot.x, foot.z, 13, arch.position.y + 28 - foot.y, at * 86 + side * 2.1 + phase, true);
      pillar.name = 'canyon_pillar';
      pillar.position.copy(foot);
      disposables.push(pillar.geometry);
      addShadowCasters(group, pillar);
    }
    addShadowCasters(group, arch);
  }
  yield;

  const sf = landmarkFrame(spline, 28 / spline.totalLength);
  const base = sf.localToWorld(new THREE.Vector3((spline.config.isReverseVariant ? -1 : 1) * (hw + 31), 0, 0));
  base.y = land.height(base.x, base.z);
  const tower = new THREE.Group();
  tower.name = 'solar_tower';
  tower.position.copy(base);
  const cube = new THREE.BoxGeometry();
  const steel = new THREE.MeshStandardMaterial({ color: 0xdce5eb, roughness: 0.32, metalness: 0.73 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x447e99, roughness: 0.13, metalness: 0.51 });
  const solar = new THREE.MeshStandardMaterial({ color: 0x193867, roughness: 0.21, metalness: 0.68 });
  disposables.push(cube, steel, glass, solar);
  const box = (mat: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number) => {
    const m = new THREE.Mesh(cube, mat);
    m.scale.set(w, h, d);
    m.position.set(x, y, z);
    tower.add(m);
    return m;
  };
  for (const material of [steel, glass, solar]) applyAerialPerspective(material, land.aerial);
  for (let y = 4; y < 32; y += 4) box(steel, 0, y, 0, 12.25, 0.19, 12.25);
  const core = box(glass, 0, 16, 0, 12, 32, 12);
  core.name = 'tower_core';
  box(glass, 0, 35, 0, 22, 6, 18);
  for (const side of [-1, 1]) {
    for (const z of [-5.9, 0, 5.9]) box(steel, 6 * side, 16, z, 0.55, 32, 0.42);
    for (let z = -8; z <= 8; z += 4) box(steel, side * 11, 35, z, 0.3, 6, 0.18);
  }
  for (const y of [32, 38]) box(steel, 0, y, 0, 23, 0.8, 19);
  for (const side of [-1, 1]) {
    for (const x of [-5.9, 0, 5.9]) box(steel, x, 16, 6 * side, 0.42, 32, 0.55);
    for (let x = -10; x <= 10; x += 4) box(steel, x, 35, side * 9, 0.18, 6, 0.3);
  }
  for (let x = -12; x <= 12; x += 4) box(solar, x, 40, 0, 3.86, 0.56, 17).rotation.x = 0.22;
  batchLandmark(tower, disposables);
  group.add(tower);

  const cactus = saguaroGeometry();
  const cactusMat = new THREE.MeshStandardMaterial({ color: 0x527444, roughness: 0.77 });
  const plants = scatter(spline, land, rand, 'cactus', 300, 4, 9, 13, 112);
  const buckets = buildSpatialInstancedBuckets(cactus, cactusMat, plants,
    { namePrefix: 'saguaro', parent: group, cellSize: 170 });
  sceneryLod.addInstancedBuckets(buckets.meshes, 'near');
  disposables.push(cactus, cactusMat);
  yield;
  const boulders = scatter(spline, land, rand, 'rock', 30, 4, 11, 16, 76);
  // Preserve legacy RNG consumption so downstream sage placement stays bit-identical.
  void scatter(spline, land, rand, 'rock', 64, 20, 56, 85, 265);
  const sage = scatter(spline, land, rand, 'shrub', 280, 1.3, 2.8, 8, 83);
  yield;
  void kits.mount('boulder_01', boulders, land.aerial, 'near', 0xffb080);
  void kits.mount('shrub_04', sage, land.aerial, 'detail', 0xffffff, undefined, { leafTint: 0xa09661 });
}

export function* buildSolarDuneWorld(spline: TrackSpline, group: THREE.Group, disposables: WorldResources,
  rand: () => number, floorY: number, sceneryLod: SceneryLOD, kits: EnvironmentKitLoader, fullTerrain: boolean,
  water: WaterMaterial, animatedBeacons: THREE.Object3D[]) {
  const hw = spline.halfWidth;
  const land = yield* buildDaytimeTerrain('dune', spline, group, disposables, floorY, fullTerrain);
  const oasisGeo = new THREE.CircleGeometry(oasis.radius, 64).rotateX(-Math.PI / 2);
  const waterhole = new THREE.Mesh(oasisGeo, water);
  waterhole.position.set(oasis.x, oasis.y, oasis.z);
  group.add(waterhole);
  const poolGeo = new THREE.PlaneGeometry(118, 92).rotateX(-Math.PI / 2);
  for (const pool of pools) {
    const mirror = new THREE.Mesh(poolGeo, water);
    mirror.position.set(pool.x, pool.y, pool.z);
    mirror.rotation.y = pool.angle;
    group.add(mirror);
  }
  disposables.push(oasisGeo, poolGeo);

  // Shared Architectural Futuristic Gold / Sandstone / Glass / Cyan Glow Materials
  const goldMetalMat = new THREE.MeshStandardMaterial({
    color: 0xefbc58,
    roughness: 0.24,
    metalness: 0.91,
    envMapIntensity: 0.72,
  });
  const obsidianMat = new THREE.MeshStandardMaterial({
    color: 0x262935,
    roughness: 0.31,
    metalness: 0.79,
  });
  const warmStoneMat = new THREE.MeshStandardMaterial({
    color: 0xd1ac73,
    roughness: 0.76,
    metalness: 0.1,
  });
  const pyramidGlassMat = new THREE.MeshStandardMaterial({
    color: 0x71c5d5,
    emissive: 0x0c4a6e,
    emissiveIntensity: 0.13,
    roughness: 0.14,
    metalness: 0.46,
    transparent: true,
    opacity: 0.35,
    // FrontSide with guaranteed outward-facing normals: full gleaming glass pyramid from outside,
    // zero diagonal translucent curtain artifacts when chase camera exits the interior atrium!
    side: THREE.FrontSide,
    depthWrite: false,
  });
  pyramidGlassMat.forceSinglePass = true;
  const cyanGlowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0x38f9ff).multiplyScalar(1.12),
    toneMapped: false,
  });
  const goldGlowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xfde047).multiplyScalar(1.09),
    toneMapped: false,
  });
  disposables.push(goldMetalMat, obsidianMat, warmStoneMat, pyramidGlassMat, cyanGlowMat, goldGlowMat);

  for (const mat of [goldMetalMat, obsidianMat, pyramidGlassMat, warmStoneMat]) {
    applyAerialPerspective(mat, land.aerial);
  }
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
  pyrGroup.name = 'solar_pyramid';
  pyrGroup.position.set(pyrSample.pos.x, pyrSample.pos.y, pyrSample.pos.z);
  const pyrForward = new THREE.Vector3(pyrSample.tangent.x, 0, pyrSample.tangent.z).normalize();
  const pyrRight = new THREE.Vector3().crossVectors(pyrForward, new THREE.Vector3(0, 1, 0)).normalize();
  pyrGroup.quaternion.setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(pyrRight, new THREE.Vector3(0, 1, 0), pyrForward.clone().negate())
  );

  // Pyramid dimensions (local Y=0 is road deck; base on construction terrace; crown at Y=+92)
  const baseHalf = 82;
  const topHalf = 16;
  const baseY = land.height(pyrGroup.position.x + baseHalf, pyrGroup.position.z) - pyrGroup.position.y;
  const crownY = 92;
  const portalHalfW = 24;
  const portalH = 26;           // 26m tall open clearance above road!

  // Helper to build a sloped quad face with guaranteed outward-facing winding (for FrontSide exterior glass)
  const makeQuadGeo = (a: number[], b: number[], c: number[], d: number[]): THREE.BufferGeometry => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...d], 3));
    const abX = b[0] - a[0], abY = b[1] - a[1], abZ = b[2] - a[2];
    const acX = c[0] - a[0], acY = c[1] - a[1], acZ = c[2] - a[2];
    const nX = abY * acZ - abZ * acY;
    const nY = abZ * acX - abX * acZ;
    const nZ = abX * acY - abY * acX;
    const cx = (a[0] + b[0] + c[0] + d[0]) * 0.25;
    const cy = (a[1] + b[1] + c[1] + d[1]) * 0.25;
    const cz = (a[2] + b[2] + c[2] + d[2]) * 0.25;
    // Outward direction from pyramid interior core (0, baseY, 0)
    const outwardDot = nX * cx + nY * (cy - baseY) + nZ * cz;
    g.setIndex(outwardDot >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]);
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
  const archLegGeo = new THREE.BoxGeometry(2.4, 1, 2.8);
  const archTopGeo = new THREE.BoxGeometry(portalHalfW * 2 + 4.8, 2.2, 2.8);
  const archGlowGeo = new THREE.BoxGeometry(portalHalfW * 2 - 2.0, 0.65, 0.65);
  for (const zOff of [-52, -26, 0, 26, 52]) {
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(archLegGeo, obsidianMat);
      const x = side * (portalHalfW + 1.2);
      const foot = pyrGroup.localToWorld(new THREE.Vector3(x, 0, zOff));
      const y = land.height(foot.x, foot.z) - pyrGroup.position.y;
      leg.name = 'atrium_leg';
      leg.scale.y = portalH + 2 - y;
      leg.position.set(x, y + leg.scale.y / 2, zOff);
      pyrGroup.add(leg);
    }
    const topB = new THREE.Mesh(archTopGeo, goldMetalMat);
    topB.position.set(0, portalH + 1.8, zOff);
    const glowB = new THREE.Mesh(archGlowGeo, zOff === 0 ? goldGlowMat : cyanGlowMat);
    glowB.position.set(0, portalH + 0.36, zOff);
    pyrGroup.add(topB, glowB);
  }
  disposables.push(archLegGeo, archTopGeo, archGlowGeo);
  batchLandmark(pyrGroup, disposables);
  group.add(pyrGroup);

  // 4. Two Colossal Golden Horizon Twin Pyramids in the distant dunes
  const horizonPyramids = [
    { x: 1460, z: 420, baseR: 220, height: 215, rot: 0.35 },
    { x: -640, z: -980, baseR: 185, height: 180, rot: 0.78 },
  ];
  const distPyrGeo = new THREE.ConeGeometry(1, 1, 4);
  const distCapGeo = new THREE.ConeGeometry(0.24, 0.24, 4);
  for (const hp of horizonPyramids) {
    const y = land.height(hp.x, hp.z);
    const body = new THREE.Mesh(distPyrGeo, warmStoneMat);
    body.name = 'horizon_pyramid';
    body.position.set(hp.x, y + hp.height * 0.5, hp.z);
    body.scale.set(hp.baseR, hp.height, hp.baseR);
    body.rotation.y = hp.rot;
    const cap = new THREE.Mesh(distCapGeo, goldMetalMat);
    cap.position.set(hp.x, y + hp.height * 0.5 + hp.height * 0.382, hp.z);
    cap.scale.set(hp.baseR, hp.height, hp.baseR);
    cap.rotation.y = hp.rot;
    group.add(body, cap);
  }
  disposables.push(distPyrGeo, distCapGeo);

  // 5. Hovering Futuristic Energy Obelisks grouped around Solar Gates & Oasis approaches (InstancedMesh!)
  // Isolated deterministic RNG so obelisk adjustments never perturb oasis palm / boulder placement.
  const obeliskRand = createSeededRandom(0x501a4d0e);
  const obeliskPlacements: { x: number; y: number; z: number; h: number; rotY: number }[] = [];
  const tryObelisk = (tNorm: number, side: number, extraDist: number, hMin: number, hSpan: number) => {
    const s = spline.getFrameAtDistance(forwardT(spline, ((tNorm % 1) + 1) % 1) * spline.totalLength);
    if (Math.hypot(s.pos.x, s.pos.z + 316) < 155) return;
    const dist = hw + 26 + extraDist + obeliskRand() * 12;
    const ox = s.pos.x + s.flatRight.x * side * dist;
    const oz = s.pos.z + s.flatRight.z * side * dist;
    if (!land.clear(ox, oz, 6) || land.sample(ox, oz)!.slope > 0.26) return;
    if (obeliskPlacements.some(o => Math.hypot(o.x - ox, o.z - oz) < 28)) return;
    obeliskPlacements.push({
      x: ox,
      y: land.height(ox, oz),
      z: oz,
      h: hMin + obeliskRand() * hSpan,
      rotY: obeliskRand() * Math.PI,
    });
  };
  // Paired ceremonial sentinel obelisks flanking the approaches to all 4 Solar Gates
  // (Gate 4 shifts to 0.830 to clear the 2nd oasis mirror pool cleanly in both directions)
  for (const gt of [0.22, 0.49, 0.72, 0.87]) {
    const approachT = gt === 0.87 ? 0.830 : gt - 0.024;
    for (const side of [-1, 1]) tryObelisk(approachT, side, 2, 26, 10);
  }
  // Rhythmic oasis & dune vista obelisks leaving wide open desert views around the distant pyramids
  for (const [tNorm, side] of [
    [0.145, 1], [0.325, -1], [0.358, 1], [0.390, -1],
    [0.575, 1], [0.635, -1], [0.785, 1], [0.935, -1],
  ] as const) {
    tryObelisk(tNorm, side, 6, 20, 14);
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
      // 9-point rotated footprint grounding: keep pedestal top & floating column fixed,
      // extend stone foundation down below lowest dune corner so no corner ever floats on slopes.
      const cosR = Math.cos(o.rotY), sinR = Math.sin(o.rotY);
      let minFootprintY = o.y;
      for (const lx of [-3.25, 0, 3.25]) {
        for (const lz of [-3.25, 0, 3.25]) {
          const wx = o.x + lx * cosR + lz * sinR;
          const wz = o.z - lx * sinR + lz * cosR;
          minFootprintY = Math.min(minFootprintY, land.height(wx, wz));
        }
      }
      const pedTop = o.y + 5.5;
      const pedBottom = minFootprintY - 0.05;
      const pedHeight = pedTop - pedBottom;
      dummy.position.set(o.x, (pedTop + pedBottom) * 0.5, o.z);
      dummy.rotation.set(0, o.rotY, 0);
      dummy.scale.set(1, pedHeight / 5.5, 1);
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
    pedInst.name = 'obelisk_pedestal';
    group.add(pedInst, shaftInst, tipInst, bandInst);
    disposables.push(pedGeo, shaftGeo, tipGeo, bandGeo);
  }

  // 6. Four Monumental Futuristic Solar Arch Gates spanning high above the highway (+22m clearance)
  const gateTs = [0.22, 0.49, 0.72, 0.87];
  const sLegGeo = new THREE.BoxGeometry(2.6, 1, 3.2);
  const sSpanGeo = new THREE.BoxGeometry(hw * 2 + 15.6, 2.4, 3.4);
  const sNeonGeo = new THREE.BoxGeometry(hw * 2 + 8, 0.65, 0.75);
  for (const gt of gateTs) {
    const gObj = landmarkFrame(spline, gt);
    gObj.name = 'solar_gate';
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(sLegGeo, goldMetalMat);
      const x = side * (hw + 6.5);
      const foot = gObj.localToWorld(new THREE.Vector3(x, 0, 0));
      const y = land.height(foot.x, foot.z) - gObj.position.y;
      leg.name = 'solar_gate_leg';
      leg.scale.y = 23.5 - y;
      leg.position.set(x, y + leg.scale.y / 2, 0);
      gObj.add(leg);
    }
    const span = new THREE.Mesh(sSpanGeo, obsidianMat);
    span.position.set(0, 23.5, 0);
    const glow = new THREE.Mesh(sNeonGeo, gt === 0.49 ? cyanGlowMat : goldGlowMat);
    glow.position.set(0, 22.1, 0);
    gObj.add(span, glow);
    group.add(gObj);
  }
  disposables.push(sLegGeo, sSpanGeo, sNeonGeo);

  yield;
  const palms: THREE.Matrix4[] = [];
  for (const site of [oasis, ...pools]) {
    const radius = 'radius' in site ? site.radius : 76;
    const isMainOasis = radius > 100;
    const count = isMainOasis ? 54 : 20;
    // Cluster palms into natural lakeside groves alternating with open sandy beach vistas
    const groves = isMainOasis ? [0.45, 2.25, 4.15] : [0.8, 3.8];
    for (let i = 0; i < count; i++) {
      const centerAngle = groves[i % groves.length];
      const spread = isMainOasis ? 0.92 : 1.15;
      const a = centerAngle + (rand() - 0.5) * spread;
      const d = radius + 9 + (rand() ** 1.35) * (isMainOasis ? 24 : 18);
      const x = site.x + d * Math.cos(a), z = site.z + d * Math.sin(a);
      const ground = land.sample(x, z)!;
      const h = 8.5 + rand() * 6.5;
      if (ground.y < site.y + 0.3 || ground.slope > 0.52 || !land.clear(x, z, h * 0.7)) continue;
      if (palms.some(m => (m.elements[12] - x) ** 2 + (m.elements[14] - z) ** 2 < 7.5 ** 2)) continue;
      palms.push(new THREE.Matrix4().makeRotationY(a + rand()).scale(new THREE.Vector3(h, h, h))
        .setPosition(x, ground.y - 0.09, z));
    }
  }
  const { trunk, leaves } = palmGeometry();
  const bark = new THREE.MeshStandardMaterial({ color: 0x805331, roughness: 0.86 });
  const frond = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.68, side: THREE.DoubleSide });
  disposables.push(trunk, leaves, bark, frond);
  for (const [geometry, material, name] of [[trunk, bark, 'date_palm'], [leaves, frond, 'date_fronds']] as const) {
    applyAerialPerspective(material, land.aerial);
    const { meshes } = buildSpatialInstancedBuckets(geometry, material, palms,
      { parent: group, namePrefix: name, cellSize: 260 });
    sceneryLod.addInstancedBuckets(meshes, 'mid');
  }
  const outcrops = scatter(spline, land, rand, 'rock', 24, 4, 10, 14, 85);
  const ridges = scatter(spline, land, rand, 'rock', 16, 13, 32, 120, 290);
  yield;
  void kits.mount('boulder_01', outcrops, land.aerial, 'near', 0xffd397);
  void kits.mount('boulder_01', ridges, land.aerial, 'mid', 0xf7cb8f);
}

export function* buildSakuraCloudlineWorld(spline: TrackSpline, group: THREE.Group, disposables: WorldResources,
  rand: () => number, floorY: number, sceneryLod: SceneryLOD, kits: EnvironmentKitLoader, fullTerrain: boolean,
  water: WaterMaterial, animatedUpdaters: ((dt: number, elapsed: number) => void)[]) {
  const land = yield* buildDaytimeTerrain('sakura', spline, group, disposables, floorY, fullTerrain);
  const lakeGeo = new THREE.CircleGeometry(lake.radius, 72).rotateX(-Math.PI / 2);
  const lakeMesh = new THREE.Mesh(lakeGeo, water);
  lakeMesh.position.set(lake.x, lake.y, lake.z);
  group.add(lakeMesh);
  disposables.push(lakeGeo);

  const mist = mistTexture(rand);
  const veil = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  const cloud = new THREE.MeshBasicMaterial({ map: mist, color: 0xfff8fc, transparent: true,
    opacity: 0.62, side: THREE.DoubleSide, depthWrite: false });
  cloud.forceSinglePass = true;
  disposables.push(mist, veil, cloud);
  for (const [x, y, z, rx, rz] of [[-850, 51, -610, 460, 340], [-205, 98, -1660, 820, 410],
    [990, 57, -740, 435, 340], [-600, 94, -1960, 710, 350], [280, 89, -2130, 680, 395]]) {
    const bank = new THREE.Mesh(veil, cloud);
    bank.position.set(x, y, z);
    bank.scale.set(rx, 1, rz);
    group.add(bank);
    animatedUpdaters.push((_dt, elapsed) => {
      bank.position.x = x + 28 * Math.sin(elapsed * 0.032 + y);
      bank.position.y = y + 2.6 * Math.cos(elapsed * 0.08 + z);
    });
  }
  const fujiMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, fog: false });
  applyAerialPerspective(fujiMat, { ...land.aerial, nearStart: 750, farEnd: 3500, heightFalloff: 770 });
  const fujiBase = new THREE.Vector3(-260, land.height(-260, -2680), -2680);
  const fuji = new THREE.Mesh(fujiGeometry(land, fujiBase), fujiMat);
  fuji.name = 'fuji';
  fuji.position.copy(fujiBase);
  group.add(fuji);
  disposables.push(fuji.geometry, fujiMat);
  yield;

  const lacquer = new THREE.MeshStandardMaterial({ color: 0xc6371c, roughness: 0.34 });
  const tile = new THREE.MeshStandardMaterial({ color: 0x252c37, roughness: 0.47, metalness: 0.19 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xe6b456, roughness: 0.32, metalness: 0.78 });
  const stone = new THREE.MeshStandardMaterial({ color: 0x535763, roughness: 0.91 });
  const plaster = new THREE.MeshStandardMaterial({ color: 0xfaf0da, roughness: 0.72 });
  const cube = new THREE.BoxGeometry();
  const post = new THREE.CylinderGeometry(0.86, 1, 1, 16);
  const foot = new THREE.CylinderGeometry(1.7, 2.1, 2.4, 16);
  disposables.push(lacquer, tile, gold, stone, plaster, cube, post, foot);
  for (const mat of [lacquer, tile, gold, stone, plaster]) applyAerialPerspective(mat, land.aerial);
  const box = (parent: THREE.Group, mat: THREE.Material, w: number, h: number, d: number, y: number) => {
    const m = new THREE.Mesh(cube, mat);
    m.scale.set(w, h, d);
    m.position.y = y;
    parent.add(m);
    return m;
  };

  for (const t of [0, 0.022, 0.525, 0.835]) {
    const gate = t ? landmarkFrame(spline, t) : new THREE.Group();
    gate.name = t ? 'mountain_torii' : 'lake_torii';
    if (!t) {
      gate.position.set(lake.x + 105, lake.y, lake.z + 25);
      gate.rotation.y = 0.65;
    }
    const w = t ? spline.roadWidth + 12 : 32, h = t ? 28 : 36;
    for (const side of [-1, 1]) {
      const x = side * w / 2;
      const point = gate.localToWorld(new THREE.Vector3(x, 0, 0));
      const y = land.height(point.x, point.z) - gate.position.y;
      const base = new THREE.Mesh(foot, stone);
      base.name = 'nemaki';
      base.position.set(x, y + 1.2, 0);
      const pillar = new THREE.Mesh(post, lacquer);
      pillar.position.set(x, (h + y + 2) / 2, 0);
      pillar.scale.set(1.56, h - y - 2, 1.56);
      gate.add(base, pillar);
    }
    for (const cap of [false, true]) {
      const beam = kasagi(w, cap);
      const lintel = new THREE.Mesh(beam, cap ? tile : lacquer);
      lintel.position.y = h + (cap ? 1.5 : 0);
      gate.add(lintel);
      disposables.push(beam);
    }
    box(gate, lacquer, w * 1.15, 1.45, 2.2, h - 5.6);
    box(gate, gold, 3.3, 4.6, 2.15, h - 3);
    batchLandmark(gate, disposables);
    addShadowCasters(group, gate);
  }

  const pagoda = new THREE.Group();
  pagoda.name = 'summit_pagoda';
  pagoda.position.set(60, land.height(60, -1205), -1205);
  box(pagoda, stone, 29, 2.2, 29, 1.1).name = 'temple_plinth';
  box(pagoda, stone, 26, 1.4, 26, 2.9);
  // Add intermediate vertices along each hip so the corners curl up independently.
  const roof = new THREE.BoxGeometry(2, 1, 2, 16, 5, 16);
  const rp = roof.getAttribute('position');
  for (let i = 0; i < rp.count; i++) {
    const x = rp.getX(i), z = rp.getZ(i), t = rp.getY(i) + 0.5;
    const r = 1 - t ** 0.67 * 0.66;
    rp.setXYZ(i, x * r, t * 0.38 + (x * z) ** 4 * 0.17 * (1 - t), z * r);
  }
  roof.computeVertexNormals();
  const spire = new THREE.CylinderGeometry(0.13, 0.64, 14, 12);
  disposables.push(roof, spire);
  for (let tier = 0; tier < 5; tier++) {
    const w = 13 - tier * 1.35, y = 3.6 + tier * 9;
    box(pagoda, plaster, w, 9, w, y + 4.5);
    box(pagoda, lacquer, w + 4, 0.66, w + 4, y + 1.5);
    for (const side of [-1, 1]) {
      box(pagoda, lacquer, w + 4, 0.29, 0.32, y + 2.85).position.z = side * (w / 2 + 1.8);
      box(pagoda, lacquer, 0.32, 0.29, w + 4, y + 2.85).position.x = side * (w / 2 + 1.8);
      for (const dir of [-1, 1]) {
        box(pagoda, lacquer, 0.63, 6.4, 0.63, y + 4.6).position.set(side * (w / 2 + 1.8), y + 4.6, dir * (w / 2 + 1.8));
      }
    }
    const canopy = new THREE.Mesh(roof, tile);
    canopy.scale.set(w, 11, w);
    canopy.position.y = y + 6.6;
    pagoda.add(canopy);
  }
  const finial = new THREE.Mesh(spire, gold);
  finial.position.y = 56;
  pagoda.add(finial);
  batchLandmark(pagoda, disposables);
  addShadowCasters(group, pagoda);


  // 7. Lightweight Drifting Sakura Petals (1 single InstancedMesh, 220 petals, zero per-frame allocs!)
  // Concentrate 65% of drifting petals around the start torii, summit pagoda, and lakeside vista zones.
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
  const sakuraZones: readonly [number, number][] = [
    [0.0, 0.08],   // Start torii cherry avenue
    [0.48, 0.60],  // Summit pagoda & Fuji overlook
    [0.74, 0.88],  // Lakeside & return torii
  ];
  for (let i = 0; i < petalCount; i++) {
    let tNorm: number;
    if (i < Math.floor(petalCount * 0.65)) {
      const [a, b] = sakuraZones[i % sakuraZones.length];
      tNorm = forwardT(spline, a + rand() * (b - a));
    } else {
      tNorm = rand();
    }
    const sample = spline.samples[Math.floor(tNorm * spline.sampleCount) % spline.sampleCount];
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
  yield;

  // 8. Wave 1 3A Yoshino × Hakone Living Landscape Ecosystem (0 MB new assets, full sightline protection)
  // Protect all 3 mountain torii, lake torii vista, summit pagoda frame, and Mount Fuji snow-peak corridor.
  const sightlines = new ScenerySightlines()
    .addSplineCorridors(spline, [0.022, 0.525, 0.835], 56, spline.halfWidth + 22)
    .addExclusionDisk(60, -1205, 24)
    .addExclusionDisk(lake.x + 105, lake.z + 25, 26)
    .addVistaFan(spline, 0.45, 0.60, 60, -1205, 26, 620, 7)
    .addVistaFan(spline, 0.47, 0.62, -260, -2680, 95, 2400, 7)
    .addVistaFan(spline, 0.74, 0.88, lake.x + 105, lake.z + 25, 36, 900, 6);

  const occupancy = new OccupancyHash(22);
  const groveAnchors: GroveAnchor[] = [];

  // 8a. 100% Photo-Scanned Realistic Yoshino Sakura & Spring Broadleaf Forest (island_tree_01, 0 blobs, 0 dark spikes!)
  // Contour-aligned root grounding lets real scanned broadleaf trees drape directly across the steep 20..115m
  // roadside hillsides (slope <= 1.08), growing organically from the road shoulder up the lower/mid flanks
  // and tapering cleanly below smooth sunlit grassy hilltops—eliminating the "bald mid-slope + rim ring" look
  // while keeping mobile tree counts less than HALF of Isle of Man (with full per-instance LOD frustum culling).
  const deepSakuraNear: THREE.Matrix4[] = [];
  const paleSakuraNear: THREE.Matrix4[] = [];
  const greenLeafNear: THREE.Matrix4[] = [];
  const greenLeafMid: THREE.Matrix4[] = [];
  const sakuraMid: THREE.Matrix4[] = [];

  const nearTarget = fullTerrain ? 680 : 360;
  const midTarget = fullTerrain ? 280 : 120;
  const sakuraSpots: { x: number; z: number }[] = [];
  const routeBands: readonly [number, number][] = [
    [0.00, 0.20], // Start cherry avenue & first banked climb
    [0.20, 0.40], // Lower & mid switchbacks
    [0.40, 0.60], // Summit pass & pagoda overlook
    [0.60, 0.80], // West descent
    [0.80, 1.00], // Lakeside & return valley
  ];

  // Pass 1 (71%): Dense roadside-to-midslope woodland hugging 14..108m right outside the guardrail
  for (let attempt = 0; attempt < 960 && deepSakuraNear.length + paleSakuraNear.length + greenLeafNear.length < nearTarget; attempt++) {
    const [ba, bb] = routeBands[attempt % routeBands.length];
    const tNorm = forwardT(spline, ba + rand() * (bb - ba));
    const f = spline.samples[Math.floor(tNorm * spline.sampleCount) % spline.sampleCount];
    const side = rand() < 0.5 ? -1 : 1;
    // Skew strongly toward visible roadside & steep lower-mid hillside faces (14..108m)
    const dist = spline.halfWidth + lerp(14, 108, rand() ** 1.15);
    const ax = f.pos.x + f.flatRight.x * side * dist;
    const az = f.pos.z + f.flatRight.z * side * dist;
    const ag = land.sample(ax, az);
    if (!ag || ag.slope > 1.08 || ag.y > 186) continue;
    if (!land.clear(ax, az, 9) || !sightlines.allows(ax, az, 9)) continue;

    const nearPagoda = Math.hypot(ax - 60, az + 1205) < 340;
    const nearLake = Math.hypot(ax - lake.x, az - lake.z) < lake.radius + 190;
    const fartherFromRoad = dist > spline.halfWidth + 44;
    const roll = rand();
    // Cohesive mixed Yoshino woodland: roadside favors iconic pink sakura framed by lush spring green behind
    const groveKind: 'deep' | 'pale' | 'green' =
      fartherFromRoad && roll < 0.56 ? 'green'
      : roll < 0.28 ? 'green'
      : nearPagoda ? 'deep'
      : nearLake ? 'pale'
      : rand() < 0.50 ? 'deep' : 'pale';

    const [tx, tz] = sampleContourTangent(land, ax, az);
    const nx = -tz, nz = tx;
    const rem = nearTarget - (deepSakuraNear.length + paleSakuraNear.length + greenLeafNear.length);
    const want = Math.min(rem, 5 + Math.floor(rand() * 7));
    let placed = 0;

    for (let k = 0; k < want * 4 && placed < want; k++) {
      const isMother = placed === 0;
      const a = rand() * Math.PI * 2;
      const r = isMother ? 0 : Math.sqrt(rand());
      const u = Math.cos(a) * r * 30;
      const v = Math.sin(a) * r * 16;
      const x = ax + tx * u + nx * v;
      const z = az + tz * u + nz * v;
      const size = isMother ? lerp(17.5, 22.5, rand()) : lerp(12.5, 19.0, rand());
      if (!occupancy.accepts(x, z, 4.6)) continue;
      if (sakuraSpots.some(p => (p.x - x) ** 2 + (p.z - z) ** 2 < 7.6 ** 2)) continue;
      const mat = tryGroundBroadleaf(land, sightlines, x, z, size, rand() * Math.PI * 2, 1.08, true);
      if (!mat) continue;

      occupancy.add(x, z, 4.2);
      sakuraSpots.push({ x, z });
      if (groveKind === 'green') {
        (rand() < 0.82 ? greenLeafNear : paleSakuraNear).push(mat);
      } else {
        const isDeep = rand() < 0.74 ? groveKind === 'deep' : groveKind !== 'deep';
        (isDeep ? deepSakuraNear : paleSakuraNear).push(mat);
      }
      placed++;
    }
    if (placed >= 2) {
      groveAnchors.push({ x: ax, y: ag.y, z: az, radius: 34, kind: groveKind === 'green' ? 'cedar' : 'sakura' });
    }
  }

  // Pass 2 (29%): Mid-distance hillside woodland growing directly uphill from existing Pass 1 groves
  // (never spawning an isolated tree ring on top of a bald hill!).
  for (let attempt = 0; attempt < 540 && greenLeafMid.length + sakuraMid.length < midTarget && sakuraSpots.length > 0; attempt++) {
    const base = sakuraSpots[Math.floor(rand() * sakuraSpots.length)];
    // Step uphill/outward from a verified lower-slope grove
    const [tx, tz] = sampleContourTangent(land, base.x, base.z, 12);
    const gx = (land.sample(base.x + 10, base.z)?.y ?? 0) - (land.sample(base.x - 10, base.z)?.y ?? 0);
    const gz = (land.sample(base.x, base.z + 10)?.y ?? 0) - (land.sample(base.x, base.z - 10)?.y ?? 0);
    const glen = Math.hypot(gx, gz);
    const ux = glen > 1e-3 ? gx / glen : -tz;
    const uz = glen > 1e-3 ? gz / glen : tx;
    const stepUp = lerp(24, 68, rand());
    const stepAlong = (rand() - 0.5) * 44;
    const ax = base.x + ux * stepUp + tx * stepAlong;
    const az = base.z + uz * stepUp + tz * stepAlong;
    const ag = land.sample(ax, az);
    if (!ag || ag.slope > 1.08 || ag.y > 176) continue;
    if (!land.clear(ax, az, 10) || !sightlines.allows(ax, az, 10)) continue;

    const want = Math.min(midTarget - (greenLeafMid.length + sakuraMid.length), 4 + Math.floor(rand() * 5));
    const isBlossomGrove = rand() < 0.34;
    let placed = 0;
    for (let k = 0; k < want * 4 && placed < want; k++) {
      const a = rand() * Math.PI * 2;
      const r = placed === 0 ? 0 : Math.sqrt(rand());
      const x = ax + Math.cos(a) * r * 28;
      const z = az + Math.sin(a) * r * 22;
      const size = lerp(16.0, 23.0, rand());
      if (!occupancy.accepts(x, z, 5.2)) continue;
      const mat = tryGroundBroadleaf(land, sightlines, x, z, size, rand() * Math.PI * 2, 1.08, true);
      if (!mat) continue;
      occupancy.add(x, z, 4.6);
      (isBlossomGrove && rand() < 0.78 ? sakuraMid : greenLeafMid).push(mat);
      placed++;
    }
    if (placed >= 2) {
      groveAnchors.push({ x: ax, y: ag.y, z: az, radius: 36, kind: isBlossomGrove ? 'sakura' : 'cedar' });
    }
  }

  // Fallback fill if any strict contour pocket ran slightly short
  if (deepSakuraNear.length + paleSakuraNear.length + greenLeafNear.length < nearTarget - 60) {
    const extra = scatter(spline, land, rand, 'tree', nearTarget - (deepSakuraNear.length + paleSakuraNear.length + greenLeafNear.length), 15, 21, 15, 86);
    for (let i = 0; i < extra.length; i++) {
      const ex = extra[i].elements[12], ez = extra[i].elements[14];
      if (!sightlines.allows(ex, ez, 9)) continue;
      if (i % 3 === 0) deepSakuraNear.push(extra[i]);
      else if (i % 3 === 1) paleSakuraNear.push(extra[i]);
      else greenLeafNear.push(extra[i]);
    }
  }

  // 8c. Modest mossy boulders (mobile-friendly count: 54k tris/rock!) & roadside understory shrubs
  const rocks: THREE.Matrix4[] = [];
  const rockTarget = fullTerrain ? 16 : 10;
  for (let i = 0; i < rockTarget * 28 && rocks.length < rockTarget; i++) {
    let x: number, z: number;
    if (sakuraSpots.length > 0 && rand() < 0.65) {
      const sp = sakuraSpots[Math.floor(rand() * sakuraSpots.length)];
      const a = rand() * Math.PI * 2, d = 5 + rand() * 12;
      x = sp.x + Math.cos(a) * d; z = sp.z + Math.sin(a) * d;
    } else {
      const f = spline.samples[Math.floor(rand() * spline.sampleCount)];
      const dist = (spline.halfWidth + lerp(16, 78, rand())) * (rand() < 0.5 ? -1 : 1);
      x = f.pos.x + f.flatRight.x * dist; z = f.pos.z + f.flatRight.z * dist;
    }
    const size = lerp(2.8, 5.8, rand());
    const mat = tryGroundRock(land, sightlines, x, z, size, rand() * Math.PI * 2, 0.34);
    if (!mat) continue;
    rocks.push(mat);
  }

  // Understory shrubs clustered at sakura/broadleaf grove edges & boulder feet (mobile-friendly budget)
  const shrubs: THREE.Matrix4[] = [];
  const shrubTarget = fullTerrain ? 260 : 150;
  for (let i = 0; i < shrubTarget * 18 && shrubs.length < shrubTarget; i++) {
    let x: number, z: number;
    if (sakuraSpots.length > 0 && rand() < 0.68) {
      const sp = sakuraSpots[Math.floor(rand() * sakuraSpots.length)];
      const a = rand() * Math.PI * 2, d = 4.5 + rand() * 14;
      x = sp.x + Math.cos(a) * d; z = sp.z + Math.sin(a) * d;
    } else {
      const f = spline.samples[Math.floor(rand() * spline.sampleCount)];
      const dist = (spline.halfWidth + lerp(8, 72, rand())) * (rand() < 0.5 ? -1 : 1);
      x = f.pos.x + f.flatRight.x * dist; z = f.pos.z + f.flatRight.z * dist;
    }
    const size = lerp(1.6, 3.4, rand());
    if (!land.clear(x, z, size * 0.8)) continue;
    const g = land.sample(x, z);
    if (!g || g.slope > 0.54) continue;
    shrubs.push(
      new THREE.Matrix4()
        .makeRotationY(rand() * Math.PI * 2)
        .scale(new THREE.Vector3(size, size, size))
        .setPosition(x, g.y - 0.06, z)
    );
  }

  // 8d. Build-time forest-floor vertex tinting + batched regional Ishigaki stone walls & Tōrō stone lanterns
  tintTerrainUnderGroves(land.geometry, groveAnchors);
  buildSakuraRegionalProps(spline, land, sightlines, land.aerial, group, disposables, rand);
  yield;

  void kits.mount('island_tree_01', deepSakuraNear, land.aerial, 'near', 0xffffff,
    undefined, { leafTint: 0xff81b3, barkTint: 0x83564f, translucency: 0.34, translucencyColor: 0xffcdc4 });
  void kits.mount('island_tree_01', paleSakuraNear, land.aerial, 'near', 0xffffff,
    undefined, { leafTint: 0xffd2df, barkTint: 0x83564f, translucency: 0.34, translucencyColor: 0xffcdc4 });
  if (greenLeafNear.length > 0) {
    void kits.mount('island_tree_01', greenLeafNear, land.aerial, 'near', 0xffffff,
      undefined, { leafTint: 0x5c8a3c, barkTint: 0x6f5445, translucency: 0.30, translucencyColor: 0xb6d67a });
  }
  if (greenLeafMid.length > 0) {
    void kits.mount('island_tree_01', greenLeafMid, land.aerial, 'mid', 0xffffff,
      undefined, { leafTint: 0x4d7734, barkTint: 0x6b5244, translucency: 0.26, translucencyColor: 0xa4c96d });
  }
  if (sakuraMid.length > 0) {
    void kits.mount('island_tree_01', sakuraMid, land.aerial, 'mid', 0xffffff,
      undefined, { leafTint: 0xffb4cc, barkTint: 0x83564f, translucency: 0.30, translucencyColor: 0xffd4df });
  }
  void kits.mount('shrub_04', shrubs, land.aerial, 'detail', 0xffffff, undefined, { leafTint: 0x6f9e4c });
  void kits.mount('boulder_01', rocks, land.aerial, 'near', 0xbfc8b4);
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
  ferrisGroup.name = 'coaster_ferris';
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

  buildCoasterHarbor(spline, group, disposables, rand, waterY, getHardwareCapabilities().entryMobile);
}
