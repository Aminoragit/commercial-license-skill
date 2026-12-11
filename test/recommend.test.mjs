import test from 'node:test';
import assert from 'node:assert/strict';
import { recommendationsFor } from '../src/catalog.mjs';
import { candidateTable } from '../src/candidate-metadata.mjs';
import { recommendAlternatives, searchNpmCandidates } from '../src/registry.mjs';

test('curated candidates respect requested licenses and state verification limits', () => {
  const candidates = recommendationsFor('imagemagick', { allowedLicenses: ['MIT'] });
  assert.deepEqual(candidates.map(item => item.name), ['jimp', 'pngjs']);
  assert.equal(candidates[0].verification, 'unverified');
  assert.deepEqual(recommendationsFor('ghostscript', { allowedLicenses: ['Apache-2.0'] }), []);
  assert.deepEqual(recommendationsFor('ffmpeg'), []);
  assert.deepEqual(recommendationsFor('mysql'), []);
  assert.deepEqual(recommendationsFor('chart.js', { ecosystem: 'python' }), []);
  const [python] = recommendationsFor('FuzzyWuzzy', { ecosystem: 'python', allowedLicenses: ['MIT'] });
  assert.equal(python.name, 'thefuzz');
  assert.equal(python.verification, 'unverified');
  assert.match(candidateTable([python]).at(-1), /\| MIT \| - \| - \| - \| https:\/\/github\.com\/seatgeek\/thefuzz \|/);
  assert.deepEqual(recommendationsFor('fuzzywuzzy', { ecosystem: 'npm' }), []);
});

test('online discovery filters self, unknown and disallowed candidates', async t => {
  const previous = globalThis.fetch;
  t.after(() => { globalThis.fetch = previous; });
  const body = {
    'https://registry.npmjs.org/good': { 'dist-tags': { latest: '2' }, time: { '2': '2026-08-01T08:01:00Z' }, versions: { '2': { repository: { url: 'git+https://github.com/example/widget.git' } } } },
    'https://api.github.com/repos/example/widget': { stargazers_count: 0 },
    'https://pypi.org/pypi/thefuzz/json': { info: { version: '0.22.1' }, urls: [{ upload_time_iso_8601: '2024-01-19T10:00:00Z' }] }
  };
  const objects = [
    { package: { name: 'original', version: '1', license: 'MIT' } },
    { package: { name: 'good', version: '2', license: 'MIT', description: 'Image processing library' } },
    { package: { name: 'other-domain', version: '1', license: 'MIT', description: 'Image slideshow application', links: { repository: 'https://github.com.example.invalid/pretend/project' } } },
    { package: { name: 'other', license: 'Apache-2.0' } },
    { package: { name: 'unclear' } },
    { package: { name: 'trick', license: '(MIT OR Apache-2.0) AND GPL-3.0-only' } }
  ];
  globalThis.fetch = async url => {
    const target = new URL(url);
    if (target.pathname === '/-/v1/search') return { ok: true, json: async () => ({ objects }) };
    return { ok: Object.hasOwn(body, target.href), json: async () => body[target.href] };
  };
  const candidates = await searchNpmCandidates('image processing not:deprecated', { excludeName: 'original', allowedLicenses: ['MIT'] });
  assert.deepEqual(candidates.map(item => item.name), ['good']);
  assert.equal(candidates[0].verification, 'metadata-only');
  assert.deepEqual(candidates[0].matchedQueryTerms, ['image', 'processing']);
  assert.deepEqual([candidates[0].licenseReleasedAt, candidates[0].latestUpdatedAt, candidates[0].stars, candidates[0].githubUrl], [null, '2026-08-01', 0, 'https://github.com/example/widget']);
  const explicit = await searchNpmCandidates('ORIGINAL', { excludeName: 'original', allowedLicenses: ['MIT'] });
  assert.deepEqual(explicit, []);
  const implicit = await searchNpmCandidates('original', { excludeName: 'original', allowedLicenses: ['MIT'], matchQuery: false });
  assert.deepEqual(implicit.map(item => item.name), ['good', 'other-domain']);
  assert.equal(implicit[1].githubUrl, null);
  assert.equal(implicit[1].stars, null);
  const { curated } = await recommendAlternatives('fuzzywuzzy', { online: true, query: 'best match' });
  assert.equal(curated[0].latestUpdatedAt, '2024-01-19');
  assert.equal(curated[0].stars, null);
});
