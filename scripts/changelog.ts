/**
 * CHANGELOG.md for a release:
 *
 *   node scripts/changelog.ts release         what is under "Unreleased" gets the version of package.json and today's date,
 *                                              CITATION.cff and src/version.ts as well (npm version runs this)
 *   node scripts/changelog.ts notes 1.2.3     the text of one version, for the release on GitHub
 */
import { readFileSync, writeFileSync } from 'node:fs';

const at = (name: string) => new URL(`../${name}`, import.meta.url);

/** The text under the heading of a version, without the heading. */
export function notesOf(changelog: string, version: string): string {
  const parts = changelog.split(/^## /m).slice(1);
  const part = parts.find((p) => p.split(/\s/, 1)[0] === version);
  if (part === undefined) throw new Error(`CHANGELOG.md says nothing about ${version}`);
  // links in it are written from the root of the repository
  return part.slice(part.indexOf('\n')).trim().replace(/\]\((?!https?:|#)/g, `](https://github.com/rechenblock/tax-engine/blob/v${version}/`) + '\n';
}

/** "Unreleased" becomes the version; a new empty one stands above it. */
export function released(changelog: string, version: string, date: string): string {
  const open = /^## Unreleased\n([\s\S]*?)(?=^## )/m.exec(changelog);
  const text = open?.[1]?.trim();
  if (!open || !text) throw new Error('Nothing is written under "Unreleased" in CHANGELOG.md');
  return changelog.replace(open[0], () => `## Unreleased\n\n## ${version} – ${date}\n\n${text}\n\n`);
}

if (process.argv[1]?.endsWith('changelog.ts')) {
  const [command, wanted] = process.argv.slice(2);
  const changelog = readFileSync(at('CHANGELOG.md'), 'utf8');
  if (command === 'notes') process.stdout.write(notesOf(changelog, wanted ?? ''));
  else if (command === 'release') {
    const { version } = JSON.parse(readFileSync(at('package.json'), 'utf8')) as { version: string };
    const date = new Date().toISOString().slice(0, 10);
    writeFileSync(at('CHANGELOG.md'), released(changelog, version, date));
    const citation = readFileSync(at('CITATION.cff'), 'utf8');
    writeFileSync(at('CITATION.cff'), citation.replace(/^version: .*$/m, `version: ${version}`).replace(/^date-released: .*$/m, `date-released: ${date}`));
    writeFileSync(at('src/version.ts'), readFileSync(at('src/version.ts'), 'utf8').replace(/ENGINE_VERSION = '[^']*'/, `ENGINE_VERSION = '${version}'`));
  } else {
    console.error('release, or notes <version>');
    process.exit(1);
  }
}
