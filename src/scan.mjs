import fs from 'node:fs';
import path from 'node:path';
import { classifyLicense, isAtLeast, LEVEL_ORDER, validateAllowedLicenses } from './license-policy.mjs';
import { recommendationsFor } from './catalog.mjs';
import { candidateTable } from './candidate-metadata.mjs';
import { detectDependencies, readNpmLock } from './detectors.mjs';
import { normalizeLicense, readJson, resolveProjectFile, toPosix } from './utils.mjs';
import { buildSourceIndex, findUsageEvidence } from './usage.mjs';
import { matchExceptionEvidence, readExceptionEvidence } from './exception-evidence.mjs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const packageJson = readJson(path.join(__dirname, '../package.json'), { version: '0.3.0' });
export const CLI_VERSION = packageJson.version ?? '0.3.0';


function loadConfig(root) {
  const file = resolveProjectFile(root, path.join(root, 'commercial-license-skill.config.json'));

  return file ? readJson(file, {}) : {};
}

function deploymentQuestions() {
  return [
    'Is the project distributed to customers, shipped on-premise, embedded in a client/mobile app, or operated only as SaaS?',
    'Is the dependency bundled, statically linked, dynamically linked, modified, imported at runtime, or launched as a separate process?',
    'Does the dependency cross a network boundary or expose functionality to remote users?',
    'Are license files, notices, source-offer obligations, and modification records preserved?'
  ];
}

function rootInventoryGaps(root, npmLock, sbom) {
  const present = name => fs.existsSync(path.join(root, name));
  const gaps = [];
  const unsupported = ['poetry.lock', 'Pipfile.lock', 'pdm.lock', 'bun.lock', 'bun.lockb', 'Gemfile.lock', 'composer.lock', 'mix.lock', 'gradle.lockfile', 'Package.resolved', 'pubspec.lock'];
  if (!present('uv.lock')) unsupported.push('pyproject.toml');
  if (!present('Cargo.lock')) unsupported.push('Cargo.toml');
  for (const source of unsupported.filter(present)) {
    gaps.push({ code: 'unsupported-inventory-input', source, message: `${source} is present but not resolved by this scanner. Inspect it with ecosystem tooling.` });
  }
  if (npmLock.data && (npmLock.data.lockfileVersion === 1 || !npmLock.data.packages)) {
    const label = npmLock.data.lockfileVersion === 1 ? `${npmLock.filename} v1` : npmLock.filename;
    gaps.push({ code: 'unresolved-npm-lock', source: npmLock.filename, message: `${label} does not contain a supported packages mapping. Its transitive entries are not resolved.` });
  }
  const supported = ['package.json', 'pnpm-lock.yaml', 'yarn.lock', 'uv.lock', 'requirements.txt', 'requirements-dev.txt', 'Cargo.lock', 'go.mod'];
  if (!sbom && !npmLock.data?.packages && !supported.some(present) && !gaps.length) {
    gaps.push({ code: 'no-inventory-input', source: '.', message: 'No recognized root dependency inventory was found. Scan the project root with its manifest, lockfile or supplied SBOM.' });
  }
  return gaps;
}

