import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { scanProject, shouldFail } from '../src/scan.mjs';

function project(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'license-inventory-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [name, data] of Object.entries(files)) {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data));
  }
  return root;
}

test('lock resolution preserves direct scope and excludes dev transitives by default', t => {
  const root = project(t, {
    'package.json': { dependencies: { widget: '^1.0.0' }, devDependencies: { tester: '^2.0.0' } },
    'package-lock.json': { lockfileVersion: 3, packages: { '': {}, 'node_modules/widget': { version: '1.2.0', license: 'MIT' }, 'node_modules/tester': { version: '2.0.0', license: 'GPL-3.0-only', dev: true } } }
  });
  const report = scanProject(root);
  assert.equal(report.summary.total, 1);
  assert.equal(report.dependencies[0].version, '1.2.0');
  assert.equal(report.dependencies[0].scope, 'runtime');
  assert.equal(scanProject(root, { includeDev: true }).summary.total, 2);
});

test('conflicting installed and locked declarations cannot become allow', t => {
  const root = project(t, {
    'package.json': { dependencies: { widget: '1.0.0' } },
    'node_modules/widget/package.json': { name: 'widget', version: '1.0.0', license: 'MIT' },
    'package-lock.json': { packages: { 'node_modules/widget': { version: '1.0.0', license: 'GPL-3.0-only' } } },
    'node_modules/widget/examples/package.json': { name: 'not-installed', version: '1.0.0', license: 'MIT' }
  });
  const report = scanProject(root);
  assert.equal(report.summary.total, 1);
  assert.equal(report.dependencies[0].licenseConflict, true);
  assert.notEqual(report.dependencies[0].assessment.level, 'allow');
  assert.equal(shouldFail(report, 'high'), true);
  assert.equal(report.dependencies[0].licenseDeclarations.some(item => item.license === 'GPL-3.0-only'), true);
  assert.equal(report.dependencies[0].licenseDeclarations.find(item => item.license === 'GPL-3.0-only').source, 'package-lock.json');
});

test('a different installed version cannot provide the locked artifact license', t => {
  const root = project(t, {
    'package.json': { dependencies: { widget: '^1.0.0' } },
    'package-lock.json': { packages: { 'node_modules/widget': { version: '1.0.0' } } },
    'node_modules/widget/package.json': { name: 'widget', version: '2.0.0', license: 'MIT' }
  });
  const dependencies = scanProject(root).dependencies;
  assert.equal(dependencies.find(item => item.version === '1.0.0').assessment.level, 'review');
  assert.equal(dependencies.find(item => item.version === '1.0.0').license, 'UNKNOWN');
  assert.equal(dependencies.find(item => item.version === '2.0.0').assessment.level, 'allow');
});

test('same-version npm artifacts are isolated by source and integrity', t => {
  const remote = (name, integrity, registry = 'registry.npmjs.org') => ({ version: '1.0.0', resolved: `https://${registry}/${name}.tgz`, integrity });
  const pkg = name => ({ name, version: '1.0.0', license: 'MIT' });
  const root = project(t, {
    'package.json': { dependencies: { digest: '1.0.0', source: '1.0.0', matched: '1.0.0', unproven: '1.0.0' } },
    'npm-shrinkwrap.json': { lockfileVersion: 3, packages: {
      'node_modules/digest': remote('digest', 'sha512-locked'),
      'node_modules/source': remote('source', 'sha512-locked'),
      'node_modules/matched': remote('matched', 'sha512-locked'),
      'node_modules/unproven': remote('unproven', 'sha512-locked')
    } },
    'node_modules/digest/package.json': pkg('digest'),
    'node_modules/source/package.json': pkg('source'),
    'node_modules/matched/package.json': pkg('matched'),
    'node_modules/unproven/package.json': pkg('unproven'),
    'node_modules/.package-lock.json': { lockfileVersion: 3, packages: {
      'node_modules/digest': remote('digest', 'sha512-different'),
      'node_modules/source': remote('source', 'sha512-locked', 'private.example.invalid'),
      'node_modules/matched': remote('matched', 'sha512-locked')
    } }
  });
  const report = scanProject(root);
  assert.equal(shouldFail(report, 'review'), true);
  assert.equal(report.dependencies.length, 7);
  for (const name of ['digest', 'source', 'unproven']) {
    const [locked, installed] = report.dependencies.filter(item => item.name === name);
    assert.equal(locked.artifact, `npm-shrinkwrap.json#node_modules/${name}`);
    assert.equal(locked.assessment.level, 'review');
    assert.deepEqual(locked.licenseDeclarations, [{ source: 'npm-shrinkwrap.json', license: 'UNKNOWN' }]);
    assert.equal(installed.artifact, `node_modules/${name}/package.json`);
    assert.equal(installed.assessment.level, 'allow');
  }
  const matched = report.dependencies.find(item => item.name === 'matched');
  assert.equal(matched.artifact, undefined);
  assert.equal(matched.assessment.level, 'allow');
  assert.doesNotMatch(JSON.stringify(report), /private\.example\.invalid/);
});

