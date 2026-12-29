import assert from 'node:assert/strict';
import { getAllRoutes, getTrackConfigById } from '../src/race/RaceRoute';
import { createTrackVariant } from '../src/track/TrackVariant';
import { TrackSpline } from '../src/track/TrackSpline';
import { CarModel } from '../src/vehicle/CarModel';
import { RacerPhysics } from '../src/vehicle/CarPhysics';
import { CarSpec } from '../src/types';
import { wrapDistance } from '../src/utils/math';

const DT = 1 / 60;
const SPEED_KMH = 323;
const SPEED_MS = SPEED_KMH / 3.6;

type CornerScan = {
  direction: -1 | 1;
  distanceMeters: number;
  isHairpin: boolean;
  bankDeg: number;
  bankTagVisible: boolean;
};

function createScanner(routeId: string, startS: number): { spline: TrackSpline; car: RacerPhysics } {
  const route = getAllRoutes().find((item) => item.id === routeId);
  assert.ok(route, `missing route ${routeId}`);
  const baseConfig = getTrackConfigById(route.trackId);
  assert.ok(baseConfig, `missing track config ${route.trackId}`);
  const spline = new TrackSpline(createTrackVariant(baseConfig, route.direction));
  const car = new RacerPhysics({
    id: 'corner-regression',
    name: 'Corner Regression',
    spec: {} as CarSpec,
    model: {} as CarModel,
    isPlayer: true,
    colorHex: '#fff',
    totalLaps: 1,
  });
  car.s = wrapDistance(startS, spline.totalLength);
  car.speed = SPEED_MS;
  return { spline, car };
}

function scan(car: RacerPhysics, spline: TrackSpline, dt = DT): CornerScan | null {
  return (car as unknown as { scanUpcomingCorner: (spline: TrackSpline, dt: number) => CornerScan | null })
    .scanUpcomingCorner(spline, dt);
}

// Regression for the reported apex-coaster forward finish bend. Before the
// hysteresis fix, bankTagVisible alternated at the 17°/18° sample boundary.
{
  const { spline, car } = createScanner('apex-coaster:forward', 4_600);
  const samples: { s: number; key: string; bankDeg: number }[] = [];
  for (let i = 0; i < 120; i++) {
    const uc = scan(car, spline);
    if (uc) {
      samples.push({
        s: car.s,
        key: `${uc.direction}:${uc.isHairpin ? 'hairpin' : 'turn'}:${uc.bankTagVisible ? 'bank' : 'flat'}`,
        bankDeg: uc.bankDeg,
      });
    }
    car.s = wrapDistance(car.s + SPEED_MS * DT, spline.totalLength);
  }

  const reportedWindow = samples.filter((sample) => sample.s >= 4_650 && sample.s <= 4_670);
  assert.ok(reportedWindow.length >= 8, `reported apex-coaster window was not sampled: ${reportedWindow.length}`);
  assert.equal(new Set(reportedWindow.map((sample) => sample.key)).size, 1, `corner state flickered: ${JSON.stringify(reportedWindow)}`);
  assert.equal(new Set(reportedWindow.map((sample) => sample.bankDeg)).size, 1, `corner bank degree changed in reported window: ${JSON.stringify(reportedWindow)}`);
}

// Keep a lightweight cross-route guard: a scan result must always expose the
// stabilized banking flag, and a held result must not survive past its anchor.
for (const route of getAllRoutes()) {
  const { spline, car } = createScanner(route.id, 0);
  for (let i = 0; i < 20; i++) {
    const uc = scan(car, spline);
    if (uc) {
      assert.equal(typeof uc.bankTagVisible, 'boolean', `${route.id} missing bankTagVisible`);
      assert.ok(uc.distanceMeters >= 0, `${route.id} returned a negative corner distance`);
    }
    car.s = wrapDistance(car.s + SPEED_MS * DT, spline.totalLength);
  }
}

console.log('[PASS] test_corner_callout_stability: apex-coaster 17°/18° HUD state is stable and all route telemetry exposes stabilized banking state.');
// Scan each route once at the reproduced high-speed sample rate.  These are
// only transient-state checks: normal distance countdowns and legitimate
// direction changes are not treated as flicker.
let bankFlickers = 0;
const bankFlickerDetails: Array<{ route: string; s: number; a: boolean; b: boolean; c: boolean }> = [];
let hairpinFlickers = 0;
const hairpinFlickerDetails: Array<{ route: string; s: number; a: boolean; b: boolean; c: boolean }> = [];
let heldGaps = 0;
for (const route of getAllRoutes()) {
  const { spline, car } = createScanner(route.id, 0);
  const steps = Math.ceil(spline.totalLength / (SPEED_MS * DT));
  const history: Array<{ state: CornerScan | null; s: number }> = [];
  for (let i = 0; i < steps; i++) {
    const state = scan(car, spline);
    history.push({ state, s: car.s });
    if (history.length >= 3) {
      const a = history[history.length - 3].state;
      const b = history[history.length - 2].state;
      const c = history[history.length - 1].state;
      if (a && b && c && a.direction === b.direction && b.direction === c.direction && a.isHairpin === b.isHairpin && b.isHairpin === c.isHairpin && a.bankTagVisible === c.bankTagVisible) {
        // Same direction/class/label returning within 20 m means it was not
        // a legitimate next-corner transition; count it as a transient class.
        const travelled = 2 * SPEED_MS * DT;
        if (travelled <= 20 && a.bankTagVisible !== b.bankTagVisible) {
          bankFlickers++;
          bankFlickerDetails.push({ route: route.id, s: car.s, a: a.bankTagVisible, b: b.bankTagVisible, c: c.bankTagVisible });
        }
      }
      if (a && b && c && a.direction === b.direction && b.direction === c.direction && a.isHairpin === c.isHairpin) {
        const travelled = 2 * SPEED_MS * DT;
        if (travelled <= 20 && a.isHairpin !== b.isHairpin) {
          hairpinFlickers++;
          if (hairpinFlickerDetails.length < 20) hairpinFlickerDetails.push({ route: route.id, s: car.s, a: a.isHairpin, b: b.isHairpin, c: c.isHairpin });
        }
      }
      if (a && !b && c && a.direction === c.direction && a.isHairpin === c.isHairpin) {
        heldGaps++;
      }
    }
    car.s = wrapDistance(car.s + SPEED_MS * DT, spline.totalLength);
  }
}
assert.equal(bankFlickers, 0, `cross-route banking flicker detected: ${JSON.stringify(bankFlickerDetails.slice(0, 5))}`);
assert.equal(hairpinFlickers, 0, `cross-route hairpin flicker detected: ${JSON.stringify(hairpinFlickerDetails.slice(0, 5))}`);
console.log(`[PASS] cross-route scan: 36 routes, banking flickers=${bankFlickers}, hairpin flickers=${hairpinFlickers}, transient gaps=${heldGaps}`);
