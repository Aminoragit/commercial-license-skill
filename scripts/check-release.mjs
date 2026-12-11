import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const checkout = fileURLToPath(new URL('../', import.meta.url));
const npmCli = process.env.npm_execpath;
if (!npmCli) throw new Error('Run this check with npm run release:check');
const [outputDirectory] = process.argv.slice(2);

function npm(cwd, ...args) {
  return execFileSync(process.execPath, [npmCli, ...args], { cwd, encoding: 'utf8', timeout: 90_000, maxBuffer: 4 * 1024 * 1024 });
}

function json(root, file) {
  return JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
}

function digest(file, algorithm, encoding) {
  return createHash(algorithm).update(fs.readFileSync(file)).digest(encoding);
}

const temporaryParent = fs.realpathSync(os.tmpdir());
const scratch = fs.mkdtempSync(path.join(temporaryParent, 'license-release-'));
try {
  const expected = json(checkout, 'package.json');
  const packed = JSON.parse(npm(checkout, 'pack', '--json', '--ignore-scripts', '--pack-destination', scratch));
  const pack = Array.isArray(packed) ? packed[0] : packed[expected.name];
  assert.equal(pack.id, `${expected.name}@${expected.version}`);
  assert.equal(path.basename(pack.filename), pack.filename);
  assert.ok(pack.files.some(file => file.path === 'LICENSE'), 'The release must contain its own license text');
  const bundled = pack.files.filter(file => file.path.startsWith('node_modules/'));
  assert.equal(bundled.length, 0, 'Bundled package files require their own release inventory');

  const archive = path.join(scratch, pack.filename);
  const integrity = `sha512-${digest(archive, 'sha512', 'base64')}`;
  assert.equal(integrity, pack.integrity);
  const consumer = path.join(scratch, 'consumer');
  fs.mkdirSync(consumer);
  npm(consumer, 'install', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', archive);
  npm(consumer, 'ls', '--all', '--omit=dev', '--json');

  const releasePath = `node_modules/${expected.name}`;
  const manifest = json(consumer, `${releasePath}/package.json`);
  const installedLock = json(consumer, 'package-lock.json').packages;
  assert.deepEqual(manifest.dependencies, expected.dependencies);
  assert.deepEqual(manifest.bin, expected.bin);
  assert.equal(installedLock[releasePath].integrity, integrity);
  const checkoutLock = json(checkout, 'package-lock.json').packages;
  const identity = (location, entry) => JSON.stringify([entry.name ?? location.split('node_modules/').at(-1), entry.version, entry.integrity]);
  const checkoutRuntime = Object.entries(checkoutLock).flatMap(([location, entry]) => location && !entry.dev ? [identity(location, entry)] : []);
  const components = [];
  const installedRuntime = [];

  for (const [location, entry] of Object.entries(installedLock)) {
    if (!location || location === releasePath) continue;
    const packageManifest = json(consumer, `${location}/package.json`);
    assert.equal(packageManifest.version, entry.version);
    installedRuntime.push(identity(location, entry));
    const notices = fs.readdirSync(path.join(consumer, location), { withFileTypes: true }).flatMap(file => {
      if (!file.isFile() || !/^(?:licen[cs]e|copying|notice)(?:\..+)?$/i.test(file.name)) return [];
      const relative = `${location}/${file.name}`;
      const fullPath = path.join(consumer, relative);
      assert.ok(fs.statSync(fullPath).size > 0, `Empty license or notice file at ${relative}`);
      return [{ file: relative, sha256: digest(fullPath, 'sha256', 'hex') }];
    });
    assert.ok(notices.some(item => /\/(?:licen[cs]e|copying)(?:\..+)?$/i.test(item.file)), `Missing license text for ${packageManifest.name}`);
    components.push({ name: packageManifest.name, version: packageManifest.version, license: packageManifest.license, notices });
  }

  assert.deepEqual(installedRuntime.sort(), checkoutRuntime.sort(), 'The production install differs from the checkout lock');
  const scanArgs = ['scan', '.', '--format', 'json', '--fail-on', 'review', '--fail-on-coverage', '--no-snippets'];
  const [command, ...args] = process.platform === 'win32'
    ? ['cmd.exe', '/d', '/c', ['node_modules\\.bin\\commercial-license-skill.cmd', ...scanArgs].join(' ')]
    : [path.join(consumer, 'node_modules', '.bin', 'commercial-license-skill'), ...scanArgs];
  const report = JSON.parse(execFileSync(command, args, { cwd: consumer, encoding: 'utf8', timeout: 30_000 }));
  assert.equal(report.summary.allow, components.length + 1);
  if (outputDirectory) {
    fs.mkdirSync(outputDirectory, { recursive: true });
    fs.copyFileSync(archive, path.join(outputDirectory, pack.filename), fs.constants.COPYFILE_EXCL);
  }
  console.log(JSON.stringify({ archive: pack.filename, integrity, archiveFiles: pack.files.length, bundledDependencyFiles: bundled.length, components, assessment: report.summary }, null, 2));
} finally {
  const resolved = fs.realpathSync(scratch);
  if (path.dirname(resolved) === temporaryParent && path.basename(resolved).startsWith('license-release-')) fs.rmSync(resolved, { recursive: true, force: true });
}
