import fs from 'node:fs';
import path from 'node:path';
import { exists, isWithinDirectory, licenseText, normalizeLicense, readJson, relativeTo, resolveProjectFile, toPosix, unique, walkFiles } from './utils.mjs';
import { readCycloneDx } from './sbom.mjs';
import { readAlternativeLocks } from './lock-inventory.mjs';

function packageRecord({ ecosystem, name, version = 'unknown', license = 'UNKNOWN', source, licenseSource, scope = 'runtime', evidence = [], notes = [], artifact }) {
  const record = { ecosystem, name, version, license, source, scope, evidence: unique(evidence), notes: unique(notes), licenseDeclarations: [{ license, source: licenseSource ?? evidence[0] ?? source }] };

  if (artifact) record.artifact = artifact;

  return record;
}

function readPackageLicense(root, packageName) {
  if (!/^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+(?:\/node_modules\/(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+)*$/i.test(packageName) || packageName.split('/').some(part => part === '..' || part === '.')) throw new Error(`Invalid package location: ${packageName}`);

  return readPackageMetadata(root, path.join(root, 'node_modules', ...packageName.split('/'), 'package.json'));
}

function readPackageMetadata(root, packagePath) {
  const resolved = resolveProjectFile(root, packagePath);
  const metadata = resolved ? readJson(resolved, {}) : {};

  return { license: metadata.license ?? metadata.licenses ?? 'UNKNOWN', packagePath, metadata, resolved, found: Boolean(resolved) };
}

function isDirectDev(manifest, name) {
  return manifest.devDependencies?.[name] && !manifest.dependencies?.[name] && !manifest.optionalDependencies?.[name] && !manifest.peerDependencies?.[name];
}

function npmArtifactMismatch(locked, installed) {
  const a = locked ?? {};
  const b = installed ?? {};
  if (a.resolved && b.resolved && a.resolved !== b.resolved) return true;
  if (a.integrity) return a.integrity !== b.integrity;
  return Boolean(a.resolved && a.resolved !== b.resolved);
}

function npmArtifactChecks(root, lock, filename) {
  const checks = new Map();
  const groups = new Map();
  const split = new Set();
  const hiddenFile = resolveProjectFile(root, path.join(root, 'node_modules/.package-lock.json'));
  const hidden = hiddenFile ? readJson(hiddenFile, {})?.packages : undefined;
  const hiddenTime = hiddenFile ? fs.statSync(hiddenFile).mtimeMs : 0;
  for (const [location, entry] of Object.entries(lock?.packages ?? {})) {
    if (!location.startsWith('node_modules/') || entry.link === true) continue;
    const installName = location.split('node_modules/').pop();
    const metadata = readPackageLicense(root, location.slice('node_modules/'.length));
    const cached = hidden?.[location];
    const installedVersion = metadata.metadata.version;
    const cacheApplies = cached && installedVersion && cached.version === installedVersion && metadata.resolved && fs.statSync(metadata.resolved).mtimeMs <= hiddenTime;
    const installedIdentity = cacheApplies
      ? cached
      : { resolved: metadata.metadata._resolved, integrity: metadata.metadata._integrity };
    const differs = metadata.found && entry.version === installedVersion && npmArtifactMismatch(entry, installedIdentity);
    const group = JSON.stringify([(entry.name ?? installName).toLowerCase(), entry.version]);
    const signature = JSON.stringify([entry.resolved, entry.integrity]);
    if (!groups.has(group)) groups.set(group, new Map());
    const variants = groups.get(group);
    if (!variants.has(signature)) variants.set(signature, `${filename}#${location}`);
    if (differs) split.add(variants);
    checks.set(location, { metadata, differs, variants, signature });
  }
  for (const [location, check] of checks) {
    if (split.has(check.variants) || check.variants.size > 1) {
      check.lockedArtifact = check.variants.get(check.signature);
      check.installedArtifact = check.differs ? `${location}/package.json` : check.lockedArtifact;
    }
  }
  return checks;
}

function detectInstalledNodeModules(root, lock, manifest, checks) {
  const modulesRoot = path.join(root, 'node_modules');
  if (!exists(modulesRoot)) return [];

  if (!isWithinDirectory(fs.realpathSync(root), fs.realpathSync(modulesRoot))) throw new Error('node_modules resolves outside the scan root');
  const packageFiles = walkFiles(modulesRoot, (filePath, name) => name === 'package.json' && filePath.includes('node_modules'), {
    maxDepth: 10,
    ignored: ['.bin', '.cache']
  });
  const records = [];
  for (const packagePath of packageFiles) {
    const metadata = readJson(packagePath, {});
    const relative = toPosix(relativeTo(root, packagePath));
    const location = relative.match(/(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)\/package\.json$/);

    if (!metadata.name || !location) continue;
    const installName = location[1];
    const directDev = location.index === 0 && isDirectDev(manifest, installName);
    const key = relative.slice(0, -'/package.json'.length);
    const locked = lock?.packages?.[key];
    const check = checks.get(key);
    const sameLockedArtifact = metadata.version && locked?.version === metadata.version && !check?.differs;
    records.push(packageRecord({
      ecosystem: 'npm',
      name: directDev ? installName : metadata.name,
      version: metadata.version ?? 'unknown',
      license: metadata.license ?? metadata.licenses ?? 'UNKNOWN',
      source: toPosix(relativeTo(root, packagePath)),
      scope: directDev || (sameLockedArtifact && locked.dev) ? 'dev' : 'transitive',
      evidence: [toPosix(relativeTo(root, packagePath))],
      notes: ['Resolved from installed node_modules metadata.'],
      artifact: check?.differs || sameLockedArtifact ? check?.installedArtifact : undefined
    }));
  }
  return records;
}

export function readNpmLock(root) {
  for (const filename of ['npm-shrinkwrap.json', 'package-lock.json']) {
    const file = resolveProjectFile(root, path.join(root, filename));

    if (!file) continue;
    const data = readJson(file);

    if (data == null || Object.getPrototypeOf(data) !== Object.prototype) throw new Error(`Expected an npm lockfile object in ${filename}`);
    if (data.packages != null && Object.getPrototypeOf(data.packages) !== Object.prototype) throw new Error(`Expected an npm packages mapping in ${filename}`);

    return { filename, data };
  }

  return { filename: null, data: null };
}

function flattenNpmLockPackages(root, lock, filename, manifest, checks) {
  const result = [];
  if (lock?.packages && typeof lock.packages === 'object') {
    for (const [key, entry] of Object.entries(lock.packages)) {
      if (!key || !key.startsWith('node_modules/')) continue;
      const installName = key.split('node_modules/').pop();
      let value = entry;
      let metadata;
      let linked;
      const check = checks.get(key);
      let artifact = check?.lockedArtifact;

      if (entry.link === true) {
        linked = readPackageLicense(root, key.slice('node_modules/'.length));
        const target = entry.resolved && path.resolve(root, entry.resolved);

        if (target && isWithinDirectory(root, target)) {
          const lockKey = toPosix(relativeTo(root, target));
          value = Object.hasOwn(lock.packages, lockKey) ? lock.packages[lockKey] : {};
          metadata = readPackageMetadata(root, path.join(target, 'package.json'));

          if (linked.found && linked.resolved !== metadata.resolved) artifact = lockKey;
        } else {
          value = {};
        }
      } else {
        metadata = check.metadata;
      }

      const name = value.name ?? installName;
      const hasMetadata = metadata?.found;
      const installedVersion = metadata?.metadata.version;
      const hasLockedLicense = value.license != null;
      const sameVersion = hasMetadata && (value.version ? value.version === installedVersion : !hasLockedLicense);
      const sameArtifact = sameVersion && !check?.differs;
      const metadataPath = hasMetadata ? toPosix(relativeTo(root, metadata.packagePath)) : undefined;
      const directDev = key === `node_modules/${installName}` && isDirectDev(manifest, installName);
      const direct = key === `node_modules/${installName}`;
      const scope = direct && manifest.dependencies?.[installName] ? 'runtime' : directDev || value.dev ? 'dev' : value.optional ? 'optional' : 'transitive';
      const notes = [`Resolved from ${filename} and matching local metadata when available.`];

      if (entry.link === true) notes.push(metadata ? 'The lock link was evaluated at its recorded target.' : 'The lock link target is unresolved within the project.');

      if (hasMetadata && value.version && !sameVersion) notes.push('Local metadata has a different version from the locked artifact.');
      if (check?.differs) notes.push('The same-version installed package does not establish the locked artifact identity. Its license was not used for this entry.');
      result.push(packageRecord({
        ecosystem: 'npm',
        name,
        version: value.version ?? (sameArtifact ? installedVersion : undefined),
        license: hasLockedLicense ? value.license : sameArtifact ? metadata.license : 'UNKNOWN',
        licenseSource: !hasLockedLicense && sameArtifact ? metadataPath : filename,
        source: filename,
        scope,
        evidence: sameArtifact ? [filename, metadataPath] : [filename],
        notes,
        artifact
      }));

      if (entry.link === true) {
        if (hasLockedLicense && sameVersion) result.push(packageRecord({ ecosystem: 'npm', name, version: installedVersion, license: metadata.license, source: filename, scope, evidence: [metadataPath], artifact }));

        if (linked.found && linked.resolved !== metadata?.resolved) {
          const source = toPosix(relativeTo(root, linked.packagePath));
          result.push(packageRecord({ ecosystem: 'npm', name: installName, version: linked.metadata.version, license: linked.license, source, scope: directDev ? 'dev' : 'transitive', notes: ['The installed copy differs from the lock link target.'] }));
        }
      }
    }
  }
  return result;
}

export function detectNpm(root, npmLock) {
  const { filename, data: lock } = npmLock ?? readNpmLock(root);
  const packageFile = resolveProjectFile(root, path.join(root, 'package.json'));

  if (!packageFile && !lock) return [];
  const manifest = packageFile ? readJson(packageFile, {}) : {};
  const checks = npmArtifactChecks(root, lock, filename);
  const records = [];
  const groups = [
    ['dependencies', 'runtime'],
    ['optionalDependencies', 'optional'],
    ['peerDependencies', 'peer'],
    ['devDependencies', 'dev']
  ];
  for (const [group, scope] of groups) {
    for (const [name, requestedVersion] of Object.entries(manifest[group] ?? {})) {
      const location = `node_modules/${name}`;
      const check = checks.get(location);
      const metadata = check?.metadata ?? readPackageLicense(root, name);
      const hasMetadata = metadata.found;
      const locked = lock?.packages?.[location];
      const installedVersion = metadata.metadata.version ?? 'unknown';
      const versionMismatch = hasMetadata && locked?.version && installedVersion !== locked.version;
      const useLockedLicense = !versionMismatch && !check?.differs && locked?.version && locked.license != null && normalizeLicense(metadata.license) === 'UNKNOWN';
      const evidence = hasMetadata ? [toPosix(relativeTo(root, metadata.packagePath))] : [];
      const notes = [];

      if (useLockedLicense) {
        evidence.push(filename);
        notes.push(`License declaration from ${filename}. Verify the exact artifact text.`);
      } else if (versionMismatch) {
        notes.push(metadata.metadata.version
          ? `Installed version ${installedVersion} differs from the version in ${filename} (${locked.version}).`
          : `The installed version is unknown. ${filename} records version ${locked.version}.`);
      } else if (!hasMetadata) {
        notes.push('Package is declared but not installed. License metadata could not be read locally.');
      }
      records.push(packageRecord({
        ecosystem: 'npm',
        name,
        version: hasMetadata ? installedVersion : locked?.version ?? requestedVersion,
        license: useLockedLicense ? locked.license : metadata.license,
        licenseSource: useLockedLicense ? filename : undefined,
        source: 'package.json',
        scope,
        evidence,
        notes,
        artifact: !hasMetadata ? check?.lockedArtifact : versionMismatch ? undefined : check?.installedArtifact
      }));
    }
  }

  if (lock) records.push(...flattenNpmLockPackages(root, lock, filename, manifest, checks));
  records.push(...detectInstalledNodeModules(root, lock, manifest, checks));
  return records;
}

function parseRequirementLine(line) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('-')) return null;
  const match = trimmed.match(/^([A-Za-z0-9_.-]+)(?:\[[^\]]+\])?\s*([^;#]*)/);
  if (!match) return null;
  const constraint = match[2].split(/\s+--/, 1)[0].trim();
  const pin = constraint.match(/^={2,3}\s*([\w.!+-]+)$/)?.[1];

  return { name: match[1], pin, constraint };
}

function normalizePythonName(name) {
  return name.toLowerCase().replace(/[-_.]+/g, '-');
}

function pythonVersionKey(version, includeLocal) {
  const match = version.toLowerCase().match(/^v?(?:(\d+)!)?(\d+(?:\.\d+)*)(?:[-_.]?(a|b|c|rc|alpha|beta|pre|preview)[-_.]?(\d+)?)?(?:(?:-(\d+))|(?:[-_.]?(post|rev|r)[-_.]?(\d+)?))?(?:[-_.]?(dev)[-_.]?(\d+)?)?(?:\+([a-z0-9]+(?:[-_.][a-z0-9]+)*))?$/);

  if (!match) return version;

  const [, epoch, release, pre, preNumber, implicitPost, post, postNumber, dev, devNumber, local] = match;
  const digits = value => (value ?? '0').replace(/^0+(?=\d)/, '');
  const preLabel = { alpha: 'a', beta: 'b', c: 'rc', pre: 'rc', preview: 'rc' }[pre] ?? pre;
  const normalizedRelease = release.split('.').map(digits).join('.').replace(/(?:\.0)+$/, '');
  const suffix = [preLabel && `${preLabel}${digits(preNumber)}`, (post || implicitPost) && `.post${digits(implicitPost ?? postNumber)}`, dev && `.dev${digits(devNumber)}`].join('');
  const localKey = includeLocal && local ? `+${local.split(/[-_.]/).map(part => /^\d+$/.test(part) ? digits(part) : part).join('.')}` : '';

  return `${digits(epoch)}!${normalizedRelease}${suffix}${localKey}`;
}

function readInstalledPythonMetadata(root, gaps) {
  const candidates = walkFiles(root, (filePath, name) => name === 'METADATA' && filePath.includes('.dist-info'), { maxDepth: 8, ignored: ['.git', 'node_modules'] });
  const installed = new Map();
  for (const filePath of candidates) {
    const source = toPosix(relativeTo(root, filePath));
    let text;

    try {
      text = fs.readFileSync(filePath, 'utf8');
    } catch (error) {
      if (!['ENOENT', 'EACCES', 'EPERM', 'EBUSY', 'EIO', 'EISDIR'].includes(error.code)) throw error;
      gaps.push({ code: 'unreadable-python-metadata', source, message: `Cannot read Python package metadata ${source}. That evidence was skipped.` });
      continue;
    }

    const name = text.match(/^Name:[ \t]*(.+)$/mi)?.[1]?.trim();
    const version = text.match(/^Version:[ \t]*(.+)$/mi)?.[1]?.trim();

    if (!name || !version) continue;
    const license = text.match(/^License-Expression:[ \t]*(.+)$/mi)?.[1]?.trim() || text.match(/^License:[ \t]*(.+)$/mi)?.[1]?.trim() || text.match(/^Classifier:[ \t]*License :: OSI Approved :: (.+)$/mi)?.[1]?.trim() || 'UNKNOWN';
    const key = normalizePythonName(name);

    if (!installed.has(key)) installed.set(key, []);
    installed.get(key).push({ license, version, source });
  }

  return installed;
}

function readPythonRequirements(filePath, filename) {
  const data = fs.readFileSync(filePath);

  let encoding = 'utf-8';

  if (data[0] === 0xff && data[1] === 0xfe) encoding = 'utf-16le';

  if (data[0] === 0xfe && data[1] === 0xff) encoding = 'utf-16be';

  try {
    const text = new TextDecoder(encoding, { fatal: true }).decode(data);

    if (!text.includes('\u0000')) return text;
  } catch (error) {
    throw new Error(`Expected UTF-8 or BOM-marked UTF-16 in ${filename}`, { cause: error });
  }

  throw new Error(`Expected UTF-8 or BOM-marked UTF-16 in ${filename}`);
}

export function detectPython(root, gaps = [], loadMetadata) {
  const files = ['requirements.txt', 'requirements-dev.txt'];
  const records = [];
  let installed;
  for (const filename of files) {
    const filePath = resolveProjectFile(root, path.join(root, filename));

    if (!filePath) continue;
    const scope = filename.includes('dev') ? 'dev' : 'runtime';
    const text = readPythonRequirements(filePath, filename);
    let skipped = 0;

    for (const line of text.replace(/^[ \t]*#.*$/gm, '').replace(/\\\r?\n/g, '').split(/\r?\n/)) {
      const req = parseRequirementLine(line);
      if (!req) {
        if (line.trim()) skipped += 1;
        continue;
      }
      installed ??= loadMetadata ? loadMetadata() : readInstalledPythonMetadata(root, gaps);
      const observed = installed.get(normalizePythonName(req.name)) ?? [];
      const local = req.pin ? observed : observed.filter(item => /^(?:\.venv|venv)\//.test(item.source));
      const localVersions = unique(local.map(item => item.version));
      const version = req.pin ?? (!req.constraint && localVersions.length === 1 ? localVersions[0] : undefined);

      const comparePublicVersion = req.pin && !req.constraint.startsWith('===');
      const includeLocal = comparePublicVersion && req.pin.includes('+');
      const pinKey = comparePublicVersion ? pythonVersionKey(req.pin, includeLocal) : version;
      const matching = local.filter(item => (comparePublicVersion ? pythonVersionKey(item.version, includeLocal) : item.version) === pinKey);

      const record = { ecosystem: 'python', name: req.name, version, source: filename, scope };

      if (matching.length) {
        for (const metadata of matching) {
          const notes = metadata.version === version ? [] : [`Local metadata records the equivalent release ${metadata.version}.`];
          records.push(packageRecord({ ...record, version: metadata.version, license: metadata.license, evidence: [metadata.source], notes }));
        }
      } else {
        const notes = ['Requirement is unresolved. Verify the selected artifact and its license.'];

        if (observed.length) notes.push(`Local metadata reports ${unique(observed.map(item => item.version)).join(', ')} without resolving this requirement.`);
        const requestedVersion = /^[=!~<>]/.test(req.constraint) ? req.constraint : undefined;
        records.push(packageRecord({ ...record, version: version ?? requestedVersion, notes }));
      }
    }
    if (skipped) gaps.push({ code: 'unresolved-python-requirements', source: filename, message: `${filename} contains ${skipped} unprocessed line(s), such as includes, constraints, editable installs or options.` });
  }
  return records;
}

export function detectCargo(root) {
  const lockPath = resolveProjectFile(root, path.join(root, 'Cargo.lock'));

  if (!lockPath) return [];
  const text = fs.readFileSync(lockPath, 'utf8').replace(/\r\n/g, '\n');
  const records = [];
  for (const block of text.split(/\n\[\[package\]\]\n/).slice(1)) {
    const name = block.match(/^name\s*=\s*"([^"]+)"/m)?.[1];
    const version = block.match(/^version\s*=\s*"([^"]+)"/m)?.[1];
    if (!name) continue;
    records.push(packageRecord({
      ecosystem: 'cargo', name, version, license: 'UNKNOWN', source: 'Cargo.lock', scope: 'transitive',
      notes: ['Cargo.lock does not contain license metadata. Resolve with cargo metadata or a registry lookup before release.']
    }));
  }
  return records;
}

export function detectGo(root) {
  const modPath = resolveProjectFile(root, path.join(root, 'go.mod'));

  if (!modPath) return [];
  const text = fs.readFileSync(modPath, 'utf8');
  const records = [];
  let inBlock = false;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === 'require (') { inBlock = true; continue; }
    if (inBlock && line === ')') { inBlock = false; continue; }
    const candidate = inBlock ? line : line.replace(/^require\s+/, '');
    if (!inBlock && candidate === line) continue;
    const match = candidate.match(/^([^\s]+)\s+([^\s]+)(?:\s+\/\/\s+indirect)?$/);
    if (!match) continue;
    records.push(packageRecord({
      ecosystem: 'go', name: match[1], version: match[2], license: 'UNKNOWN', source: 'go.mod', scope: line.includes('indirect') ? 'transitive' : 'runtime',
      notes: ['go.mod does not contain license metadata. Inspect module cache or upstream repository before release.']
    }));
  }
  return records;
}

