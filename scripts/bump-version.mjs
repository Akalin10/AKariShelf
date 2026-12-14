import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const version = args[0];

if (!version || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error('Usage: node scripts/bump-version.mjs <semver> [--build <number>]');
  process.exit(1);
}

const buildIndex = args.indexOf('--build');
const explicitBuild = buildIndex >= 0 ? Number(args[buildIndex + 1]) : undefined;
if (buildIndex >= 0 && (!Number.isInteger(explicitBuild) || explicitBuild! < 1)) {
  console.error('--build must be a positive integer');
  process.exit(1);
}

const pkgPath = join(root, 'package.json');
const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
pkg.version = version;
writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');

const pbxPath = join(root, 'ios/App/App.xcodeproj/project.pbxproj');
let pbx = readFileSync(pbxPath, 'utf8');
const marketing = version.split('-')[0];
const currentBuildMatch = pbx.match(/CURRENT_PROJECT_VERSION\s*=\s*(\d+);/);
const nextBuild = explicitBuild ?? ((currentBuildMatch ? Number(currentBuildMatch[1]) : 0) + 1);

pbx = pbx.replace(/MARKETING_VERSION\s*=\s*[^;]+;/g, `MARKETING_VERSION = ${marketing};`);
pbx = pbx.replace(/CURRENT_PROJECT_VERSION\s*=\s*\d+;/g, `CURRENT_PROJECT_VERSION = ${nextBuild};`);
writeFileSync(pbxPath, pbx);

console.log(`Updated version to ${version} (iOS MARKETING_VERSION=${marketing}, CURRENT_PROJECT_VERSION=${nextBuild}).`);