test('a locked license cannot be borrowed by a different installed version', t => {
  const root = project(t, {
    'package.json': { dependencies: { widget: '^2.0.0' } },
    'package-lock.json': { lockfileVersion: 3, packages: { 'node_modules/widget': { version: '2.0.0', license: 'MIT' } } },
    'node_modules/widget/package.json': { name: 'widget', version: '1.0.0' }
  });

  const report = scanProject(root);
  const installed = report.dependencies.find(item => item.version === '1.0.0');
  const locked = report.dependencies.find(item => item.version === '2.0.0');
  assert.equal(installed.license, 'UNKNOWN');
  assert.equal(installed.assessment.level, 'review');
  assert.equal(locked.assessment.level, 'allow');
  assert.deepEqual(locked.licenseDeclarations, [{ license: 'MIT', source: 'package-lock.json' }]);
  assert.equal(shouldFail(report, 'review'), true);
});

test('npm shrinkwrap takes precedence and is named as license evidence', t => {
  const root = project(t, {
    'package.json': { dependencies: { widget: '^2.0.0' } },
    'package-lock.json': { lockfileVersion: 3, packages: { 'node_modules/widget': { version: '2.0.0', license: 'MIT' } } },
    'npm-shrinkwrap.json': { lockfileVersion: 3, packages: { 'node_modules/widget': { version: '2.1.0', license: 'GPL-3.0-only' } } }
  });

  const report = scanProject(root);
  assert.equal(report.summary.total, 1);
  assert.equal(report.dependencies[0].version, '2.1.0');
  assert.equal(report.dependencies[0].scope, 'runtime');
  assert.deepEqual(report.dependencies[0].licenseDeclarations, [{ license: 'GPL-3.0-only', source: 'npm-shrinkwrap.json' }]);
  assert.equal(shouldFail(report, 'high'), true);
  fs.writeFileSync(path.join(root, 'npm-shrinkwrap.json'), '{invalid');
  assert.throws(() => scanProject(root), /Cannot read JSON .*npm-shrinkwrap\.json/);
});

test('lock-only npm scans retain restrictive declarations and scope installed versions independently', t => {
  const root = project(t, {
    'npm-shrinkwrap.json': {
      lockfileVersion: 3,
      packages: {
        'node_modules/widget': { version: '2.0.0', license: 'MIT', dev: true },
        'node_modules/unversioned': { license: 'GPL-3.0-only' }
      }
    },
    'node_modules/widget/package.json': { name: 'widget', version: '1.0.0', license: 'GPL-3.0-only' }
  });

  const report = scanProject(root);
  assert.deepEqual(report.dependencies.map(item => [item.name, item.version, item.assessment.level]), [
    ['unversioned', 'unknown', 'high'], ['widget', '1.0.0', 'high']
  ]);
  assert.deepEqual(report.coverage.excluded, [{ name: 'widget', version: '2.0.0', scope: 'dev' }]);
});

