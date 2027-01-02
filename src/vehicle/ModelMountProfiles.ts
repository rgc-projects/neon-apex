import { WingStrategy } from '../progression/VehicleVisualLoadout';

export interface WheelMountDescriptor {
  isFront: boolean;
  side: -1 | 1;
  center: [number, number, number];
  radius: number;
}

/** Measured in the unsteered hub frame. X is positive outboard on either side. */
export interface WheelFit {
  bead: number;
  sidewallX: number;
  brakeX: number;
  brakeRadius: number;
  supportY: [number, number, number]; // rolling support envelope at 0, 2, 4 degrees
}

export interface ModelMountProfile {
  /** Y-axis rotation (radians) to orient the GLB nose toward -Z */
  rotY: number;
  /** Uniform scale so the mounted car spans ~4.5-5.1 m with circular wheels */
  scale: number;
  /** Longitudinal center Z offset after bounding-box centering */
  centerZOffset: number;
  /** Whether the GLB already includes its own factory rear wing */
  hasBuiltInWing: boolean;
  /** Strategy used by SpoilerBuilder for visual wing customization */
  wingStrategy: WingStrategy;
  /** Whether brake calipers come from the GLB or procedural caliper blocks */
  caliperSource: 'builtin' | 'procedural';
  /** Whether brake rotors come from the GLB or procedural discs */
  discSource: 'builtin' | 'procedural';
  /** Lower hull support points [Y, Z] for GLBs whose floor extends below the aero envelope. */
  floorSupports?: readonly (readonly [number, number])[];
  /** Node name substrings protected from static mesh batching (for future swap/inspection) */
  preservedNodeNames?: readonly string[];
  /** Rear wing dimensions (used for replace / active-dual / augment anchors) */
  wing: {
    deckY: number;
    width: number;
    y: number;
    z: number;
    strutBaseY: number;
    strutX: number;
    endH: number;
    baseAngle: number;
  };
  /** Carbon side skirts / front splitter / diffuser fit */
  aero: {
    skirtX: number;
    skirtLen: number;
    splitterW: number;
    splitterZ: number;
    diffuserZ: number;
    addAeroSkirts: boolean;
    /** Optional symmetric [absX, frontZ] bumper-following carbon lip profile (replaces rectangular splitter box). */
    splitterContour?: readonly (readonly [number, number])[];
  };
  /** Ground underglow footprint & perimeter LED tube anchor */
  underglow: {
    glowW: number;
    glowL: number;
    stripHalfX: number;
    stripHalfZ: number;
    stripY: number;
  };
  /** Exhaust flame coordinates */
  exhaust: {
    y: number;
    z: number;
    offsets: number[];
    /** Outer support planes measured against the decoded valance and sills. */
    rearFace: number;
    quadFace: number;
    sillFace: number;
    /** Integrated center outlets that need blanking when routed elsewhere. */
    cover?: [height: number, halfWidth: number, halfHeight: number];
  };
  /** Pre-load fallback, rounded from the fitted LED anchors including rear clearance. */
  taillights: {
    x: number;
    y: number;
    z: number;
  };
  /** Hood camera anchor */
  hoodCam: [number, number, number];
}

