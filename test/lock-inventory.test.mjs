import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { scanProject, shouldFail } from '../src/scan.mjs';

function tempProject(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'license-lock-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [name, contents] of Object.entries(files)) {
    const target = path.join(root, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, contents);
  }
  return root;
}

test('pnpm follows importer and peer snapshots without reclassifying a dev-only installed package', t => {
  const root = tempProject(t, {
    'package.json': '{"dependencies":{"widget":"2.0.0"},"devDependencies":{"checker":"3.0.0"}}',
    'node_modules/tokens/package.json': '{"name":"tokens","version":"1.0.0","license":"GPL-3.0-only"}',
    'pnpm-lock.yaml': [
      "lockfileVersion: '9.0'", 'importers:', '  .:', '    dependencies:', '      widget: {specifier: 2.0.0, version: 2.0.0(host@1.0.0)}', '    devDependencies:', '      checker: {specifier: 3.0.0, version: 3.0.0}',
      '  packages/ui:', '    optionalDependencies:', "      '@demo/shared': {specifier: 1.0.0, version: 1.0.0}",
      'packages:', '  widget@2.0.0: {}', '  checker@3.0.0: {}', '  tokens@1.0.0: {}', "  '@demo/shared@1.0.0': {}",
      'snapshots:', '  widget@2.0.0(host@1.0.0):', "    dependencies: {'@demo/shared': 1.0.0}", '  checker@3.0.0:', '    dependencies: {tokens: 1.0.0}', '  tokens@1.0.0: {}', "  '@demo/shared@1.0.0': {}"
    ].join('\n')
  });
  const report = scanProject(root);
  assert.deepEqual(report.dependencies.map(item => [item.name, item.version, item.scope]), [['@demo/shared', '1.0.0', 'transitive'], ['widget', '2.0.0', 'runtime']]);
  assert.deepEqual(report.coverage.excluded.map(item => item.name).sort(), ['checker', 'tokens']);
  assert.equal(shouldFail(scanProject(root, { includeDev: true }), 'high'), true);
});

test('pnpm v6 includes unresolved packages and names the incomplete dependency graph', t => {
  const root = tempProject(t, { 'pnpm-lock.yaml': `lockfileVersion: '6.0'\ndependencies:\n  app: {specifier: 1.0.0, version: 1.0.0}\npackages:\n  /app@1.0.0:\n    dependencies: {missing: 1.0.0}\n  /tool@2.0.0:\n    dev: true\n` });
  const report = scanProject(root);
  assert.deepEqual(report.dependencies.map(item => item.name), ['app', 'tool']);
  assert.ok(report.coverage.warnings.some(item => item.includes('unresolved dependency reference')));
});

test('pnpm boot and application documents preserve named registry identities', t => {
  const root = tempProject(t, { 'pnpm-lock.yaml': [
    "lockfileVersion: '13.0'", 'importers:', '  .:', '    configDependencies:', '      helper: {specifier: 1.0.0, version: 1.0.0}',
    'packages:', '  helper@1.0.0: {}', 'snapshots:', '  helper@1.0.0: {}', '---',
    "lockfileVersion: '13.0'", 'importers:', '  .:', '    dependencies:', "      widget: {specifier: 2.0.0, version: 'internal:2.0.0'}",
    'packages:', '  widget@internal:2.0.0: {}', 'snapshots:', '  widget@internal:2.0.0: {}'
  ].join('\n') });
  const report = scanProject(root);
  const [widget] = report.dependencies;
  assert.equal(widget.scope, 'runtime');
  assert.equal(widget.version, '2.0.0');
  assert.ok(widget.artifact);
  assert.deepEqual(report.coverage.excluded.map(item => item.name), ['helper']);
});

test('Yarn Classic parses grouped descriptors and Berry retains a separate patch artifact', t => {
  const classic = tempProject(t, { 'yarn.lock': '# yarn lockfile v1\n\nwidget@^1.0.0, widget@^1.2.0:\n  version "1.2.3"\n  resolved "https://registry.yarnpkg.com/widget/-/widget-1.2.3.tgz#0000"\n  dependencies:\n    "@scope/real" "^2.0.0"\n\n"alias@npm:@scope/real@^2.0.0":\n  version "2.0.0"\n  resolved "https://registry.yarnpkg.com/@scope/real/-/real-2.0.0.tgz#0000"\n' });
  const berry = tempProject(t, { 'yarn.lock': `__metadata:\n  version: 8\n"app@workspace:.":\n  version: 0.0.0-use.local\n  resolution: "app@workspace:."\n"widget@npm:^1":\n  version: 1.2.3\n  resolution: "widget@npm:1.2.3"\n"widget@patch:widget@npm%3A1.2.3#builtin":\n  version: 1.2.3\n  resolution: "widget@patch:widget@npm%3A1.2.3#builtin"\n` });
  const locked = scanProject(classic).dependencies;
  assert.deepEqual(locked.map(item => [item.name, item.version, item.assessment.level]), [['@scope/real', '2.0.0', 'review'], ['widget', '1.2.3', 'review']]);
  const report = scanProject(berry);
  assert.deepEqual(report.dependencies.map(item => item.name), ['widget', 'widget']);
  assert.equal(report.dependencies.filter(item => item.artifact).length, 1);
  assert.ok(report.coverage.warnings.some(item => item.includes('scopes were not inferred')));
});

test('uv associates only matching local metadata and keeps alternate sources distinct', t => {
  const root = tempProject(t, {
    'uv.lock': `version = 1\nrevision = 3\n[[package]]\nname = "app"\nversion = "1.0.0"\nsource = { virtual = "." }\n[[package]]\nname = "widget"\nversion = "1.2.3"\nsource = { registry = "https://pypi.org/simple" }\n[[package]]\nname = "widget"\nversion = "1.2.3"\nsource = { registry = "https://example.invalid/simple" }\n[[package]]\nname = "other"\nversion = "2.0.0"\nsource = { registry = "https://pypi.org/simple" }\n`,
    '.venv/lib/widget.dist-info/METADATA': 'Name: widget\nVersion: 1.2.3\nLicense-Expression: MIT\n',
    '.venv/lib/other.dist-info/METADATA': 'Name: other\nVersion: 1.0.0\nLicense-Expression: MIT\n'
  });
  const report = scanProject(root);
  assert.deepEqual(report.dependencies.map(item => [item.name, item.version, item.license]), [['other', '2.0.0', 'UNKNOWN'], ['widget', '1.2.3', 'UNKNOWN'], ['widget', '1.2.3', 'MIT']]);
  assert.equal(report.dependencies[1].artifact, 'uv.lock#entry-2');
  assert.ok(report.coverage.warnings.some(item => item.includes('all locked environments')));
});

test('malformed supported lockfiles fail with their relative name', t => {
  const root = tempProject(t, { 'pnpm-lock.yaml': 'lockfileVersion: [\n' });
  assert.throws(() => scanProject(root), { message: 'Cannot parse pnpm-lock.yaml as a supported lockfile' });
  const conflicted = tempProject(t, { 'yarn.lock': '# yarn lockfile v1\nwidget@1:\n  version "1.0.0"\n<<<<<<< HEAD\n=======\n>>>>>>> branch\n' });
  assert.throws(() => scanProject(conflicted), { message: 'Cannot parse yarn.lock as a supported lockfile' });
});
