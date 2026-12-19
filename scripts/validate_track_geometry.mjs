import assert from 'node:assert/strict';
import { createServer } from 'vite';
import * as THREE from 'three';

// Match TrackBuilder's two asphalt triangles per interval, including the closing seam.
// The coaster also reserves a 3.3 m envelope measured along each road normal.
function roadSections(spline, depth) {
  const { samples, halfWidth } = spline;
  const edges = samples.map(f => {
    const left = f.pos.clone().addScaledVector(f.right, -halfWidth);
    const right = f.pos.clone().addScaledVector(f.right, halfWidth);
    return depth ? [left, right, right.clone().addScaledVector(f.up, -depth), left.clone().addScaledVector(f.up, -depth)]
      : [left, right];
  });
  return edges.map((row, i) => {
    const next = edges[(i + 1) % edges.length];
    const triangles = [];
    const quad = (a, b, c, d) => {
      triangles.push(new THREE.Triangle(a, b, c), new THREE.Triangle(b, d, c));
    };
    quad(row[0], row[1], next[0], next[1]);
    if (depth) {
      quad(row[3], row[2], next[3], next[2]); // Same diagonal as the asphalt.
      quad(row[0], row[3], next[0], next[3]);
      quad(row[1], row[2], next[1], next[2]);
      quad(row[0], row[1], row[3], row[2]); // Cross section, also catches buried caps.
    }
    return { s: samples[i].s, bounds: new THREE.Box3().setFromPoints([...row, ...next]), triangles };
  });
}

// Broad phase in world space, then triangle/box SAT in each actual instance's local frame.
// Tight for box beams, deliberately conservative for tubes/rings. Check the entire member,
// not just its endpoints, against every deck (including non-neighbouring sections).
function checkInstances(mesh, sections, label) {
  const matrix = new THREE.Matrix4();
  const worldBounds = new THREE.Box3();
  const local = new THREE.Triangle();
  mesh.geometry.computeBoundingBox();
  const bounds = mesh.geometry.boundingBox;
  assert.ok(mesh.count > 0, `${label}: no instances`);
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, matrix);
    assert.ok(Math.abs(matrix.determinant()) > 1e-8, `${label}[${i}]: invalid transform`);
    worldBounds.copy(bounds).applyMatrix4(matrix);
    matrix.invert();
    for (const section of sections) {
      if (!section.bounds.intersectsBox(worldBounds)) continue;
      for (const tri of section.triangles) {
        local.a.copy(tri.a).applyMatrix4(matrix);
        local.b.copy(tri.b).applyMatrix4(matrix);
        local.c.copy(tri.c).applyMatrix4(matrix);
        assert.ok(!bounds.intersectsTriangle(local), `${label}[${i}] enters road envelope at ${section.s.toFixed(1)} m`);
      }
    }
  }
}

const server = await createServer({
  configFile: false, server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true }, appType: 'custom',
});
const material = new THREE.MeshBasicMaterial();
try {
  const { TrackSpline } = await server.ssrLoadModule('/src/track/TrackSpline.ts');
  const { getAllRoutes, getTrackConfigById } = await server.ssrLoadModule('/src/race/RaceRoute.ts');
  const { createTrackVariant } = await server.ssrLoadModule('/src/track/TrackVariant.ts');
  const { createCoasterSupports } = await server.ssrLoadModule('/src/track/CoasterSupports.ts');
  const { createViaductSupports, GROUND_Y } = await server.ssrLoadModule('/src/track/ViaductSupports.ts');
  const routes = getAllRoutes();
  const checked = new Set();
  let instances = 0;
  for (const { trackId, direction } of routes) {
    const key = `${trackId}:${direction}`;
    if (checked.has(key)) continue; // Sectors and license runs reuse the parent geometry.
    checked.add(key);
    const config = createTrackVariant(getTrackConfigById(trackId), direction);
    if (config.theme === 'tunnel') continue; // No viaduct or coaster supports.
    const spline = new TrackSpline(config);
    const coaster = config.theme === 'coaster';
    const supports = coaster
      ? createCoasterSupports(spline, GROUND_Y.coaster, material, material, material, material)
      : createViaductSupports(spline, () => material);
    assert.ok(supports, `${key}: missing bridge supports`);
    const sections = roadSections(spline, coaster ? 3.3 : 0);
    for (const [kind, mesh] of Object.entries(supports)) {
      checkInstances(mesh, sections, `${key} ${kind}`);
      instances += mesh.count;
      mesh.dispose();
    }
    for (const geometry of new Set(Object.values(supports).map(mesh => mesh.geometry))) geometry.dispose();
    if (coaster) console.log(`[PASS] ${key}: ${supports.caps.count} caps, ${supports.struts.count} struts, 3.3 m envelope`);
  }
  assert.ok(checked.has('apex-coaster:forward') && checked.has('apex-coaster:reverse'));
  console.log(`[PASS] ${routes.length} routes / ${checked.size} layouts, ${instances} support instances, 0 road intersections`);
} finally {
  material.dispose();
  await server.close();
}
