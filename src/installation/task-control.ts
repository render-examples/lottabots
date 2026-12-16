import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Authorization } from '../tenancy/capability.ts';
import { tenantContext } from '../tenancy/capability.ts';
import { data, json } from '../http/primitives.ts';
import { record } from '../../shared/contracts/validation.ts';
import type { TeamClient } from './client.ts';
import { normalizeModelSelection } from '../../shared/contracts/model-settings.ts';
import { loadModelCatalog, qualifiedSelection } from '../providers/catalog.ts';
import type { WorkspaceApp } from '../runtime-types.ts';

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
  deployment: { provider?: string; model?: string },
) {
  const catalog = loadModelCatalog();
  let enabled = await readEnabled(service);
  let changing = false;
  return {
    get enabled() {
      return enabled;
    },
    get canDispatch() {
      return enabled && !changing;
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
      if (changing)
        return json(res, 409, { error: 'Another change is in progress. Refresh the team.' });
      if (enabled === next) return json(res, 200, { enabled });
      if (next) {
        try {
          qualifiedSelection(normalizeModelSelection(deployment), catalog);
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
        const result = await service({ action: 'set-tasks', scope, enabled: next });
        if (result.owner !== true) return denied();
        if (result.enabled !== next) throw Error('Task setting not confirmed');
        enabled = next;
        return json(res, 200, { enabled });
      } catch {
        // A lost response can follow a commit. Never repeat the write.
        enabled = await readEnabled(service).catch(() => false);
        return json(res, 503, {
          error: 'Could not confirm the change. Refresh Team setup before trying again.',
        });
      } finally {
        changing = false;
      }
    },
  };
}
