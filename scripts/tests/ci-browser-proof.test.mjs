import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  browserProof,
  contentOf,
  findBrowserRun,
} from '../ci-browser-proof.mjs';
import { GitHubReleaseApi } from '../github-release-api.mjs';

const tree = 'a'.repeat(40);
const head = '1'.repeat(40);
const merge = '2'.repeat(40);
const file = letter => ({ size: 1, sha256: letter.repeat(64), integrity: '' });
const files = () => ({
  'dist/lithent.mjs': file('a'),
  'artifacts/release/lithent-1.0.0.tgz': file('b'),
  'artifacts/release/manifest.json': file('c'),
  'artifacts/release-plan.json': file('d'),
  'artifacts/release-plan.md': file('e'),
  'artifacts/release-consumers.json': file('f'),
});
const content = contentOf(tree, files());

/** GitHub with one run that passed in every browser. */
const server = ({ artifact, run, more = [] } = {}) => {
  const asked = [];
  const artifacts = [
    ...more,
    {
      name: `browsers-passed-${content}`,
      expired: false,
      workflow_run: { id: 7, head_sha: head },
      ...artifact,
    },
  ];
  const runs = {
    7: { path: '.github/workflows/ci.yml', conclusion: 'success', ...run },
  };
  const github = new GitHubReleaseApi({
    repository: 'superlucky84/lithent',
    token: 'token',
    fetchImpl: async url => {
      const { pathname, searchParams } = new URL(url);
      asked.push(pathname.replace('/repos/superlucky84/lithent/actions/', ''));
      const [, id] = pathname.match(/\/runs\/(\d+)$/) ?? [];
      const body = id ? runs[id] : { artifacts };
      if (!id)
        assert.equal(searchParams.get('name'), `browsers-passed-${content}`);
      return Response.json(body ?? {}, { status: body ? 200 : 404 });
    },
  });
  return { github, asked };
};
const find = options =>
  findBrowserRun({ ...server(options), content, commits: [merge, head] });

test('the name of tested files follows the source and the build, not the run', () => {
  const other = files();
  for (const name of [
    'artifacts/release/manifest.json',
    'artifacts/release-plan.json',
    'artifacts/release-plan.md',
    'artifacts/release-consumers.json',
  ])
    other[name] = file('0');
  assert.equal(contentOf(tree, other), content);
  assert.equal(
    contentOf(tree, Object.fromEntries(Object.entries(files()).reverse())),
    content
  );

  assert.notEqual(contentOf('b'.repeat(40), files()), content);
  for (const change of [
    { 'dist/lithent.mjs': file('0') },
    { 'artifacts/release/lithent-1.0.0.tgz': file('0') },
    { 'dist/more.mjs': file('a') },
  ])
    assert.notEqual(contentOf(tree, { ...files(), ...change }), content);
  const { 'dist/lithent.mjs': moved, ...rest } = files();
  assert.notEqual(contentOf(tree, { ...rest, 'dist/b.mjs': moved }), content);

  assert.throws(() => contentOf('', files()));
  assert.throws(() => contentOf(tree, {}));
  assert.throws(() =>
    contentOf(tree, { 'artifacts/release-plan.json': file('d') })
  );
});

test('an earlier browser run counts only when it passed with the same files in this history', async () => {
  assert.equal(await find(), 7);
  for (const options of [
    { artifact: { name: `browsers-passed-${'0'.repeat(64)}` } },
    { artifact: { expired: true } },
    { artifact: { workflow_run: { id: 7, head_sha: '3'.repeat(40) } } },
    { artifact: { workflow_run: null } },
    { artifact: { workflow_run: { id: 8, head_sha: head } } },
    { run: { conclusion: 'failure' } },
    { run: { conclusion: null } },
    { run: { path: '.github/workflows/other.yml' } },
  ])
    assert.equal(await find(options), null, JSON.stringify(options));
  // A run that does not count hides no other.
  const old = {
    name: `browsers-passed-${content}`,
    expired: true,
    workflow_run: { id: 6, head_sha: head },
  };
  assert.equal(
    await find({ more: [old, { ...old, expired: false }] }),
    7,
    'an expired one, and one whose run is gone'
  );
});

test('the browser tests run for a pull request and when GitHub gives no answer', async () => {
  const lines = [];
  const proof = (event, github) =>
    browserProof({
      event,
      content,
      commits: [merge, head],
      github,
      log: line => lines.push(line),
    });
  for (const event of ['push', 'workflow_dispatch'])
    assert.equal(await proof(event, () => server().github), 7);

  const { github, asked } = server();
  assert.equal(await proof('pull_request', () => github), null);
  assert.deepEqual(asked, []);
  assert.deepEqual(lines, []);

  const answers = [
    async () => new Response('', { status: 403 }),
    async () => new Response('<html>'),
    async () => {
      throw new Error('no network');
    },
  ];
  for (const fetchImpl of answers)
    assert.equal(
      await proof(
        'push',
        () => new GitHubReleaseApi({ repository: 'a/b', token: 't', fetchImpl })
      ),
      null
    );
  assert.equal(
    await proof('push', () => new GitHubReleaseApi({ repository: 'a/b' })),
    null,
    'no token'
  );
  assert.equal(lines.length, 4);
  assert.match(lines[0], /HTTP 403/);
});
