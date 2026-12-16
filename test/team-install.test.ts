import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { createServer } from 'node:http';
import { setTimeout as wait } from 'node:timers/promises';
import { record } from '../shared/contracts/validation.ts';
import { teamClient } from '../src/installation/client.ts';
import { installerServer } from '../src/installation/private.ts';
import { issueTeamKey, teamIdentity } from '../src/identity/team-key.ts';
import { hostedConfig } from '../src/hosted/config.ts';
import { listen, startHosted } from '../src/hosted.ts';
import { serverPort } from '../src/hosted/process.ts';
import { privateWriterConfig } from '../src/results/writer.ts';

const random = () => randomBytes(32).toString('hex');
test('the private writer only accepts single-label internal database hosts', () => {
  const env = { WRITER_PASSWORD: random(), RESULT_PRIVATE_HOST: 'dpg-abcdef123-a' };
  assert.equal(privateWriterConfig(env).user, 'bots_writer');
  for (const host of [
    'dpg-x.example.net',
    'db.example.org',
    '127.0.0.1',
    'dpg-local:1234',
    'dpg-x/path',
  ])
    assert.throws(() => privateWriterConfig({ ...env, RESULT_PRIVATE_HOST: host }));
});
test('fresh install, owner-only invites, atomic enrollment and revocation through the gateway', async (t) => {
  const url = process.env.TEST_DATABASE_URL!;
  const suffix = random().slice(0, 12),
    schema = 'setup_' + suffix,
    runtime = 'runtime_' + suffix,
    writer = 'writer_' + suffix;
  const settings = {
    url,
    schema,
    runtime,
    writer,
    code: random(),
    runtimePassword: random(),
    writerPassword: random(),
  };
  const admin = new pg.Client({ connectionString: url });
  await admin.connect();
  const secret = random();
  const service = installerServer(settings, secret);
  const host = 'localhost:' + (await listen(service, 0));
  const client = teamClient(host, secret);
  const frontend = createServer((_req, res) => res.end('test'));
  const port = await listen(frontend, 0);
  let app: Awaited<ReturnType<typeof startHosted>> | undefined;
  t.after(async () => {
    await app?.close();
    service.close();
    service.closeAllConnections();
    frontend.close();
    frontend.closeAllConnections();
    await admin.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE');
    await admin.query('DROP ROLE IF EXISTS ' + runtime + ', ' + writer);
    await admin.end();
  });
  await assert.rejects(teamClient(host, random())({ action: 'status' }));
  const db = new URL(url);
  db.username = runtime;
  db.password = settings.runtimePassword;
  const origin = 'https://example.test';
  const config = hostedConfig({
    TEAM_KEYS: 'true',
    MULTI_USER: 'true',
    TEAM_SERVICE: host,
    TEAM_SECRET: secret,
    BRIDGE_SECRET: random(),
    DATABASE_URL: db.href,
    DATABASE_SCHEMA: schema,
    APP_URL: origin,
    EXECUTION_ENABLED: 'false',
    MODEL_PROVIDER: 'gemini',
  });
  config.app.port = 0;
  const start = () =>
    startHosted(config, {
      host: '127.0.0.1',
      renderDeps: {
        dispatch: async () => {
          throw Error('disabled');
        },
        terminate: async () => {},
      },
      startFrontend: () => ({ port, close: async () => {} }),
    });
  // The status request can resolve after a termination signal.
  const interrupted = await start();
  await interrupted.close();
  await assert.rejects(interrupted.ready);
  app = await start();
  const base = 'http://127.0.0.1:' + serverPort(app.server);
  const request = (path: string, body?: unknown, headers: Record<string, string> = {}) =>
    fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: { origin, 'content-type': 'application/json', ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
  for (let n = 0; n < 100 && !app.isReady(); n++) await wait(20);
  assert.equal((await request('/setup-health')).status, 200);
  assert.equal((await request('/healthz')).status, 503);
  assert.equal(record(await (await request('/api/auth/config')).json()).provider, 'gemini');
  const key = issueTeamKey(),
    owner = {
      name: 'Lee',
      company: 'Team',
      code: settings.code,
      subject: teamIdentity(key).subject,
    };
  assert.equal(
    (await request('/api/setup', owner, { origin: 'https://other.example' })).status,
    403,
  );
  assert.equal((await request('/api/setup', { ...owner, code: random() })).status, 400);
  assert.deepEqual(await client({ action: 'status' }), { installed: false });
  assert.equal((await request('/api/setup', owner)).status, 200);
  await app.ready;
  assert.equal((await request('/healthz')).status, 200);
  assert.deepEqual(await client({ action: 'status' }), { installed: true });
  await assert.rejects(client({ ...owner, action: 'install' }));
  const login = async (password: string) => {
    const response = await request('/login', { password });
    assert.equal(response.status, 200);
    const cookie = response.headers.get('set-cookie')!.split(';')[0];
    const profile = record(
      await (await request('/api/auth/session', undefined, { cookie })).json(),
    );
    const id = record(profile.user).id;
    return {
      headers: {
        cookie,
        'x-render-bots-session': encodeURIComponent(
          JSON.stringify([id, profile.workspaceId, profile.authorizationVersion]),
        ),
      },
      id,
      workspace: profile.workspaceId,
    };
  };
  const me = await login(key),
    path = '/api/team/invitations';
  const create = { action: 'create', label: 'Sam' };
  const details = async (headers: Record<string, string>) =>
    record(await (await request(path, undefined, headers)).json());
  assert.deepEqual(await details({ ...me.headers, 'x-forwarded-host': 'other.example' }), {
    owner: true,
    team: 'Team',
    members: [{ name: 'Lee', owner: true }],
    links: [],
    local: false,
    provider: 'gemini',
    enabled: false,
  });
  assert.equal((await request(path, create)).status, 401);
  assert.equal((await request(path, create, { cookie: me.headers.cookie })).status, 403);
  const rename = { action: 'rename', name: 'New team' };
  assert.equal((await request(path, rename, { cookie: me.headers.cookie })).status, 403);
  assert.equal((await request(path, { ...rename, name: '   ' }, me.headers)).status, 400);
  assert.equal((await request(path, rename, me.headers)).status, 200);
  assert.equal((await details(me.headers)).team, rename.name);
  const invite = async () => {
    const response = await request(path, create, me.headers);
    assert.equal(response.status, 201);
    const link = record(await response.json());
    assert.equal(typeof link.url, 'string');
    const linkUrl = new URL(String(link.url));
    assert.equal(linkUrl.origin, origin);
    assert.equal(linkUrl.search, '');
    assert.match(linkUrl.hash, /^#invite=[a-zA-Z0-9_-]{43}$/);
    return { id: link.id, invite: linkUrl.hash.slice(8) };
  };
  const link = await invite();
  const list = await (await request(path, undefined, me.headers)).text();
  assert.ok(list.includes('Sam') && !list.includes(link.invite));
  const join = (invite: string, password = issueTeamKey()) =>
    request('/api/auth/join', { name: 'Sam', invite, subject: teamIdentity(password).subject });
  assert.equal((await join(link.invite, key)).status, 400);
  const keys = [issueTeamKey(), issueTeamKey()];
  const responses = await Promise.all(keys.map((k) => join(link.invite, k)));
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 400]);
  const other = await login(keys[responses.findIndex((r) => r.status === 200)]);
  assert.notEqual(other.workspace, me.workspace);
  assert.equal(
    (await request(path, { ...rename, name: 'Unauthorized', scope: me }, other.headers)).status,
    403,
  );
  assert.equal((await details(me.headers)).team, rename.name);
  assert.deepEqual(await details(other.headers), { owner: false, links: [] });
  assert.deepEqual((await details(me.headers)).members, [
    { name: 'Lee', owner: true },
    { name: 'Sam', owner: false },
  ]);
  assert.equal((await request(path, { ...create, scope: me }, other.headers)).status, 403);
  assert.equal((await join(link.invite)).status, 400);
  const revoked = await invite();
  assert.equal((await request(path, { action: 'revoke', id: revoked.id }, me.headers)).status, 200);
  assert.equal((await join(revoked.invite)).status, 400);
  const expired = await invite();
  await admin.query('UPDATE ' + schema + '.team_links SET expires_at=now()');
  assert.equal((await join(expired.invite)).status, 400);
  const stale = await invite();
  await admin.query(
    'UPDATE ' + schema + '.tenant_company_memberships SET active=false WHERE user_id=$1',
    [me.id],
  );
  assert.deepEqual(await details(me.headers), { owner: false, links: [] });
  assert.equal((await join(stale.invite)).status, 400);
  assert.equal((await request(path, create, me.headers)).status, 403);
  await admin.query(
    'UPDATE ' + schema + '.tenant_company_memberships SET active=true WHERE user_id=$1',
    [me.id],
  );
  assert.equal((await join(stale.invite)).status, 400);
  assert.equal((await admin.query('SELECT 1 FROM ' + schema + '.tenant_users')).rowCount, 2);
  await app.close();
  app = await start();
  await app.ready;
  assert.equal(
    record(
      await (await fetch('http://127.0.0.1:' + serverPort(app.server) + '/api/auth/config')).json(),
    ).mode,
    'team-key',
  );
});
