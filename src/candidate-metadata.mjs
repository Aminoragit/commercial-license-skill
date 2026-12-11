// https://www.apache.org/licenses/LICENSE-2.0 dates the text to January 2004.
const LICENSE_PUBLICATION = new Map([['Apache-2.0', '2004-01']]);

export function githubRepository(repository) {
  const value = typeof repository === 'string' ? repository : repository?.url;
  if (typeof value !== 'string') return null;
  const locator = value.replace(/^(?:(?:git\+)?(?:https?:\/\/|git:\/\/|ssh:\/\/git@|git@)github\.com[/:]|github:)/i, 'github:');
  const match = /^github:([a-z0-9-]+)\/([a-z0-9_.-]+)\/?$/i.exec(locator);
  if (!match) return null;
  const repo = match[2].replace(/\.git$/i, '');
  return repo && repo !== '.' && repo !== '..' ? `https://github.com/${match[1]}/${repo}` : null;
}

export function candidateMetadata(license, repository) {
  return { licenseReleasedAt: LICENSE_PUBLICATION.get(license) ?? null, latestUpdatedAt: null, stars: null, githubUrl: githubRepository(repository) };
}

export function candidateTable(candidates) {
  const cell = value => String(value ?? '-').replace(/[\r\n]+/g, ' ').replaceAll('|', '\\|');
  return [
    '| Candidate | License | License published | Latest package update | Stars | GitHub |',
    '|---|---|---|---|---:|---|',
    ...candidates.map(item => `| ${[`${item.name}${item.version ? `@${item.version}` : ''}`, item.license, item.licenseReleasedAt, item.latestUpdatedAt, item.stars, item.githubUrl].map(cell).join(' | ')} |`)
  ];
}
