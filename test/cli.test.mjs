import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const bin = fileURLToPath(new URL('../bin/commercial-license-skill.mjs', import.meta.url));
const fixture = fileURLToPath(new URL('./fixtures/node-safe', import.meta.url));
const run = (...args) => spawnSync(process.execPath, [bin, ...args], { encoding: 'utf8' });

test('CLI enforces requested licenses with exit 2 and rejects misspelled fail thresholds', () => {
  const result = run('scan', fixture, '--allowed-licenses', 'Apache-2.0', '--format', 'json', '--fail-on', 'high');
  assert.equal(result.status, 2);
  assert.equal(JSON.parse(result.stdout).summary.high, 1);
  assert.equal(run('scan', fixture, '--fail-on', 'hihg').status, 1);
  assert.equal(run('scan', fixture, '--allowed-licences', 'MIT').status, 1);
  assert.equal(run('recommend', 'no-catalog-entry', '--allowed-licenses=').status, 1);
});

test('boolean CLI flags do not consume the scan path and reject invalid values', () => {
  assert.equal(run('--help').status, 0);
  assert.equal(run('--version').stdout.trim(), JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
  const result = run('scan', '--no-snippets', fixture, '--format', 'json');
  assert.equal(result.status, 0);
  assert.equal(JSON.parse(result.stdout).summary.allow, 1);
  assert.equal(run('scan', fixture, '--include-dev=maybe').status, 1);
  assert.equal(run('scan', fixture, '--max-snippet-length', '-1').status, 1);
});

test('CLI honors config privacy and includeDev unless explicitly overridden', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'license-cli-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ devDependencies: { dev: '1' } }));
  fs.writeFileSync(path.join(root, 'commercial-license-skill.config.json'), JSON.stringify({ includeDev: true, noSnippets: true, allowedLicenses: ['MIT'] }));
  const result = run('scan', root, '--format', 'json');
  assert.equal(result.status, 0);
  const report = JSON.parse(result.stdout);
  assert.equal(report.summary.total, 1);
  assert.deepEqual(report.policy.allowedLicenses, ['MIT']);
});

test('strict coverage emits SARIF warnings and fails on omissions even with no license findings', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'license-cli-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const empty = run('scan', root, '--format', 'json', '--fail-on-coverage');
  assert.equal(empty.status, 2);
  assert.equal(JSON.parse(empty.stdout).coverage.gaps[0].code, 'no-inventory-input');
  fs.writeFileSync(path.join(root, 'package.json'), '{}');
  assert.equal(run('scan', '--fail-on-coverage', root).status, 0);
  fs.writeFileSync(path.join(root, 'poetry.lock'), '');
  fs.writeFileSync(path.join(root, 'npm-shrinkwrap.json'), JSON.stringify({ lockfileVersion: 1 }));
  fs.writeFileSync(path.join(root, 'requirements.txt'), '-r more.txt\n');
  assert.equal(run('scan', root, '--fail-on', 'review').status, 0);
  const result = run('scan', root, '--format', 'sarif', '--fail-on', 'review', '--fail-on-coverage');
  assert.equal(result.status, 2);
  const [report] = JSON.parse(result.stdout).runs;
  assert.deepEqual(report.results, []);
  const [invocation] = report.invocations;
  assert.equal(invocation.executionSuccessful, true);
  const warnings = invocation.toolExecutionNotifications;
  assert.ok(warnings.some(item => item.level === 'warning' && item.message.text.includes('poetry.lock')));
  assert.ok(warnings.some(item => item.level === 'warning' && item.message.text.includes('npm-shrinkwrap.json v1')));
  assert.deepEqual(warnings.filter(item => item.descriptor).map(item => [item.descriptor.id, item.properties.source]), [
    ['unsupported-inventory-input', 'poetry.lock'], ['unresolved-npm-lock', 'npm-shrinkwrap.json'], ['unresolved-python-requirements', 'requirements.txt']
  ]);
});