function hasExecutableInvocation(text, executableNames, shellFile) {
  const executable = executableNames.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const directExecutable = shellFile ? executable : executable.split('|').filter(name => name !== 'convert').join('|');
  const directCommand = new RegExp(`(?:^|[;&|\\n]\\s*|\\$\\(|\`)(?:sudo\\s+)?(?:${directExecutable})(?:\\s|$)`, 'im');
  const processApi = new RegExp(`(?:execFile|exec|spawn|spawnSync|execFileSync|execSync|execa|subprocess\\.(?:run|Popen|call|check_call|check_output)|os\\.system)\\s*\\(\\s*\\[?\\s*['\"](?:${executable})(?:['\"]|\\s)`, 'im');
  const packageInstall = new RegExp(`(?:apt(?:-get)?|apk|yum|dnf|brew|choco|winget)\\s+(?:install|add)\\b[^\\n]*(?:${directExecutable})`, 'im');
  return directCommand.test(text) || processApi.test(text) || packageInstall.test(text);
}

export function detectSystemSignals(root) {
  const signals = [];
  const files = walkFiles(root, (filePath, name) => /^(Dockerfile|docker-compose\.ya?ml|Makefile|.*\.(sh|ps1|cmd|bat|ts|js|mjs|cjs|py))$/i.test(name), { maxDepth: 6, ignored: ['.git', 'node_modules', '.venv', 'venv'] });
  const patterns = [
    { name: 'ghostscript', executables: ['gs', 'ghostscript'] },
    { name: 'ffmpeg', executables: ['ffmpeg'] },
    { name: 'imagemagick', executables: ['magick', 'convert', 'imagemagick'] }
  ];
  for (const filePath of files) {
    let text = '';
    try { text = fs.readFileSync(filePath, 'utf8'); } catch { continue; }
    const shellFile = /^(Dockerfile|docker-compose\.ya?ml|Makefile)$|\.(sh|ps1|cmd|bat)$/i.test(path.basename(filePath));
    for (const pattern of patterns) {
      if (!hasExecutableInvocation(text, pattern.executables, shellFile)) continue;
      signals.push(packageRecord({
        ecosystem: 'system', name: pattern.name, version: 'unknown', license: 'UNKNOWN', source: toPosix(relativeTo(root, filePath)), scope: 'runtime',
        notes: ['Executable or system-package usage signal found. Confirm the installed binary license and whether it is merely invoked as a separate process.']
      }));
    }
  }
  return signals;
}

