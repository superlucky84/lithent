import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readJson } from './artifact-utils.mjs';
import { GitHubReleaseApi } from './github-release-api.mjs';

// The browser tests of a pull request need not run again on main for the same
// files (docs/reliability DC-33). A run that passed in every browser leaves an
// artifact named after its files, and a later run of main looks for that name.

const workflow = '.github/workflows/ci.yml';
// These hold the commit and the time of a run, so they differ in every build.
const records = new Set([
  'artifacts/release/manifest.json',
  'artifacts/release-plan.json',
  'artifacts/release-plan.md',
  'artifacts/release-consumers.json',
]);

/** Names the files that a run tests: those of its commit and of its build. */
export function contentOf(tree, files) {
  const built = Object.keys(files)
    .filter(name => !records.has(name))
    .sort()
    .map(name => [name, files[name].sha256]);
  if (!/^[a-f0-9]{40}$/.test(tree) || !built.length)
    throw new Error('A browser run needs a source tree and built files');
  return createHash('sha256')
    .update(JSON.stringify([tree, built]))
    .digest('hex');
}

/** The run in which the same files passed in every browser, or null. */
export async function findBrowserRun({ github, content, commits }) {
  const name = `browsers-passed-${content}`;
  const found = await github.request(
    `actions/artifacts?per_page=100&name=${name}`
  );
  for (const artifact of found?.artifacts ?? []) {
    const { id, head_sha } = artifact.workflow_run ?? {};
    if (
      artifact.name !== name ||
      artifact.expired ||
      !commits.includes(head_sha)
    )
      continue;
    // A later attempt of the run can have failed.
    const run = await github.request(`actions/runs/${id}`);
    if (run?.path === workflow && run.conclusion === 'success') return id;
  }
  return null;
}

/** What the browser jobs of a run have to know. No run: they test. */
export async function browserProof({ event, content, commits, github, log }) {
  // A pull request is always tested.
  if (event === 'pull_request') return null;
  try {
    return await findBrowserRun({ github: github(), content, commits });
  } catch (error) {
    log(`Could not look for an earlier browser run: ${error.message}`);
    return null;
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const repo = fileURLToPath(new URL('../', import.meta.url));
  const git = (...args) =>
    execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
  const { env } = process;
  const { files } = await readJson(
    resolve(repo, 'artifacts/build-manifest.json')
  );
  const content = contentOf(git('rev-parse', 'HEAD^{tree}'), files);
  const id = await browserProof({
    event: env.GITHUB_EVENT_NAME,
    content,
    // The commit and its parents: a merge has the head of its pull request.
    commits: git('rev-list', '--parents', '-n', '1', 'HEAD').split(' '),
    github: () =>
      new GitHubReleaseApi({
        repository: env.GITHUB_REPOSITORY,
        token: env.GITHUB_TOKEN,
      }),
    log: console.log,
  });
  const run = id
    ? `https://github.com/${env.GITHUB_REPOSITORY}/actions/runs/${id}`
    : '';
  console.log(
    run
      ? `These files passed in every browser in ${run}`
      : 'The browser tests run for these files'
  );
  if (env.GITHUB_OUTPUT)
    await appendFile(
      env.GITHUB_OUTPUT,
      `content=${content}\nbrowsers_passed_in=${run}\n`
    );
}
