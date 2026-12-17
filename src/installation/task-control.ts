import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Authorization } from '../tenancy/capability.ts';
import { tenantContext } from '../tenancy/capability.ts';
import { data, json } from '../http/primitives.ts';
import { record } from '../../shared/contracts/validation.ts';
import type { TeamClient } from './client.ts';
import { normalizeModelSelection } from '../../shared/contracts/model-settings.ts';
import { deploymentSettings } from './deployment.ts';
import { loadModelCatalog, qualifiedSelection } from '../providers/catalog.ts';
import type { RuntimeConfig, WorkspaceApp } from '../runtime-types.ts';

async function readEnabled(service: TeamClient) {
  const result = await service({ action: 'read-tasks' });
  if (typeof result.enabled !== 'boolean')
    throw Error('Update the private team service for task controls');
  return result.enabled;
}

async function busy(apps: Iterable<WorkspaceApp>) {
  for (const { lab } of apps) {
    if (
      lab.starting.size ||
      lab.stopping.size ||
      lab.driveRequests.busy ||
      [...lab.sessions.values()].some((session) => !session.stopped)
    )
      return true;
    const active = await lab.store.transaction(() =>
      lab.store.query(
        "SELECT 1 FROM tasks WHERE json->>'status' IN ('queued','dispatching','running','waiting') LIMIT 1",
      ),
    );
    if (active.length) return true;
  }
  return false;
}

