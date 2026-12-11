const CATALOG = {
  'pdfjs-dist': [
    { name: '@opendocsg/pdf2md', license: 'MIT', github: 'opendocsg/pdf2md', note: 'Consider when your actual need is PDF-to-Markdown extraction; verify feature coverage.' },
    { name: 'pdf-lib', license: 'MIT', github: 'Hopding/pdf-lib', note: 'Useful for PDF creation and editing; not a universal parser replacement.' }
  ],
  'ghostscript': [
    { name: 'pdf-lib', license: 'MIT', github: 'Hopding/pdf-lib', note: 'For JavaScript PDF manipulation where rendering is not required.' },
    { name: 'mupdf', license: 'AGPL/commercial', note: 'Not automatically commercial-safe; shown only to prevent unsafe blind substitution.', blocked: true }
  ],
  'imagemagick': [
    { name: 'sharp', license: 'Apache-2.0', github: 'lovell/sharp', note: 'Node image processing backed by libvips; map only the operations your project uses.' },
    { name: 'jimp', license: 'MIT', github: 'jimp-dev/jimp', note: 'Pure-JavaScript image processing. Check the selected plugins and their dependency licenses.' },
    { name: 'pngjs', license: 'MIT', github: 'pngjs/pngjs', note: 'PNG decoding and encoding. For PNG-only nearest-neighbor resizing, test a small application-side resize adapter.' }
  ],
  'chart.js': [
    { name: 'echarts', license: 'Apache-2.0', github: 'apache/echarts', note: 'Alternative charting library; API migration required.' },
    { name: 'recharts', license: 'MIT', github: 'recharts/recharts', note: 'React-oriented alternative; suitable only for React applications.' }
  ],
  'fuzzywuzzy': [
    { name: 'thefuzz', ecosystem: 'python', license: 'MIT', github: 'seatgeek/thefuzz', note: 'For best-match string lookup, compare process.extractOne with fuzz.ratio. Check score thresholds, ties and the selected RapidFuzz wheel.' }
  ]
};

import { classifyLicense, validateAllowedLicenses } from './license-policy.mjs';
import { candidateMetadata } from './candidate-metadata.mjs';

export function recommendationsFor(name, options = {}) {
  validateAllowedLicenses(options.allowedLicenses);
  const ecosystem = ['system', 'vendored'].includes(options.ecosystem) ? 'npm' : options.ecosystem;
  const key = String(name).toLowerCase();
  const direct = Object.hasOwn(CATALOG, key) ? CATALOG[key] : [];
  return direct.filter(item => !item.blocked && (!ecosystem || ecosystem === (item.ecosystem ?? 'npm')) && classifyLicense(item.license, options).level === 'allow').map(({ github, ...item }) => ({
    ...item,
    ...candidateMetadata(item.license, github && `https://github.com/${github}`),
    ecosystem: item.ecosystem ?? 'npm',
    source: 'curated-discovery',
    verification: 'unverified',
    version: null,
    note: `${item.note} Discovery only: verify the selected version, artifact LICENSE/NOTICE, transitives and actual API fit.`
  }));
}

export function catalogEntries() {
  return CATALOG;
}
