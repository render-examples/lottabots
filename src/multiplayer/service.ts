import type { ArtifactRecord, Authorization } from '../../shared/contracts/entities.ts';
import type {
  MultiplayerPerson,
  MultiplayerState,
  MultiplayerThread,
} from '../../shared/contracts/multiplayer.ts';
import { MultiplayerThreads, type ThreadRow } from './threads.ts';
import { type Publication, type InviteRow } from './access.ts';
import { denied, MultiplayerError } from './policy.ts';
import {
  modelTool,
  draftThread,
  reviewDraft,
  cancelDraft,
  uploadDraft,
  type Draft,
} from './tools.ts';
import type { RuntimeDeps, WorkspaceApp } from '../runtime-types.ts';
import type { TenancyStore } from '../tenancy/store.ts';

export class MultiplayerService extends MultiplayerThreads {
  private readonly peopleDirectory:
    | { people(scope: Authorization, query: string): Promise<MultiplayerPerson[]> }
    | undefined;
  constructor(
    tenancy: TenancyStore,
    workspace: (scope: Authorization) => Promise<WorkspaceApp>,
    peopleDirectory?: { people(scope: Authorization, query: string): Promise<MultiplayerPerson[]> },
  ) {
    super(tenancy, workspace);
    this.peopleDirectory = peopleDirectory;
  }
  async state(scope: Authorization): Promise<MultiplayerState> {
    const identity = await this.tenancy.companyIdentity(scope);
    if (!identity) return this.archiveState(scope);
    const store = this.store(scope),
      ownedBots = [];
    for (const bot of await store.bots())
      if (!bot.multiplayerExecution)
        ownedBots.push(await this.dto(scope, await this.ensureOwned(scope, bot.id)));
    const publications = await store.query<Publication>(
      'SELECT p.* FROM multiplayer_publications p JOIN multiplayer_members m ON m.bot_id=p.bot_id WHERE m.user_id=$1 AND m.active AND p.workspace_id<>$2',
      [scope.userId, scope.workspaceId],
    );
    const joinedBots = [];
    for (const p of publications) {
      const bot = await this.dto(scope, p);
      if (bot.access !== 'none') joinedBots.push(bot);
    }
    const invitations = [];
    for (const row of await store.query<InviteRow>(
      "SELECT * FROM multiplayer_invitations WHERE user_id=$1 AND status='pending' AND expires_at>$2 ORDER BY created_at DESC LIMIT 100",
      [scope.userId, Date.now()],
    )) {
      try {
        invitations.push(await this.inviteDto(scope, row));
      } catch (error) {
        if (!(error instanceof MultiplayerError)) throw error;
      }
    }
    const threads = [];
    for (const row of await store.query<ThreadRow>(
      'SELECT * FROM multiplayer_threads ORDER BY updated_at DESC LIMIT 200',
    )) {
      try {
        threads.push(await this.summary(scope, row, await this.publication(scope, row.bot_id)));
      } catch (error) {
        if (!(error instanceof MultiplayerError)) throw error;
      }
    }
    for (const row of await store.query<{ id: string }>(
      "SELECT id FROM multiplayer_receipts WHERE json->>'kind'='draft' AND json->>'status' IN ('draft','sending') AND json->>'sentThreadId' IS NULL ORDER BY (json->>'createdAt')::bigint DESC LIMIT 100",
    )) {
      try {
        // Sending can finish after the inbox query. Resolve the current receipt so
        // a confirmed request cannot reappear as an actionable draft.
        const thread = await this.thread(scope, row.id);
        if (!threads.some((existing) => existing.id === thread.id)) threads.push(thread);
      } catch (error) {
        if (!(error instanceof MultiplayerError)) throw error;
      }
    }
    threads.sort((a, b) => b.updatedAt - a.updatedAt);
    return {
      enabled: true,
      company: identity.company,
      currentUser: identity.user,
      ownedBots,
      joinedBots,
      invitations,
      threads,
    };
  }
  async archiveState(scope: Authorization): Promise<MultiplayerState> {
    const store = this.store(scope);
    return store.transaction(async () => {
      await this.tenancy.assertMembership(scope);
      const profile = await this.tenancy.sessionProfile(scope);
      const rows = await store.query<ThreadRow>(
        'SELECT * FROM multiplayer_threads WHERE workspace_id=$1 ORDER BY updated_at DESC LIMIT 200',
        [scope.workspaceId],
      );
      const ownedBots = [],
        threads = [];
      const seen = new Set<string>();
      for (const row of rows) {
        const p = await this.publication(scope, row.bot_id);
        if (!seen.has(p.bot_id)) {
          ownedBots.push(await this.ownerArchiveBot(scope, p));
          seen.add(p.bot_id);
        }
        threads.push(await this.summary(scope, row, p, store));
      }
      return {
        enabled: rows.length > 0,
        reason: rows.length
          ? 'Company collaboration is unavailable. Your existing guest conversations remain available to you.'
          : 'Company collaboration is available after an administrator assigns your company.',
        company: null,
        currentUser: profile.user,
        ownedBots,
        joinedBots: [],
        invitations: [],
        threads,
      };
    });
  }
  async people(scope: Authorization, query = '') {
    return {
      people: this.peopleDirectory
        ? await this.peopleDirectory.people(scope, query)
        : (await this.tenancy.companyPeople(scope, query)).map((person) => person.user),
    };
  }
  override async thread(scope: Authorization, id: string): Promise<MultiplayerThread> {
    if (id.startsWith('draft-')) {
      const [row] = await this.store(scope).query<{ json: Draft }>(
        "SELECT json FROM multiplayer_receipts WHERE id=$1 AND json->>'kind'='draft'",
        [id],
      );
      if (!row) denied();
      if (row.json.sentThreadId) return super.thread(scope, row.json.sentThreadId);
      return draftThread(this, scope, row.json);
    }
    return super.thread(scope, id);
  }
  override async artifact(
    scope: Authorization,
    id: string,
    artifactId: string,
  ): Promise<ArtifactRecord & { content: Buffer }> {
    if (!id.startsWith('draft-')) return super.artifact(scope, id, artifactId);
    await this.identity(scope);
    const [row] = await this.store(scope).query<{ json: Draft }>(
      "SELECT json FROM multiplayer_receipts WHERE id=$1 AND json->>'kind'='draft'",
      [id],
    );
    if (
      !row ||
      ![...row.json.artifactIds, ...(row.json.uploadedArtifactIds ?? [])].includes(artifactId)
    )
      denied();
    return this.store(scope).artifact(artifactId, true);
  }
  override async upload(scope: Authorization, id: string, value: unknown) {
    return id.startsWith('draft-')
      ? uploadDraft(this, scope, id, value)
      : super.upload(scope, id, value);
  }
  override async review(
    scope: Authorization,
    id: string,
    input: unknown,
  ): Promise<MultiplayerThread> {
    return id.startsWith('draft-')
      ? reviewDraft(this, scope, id, input)
      : super.review(scope, id, input);
  }
  override async cancel(
    scope: Authorization,
    id: string,
    input: unknown,
  ): Promise<MultiplayerThread> {
    return id.startsWith('draft-')
      ? cancelDraft(this, scope, id, input)
      : super.cancel(scope, id, input);
  }
  async executeTool(
    scope: Authorization,
    context: Parameters<NonNullable<RuntimeDeps['multiplayerTools']>['execute']>[0],
  ): Promise<unknown> {
    return modelTool(this, scope, context);
  }
  async sweep(): Promise<void> {
    for (const scope of await this.tenancy.listWorkspaces()) {
      if (!scope.active) continue;
      try {
        await this.sweepWorkspace(scope);
        await this.deliverResults(scope);
      } catch {
        /* Command-time authorization remains fail closed; a later read-only sweep can reconcile. */
      }
    }
  }
  async deliverResults(ownerScope: Authorization): Promise<void> {
    const store = this.store(ownerScope);
    const threads = await store.query<ThreadRow>(
      "SELECT * FROM multiplayer_threads WHERE workspace_id=$1 AND json->'sourceBot' IS NOT NULL AND status='open' ORDER BY updated_at DESC LIMIT 200",
      [ownerScope.workspaceId],
    );
    const failures: unknown[] = [];
    for (const row of threads) {
      try {
        const requester = await this.tenancy.companyMember(ownerScope, row.requester_user_id);
        if (!requester || !row.json.sourceBot) continue;
        const sourceBot = row.json.sourceBot;
        const p = await this.publication(ownerScope, row.bot_id);
        await this.sourcePolicy(requester.scope, sourceBot.id, p);
        const finished = await store.transaction(async () => {
          await this.authorizeExecution(ownerScope, await store.bot(row.execution_bot_id));
          const results = [];
          for (const task of await store.tasks(row.execution_bot_id)) {
            if (task.status !== 'completed' || row.json.deliveredTaskIds.includes(task.id))
              continue;
            const artifacts = [];
            for (const artifact of (
              await store.query<{ json: ArtifactRecord }>(
                "SELECT json - 'publicShare' - 'objectStorage' AS json FROM artifacts WHERE json->>'taskId'=$1 AND json->>'botId'=$2 ORDER BY created_at,seq LIMIT 8",
                [task.id, row.execution_bot_id],
              )
            ).map((row) => row.json))
              artifacts.push(await store.artifact(artifact.id, true));
            const [reply] = await store.query<{ present: boolean }>(
              "SELECT EXISTS(SELECT 1 FROM chats WHERE bot_id=$1 AND json->>'taskId'=$2 AND json->>'kind'='assistant' AND json->>'streamState'='complete' AND length(trim(json->>'content'))>0) AS present",
              [row.execution_bot_id, task.id],
            );
            results.push({ task, artifacts, onboardingReply: reply?.present === true });
          }
          return results;
        });
        for (const { task, artifacts, onboardingReply } of finished) {
          const target = this.store(requester.scope);
          await target.transaction(async () => {
            await this.identity(ownerScope);
            await this.identity(requester.scope);
            for (const botId of [...new Set([sourceBot.id, row.bot_id])].sort())
              await this.lock(target, botId);
            const currentPublication = await this.publication(requester.scope, row.bot_id);
            const [currentThread] = await target.query<ThreadRow>(
              'SELECT * FROM multiplayer_threads WHERE id=$1',
              [row.id],
            );
            if (
              !currentThread ||
              currentThread.status !== 'open' ||
              Number(currentThread.expires_at) <= Date.now() ||
              currentThread.json.policyRevision !== currentPublication.revision ||
              (await this.access(requester.scope, currentPublication, target)) === 'none'
            )
              denied();
            await this.checkOutgoing(target, requester.scope, sourceBot.id, currentPublication);
            const key = `result:${row.id}:${task.id}`;
            if (
              (await target.query('SELECT id FROM multiplayer_receipts WHERE id=$1', [key])).length
            )
              return;
            const bot = await target.bot(sourceBot.id);
            if (bot.multiplayerExecution) denied();
            if (row.json.sourceTaskId) {
              const parent = await target.task(row.json.sourceTaskId);
              if (parent.botId !== sourceBot.id || parent.deletedAt) denied();
            }
            const artifactIds = [];
            for (const artifact of artifacts)
              artifactIds.push(
                (
                  await target.saveArtifact({
                    name: artifact.name,
                    mime: artifact.mime,
                    content: artifact.content,
                    botId: sourceBot.id,
                    taskId: row.json.sourceTaskId,
                  })
                ).id,
              );
            const result = {
              threadId: row.id,
              taskId: task.id,
              createdAt: task.finishedAt ?? task.createdAt,
              taskCreatedAt: task.createdAt,
              onboardingReply,
              status: task.status,
              result: String(task.result ?? '').slice(0, 40000),
              artifactIds,
            };
            await target.chat(
              sourceBot.id,
              'handoff-result',
              `${p.json.profile.name} replied to your approved company request:\n\n${result.result}`,
              { ...(row.json.sourceTaskId ? { taskId: row.json.sourceTaskId } : {}), artifactIds },
            );
            await target.query(
              'INSERT INTO multiplayer_receipts(id,workspace_id,json) VALUES($1,$2,$3)',
              [key, requester.scope.workspaceId, result],
            );
          });
          await store.transaction(async () => {
            const [fresh] = await store.query<ThreadRow>(
              'SELECT * FROM multiplayer_threads WHERE id=$1 FOR UPDATE',
              [row.id],
            );
            if (fresh && !fresh.json.deliveredTaskIds.includes(task.id))
              await store.query('UPDATE multiplayer_threads SET json=$2 WHERE id=$1', [
                row.id,
                { ...fresh.json, deliveredTaskIds: [...fresh.json.deliveredTaskIds, task.id] },
              ]);
          });
        }
      } catch (error) {
        failures.push(error);
      }
    }
    if (failures.length) {
      if (failures[0] instanceof Error) throw failures[0];
      throw new Error('One or more collaboration deliveries could not be reconciled.');
    }
  }
}
