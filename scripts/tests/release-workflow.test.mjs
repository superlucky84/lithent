import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import { parsers } from 'prettier/plugins/yaml';

// Reuse the pinned, declared formatter's YAML parser. Keep GitHub's "on" key
// as a string and fail on unsupported AST structures rather than misreading it.
async function workflow(name) {
  const ast = await parsers.yaml.parse(
    await readFile(
      new URL(`../../.github/workflows/${name}`, import.meta.url),
      'utf8'
    )
  );
  function value(node) {
    if (!node) return null;
    if (typeof node.value === 'string') return node.value;
    if (node.type === 'document')
      return value(node.children.find(child => child.type === 'documentBody'));
    if (['mapping', 'flowMapping'].includes(node.type))
      return Object.fromEntries(
        node.children.map(item => item.children.map(value))
      );
    if (['sequence', 'flowSequence'].includes(node.type))
      return node.children.map(value);
    assert(
      node.children.length <= 1,
      `Unsupported YAML structure: ${node.type}`
    );
    return value(node.children[0]);
  }
  return value(ast);
}
const evaluate = (expression, context) =>
  Boolean(
    runInNewContext(expression.replace(/^\$\{\{\s*|\s*\}\}$/g, ''), {
      ...context,
      always: () => true,
    })
  );
function context() {
  return {
    github: {
      repository: 'superlucky84/lithent',
      ref: 'refs/heads/main',
      event_name: 'workflow_dispatch',
    },
    vars: { NPM_PUBLISH_ENABLED: 'true' },
    needs: {
      quality: { result: 'success' },
      browser: { result: 'success' },
      gate: { result: 'success' },
      publish: {
        result: 'failure',
        outputs: { receipt_artifact: 'publication-receipt' },
      },
    },
  };
}

test('actual workflow permits publishing only from a manual main run after every validation and preserves partial-failure recording', async () => {
  const config = await workflow('ci.yml');
  assert.deepEqual(config.on.push.branches, ['main']);
  assert(Object.hasOwn(config.on, 'workflow_dispatch'));
  assert.deepEqual(config.jobs.browser.strategy.matrix.browser, [
    'chromium',
    'firefox',
    'webkit',
  ]);
  assert.equal(config.jobs.gate.name, 'CI');
  assert.deepEqual(config.jobs.gate.needs, ['quality', 'browser']);
  assert.deepEqual(config.jobs.publish.needs, ['quality', 'browser', 'gate']);
  assert(evaluate(config.jobs.publish.if, context()));
  for (const mutate of [
    c => {
      c.github.event_name = 'push';
    },
    c => {
      c.github.event_name = 'pull_request';
    },
    c => {
      c.github.repository = 'fork/lithent';
    },
    c => {
      c.github.ref = 'refs/heads/feature';
    },
    c => {
      c.github.ref = 'refs/tags/lithent@1.25.6';
    },
    c => {
      c.vars.NPM_PUBLISH_ENABLED = '';
    },
    ...['quality', 'browser', 'gate'].flatMap(job =>
      ['failure', 'skipped', 'cancelled'].map(result => c => {
        c.needs[job].result = result;
      })
    ),
  ]) {
    const c = context();
    mutate(c);
    assert.equal(evaluate(config.jobs.publish.if, c), false);
  }
  const mainPush = context();
  mainPush.github.event_name = 'push';
  for (const c of [context(), mainPush])
    assert.equal(evaluate(config.concurrency['cancel-in-progress'], c), false);
  const pr = context();
  pr.github.event_name = 'pull_request';
  assert.equal(evaluate(config.concurrency['cancel-in-progress'], pr), true);
  assert.equal(config.jobs.publish.concurrency['cancel-in-progress'], 'false');
  assert(
    evaluate(config.jobs['release-records'].if, context()),
    'Failed publisher with a durable receipt must still record confirmed successes'
  );
  const missing = context();
  missing.needs.publish.outputs.receipt_artifact = '';
  assert.equal(evaluate(config.jobs['release-records'].if, missing), false);
  assert.equal(
    evaluate(config.jobs['release-records'].if, mainPush),
    false,
    'A main merge validates only; tags and docs follow a manual release run'
  );
});

test('browser jobs keep the system packages Playwright installs in a cache', async () => {
  // A slow Ubuntu mirror stopped the job at its time limit twice while
  // `--with-deps` downloaded packages (RELEASING, lithent 1.26.0).
  const job = (await workflow('ci.yml')).jobs.browser;
  const at = name => job.steps.findIndex(step => step.name === name);
  const restore = at('Restore the browser system packages');
  const install = at('Install the browser and its system packages');
  const save = at('Save the browser system packages');
  const tests = job.steps.findIndex(step => step.run === 'pnpm test:e2e');
  assert(restore >= 0 && restore < install, 'restore before the install');
  assert(install < save && save < tests, 'save before the tests can fail');
  assert.equal(job.steps[restore].uses, 'actions/cache/restore@v4');
  assert.equal(job.steps[save].uses, 'actions/cache/save@v4');
  assert.equal(
    job.steps[save].if,
    "needs.quality.outputs.browsers_passed_in == '' && steps.browser-deps-cache.outputs.cache-hit != 'true'"
  );
  const script = job.steps[install].run;
  assert.match(script, /Dir::Cache::Archives "%s\/"/);
  assert.match(script, /APT::Keep-Downloaded-Packages "true"/);
  assert.match(
    script,
    /playwright install --with-deps "\$LITHENT_E2E_BROWSER"/
  );
  assert(
    script.indexOf('Dir::Cache::Archives') <
      script.indexOf('playwright install'),
    'apt is pointed at the cache before Playwright runs it'
  );
  assert(
    Number(job.steps[install]['timeout-minutes']) <
      Number(job['timeout-minutes']),
    'the install step times out before the job, with its own error'
  );
});

