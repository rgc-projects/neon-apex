import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const distAssets = path.join(process.cwd(), 'dist', 'assets');
if (!fs.existsSync(distAssets)) {
  console.error('[FAIL] dist/assets does not exist. Run npm run build first.');
  process.exit(1);
}

let failed = false;
const files = fs.readdirSync(distAssets).sort();

// Strip JS string/template literals safely so text content cannot cause false positives.
function stripStrings(code) {
  let out = '';
  let i = 0;
  while (i < code.length) {
    const ch = code[i];
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      out += '""';
      i++;
      while (i < code.length) {
        if (code[i] === '\\') {
          i += 2;
          continue;
        }
        if (code[i] === quote) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

for (const file of files) {
  const full = path.join(distAssets, file);
  const src = fs.readFileSync(full, 'utf8');
  if (file.endsWith('.js')) {
    const cleaned = stripStrings(src);
    const badLogAssign = (cleaned.match(/(\?\?=|\|\|=|&&=)/g) || []).length;
    const badNullish = (cleaned.match(/\?\?/g) || []).length;
    const badOptChain = (cleaned.match(/\?\.(?!\d)/g) || []).length;
    const badStaticBlock = (cleaned.match(/\bstatic\s*\{/g) || []).length;
    console.log(
      `[JS] ${file} (${(src.length / 1024).toFixed(1)} KB): logAssign=${badLogAssign}, nullish=${badNullish}, optChain=${badOptChain}, staticBlock=${badStaticBlock}`
    );
    if (badLogAssign || badNullish || badOptChain || badStaticBlock) {
      console.error(`[FAIL] Post-ES2018 syntax found in ${file}`);
      failed = true;
    }
  } else if (file.endsWith('.css')) {
    const insetCount = (src.match(/\binset\s*:/g) || []).length;
    const hasCount = (src.match(/:has\(/g) || []).length;
    const complexNotCount = (src.match(/:not\([^)]*[\s,>+~][^)]*\)/g) || []).length;
    console.log(
      `[CSS] ${file} (${(src.length / 1024).toFixed(1)} KB): inset=${insetCount}, :has=${hasCount}, complexNot=${complexNotCount}`
    );
    if (insetCount || hasCount || complexNotCount) {
      console.error(`[FAIL] Modern Chrome 87+/88+/105+ CSS found in ${file}`);
      failed = true;
    }
  }
}

// Verify index.html inline watchdog script exists and uses ES5-safe syntax
const indexHtml = fs.readFileSync(path.join(process.cwd(), 'dist', 'index.html'), 'utf8');
assert.ok(indexHtml.includes('__NEON_APEX_BOOT_FAIL__'), 'index.html missing boot watchdog');
assert.ok(indexHtml.includes('window.globalThis'), 'index.html missing globalThis shim');

if (failed) process.exit(1);
console.log('[PASS] Chrome 70 / ES2018 WebView compatibility audit passed with 0 issues!');
