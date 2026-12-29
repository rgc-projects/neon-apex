import * as THREE from 'three';
import type { TrackTheme } from '../types';
import type { TrackSpline } from './TrackSpline';
import { createManxTerrainModel } from './PilotRoadside';

// Shared by the rendered ground plane, support anchors and offline clearance checks.
export const GROUND_Y: Record<TrackTheme, number> = {
  city: -22, bridge: -2, tunnel: -56, mountain: -18, island: -2, manx: -2,
  nujiang: 4, fjord: 0, akina: -14, canyon: -12, dune: -12, sakura: -10, coaster: -2,
};

/** Standard twin piers. The coaster uses its own tube/helix layout; skip the enclosed sections of the industrial basin. */
export function createViaductSupports(spline: TrackSpline, material: () => THREE.Material,
  manxModel = spline.config.theme === 'manx' ? createManxTerrainModel(spline) : undefined) {
  const { theme } = spline.config;
  if (theme === 'coaster') return null;
  const floorY = GROUND_Y[theme];
  const pierList: {
    pos: THREE.Vector3;
    right: THREE.Vector3;
    up: THREE.Vector3;
    bankQuat: THREE.Quaternion;
    flatQuat: THREE.Quaternion;
    leftColTopY: number;
    rightColTopY: number;
  }[] = [];
  const basis = new THREE.Matrix4();
  const flatUp = new THREE.Vector3(0, 1, 0);
  const colOffset = spline.roadWidth * 0.24;

  for (let i = 0; i < spline.sampleCount; i += 32) {
    if (theme === 'manx' && manxModel && manxModel.townGradeAt(i) > 0.65) continue;
    if (theme === 'tunnel' && spline.config.tunnelZones.some(zone =>
      i / spline.sampleCount >= zone.tStart - 3 / spline.totalLength &&
      i / spline.sampleCount <= zone.tEnd + 3 / spline.totalLength)) continue;
    const f = spline.samples[i];
    // Exact underside elevation of the banked concrete box-girder at left & right pier column anchor points
    const leftColTopY = f.pos.y + f.right.y * -colOffset - f.up.y * 4.35;
    const rightColTopY = f.pos.y + f.right.y * colOffset - f.up.y * 4.35;
    if (Math.min(leftColTopY, rightColTopY) - floorY > 3.5) {
      const negTan = f.tangent.clone().negate();
      basis.makeBasis(f.right, f.up, negTan);
      const bankQuat = new THREE.Quaternion().setFromRotationMatrix(basis);
      if (theme === 'city' || theme === 'tunnel') negTan.crossVectors(f.flatRight, flatUp);
      basis.makeBasis(f.flatRight, flatUp, negTan);
      const flatQuat = new THREE.Quaternion().setFromRotationMatrix(basis);
      pierList.push({
        pos: f.pos.clone(),
        right: f.right.clone(),
        up: f.up.clone(),
        bankQuat,
        flatQuat,
        leftColTopY,
        rightColTopY,
      });
    }
  }

  if (!pierList.length) return null;
  const pierMat = material();
  const colGeo = new THREE.BoxGeometry(3.4, 1, 3.4);
  // Reach the -3.2 m girder underside even at the center of a graded span.
  const capGeo = new THREE.BoxGeometry(spline.roadWidth * 0.66, theme === 'city' || theme === 'tunnel' ? 2.4 : 2.0, 4.0);
  const colInst = new THREE.InstancedMesh(colGeo, pierMat, pierList.length * 2);
  const capInst = new THREE.InstancedMesh(capGeo, pierMat, pierList.length);
  const dummy = new THREE.Object3D();

  pierList.forEach((p, idx) => {
    // Twin vertical concrete columns terminating strictly UNDER the banked underside of the viaduct deck
    const sides: [number, number][] = [
      [-colOffset, p.leftColTopY],
      [colOffset, p.rightColTopY],
    ];
    sides.forEach(([offset, topY], s) => {
      const colH = Math.max(1, topY - floorY);
      dummy.position
        .set(
          p.pos.x + p.right.x * offset - p.up.x * 4.35,
          floorY + colH * 0.5,
          p.pos.z + p.right.z * offset - p.up.z * 4.35
        );
      dummy.quaternion.copy(p.flatQuat);
      dummy.scale.set(1, colH, 1);
      dummy.updateMatrix();
      colInst.setMatrixAt(idx * 2 + s, dummy.matrix);
    });

    // Bank-aligned concrete T-cap crossbeam tucked cleanly beneath the 3.2m box-girder deck (-4.35m along road up!)
    dummy.position.copy(p.pos).addScaledVector(p.up, -4.35);
    dummy.quaternion.copy(p.bankQuat);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    capInst.setMatrixAt(idx, dummy.matrix);
  });

  return { columns: colInst, caps: capInst };
}
