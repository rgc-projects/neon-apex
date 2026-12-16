import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';

const distDir = path.resolve(process.cwd(), 'dist');

const FORBIDDEN_PATTERNS = [
  '__NEON_APEX_MOCK_TAP__',
  '__NEON_APEX_MOCK_ADS__',
  '__NEON_APEX_DEV_LAB_SENTINEL__',
  'mountDevApexLab',
  'DevApexLab',
  'dev-apex-lab-panel',
  'dev-apex-lab-pill',
  'dev-apex-live-hud',
  '__devlab_socket_gizmos__',
  '__devlab_studio_cyclorama__',
  '__devlab_bbox_overlay__',
  'VehicleLabTab',
  'PhysicsDynoTab',
  'SocketMemoryTab',
  'VfxAudioStudioTab',
  'SceneLightTab',
  'StudioStage',
  'devlab-open',
  'devlab-driving',
  'getMasterAnalyser', 'setMenuFovOverride', 'getMenuFov', 'menuFovOverride',
  'getMountProfile', 'getWheelMounts', 'getSpoilerSlot', 'getSpoilerId',
  'monitorBus', 'studioFov', 'captureOrbit', 'restoreOrbit', '.inspection', 'setPhases',
  'labFrame', 'previewGraphics', 'testSpec', 'poseRevision', 'cruiseMaxSpeed', 'dlab-',
  'LabSessionSnapshot', 'ComparisonBar', 'RenderInspection', 'WireframePreview',
  'auditMounts', '__dev_dyno_flat__', 'launchLiveTestDrive', 'devlabTimescale',
  'lab-test', 'src/dev/', 'wheelMounts', 'studioTarget', 'studioLocked',
  'ProvingGround', '__dev_apex_proving_ground__', 'CommandPalette', 'HotspotOverlay',
  'LivePracticeHUD', 'freePracticeActive', 'customPracticeCfg', 'practiceTimeScale',
  'launchFreePractice', 'hotSwapPracticeCar', 'teleportPlayerToT',
  'PracticeTimers', 'PracticeTuning', 'tunedSpec', 'driftChargeMul', 'nitroCapMul',
  'applyLivePracticeLoadout', 'applyLivePracticeSpec', 'practiceLastInput', 'practiceStartT', 'practiceDraft', 'trialSetup',
];

let totalBytes = 0;
let jsCssBytes = 0;
const violations = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
      continue;
    }
    const stat = fs.statSync(full);
    totalBytes += stat.size;
    if (/\.(js|mjs|css|html|map)$/i.test(entry.name)) {
      jsCssBytes += stat.size;
      const content = fs.readFileSync(full, 'utf8');
      for (const pat of FORBIDDEN_PATTERNS) {
        if (content.includes(pat)) {
          violations.push({ file: path.relative(distDir, full), pat });
        }
      }
    }
  }
}

const manifest = path.join(tmpdir(), `neon-apex-${process.pid}.json`);
try {
  for (const target of ['taptap', 'android', 'web']) {
    totalBytes = jsCssBytes = 0;
    const result = spawnSync(process.execPath, ['node_modules/@rgc/game-kit/dist/cli/index.js', 'build', '--target', target], {
      env: { ...process.env, APEX_AUDIT_FILE: manifest }, stdio: 'inherit',
    });
    assert.equal(result.status, 0, `${target} build failed`);
    const graph = JSON.parse(fs.readFileSync(manifest, 'utf8'));
    assert.equal(graph.target, target);
    const modules = graph.chunks.flatMap(c => c.modules);
    assert.ok(modules.some(id => id.endsWith('/src/game/GameEngine.ts')), 'missing production graph');
    assert.deepEqual(modules.filter(id => /\/src\/dev\//i.test(id)), []);
    assert.ok(!modules.some(id => id.endsWith('/src/ui/GarageUI.ts')), 'garage must stay DEV-only');
    const entry = graph.chunks.find(c => c.entry && c.modules.some(id => id.endsWith('/src/main.ts')));
    assert.ok(entry, 'missing game entry');
    for (const chunk of graph.chunks) {
      const data = fs.readFileSync(path.join(distDir, chunk.file));
      assert.equal(createHash('sha256').update(data).digest('hex'), chunk.hash, chunk.file);
    }
    walk(distDir);
    assert.ok(totalBytes <= 8_300_000, target + ' exceeds 8.30 MB');
    assert.ok(!fs.readFileSync(path.join(distDir, 'index.html'), 'utf8').includes('btn-open-garage'));
    assert.deepEqual(violations, []);
    const main = fs.statSync(path.join(distDir, entry.file)).size;
    console.log(`[PASS] ${target}: ${modules.length} modules, 0 src/dev, 0 lab symbols; ${entry.file} ${main} B, dist ${totalBytes} B, text ${jsCssBytes} B`);
  }
} finally {
  if (fs.existsSync(manifest)) fs.unlinkSync(manifest);
}