export function scanProject(root, options = {}) {
  const absoluteRoot = path.resolve(root);
  if (!fs.statSync(absoluteRoot).isDirectory()) throw new Error(`Scan root must be a directory: ${absoluteRoot}`);
  const config = loadConfig(absoluteRoot);
  const { records: exceptionEvidence, files: exceptionFiles } = readExceptionEvidence(absoluteRoot, options.exceptionEvidence);
  const profile = options.profile ?? config.profile ?? 'commercial-safe';
  if (profile !== 'commercial-safe') throw new Error(`Unsupported profile: ${profile}. Use allowedLicenses to set explicit license conditions.`);
  const allowedLicenses = validateAllowedLicenses(options.allowedLicenses ?? config.allowedLicenses);
  const maxSnippetLength = Number(options.maxSnippetLength ?? config.maxSnippetLength ?? 240);
  if (!Number.isInteger(maxSnippetLength) || maxSnippetLength < 0 || maxSnippetLength > 10000) throw new Error('maxSnippetLength must be an integer from 0 to 10000');
  const includeDev = Boolean(options.includeDev ?? config.includeDev);
  const ignoredNames = new Set([...(config.ignorePackages ?? []), ...(options.ignorePackages ?? [])].map((value) => String(value).toLowerCase()));
  const sourceIndex = buildSourceIndex(absoluteRoot, { ignored: config.ignorePaths ?? [], excludedFiles: exceptionFiles });
  const npmLock = readNpmLock(absoluteRoot);
  const inventoryWarnings = [];
  const gaps = rootInventoryGaps(absoluteRoot, npmLock, options.sbom);
  const inventory = detectDependencies(absoluteRoot, npmLock, options.sbom, inventoryWarnings, gaps);
  const sbomSource = options.sbom && toPosix(path.relative(absoluteRoot, path.resolve(absoluteRoot, options.sbom)));
  const isExcluded = item => item.scope === 'excluded' || (!includeDev && item.scope === 'dev') || ignoredNames.has(item.name.toLowerCase());
  const excluded = inventory.filter(isExcluded);
  const dependencies = inventory
    .filter(item => !isExcluded(item))
    .map((item) => {
      let assessment = classifyLicense(item.license, { allowedLicenses });

      if (item.version === 'unknown' && assessment.level === 'allow' && item.licenseDeclarations.some(entry => [npmLock.filename, 'pnpm-lock.yaml', 'yarn.lock', 'uv.lock'].includes(entry.source))) {
        assessment = { ...assessment, level: 'review', reason: `The lock declaration lacks a resolved version. ${assessment.reason}` };
      }

      if (sbomSource && assessment.level === 'allow' && item.licenseDeclarations.every(entry => entry.source === sbomSource || normalizeLicense(entry.license) === 'UNKNOWN')) {
        assessment = { ...assessment, level: 'review', reason: `The supplied SBOM is the only license evidence. Verify the selected artifact. ${assessment.reason}` };
      }
      if (item.licenseConflict) {
        const declarations = item.licenseDeclarations.map(entry => classifyLicense(entry.license, { allowedLicenses }));
        const strongest = declarations.sort((a, b) => LEVEL_ORDER[b.level] - LEVEL_ORDER[a.level])[0];
        assessment = { ...strongest, license: 'UNKNOWN', policyMatch: null, selectedLicense: null, level: LEVEL_ORDER[strongest.level] < LEVEL_ORDER.review ? 'review' : strongest.level, reason: `Conflicting license evidence; no grant selected. ${strongest.reason}` };
      }
      const receipts = matchExceptionEvidence(item, exceptionEvidence);
      if (receipts.length) {
        const details = receipts.map(receipt => `${receipt.textFile} [${receipt.status}]`).join(', ');
        assessment.exceptionEvidence = receipts;
        assessment.reason += ` Supplied exception evidence: ${details}. Verify applicability and deployment terms.`;
      }
      const usageEvidence = findUsageEvidence(sourceIndex, item, {
        noSnippets: Boolean(options.noSnippets ?? config.noSnippets),
        maxSnippetLength
      });
      return {
        ...item,
        usageEvidence,
        usageSummary: usageEvidence.length ? `${usageEvidence.length} source reference(s) found` : 'No source import reference found by the lightweight tracer',
        assessment,
        recommendations: assessment.level === 'allow' ? [] : recommendationsFor(item.name, { allowedLicenses, ecosystem: item.ecosystem }),
        nextReview: assessment.level === 'allow' ? [] : deploymentQuestions()
      };
    })
    .sort((a, b) => (LEVEL_ORDER[b.assessment.level] ?? 0) - (LEVEL_ORDER[a.assessment.level] ?? 0) || a.name.localeCompare(b.name));

  const counts = dependencies.reduce((acc, item) => {
    acc[item.assessment.level] = (acc[item.assessment.level] ?? 0) + 1;
    return acc;
  }, { allow: 0, review: 0, high: 0, critical: 0 });
  const unmatchedExceptions = [...exceptionEvidence.values()].filter(receipt => !receipt.seen).length;
  if (unmatchedExceptions) inventoryWarnings.push(`${unmatchedExceptions} supplied exception evidence record(s) did not match an included declaration.`);

  return {
    schemaVersion: '1.0',
    tool: 'commercial-license-skill',
    generatedAt: new Date().toISOString(),
    root: toPosix(absoluteRoot),
    profile,
    policy: { allowedLicenses: allowedLicenses ?? null },
    coverage: {
      complete: false,
      mode: 'bounded-local-triage',
      gaps,
      excluded: excluded.map(item => ({ name: item.name, version: item.version, scope: item.scope })),
      warnings: [
        'Inventory is bounded and rooted at this directory; nested workspace manifests, symlinks, unsupported lockfiles, binary contents and assets without license files may be missed. No findings is not compliance clearance.',
        ...inventoryWarnings,
        ...(options.sbom ? ['The supplied SBOM supplements the local inventory. Its completeness and artifact provenance require independent verification.'] : []),
        ...gaps.map(gap => gap.message)
      ]
    },
    summary: { total: dependencies.length, ...counts },
    notice: 'This report is an engineering triage aid, not legal advice. A license name alone cannot determine obligations. Confirm exact terms, distribution model, linking/bundling, modifications, and notices with qualified counsel before release.',
    dependencies
  };
}