test('installed direct dev dependencies stay excluded without a lockfile', t => {
  const root = project(t, {
    'package.json': { devDependencies: { tester: 'npm:real-tester@2.0.0' } },
    'node_modules/tester/package.json': { name: 'real-tester', version: '2.0.0', license: 'GPL-3.0-only' }
  });
  assert.equal(scanProject(root).summary.total, 0);
  assert.equal(scanProject(root, { includeDev: true }).summary.high, 1);
});

test('npm lock links use the recorded workspace target even when an installed copy differs', t => {
  const root = project(t, {
    'package.json': { dependencies: { codec: '*' } },
    'package-lock.json': { lockfileVersion: 3, packages: {
      'node_modules/codec': { link: true, resolved: 'packages/codec' },
      'packages/codec': { version: '2.0.0', license: 'AGPL-3.0-only' }
    } },
    'packages/codec/package.json': { name: 'codec', version: '2.0.0', license: 'AGPL-3.0-only' },
    'node_modules/codec/package.json': { name: 'codec', version: '2.0.0', license: 'MIT' }
  });

  const [locked, installed] = scanProject(root).dependencies;
  assert.equal(locked.artifact, 'packages/codec');
  assert.equal(locked.assessment.level, 'critical');
  assert.equal(installed.assessment.level, 'allow');
});

test('partial coverage and exclusions remain visible even when no findings survive', t => {
  const root = project(t, {
    'package.json': { dependencies: { widget: '1' } },
    'poetry.lock': '',
    'commercial-license-skill.config.json': { ignorePackages: ['widget'] }
  });
  const report = scanProject(root);
  assert.equal(report.coverage.complete, false);
  assert.equal(report.coverage.excluded[0].name, 'widget');
  assert.equal(report.coverage.warnings.some(value => value.includes('poetry.lock')), true);
  assert.equal(report.summary.total, 0);
  assert.throws(() => scanProject(path.join(root, 'missing')), /ENOENT/);
});

test('Python modern License-Expression takes priority and Cargo handles CRLF', t => {
  const root = project(t, {
    'requirements.txt': '',
    '.older/lib/widget.dist-info/METADATA': 'Name: widget\nVersion: 0.9.0\nLicense-Expression: GPL-3.0-only\n',
    '.venv/lib/widget.dist-info/METADATA': 'Name: widget\nVersion: 1.0.0rc1+build.1\nLicense: UNKNOWN\nLicense-Expression: MIT\n',
    'Cargo.lock': 'version = 3\r\n\r\n[[package]]\r\nname = "crate"\r\nversion = "2.0.0"\r\n'
  });

  const requirement = ['\ufeff# Documentation directory C:\\packages\\', 'widget==1.0rc1 \\', '    --hash=sha256:synthetic', ''].join('\r\n');
  fs.writeFileSync(path.join(root, 'requirements.txt'), Buffer.from(requirement, 'utf16le'));
  const report = scanProject(root);
  const python = report.dependencies.find(item => item.ecosystem === 'python');
  assert.equal(python.assessment.level, 'allow');
  assert.equal(python.version, '1.0.0rc1+build.1');
  assert.equal(report.dependencies.find(item => item.ecosystem === 'cargo').name, 'crate');
  fs.appendFileSync(path.join(root, 'requirements.txt'), Buffer.from([0x31]));
  assert.throws(() => scanProject(root), /Expected UTF-8 or BOM-marked UTF-16 in requirements.txt/);
});

test('Python retains a requested pin when only a different version is installed', t => {
  const root = project(t, {
    'requirements.txt': 'widget[image]==2.0.0; python_version >= "3.10"\n',
    '.venv/lib/widget.dist-info/METADATA': 'Name: widget\nVersion: 1.0.0\nLicense-Expression: MIT\n'
  });

  const report = scanProject(root);
  const [dependency] = report.dependencies;
  assert.equal(dependency.version, '2.0.0');
  assert.equal(dependency.license, 'UNKNOWN');
  assert.equal(dependency.assessment.level, 'review');
  assert.equal(dependency.notes.some(note => note.includes('1.0.0')), true);
  assert.equal(shouldFail(report, 'review'), true);
});

