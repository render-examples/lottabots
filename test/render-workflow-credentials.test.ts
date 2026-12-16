import test from 'node:test';
import assert from 'node:assert/strict';
import { dispatch, sandboxClient, workflowStatus } from '../src/render.ts';

test('Workflow dispatch and status use their own key while sandbox requests retain theirs', async () => {
  const names = ['RENDER_API_KEY', 'RENDER_WORKFLOW_API_KEY', 'RENDER_WORKFLOW_WORKSPACE_ID', 'RENDER_WORKSPACE_ID',
    'RENDER_USE_LOCAL_DEV', 'RENDER_LOCAL_DEV_URL', 'WORKFLOW_SLUG', 'DURABLE_EXECUTION_ENABLED'];
  const previous = names.map((name) => [name, process.env[name]] as const);
  const originalFetch = globalThis.fetch;
  const requests: Request[] = [];
  try {
    Object.assign(process.env, {
      RENDER_API_KEY: 'sandbox-only', RENDER_WORKFLOW_API_KEY: 'workflow-only',
      RENDER_WORKFLOW_WORKSPACE_ID: 'tea-aaaaaaaaaaaaaaaaaaaa',
      RENDER_WORKSPACE_ID: 'tea-bbbbbbbbbbbbbbbbbbbb', RENDER_USE_LOCAL_DEV: 'false',
      WORKFLOW_SLUG: 'render-bots-dx', DURABLE_EXECUTION_ENABLED: 'false',
    });
    delete process.env.RENDER_LOCAL_DEV_URL;
    globalThis.fetch = async (input, init) => {
      const request = new Request(input, init);
      requests.push(request);
      const path = new URL(request.url).pathname;
      if (path === '/v1/task-runs') return Response.json({ id: 'trn-task' });
      if (path === '/v1/flow-runs') return Response.json({ id: 'frn-flow' });
      if (path.includes('sandbox')) return Response.json({ id: 'sbx-example' });
      return Response.json({ id: path.split('/').at(-1), status: 'completed' });
    };
    assert.equal(await dispatch('run-bot', 'task'), 'trn-task');
    process.env.DURABLE_EXECUTION_ENABLED = 'true';
    assert.equal(await dispatch('run-bot', 'task'), 'frn-flow');
    assert.deepEqual(await workflowStatus('trn-task'), { id: 'trn-task', status: 'succeeded' });
    assert.deepEqual(await workflowStatus('frn-flow'), { id: 'frn-flow', status: 'succeeded' });
    await sandboxClient().get('sbx-example');
    assert.equal(requests.length, 5);
    for (const request of requests.slice(0, 4))
      assert.equal(request.headers.get('authorization'), 'Bearer workflow-only');
    assert.equal(requests[4]?.headers.get('authorization'), 'Bearer sandbox-only');
    assert.match(requests[4]?.url ?? '', /ownerId=tea-bbbbbbbbbbbbbbbbbbbb/);
    assert.deepEqual(await requests[0]?.json(), { task: 'render-bots-dx/run-bot', input: ['task'] });
    process.env.RENDER_WORKFLOW_API_KEY = '';
    await assert.rejects(dispatch('run-bot'), /must not be empty/);
    assert.equal(requests.length, 5);
    delete process.env.RENDER_WORKFLOW_API_KEY;
    await assert.rejects(dispatch('run-bot'), /Cross-workspace Workflows require/);
    assert.equal(requests.length, 5);
    delete process.env.RENDER_WORKFLOW_WORKSPACE_ID;
    await workflowStatus('trn-task');
    assert.equal(requests.at(-1)?.headers.get('authorization'), 'Bearer sandbox-only');
  } finally {
    globalThis.fetch = originalFetch;
    for (const [name, value] of previous) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});
