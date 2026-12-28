import assert from 'node:assert/strict';
import { RaceFeedbackBus } from '../src/runtime/RaceFeedbackBus';

const bus = new RaceFeedbackBus();
let fired = 0;
let lastSuper = false;
const handler = {
  onConfirmedNitroStart(isSuper: boolean) {
    fired++;
    lastSuper = isSuper;
  },
};

// 1. Simulate 60 consecutive frames of simultaneous hard brake + nitro hold:
//    CarPhysics fires onNitroStart() mid-step, then clears isNitroActive due to hardBraking.
for (let i = 0; i < 60; i++) {
  bus.beginFrame();
  bus.queueNitroStart(false);
  const emitted = bus.flush(false, false, handler);
  assert.equal(emitted, false);
}
assert.equal(fired, 0, 'Hard-brake cancelled nitro must emit 0 feedback storms');
assert.equal(bus.getStats().suppressed, 60);

// 2. Normal nitro activation (isNitroActive remains true after step):
bus.beginFrame();
bus.queueNitroStart(false);
assert.equal(bus.flush(true, false, handler), true);
assert.equal(fired, 1);
assert.equal(lastSuper, false);

// 3. Super nitro activation preserves super flag:
bus.beginFrame();
bus.queueNitroStart(true);
assert.equal(bus.flush(true, true, handler), true);
assert.equal(fired, 2);
assert.equal(lastSuper, true);

// 4. Subsequent frame with no onNitroStart does not re-fire:
bus.beginFrame();
assert.equal(bus.flush(true, true, handler), false);
assert.equal(fired, 2);

console.log('[PASS] test_nitro_feedback: 60-frame brake+nitro storm suppressed to 0; normal/super nitro 100% preserved');
