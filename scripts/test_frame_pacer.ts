import assert from 'node:assert/strict';
import { FramePacer } from '../src/runtime/FramePacer';

function simulate(refreshHz: number, fpsCap: number, durationSec = 20): { maxFps: number; minFps: number } {
  const stepMs = 1000 / refreshHz;
  let maxFps = 0;
  let minFps = Infinity;

  // Sweep 50 initial phase offsets across one display refresh period
  for (let p = 0; p < 50; p++) {
    const startOffset = (p / 50) * stepMs;
    const pacer = new FramePacer(startOffset);
    let rendered = 0;
    const totalTicks = Math.floor(durationSec * refreshHz);
    for (let i = 1; i <= totalTicks; i++) {
      const now = startOffset + i * stepMs;
      if (pacer.shouldRender(now, fpsCap)) rendered++;
    }
    const fps = rendered / durationSec;
    if (fps > maxFps) maxFps = fps;
    if (fps < minFps) minFps = fps;
  }
  return { maxFps, minFps };
}

// 1. 120Hz @ 60 FPS cap (previously broke and ran at 119.95 FPS!)
const r120_60 = simulate(120, 60);
assert.ok(r120_60.maxFps <= 60.2 && r120_60.minFps >= 59.5, `120Hz@60 failed: ${JSON.stringify(r120_60)}`);

// 2. 90Hz @ 60 FPS cap (previously ran at 89.95 FPS!)
const r90_60 = simulate(90, 60);
assert.ok(r90_60.maxFps <= 60.2 && r90_60.minFps >= 59.0, `90Hz@60 failed: ${JSON.stringify(r90_60)}`);

// 3. 119.88Hz @ 60 FPS cap (previously all 100 phases overshot by >5% up to 77.95 FPS!)
const r11988_60 = simulate(119.88, 60);
assert.ok(r11988_60.maxFps <= 60.3 && r11988_60.minFps >= 59.4, `119.88Hz@60 failed: ${JSON.stringify(r11988_60)}`);

// 4. 60Hz @ 30 FPS cap (previously ran at 59.95 FPS!)
const r60_30 = simulate(60, 30);
assert.ok(r60_30.maxFps <= 30.2 && r60_30.minFps >= 29.5, `60Hz@30 failed: ${JSON.stringify(r60_30)}`);

// 5. 144Hz @ 60 FPS cap & Uncapped (0)
const r144_60 = simulate(144, 60);
assert.ok(r144_60.maxFps <= 60.3 && r144_60.minFps >= 59.0, `144Hz@60 failed: ${JSON.stringify(r144_60)}`);
const r120_uncapped = simulate(120, 0, 5);
assert.ok(r120_uncapped.minFps >= 119.5, `120Hz uncapped failed: ${JSON.stringify(r120_uncapped)}`);

// 6. Long background stall recovery (> 2.5x interval snaps anchor cleanly)
const stallPacer = new FramePacer(1000);
assert.equal(stallPacer.shouldRender(5000, 60), true);
assert.equal(stallPacer.getLastRenderAt(), 5000);
assert.equal(stallPacer.shouldRender(5008.33, 60), false);
assert.equal(stallPacer.shouldRender(5016.67, 60), true);

console.log('[PASS] test_frame_pacer: 60/90/119.88/120/144Hz pacing verified (0 runaway overshoot)');