// Only the coordinator holding the Postgres ownership lock constructs this control.
// Load after lock acquisition so a replacement sees the previous owner's last write.
export async function teamTaskControl(
  service: TeamClient,
  workspaces: () => Iterable<WorkspaceApp>,
  config: Pick<RuntimeConfig, 'modelProvider' | 'model' | 'modelDirectory' | 'modelDirectories'>,
  setup?: RuntimeConfig['workflowSetup'],
) {
  const catalog = loadModelCatalog();
  let enabled = await readEnabled(service);
  function setEnabled(next: boolean) {
    if (enabled === next) return;
    enabled = next;
    for (const { lab } of workspaces()) lab.store.changes.publish('access');
  }
  function publishDirectory(directory: RuntimeConfig['modelDirectory']) {
    if (directory)
      config.modelDirectories = { ...config.modelDirectories, [directory.provider]: directory };
    if (!directory || directory.provider === config.modelProvider)
      config.modelDirectory = directory;
    for (const { lab } of workspaces()) {
      lab.store.modelCatalog.directory = config.modelDirectory;
      lab.store.modelCatalog.directories = config.modelDirectories;
    }
  }
  function applyChoice(choice: ReturnType<typeof deploymentSettings>) {
    const model = normalizeModelSelection({ provider: choice.provider, model: choice.model });
    config.model = model.model;
    publishDirectory(choice.directory);
    for (const { lab } of workspaces()) lab.store.defaultModel = model;
  }
  let changing = false,
    publishing = false;
  return {
    get enabled() {
      return enabled;
    },
    get canDispatch() {
      return enabled && !changing;
    },
    async workflow(
      req: IncomingMessage,
      res: ServerResponse,
      session: Authorization,
      isReady: () => boolean,
    ) {
      res.setHeader('Cache-Control', 'no-store');
      const scope = tenantContext(session);
      const authorize = async () =>
        (await service({ action: 'authorize-tasks', scope })).owner === true && isReady();
      if (!req.headers['x-render-bots-session'] || !(await authorize()))
        return json(res, 403, { error: 'Only the installation owner can manage the Workflow.' });
      if (req.method === 'GET') {
        try {
          const state = await setup?.status();
          if (
            enabled &&
            state?.connection === 'verified' &&
            state.directory &&
            state.directory.provider === config.modelProvider &&
            state === setup?.currentState
          )
            publishDirectory(state.directory);
          return json(res, 200, state ?? null);
        } catch {
          return json(res, 502, {
            error: 'Could not check the Workflow. Check its status in Render.',
          });
        }
      }
      if (req.method !== 'POST' || !setup)
        return json(res, 403, { error: 'Workflow setup is unavailable.' });
      const input = record(await data(req, 16384).catch(() => null));
      // A verified, revision-bound worker result is the only source of new model IDs.
      if (publishing)
        return json(res, 409, { error: 'Wait for the provider list to finish saving.' });
      if (input.action === 'publish-provider') {
        const state = setup.currentState;
        const directory = state.directory;
        if (
          changing ||
          !state.canSwitch ||
          !state.identity ||
          state.connection !== 'verified' ||
          !directory ||
          (directory.provider === config.modelProvider && !enabled) ||
          state.target !== directory.provider ||
          input.provider !== directory.provider ||
          input.revision !== state.revision ||
          config.modelProvider !== state.provider ||
          Object.keys(input).some((k) => !['action', 'provider', 'revision'].includes(k))
        )
          return json(res, 409, { error: 'Test this provider again before adding it.' });
        publishing = true;
        try {
          const saved = await service({
            action: 'save-directory',
            scope,
            current: { workspaceId: state.identity.workspaceId, provider: state.provider },
            directory,
          });
          if (saved.owner !== true || saved.provider !== directory.provider) throw Error();
          publishDirectory(directory);
          return json(res, 200, state);
        } catch {
          return json(res, 503, {
            error: 'Could not confirm the provider was saved. Check the private team service.',
          });
        } finally {
          publishing = false;
        }
      }
      // A read-only check can refresh the menu without stopping bots or changing the default.
      if (enabled && !changing && input.action === 'test') {
        const result = await setup.test(input, authorize);
        return json(res, result.code, result.body);
      }
      if (enabled || changing)
        return json(res, 409, { error: 'Turn off bot tasks and wait for pending changes first.' });
      changing = true;
      try {
        if (input.action === 'select') {
          const result = await setup.select(input, async (previous, next, workspaceId) => {
            if (!isReady() || previous !== config.modelProvider) return false;
            try {
              const saved = await service({
                action: 'set-provider',
                scope,
                current: { provider: previous, workspaceId },
                provider: next,
              });
              return saved.owner === true && saved.provider === next;
            } catch {
              // Reconcile a lost acknowledgement with one read. Never repeat the write.
              const status = await service({ action: 'status' });
              const actual = record(status.deployment);
              return actual.workspaceId === workspaceId && actual.provider === next;
            }
          });
          if (result.model) {
            if (config.modelDirectory) publishDirectory(config.modelDirectory);
            publishDirectory(undefined);
            config.modelProvider = result.model.provider;
            config.model = result.model.model;
            for (const { lab } of workspaces()) {
              lab.store.defaultModel = result.model;
              lab.store.changes.publish('access');
            }
          }
          return json(res, result.code, result.body);
        }
        const result =
          input.action === 'test'
            ? await setup.test(input, authorize)
            : await setup.release(input, authorize);
        return json(res, result.code, result.body);
      } finally {
        changing = false;
      }
    },
    async update(req: IncomingMessage, res: ServerResponse, session: Authorization) {
      if (req.method !== 'POST' || !req.headers['x-render-bots-session'])
        return json(res, 403, { error: 'Current session required' });
      const input = record(await data(req, 1024));
      const next = input.enabled;
      if (typeof next !== 'boolean' || (next && input.confirmed !== true))
        return json(res, 400, { error: 'Confirm Workflow readiness and usage charges first.' });
      const scope = tenantContext(session);
      const denied = () =>
        json(res, 403, { error: 'Only the installation owner can change bot tasks.' });
      if ((await service({ action: 'authorize-tasks', scope })).owner !== true) return denied();
      if (changing || publishing)
        return json(res, 409, { error: 'Another change is in progress. Refresh the team.' });
      if (enabled === next) return json(res, 200, { enabled });
      if (next && setup && !setup.canEnable)
        return json(res, 409, {
          error: 'Wait for a successful Workflow release before enabling bot tasks.',
        });
      let choice: ReturnType<typeof deploymentSettings> | undefined;
      const state = setup?.currentState;
      if (next && state?.canSwitch) {
        try {
          if (
            !state.identity ||
            state.provider !== config.modelProvider ||
            input.revision !== state.revision
          )
            throw Error();
          choice = deploymentSettings({
            workspaceId: state.identity.workspaceId,
            provider: state.provider,
            model: input.model,
            directory: (state.directory?.provider === state.provider
              ? state.directory
              : config.modelDirectories?.[state.provider]) ?? {
              provider: state.provider,
              ids: [input.model],
            },
          });
        } catch {
          return json(res, 409, {
            error: 'Choose a model from the current provider and confirm again.',
          });
        }
      }
      if (next) {
        try {
          qualifiedSelection(
            normalizeModelSelection({
              provider: config.modelProvider,
              model: choice?.model ?? config.model,
            }),
            catalog,
          );
        } catch {
          return json(res, 409, {
            error:
              'Your default model needs a current entry in the shared tool catalog. Check MODEL_TOOL_PROFILE and MODEL_CATALOG_FILE on the web service.',
          });
        }
      }
      changing = true;
      try {
        // Fence new dispatches while checking that no worker needs the callback routes.
        if (!next && enabled && (await busy(workspaces())))
          return json(res, 409, {
            error:
              'Finish or cancel outstanding tasks and stop active sandboxes before turning tasks off.',
          });
        const result = choice
          ? await service({ action: 'enable-model', scope, deployment: choice })
          : await service({ action: 'set-tasks', scope, enabled: next });
        if (result.owner !== true) return denied();
        if (result.enabled !== next) throw Error('Task setting not confirmed');
        if (choice) applyChoice(choice);
        setEnabled(next);
        return json(res, 200, { enabled });
      } catch {
        // A lost response can follow a commit. Never repeat the write.
        try {
          const actual = await readEnabled(service);
          if (actual && choice) {
            const stored = deploymentSettings((await service({ action: 'status' })).deployment);
            if (
              stored.provider !== choice.provider ||
              stored.model !== choice.model ||
              stored.workspaceId !== choice.workspaceId
            )
              throw Error();
            applyChoice(stored);
          }
          setEnabled(actual);
        } catch {
          setEnabled(false);
        }
        return json(res, 503, {
          error: 'Could not confirm the change. Refresh Team setup before trying again.',
        });
      } finally {
        changing = false;
      }
    },
  };
}
