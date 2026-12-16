import test from 'node:test';
import assert from 'node:assert/strict';
import { environment, fixture, workflow } from './workflow-fixture.ts';
import { createWorkflowSetup } from '../src/installation/workflow-setup.ts';
import { record } from '../shared/contracts/validation.ts';

const yes = async () => true;
const secret = 'fake-provider-secret';
const existing = { provider: 'openai', mode: 'existing', fields: {}, confirmed: true };
const openai = {
  ...existing,
  mode: 'workload-identity',
  fields: { OPENAI_IDENTITY_PROVIDER_ID: secret, OPENAI_SERVICE_ACCOUNT_ID: secret },
};
for (const [provider, mode, keys] of [
  ['openai', 'workload-identity', ['OPENAI_IDENTITY_PROVIDER_ID', 'OPENAI_SERVICE_ACCOUNT_ID']],
  [
    'anthropic',
    'workload-identity',
    [
      'ANTHROPIC_FEDERATION_RULE_ID',
      'ANTHROPIC_ORGANIZATION_ID',
      'ANTHROPIC_SERVICE_ACCOUNT_ID',
      'ANTHROPIC_WORKSPACE_ID',
    ],
  ],
  ['anthropic', 'api-key', ['ANTHROPIC_API_KEY']],
  ['gemini', 'api-key', ['GEMINI_API_KEY']],
  ['openrouter', 'api-key', ['OPENROUTER_API_KEY']],
  ['openai', 'existing', []],
] as const) {
  test(
    provider + ' ' + mode + ' updates only the selected fields and releases the deployed commit',
    async () => {
      const { setup, render } = fixture(provider);
      const input = {
        provider,
        mode,
        confirmed: true,
        revision: (await setup.status()).revision,
        fields: Object.fromEntries(keys.map((k) => [k, secret])),
      };
      const result = await setup.release(input, yes);
      assert.equal(result.code, 200);
      assert.equal(record(result.body).status, 'building');
      assert.doesNotMatch(JSON.stringify(result), /fake-/);
      const expected = keys.map((key) => ({ key, body: { value: secret } }));
      assert.deepEqual(
        render.writes,
        provider === 'anthropic'
          ? [...expected, { key: 'MODEL_AUTH_MODE', body: { value: mode } }]
          : expected,
      );
      assert.deepEqual(render.releases, [
        { workflowId: workflow.id, commit: environment.RENDER_GIT_COMMIT },
      ]);
      assert.ok(render.reads.every((p) => !p.includes('API_KEY')));
      assert.equal(setup.canEnable, false);
      render.status = 'registering';
      assert.equal((await setup.status()).status, 'registering');
      assert.equal(
        (await setup.release({ ...input, revision: (await setup.status()).revision }, yes)).code,
        409,
      );
      render.status = 'ready';
      assert.equal((await setup.status()).status, 'ready');
      assert.equal(setup.canEnable, true);
      assert.equal((await setup.release(input, yes)).code, 409);
      assert.equal(render.releases.length, 1);
    },
  );
}
test('deployment metadata is required and the browser cannot choose target, revision, or arbitrary variables', async () => {
  assert.equal(
    createWorkflowSetup({ ...environment, RENDER_GIT_COMMIT: 'main' }, 'openai'),
    undefined,
  );
  const { setup, render } = fixture();
  const { revision } = await setup.status();
  for (const change of [
    { confirmed: false },
    { provider: 'gemini' },
    { commit: 'main' },
    { mode: 'api-key' },
    { fields: { BRIDGE_SECRET: secret } },
    { fields: { ...openai.fields, OPENAI_IDENTITY_TOKEN_FILE: 'file' } },
    { fields: { ...openai.fields, OPENAI_SERVICE_ACCOUNT_ID: '' } },
  ]) {
    assert.equal((await setup.release({ ...openai, revision, ...change }, yes)).code, 400);
  }
  assert.deepEqual(render.reads, []);
  for (const patch of [
    { ownerId: 'another' },
    { slug: 'another' },
    { autoDeployTrigger: 'commit' },
    { runCommand: 'another' },
    { buildConfig: { ...workflow.buildConfig, repo: 'https://github.com/demo/other' } },
  ]) {
    render.target = { ...workflow, ...patch };
    assert.equal(
      (await setup.release({ ...openai, revision: (await setup.status()).revision }, yes)).code,
      502,
    );
  }
  render.target = workflow;
  render.provider = 'gemini';
  assert.equal(
    (await setup.release({ ...openai, revision: (await setup.status()).revision }, yes)).code,
    502,
  );
  assert.deepEqual(render.writes, []);
  assert.deepEqual(render.releases, []);
});
test('existing federation prevents an Anthropic API-key switch', async () => {
  const { render, setup } = fixture('anthropic');
  render.federated = true;
  const result = await setup.release(
    {
      provider: 'anthropic',
      mode: 'api-key',
      confirmed: true,
      fields: { ANTHROPIC_API_KEY: secret },
      revision: (await setup.status()).revision,
    },
    yes,
  );
  assert.equal(result.code, 502);
  assert.deepEqual(render.writes, []);
});
test('partial save, authorization loss and uncertain release never retry a mutation or return secrets', async () => {
  for (const failure of ['write', 'revoked', 'release']) {
    const { setup, render } = fixture();
    render.failWrite = failure === 'write' ? 2 : 0;
    render.loseRelease = failure === 'release';
    let count = 0;
    const input = { ...openai, revision: (await setup.status()).revision };
    const result = await setup.release(input, async () => failure !== 'revoked' || ++count < 2);
    assert.equal(result.code, 502);
    assert.doesNotMatch(JSON.stringify(result), /fake-/);
    assert.equal((await setup.status()).status, 'uncertain');
    assert.equal(setup.canEnable, false);
    assert.equal((await setup.release(input, yes)).code, 409);
    assert.equal(render.writes.length, failure === 'revoked' ? 1 : 2);
    assert.equal(render.releases.length, failure === 'release' ? 1 : 0);
  }
});
test('a different Workflow cannot confirm readiness and failed registration stays disabled', async () => {
  const { setup, render } = fixture();
  await setup.release({ ...existing, revision: (await setup.status()).revision }, yes);
  render.versionWorkflow = 'wfl-other';
  render.status = 'ready';
  await assert.rejects(setup.status());
  assert.equal(setup.canEnable, false);
  render.versionWorkflow = workflow.id;
  render.status = 'registration_failed';
  assert.equal((await setup.status()).status, 'failed');
  assert.equal(setup.canEnable, false);
});