test('CLI supplements an unsupported lock with a CycloneDX inventory and escapes SARIF paths', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'license-cli-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const filename = 'release #1.cdx.json';
  fs.writeFileSync(path.join(root, 'poetry.lock'), '');
  fs.writeFileSync(path.join(root, filename), JSON.stringify({ bomFormat: 'CycloneDX', components: [
    { name: 'widget', version: '2.0.0', purl: 'pkg:NPM/@acme/widget@2.0.0', licenses: [{ expression: 'MIT AND GPL-3.0-only' }] },
    { name: 'generator', scope: 'excluded', version: '1.0.0', components: [
      { name: 'generator-helper', version: '2.0.0', licenses: [{ license: { id: 'GPL-3.0-only' } }] },
      { name: 'codec', version: 'v1.0.0', purl: 'pkg:golang/example.com/codec@v1.0.0#api', scope: 'required', licenses: [{ license: { id: 'AGPL-3.0-only' } }] },
      { name: 'codec', version: 'v1.0.0', purl: 'pkg:golang/example.com/codec@v1.0.0#tools', scope: 'required', licenses: [{ license: { id: 'GPL-3.0-only' } }] }
    ] }
  ] }));
  const result = run('scan', root, '--sbom', filename, '--format', 'sarif', '--fail-on', 'high');
  assert.equal(result.status, 2, result.stderr);
  const [report] = JSON.parse(result.stdout).runs;
  assert.equal(report.results.length, 3);
  assert.ok(report.results.some(item => /@acme\/widget@2\.0\.0/.test(item.message.text)));
  assert.ok(report.results.some(item => /codec#api@v1\.0\.0/.test(item.message.text)));
  assert.ok(report.results.some(item => /codec#tools@v1\.0\.0/.test(item.message.text)));
  assert.equal(report.results[0].locations[0].physicalLocation.artifactLocation.uri, 'release%20%231.cdx.json');
  assert.ok(report.invocations[0].toolExecutionNotifications.some(item => item.message.text.includes('excluded 2')));
});

test('CLI binds exception evidence to a specific declaration and checks integrity without approving it', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'license-cli-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = 'package-lock.json';
  const expression = 'GPL-3.0-only WITH DocumentRef-Terms:AdditionRef-Linking';
  fs.writeFileSync(path.join(root, source), JSON.stringify({ lockfileVersion: 3, packages: {
    'node_modules/widget': { version: '1.2.3', license: expression }
  } }));
  const textFile = 'terms.mjs';
  const terms = "import 'widget'; // PRIVATE EXCEPTION TERMS";
  const termsPath = path.join(root, textFile);
  fs.writeFileSync(termsPath, terms);
  const record = { ecosystem: 'npm', name: 'widget', version: '1.2.3', source, expression, textFile, sha256: createHash('sha256').update(terms).digest('hex') };
  const manifest = path.join(root, 'exceptions.json');
  fs.writeFileSync(manifest, JSON.stringify([record, { ...record, version: '1.2.4' }, { ...record, expression: expression.replace('Linking', 'linking') }]));

  const args = ['scan', root, '--exception-evidence', 'exceptions.json', '--fail-on', 'review'];
  const json = run(...args, '--format', 'json');
  assert.equal(json.status, 2, json.stderr);
  assert.doesNotMatch(json.stdout, /PRIVATE EXCEPTION TERMS/);
  const report = JSON.parse(json.stdout);
  const [{ assessment }] = report.dependencies;
  assert.equal(assessment.level, 'high');
  assert.equal(assessment.policyMatch, null);
  assert.deepEqual(assessment.exceptionEvidence, [{ source, expression, textFile, sha256: record.sha256, status: 'matched' }]);
  assert.ok(report.coverage.warnings.some(warning => warning.startsWith('2 supplied exception evidence record(s)')));

  fs.appendFileSync(termsPath, '\nchanged');
  const sarif = run(...args, '--format', 'sarif');
  assert.equal(sarif.status, 2, sarif.stderr);
  const [runReport] = JSON.parse(sarif.stdout).runs;
  assert.match(runReport.results[0].message.text, /terms\.mjs \[digest-mismatch\]/);
  assert.ok(runReport.invocations[0].toolExecutionNotifications.some(item => item.message.text.startsWith('2 supplied exception evidence record(s)')));

  fs.writeFileSync(manifest, JSON.stringify([{ ...record, textFile: '../outside.txt' }]));
  const outside = run(...args);
  assert.equal(outside.status, 1);
  assert.match(outside.stderr, /within the scan root/);
});
