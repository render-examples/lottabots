import test from 'node:test';
import assert from 'node:assert/strict';
import { environment, fixture, legacyWorkflow, workflow } from './workflow-fixture.ts';
import { createWorkflowSetup, discoverWorkspace } from '../src/installation/workflow-setup.ts';
import { record } from '../shared/contracts/validation.ts';

const yes = async () => true;
test('guided setup discovers its own workspace, binds releases and fills only absent settings', async () => {
  const ownerId = 'tea-' + '1'.repeat(20);
  const env = {
    ...environment,
    RENDER_WORKSPACE_ID: undefined,
    GUIDED_TEAM_SETUP: 'true',
    BRIDGE_SECRET: 'b'.repeat(40),
  };
  const target = { ...workflow, ownerId, name: 'custom-task-runner' };
  const settings = new Map([['BRIDGE_SECRET', env.BRIDGE_SECRET]]);
  const writes: string[] = [];
  let releases = 0;
  const transport: typeof fetch = async (url, init) => {
    const { pathname, searchParams } = new URL(String(url));
    if (pathname === '/v1/workflows') {
      assert.equal(searchParams.has('name'), false);
      return Response.json([{ workflow: target }]);
    }
    if (pathname === '/v1/workflowversions') {
      releases++;
      return Response.json(
        { id: 'wfv-example', workflowId: target.id, status: 'ready' },
        { status: 201 },
      );
    }
    const key = pathname.split('/').at(-1)!;
    if (init?.method === 'PUT') {
      writes.push(key);
      const { value } = record(JSON.parse(String(init.body)));
      assert.equal(typeof value, 'string');
      if (typeof value === 'string') settings.set(key, value);
    }
    return settings.has(key)
      ? Response.json({ key, value: settings.get(key) })
      : new Response(null, { status: 404 });
  };
  assert.equal(await discoverWorkspace(env, transport), ownerId);
  const setup = createWorkflowSetup({ ...env, RENDER_WORKSPACE_ID: ownerId }, 'openai', transport);
  assert.ok(setup);
  assert.equal((await setup.status()).slug, target.slug);
  const release = async () =>
    setup.release({ ...existing, revision: (await setup.status()).revision }, yes);
  settings.set('BRIDGE_SECRET', 'another installation');
  await assert.rejects(discoverWorkspace(env, transport));
  assert.equal((await release()).code, 502);
  settings.set('BRIDGE_SECRET', env.BRIDGE_SECRET);
  settings.set('RENDER_WORKSPACE_ID', 'tea-' + '2'.repeat(20));
  assert.equal((await release()).code, 502);
  assert.equal(releases, 0);
  assert.deepEqual(writes, []);
  settings.delete('RENDER_WORKSPACE_ID');
  assert.equal((await release()).code, 200);
  assert.equal(settings.get('RENDER_WORKSPACE_ID'), ownerId);
  assert.equal(settings.get('MODEL_PROVIDER'), 'openai');
  assert.equal((await release()).code, 200);
  assert.deepEqual(writes, ['RENDER_WORKSPACE_ID', 'MODEL_PROVIDER']);
  assert.equal(releases, 2);
  const editable = createWorkflowSetup(
    { ...env, RENDER_WORKSPACE_ID: ownerId },
    'openai',
    transport,
    true,
  );
  assert.ok(editable);
  const keys = [
    'ANTHROPIC_FEDERATION_RULE_ID',
    'ANTHROPIC_ORGANIZATION_ID',
    'ANTHROPIC_SERVICE_ACCOUNT_ID',
    'ANTHROPIC_WORKSPACE_ID',
  ];
  const supplemental = {
    action: 'release-provider',
    provider: 'anthropic',
    revision: editable.revision,
    confirmed: true,
    fields: Object.fromEntries(keys.map((key) => [key, secret])),
    mode: 'workload-identity',
  };
  assert.equal(
    (await editable.release({ ...supplemental, fields: { ANTHROPIC_API_KEY: secret } }, yes)).code,
    400,
  );
  assert.equal((await editable.release(supplemental, yes)).code, 200);
  assert.deepEqual(writes.slice(2), [...keys, 'ANTHROPIC_AUTH_MODE']);
  assert.equal(settings.get('MODEL_PROVIDER'), 'openai');
  assert.equal(editable.currentState.provider, 'openai');
  assert.equal(editable.currentState.target, 'anthropic');
  const select = {
    action: 'select',
    provider: 'anthropic',
    revision: (await editable.status()).revision,
  };
  assert.equal((await editable.select(select, async () => false)).code, 409);
  assert.equal((await editable.status()).provider, 'openai');
  assert.equal(
    (await editable.select({ ...select, revision: editable.revision }, async () => true)).code,
    200,
  );
  assert.equal((await editable.status()).provider, 'anthropic');
  assert.equal(settings.get('MODEL_PROVIDER'), 'openai');
  assert.equal(
    (
      await editable.release(
        { ...existing, provider: 'anthropic', revision: editable.revision },
        yes,
      )
    ).code,
    200,
  );
  assert.equal(settings.get('MODEL_PROVIDER'), 'anthropic');
  assert.equal(releases, 4);
});
test('guided lookup follows the Blueprint slug across pages and rejects ambiguous targets', async () => {
  const ownerId = 'tea-' + '1'.repeat(20);
  const target = { ...workflow, ownerId, slug: 'custom-runner-1234', name: 'Custom runner' };
  const env = {
    ...environment,
    WORKFLOW_SLUG: target.slug,
    RENDER_WORKSPACE_ID: undefined,
    GUIDED_TEAM_SETUP: 'true',
    BRIDGE_SECRET: 's'.repeat(40),
  };
  let ambiguous = false;
  const transport: typeof fetch = async (input, init) => {
    assert.equal(init?.method, 'GET');
    const { pathname, searchParams } = new URL(String(input));
    if (pathname === '/v1/workflows') {
      assert.equal(searchParams.has('name'), false);
      if (!searchParams.has('cursor')) {
        return Response.json(
          Array.from({ length: 100 }, (_, i) => ({
            cursor: String(i),
            workflow: ambiguous && i === 99 ? target : workflow,
          })),
        );
      }
      assert.equal(searchParams.get('cursor'), '99');
      return Response.json([{ workflow: target }]);
    }
    assert.equal(pathname, '/v1/services/' + target.id + '/env-vars/BRIDGE_SECRET');
    return Response.json({ value: env.BRIDGE_SECRET });
  };
  assert.equal(await discoverWorkspace(env, transport), ownerId);
  ambiguous = true;
  await assert.rejects(discoverWorkspace(env, transport));
});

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
    { name: workflow.name },
    { ownerId: 'another' },
    { slug: 'another' },
    { autoDeployTrigger: 'commit' },
    { runCommand: 'another' },
    { buildConfig: { ...workflow.buildConfig, repo: 'https://github.com/demo/other' } },
  ]) {
    render.target = { ...legacyWorkflow, ...patch };
    assert.equal(
      (await setup.release({ ...openai, revision: (await setup.status()).revision }, yes)).code,
      502,
    );
  }
  render.target = legacyWorkflow;
  render.provider = 'gemini';
  assert.equal(
    (await setup.release({ ...openai, revision: (await setup.status()).revision }, yes)).code,
    502,
  );
  assert.deepEqual(render.writes, []);
  assert.deepEqual(render.releases, []);
});
test('rejects legacy key submissions and keys disguised as provider IDs before any request', async () => {
  for (const provider of ['anthropic', 'gemini', 'openrouter'] as const) {
    const { render, setup } = fixture(provider);
    const revision = (await setup.status()).revision;
    const input = {
      provider,
      mode: 'api-key',
      fields: { [provider.toUpperCase() + '_API_KEY']: secret },
      revision,
      confirmed: true,
    };
    assert.equal((await setup.release(input, yes)).code, 400);
    assert.equal((await setup.release({ ...input, mode: 'existing' }, yes)).code, 400);
    assert.deepEqual(render.reads, []);
    assert.deepEqual(render.writes, []);
  }
  const { render, setup } = fixture();
  for (const key of ['sk-proj-abc', 'sk-ant-abc', 'rnd-fixture', 'rbk_secret']) {
    assert.equal(
      (
        await setup.release(
          {
            ...openai,
            fields: { ...openai.fields, OPENAI_SERVICE_ACCOUNT_ID: key },
            revision: (await setup.status()).revision,
          },
          yes,
        )
      ).code,
      400,
    );
  }
  assert.deepEqual(render.reads, []);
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

test('guided Anthropic key setup writes only the mode and never reads the key', async () => {
  const ownerId = 'tea-' + '1'.repeat(20);
  const env = {
    ...environment,
    RENDER_WORKSPACE_ID: ownerId,
    GUIDED_TEAM_SETUP: 'true',
    BRIDGE_SECRET: 'b'.repeat(40),
  };
  const settings = new Map([
    ['BRIDGE_SECRET', env.BRIDGE_SECRET],
    ['RENDER_WORKSPACE_ID', ownerId],
    ['MODEL_PROVIDER', 'openai'],
    ['MODEL_AUTH_MODE', 'workload-identity'],
    ['ANTHROPIC_API_KEY', secret],
  ]);
  const reads: string[] = [];
  const events: string[] = [];
  const transport: typeof fetch = async (url, init) => {
    const { pathname } = new URL(String(url));
    if (pathname === '/v1/workflows')
      return Response.json([{ workflow: { ...workflow, ownerId } }]);
    if (pathname === '/v1/workflowversions') {
      events.push('release');
      return Response.json(
        { id: 'wfv-example', workflowId: workflow.id, status: 'ready' },
        { status: 201 },
      );
    }
    const key = pathname.split('/').at(-1)!;
    if (init?.method === 'PUT') {
      const { value } = record(JSON.parse(String(init.body)));
      assert.equal(typeof value, 'string');
      events.push(key + '=' + value);
      settings.set(key, String(value));
    } else reads.push(key);
    return settings.has(key)
      ? Response.json({ key, value: settings.get(key) })
      : new Response(null, { status: 404 });
  };
  const setup = createWorkflowSetup(env, 'openai', transport, true)!;
  await setup.status();
  const input = {
    provider: 'anthropic',
    mode: 'api-key',
    confirmed: true,
    fields: {},
    revision: setup.revision,
    action: 'release-provider',
  };
  const pause = async () => {
    events.push('pause');
  };
  assert.equal(setup.canUpdate({ ...input, action: 'update-connection' }), true);
  for (const patch of [
    { fields: { ANTHROPIC_API_KEY: secret } },
    { fields: { ANTHROPIC_AUTH_MODE: 'api-key' } },
    { confirmed: false },
    { action: undefined, provider: 'openai' },
  ]) {
    assert.equal((await setup.release({ ...input, ...patch }, yes, pause)).code, 400);
  }
  settings.set('ANTHROPIC_WORKSPACE_ID', '');
  const conflict = await setup.release(input, yes, pause);
  assert.equal(conflict.code, 409);
  assert.match(JSON.stringify(conflict.body), /ANTHROPIC_WORKSPACE_ID/);
  assert.deepEqual(events, []);
  settings.delete('ANTHROPIC_WORKSPACE_ID');
  const result = await setup.release(input, yes, pause);
  assert.equal(result.code, 200);
  assert.deepEqual(events, ['pause', 'ANTHROPIC_AUTH_MODE=api-key', 'release']);
  assert.equal(settings.get('MODEL_PROVIDER'), 'openai');
  assert.equal(settings.get('MODEL_AUTH_MODE'), 'workload-identity');
  assert.equal(settings.get('ANTHROPIC_API_KEY'), secret);
  assert.doesNotMatch(JSON.stringify(result), /fake-provider-secret/);

  // A fresh installation also needs the default provider on its first release.
  events.length = 0;
  settings.delete('MODEL_PROVIDER');
  settings.delete('ANTHROPIC_AUTH_MODE');
  const first = createWorkflowSetup(env, 'anthropic', transport, true)!;
  const { action, ...keyMode } = input;
  assert.equal((await first.release({ ...keyMode, revision: first.revision }, yes)).code, 200);
  assert.deepEqual(events, ['MODEL_PROVIDER=anthropic', 'ANTHROPIC_AUTH_MODE=api-key', 'release']);
  assert.ok(!reads.includes('ANTHROPIC_API_KEY'));
});
