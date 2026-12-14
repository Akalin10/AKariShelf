import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const failures = [];

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === 'dist' || entry === '.git') continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx|js|mjs|css|html|swift|plist)$/i.test(entry)) out.push(full);
  }
  return out;
}

const secretPatterns = [
  { name: 'OpenAI-like API key', re: /\bsk-[A-Za-z0-9_-]{20,}\b/ },
  { name: 'GitHub PAT', re: /\b(?:ghp|gho|ghu|github_pat)_[A-Za-z0-9_]{20,}\b/ },
  { name: 'Private key block', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { name: 'Hardcoded user home path', re: /(?:C:\\Users\\|\/Users\/)[A-Za-z0-9._-]+/ },
  { name: 'Apple Team ID', re: /\bDEVELOPMENT_TEAM\s*=\s*[A-Z0-9]{6,}/ },
];

for (const dir of ['src', 'scripts', 'tests']) {
  const target = join(root, dir);
  for (const file of walk(target)) {
    const rel = relative(root, file).replaceAll('\\', '/');
    const content = readFileSync(file, 'utf8');
    if (dir === 'src') {
      if (/\bconsole\.log\s*\(/.test(content)) failures.push(`${rel}: contains console.log()`);
      if (/\bdebugger\b/.test(content)) failures.push(`${rel}: contains debugger statement`);
    }
    if (rel === 'scripts/lint.mjs' || rel === 'scripts/export-public.mjs') continue;
    for (const { name, re } of secretPatterns) {
      if (re.test(content)) failures.push(`${rel}: matched forbidden pattern (${name})`);
    }
  }
}

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const semverMatch = String(pkg.version).match(/^(\d+\.\d+\.\d+)(?:-[0-9A-Za-z.-]+)?$/);
if (!semverMatch) {
  failures.push(`package.json: invalid SemVer version "${pkg.version}"`);
} else {
  const pbx = readFileSync(join(root, 'ios/App/App.xcodeproj/project.pbxproj'), 'utf8');
  const expectedMarketing = semverMatch[1].replace(/\.0$/, '');
  const versions = [...pbx.matchAll(/MARKETING_VERSION\s*=\s*([^;]+);/g)].map((m) => m[1].trim());
  if (versions.length === 0 || versions.some((v) => v !== semverMatch[1] && v !== expectedMarketing)) {
    failures.push(`project.pbxproj MARKETING_VERSION (${versions.join(', ')}) does not match package.json (${semverMatch[1]})`);
  }
}

if (failures.length > 0) {
  console.error('Lint failed:');
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}

console.log(`Lint passed (SemVer ${pkg.version}, zero secrets or debug leftovers).`);
