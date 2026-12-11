import fs from 'node:fs';
import path from 'node:path';
import { parseAllDocuments } from 'yaml';
import { parse as parseToml } from 'smol-toml';
import { resolveProjectFile } from './utils.mjs';

const packageKey = /^((?:@[^/@]+\/)?[^/@]+)@(.+)$/;
const registryVersion = /^\d+\.\d+\.\d+(?:[-+][\w.+-]+)?$/;
const MAX_LOCK_BYTES = 16 * 1024 * 1024;

function entries(value) {
  if (value === undefined) return [];
  const prototype = value == null ? undefined : Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) throw new Error('Expected a lockfile mapping');
  return Object.entries(value);
}

function documents(text) {
  return parseAllDocuments(text, { schema: 'core' }).map(document => {
    if (document.errors.length || document.warnings.length) throw new Error('Invalid YAML document');
    return document.toJS({ maxAliasCount: 0 });
  });
}

function stripPnpmSuffix(key) {
  return key.replace(/^\//, '').replace(/^(.*?@(?:[\w.-]+:)?\d+\.\d+\.\d+[^(/]*)(?:\/variants\/[^()]+)?(?:\(.*\))?$/, '$1');
}

function pnpmRecords(text, { gaps }) {
  const records = [];
  let unresolved = 0;
  for (const lock of documents(text)) {
    const version = String(lock?.lockfileVersion);
    if (!/^(?:6|9|12|13)(?:\.0)?$/.test(version)) throw new Error('Unsupported pnpm lockfile version');
    const packages = new Map(entries(lock.packages).map(([key, entry]) => [key.replace(/^\//, ''), entry]));
    const snapshots = lock.snapshots === undefined
      ? packages : new Map(entries(lock.snapshots).map(([key, entry]) => [key.replace(/^\//, ''), entry]));
    const importers = lock.importers === undefined ? [['.', lock]] : entries(lock.importers);
    const scopes = new Map();
    const pending = [];
    const gaps = new Set();
    const enqueue = (dependencies, scope) => {
      for (const [name, dependency] of entries(dependencies)) {
        const ref = dependency?.version ?? dependency;
        if (typeof ref !== 'string') throw new Error('Invalid pnpm dependency reference');
        if (ref.startsWith('link:')) continue;
        const target = [ref.replace(/^\//, ''), `${name}@${ref}`].find(key => snapshots.has(key));
        if (target) pending.push([target, scope]);
        else gaps.add(name);
      }
    };
    for (const [, importer] of importers) {
      enqueue(importer.dependencies, 4);
      enqueue(importer.optionalDependencies, 2);
      enqueue(importer.devDependencies, 1);
      enqueue(importer.configDependencies, 1);
      enqueue(importer.packageManagerDependencies, 1);
    }
    while (pending.length) {
      const [key, scope] = pending.pop();
      if ((scopes.get(key) ?? 0) >= scope) continue;
      scopes.set(key, scope);
      const snapshot = snapshots.get(key);
      enqueue(snapshot.dependencies, scope === 4 ? 3 : scope);
      enqueue(snapshot.optionalDependencies, Math.min(scope, 2));
    }
    unresolved += gaps.size;
    const seen = new Set();
    const add = (key, metadata, snapshot) => {
      const base = stripPnpmSuffix(key);
      const match = base.match(packageKey);
      const name = metadata.name ?? match?.[1];
      if (typeof name !== 'string' || !name) throw new Error('Unrecognized pnpm package identity');
      const specifier = match?.[2] ?? '';
      const normalRelease = registryVersion.test(specifier);
      const namedRelease = specifier.match(/^[^:/]+:(\d+\.\d+\.\d+[-+\w.]*)$/)?.[1];
      const pinned = metadata.version ?? (normalRelease ? specifier : namedRelease);
      const scope = scopes.get(key);
      const devOnly = !gaps.size && (scope === 1 || (scope === undefined && metadata.dev === true));
      const isolated = !normalRelease || key.includes('(patch_hash=') || metadata.resolution?.type || metadata.resolution?.tarball;
      records.push({
        ecosystem: 'npm', name, version: pinned, license: metadata.license,
        scope: scope === 4 ? 'runtime' : devOnly ? 'dev' : scope === 2 || snapshot.optional ? 'optional' : 'transitive',
        artifact: isolated ? `pnpm-lock.yaml#entry-${records.length + 1}` : undefined
      });
      seen.add(base);
    };
    for (const [key, snapshot] of snapshots) {
      add(key, packages.get(stripPnpmSuffix(key)) ?? snapshot, snapshot);
    }
    for (const [key, metadata] of packages) {
      if (!seen.has(stripPnpmSuffix(key))) add(key, metadata, metadata);
    }
  }
  if (unresolved) gaps.push({ code: 'unresolved-lock-references', source: 'pnpm-lock.yaml', message: `pnpm-lock.yaml has ${unresolved} unresolved dependency reference(s). Uncertain scopes remain included.` });
  return records;
}

function classicYarnEntries(text) {
  const lock = Object.create(null);
  const fields = new Set(['version', 'resolved', 'integrity', 'license']);
  const decode = value => value.startsWith('"') ? JSON.parse(value) : value;
  let entry;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || /^\s*#/.test(line)) continue;
    if (/^\s*(?:<{7}|={7}|>{7})/.test(line)) throw new Error('Conflicted Yarn Classic lockfile');
    const trimmed = line.trimEnd();
    if (!/^\s/.test(line)) {
      if (!trimmed.endsWith(':')) throw new Error('Invalid Yarn Classic descriptor');
      const header = trimmed.slice(0, -1);
      const descriptors = /[ \t]*("(?:[^"\\]|\\.)*"|[^",\s]+)[ \t]*(,|$)/gy;
      entry = Object.create(null);
      let position = 0;
      do {
        const match = descriptors.exec(header);
        if (!match || (match[2] && descriptors.lastIndex === header.length)) throw new Error('Invalid Yarn Classic descriptor list');
        const selector = decode(match[1]);
        if (Object.hasOwn(lock, selector)) throw new Error('Duplicate Yarn Classic descriptor');
        lock[selector] = entry;
        position = descriptors.lastIndex;
      } while (position < header.length);
      continue;
    }

    // Only root package fields affect inventory. Nested dependency maps do not establish scope.
    if (entry && /^ {4}\S/.test(line)) continue;
    const field = entry && trimmed.match(/^ {2}([^\s:]+)(?::| +(.+))$/);
    if (!field) throw new Error('Invalid Yarn Classic package field');
    const [, key, value] = field;
    if (!fields.has(key)) continue;
    if (value === undefined || Object.hasOwn(entry, key)) throw new Error('Invalid or duplicate Yarn Classic package field');
    entry[key] = decode(value);
  }
  return lock;
}

function yarnRecords(text, { warnings }) {
  const classic = /^# yarn lockfile v1\s*$/m.test(text);
  let lock;
  if (classic) {
    lock = classicYarnEntries(text);
  } else {
    const docs = documents(text);
    if (docs.length !== 1 || !Number.isInteger(Number(docs[0]?.__metadata?.version))) throw new Error('Unrecognized Yarn lockfile format');
    lock = docs[0];
  }
  const records = [];
  const seen = new Set();
  for (const [selector, entry] of entries(lock)) {
    if (selector === '__metadata') continue;
    const resolution = entry.resolution?.match(packageKey);
    const descriptor = selector.match(packageKey);
    const name = resolution?.[1] ?? descriptor?.[1];
    if (!name || typeof entry.version !== 'string' || !entry.version) throw new Error('Invalid Yarn package identity');
    if (resolution?.[2].startsWith('workspace:')) continue;
    const alias = descriptor?.[2].match(/^npm:((?:@[^/@]+\/)?[^/@]+)@/);
    const classicRegistry = /^(?:(?:\^|~|[<>=]|v)?\d|\*|latest$)/.test(descriptor?.[2] ?? '') || Boolean(alias);
    const explicitResolution = entry.resolved && !/^https:\/\/(?:registry\.yarnpkg\.com|registry\.npmjs\.org)\//.test(entry.resolved);
    const registry = classic ? classicRegistry && !explicitResolution : resolution?.[2] === `npm:${entry.version}`;
    const locator = JSON.stringify([alias?.[1] ?? name, entry.version, entry.resolution ?? entry.resolved ?? '', entry.integrity ?? '']);
    if (seen.has(locator)) continue;
    seen.add(locator);
    records.push({
      ecosystem: 'npm', name: alias?.[1] ?? name, version: entry.version, license: entry.license, scope: 'transitive',
      artifact: registry ? undefined : `yarn.lock#entry-${records.length + 1}`
    });
  }
  warnings.push('yarn.lock resolves package versions. Root development and runtime scopes were not inferred. All locked dependencies are included.');
  return records;
}

function uvRecords(text, { warnings }) {
  const lock = parseToml(text);
  if (lock.version !== 1 || (lock.package !== undefined && !Array.isArray(lock.package))) throw new Error('Unsupported uv lockfile format');
  const records = [];
  for (const entry of lock.package ?? []) {
    const { name, version, source, license } = entry;
    if (typeof name !== 'string' || !name || typeof version !== 'string' || !version || !source) throw new Error('Invalid uv package identity');
    if (source.virtual === '.' || source.editable === '.' || source.directory === '.') continue;
    const registry = /^https:\/\/pypi\.org\/simple\/?$/.test(source.registry ?? '');
    records.push({
      ecosystem: 'python', name, version, license, scope: 'transitive',
      artifact: registry ? undefined : `uv.lock#entry-${records.length + 1}`
    });
  }
  warnings.push('uv.lock includes all locked environments, dependency groups, and optional extras. The selected build or active Python environment may contain a subset.');
  return records;
}

export function readAlternativeLocks(root, warnings, gaps) {
  const records = [];
  for (const [source, parse] of [['pnpm-lock.yaml', pnpmRecords], ['yarn.lock', yarnRecords], ['uv.lock', uvRecords]]) {
    const file = resolveProjectFile(root, path.join(root, source));
    if (!file) continue;
    if (fs.statSync(file).size > MAX_LOCK_BYTES) throw new Error(`${source} exceeds the 16 MiB input limit`);
    try {
      const dependencies = parse(fs.readFileSync(file, 'utf8'), { warnings, gaps });
      for (const dependency of dependencies) {
        records.push({ ...dependency, source, notes: ['Locked identity. Verify the license from the exact artifact or matching installed metadata.'] });
      }
    } catch (error) {
      throw new Error(`Cannot parse ${source} as a supported lockfile`, { cause: error });
    }
    warnings.push(`${source} often omits license declarations. Missing evidence is reported for review.`);
  }
  return records;
}
