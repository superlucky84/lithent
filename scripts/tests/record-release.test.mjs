import assert from 'node:assert/strict';
import { test } from 'node:test';
import { recordReleaseResults } from '../record-release.mjs';
import { GitHubReleaseApi } from '../github-release-api.mjs';

function fixture() {
  const source = { revision: 'a'.repeat(40), dirty: false };
  const items = ['lithent', '@lithent/hmr-parser'].map((name, index) => ({
    name,
    version: '1.0.1',
    archive: 'package-' + index + '.tgz',
    size: 10,
    sha256: String(index).repeat(64),
    integrity: 'sha512-fixture-' + index,
  }));
  const inputs = {
    plan: {
      source,
      repository: 'superlucky84/lithent',
      packages: items.map(item => ({
        name: item.name,
        version: item.version,
        baseline: '1.0.0',
      })),
    },
    artifacts: new Map(items.map(item => [item.name, item])),
  };
  const row = item => ({
    name: item.name,
    version: item.version,
    status: 'published',
    registryIntegrity: item.integrity,
    artifact: Object.fromEntries(
      ['archive', 'size', 'sha256', 'integrity'].map(field => [
        field,
        item[field],
      ])
    ),
  });
  const receipt = {
    schemaVersion: 1,
    repository: inputs.plan.repository,
    run: { id: '123', attempt: 1 },
    source,
    status: 'failed',
    planSha256: 'b'.repeat(64),
    manifestSha256: 'c'.repeat(64),
    packages: items.map(row),
  };
  const tags = new Map();
  const calls = [];
  const snapshots = [];
  const github = {
    async ensureTag(tag, sha) {
      calls.push(['tag', tag, sha]);
      if (tags.has(tag) && tags.get(tag) !== sha) throw Error('Tag conflict');
      const state = tags.has(tag) ? 'existing' : 'created';
      tags.set(tag, sha);
      return state;
    },
    async dispatchDocs(tag, sha) {
      calls.push(['docs', tag, sha]);
    },
  };
  const options = {
    inputs,
    receipts: [receipt],
    runId: '123',
    github,
    registry: {
      getVersion: async name => ({
        dist: { integrity: inputs.artifacts.get(name).integrity },
      }),
    },
    persist: async value => {
      snapshots.push(value);
    },
    wait: async () => {},
  };
  return { items, receipt, options, calls, tags, snapshots };
}

test('partial publication receipts tag only confirmed packages, and aggregate original successes across rerun attempts', async () => {
  const f = fixture();
  f.receipt.packages[1].status = 'failed';
  const retry = structuredClone(f.receipt);
  retry.run.attempt = 2;
  retry.status = 'passed';
  retry.packages[0].status = 'skipped';
  retry.packages[1].status = 'published';
  f.options.receipts.push(retry);
  const results = await recordReleaseResults(f.options);
  assert.equal(results.status, 'passed');
  assert.equal(results.packages.length, 2);
  assert.deepEqual(f.calls, [
    ['tag', 'lithent@1.0.1', 'a'.repeat(40)],
    ['docs', 'lithent@1.0.1', 'a'.repeat(40)],
    ['tag', '@lithent/hmr-parser@1.0.1', 'a'.repeat(40)],
  ]);
  assert.equal(results.packages[0].docsDispatch, 'accepted');
  assert.equal(
    (await recordReleaseResults(f.options)).packages[0].tagResult,
    'existing'
  );
});