function inferVendoredLicense(text) {
  const spdx = text.match(/SPDX-License-Identifier:[ \t]*([^\r\n]+)/i)?.[1]?.trim();
  if (spdx) return spdx;
  if (/GNU AFFERO GENERAL PUBLIC LICENSE/i.test(text)) return 'AGPL';
  if (/SERVER SIDE PUBLIC LICENSE|SSPL/i.test(text)) return 'SSPL-1.0';
  if (/GNU LESSER GENERAL PUBLIC LICENSE/i.test(text)) return 'LGPL';
  if (/GNU GENERAL PUBLIC LICENSE/i.test(text)) return 'GPL';
  if (/COMMONS CLAUSE/i.test(text)) return 'Commons Clause';
  if (/BUSINESS SOURCE LICENSE|BUSL/i.test(text)) return 'BUSL';
  if (/ELASTIC LICENSE/i.test(text)) return 'Elastic License';
  return 'UNKNOWN';
}

export function detectVendoredLicenses(root) {
  const vendorNames = new Set(['vendor', 'vendors', 'third_party', 'third-party', 'external', 'externals', 'deps']);
  const files = walkFiles(root, (filePath, name) => {
    if (!/^(LICENSE|LICENSE\..*|COPYING|COPYING\..*|NOTICE|NOTICE\..*)$/i.test(name)) return false;
    const segments = toPosix(relativeTo(root, filePath)).split('/');
    return segments.some((segment) => vendorNames.has(segment.toLowerCase()));
  }, { maxDepth: 10, ignored: ['.git', 'node_modules', '.venv', 'venv'] });
  const records = [];
  for (const filePath of files) {
    let text = '';
    try { text = fs.readFileSync(filePath, 'utf8').slice(0, 300_000); } catch { continue; }
    const license = inferVendoredLicense(text);
    const relative = toPosix(relativeTo(root, filePath));
    records.push(packageRecord({
      ecosystem: 'vendored',
      name: path.basename(path.dirname(filePath)),
      version: 'unknown',
      license,
      source: relative,
      scope: 'vendored',
      evidence: [relative],
      notes: ['License text was detected under a vendored or third-party directory. Confirm provenance and whether this code is compiled, bundled, modified, or unused.']
    }));
  }
  return records;
}

