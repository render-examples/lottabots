import { createHash } from 'node:crypto';
import { isModelTestIssue } from '../../shared/contracts/workflow-setup.ts';
import type { ModelDirectory } from '../../shared/contracts/model-directory.ts';
import { parseDirectory } from '../../shared/contracts/model-directory.ts';
import { randomUUID } from 'node:crypto';
import { record } from '../../shared/contracts/validation.ts';
import type {
  WorkflowIdentity,
  WorkflowSetupState,
} from '../../shared/contracts/workflow-setup.ts';

type Client = {
  slug: string;
  api: (path: string, method?: string, body?: unknown) => Promise<Response>;
  read: (response: Response, expected?: number) => Promise<unknown>;
};
type Check = WorkflowIdentity & {
  nonce: string;
  runId: string;
  provider: string;
  deadline: number;
  verifyModel?: string;
  saved?: ModelDirectory;
};
type Outcome = Pick<
  WorkflowSetupState,
  'connection' | 'subject' | 'directory' | 'candidateSearch' | 'modelIssue' | 'modelStep'
>;

// Fixed, no-retry diagnostic. An owner cannot supply a task, run ID, or arbitrary arguments.
export async function beginCheck(
  client: Client,
  identity: WorkflowIdentity,
  provider: string,
  saved?: ModelDirectory,
  verifyModel?: string,
): Promise<Check> {
  const nonce = randomUUID();
  const { workflowId, workspaceId } = identity;
  const response = await client.api('task-runs', 'POST', {
    task: client.slug + '/test-provider-connection',
    input: [
      {
        provider,
        nonce,
        workflowId,
        workspaceId,
        ...(verifyModel ? { verifyModel, confirmed: true } : {}),
      },
    ],
  });
  const run = record(await client.read(response, 202));
  if (typeof run.id !== 'string' || !/^trn-[a-zA-Z0-9]+$/.test(run.id)) throw Error();
  return {
    ...identity,
    provider,
    nonce,
    runId: run.id,
    saved,
    verifyModel,
    deadline: Date.now() + (verifyModel ? 420000 : 120000),
  };
}

export async function pollCheck(client: Client, check: Check): Promise<Outcome> {
  if (Date.now() > check.deadline) return { connection: 'uncertain' };
  const run = record(await client.read(await client.api('task-runs/' + check.runId)));
  if (run.id !== check.runId) throw Error();
  if (['pending', 'running', 'paused'].includes(String(run.status)))
    return { connection: 'checking' };
  if (run.status !== 'completed' && run.status !== 'succeeded')
    return { connection: 'unavailable' };
  const result = record(
    Array.isArray(run.results) && run.results.length === 1 ? run.results[0] : run.results,
  );
  if (result.nonce !== check.nonce || result.provider !== check.provider)
    return { connection: 'unavailable' };
  const connection = result.status;
  if (check.verifyModel && connection === 'incompatible')
    return {
      connection: 'incompatible',
      ...(result.step === 'computer' ||
      result.step === 'coding_agent' ||
      result.step === 'web_search'
        ? { modelStep: result.step }
        : {}),
      ...(isModelTestIssue(result.modelIssue) ? { modelIssue: result.modelIssue } : {}),
    };
  if (connection !== 'verified' && connection !== 'rejected' && connection !== 'missing')
    return { connection: 'unavailable' };
  const outcome: Outcome = { connection };
  if (connection === 'verified' && result.directory != null) {
    try {
      const directory = parseDirectory(result.directory);
      if (directory.provider === check.provider) {
        // Never promote a list (or an old diagnostic response) to proof of tool support.
        const { provider, ids } = directory;
        if (!check.verifyModel && result.candidateSearch === true) outcome.candidateSearch = true;
        const checks = (
          check.saved?.provider === provider ? (check.saved.checks ?? []) : []
        ).filter((c) => ids.includes(c.model) && c.model !== check.verifyModel);
        if (check.verifyModel) {
          const model = check.verifyModel;
          if (result.checkedModel !== model || !ids.includes(model) || result.probeVersion !== 1)
            return { connection: 'incompatible' };
          const upstream = result.upstream;
          if (
            (provider === 'openrouter' && typeof upstream !== 'string') ||
            (provider !== 'openrouter' && upstream != null)
          )
            return { connection: 'incompatible' };
          const qualificationId = createHash('sha256')
            .update(
              JSON.stringify([
                1,
                check.workflowId,
                check.runId,
                check.nonce,
                provider,
                model,
                upstream,
              ]),
            )
            .digest('hex');
          checks.push({
            model,
            qualificationId,
            qualifiedAt: new Date().toISOString(),
            ...(typeof upstream === 'string' ? { upstream } : {}),
          });
        }
        outcome.directory = parseDirectory({ provider, ids, ...(checks.length ? { checks } : {}) });
      }
    } catch {
      /* Ignore an invalid optional catalogue from a mixed-version release. */
    }
  }
  if (check.verifyModel && connection === 'verified' && !outcome.directory)
    return { connection: 'incompatible' };
  const subject = result.subject;
  if (subject === undefined || subject === null) return outcome;
  if (
    typeof subject !== 'string' ||
    !/^workspace:tea-[a-z0-9]+:environment:(default|evm-[a-z0-9]+):service:wfl-[a-z0-9]+$/.test(
      subject,
    ) ||
    !subject.startsWith('workspace:' + check.workspaceId + ':') ||
    !subject.endsWith(':service:' + check.workflowId)
  )
    return { connection: 'unavailable' };
  return { ...outcome, subject };
}
