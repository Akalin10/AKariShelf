import { existsSync, readdirSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const engineFlag = process.argv.includes('--chromium') ? '--chromium' : '--webkit';
const keepArtifacts = process.argv.includes('--keep-artifacts');

const selfContainedTests = [
  'tests/semantics-check.mjs',
  'tests/interaction-check.mjs',
  'tests/motion-check.mjs',
  'tests/overlay-check.mjs',
  'tests/translation-stability-check.mjs',
  'tests/viewport-gesture-check.mjs',
  'tests/navigation-turn-check.mjs',
  'tests/glossary-check.mjs',
  'tests/sustained-turn-check.mjs',
  'tests/curl-check.mjs',
  'tests/txt-import-check.mjs',
  'tests/formalization-check.mjs',
];

async function isServerUp() {
  try {
    const res = await fetch('http://127.0.0.1:5173/');
    return res.ok;
  } catch {
    return false;
  }
}

function runNode(script, args = []) {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(process.execPath, [script, ...args], {
      cwd: root,
      stdio: 'inherit',
      env: process.env,
    });
    child.on('exit', (code) => {
      if (code === 0) resolveRun();
      else rejectRun(new Error(`${script} exited with code ${code}`));
    });
  });
}

let serverProcess = null;
const alreadyRunning = await isServerUp();

if (!alreadyRunning) {
  const viteBin = join(root, 'node_modules/vite/bin/vite.js');
  serverProcess = spawn(process.execPath, [viteBin, '--host', '127.0.0.1', '--port', '5173', '--strictPort'], {
    cwd: root,
    stdio: 'ignore',
  });
  let ready = false;
  for (let i = 0; i < 60; i++) {
    if (await isServerUp()) {
      ready = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  if (!ready) {
    serverProcess.kill();
    throw new Error('Timed out waiting for Vite dev server on http://127.0.0.1:5173/');
  }
}

try {
  for (const script of selfContainedTests) {
    if (!existsSync(join(root, script))) {
      throw new Error(`Missing test file: ${script}`);
    }
    console.log(`\n=== Running ${script} ${engineFlag} ===`);
    await runNode(script, [engineFlag]);
  }
} finally {
  if (serverProcess) {
    serverProcess.kill();
  }
  if (!keepArtifacts) {
    const testsDir = join(root, 'tests');
    for (const file of readdirSync(testsDir)) {
      if (/\.(epub|png|webm)$/i.test(file) || /-results\.json$/i.test(file)) {
        rmSync(join(testsDir, file), { force: true });
      }
    }
  }
}

console.log(`\nAll ${selfContainedTests.length} self-contained test suites passed (${engineFlag.slice(2)}).`);