function mergeRecords(records, sbomSource) {
  const map = new Map();
  const scopePriority = { runtime: 5, vendored: 5, optional: 4, peer: 3, transitive: 2, dev: 1, excluded: 0 };
  for (const record of records) {
    const name = record.ecosystem === 'python' ? normalizePythonName(record.name) : record.name.toLowerCase();
    const key = JSON.stringify([record.ecosystem, name, record.version, record.artifact]);
    const previous = map.get(key);
    if (!previous) map.set(key, record);
    else {
      previous.evidence = unique([...previous.evidence, ...record.evidence]);
      previous.notes = unique([...previous.notes, ...record.notes]);
      previous.licenseDeclarations = [...new Map([...previous.licenseDeclarations, ...record.licenseDeclarations].map(entry => [JSON.stringify([entry.source, entry.license]), entry])).values()];

      const explicitRuntime = record.source === sbomSource && record.scope === 'runtime';

      if (explicitRuntime && previous.scope === 'dev') previous.notes.push('The local inventory marks this component as dev, but the supplied SBOM marks it required. Verify its release scope.');

      if ((record.source !== sbomSource || explicitRuntime || previous.scope === 'excluded') && (scopePriority[record.scope] ?? 0) > (scopePriority[previous.scope] ?? 0)) {
        previous.scope = record.scope;
        previous.source = record.source;
      }
      const declarations = new Set(previous.licenseDeclarations.map(item => {
        const text = licenseText(item.license);
        return /(?:LicenseRef|AdditionRef)-/i.test(text) ? text : normalizeLicense(text);
      }).filter(id => id !== 'UNKNOWN'));
      if (declarations.size > 1) {
        previous.license = 'UNKNOWN';
        previous.licenseConflict = true;
        previous.notes = unique([...previous.notes, 'Conflicting local license declarations; inspect the exact locked artifact before choosing a grant.']);
      } else if (!previous.licenseConflict && normalizeLicense(previous.license) === 'UNKNOWN' && normalizeLicense(record.license) !== 'UNKNOWN') previous.license = record.license;
    }
  }
  return [...map.values()];
}

