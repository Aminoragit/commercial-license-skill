import assert from 'node:assert/strict';
import path from 'node:path';
import { readJson, relativeTo, resolveProjectFile, toPosix } from './utils.mjs';

const ecosystems = new Map([['npm', 'npm'], ['pypi', 'python'], ['cargo', 'cargo'], ['golang', 'go']]);
const packageUrl = /^pkg:([a-z0-9.-]+)\/(@?[^@?#]+)(?:@([^?#]+))?(?:\?([^#]+))?(?:#(.+))?$/i;

function packageIdentity(component, notes) {
  const name = component.group ? `${component.group}/${component.name}` : component.name;
  const fallback = { ecosystem: 'sbom', name, version: component.version };

  if (component.purl === undefined) return fallback;

  try {
    assert.match(component.purl, packageUrl);
    const [, type, encodedName, encodedVersion, qualifiers, subpath] = component.purl.match(packageUrl);
    const normalizedType = type.toLowerCase();
    const ecosystem = ecosystems.get(normalizedType) ?? normalizedType;
    const version = encodedVersion ? decodeURIComponent(encodedVersion) : component.version;

    if (encodedVersion && component.version && version !== component.version) {
      notes.push('Component version differs from the package URL. Its evidence was kept separate from local inventory.');

      return fallback;
    }

    let qualifiedName = decodeURIComponent(encodedName);

    if (qualifiers) qualifiedName += `?${qualifiers}`;

    if (subpath) qualifiedName += `#${decodeURIComponent(subpath)}`;

    return { ecosystem, name: qualifiedName, version };
  } catch {
    notes.push('Invalid package URL. Its evidence was kept separate from local inventory.');

    return fallback;
  }
}

export function readCycloneDx(root, requestedPath) {
  if (requestedPath === undefined) return [];
  assert.match(requestedPath, /\S/, 'SBOM path must be a non-empty string');
  const filePath = path.resolve(root, requestedPath);
  const file = resolveProjectFile(root, filePath);

  if (!file) throw new Error('SBOM file was not found within the scan root');
  const source = toPosix(relativeTo(root, filePath));
  let bom;

  try {
    bom = readJson(file);
  } catch {
    throw new Error(`Cannot read the CycloneDX JSON inventory ${source}`);
  }

  if (bom?.bomFormat !== 'CycloneDX' || !Array.isArray(bom.components)) throw new Error(`Expected a CycloneDX JSON component inventory in ${source}`);

  const records = [];
  const pending = bom.components.map(component => ({ component, inheritedExclusion: false })).reverse();

  while (pending.length) {
    const { component, inheritedExclusion } = pending.pop();
    assert.match(component?.name, /\S/, `Invalid component name in ${source}`);

    if (component.version !== undefined) assert.match(component.version, /\S/, `Invalid component version in ${source}`);

    if (component.group !== undefined) assert.match(component.group, /\S/, `Invalid component group in ${source}`);
    const excluded = component.scope === undefined ? inheritedExclusion : component.scope === 'excluded';

    if (component.components !== undefined) {
      if (!Array.isArray(component.components)) throw new Error(`Invalid nested component list in ${source}`);

      for (let index = component.components.length - 1; index >= 0; index -= 1) pending.push({ component: component.components[index], inheritedExclusion: excluded });
    }

    const notes = ['Supplied CycloneDX declaration. Verify the exact artifact and license terms before release.'];
    const identity = packageIdentity(component, notes);
    const licenses = component.licenses ?? [];

    if (!Array.isArray(licenses)) throw new Error(`Invalid component license list in ${source}`);

    if (licenses.length > 1) notes.push('The SBOM does not establish how its separate license entries combine.');
    const declaredScope = component.scope;
    const scope = excluded ? 'excluded' : declaredScope === 'required' ? 'runtime' : declaredScope === 'optional' ? 'optional' : 'transitive';

    for (const declaration of licenses.length ? licenses : [null]) {
      const license = declaration?.expression ?? declaration?.license?.id ?? declaration?.license?.name ?? 'UNKNOWN';
      assert.match(license, /\S/, `Invalid license declaration in ${source}`);
      records.push({ ...identity, license, source, evidence: [source], scope, notes });
    }
  }

  return records;
}
