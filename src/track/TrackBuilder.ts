import * as THREE from 'three';
import { TrackSpline } from './TrackSpline';
import {
  createBoostPadTexture,
  createChevronBannerTexture,
  createConcreteTexture,
  createCurbTexture,
  createDistanceBoardTexture,
  createHighwaySignTexture,
  createHyperZoneGateTexture,
  createParticleGlowTexture,
  createRampTexture,
  createRoadPBRTextures,
  createStartFinishTexture,
} from '../utils/textures';

export interface TrackRouteMarkers {
  startT: number;
  endT: number;
  checkpointTs: number[];
}

export interface TrackBuildOptions {
  routeMarkers?: TrackRouteMarkers;
}

export interface TrackBuildResult {
  group: THREE.Group;
  boostTexture: THREE.CanvasTexture;
  countdownLights: THREE.MeshStandardMaterial[];
  update: (dt: number, elapsed: number) => void;
  setCountdownState: (stage: number) => void;
  setHyperZonesVisible: (visible: boolean) => void;
  dispose: () => void;
}

export function buildTrackMesh(spline: TrackSpline, options?: TrackBuildOptions): TrackBuildResult {
  const group = new THREE.Group();
  const disposables: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[] = [];

  const cfg = spline.config;
  const halfW = spline.halfWidth;
  const N = spline.sampleCount;

  // 1. Photorealistic PBR Wet-Asphalt Road Ribbon + Concrete Viaduct Deck + Jersey Barriers + Steel W-Beam Guardrails
  const roadPBR = createRoadPBRTextures(cfg.asphaltTint);
  const concreteTex = createConcreteTexture();
  concreteTex.repeat.set(80, 1);
  const curbTex = createCurbTexture();
  disposables.push(roadPBR.map, roadPBR.normalMap, roadPBR.roughnessMap, concreteTex, curbTex);

  const segCount = N + 1;
  const makeIndexArray = (vertCount: number, idxCount: number): Uint16Array | Uint32Array =>
    vertCount > 65535 ? new Uint32Array(idxCount) : new Uint16Array(idxCount);

  const roadPositions = new Float32Array(segCount * 6);
  const roadNormals = new Float32Array(segCount * 6);
  const roadUvs = new Float32Array(segCount * 4);
  const roadIndices = makeIndexArray(segCount * 2, N * 6);

  const deckPositions = new Float32Array(segCount * 12);
  const deckNormals = new Float32Array(segCount * 12);
  const deckIndices = makeIndexArray(segCount * 4, N * 18);

  const wallPos = new Float32Array(segCount * 12);
  const wallNormals = new Float32Array(segCount * 12);
  const wallUvs = new Float32Array(segCount * 8);
  const wallIndices = makeIndexArray(segCount * 4, N * 12);

  const steelRailPos = new Float32Array(segCount * 12);
  const steelRailNormals = new Float32Array(segCount * 12);
  const steelRailIndices = makeIndexArray(segCount * 4, N * 12);

  const accentLeftPos = new Float32Array(segCount * 6);
  const accentRightPos = new Float32Array(segCount * 6);
  const accentIndices = makeIndexArray(segCount * 2, N * 6);

  const tileLen = 28;
  const leftEdge = new THREE.Vector3();
  const rightEdge = new THREE.Vector3();
  const vScr0 = new THREE.Vector3();
  const vScr1 = new THREE.Vector3();
  const vScr2 = new THREE.Vector3();
  const vScr3 = new THREE.Vector3();

  let p6 = 0;
  let u4 = 0;
  let p12 = 0;
  let u8 = 0;
  let ri = 0;
  let di = 0;
  let wi = 0;

  for (let i = 0; i <= N; i++) {
    const sample = spline.samples[i % N];
    const sDist = i === N ? spline.totalLength : sample.s;
    const vCoord = sDist / tileLen;
    const rx = sample.right.x;
    const ry = sample.right.y;
    const rz = sample.right.z;
    const ux = sample.up.x;
    const uy = sample.up.y;
    const uz = sample.up.z;

    leftEdge.copy(sample.pos).addScaledVector(sample.right, -halfW);
    rightEdge.copy(sample.pos).addScaledVector(sample.right, halfW);

    roadPositions[p6] = leftEdge.x;
    roadPositions[p6 + 1] = leftEdge.y;
    roadPositions[p6 + 2] = leftEdge.z;
    roadPositions[p6 + 3] = rightEdge.x;
    roadPositions[p6 + 4] = rightEdge.y;
    roadPositions[p6 + 5] = rightEdge.z;

    roadNormals[p6] = ux;
    roadNormals[p6 + 1] = uy;
    roadNormals[p6 + 2] = uz;
    roadNormals[p6 + 3] = ux;
    roadNormals[p6 + 4] = uy;
    roadNormals[p6 + 5] = uz;

    roadUvs[u4] = 0;
    roadUvs[u4 + 1] = vCoord;
    roadUvs[u4 + 2] = 1;
    roadUvs[u4 + 3] = vCoord;

    // Solid concrete box-girder viaduct under-deck
    const deckDepth = 3.2;
    const deckInset = 2.0;
    vScr0.copy(leftEdge).addScaledVector(sample.right, deckInset).addScaledVector(sample.up, -deckDepth);
    vScr1.copy(rightEdge).addScaledVector(sample.right, -deckInset).addScaledVector(sample.up, -deckDepth);

    deckPositions[p12] = leftEdge.x;
    deckPositions[p12 + 1] = leftEdge.y - 0.04;
    deckPositions[p12 + 2] = leftEdge.z;
    deckPositions[p12 + 3] = rightEdge.x;
    deckPositions[p12 + 4] = rightEdge.y - 0.04;
    deckPositions[p12 + 5] = rightEdge.z;
    deckPositions[p12 + 6] = vScr1.x;
    deckPositions[p12 + 7] = vScr1.y;
    deckPositions[p12 + 8] = vScr1.z;
    deckPositions[p12 + 9] = vScr0.x;
    deckPositions[p12 + 10] = vScr0.y;
    deckPositions[p12 + 11] = vScr0.z;

    deckNormals[p12] = -rx;
    deckNormals[p12 + 1] = -ry;
    deckNormals[p12 + 2] = -rz;
    deckNormals[p12 + 3] = rx;
    deckNormals[p12 + 4] = ry;
    deckNormals[p12 + 5] = rz;
    deckNormals[p12 + 6] = -ux;
    deckNormals[p12 + 7] = -uy;
    deckNormals[p12 + 8] = -uz;
    deckNormals[p12 + 9] = -ux;
    deckNormals[p12 + 10] = -uy;
    deckNormals[p12 + 11] = -uz;

    // Realistic concrete Jersey barrier walls (1.18m high, tapered slightly outward at top)
    const wallH = 1.18;
    vScr0.copy(leftEdge).addScaledVector(sample.right, -0.22).addScaledVector(sample.up, wallH);
    vScr1.copy(rightEdge).addScaledVector(sample.right, 0.22).addScaledVector(sample.up, wallH);
    wallPos[p12] = leftEdge.x;
    wallPos[p12 + 1] = leftEdge.y;
    wallPos[p12 + 2] = leftEdge.z;
    wallPos[p12 + 3] = vScr0.x;
    wallPos[p12 + 4] = vScr0.y;
    wallPos[p12 + 5] = vScr0.z;
    wallPos[p12 + 6] = rightEdge.x;
    wallPos[p12 + 7] = rightEdge.y;
    wallPos[p12 + 8] = rightEdge.z;
    wallPos[p12 + 9] = vScr1.x;
    wallPos[p12 + 10] = vScr1.y;
    wallPos[p12 + 11] = vScr1.z;

    wallNormals[p12] = rx;
    wallNormals[p12 + 1] = ry;
    wallNormals[p12 + 2] = rz;
    wallNormals[p12 + 3] = rx;
    wallNormals[p12 + 4] = ry;
    wallNormals[p12 + 5] = rz;
    wallNormals[p12 + 6] = -rx;
    wallNormals[p12 + 7] = -ry;
    wallNormals[p12 + 8] = -rz;
    wallNormals[p12 + 9] = -rx;
    wallNormals[p12 + 10] = -ry;
    wallNormals[p12 + 11] = -rz;

    const wallV = vCoord * 0.5;
    wallUvs[u8] = wallV;
    wallUvs[u8 + 1] = 0;
    wallUvs[u8 + 2] = wallV;
    wallUvs[u8 + 3] = 1;
    wallUvs[u8 + 4] = wallV;
    wallUvs[u8 + 5] = 0;
    wallUvs[u8 + 6] = wallV;
    wallUvs[u8 + 7] = 1;

    // Galvanized steel W-beam highway guardrail mounted at mid-height (0.58m..0.88m)
    const gB = 0.54;
    const gT = 0.88;
    vScr0.copy(leftEdge).addScaledVector(sample.right, 0.08).addScaledVector(sample.up, gB);
    vScr1.copy(leftEdge).addScaledVector(sample.right, 0.08).addScaledVector(sample.up, gT);
    vScr2.copy(rightEdge).addScaledVector(sample.right, -0.08).addScaledVector(sample.up, gB);
    vScr3.copy(rightEdge).addScaledVector(sample.right, -0.08).addScaledVector(sample.up, gT);
    steelRailPos[p12] = vScr0.x;
    steelRailPos[p12 + 1] = vScr0.y;
    steelRailPos[p12 + 2] = vScr0.z;
    steelRailPos[p12 + 3] = vScr1.x;
    steelRailPos[p12 + 4] = vScr1.y;
    steelRailPos[p12 + 5] = vScr1.z;
    steelRailPos[p12 + 6] = vScr2.x;
    steelRailPos[p12 + 7] = vScr2.y;
    steelRailPos[p12 + 8] = vScr2.z;
    steelRailPos[p12 + 9] = vScr3.x;
    steelRailPos[p12 + 10] = vScr3.y;
    steelRailPos[p12 + 11] = vScr3.z;

    steelRailNormals[p12] = rx;
    steelRailNormals[p12 + 1] = ry;
    steelRailNormals[p12 + 2] = rz;
    steelRailNormals[p12 + 3] = rx;
    steelRailNormals[p12 + 4] = ry;
    steelRailNormals[p12 + 5] = rz;
    steelRailNormals[p12 + 6] = -rx;
    steelRailNormals[p12 + 7] = -ry;
    steelRailNormals[p12 + 8] = -rz;
    steelRailNormals[p12 + 9] = -rx;
    steelRailNormals[p12 + 10] = -ry;
    steelRailNormals[p12 + 11] = -rz;

    // Thin tasteful architectural highway reflector strip tucked cleanly under top lip (0.09m thin!)
    const sB = 1.06;
    const sT = 1.15;
    vScr0.copy(leftEdge).addScaledVector(sample.right, -0.14).addScaledVector(sample.up, sB);
    vScr1.copy(leftEdge).addScaledVector(sample.right, -0.14).addScaledVector(sample.up, sT);
    vScr2.copy(rightEdge).addScaledVector(sample.right, 0.14).addScaledVector(sample.up, sB);
    vScr3.copy(rightEdge).addScaledVector(sample.right, 0.14).addScaledVector(sample.up, sT);
    accentLeftPos[p6] = vScr0.x;
    accentLeftPos[p6 + 1] = vScr0.y;
    accentLeftPos[p6 + 2] = vScr0.z;
    accentLeftPos[p6 + 3] = vScr1.x;
    accentLeftPos[p6 + 4] = vScr1.y;
    accentLeftPos[p6 + 5] = vScr1.z;
    accentRightPos[p6] = vScr2.x;
    accentRightPos[p6 + 1] = vScr2.y;
    accentRightPos[p6 + 2] = vScr2.z;
    accentRightPos[p6 + 3] = vScr3.x;
    accentRightPos[p6 + 4] = vScr3.y;
    accentRightPos[p6 + 5] = vScr3.z;

    p6 += 6;
    u4 += 4;
    p12 += 12;
    u8 += 8;

    if (i < N) {
      const a = i * 2;
      roadIndices[ri] = a;
      roadIndices[ri + 1] = a + 1;
      roadIndices[ri + 2] = a + 2;
      roadIndices[ri + 3] = a + 1;
      roadIndices[ri + 4] = a + 3;
      roadIndices[ri + 5] = a + 2;

      accentIndices[ri] = a;
      accentIndices[ri + 1] = a + 1;
      accentIndices[ri + 2] = a + 2;
      accentIndices[ri + 3] = a + 1;
      accentIndices[ri + 4] = a + 3;
      accentIndices[ri + 5] = a + 2;
      ri += 6;

      const da = i * 4;
      const db = da + 4;
      deckIndices[di] = da + 0;
      deckIndices[di + 1] = db + 0;
      deckIndices[di + 2] = da + 3;
      deckIndices[di + 3] = db + 0;
      deckIndices[di + 4] = db + 3;
      deckIndices[di + 5] = da + 3;
      deckIndices[di + 6] = da + 1;
      deckIndices[di + 7] = da + 2;
      deckIndices[di + 8] = db + 1;
      deckIndices[di + 9] = db + 1;
      deckIndices[di + 10] = da + 2;
      deckIndices[di + 11] = db + 2;
      deckIndices[di + 12] = da + 3;
      deckIndices[di + 13] = db + 3;
      deckIndices[di + 14] = da + 2;
      deckIndices[di + 15] = db + 3;
      deckIndices[di + 16] = db + 2;
      deckIndices[di + 17] = da + 2;
      di += 18;

      wallIndices[wi] = da + 0;
      wallIndices[wi + 1] = da + 1;
      wallIndices[wi + 2] = db + 0;
      wallIndices[wi + 3] = da + 1;
      wallIndices[wi + 4] = db + 1;
      wallIndices[wi + 5] = db + 0;
      wallIndices[wi + 6] = da + 2;
      wallIndices[wi + 7] = db + 2;
      wallIndices[wi + 8] = da + 3;
      wallIndices[wi + 9] = da + 3;
      wallIndices[wi + 10] = db + 2;
      wallIndices[wi + 11] = db + 3;

      steelRailIndices[wi] = da + 0;
      steelRailIndices[wi + 1] = da + 1;
      steelRailIndices[wi + 2] = db + 0;
      steelRailIndices[wi + 3] = da + 1;
      steelRailIndices[wi + 4] = db + 1;
      steelRailIndices[wi + 5] = db + 0;
      steelRailIndices[wi + 6] = da + 2;
      steelRailIndices[wi + 7] = db + 2;
      steelRailIndices[wi + 8] = da + 3;
      steelRailIndices[wi + 9] = da + 3;
      steelRailIndices[wi + 10] = db + 2;
      steelRailIndices[wi + 11] = db + 3;
      wi += 12;
    }
  }

  // Build FIA Red/White Raised Curbs along curved corner zones (exact pre-allocation pass)
  let curbSegCount = 0;
  for (let i = 0; i < N; i++) {
    if (Math.abs(spline.samples[i].curvature) >= 0.005) curbSegCount++;
  }
  const curbVertCount = curbSegCount * 8;
  const curbPos = new Float32Array(curbVertCount * 3);
  const curbNormals = new Float32Array(curbVertCount * 3);
  const curbUvs = new Float32Array(curbVertCount * 2);
  const curbIndices = makeIndexArray(curbVertCount, curbSegCount * 12);

  if (curbSegCount > 0) {
    let cp = 0;
    let cu = 0;
    let ci = 0;
    let b = 0;
    const segStepLen = spline.totalLength / N;
    for (let i = 0; i < N; i++) {
      const f0 = spline.samples[i];
      if (Math.abs(f0.curvature) < 0.005) continue;
      const f1 = spline.samples[(i + 1) % N];
      const v0 = f0.s / 14;
      const v1 = (f0.s + segStepLen) / 14;

      // Place apex curb on BOTH inside & outside edges of sharp corners
      for (const side of [-1, 1] as const) {
        const innerD = side * (halfW - 1.35);
        const outerD = side * (halfW - 0.15);
        vScr0.copy(f0.pos).addScaledVector(f0.right, innerD).addScaledVector(f0.up, 0.04);
        vScr1.copy(f0.pos).addScaledVector(f0.right, outerD).addScaledVector(f0.up, 0.15);
        vScr2.copy(f1.pos).addScaledVector(f1.right, innerD).addScaledVector(f1.up, 0.04);
        vScr3.copy(f1.pos).addScaledVector(f1.right, outerD).addScaledVector(f1.up, 0.15);

        curbPos[cp] = vScr0.x;
        curbPos[cp + 1] = vScr0.y;
        curbPos[cp + 2] = vScr0.z;
        curbPos[cp + 3] = vScr1.x;
        curbPos[cp + 4] = vScr1.y;
        curbPos[cp + 5] = vScr1.z;
        curbPos[cp + 6] = vScr2.x;
        curbPos[cp + 7] = vScr2.y;
        curbPos[cp + 8] = vScr2.z;
        curbPos[cp + 9] = vScr3.x;
        curbPos[cp + 10] = vScr3.y;
        curbPos[cp + 11] = vScr3.z;

        for (let k = 0; k < 4; k++) {
          curbNormals[cp + k * 3] = f0.up.x;
          curbNormals[cp + k * 3 + 1] = f0.up.y;
          curbNormals[cp + k * 3 + 2] = f0.up.z;
        }
        curbUvs[cu] = 0;
        curbUvs[cu + 1] = v0;
        curbUvs[cu + 2] = 1;
        curbUvs[cu + 3] = v0;
        curbUvs[cu + 4] = 0;
        curbUvs[cu + 5] = v1;
        curbUvs[cu + 6] = 1;
        curbUvs[cu + 7] = v1;

        if (side > 0) {
          curbIndices[ci] = b;
          curbIndices[ci + 1] = b + 1;
          curbIndices[ci + 2] = b + 2;
          curbIndices[ci + 3] = b + 1;
          curbIndices[ci + 4] = b + 3;
          curbIndices[ci + 5] = b + 2;
        } else {
          curbIndices[ci] = b;
          curbIndices[ci + 1] = b + 2;
          curbIndices[ci + 2] = b + 1;
          curbIndices[ci + 3] = b + 1;
          curbIndices[ci + 4] = b + 2;
          curbIndices[ci + 5] = b + 3;
        }
        cp += 12;
        cu += 8;
        ci += 6;
        b += 4;
      }
    }
  }

  // Road PBR Material (damp tire tracks reflect dusk sky, streetlights & brake lights!)
  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.BufferAttribute(roadPositions, 3));
  roadGeo.setAttribute('normal', new THREE.BufferAttribute(roadNormals, 3));
  roadGeo.setAttribute('uv', new THREE.BufferAttribute(roadUvs, 2));
  roadGeo.setIndex(new THREE.BufferAttribute(roadIndices, 1));

  const roadMat = new THREE.MeshStandardMaterial({
    map: roadPBR.map,
    normalMap: roadPBR.normalMap,
    normalScale: new THREE.Vector2(0.32, 0.32),
    roughnessMap: roadPBR.roughnessMap,
    roughness: 1.0,
    metalness: 0.02,
    envMapIntensity: 0.45,
  });
  group.add(new THREE.Mesh(roadGeo, roadMat));
  disposables.push(roadGeo, roadMat);

  if (curbVertCount > 0) {
    const curbGeo = new THREE.BufferGeometry();
    curbGeo.setAttribute('position', new THREE.BufferAttribute(curbPos, 3));
    curbGeo.setAttribute('normal', new THREE.BufferAttribute(curbNormals, 3));
    curbGeo.setAttribute('uv', new THREE.BufferAttribute(curbUvs, 2));
    curbGeo.setIndex(new THREE.BufferAttribute(curbIndices, 1));
    const curbMat = new THREE.MeshStandardMaterial({
      map: curbTex,
      roughness: 0.55,
      metalness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    group.add(new THREE.Mesh(curbGeo, curbMat));
    disposables.push(curbGeo, curbMat);
  }

  // Concrete Viaduct Box-Girder Under-Deck
  const deckGeo = new THREE.BufferGeometry();
  deckGeo.setAttribute('position', new THREE.BufferAttribute(deckPositions, 3));
  deckGeo.setAttribute('normal', new THREE.BufferAttribute(deckNormals, 3));
  deckGeo.setIndex(new THREE.BufferAttribute(deckIndices, 1));
  const deckMat = new THREE.MeshStandardMaterial({
    color: 0x2c3340,
    roughness: 0.78,
    metalness: 0.18,
    side: THREE.DoubleSide,
  });
  group.add(new THREE.Mesh(deckGeo, deckMat));
  disposables.push(deckGeo, deckMat);

  // Concrete Jersey Barriers (tinted weathered Manx dry-stone walls on Isle of Man TT!)
  const wallGeo = new THREE.BufferGeometry();
  wallGeo.setAttribute('position', new THREE.BufferAttribute(wallPos, 3));
  wallGeo.setAttribute('normal', new THREE.BufferAttribute(wallNormals, 3));
  wallGeo.setAttribute('uv', new THREE.BufferAttribute(wallUvs, 2));
  wallGeo.setIndex(new THREE.BufferAttribute(wallIndices, 1));
  const wallMat = new THREE.MeshStandardMaterial({
    map: concreteTex,
    color:
      cfg.theme === 'manx'
        ? 0x8a8175
        : cfg.theme === 'nujiang'
          ? 0x8e8072
          : cfg.theme === 'fjord'
            ? 0x475569
            : cfg.theme === 'akina'
              ? 0xdbe2ea
              : cfg.theme === 'dune'
                ? 0xe8cc99
                : cfg.theme === 'sakura'
                  ? 0xe9e2ea
                  : cfg.theme === 'coaster'
                    ? 0x334155
                    : 0xffffff,
    roughness: cfg.theme === 'manx' || cfg.theme === 'nujiang' ? 0.92 : 0.82,
    metalness: cfg.theme === 'manx' || cfg.theme === 'nujiang' ? 0.04 : 0.14,
    side: THREE.DoubleSide,
  });
  group.add(new THREE.Mesh(wallGeo, wallMat));
  disposables.push(wallGeo, wallMat);

  // Galvanized Brushed Steel W-Beam Guardrails (dark rural iron trim on Manx dry-stone walls)
  const steelGeo = new THREE.BufferGeometry();
  steelGeo.setAttribute('position', new THREE.BufferAttribute(steelRailPos, 3));
  steelGeo.setAttribute('normal', new THREE.BufferAttribute(steelRailNormals, 3));
  steelGeo.setIndex(new THREE.BufferAttribute(steelRailIndices, 1));
  const steelMat = new THREE.MeshStandardMaterial({
    color: cfg.theme === 'manx' ? 0x525860 : 0x9aa5b4,
    roughness: cfg.theme === 'manx' ? 0.56 : 0.34,
    metalness: cfg.theme === 'manx' ? 0.45 : 0.82,
    envMapIntensity: cfg.theme === 'manx' ? 0.7 : 1.4,
    side: THREE.DoubleSide,
  });
  group.add(new THREE.Mesh(steelGeo, steelMat));
  disposables.push(steelGeo, steelMat);

  // Subtle architectural LED reflector strip along barrier crown (tasteful modern realism)
  const makeAccent = (positions: Float32Array, hexColor: number) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setIndex(new THREE.BufferAttribute(accentIndices, 1));
    geo.computeVertexNormals();
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(hexColor).multiplyScalar(1.05),
      side: THREE.DoubleSide,
    });
    group.add(new THREE.Mesh(geo, mat));
    disposables.push(geo, mat);
  };
  makeAccent(accentLeftPos, cfg.railLeftColor);
  makeAccent(accentRightPos, cfg.railRightColor);

  // 2. Embedded Optical Road Boost Pads
  const boostTexture = createBoostPadTexture();
  disposables.push(boostTexture);
  const boostMat = new THREE.MeshBasicMaterial({
    map: boostTexture,
    transparent: true,
    opacity: 0.66,
    side: THREE.DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  disposables.push(boostMat);

  for (const pad of cfg.boostPads) {
    const segs = 12;
    const sCenter = pad.t * spline.totalLength;
    const sStart = sCenter - pad.length * 0.5;
    const pPos: number[] = [];
    const pUvs: number[] = [];
    const pIdx: number[] = [];
    const hw = pad.width * 0.5;

    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const f = spline.getFrameAtDistance(sStart + u * pad.length);
      const lift = 0.06;
      const pl = f.pos.clone().addScaledVector(f.right, pad.d - hw).addScaledVector(f.up, lift);
      const pr = f.pos.clone().addScaledVector(f.right, pad.d + hw).addScaledVector(f.up, lift);
      pPos.push(pl.x, pl.y, pl.z, pr.x, pr.y, pr.z);
      pUvs.push(0, u * 1.4, 1, u * 1.4);
      if (i < segs) {
        const a = i * 2;
        pIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pPos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(pUvs, 2));
    geo.setIndex(pIdx);
    group.add(new THREE.Mesh(geo, boostMat));
    disposables.push(geo);
  }

  // 3. Realistic Steel-Deck Jump Ramps
  const rampTex = createRampTexture();
  disposables.push(rampTex);
  const rampTopMat = new THREE.MeshStandardMaterial({
    map: rampTex,
    emissive: 0xffffff,
    emissiveMap: rampTex,
    emissiveIntensity: 0.35,
    roughness: 0.42,
    metalness: 0.45,
    side: THREE.DoubleSide,
  });
  const rampSideMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    metalness: 0.72,
    roughness: 0.4,
    side: THREE.DoubleSide,
  });
  disposables.push(rampTopMat, rampSideMat);

  for (const ramp of cfg.jumpRamps) {
    const segs = 20;
    const sStart = ramp.tStart * spline.totalLength;
    const sLen = (ramp.tEnd - ramp.tStart) * spline.totalLength;
    const hw = halfW * ramp.widthRatio;

    const topPos: number[] = [];
    const topUv: number[] = [];
    const topIdx: number[] = [];
    const sidePos: number[] = [];
    const sideIdx: number[] = [];

    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const f = spline.getFrameAtDistance(sStart + u * sLen);
      const h = ramp.height * Math.pow(u, 1.65) + 0.06;

      const tl = f.pos.clone().addScaledVector(f.right, -hw).addScaledVector(f.up, h);
      const tr = f.pos.clone().addScaledVector(f.right, hw).addScaledVector(f.up, h);
      const bl = f.pos.clone().addScaledVector(f.right, -hw);
      const br = f.pos.clone().addScaledVector(f.right, hw);

      topPos.push(tl.x, tl.y, tl.z, tr.x, tr.y, tr.z);
      topUv.push(0, u, 1, u);
      sidePos.push(bl.x, bl.y, bl.z, tl.x, tl.y, tl.z, br.x, br.y, br.z, tr.x, tr.y, tr.z);

      if (i < segs) {
        const a = i * 2;
        topIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        const sa = i * 4;
        const sb = sa + 4;
        sideIdx.push(sa + 0, sa + 1, sb + 0, sa + 1, sb + 1, sb + 0);
        sideIdx.push(sa + 2, sb + 2, sa + 3, sa + 3, sb + 2, sb + 3);
      }
    }
    const lastIdx = segs * 4;
    sideIdx.push(lastIdx + 0, lastIdx + 2, lastIdx + 1, lastIdx + 1, lastIdx + 2, lastIdx + 3);

    const topGeo = new THREE.BufferGeometry();
    topGeo.setAttribute('position', new THREE.Float32BufferAttribute(topPos, 3));
    topGeo.setAttribute('uv', new THREE.Float32BufferAttribute(topUv, 2));
    topGeo.setIndex(topIdx);
    topGeo.computeVertexNormals();
    group.add(new THREE.Mesh(topGeo, rampTopMat));
    disposables.push(topGeo);

    const sideGeo = new THREE.BufferGeometry();
    sideGeo.setAttribute('position', new THREE.Float32BufferAttribute(sidePos, 3));
    sideGeo.setIndex(sideIdx);
    sideGeo.computeVertexNormals();
    group.add(new THREE.Mesh(sideGeo, rampSideMat));
    disposables.push(sideGeo);
  }

  // 4. Realistic F1 / GT Circuit Start-Finish Line & Steel Truss Gantry
  // For Sector / License routes, anchor the start gantry at routeMarkers.startT and place a dedicated
  // golden finish gate at routeMarkers.endT plus cyan laser checkpoint gates along the sector!
  const routeMarkers = options?.routeMarkers;
  const startS = routeMarkers ? routeMarkers.startT * spline.totalLength : 0;
  const startFrame = spline.getFrameAtDistance(startS);
  const startTex = createStartFinishTexture();
  disposables.push(startTex);

  const finishLineGeo = new THREE.PlaneGeometry(cfg.roadWidth - 1.2, 5.8);
  const finishLineMat = new THREE.MeshStandardMaterial({
    map: startTex,
    roughness: 0.45,
    polygonOffset: true,
    polygonOffsetFactor: -3,
  });
  const finishLine = new THREE.Mesh(finishLineGeo, finishLineMat);
  const startQuat = new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(startFrame.right, startFrame.up, startFrame.tangent.clone().negate())
  );
  finishLine.position.copy(startFrame.pos).addScaledVector(startFrame.up, 0.05);
  finishLine.quaternion.copy(startQuat);
  finishLine.rotateX(-Math.PI / 2);
  group.add(finishLine);
  disposables.push(finishLineGeo, finishLineMat);

  const gantry = new THREE.Group();
  gantry.position.copy(startFrame.pos);
  gantry.quaternion.copy(startQuat);

  const trussMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    metalness: 0.78,
    roughness: 0.34,
  });
  const housingMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    metalness: 0.5,
    roughness: 0.45,
  });
  disposables.push(trussMat, housingMat);

  const gantryH = 12.8;
  const pillarGeo = new THREE.BoxGeometry(1.5, gantryH, 1.8);
  const leftPillar = new THREE.Mesh(pillarGeo, trussMat);
  leftPillar.position.set(-(halfW + 1.2), gantryH * 0.5, 0);
  const rightPillar = new THREE.Mesh(pillarGeo, trussMat);
  rightPillar.position.set(halfW + 1.2, gantryH * 0.5, 0);
  gantry.add(leftPillar, rightPillar);

  const bridgeGeo = new THREE.BoxGeometry(cfg.roadWidth + 4.4, 2.2, 2.2);
  const bridge = new THREE.Mesh(bridgeGeo, trussMat);
  bridge.position.set(0, gantryH - 0.6, 0);
  gantry.add(bridge);

  // Dark matte F1 start-light pod housing box
  const podBoxGeo = new THREE.BoxGeometry(14.5, 1.85, 0.7);
  const podBox = new THREE.Mesh(podBoxGeo, housingMat);
  podBox.position.set(0, gantryH - 0.6, 1.2);
  gantry.add(podBox);
  disposables.push(pillarGeo, bridgeGeo, podBoxGeo);

  const countdownLights: THREE.MeshStandardMaterial[] = [];
  const podGeo = new THREE.CylinderGeometry(0.56, 0.56, 0.35, 18);
  podGeo.rotateX(Math.PI / 2);
  disposables.push(podGeo);
  for (let i = 0; i < 4; i++) {
    const podMat = new THREE.MeshStandardMaterial({
      color: 0x1a1a22,
      emissive: 0x000000,
      emissiveIntensity: 0,
      toneMapped: false,
    });
    countdownLights.push(podMat);
    disposables.push(podMat);
    const pod = new THREE.Mesh(podGeo, podMat);
    pod.position.set((i - 1.5) * 3.1, gantryH - 0.6, 1.48);
    gantry.add(pod);
  }
  group.add(gantry);

  // 4B. Dedicated Sector Finish Gate & Checkpoint Arches (when running an open A->B route on a closed parent track)
  if (routeMarkers) {
    const endFrame = spline.getFrameAtDistance(routeMarkers.endT * spline.totalLength);
    const endQuat = new THREE.Quaternion().setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(endFrame.right, endFrame.up, endFrame.tangent.clone().negate())
    );
    const endStrip = new THREE.Mesh(finishLineGeo, finishLineMat);
    endStrip.position.copy(endFrame.pos).addScaledVector(endFrame.up, 0.06);
    endStrip.quaternion.copy(endQuat);
    endStrip.rotateX(-Math.PI / 2);
    group.add(endStrip);

    const endArchGroup = new THREE.Group();
    endArchGroup.position.copy(endFrame.pos);
    endArchGroup.quaternion.copy(endQuat);

    const goldGlowMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xfbbf24).multiplyScalar(1.8),
      toneMapped: false,
    });
    const endPillarL = new THREE.Mesh(pillarGeo, trussMat);
    endPillarL.position.set(-(halfW + 1.2), gantryH * 0.5, 0);
    const endPillarR = new THREE.Mesh(pillarGeo, trussMat);
    endPillarR.position.set(halfW + 1.2, gantryH * 0.5, 0);
    const endBeam = new THREE.Mesh(bridgeGeo, trussMat);
    endBeam.position.set(0, gantryH - 0.6, 0);
    const endGlowGeo = new THREE.BoxGeometry(cfg.roadWidth + 2.4, 0.65, 0.7);
    const endGlow = new THREE.Mesh(endGlowGeo, goldGlowMat);
    endGlow.position.set(0, gantryH - 1.9, 0.9);
    endArchGroup.add(endPillarL, endPillarR, endBeam, endGlow);
    group.add(endArchGroup);
    disposables.push(goldGlowMat, endGlowGeo);

    // Translucent cyan laser checkpoint arches
    if (routeMarkers.checkpointTs.length > 0) {
      const cpPillarGeo = new THREE.BoxGeometry(0.7, 10.5, 0.7);
      const cpBeamGeo = new THREE.BoxGeometry(cfg.roadWidth + 2.6, 0.55, 0.55);
      const cpMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(0x00f2ff).multiplyScalar(1.6),
        transparent: true,
        opacity: 0.78,
        toneMapped: false,
      });
      disposables.push(cpPillarGeo, cpBeamGeo, cpMat);

      for (const cpT of routeMarkers.checkpointTs) {
        const cf = spline.getFrameAtDistance(cpT * spline.totalLength);
        const cq = new THREE.Quaternion().setFromRotationMatrix(
          new THREE.Matrix4().makeBasis(cf.right, cf.up, cf.tangent.clone().negate())
        );
        const cg = new THREE.Group();
        cg.position.copy(cf.pos);
        cg.quaternion.copy(cq);
        const pl = new THREE.Mesh(cpPillarGeo, cpMat);
        pl.position.set(-(halfW + 1.0), 5.25, 0);
        const pr = new THREE.Mesh(cpPillarGeo, cpMat);
        pr.position.set(halfW + 1.0, 5.25, 0);
        const bm = new THREE.Mesh(cpBeamGeo, cpMat);
        bm.position.set(0, 10.4, 0);
        cg.add(pl, pr, bm);
        group.add(cg);
      }
    }
  }

  // 5. Realistic Curved Highway Cobra-Head LED Streetlamps (InstancedMesh!)
  const dummy = new THREE.Object3D();
  const basisMat = new THREE.Matrix4();
  const q = new THREE.Quaternion();

  const lampInterval = 26; // every ~65m along highway
  const lampSamples: number[] = [];
  for (let i = 18; i < N - 18; i += lampInterval) {
    const t = i / N;
    if (spline.isInTunnel(t)) continue;
    // Skip streetlamps on steep/inverted 360° vertical coaster loops so no poles poke inside the loop!
    if (spline.samples[i].up.y < 0.78) continue;
    // Authentic Isle of Man TT & Nujiang G318: streetlamps only at towns/overlooks/bridges so wild cliffs stay dramatic!
    if (cfg.theme === 'manx') {
      const inTown =
        t < 0.052 || (t > 0.328 && t < 0.402) || (t > 0.558 && t < 0.590) || t > 0.962;
      if (!inTown) continue;
    } else if (cfg.theme === 'nujiang') {
      const inZone = t < 0.048 || (t > 0.485 && t < 0.545) || t > 0.955;
      if (!inZone) continue;
    } else if (cfg.theme === 'canyon' || cfg.theme === 'dune' || cfg.theme === 'sakura') {
      // Sparse daylight highway poles only near start/finish plaza & overlook
      if (t > 0.045 && t < 0.945) continue;
    } else if (cfg.theme === 'akina') {
      // Warm sodium mountain pass streetlamps glowing vividly along every banked serpentine plunge & straight!
      if (i % lampInterval !== 0) continue;
    }
    lampSamples.push(i);
  }

  const poleGeo = new THREE.CylinderGeometry(0.16, 0.24, 11.2, 8);
  const armGeo = new THREE.BoxGeometry(4.6, 0.2, 0.22);
  const headGeo = new THREE.BoxGeometry(1.5, 0.22, 0.58);
  const lampPoleMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    metalness: 0.78,
    roughness: 0.34,
  });
  const isWarmLamp =
    cfg.theme === 'mountain' ||
    cfg.theme === 'bridge' ||
    cfg.theme === 'island' ||
    cfg.theme === 'manx' ||
    cfg.theme === 'nujiang' ||
    cfg.theme === 'akina';
  const lampLensMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(isWarmLamp ? 0xffd28a : 0xe0f2fe).multiplyScalar(1.6),
    toneMapped: false,
  });
  // Lightweight additive streetlamp halo card (1 instanced draw call for all streetlamps —
  // preserves rich night-racing glow even when 11-pass UnrealBloomPass is OFF on mobile!)
  const lampHaloTex = createParticleGlowTexture();
  const lampHaloGeo = new THREE.PlaneGeometry(5.2, 5.2);
  lampHaloGeo.rotateX(Math.PI * 0.18);
  const lampHaloMat = new THREE.MeshBasicMaterial({
    map: lampHaloTex,
    color: isWarmLamp ? 0xffc978 : 0x7dd3fc,
    transparent: true,
    opacity: 0.34,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  disposables.push(poleGeo, armGeo, headGeo, lampPoleMat, lampLensMat, lampHaloTex, lampHaloGeo, lampHaloMat);

  const totalLamps = lampSamples.length * 2;
  const poleInst = new THREE.InstancedMesh(poleGeo, lampPoleMat, totalLamps);
  const armInst = new THREE.InstancedMesh(armGeo, lampPoleMat, totalLamps);
  const headInst = new THREE.InstancedMesh(headGeo, lampLensMat, totalLamps);
  const haloInst = new THREE.InstancedMesh(lampHaloGeo, lampHaloMat, totalLamps);

  let lIdx = 0;
  for (const sIdx of lampSamples) {
    const f = spline.samples[sIdx];
    basisMat.makeBasis(f.right, f.up, f.tangent.clone().negate());
    q.setFromRotationMatrix(basisMat);

    for (const side of [-1, 1] as const) {
      // Pole sitting outside barrier
      dummy.position.copy(f.pos).addScaledVector(f.right, side * (halfW + 0.9)).addScaledVector(f.up, 5.6);
      dummy.quaternion.copy(q);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poleInst.setMatrixAt(lIdx, dummy.matrix);

      // Cantilevered arm leaning inward over the road
      dummy.position.copy(f.pos).addScaledVector(f.right, side * (halfW - 1.2)).addScaledVector(f.up, 11.0);
      dummy.updateMatrix();
      armInst.setMatrixAt(lIdx, dummy.matrix);

      // Illuminated luminaire head + lightweight additive halo glow
      dummy.position.copy(f.pos).addScaledVector(f.right, side * (halfW - 3.2)).addScaledVector(f.up, 10.85);
      dummy.updateMatrix();
      headInst.setMatrixAt(lIdx, dummy.matrix);
      dummy.position.addScaledVector(f.up, -0.35);
      dummy.updateMatrix();
      haloInst.setMatrixAt(lIdx, dummy.matrix);

      lIdx++;
    }
  }
  group.add(poleInst, armInst, headInst, haloInst);

  // 6. Futuristic Overhead Expressway Sign Gantries (Original Fictional Circuit Landmarks)
  const signMeta: Record<string, [string, string, string]> = {
    city: ['霓虹湾岸  NEON BAY', 'SKYLINE HARBOR EXPRESSWAY', '#046a38'],
    'monaco-harbor': ['翡翠海港  EMERALD GP', 'MARINA BAY · LOW-BANK HAIRPINS', '#035388'],
    bridge: ['海湾大橋  BAY BRIDGE', 'HYPERION COASTAL EXPWY', '#035388'],
    tunnel: ['地下幹線  SUB-ZERO', 'REACTOR EXPRESS TUNNEL', '#046a38'],
    mountain: ['苍松夜岭  SHADOW PINE', 'DOWNHILL HAIRPINS AHEAD', '#046a38'],
    island: ['极境环岛  APEX ISLAND', '11.9KM GRAND COASTAL LOOP', '#035388'],
    manx: ['星穹环岛  ASTRAL GP', 'GRAND RIDGE COURSE · 60.7 KM', '#991b1b'],
    nujiang: ['赤崖72拐  SKYWAY 72', 'CLOUD PASS 4658M · HAIRPIN TOUGE', '#046a38'],
    fjord: ['极光星湾  AURORA FJORD', '20.8KM RADIAL HAIRPIN LABYRINTH', '#035388'],
    akina: ['极夜苍穹  NIGHTFALL', '26.1KM SERPENTINE TOUGE · 33 S-BENDS', '#046a38'],
    canyon: ['烈日红岩  REDROCK CANYON', 'SOLAR DESERT HIGHWAY · 5.4 KM', '#b45309'],
  };

  const gantrySpecs: { t: number; l1: string; l2: string; bg: string }[] =
    cfg.theme === 'island'
      ? [
          { t: 0.025, l1: '海港大道  HARBOR BAY', l2: 'WEST MARINA · GRAND ISLAND LOOP', bg: '#035388' },
          { t: 0.086, l1: '跨海悬索桥  APEX BRIDGE', l2: 'NORTH STRAIT · 34° OCEAN BOWL', bg: '#035388' },
          { t: 0.275, l1: '环岛火山峠  VOLCANIC PASS', l2: '76M SUMMIT · SWITCHBACKS AHEAD', bg: '#046a38' },
          { t: 0.502, l1: '穿山隧道  EAST CAPE TUNNEL', l2: '1.3KM VAULT · 33° BANKED BOWL', bg: '#046a38' },
          { t: 0.648, l1: '灯塔发卡弯  LIGHTHOUSE POINT', l2: 'LOW-BANK HAIRPINS · FLOWING S-CURVES', bg: '#035388' },
          { t: 0.908, l1: '环岛冲刺  APEX FINALE', l2: 'MARINA INLET JUMP · FINISH STRAIGHT', bg: '#035388' },
        ]
      : cfg.theme === 'fjord'
        ? [
            { t: 0.012, l1: '极光星湾  NORTH CROWN', l2: '20.8KM LABYRINTH · 4 NORTHERN SPIRES', bg: '#035388' },
            { t: 0.210, l1: '极冠四连发卡  CROWN SPIRES', l2: 'TIGHT 180° SEA-CLIFF HAIRPINS', bg: '#0f4c5c' },
            { t: 0.395, l1: '东礁珊瑚臂  EAST REEF', l2: 'TWIN CORAL SPURS → CALDERA HUB', bg: '#035388' },
            { t: 0.545, l1: '深渊回旋臂  ABYSS FJORD', l2: 'SOUTH SEA-ARM → SOUTHWEST CLAW', bg: '#0f4c5c' },
            { t: 0.690, l1: '西南巨钳弯  CLAW BAY', l2: 'TECHNICAL HOOKED HAIRPIN LOOP', bg: '#035388' },
            { t: 0.855, l1: '西月三连角  WEST CRESCENTS', l2: '3 SWEEPING HORNS → AURORA FINISH', bg: '#0f4c5c' },
          ]
      : cfg.theme === 'akina'
        ? [
            { t: 0.012, l1: '极夜苍穹  APEX NIGHTFALL', l2: 'CRATER LAKE SUMMIT · 26.1KM TOUGE', bg: '#046a38' },
            { t: 0.076, l1: '苍穹夜岭  32° 悬崖俯冲', l2: 'EXTREME BANKED SERPENTINE AHEAD', bg: '#046a38' },
            { t: 0.132, l1: '北岭飞瀑蛇道  35° BOWLS', l2: '9-BEND ROLLERCOASTER PYTHON ESSES', bg: '#046a38' },
            { t: 0.258, l1: '苍松悬崖急降  34° PLUNGE', l2: 'STEEP BANKED CANYON SWITCHBACKS', bg: '#046a38' },
            { t: 0.362, l1: '暗夜五连发卡  35° MAX', l2: '33° / 18° / 9° / 35° / 32° HAIRPINS', bg: '#991b1b' },
            { t: 0.495, l1: '山谷俯冲蛇道  34° ESSES', l2: 'BANKED DESCENT → MIST VALLEY', bg: '#046a38' },
            { t: 0.580, l1: '云谷大直道  VALLEY EXPWY', l2: '2.45KM SUPER-STRAIGHT · TUNNEL & JUMP', bg: '#035388' },
            { t: 0.708, l1: '赤焰峡谷过山车  35° ESSES', l2: 'HIGH-SPEED BANKED CANYON ROLLERCOASTER', bg: '#046a38' },
            { t: 0.842, l1: '西壁冲天梯  34° CLIMB', l2: 'STEEP UPHILL BANKED SERPENTINE', bg: '#046a38' },
            { t: 0.916, l1: '高岭穿山大直道  TURBO CLIMB', l2: 'TUNNEL & CREST JUMP → 33° FINAL BOWL', bg: '#035388' },
            { t: 0.986, l1: '苍穹山顶冲线  APEX FINISH', l2: '33° SLINGSHOT → SUMMIT TOWER FINISH', bg: '#991b1b' },
          ]
      : cfg.theme === 'nujiang'
        ? [
            { t: 0.016, l1: '云顶垭口  4658M', l2: 'CRIMSON 72 BENDS · HAIRPIN DESCENT', bg: '#046a38' },
            { t: 0.165, l1: '赤崖72拐  连续发卡弯', l2: 'STACKED Z-SWITCHBACKS · DRIFT ZONE', bg: '#991b1b' },
            { t: 0.325, l1: '悬崖观景台  OVERLOOK', l2: 'STEEP 180° HAIRPINS → EMERALD GORGE', bg: '#046a38' },
            { t: 0.488, l1: '碧渊峡谷铁桥  3100M', l2: 'CANYON RIVER CROSSING · TUNNEL AHEAD', bg: '#035388' },
            { t: 0.695, l1: '西壁盘山天路  CLIMB', l2: '5 UPHILL HAIRPINS → CLOUD PASS 4658M', bg: '#046a38' },
            { t: 0.918, l1: '云顶冲刺  SUMMIT', l2: 'FINAL SWITCHBACKS → SKYWAY GRANDSTAND', bg: '#991b1b' },
          ]
      : cfg.theme === 'manx'
        ? [
            { t: 0.012, l1: '星港起点  ASTRAL START', l2: 'ASTRAL ISLAND GP · 60.7 KM', bg: '#991b1b' },
            { t: 0.090, l1: '晨曦直道  DAWN STRAIGHT', l2: 'OVERDRIVE ZONE · RIDGE CASTLE AHEAD', bg: '#065f46' },
            { t: 0.160, l1: '翠谷弯道  EMERALD GLEN', l2: 'WOODED VALLEY S-BENDS AHEAD', bg: '#065f46' },
            { t: 0.252, l1: '风脊冲顶  WIND RIDGE', l2: 'RIDGE OVERDRIVE · CREST JUMP AHEAD', bg: '#991b1b' },
            { t: 0.328, l1: '石墙古镇  STONE VILLAGE', l2: 'STONE WALL CHICANE → COASTAL STRAIGHT', bg: '#065f46' },
            { t: 0.384, l1: '飞跃拱桥  ARCH BRIDGE', l2: 'HIGH-SPEED HUMPBACK FLYING JUMP!', bg: '#991b1b' },
            { t: 0.438, l1: '极速长廊  HYPER CORRIDOR', l2: '3.5KM FLAT-OUT · HYPER OVERDRIVE II', bg: '#065f46' },
            { t: 0.515, l1: '北岸广场  NORTH HARBOR', l2: 'COUNTRY S-BENDS → HARBOR SQUARE', bg: '#065f46' },
            { t: 0.570, l1: '北岭发卡弯  NORTH HAIRPIN', l2: '180° TURN · GATEWAY TO SKY PEAK', bg: '#991b1b' },
            { t: 0.618, l1: '天脊盘山路  SKY RIDGE RD', l2: 'CLIFFSIDE SWITCHBACKS → HIGHLAND VIEW', bg: '#065f46' },
            { t: 0.674, l1: '云岭超频道  CLOUD MILE', l2: 'HIGH-ALTITUDE OVERDRIVE → RIDGE SWEEP', bg: '#065f46' },
            { t: 0.774, l1: '穹顶峰顶  APEX HEIGHT', l2: '422M SUMMIT · CREST JUMP AHEAD', bg: '#991b1b' },
            { t: 0.822, l1: '疾风弯道  WINDY CORNER', l2: '28° MOORLAND PLUNGE → HIGHLAND GATE', bg: '#065f46' },
            { t: 0.892, l1: '暮光回头弯  TWILIGHT BEND', l2: 'CLASSIC BANKED CORNER → VALLEY DROP', bg: '#991b1b' },
            { t: 0.962, l1: '星港终弯  FINAL BEND', l2: 'FINAL HAIRPIN → ASTRAL GRANDSTAND', bg: '#065f46' },
          ]
        : cfg.theme === 'dune'
          ? [
              { t: 0.022, l1: '黄金金字塔  SOLAR PYRAMID', l2: 'GLASS ATRIUM DRIVE-THROUGH · JUMP AHEAD', bg: '#92400e' },
              { t: 0.275, l1: '绿洲镜湖碗弯  OASIS BOWL', l2: '32° TURQUOISE MIRROR LAKE SWEEP', bg: '#0f766e' },
              { t: 0.565, l1: '方尖碑长廊  OBELISK RUN', l2: 'HOVER MONOLITH S-CURVES → TWIN PYRAMIDS', bg: '#92400e' },
            ]
          : cfg.theme === 'sakura'
            ? [
                { t: 0.022, l1: '樱吹雪花廊  SAKURA CANOPY', l2: 'SPRING BLOSSOM AVENUE → MOUNT FUJI VIEW', bg: '#9d174d' },
                { t: 0.345, l1: '云海观湖碗弯  LAKE BOWL', l2: '28° FUJI LAKE SWEEP · FLOATING TORII', bg: '#0369a1' },
                { t: 0.785, l1: '鸟居云岭段  SHRINE RIDGE', l2: 'BLOSSOM DESCENT JUMP → FINISH STRAIGHT', bg: '#9d174d' },
              ]
            : cfg.theme === 'coaster'
              ? [
                  { t: 0.025, l1: '360° 垂直大回环  VERTICAL LOOP', l2: '146M SKY APEX · FULL THROTTLE INVERTED!', bg: '#7e22ce' },
                  { t: 0.325, l1: '星穹螺旋塔  360° SKY HELIX', l2: '34° BANKED SPIRAL CLIMB · +68M ALTITUDE', bg: '#0369a1' },
                  { t: 0.705, l1: '星光俯冲高架  SKYWAY PLUNGE', l2: 'HIGH-ALTITUDE JUMP → STARLIGHT FINISH', bg: '#be185d' },
                ]
              : [0.16, 0.48, 0.78].map((t) => {
          const [sL1, sL2, sBg] = signMeta[cfg.id] ?? signMeta[cfg.theme] ?? signMeta.city;
          return { t, l1: sL1, l2: sL2, bg: sBg };
        });

  const signBoardGeo = new THREE.BoxGeometry(14.5, 4.1, 0.3);
  const gLegGeo = new THREE.BoxGeometry(0.95, 13.5, 0.95);
  const gBeamGeo = new THREE.BoxGeometry(cfg.roadWidth + 3.8, 0.9, 0.9);
  disposables.push(signBoardGeo, gLegGeo, gBeamGeo);

  const signMatCache = new Map<string, THREE.MeshStandardMaterial>();
  // Skip fixed forward-only landmark gantries on Reverse variants (curvature-driven corner boards still rebuild cleanly!)
  for (const spec of cfg.isReverseVariant ? [] : gantrySpecs) {
    if (spline.isInTunnel(spec.t)) continue;
    const key = `${spec.l1}|${spec.l2}|${spec.bg}`;
    let signMat = signMatCache.get(key);
    if (!signMat) {
      const signTex = createHighwaySignTexture(spec.l1, spec.l2, spec.bg);
      signMat = new THREE.MeshStandardMaterial({
        map: signTex,
        emissive: 0xffffff,
        emissiveMap: signTex,
        emissiveIntensity: 0.35,
        roughness: 0.32,
      });
      signMatCache.set(key, signMat);
      disposables.push(signTex, signMat);
    }

    const f = spline.getFrameAtDistance(spec.t * spline.totalLength);
    const sg = new THREE.Group();
    sg.position.copy(f.pos);
    basisMat.makeBasis(f.right, f.up, f.tangent.clone().negate());
    sg.quaternion.setFromRotationMatrix(basisMat);

    const legL = new THREE.Mesh(gLegGeo, trussMat);
    legL.position.set(-(halfW + 1.3), 6.75, 0);
    const legR = new THREE.Mesh(gLegGeo, trussMat);
    legR.position.set(halfW + 1.3, 6.75, 0);
    const beam = new THREE.Mesh(gBeamGeo, trussMat);
    beam.position.set(0, 12.8, 0);
    const board = new THREE.Mesh(signBoardGeo, signMat);
    board.position.set(0, 11.4, 0.5);

    sg.add(legL, legR, beam, board);
    group.add(sg);
  }

  // 7. Reflective Yellow/Black Steel Corner Chevron Posts + 150m / 100m / 50m Braking/Drift Distance Boards!
  const chevronTex = createChevronBannerTexture();
  const chevronMat = new THREE.MeshStandardMaterial({
    map: chevronTex,
    emissive: 0xfacc15,
    emissiveMap: chevronTex,
    emissiveIntensity: 0.32,
    roughness: 0.3,
    metalness: 0.25,
    side: THREE.DoubleSide,
  });
  const chevronGeo = new THREE.PlaneGeometry(5.6, 2.2);
  const stakeGeo = new THREE.CylinderGeometry(0.08, 0.08, 3.0, 6);
  disposables.push(chevronTex, chevronMat, chevronGeo, stakeGeo);

  const chevronBoards: { pos: THREE.Vector3; quat: THREE.Quaternion; polePos: THREE.Vector3 }[] = [];
  const cornerEntryIndices: { idx: number; turnSign: number }[] = [];
  let inCornerZone = false;

  for (let i = 0; i < N; i += 6) {
    const f = spline.samples[i];
    if (f.up.y < 0.74) {
      inCornerZone = false;
      continue;
    }
    const absK = Math.abs(f.curvature);
    if (absK > 0.006) {
      if (!inCornerZone) {
        inCornerZone = true;
        cornerEntryIndices.push({ idx: i, turnSign: Math.sign(f.curvature) });
      }
      const outSign = f.curvature > 0 ? -1 : 1;
      const pos = f.pos
        .clone()
        .addScaledVector(f.right, outSign * (halfW + 0.65))
        .addScaledVector(f.up, 2.35);
      const polePos = f.pos
        .clone()
        .addScaledVector(f.right, outSign * (halfW + 0.72))
        .addScaledVector(f.up, 1.5);
      const normalIn = f.right.clone().multiplyScalar(-outSign);
      const planeX = f.tangent.clone().multiplyScalar(outSign > 0 ? 1 : -1);
      basisMat.makeBasis(planeX, f.up, normalIn);
      const boardQ = new THREE.Quaternion().setFromRotationMatrix(basisMat);
      chevronBoards.push({ pos, quat: boardQ, polePos });
    } else if (absK < 0.0045) {
      inCornerZone = false;
    }
  }

  if (chevronBoards.length > 0) {
    const chevronInst = new THREE.InstancedMesh(chevronGeo, chevronMat, chevronBoards.length);
    const stakeInst = new THREE.InstancedMesh(stakeGeo, lampPoleMat, chevronBoards.length);
    chevronBoards.forEach((b, idx) => {
      dummy.position.copy(b.pos);
      dummy.quaternion.copy(b.quat);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      chevronInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.copy(b.polePos);
      dummy.quaternion.identity();
      dummy.updateMatrix();
      stakeInst.setMatrixAt(idx, dummy.matrix);
    });
    group.add(chevronInst, stakeInst);
  }

  // Place crisp 150m / 100m / 50m Braking/Drift Distance Markers (InstancedMesh: only 3 draw calls even on 30km!)
  const distMats: Record<number, THREE.MeshStandardMaterial> = {};
  const distMatrices: Record<number, THREE.Matrix4[]> = { 150: [], 100: [], 50: [] };
  for (const m of [150, 100, 50]) {
    const dtTex = createDistanceBoardTexture(m);
    const dtMat = new THREE.MeshStandardMaterial({
      map: dtTex,
      emissive: 0xffffff,
      emissiveMap: dtTex,
      emissiveIntensity: 0.25,
      roughness: 0.35,
    });
    distMats[m] = dtMat;
    disposables.push(dtTex, dtMat);
  }
  const distBoardGeo = new THREE.BoxGeometry(2.8, 1.75, 0.14);
  disposables.push(distBoardGeo);

  for (const ce of cornerEntryIndices) {
    const entryS = spline.samples[ce.idx].s;
    const outSign = ce.turnSign > 0 ? -1 : 1; // place on outer braking side for optimal sightline!
    for (const distBack of [150, 100, 50]) {
      const f = spline.getFrameAtDistance(entryS - distBack);
      if (Math.abs(f.curvature) > 0.008) continue; // skip if inside another corner
      dummy.position
        .copy(f.pos)
        .addScaledVector(f.right, outSign * (halfW + 1.5))
        .addScaledVector(f.up, 2.4);
      basisMat.makeBasis(f.right, f.up, f.tangent.clone().negate());
      dummy.quaternion.setFromRotationMatrix(basisMat);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      distMatrices[distBack].push(dummy.matrix.clone());
    }
  }
  for (const m of [150, 100, 50]) {
    const mats = distMatrices[m];
    if (mats.length === 0) continue;
    const inst = new THREE.InstancedMesh(distBoardGeo, distMats[m], mats.length);
    mats.forEach((mat, idx) => inst.setMatrixAt(idx, mat));
    group.add(inst);
  }

  // 8. Reflective Cat's-Eye Highway Shoulder Studs (InstancedMesh)
  const studGeo = new THREE.BoxGeometry(0.28, 0.07, 0.42);
  const studMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  disposables.push(studGeo, studMat);
  const studStep = 8;
  const studCount = Math.floor(N / studStep) * 2;
  const studInst = new THREE.InstancedMesh(studGeo, studMat, studCount);
  let stIdx = 0;
  for (let i = 0; i < N && stIdx + 1 < studCount; i += studStep) {
    const f = spline.samples[i];
    basisMat.makeBasis(f.right, f.up, f.tangent.clone().negate());
    q.setFromRotationMatrix(basisMat);
    for (const side of [-1, 1] as const) {
      dummy.position.copy(f.pos).addScaledVector(f.right, side * (halfW - 1.15)).addScaledVector(f.up, 0.04);
      dummy.quaternion.copy(q);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      studInst.setMatrixAt(stIdx++, dummy.matrix);
    }
  }
  studInst.count = stIdx;
  group.add(studInst);

  // 9. Auto-Detected Hyper Straight Infinite-Nitro Zone Entry/Exit Portals + Luminous Corridor Strips
  // Hosted inside `hyperZoneGroup` (default hidden) so toggling the setting shows/hides 3D visuals instantaneously!
  const hyperZoneGroup = new THREE.Group();
  hyperZoneGroup.visible = false;
  group.add(hyperZoneGroup);

  let hyperStripMat: THREE.MeshBasicMaterial | null = null;
  if (spline.hyperZones.length > 0) {
    const entryBannerTex = createHyperZoneGateTexture(true);
    const exitBannerTex = createHyperZoneGateTexture(false);
    const entryBannerMat = new THREE.MeshBasicMaterial({ map: entryBannerTex, toneMapped: false });
    const exitBannerMat = new THREE.MeshBasicMaterial({ map: exitBannerTex, toneMapped: false });
    const entryNeonMat = new THREE.MeshBasicMaterial({ color: 0x00f2ff, toneMapped: false });
    const exitNeonMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, toneMapped: false });
    const gatePillarGeo = new THREE.BoxGeometry(0.65, 11.4, 0.85);
    const gateTrimGeo = new THREE.BoxGeometry(0.26, 11.0, 0.28);
    const gateArchGeo = new THREE.BoxGeometry(cfg.roadWidth + 2.8, 0.55, 0.65);
    const gateBannerGeo = new THREE.BoxGeometry(15.2, 3.6, 0.24);
    disposables.push(
      entryBannerTex,
      exitBannerTex,
      entryBannerMat,
      exitBannerMat,
      entryNeonMat,
      exitNeonMat,
      gatePillarGeo,
      gateTrimGeo,
      gateArchGeo,
      gateBannerGeo
    );

    const placeHyperPortal = (sPos: number, isEntry: boolean) => {
      // Avoid clipping with the Start/Finish F1 truss gantry near s = 0
      const distToStart = Math.min(sPos, spline.totalLength - sPos);
      if (distToStart < 45) return;
      const tPos = sPos / spline.totalLength;
      if (spline.isInTunnel(tPos)) return;

      const f = spline.getFrameAtDistance(sPos);
      const portal = new THREE.Group();
      portal.position.copy(f.pos);
      basisMat.makeBasis(f.right, f.up, f.tangent.clone().negate());
      portal.quaternion.setFromRotationMatrix(basisMat);

      const neonMat = isEntry ? entryNeonMat : exitNeonMat;
      const bannerMat = isEntry ? entryBannerMat : exitBannerMat;

      for (const side of [-1, 1] as const) {
        const p = new THREE.Mesh(gatePillarGeo, trussMat);
        p.position.set(side * (halfW + 0.95), 5.7, 0);
        const strip = new THREE.Mesh(gateTrimGeo, neonMat);
        strip.position.set(side * (halfW + 0.58), 5.7, 0.35);
        portal.add(p, strip);
      }

      const topArch = new THREE.Mesh(gateArchGeo, neonMat);
      topArch.position.set(0, 11.4, 0);
      const banner = new THREE.Mesh(gateBannerGeo, bannerMat);
      banner.position.set(0, 10.1, 0.32);
      portal.add(topArch, banner);
      hyperZoneGroup.add(portal);
    };

    // Build single merged glowing roadside strip mesh across ALL Hyper Straight Zones (1 draw call!)
    const hzStripPos: number[] = [];
    const hzStripIdx: number[] = [];
    let hzVertBase = 0;

    for (const z of spline.hyperZones) {
      placeHyperPortal(z.sStart, true);
      placeHyperPortal(z.sEnd, false);

      const segStep = Math.max(12, Math.min(28, z.length / 40));
      const segs = Math.max(8, Math.ceil(z.length / segStep));
      for (const side of [-1, 1] as const) {
        const innerD = side * (halfW - 0.85);
        const outerD = side * (halfW - 0.32);
        for (let i = 0; i <= segs; i++) {
          const sCur = z.sStart + (i / segs) * z.length;
          const f = spline.getFrameAtDistance(sCur);
          const pA = f.pos.clone().addScaledVector(f.right, innerD).addScaledVector(f.up, 0.09);
          const pB = f.pos.clone().addScaledVector(f.right, outerD).addScaledVector(f.up, 0.09);
          hzStripPos.push(pA.x, pA.y, pA.z, pB.x, pB.y, pB.z);
          if (i < segs) {
            const a = hzVertBase + i * 2;
            hzStripIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
          }
        }
        hzVertBase += (segs + 1) * 2;
      }
    }

    if (hzStripIdx.length > 0) {
      const hzGeo = new THREE.BufferGeometry();
      hzGeo.setAttribute('position', new THREE.Float32BufferAttribute(hzStripPos, 3));
      hzGeo.setIndex(hzStripIdx);
      hyperStripMat = new THREE.MeshBasicMaterial({
        color: 0x00f2ff,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        toneMapped: false,
      });
      hyperZoneGroup.add(new THREE.Mesh(hzGeo, hyperStripMat));
      disposables.push(hzGeo, hyperStripMat);
    }
  }

  const setCountdownState = (stage: number) => {
    for (let i = 0; i < 4; i++) {
      const mat = countdownLights[i];
      if (stage === 0) {
        mat.emissive.setHex(0x000000);
        mat.emissiveIntensity = 0;
      } else if (stage >= 4) {
        mat.emissive.setHex(0x22c55e);
        mat.emissiveIntensity = 2.8;
      } else if (i < stage) {
        mat.emissive.setHex(0xef4444);
        mat.emissiveIntensity = 2.8;
      } else {
        mat.emissive.setHex(0x220808);
        mat.emissiveIntensity = 0.2;
      }
    }
  };

  return {
    group,
    boostTexture,
    countdownLights,
    update: (dt: number, elapsed = 0) => {
      boostTexture.offset.y -= dt * 2.0;
      if (hyperStripMat && hyperZoneGroup.visible) {
        hyperStripMat.opacity = 0.62 + 0.24 * Math.sin(elapsed * 5.2);
      }
    },
    setCountdownState,
    setHyperZonesVisible: (visible: boolean) => {
      hyperZoneGroup.visible = visible;
    },
    dispose: () => {
      group.traverse((obj) => {
        if (obj instanceof THREE.InstancedMesh) {
          obj.dispose();
        }
      });
      disposables.forEach((d) => d.dispose());
    },
  };
}
