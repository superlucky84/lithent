#!/usr/bin/env node
// Writes the placeholder version of a package that is in
// .github/release-policy.json but not yet on npm (RELEASING.md, "새 패키지의
// 첫 발행"). npm sets up a trusted publisher only for a package it already
// has, so a maintainer publishes this 0.0.0 once by hand; then the package's
// baseline goes down to 0.0.0 and CI publishes the real first version with
// provenance, like every other package.
//
//   node scripts/npm-placeholder.mjs @lithent/router /tmp/router-placeholder
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import semver from 'semver';
import { NpmRegistry } from './npm-registry.mjs';
import { releasePolicy } from './release-packages.mjs';

export const placeholderVersion = '0.0.0';

/** The files of the placeholder: a package.json and a README, nothing else. */
export function placeholderFiles(entry, metadata, repository) {
  const later = metadata.version;
  const manifest = {
    name: entry.name,
    version: placeholderVersion,
    description: `Placeholder. Install ${entry.name}@${later} or later.`,
    license: metadata.license,
    repository: {
      type: 'git',
      url: `git+https://github.com/${repository}.git`,
      directory: entry.directory,
    },
    files: ['README.md'],
  };
  const readme = [
    `# ${entry.name} ${placeholderVersion}`,
    '',
    `This version holds no code. It was published once by hand so that npm`,
    `trusted publishing could be set up for a new package. Install`,
    `\`${entry.name}@${later}\` or later.`,
    '',
    `Source: https://github.com/${repository}/tree/main/${entry.directory}`,
    '',
  ].join('\n');
  return {
    'package.json': JSON.stringify(manifest, null, 2) + '\n',
    'README.md': readme,
  };
}

export async function writePlaceholder(
  name,
  outDir,
  {
    root = fileURLToPath(new URL('..', import.meta.url)),
    policy = releasePolicy,
    registry = new NpmRegistry(),
  } = {}
) {
  const entry = policy.packages.find(item => item.name === name);
  if (!entry) throw new Error(`Not in the release policy: ${name}`);
  const metadata = JSON.parse(
    await readFile(join(root, entry.directory, 'package.json'), 'utf8')
  );
  if (metadata.name !== name)
    throw new Error(`Wrong package directory: ${name}`);
  if (metadata.private) throw new Error(`Private package: ${name}`);
  if (!semver.gt(metadata.version, placeholderVersion))
    throw new Error(`Version must be above ${placeholderVersion}: ${name}`);
  if (await registry.request(name))
    throw new Error(`Already on npm, no placeholder needed: ${name}`);
  const files = placeholderFiles(entry, metadata, policy.repository);
  const out = resolve(outDir);
  await mkdir(out, { recursive: true });
  if ((await readdir(out)).length)
    throw new Error(`Output directory is not empty: ${out}`);
  for (const [file, text] of Object.entries(files))
    await writeFile(join(out, file), text);
  return { out, version: metadata.version };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [name, outDir] = process.argv.slice(2);
  if (!name || !outDir) {
    console.error('Usage: node scripts/npm-placeholder.mjs <package> <dir>');
    process.exit(1);
  }
  const { out, version } = await writePlaceholder(name, outDir);
  console.log(`Wrote ${name}@${placeholderVersion} to ${out}. Next:
  cd ${out}
  npm publish --access public
  npm deprecate ${name}@${placeholderVersion} "Placeholder. Install ${version} or later."
Then lower its baseline in .github/release-policy.json to ${placeholderVersion} (RELEASING.md).`);
}