test('browser jobs test unless an earlier run passed with the same files', async () => {
  const { quality, browser, gate, publish } = (await workflow('ci.yml')).jobs;
  const find = quality.steps.findIndex(step => step.id === 'content');
  assert.equal(
    quality.steps[find].run,
    'node scripts/ci-browser-proof.mjs',
    'one script decides'
  );
  assert.deepEqual(quality.steps[find].env, {
    GITHUB_TOKEN: '${{ github.token }}',
  });
  assert.equal(quality.steps[find].if, undefined);
  assert(
    find > quality.steps.findIndex(step => step.id === 'bundle'),
    'the names of the built files are known'
  );
  for (const name of ['content', 'browsers_passed_in'])
    assert.equal(
      quality.outputs[name],
      `\${{ steps.content.outputs.${name} }}`
    );

  const runs = (step, browsers_passed_in) =>
    step.if === undefined ||
    evaluate(
      step.if.replace(
        /steps\.browser-deps-cache\.outputs\.cache-hit/,
        "'false'"
      ),
      { needs: { quality: { outputs: { browsers_passed_in } } } }
    );
  const url = 'https://github.com/superlucky84/lithent/actions/runs/1';
  assert.deepEqual(
    browser.steps.filter(step => !runs(step, '')),
    [browser.steps[0]],
    'without an earlier run everything runs'
  );
  assert.deepEqual(
    browser.steps.filter(step => runs(step, url)),
    [browser.steps[0]],
    'nothing but the note runs'
  );
  assert.match(browser.steps[0].run, /\$PASSED_IN/);
  assert.equal(browser.if, undefined, 'a skipped job is no success');

  // Only a run that tested leaves a proof, after the gate has passed.
  const names = gate.steps.map(step => step.name ?? step.uses);
  const reject = names.indexOf(
    'Reject failed, cancelled or skipped mandatory jobs'
  );
  const proof = gate.steps.slice(reject + 1);
  assert.equal(proof.length, 2);
  for (const step of proof) {
    assert.equal(step.if, "needs.quality.outputs.browsers_passed_in == ''");
    assert.equal(step['continue-on-error'], 'true');
  }
  assert.equal(gate.steps[reject]['continue-on-error'], undefined);
  assert.equal(
    proof[1].with.name,
    'browsers-passed-${{ needs.quality.outputs.content }}'
  );
  assert.equal(proof[1].with.overwrite, 'true', 'a run can be repeated');
  assert.doesNotMatch(JSON.stringify(publish), /browsers_passed_in/);
});

test('workflow wiring keeps original-attempt artifacts and restricts privilege to the two release jobs', async () => {
  const config = await workflow('ci.yml');
  assert.deepEqual(config.permissions, { contents: 'read' });
  assert.deepEqual(config.jobs.publish.permissions, {
    contents: 'read',
    'id-token': 'write',
  });
  assert.deepEqual(config.jobs['release-records'].permissions, {
    contents: 'write',
    actions: 'write',
  });
  assert.equal(
    config.jobs.quality.outputs.build_artifact,
    '${{ steps.bundle.outputs.artifact }}'
  );
  for (const name of ['browser', 'publish', 'release-records']) {
    const job = config.jobs[name];
    const download = job.steps.find(
      step => step.uses === 'actions/download-artifact@v4'
    );
    assert.equal(
      download.with.name,
      '${{ needs.quality.outputs.build_artifact }}'
    );
    if (name !== 'browser') {
      assert.equal(job.environment, 'npm');
      assert(
        job.steps.some(
          step => step.run === 'pnpm install --frozen-lockfile --ignore-scripts'
        )
      );
      assert.equal(job.env.GH_TOKEN, undefined);
    }
  }
  assert.deepEqual(config.jobs.quality.permissions, {
    contents: 'read',
    actions: 'read',
  });
  for (const name of ['browser', 'gate'])
    assert.equal(config.jobs[name].permissions, undefined);
  const receipts = config.jobs['release-records'].steps.find(
    step => step.with?.pattern
  );
  assert.equal(
    receipts.with.pattern,
    'release-results-${{ github.run_id }}-*-${{ github.sha }}'
  );
  assert.equal(receipts.with['merge-multiple'], 'false');
  const docs = await workflow('docs.yml');
  assert.equal(docs.on.workflow_dispatch.inputs.release_sha.type, 'string');
  assert(
    docs.jobs.deploy.steps.some(
      step =>
        step.env?.RELEASE_SHA === '${{ inputs.release_sha }}' &&
        step.run.includes('"$RELEASE_SHA" != "$GITHUB_SHA"')
    )
  );
});