test('unconfirmed original attempts recover tags and docs even when the retry only skips the existing version', async () => {
  const f = fixture();
  f.receipt.packages[0].status = 'unconfirmed';
  delete f.receipt.packages[0].registryIntegrity;
  const retry = structuredClone(f.receipt);
  retry.run.attempt = 2;
  retry.status = 'passed';
  retry.packages.forEach(row => {
    row.status = 'skipped';
  });
  f.options.receipts.push(retry);
  const result = await recordReleaseResults(f.options);
  assert.equal(result.packages.length, 2);
  assert.equal(result.packages[0].recoveredUnconfirmed, true);
  assert.equal(result.packages[0].docsDispatch, 'accepted');
  assert.deepEqual(f.calls[0], ['tag', 'lithent@1.0.1', 'a'.repeat(40)]);
  assert.equal(f.tags.size, 2);
  const confirmed = structuredClone(f.receipt);
  confirmed.run.attempt = 3;
  confirmed.packages[0].status = 'published';
  confirmed.packages[0].registryIntegrity = f.items[0].integrity;
  f.options.receipts.push(confirmed);
  for (const receipts of [
    f.options.receipts,
    [...f.options.receipts].reverse(),
  ]) {
    const preferred = await recordReleaseResults({ ...f.options, receipts });
    assert.equal(preferred.packages[0].recoveredUnconfirmed, undefined);
    assert.equal(preferred.packages[0].tagResult, 'existing');
  }
});

test('unconfirmed registry errors, missing versions and conflicting bytes fail visibly while independent successes are recorded', async () => {
  for (const fault of ['HTTP 503', 'missing', 'conflict']) {
    const f = fixture();
    f.receipt.packages[0].status = 'unconfirmed';
    delete f.receipt.packages[0].registryIntegrity;
    const read = f.options.registry.getVersion;
    f.options.registry.getVersion = async name => {
      if (name !== 'lithent') return read(name);
      if (fault === 'HTTP 503') throw Error('Registry HTTP 503');
      return fault === 'missing'
        ? null
        : { dist: { integrity: 'other bytes' } };
    };
    await assert.rejects(
      () => recordReleaseResults(f.options),
      /recording failed/
    );
    const result = f.snapshots.at(-1);
    assert.equal(result.status, 'failed');
    assert.equal(result.packages[0].status, 'failed');
    assert.equal(result.packages[1].status, 'tagged');
    assert(!f.calls.some(call => call[0] === 'docs'));
    assert(!f.tags.has('lithent@1.0.1'));
    f.options.registry.getVersion = read;
    const retry = await recordReleaseResults(f.options);
    assert.equal(retry.packages[0].recoveredUnconfirmed, true);
    assert.equal(retry.packages[1].tagResult, 'existing');
  }
});

test('an unconfirmed version that npm serves only later is tagged in the same recording run', async () => {
  const f = fixture();
  f.receipt.packages[0].status = 'unconfirmed';
  delete f.receipt.packages[0].registryIntegrity;
  const read = f.options.registry.getVersion;
  let hidden = 3;
  f.options.registry.getVersion = async name =>
    name === 'lithent' && hidden-- > 0 ? null : read(name);
  const waits = [];
  f.options.wait = async ms => {
    waits.push(ms);
  };
  const result = await recordReleaseResults(f.options);
  assert.equal(result.status, 'passed');
  assert.equal(result.packages[0].status, 'tagged');
  assert.equal(result.packages[0].recoveredUnconfirmed, true);
  assert.equal(result.packages[0].docsDispatch, 'accepted');
  assert.deepEqual(waits, [10_000, 10_000, 10_000]);
});

test('unconfirmed recovery rejects other runs, sources and archives before any tag or docs write', async () => {
  for (const mutate of [
    f => {
      f.receipt.run.id = 'another-run';
    },
    f => {
      f.receipt.source = { revision: 'b'.repeat(40), dirty: false };
    },
    f => {
      f.receipt.source = { revision: 'a'.repeat(40), dirty: true };
    },
    f => {
      f.receipt.packages[0].artifact.sha256 = 'other';
    },
    f => {
      f.receipt.packages[0].artifact.integrity = 'other';
    },
    f => {
      f.receipt.packages[0].version = '1.0.2';
    },
  ]) {
    const f = fixture();
    f.receipt.packages[0].status = 'unconfirmed';
    delete f.receipt.packages[0].registryIntegrity;
    mutate(f);
    await assert.rejects(() => recordReleaseResults(f.options));
    assert.deepEqual(f.calls, []);
  }
});

