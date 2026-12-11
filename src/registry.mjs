import { classifyLicense, validateAllowedLicenses } from './license-policy.mjs';
import { CLI_VERSION } from './scan.mjs';
import { recommendationsFor } from './catalog.mjs';
import { candidateMetadata, githubRepository } from './candidate-metadata.mjs';

const headers = { accept: 'application/json', 'user-agent': `commercial-license-skill/${CLI_VERSION}` };

function normalizeRepository(repository) {
  if (!repository) return null;
  const value = typeof repository === 'string' ? repository : repository.url;
  if (!value) return null;
  return String(value).replace(/^git\+/, '').replace(/\.git$/, '');
}

function searchTerms(value) {
  return String(value).toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [];
}

function publishedOn(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString().slice(0, 10) : null;
}

async function optionalJson(url, signal) {
  try {
    const response = await fetch(url, { headers, signal, redirect: 'error' });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

async function enrichCandidate(item, signal, pkg) {
  if (!/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/i.test(item.name)) return item;
  const name = encodeURIComponent(item.name);
  const python = item.ecosystem === 'python';
  const registry = await optionalJson(python ? `https://pypi.org/pypi/${name}/json` : `https://registry.npmjs.org/${name}`, signal);
  const latest = python ? registry?.info?.version : registry?.['dist-tags']?.latest;
  const dates = python ? registry?.urls?.map(file => publishedOn(file.upload_time_iso_8601)).filter(Boolean).sort() : null;
  const latestUpdatedAt = (python ? dates?.at(-1) : publishedOn(registry?.time?.[latest])) ?? publishedOn(pkg?.date);
  const upstream = python ? Object.values(registry?.info?.project_urls ?? {}).map(githubRepository).find(Boolean) : githubRepository(registry?.versions?.[latest]?.repository ?? registry?.repository);
  const githubUrl = item.githubUrl ?? upstream ?? null;
  const repo = githubUrl ? await optionalJson(`https://api.github.com/repos/${githubUrl.slice('https://github.com/'.length)}`, signal) : null;
  const stars = Number.isSafeInteger(repo?.stargazers_count) && repo.stargazers_count >= 0 ? repo.stargazers_count : null;
  return { ...item, latestUpdatedAt, stars, githubUrl };
}

export async function searchNpmCandidates(query, options = {}) {
  validateAllowedLicenses(options.allowedLicenses);
  if (!Number.isFinite(Number(options.size ?? 12))) throw new Error('Candidate size must be a finite number');
  const size = Math.max(1, Math.min(Math.floor(Number(options.size ?? 12)), 30));
  const endpoint = new URL('https://registry.npmjs.org/-/v1/search');
  endpoint.searchParams.set('text', String(query));
  endpoint.searchParams.set('size', String(size));
  const excluded = String(options.excludeName ?? '').toLowerCase();
  const plainQuery = String(query).replace(/(^|\s)-?[a-z][\w-]*:(?:"[^"]*"|\S+)/gi, '$1');
  const terms = options.matchQuery === false ? [] : [...new Set(searchTerms(plainQuery))];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Number(options.timeoutMs ?? 5000));
  try {
    const response = await fetch(endpoint, {
      headers,
      signal: controller.signal
    });
    if (!response.ok) throw new Error(`npm registry returned HTTP ${response.status}`);
    const body = await response.json();
    const candidates = (body.objects ?? []).slice(0, size)
      .map((item) => {
        const pkg = item.package ?? {};
        const assessment = classifyLicense(pkg.license, options);
        const words = new Set(searchTerms([pkg.name, pkg.description, pkg.keywords].join(' ')));
        return { pkg, candidate: {
          name: pkg.name,
          version: pkg.version,
          license: pkg.license ?? 'UNKNOWN',
          description: pkg.description ?? '',
          repository: normalizeRepository(pkg.links?.repository ?? pkg.repository),
          ...candidateMetadata(pkg.license, pkg.links?.repository ?? pkg.repository),
          npm: pkg.links?.npm ?? null,
          score: Number(item.score?.final ?? 0),
          assessment,
          source: 'npm-registry-search',
          verification: 'metadata-only',
          matchedQueryTerms: terms.filter(term => words.has(term)),
          note: 'Discovery candidate only. Verify exact repository license, transitive dependencies, maintenance activity, API fit, and migration tests before adoption.'
        } };
      })
      .filter(({ candidate }) => candidate.name && candidate.name.toLowerCase() !== excluded && candidate.assessment.level === 'allow' && candidate.matchedQueryTerms.length === terms.length)
      .sort((a, b) => b.candidate.score - a.candidate.score);
    return await Promise.all(candidates.map(({ pkg, candidate }) => enrichCandidate(candidate, controller.signal, pkg)));
  } finally {
    clearTimeout(timer);
  }
}

export async function recommendAlternatives(packageName, options = {}) {
  const curated = recommendationsFor(packageName, options);
  if (!options.online) return { curated, discovered: [], onlineError: null };

  const signal = AbortSignal.timeout(5000);
  const [enriched, search] = await Promise.all([
    Promise.all(curated.map(item => enrichCandidate(item, signal))),
    searchNpmCandidates(options.query ?? packageName, { ...options, excludeName: packageName, matchQuery: options.query !== undefined })
      .then(discovered => ({ discovered, onlineError: null }), error => ({ discovered: [], onlineError: error?.message ?? String(error) }))
  ]);
  return { curated: enriched, ...search };
}

