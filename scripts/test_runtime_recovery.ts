import assert from 'node:assert/strict';
import { RuntimeRecovery } from '../src/runtime/RuntimeRecovery';
import { FrameDiagnostics } from '../src/runtime/FrameDiagnostics';

const rec = new RuntimeRecovery();

// 1. Optional subsystem faults are strictly independent (HUD faults never disable TouchControls!)
assert.equal(rec.isSubsystemAllowed('hud'), true);
assert.equal(rec.isSubsystemAllowed('touch'), true);
rec.recordOptionalFault('hud', 1000);
rec.recordOptionalFault('hud', 2000);
rec.recordOptionalFault('hud', 3000);
assert.equal(rec.isSubsystemAllowed('hud'), false);
assert.equal(rec.isSubsystemAllowed('touch'), true, 'HUD isolation must not disable touch visuals');
assert.equal(rec.isSubsystemAllowed('audio'), true);
rec.resetOptionalFaults();
assert.equal(rec.isSubsystemAllowed('hud'), true);

// 2. Core JS loop errors escalate to safe-pause (NOT WebGL Context Lost!)
assert.equal(rec.recordCoreLoopError(1000).action, 'continue');
assert.equal(rec.recordCoreLoopError(1016).action, 'continue');
const third = rec.recordCoreLoopError(1032);
assert.equal(third.action, 'safe-pause');
assert.equal(rec.isContextLost, false, 'Core JS error must NEVER mark WebGL context lost');
// After escalation streak resets so resuming gives a clean slate
assert.equal(rec.coreErrorStreak, 0);

// 3. Real WebGL context lost -> restore mutex allows precompileScene AFTER contextLost=false
//    while still gating the main rAF loop via `recovering === true`!
rec.onWebGLContextLost();
assert.equal(rec.isContextLost, true);
assert.equal(rec.shouldPauseRenderLoop, true);

rec.beginWebGLRestore();
assert.equal(rec.isRecovering, true);
assert.equal(rec.shouldPauseRenderLoop, true);

rec.markContextReadyForPrecompile();
assert.equal(rec.isContextLost, false, 'contextLost must be cleared BEFORE precompileScene()');
assert.equal(rec.shouldPauseRenderLoop, true, 'main rAF loop must remain gated during precompile');

rec.finishWebGLRestore();
assert.equal(rec.isContextLost, false);
assert.equal(rec.isRecovering, false);
assert.equal(rec.shouldPauseRenderLoop, false);

// 4. FrameDiagnostics ring buffer & summary format
const diag = new FrameDiagnostics();
diag.setEnvironment({
  version: '2.5.8',
  renderer: 'Mali-G57 MC2',
  webviewMajor: '83',
  canvasW: 1600,
  canvasH: 1000,
  dpr: 1.25,
  samples: 0,
  preset: 'low',
  entryCompat: true,
});
diag.setSessionContext('isle-of-man', 'isle-of-man:forward', 'apex-v12');
for (let i = 0; i < 350; i++) {
  diag.recordSample({
    nowMs: i * 100,
    frameDeltaMs: 16.6,
    cpuWorkMs: 4.2,
    drawCalls: 140,
    triangles: 450000,
    geometries: 80,
    textures: 24,
    programs: 18,
    hapticsSent: 3,
    hapticsDropped: 12,
    nitroSuppressed: 60,
    audioState: 2,
    stateCode: 2,
    raceSec: i * 0.1,
  });
}
assert.equal(diag.getSampleCount(), 300, 'Ring buffer must cap cleanly at 300 samples');
const txt = diag.buildSummaryText();
assert.ok(txt.includes('Mali-G57 MC2') && txt.includes('nitroSuppressed=60') && txt.includes('dropped=12'));

console.log('[PASS] test_runtime_recovery: 4-state recovery, restore precompile mutex & ring-buffer diagnostics verified');