export function shouldFail(report, threshold = 'high') {
  return report.dependencies.some((item) => isAtLeast(item.assessment.level, threshold));
}

export function toSarif(report) {
  const risky = report.dependencies.filter((item) => item.assessment.level !== 'allow');
  const gaps = new Map((report.coverage?.gaps ?? []).map(gap => [gap.message, gap]));
  const warnings = [...(report.coverage?.warnings ?? [])];

  if (report.coverage?.excluded?.length) warnings.push(`The scan excluded ${report.coverage.excluded.length} dependency record(s).`);
  return {
    version: '2.1.0',
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    runs: [{
      tool: { driver: { name: 'commercial-license-skill', version: CLI_VERSION, informationUri: 'https://github.com/Aminoragit/commercial-license-skill' } },
      invocations: [{
        executionSuccessful: true,
        toolExecutionNotifications: warnings.map(text => ({
          level: 'warning', message: { text },
          ...(gaps.has(text) ? { descriptor: { id: gaps.get(text).code }, properties: { source: gaps.get(text).source } } : {})
        }))
      }],
      results: risky.map((item) => ({
        ruleId: `license-${item.assessment.level}`,
        level: item.assessment.level === 'critical' || item.assessment.level === 'high' ? 'error' : 'warning',
        message: { text: `${item.name}@${item.version}: ${item.license}. ${item.assessment.reason}` },
        locations: item.source ? [{ physicalLocation: { artifactLocation: { uri: item.source.split('/').map(encodeURIComponent).join('/') } } }] : [],
        ...(item.recommendations.length ? { properties: { recommendations: item.recommendations } } : {})
      }))
    }]
  };
}

export function renderHuman(report) {
  const lines = [];
  lines.push('CommercialLicenseSkill — commercial-safe dependency triage');
  lines.push(`Root: ${report.root}`);
  lines.push(`Summary: ${report.summary.total} dependencies | critical ${report.summary.critical} | high ${report.summary.high} | review ${report.summary.review} | allow ${report.summary.allow}`);
  if (report.policy.allowedLicenses) lines.push(`Requested licenses: ${report.policy.allowedLicenses.join(', ')}`);
  lines.push(`Coverage: partial local inventory; ${report.coverage.excluded.length} excluded record(s).`);
  lines.push('');
  for (const item of report.dependencies) {
    const marker = item.assessment.level === 'allow' ? '✓' : item.assessment.level === 'review' ? '!' : '✗';
    lines.push(`${marker} [${item.assessment.level.toUpperCase()}] ${item.ecosystem}:${item.name}@${item.version} — ${item.license}`);
    lines.push(`  scope: ${item.scope}; source: ${item.source}`);
    lines.push(`  ${item.assessment.reason}`);
    lines.push(`  usage: ${item.usageSummary}`);
    for (const usage of item.usageEvidence.slice(0, 5)) lines.push(`    - ${usage.file}:${usage.line} [${usage.kind}] ${usage.snippet}`);
    if (item.recommendations.length) {
      lines.push('  alternatives:');
      lines.push(...candidateTable(item.recommendations).map(line => `    ${line}`));
      for (const recommendation of item.recommendations) lines.push(`    - ${recommendation.name} (${recommendation.license}) — ${recommendation.note}`);
    }
    if (item.notes.length) for (const note of item.notes) lines.push(`  note: ${note}`);
  }
  lines.push('');
  for (const warning of report.coverage.warnings) lines.push(`COVERAGE: ${warning}`);
  lines.push(`NOTICE: ${report.notice}`);
  return lines.join('\n');
}

export function writeReport(report, format, outputPath) {
  const value = format === 'sarif' ? JSON.stringify(toSarif(report), null, 2) : format === 'json' ? JSON.stringify(report, null, 2) : renderHuman(report);
  if (outputPath) {
    fs.mkdirSync(path.dirname(path.resolve(outputPath)), { recursive: true });
    fs.writeFileSync(outputPath, `${value}\n`, 'utf8');
  }
  return value;
}