test('Python version ranges remain unresolved while a bare requirement can use local metadata', t => {
  const root = project(t, {
    'requirements.txt': 'ranged>=2.0.0, <3.0.0\nwidget # no version constraint\n',
    '.venv/lib/ranged.dist-info/METADATA': 'Name: ranged\nVersion: 1.0.0\nLicense-Expression: MIT\n',
    '.venv/lib/widget.dist-info/METADATA': 'Name: widget\nVersion: 1.0.0\nLicense-Expression: MIT\n'
  });

  const [ranged, bare] = scanProject(root).dependencies;
  assert.equal(ranged.version, '>=2.0.0, <3.0.0');
  assert.equal(ranged.assessment.level, 'review');
  assert.equal(bare.version, '1.0.0');
  assert.equal(bare.assessment.level, 'allow');
});

test('CycloneDX evidence preserves license conflicts and requires review for SBOM-only declarations', t => {
  const root = project(t, {
    'package-lock.json': { lockfileVersion: 3, packages: {
      'node_modules/widget': { version: '1.0.0', license: 'MIT' },
      'node_modules/checker': { version: '1.0.0', license: 'MIT', dev: true },
      'node_modules/codec-runtime': { version: '1.0.0', license: 'MIT', dev: true }
    } },
    'release.cdx.json': { bomFormat: 'CycloneDX', components: [
      { name: 'widget', version: '1.0.0', scope: 'excluded', purl: 'pkg:npm/widget@1.0.0', licenses: [{ license: { id: 'GPL-3.0-only' } }] },
      { name: 'codec', version: '3.0.0', purl: 'pkg:pypi/codec@3.0.0', licenses: [{ license: { id: 'MIT' } }] },
      { name: 'runtime', purl: 'nonstandard', licenses: [{ license: { id: 'AGPL-3.0-only' } }, { license: { id: 'MIT' } }] },
      { name: 'checker', version: '1.0.0', purl: 'pkg:npm/checker@1.0.0', licenses: [{ license: { id: 'MIT' } }] },
      { name: 'codec-runtime', version: '1.0.0', scope: 'required', purl: 'pkg:npm/codec-runtime@1.0.0', licenses: [{ license: { id: 'GPL-3.0-only' } }] }
    ] }
  });

  const report = scanProject(root, { sbom: 'release.cdx.json' });
  const [runtime, required, widget, codec] = report.dependencies;
  assert.deepEqual(report.coverage.excluded, [{ name: 'checker', version: '1.0.0', scope: 'dev' }]);
  assert.equal(runtime.assessment.level, 'critical');
  assert.equal(runtime.version, 'unknown');
  assert.equal(required.scope, 'runtime');
  assert.equal(required.assessment.level, 'high');
  assert.ok(required.notes.some(note => note.includes('SBOM marks it required')));
  assert.equal(widget.licenseConflict, true);
  assert.equal(widget.assessment.level, 'high');
  assert.equal(widget.scope, 'transitive');
  assert.equal(codec.license, 'MIT');
  assert.equal(codec.assessment.level, 'review');
  fs.writeFileSync(path.join(root, 'release.cdx.json'), '{invalid');
  assert.throws(() => scanProject(root, { sbom: 'release.cdx.json' }), { message: 'Cannot read the CycloneDX JSON inventory release.cdx.json' });
});

test('unrecognized vendored terms are visible and malformed manifests fail visibly', t => {
  const root = project(t, { 'third_party/asset/LICENSE': 'Custom font terms: contact the owner.' });
  assert.equal(scanProject(root).summary.review, 1);
  fs.writeFileSync(path.join(root, 'package.json'), '{broken');
  assert.throws(() => scanProject(root), /Cannot read JSON/);
});
