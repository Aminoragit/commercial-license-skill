import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { hasLicenseException, parseLicenseExpression } from './license-policy.mjs';
import { resolveProjectFile, toPosix } from './utils.mjs';

const MAX_FILE_BYTES = 1024 * 1024;

function declarationKey(identity, source, expression) {
  const parsed = parseLicenseExpression(expression);
  if (!hasLicenseException(parsed)) return null;
  return JSON.stringify([identity.ecosystem, identity.name, identity.version, identity.artifact ?? null, source, parsed]);
}

export function readExceptionEvidence(root, requestedPath) {
  const records = new Map();
  const files = new Set();
  if (requestedPath === undefined) return { records, files };
  const manifest = resolveProjectFile(root, path.resolve(root, requestedPath));
  if (!manifest) throw new Error('Exception evidence manifest was not found within the scan root');
  const canonicalRoot = fs.realpathSync(root);
  files.add(path.resolve(root, path.relative(canonicalRoot, manifest)));
  if (fs.statSync(manifest).size > MAX_FILE_BYTES) throw new Error('Exception evidence manifest exceeds the 1 MiB input limit');
  let data;
  try {
    data = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  } catch (error) {
    throw new Error('Cannot read the exception evidence manifest', { cause: error });
  }
  if (!Array.isArray(data) || !data.length) throw new Error('Expected a non-empty exception evidence array');

  for (const [index, row] of data.entries()) {
    const location = `Exception evidence entry ${index + 1}`;
    const required = ['ecosystem', 'name', 'version', 'source', 'expression', 'textFile', 'sha256'];
    if (required.some(field => typeof row?.[field] !== 'string' || !row[field].trim()) || row.version === 'unknown' || (row.artifact !== undefined && (typeof row.artifact !== 'string' || !row.artifact.trim())) || !/^[a-f0-9]{64}$/i.test(row.sha256)) {
      throw new Error(`${location} requires a component, exact version, declaration source, exception expression, text file and SHA-256`);
    }

    const key = declarationKey(row, row.source, row.expression);
    if (!key) throw new Error(`${location} must contain a license reference or WITH expression`);
    if (records.has(key)) throw new Error(`${location} duplicates an exception evidence declaration`);
    const requestedText = path.resolve(root, row.textFile);
    const file = resolveProjectFile(root, requestedText);
    const receipt = { source: row.source, expression: row.expression, textFile: toPosix(path.relative(root, requestedText)), sha256: row.sha256.toLowerCase(), status: 'missing-text', seen: false };
    if (file) {
      files.add(path.resolve(root, path.relative(canonicalRoot, file)));
      if (fs.statSync(file).size > MAX_FILE_BYTES) throw new Error(`${location} text exceeds the 1 MiB input limit`);
      const content = fs.readFileSync(file);
      const digest = createHash('sha256').update(content).digest('hex');
      receipt.status = digest !== receipt.sha256 ? 'digest-mismatch' : content.toString('utf8').trim() ? 'matched' : 'empty-text';
    }
    records.set(key, receipt);
  }

  return { records, files };
}

export function matchExceptionEvidence(item, evidence) {
  if (!evidence.size) return [];
  const receipts = [];
  const seen = new Set();
  for (const entry of item.licenseDeclarations) {
    let key;
    try { key = declarationKey(item, entry.source, entry.license); } catch { continue; }
    const receipt = evidence.get(key);
    if (!receipt || seen.has(key)) continue;
    seen.add(key);
    receipt.seen = true;
    const { source, expression, textFile, sha256, status } = receipt;
    receipts.push({ source, expression, textFile, sha256, status });
  }
  return receipts;
}
