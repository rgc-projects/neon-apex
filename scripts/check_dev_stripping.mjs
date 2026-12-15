import fs from 'node:fs';
import path from 'node:path';

const distDir = path.resolve(process.cwd(), 'dist');
if (!fs.existsSync(distDir)) {
  console.error('[FAIL] dist/ directory not found. Run build first.');
  process.exit(1);
}

const FORBIDDEN_PATTERNS = [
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

walk(distDir);

if (violations.length > 0) {
  console.error('[FAIL] DEV Lab leakage detected in production dist/:');
  for (const v of violations) {
    console.error(`  - ${v.file} matched "${v.pat}"`);
  }
  process.exit(1);
}

const totalMiB = (totalBytes / (1024 * 1024)).toFixed(2);
const jsCssKiB = (jsCssBytes / 1024).toFixed(1);
console.log(`[PASS] Zero DEV Lab leakage verified across dist/ (total ${totalMiB} MiB, text assets ${jsCssKiB} KiB)`);
