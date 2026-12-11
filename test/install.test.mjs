import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { installSkill, uninstallSkill } from '../src/install.mjs';

test('installs and removes project-local universal skill', async () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'commercial-license-skill-'));
  const installed = await installSkill({ cwd, project: true, frameworks: 'universal', yes: true });
  const destination = path.join(cwd, '.agents', 'skills', 'commercial-license-skill', 'SKILL.md');
  assert.equal(installed.results[0].status, 'installed');
  assert.equal(fs.existsSync(destination), true);
  const removed = uninstallSkill({ cwd, project: true, frameworks: 'universal' });
  assert.equal(removed.results[0].status, 'removed');
  assert.equal(fs.existsSync(destination), false);
});

test('shared Codex, agy and universal paths are installed once and edits are backed up', async t => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'license-install-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const installed = await installSkill({ cwd, project: true, frameworks: 'codex,antigravity,universal', yes: true });
  assert.equal(installed.results.filter(item => item.status === 'installed').length, 1);
  const destination = installed.results[0].destination;
  fs.writeFileSync(path.join(destination, 'personal.txt'), 'keep me');
  const updated = await installSkill({ cwd, project: true, frameworks: 'codex', yes: true });
  assert.equal(fs.readFileSync(path.join(updated.results[0].backedUp, 'personal.txt'), 'utf8'), 'keep me');
});

test('invalid framework sets fail before writing and dry-run makes no files', async t => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'license-install-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  await assert.rejects(installSkill({ cwd, project: true, frameworks: 'codex,missing', yes: true }), /Unsupported/);
  assert.deepEqual(fs.readdirSync(cwd), []);
  await installSkill({ cwd, project: true, frameworks: 'antigravity', yes: true, dryRun: true });
  assert.deepEqual(fs.readdirSync(cwd), []);
});

test('backup failure preserves existing user files', async t => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'license-backup-'));
  const destination = path.join(cwd, '.agents/skills/commercial-license-skill');
  fs.mkdirSync(destination, { recursive: true });
  fs.writeFileSync(path.join(destination, 'personal.txt'), 'do not remove');
  const rename = fs.renameSync;
  t.after(() => { fs.renameSync = rename; fs.rmSync(cwd, { recursive: true, force: true }); });
  fs.renameSync = () => { throw new Error('simulated permission failure'); };
  await assert.rejects(installSkill({ cwd, project: true, frameworks: 'codex', yes: true }), /Cannot back up/);
  assert.equal(fs.readFileSync(path.join(destination, 'personal.txt'), 'utf8'), 'do not remove');
});

test('copy failure restores a successfully backed-up skill', async t => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'license-rollback-'));
  const destination = path.join(cwd, '.agents/skills/commercial-license-skill');
  fs.mkdirSync(destination, { recursive: true });
  fs.writeFileSync(path.join(destination, 'personal.txt'), 'restore me');
  const copy = fs.cpSync;
  t.after(() => { fs.cpSync = copy; fs.rmSync(cwd, { recursive: true, force: true }); });
  fs.cpSync = () => { throw new Error('simulated copy failure'); };
  await assert.rejects(installSkill({ cwd, project: true, frameworks: 'codex', yes: true }), /copy failure/);
  assert.equal(fs.readFileSync(path.join(destination, 'personal.txt'), 'utf8'), 'restore me');
});

test('installs Grok Build and Deep Code project skills in their documented locations', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'license-host caf\u00e9-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const result = await installSkill({ cwd: root, project: true, frameworks: 'grok-build,deep-code,codex' });
  const installed = result.results.filter(item => item.status === 'installed');
  assert.equal(installed.length, 3);

  for (const host of ['.grok', '.agents', '.deepcode']) {
    assert.ok(fs.existsSync(path.join(root, host, 'skills', 'commercial-license-skill', 'SKILL.md')));
  }

  fs.writeFileSync(path.join(root, '.claude'), 'A regular file is not an installation directory.');
  await assert.rejects(installSkill({ cwd: root, project: true, frameworks: 'gemini-cli,claude-code' }), /Expected a directory/);
  assert.equal(fs.existsSync(path.join(root, '.gemini')), false);
  const planned = await installSkill({ cwd: root, project: true, all: true, dryRun: true });
  assert.ok(planned.results.some(item => item.framework === 'claude-code' && item.status === 'skipped'));
  assert.ok(planned.results.some(item => item.framework === 'gemini-cli' && item.status === 'planned'));
  const hermes = uninstallSkill({ cwd: root, project: true, frameworks: 'hermes', dryRun: true });
  assert.match(hermes.results[0].reason, /does not expose a project skill directory/);
  const removed = uninstallSkill({ cwd: root, project: true });
  assert.ok(removed.results.some(item => item.framework === 'claude-code' && item.status === 'skipped'));
  assert.equal(fs.existsSync(path.join(root, '.deepcode', 'skills', 'commercial-license-skill')), false);
});