test('receipt run/SHA/content/version mismatches prevent all tag and docs writes', async () => {
  for (const mutate of [
    f => {
      f.receipt.run.id = 'other';
    },
    f => {
      f.receipt.source.revision = 'b'.repeat(40);
      f.options.inputs.plan.source = { revision: 'a'.repeat(40), dirty: false };
    },
    f => {
      f.receipt.source.dirty = true;
    },
    f => {
      f.receipt.packages[0].registryIntegrity = 'other';
    },
    f => {
      f.receipt.packages[0].artifact.sha256 = 'other';
    },
    f => {
      f.receipt.packages[0].version = '1.0.2';
    },
    f => {
      f.receipt.packages[0].name = 'private-workspace';
    },
    f => {
      f.receipt.repository = 'fork/lithent';
    },
  ]) {
    const f = fixture();
    mutate(f);
    await assert.rejects(() => recordReleaseResults(f.options));
    assert.deepEqual(f.calls, []);
  }
});

test('tag conflict or registry mismatch fails visibly while independent confirmed packages still get recorded', async () => {
  for (const conflict of [false, true]) {
    const f = fixture();
    if (conflict) f.tags.set('lithent@1.0.1', 'b'.repeat(40));
    else
      f.options.registry.getVersion = async name => ({
        dist: {
          integrity: name === 'lithent' ? 'wrong' : f.items[1].integrity,
        },
      });
    await assert.rejects(
      () => recordReleaseResults(f.options),
      /recording failed/
    );
    assert.equal(f.snapshots.at(-1).status, 'failed');
    assert.equal(f.snapshots.at(-1).packages[0].status, 'failed');
    assert.equal(f.snapshots.at(-1).packages[1].status, 'tagged');
    assert(!f.calls.some(call => call[0] === 'docs'));
  }
});

test('docs dispatch failure is retained separately from tag creation and can be retried without moving tags', async () => {
  const f = fixture();
  f.options.github.dispatchDocs = async () => {
    throw Error('GitHub HTTP 403');
  };
  await assert.rejects(() => recordReleaseResults(f.options));
  assert.equal(f.snapshots.at(-1).packages[0].tagResult, 'created');
  assert.match(f.snapshots.at(-1).packages[0].error, /403/);
  f.options.github.dispatchDocs = async () => {};
  assert.equal(
    (await recordReleaseResults(f.options)).packages[0].tagResult,
    'existing'
  );
});

test('zero confirmed publications never create tags or dispatch docs', async () => {
  for (const status of ['skipped', 'pending', 'failed', 'publishing']) {
    const f = fixture();
    f.receipt.packages.forEach(row => {
      row.status = status;
    });
    assert.equal((await recordReleaseResults(f.options)).packages.length, 0);
    assert.deepEqual(f.calls, []);
  }
});

test('GitHub adapter confirms scoped/annotated tags, never forces conflicts, and explicitly dispatches docs at the publication SHA', async () => {
  const requests = [];
  let reference = null;
  const revision = 'a'.repeat(40);
  const api = new GitHubReleaseApi({
    repository: 'superlucky84/lithent',
    token: 'fixture-only',
    fetchImpl: async (url, options) => {
      requests.push({
        url,
        method: options.method,
        body: options.body && JSON.parse(options.body),
      });
      const data = options.method === 'GET' ? reference : {};
      if (options.method === 'POST' && url.endsWith('/git/refs'))
        reference = {
          object: { type: 'commit', sha: JSON.parse(options.body).sha },
        };
      const status =
        options.method === 'GET' && !data
          ? 404
          : url.endsWith('/dispatches')
            ? 204
            : 200;
      return { status, ok: status < 400, json: async () => data };
    },
  });
  assert.equal(
    await api.ensureTag('@lithent/hmr-parser@0.2.4', revision),
    'created'
  );
  assert.equal(
    await api.ensureTag('@lithent/hmr-parser@0.2.4', revision),
    'existing'
  );
  await assert.rejects(
    () => api.ensureTag('@lithent/hmr-parser@0.2.4', 'b'.repeat(40)),
    /another SHA/
  );
  await api.dispatchDocs('lithent@1.25.6', revision);
  assert.equal(
    requests.filter(request => request.url.endsWith('/git/refs')).length,
    1
  );
  assert(
    requests.some(request =>
      request.url.includes('/git/ref/tags/%40lithent/hmr-parser%400.2.4')
    )
  );
  assert.deepEqual(requests.at(-1).body, {
    ref: 'lithent@1.25.6',
    inputs: { release_sha: revision },
  });
  assert(requests.every(request => request.method !== 'PATCH'));
  const annotated = new GitHubReleaseApi({
    repository: 'superlucky84/lithent',
    token: 'fixture-only',
    fetchImpl: async url => ({
      status: 200,
      ok: true,
      json: async () => ({
        object: {
          type: url.includes('/git/tags/') ? 'commit' : 'tag',
          sha: revision,
        },
      }),
    }),
  });
  assert.equal(await annotated.tagCommit('lithent@1.25.6'), revision);
});

