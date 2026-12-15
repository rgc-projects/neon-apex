import assert from 'node:assert/strict';
import { CAR_SPECS } from '../src/config/cars';
import { runHeadlessDyno } from '../src/dev/tabs/PhysicsDynoTab';

for (const spec of CAR_SPECS) {
  const { yaw, brake200Dist } = runHeadlessDyno(spec, spec.name, '#ffffff');
  console.log(`${spec.id}: yaw L/0/R ${yaw.map(n => n.toFixed(4)).join(' / ')} deg; braking ${brake200Dist.toFixed(2)} m`);
  assert.ok(Math.abs(yaw[1]) < 1e-8 && Math.abs(yaw[0] + yaw[2]) < 1e-8 && Math.abs(yaw[0]) > 0.1);
  assert.ok(brake200Dist > 0 && Number.isFinite(brake200Dist));
}