export const MODEL_PROFILES: Record<string, ModelMountProfile> = {
  // Ferrari 458 Spider (APEX-V12) — 2.53 x 1.38 x 5.08m
  'supercar.glb': {
    rotY: 0,
    scale: 1.12,
    centerZOffset: 0.02,
    hasBuiltInWing: false,
    wingStrategy: 'replace',
    caliperSource: 'procedural',
    discSource: 'builtin',
    wing: { deckY: 1.079, width: 1.98, y: 1.21, z: 2.12, strutBaseY: 0.88, strutX: 0.5, endH: 0.25, baseAngle: 0.07 },
    aero: {
      skirtX: 1.04,
      skirtLen: 1.81,
      splitterW: 2.04,
      splitterZ: -2.32,
      diffuserZ: 2.34,
      addAeroSkirts: true,
      // Validated against normalized supercar.glb bumper raycast at Y=0.17m (+16mm uniform projection, tapered at |X|=0.85m).
      splitterContour: [
        [0.0, -2.489],
        [0.2, -2.477],
        [0.4, -2.443],
        [0.6, -2.367],
        [0.75, -2.286],
        [0.8, -2.252],
        [0.85, -2.195],
      ],
    },
    underglow: { glowW: 3.3, glowL: 5.7, stripHalfX: 0.96, stripHalfZ: 1.95, stripY: 0.14 },
    exhaust: { y: 0.34, z: 2.46, offsets: [-0.32, 0.32], rearFace: 2.562, quadFace: 2.49, sillFace: 1.031,
      cover: [.423, .29, .102] },
    taillights: { x: 0.8714, y: 1.0319, z: 2.3339 },
    hoodCam: [0, 1.18, -0.35],
  },
  // 2015 McLaren P1 GTR (PHANTOM-X) — 2.13 x 1.53 x 5.06m
  'phantom-p1.glb': {
    rotY: Math.PI,
    scale: 1.07,
    centerZOffset: 0.0,
    hasBuiltInWing: true,
    wingStrategy: 'augment',
    floorSupports: [[0.106, -2.5], [0.099, -2.25], [0.094, -1.25], [0.068, 0], [0.068, 2], [0.079, 2.5]],
    caliperSource: 'procedural',
    discSource: 'builtin',
    preservedNodeNames: ['lod_a_wing_rear_mm_badges'],
    wing: { deckY: 1.095, width: 2.06, y: 1.18, z: 2.26, strutBaseY: 0.88, strutX: 0.48, endH: 0.28, baseAngle: 0.08 },
    aero: { skirtX: 1.02, skirtLen: 1.89, splitterW: 2.0, splitterZ: -2.36, diffuserZ: 2.38, addAeroSkirts: false },
    underglow: { glowW: 3.05, glowL: 5.65, stripHalfX: 0.92, stripHalfZ: 1.92, stripY: 0.13 },
    exhaust: { y: 0.52, z: 2.42, offsets: [-0.24, 0.24], rearFace: 2.53, quadFace: 2.502, sillFace: 1.036,
      cover: [.551, .307, .135] },
    taillights: { x: 0.6243, y: 0.7378, z: 2.2474 },
    hoodCam: [0, 1.16, -0.38],
  },
  // BMW M4 Competition Touge Drift Spec (KATANA-RS) — 2.20 x 1.50 x 5.05m
  'katana-m4.glb': {
    rotY: Math.PI,
    scale: 0.255,
    centerZOffset: 0.0,
    hasBuiltInWing: false,
    wingStrategy: 'replace',
    caliperSource: 'builtin',
    discSource: 'builtin',
    wing: { deckY: 1.204, width: 2.04, y: 1.4, z: 2.08, strutBaseY: 1.05, strutX: 0.5, endH: 0.3, baseAngle: 0.12 },
    aero: { skirtX: 1.04, skirtLen: 1.76, splitterW: 2.0, splitterZ: -2.32, diffuserZ: 2.34, addAeroSkirts: false },
    underglow: { glowW: 3.1, glowL: 5.6, stripHalfX: 0.94, stripHalfZ: 1.88, stripY: 0.15 },
    exhaust: { y: 0.32, z: 2.48, offsets: [-0.46, -0.3, 0.3, 0.46], rearFace: 2.527, quadFace: 2.518, sillFace: .992,
      cover: [.365, .282, .108] },
    taillights: { x: 0.6436, y: 0.9335, z: 2.3615 },
    hoodCam: [0, 1.24, -0.32],
  },
  // Lamborghini Aventador S-Class Wedge (VALKYRIE-GT) — 2.42 x 1.24 x 5.09m
  'valkyrie-aventador.glb': {
    rotY: -Math.PI / 2,
    scale: 0.1875,
    centerZOffset: 0.0,
    hasBuiltInWing: false,
    wingStrategy: 'active-dual',
    caliperSource: 'builtin',
    discSource: 'builtin',
    wing: { deckY: .999, width: 2.18, y: 1.18, z: 2.22, strutBaseY: 0.86, strutX: 0.52, endH: 0.26, baseAngle: 0.08 },
    aero: { skirtX: 1.12, skirtLen: 1.92, splitterW: 2.16, splitterZ: -2.4, diffuserZ: 2.4, addAeroSkirts: false },
    underglow: { glowW: 3.25, glowL: 5.72, stripHalfX: 1.02, stripHalfZ: 1.98, stripY: 0.13 },
    exhaust: { y: 0.42, z: 2.48, offsets: [-0.26, -0.09, 0.09, 0.26], rearFace: 2.548, quadFace: 2.496, sillFace: 1.067 },
    taillights: { x: 0.6400, y: 0.8447, z: 2.3576 },
    hoodCam: [0, 1.12, -0.36],
  },
  // Khronos Concept EV Hypercar (ECLIPSE-EVO) — 2.43 x 1.20 x 4.53m
  'eclipse-concept.glb': {
    floorSupports: [[0.13, -2.25], [0.125, -1.75], [0.092, -1.5], [0.092, 1.5], [0.125, 1.75]],
    rotY: Math.PI,
    scale: 1.04,
    centerZOffset: 0.0,
    hasBuiltInWing: false,
    wingStrategy: 'replace',
    caliperSource: 'builtin',
    discSource: 'builtin',
    wing: { deckY: 1.002, width: 2.12, y: 1.16, z: 2.04, strutBaseY: 0.84, strutX: 0.5, endH: 0.24, baseAngle: 0.07 },
    aero: { skirtX: 1.14, skirtLen: 1.82, splitterW: 2.18, splitterZ: -2.2, diffuserZ: 2.14, addAeroSkirts: false },
    underglow: { glowW: 3.22, glowL: 5.2, stripHalfX: 1.02, stripHalfZ: 1.7, stripY: 0.13 },
    exhaust: { y: 0.38, z: 2.22, offsets: [-0.46, -0.18, 0.18, 0.46], rearFace: 2.269, quadFace: 2.264, sillFace: 1.137 },
    taillights: { x: 0.5589, y: 0.9690, z: 1.9731 },
    hoodCam: [0, 1.1, -0.34],
  },
};

export function getModelMountProfile(modelFile: string): ModelMountProfile {
  return MODEL_PROFILES[modelFile] ?? MODEL_PROFILES['supercar.glb'];
}