test('GitHub adapter reads a new tag again until GitHub serves it, and gives up after the window', async () => {
  const revision = 'a'.repeat(40);
  // createStatus: answer to the create call; createdAfter: GET answers 404
  // this many times after a create call before the tag shows up.
  const lagging = ({ createStatus = 201, createdAfter, createsTag = true }) => {
    const state = { reference: null, hidden: 0, reads: 0, waits: [] };
    state.api = new GitHubReleaseApi({
      repository: 'superlucky84/lithent',
      token: 'fixture-only',
      tagAttempts: 4,
      tagDelayMs: 25,
      wait: async ms => {
        state.waits.push(ms);
      },
      fetchImpl: async (url, options) => {
        if (options.method === 'POST') {
          if (createsTag) {
            state.reference = {
              object: { type: 'commit', sha: JSON.parse(options.body).sha },
            };
            state.hidden = createdAfter;
          }
          return {
            status: createStatus,
            ok: createStatus < 400,
            json: async () => ({}),
          };
        }
        state.reads++;
        const visible = state.reference && state.hidden-- <= 0;
        return {
          status: visible ? 200 : 404,
          ok: visible,
          json: async () => state.reference,
        };
      },
    });
    return state;
  };

  const late = lagging({ createdAfter: 2 });
  assert.equal(await late.api.ensureTag('lithent@1.0.1', revision), 'created');
  assert.deepEqual(late.waits, [25, 25]);
  assert.equal(late.reads, 4); // the first lookup, then three after creation

  const never = lagging({ createdAfter: Infinity });
  await assert.rejects(
    () => never.api.ensureTag('lithent@1.0.1', revision),
    /Release tag was not confirmed: lithent@1\.0\.1/
  );
  assert.deepEqual(never.waits, [25, 25, 25]);
  assert.equal(never.reads, 5); // the first lookup, then the whole window

  const raced = lagging({ createStatus: 422, createdAfter: 1 });
  assert.equal(
    await raced.api.ensureTag('lithent@1.0.1', revision),
    'existing'
  );
  assert.deepEqual(raced.waits, [25]);

  const refused = lagging({ createStatus: 403, createsTag: false });
  await assert.rejects(
    () => refused.api.ensureTag('lithent@1.0.1', revision),
    /GitHub POST git\/refs: HTTP 403/
  );
  assert.deepEqual(refused.waits, [25, 25, 25]);

  const elsewhere = lagging({ createdAfter: 1 });
  elsewhere.api.fetchImpl = async (url, options) => {
    if (options.method === 'POST')
      return { status: 201, ok: true, json: async () => ({}) };
    elsewhere.reads++;
    const visible = elsewhere.reads > 2;
    return {
      status: visible ? 200 : 404,
      ok: visible,
      json: async () => ({ object: { type: 'commit', sha: 'b'.repeat(40) } }),
    };
  };
  await assert.rejects(
    () => elsewhere.api.ensureTag('lithent@1.0.1', revision),
    /Release tag was not confirmed/
  );
  assert.deepEqual(elsewhere.waits, [25]);
});
