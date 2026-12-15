import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TrackSpline } from '../src/track/TrackSpline';
import { PROVING_GROUND_TRACK as cfg, PROVING_GROUND_ZONES as zones } from '../src/dev/ProvingGroundTrack';
import { PracticeTimers } from '../src/dev/PracticeTimers';
import { KIT_PRESETS, tunedSpec } from '../src/dev/PracticeTuning';
import { RacerPhysics } from '../src/vehicle/CarPhysics';
import type { CarModel } from '../src/vehicle/CarModel';
import { CAR_SPECS } from '../src/config/cars';

const spline = new TrackSpline(cfg);
const { samples, sampleCount: n, totalLength: length, halfWidth } = spline;
const ds = length / n;
const edge = (i: number, d: number) => samples[i].pos.clone().addScaledVector(samples[i].right, d);
const orientation = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) =>
  (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
let sep = Infinity, radius = Infinity, leftReverse = 0, rightReverse = 0, folds = 0, intersections = 0;
let floor = Infinity, cap = Infinity, column = Infinity;
const projections: number[] = [];
for (let i = 0; i < n; i++) {
  const k = (i + 1) % n;
  const a = samples[i], b = samples[k];
  for (let j = i + 1; j < n; j++) {
    const gap = Math.min(j - i, n - j + i);
    if (gap * ds > 180) sep = Math.min(sep, a.pos.distanceTo(samples[j].pos));
    if (gap < 2) continue;
    const c = samples[j].pos, d = samples[(j + 1) % n].pos;
    if (Math.max(a.pos.x,b.pos.x) < Math.min(c.x,d.x) || Math.min(a.pos.x,b.pos.x) > Math.max(c.x,d.x) ||
        Math.max(a.pos.z,b.pos.z) < Math.min(c.z,d.z) || Math.min(a.pos.z,b.pos.z) > Math.max(c.z,d.z)) continue;
    if (orientation(a.pos,b.pos,c) * orientation(a.pos,b.pos,d) <= 0 &&
        orientation(c,d,a.pos) * orientation(c,d,b.pos) <= 0) intersections++;
  }
  radius = Math.min(radius, 1 / Math.abs(a.curvature));
  const l = edge(i, -halfWidth), r = edge(i, halfWidth);
  const L = edge(k, -halfWidth), R = edge(k, halfWidth);
  const dl = L.clone().sub(l), dr = R.clone().sub(r);
  const pl = dl.dot(a.tangent), pr = dr.dot(a.tangent);
  if (pl <= 0) leftReverse++;
  if (pr <= 0) rightReverse++;
  projections.push(Math.min(pl, pr));
  if (a.right.clone().cross(dl).dot(a.up) <= 0) folds++;
  if (b.right.clone().cross(dr).dot(b.up) <= 0) folds++;
  // City ground and T-pier dimensions from SceneryBuilder, in road-normal space.
  floor = Math.min(floor, Math.min(l.y, r.y) - (-22));
  if (i % 32 === 0) {
    cap = Math.min(cap, 4.35 - 1);
    column = Math.min(column, 4.35 - 1.7 * Math.abs(a.flatRight.dot(a.up)));
  }
}
const start = zones[0].t * length;
const straight = samples.find(f => f.s >= start && Math.abs(f.curvature) > 1e-10)!.s - start - ds;
const exits = cfg.jumpRamps.map(ramp => {
  const runway = samples.filter(f => f.t >= ramp.tStart && f.s <= ramp.tEnd * length + 250);
  assert.ok(runway.length > 250 / ds && runway.every(f => Math.abs(f.curvature) < 1e-10 && !f.bank));
  return Math.min(...runway.map(f => projections[Math.round(f.t * n)]));
});
console.log('Proving ground', { n, length, sep, radius, straight, intersections, leftReverse, rightReverse, folds, exits, floor, cap, column });
assert.ok(sep >= 100 && radius > halfWidth * 1.6 && straight >= 1100);
assert.equal(intersections + folds + leftReverse + rightReverse, 0);
assert.ok(floor > 5 && cap >= 3.3 && column >= 3.3);
assert.equal(exits.length, 2);
assert.ok(exits.every(p => p > 0));
assert.ok(samples.filter(f => f.t > 0.21 && f.t < 0.29).every(f => Math.abs(1 / f.curvature - 350) < 10));

const near = (a: number | null, b: number) => assert.ok(a !== null && Math.abs(a - b) < 1e-8, String(a));
const tm = new PracticeTimers();
tm.step(1, 5, 80, 110, false);
assert.equal(tm.state, 'idle');
assert.equal(tm.t100, null);
tm.step(1, 10, 110, 0.5, false);
assert.equal(tm.state, 'idle');
tm.step(1, 0, 0.5, 0, false);
assert.equal(tm.state, 'armed');
tm.step(0, 100, 0, 110, false);
assert.equal(tm.state, 'armed');
tm.step(1, 100, 0, 125, false);
tm.step(2, 400, 125, 325, false);
near(tm.t100, 0.796);
near(tm.t200, 1.746);
near(tm.t300, 2.746);
near(tm.t400m, 2.498);
near(tm.trap400Kmh, 275.2);
assert.equal(tm.state, 'done');
for (const [peak, held, continuous] of [[101, true, true], [102, false, true], [110, true, false]] as const) {
  const invalid = new PracticeTimers();
  invalid.step(1, 20, peak, 90, held);
  invalid.step(1, 10, 90, 30, continuous);
  invalid.step(1, 3, 30, 0, true);
  assert.equal(invalid.brakeDist100, null);
}
const valid = new PracticeTimers();
valid.step(1, 10, 102, 98, true);
valid.step(1, 40, 98, 1, true);
valid.step(1, 1, 1, 0, true);
near(valid.brakeDist100, 45.5);
for (const car of CAR_SPECS) {
  const mul = { ...KIT_PRESETS.grip, driftChargeMul: 1.015, nitroCapMul: 0.935 };
  const spec = tunedSpec(car, mul);
  assert.equal(spec.id, car.id);
  near(spec.cruiseMaxSpeed!, car.maxSpeed * 0.975);
  near(spec.driftChargeRate, car.driftChargeRate * 1.015);
  near(spec.nitroCapacity, car.nitroCapacity * 0.935);
}

// Exercise the actual player physics at 60 Hz. Only the visual shell is stubbed.
function lap(mode: 'GRIP_ONLY' | 'DRIFT' | 'BRAKE_TAP' | 'DRIFT_NITRO') {
  const spec = CAR_SPECS[0];
  const racer = new RacerPhysics({ id: 'test', name: mode, spec, isPlayer: true, colorHex: spec.neonHex,
    totalLaps: 1, model: { root: new THREE.Group(), updateVisuals() {} } as unknown as CarModel });
  racer.placeAtDistance(spline, 0);
  let hits = 0, boosts = 0, jumps = 0, landings = 0, landingOffset = 0;
  const events = {
    onWallHit() { hits++; }, onDriftBoost() { boosts++; }, onJumpLaunch() { jumps++; },
    onLanding() { landings++; landingOffset = Math.max(landingOffset, Math.abs(racer.d)); },
  };
  for (let i = 0; !racer.finished && i < 60 * 200; i++) {
    const k = spline.getFrameAtDistance(racer.s + 10).curvature;
    const bend = Math.abs(k) > 0.0045;
    const drift = mode !== 'GRIP_ONLY' && bend;
    const tap = mode === 'BRAKE_TAP' && drift && !racer.isDrifting;
    // Lift before a bend when the required yaw rate exceeds grip steering authority.
    const upcoming = Math.max(Math.abs(spline.getFrameAtDistance(racer.s + 60).curvature),
      Math.abs(spline.getFrameAtDistance(racer.s + 120).curvature));
    const lift = mode === 'GRIP_ONLY' && Math.max(Math.abs(k), upcoming) * racer.speed > 0.55;
    const grip = (racer.speed * k - 0.04 * racer.d - 4 * racer.yawOffset) / 0.88;
    const steer = tap ? Math.sign(k) : drift || racer.isDrifting
      ? Math.sign(k) * 0.22 - 0.045 * racer.d - 1.8 * racer.yawOffset : grip;
    racer.step(1 / 60, {
      throttle: !lift, left: false, right: false, brake: tap, drift: drift && mode !== 'BRAKE_TAP',
      steerAxis: THREE.MathUtils.clamp(steer, -1, 1), nitro: mode === 'DRIFT_NITRO' && !bend,
    }, spline, 1, events);
  }
  console.log(mode, { seconds: racer.raceTime, hits, boosts, jumps, landings, landingOffset });
  assert.ok(racer.finished);
  return { time: racer.raceTime, hits, boosts, jumps, landings, landingOffset };
}
const grip = lap('GRIP_ONLY');
const drift = lap('DRIFT');
const tap = lap('BRAKE_TAP');
const nitro = lap('DRIFT_NITRO');
assert.ok(drift.time < grip.time && drift.hits <= 3 && tap.hits <= 1);
assert.equal(grip.boosts, 0);
for (const run of [drift, tap, nitro]) assert.ok(run.boosts >= 3);
for (const run of [grip, drift, tap, nitro]) {
  assert.equal(run.jumps, 2);
  assert.equal(run.landings, 2);
  assert.ok(run.landingOffset < halfWidth / 2);
}
console.log('[PASS] practice geometry, timing and car-relative tuning');