export function detectDependencies(root, npmLock, sbom, warnings = [], gaps = []) {
  let pythonMetadata;
  const loadPythonMetadata = () => pythonMetadata ??= readInstalledPythonMetadata(root, gaps);
  const alternativeLocks = [];
  for (const entry of readAlternativeLocks(root, warnings, gaps)) {
    alternativeLocks.push(packageRecord(entry));
    if (entry.source !== 'uv.lock' || entry.artifact) continue;
    const installed = loadPythonMetadata().get(normalizePythonName(entry.name)) ?? [];
    for (const item of installed) {
      if (item.version !== entry.version || !/^(?:\.venv|venv)\//.test(item.source)) continue;
      alternativeLocks.push(packageRecord({ ...entry, license: item.license, licenseSource: item.source, evidence: [item.source] }));
    }
  }
  const sbomRecords = readCycloneDx(root, sbom).map(packageRecord);
  const npmRecords = detectNpm(root, npmLock);
  if (!npmLock?.data && !alternativeLocks.some(item => item.source === 'yarn.lock')) {
    const pnpmScopes = new Map();
    for (const entry of alternativeLocks) {
      if (entry.source !== 'pnpm-lock.yaml' || entry.artifact) continue;
      const key = `${entry.name.toLowerCase()}@${entry.version}`;
      pnpmScopes.set(key, (pnpmScopes.get(key) ?? true) && entry.scope === 'dev');
    }
    for (const entry of npmRecords) {
      if (entry.scope === 'transitive' && pnpmScopes.get(`${entry.name.toLowerCase()}@${entry.version}`)) entry.scope = 'dev';
    }
  }
  return mergeRecords([
    ...alternativeLocks,
    ...npmRecords,
    ...detectPython(root, gaps, loadPythonMetadata),
    ...detectCargo(root),
    ...detectGo(root),
    ...detectSystemSignals(root),
    ...detectVendoredLicenses(root),
    ...sbomRecords
  ], sbomRecords[0]?.source);
}
