import { createHash } from 'node:crypto';
import type { Authorization } from '../../shared/contracts/entities.ts';
import type {
  MultiplayerBot,
  MultiplayerPerson,
  MultiplayerThread,
  MultiplayerThreadStatus,
} from '../../shared/contracts/multiplayer.ts';
import {
  PEOPLE_CONVERSATION_MAX_BOTS,
  PEOPLE_CONVERSATION_MAX_MEMBERS,
  PEOPLE_CONVERSATION_TITLE_MAX_LENGTH,
  PEOPLE_MESSAGE_MAX_LENGTH,
  peopleConversationTitle,
  type PeopleConversation,
  type PeopleConversationBot,
  type PeopleConversationCandidate,
  type PeopleConversationCandidates,
  type PeopleConversationList,
  type PeopleConversationMessage,
  type PeopleConversationSummary,
} from '../../shared/contracts/people-conversations.ts';
import { record } from '../../shared/contracts/validation.ts';
import {
  conversationMessages,
  deleteConversationMessage,
  directKey,
  findConversation,
  findConversationMessage,
  findCreatedConversation,
  findDirectConversation,
  insertConversation,
  insertConversationMessage,
  listConversations,
  updateConversation,
  updateConversationMessage,
  type ConversationBotLink,
  type ConversationMessageData,
  type ConversationRow,
} from '../storage/people-conversations.ts';
import type { Store } from '../store.ts';
import type { CompanyIdentity } from '../tenancy/store.ts';
import type { Publication } from './access.ts';
import { boundedText, denied, identifiers, identifierValue, MultiplayerError } from './policy.ts';
import type { MultiplayerService } from './service.ts';
import { MemoryTypingStore, type TypingStore } from './typing.ts';

type Threads = Pick<
  MultiplayerService,
  | 'tenancy'
  | 'store'
  | 'identity'
  | 'publication'
  | 'ensureOwned'
  | 'directory'
  | 'dto'
  | 'access'
  | 'thread'
  | 'createThread'
  | 'message'
  | 'participant'
>;
const THREAD_MESSAGE_PREFIX = 'thread:';
type PhotoLookup = {
  photoUrls(viewer: Authorization, userIds: readonly string[]): Promise<Map<string, string>>;
};
const TERMINAL: readonly MultiplayerThreadStatus[] = ['closed', 'declined', 'revoked', 'expired'];
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function uniqueViolation(error: unknown): boolean {
  return (
    !!error &&
    typeof error === 'object' &&
    'code' in error &&
    (error as { code: unknown }).code === '23505'
  );
}
function working(thread: Pick<MultiplayerThread, 'tasks'>): boolean {
  return thread.tasks.some((task) => ['queued', 'dispatching', 'running'].includes(task.status));
}

const BOT_PROMPT_MAX = PEOPLE_MESSAGE_MAX_LENGTH;
const CONTEXT_LINE_MAX = 1200;

/**
 * What a bot receives when it is mentioned: everything said since it last
 * spoke, newest kept first when the thread prompt limit forces a cut, then
 * the question addressed to it.
 */
export function botContextPrompt(
  context: readonly Pick<PeopleConversationMessage, 'kind' | 'content' | 'author' | 'bot'>[],
  askerName: string,
  content: string,
  max = BOT_PROMPT_MAX,
): string {
  const ask = `${askerName}: ${content}`;
  if (!context.length) return ask.slice(0, max);
  const head = 'Conversation since you last replied:\n';
  const tail = `\n\nNow ${askerName} is asking you:\n${ask}`;
  const omitted = '(earlier messages omitted)';
  // Room for the omission marker is reserved so a cut is always visible to the bot.
  let budget = max - head.length - tail.length - omitted.length - 1;
  const lines: string[] = [];
  for (const message of [...context].reverse()) {
    const speaker =
      message.kind === 'bot'
        ? `${message.bot?.name ?? 'Bot'} (bot)`
        : (message.author?.label ?? 'Someone');
    const text = message.content.replace(/\s+/gu, ' ').trim();
    const line = `${speaker}: ${text.length > CONTEXT_LINE_MAX ? `${text.slice(0, CONTEXT_LINE_MAX)}…` : text}`;
    if (line.length + 1 > budget) {
      lines.push(omitted);
      break;
    }
    lines.push(line);
    budget -= line.length + 1;
  }
  if (budget < 0) return ask.slice(0, max);
  return `${head}${lines.reverse().join('\n')}${tail}`.slice(0, max);
}

/**
 * Conversations between company members. A bot that joins can read the whole
 * conversation: when someone @mentions it, it receives everything said since it
 * last replied, through its ordinary shared-bot thread, so every existing grant,
 * approval and revocation applies and its owner can read what it saw.
 */
export class PeopleConversations {
  private readonly threads: Threads;
  private readonly photos: PhotoLookup | undefined;
  private readonly photoCache = new Map<string, { expiresAt: number; url: string | null }>();
  private readonly asking = new Map<string, Promise<unknown>>();
  private readonly typingStore: TypingStore;
  constructor(
    threads: Threads,
    photos?: PhotoLookup,
    typing: TypingStore = new MemoryTypingStore(),
  ) {
    this.threads = threads;
    this.photos = photos;
    this.typingStore = typing;
  }

  /** Everyone typing in each conversation except the viewer, keyed by conversation ID. */
  private async othersTyping(scope: Authorization, ids: readonly string[]) {
    const typing = await this.typingStore.typing(ids);
    for (const [id, people] of typing) {
      const others = people.filter((person) => person.id !== scope.userId);
      if (others.length) typing.set(id, others);
      else typing.delete(id);
    }
    return typing;
  }

  /** Members are stored as plain identities; photos are looked up fresh (briefly cached). */
  private async withPhotos(scope: Authorization, people: readonly MultiplayerPerson[]) {
    const now = Date.now(),
      missing = [
        ...new Set(
          people
            .map((person) => person.id)
            .filter((id) => (this.photoCache.get(`${scope.userId}:${id}`)?.expiresAt ?? 0) <= now),
        ),
      ];
    if (this.photos && missing.length) {
      const urls = await this.photos.photoUrls(scope, missing);
      for (const id of missing)
        this.photoCache.set(`${scope.userId}:${id}`, {
          expiresAt: now + 60_000,
          url: urls.get(id) ?? null,
        });
      if (this.photoCache.size > 2000)
        for (const [key, value] of this.photoCache)
          if (value.expiresAt <= now) this.photoCache.delete(key);
    }
    return (person: MultiplayerPerson): MultiplayerPerson => {
      const url = this.photoCache.get(`${scope.userId}:${person.id}`)?.url;
      const { photoUrl: _stale, ...plain } = person;
      return url ? { ...plain, photoUrl: url } : plain;
    };
  }
  private get tenancy() {
    return this.threads.tenancy;
  }

  async list(scope: Authorization): Promise<PeopleConversationList> {
    const actor = await this.threads.identity(scope);
    const rows = (await listConversations(this.threads.store(scope))).filter((row) =>
      this.member(row, scope, actor),
    );
    const photo = await this.withPhotos(
      scope,
      rows.flatMap((row) => row.json.members),
    );
    const typing = await this.othersTyping(
      scope,
      rows.map((row) => row.id),
    );
    return {
      conversations: rows.map((row) => {
        const summary = this.summary(scope, row, actor),
          people = typing.get(row.id);
        return {
          ...summary,
          members: summary.members.map(photo),
          lastAuthor: summary.lastAuthor && photo(summary.lastAuthor),
          ...(people ? { typing: people.map(photo) } : {}),
        };
      }),
    };
  }

  async create(scope: Authorization, value: unknown): Promise<PeopleConversation> {
    const input = record(value),
      requestId = identifierValue(input.requestId, 'Request ID'),
      title = boundedText(input.title, 'Title', PEOPLE_CONVERSATION_TITLE_MAX_LENGTH, true),
      memberIds = identifiers(input.memberIds, PEOPLE_CONVERSATION_MAX_MEMBERS - 1).filter(
        (id) => id !== scope.userId,
      );
    if (!memberIds.length) throw new MultiplayerError('Choose at least one coworker.');
    const actor = await this.threads.identity(scope);
    const others: CompanyIdentity[] = [];
    for (const id of memberIds) {
      const person = await this.tenancy.companyMember(scope, id);
      if (!person) denied();
      others.push(person);
    }
    const store = this.threads.store(scope);
    const key = others.length === 1 ? directKey([scope.userId, others[0].user.id]) : null;
    if (key) {
      const existing = await findDirectConversation(store, actor.company.id, key);
      if (existing && this.member(existing, scope, actor))
        return this.conversation(scope, existing.id);
    }
    const digest = hash({ memberIds: [...memberIds].sort(), title: key ? '' : title });
    let id: string;
    try {
      id = await store.transaction(async () => {
        await this.threads.identity(scope);
        const prior = await findCreatedConversation(store, scope.userId, requestId);
        if (prior) {
          if (prior.json.digest !== digest)
            throw new MultiplayerError('Request ID already used with different people.', 409);
          return prior.id;
        }
        const members = [actor, ...others];
        const saved = await insertConversation(store, {
          workspaceId: scope.workspaceId,
          company_id: actor.company.id,
          created_by_user_id: scope.userId,
          member_user_ids: members.map((member) => member.user.id),
          member_workspace_ids: members.map((member) => member.scope.workspaceId),
          direct_key: key,
          request_id: requestId,
          now: Date.now(),
          json: {
            title: key ? '' : title,
            members: members.map((member) => member.user),
            bots: [],
            digest,
          },
        });
        return saved.id;
      });
    } catch (error) {
      // Both people can open the same direct conversation at once; one row wins.
      if (!key || !uniqueViolation(error)) throw error;
      const existing = await findDirectConversation(store, actor.company.id, key);
      if (!existing || !this.member(existing, scope, actor)) throw error;
      id = existing.id;
    }
    return this.conversation(scope, id);
  }

  async conversation(scope: Authorization, id: string): Promise<PeopleConversation> {
    const actor = await this.threads.identity(scope);
    const row = await this.visible(scope, id, actor);
    const owner =
      row.workspace_id === scope.workspaceId
        ? actor
        : await this.tenancy.companyWorkspaceOwner(scope, row.workspace_id);
    const saved = await conversationMessages(this.threads.store(scope), row.id);
    const messages: PeopleConversationMessage[] = saved.map((message) => {
      const author =
        row.json.members.find((member) => member.id === message.author_user_id) ??
        message.json.author;
      if (message.json.event)
        return {
          id: message.id,
          kind: 'system',
          content: `${author.label} ${message.json.event === 'bot-added' ? 'added' : 'removed'} ${message.json.botName ?? 'a bot'}`,
          createdAt: Number(message.created_at),
          author,
        };
      return {
        id: message.id,
        kind: 'person',
        content: message.json.content,
        createdAt: Number(message.created_at),
        author,
        ...(message.json.botId
          ? { to: { id: message.json.botId, name: message.json.botName ?? 'Bot' } }
          : {}),
      };
    });
    const bots: PeopleConversationBot[] = [];
    // What this conversation already sent each bot, so its thread doesn't echo it back.
    const sent = new Map<string, Set<string>>();
    for (const message of saved)
      if (message.json.botId && !message.json.event)
        (
          sent.get(message.json.botId) ??
          sent.set(message.json.botId, new Set()).get(message.json.botId)
        )?.add(message.json.botPrompt ?? message.json.content);
    for (const link of row.json.bots) {
      const state = await this.botState(scope, link, sent.get(link.botId) ?? new Set());
      if (!state) continue;
      bots.push(state.bot);
      messages.push(...state.messages);
    }
    messages.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
    const summary = this.summary(scope, row, actor);
    const photo = await this.withPhotos(scope, row.json.members);
    const typing = (await this.othersTyping(scope, [row.id])).get(row.id);
    return {
      ...summary,
      members: summary.members.map(photo),
      lastAuthor: summary.lastAuthor && photo(summary.lastAuthor),
      ...(typing ? { typing: typing.map(photo) } : {}),
      messages: messages.map((message) =>
        message.author ? { ...message, author: photo(message.author) } : message,
      ),
      canSend: summary.canSend && !!owner && owner.company.id === row.company_id,
      updatedAt: Math.max(summary.updatedAt, ...messages.map((message) => message.createdAt)),
      bots,
    };
  }

  async message(scope: Authorization, id: string, value: unknown): Promise<PeopleConversation> {
    const input = record(value),
      requestId = identifierValue(input.requestId, 'Request ID'),
      content = boundedText(input.content, 'Message', PEOPLE_MESSAGE_MAX_LENGTH),
      botId = input.botId === undefined ? undefined : identifierValue(input.botId, 'Bot ID');
    if (botId) {
      const sent = await this.serialized(id, () => this.ask(scope, id, requestId, content, botId));
      await this.typingStore.clear(sent.id, scope.userId);
      return sent;
    }
    const conversationId = await this.withConversation(scope, id, async (store, row, actor) => {
      if (await this.duplicate(store, row.id, scope.userId, requestId, content)) return row.id;
      const now = Date.now();
      await insertConversationMessage(
        store,
        row,
        scope.userId,
        requestId,
        {
          content,
          author: actor.user,
          digest: hash({ content }),
        },
        now,
      );
      await updateConversation(store, row.id, this.touched(row, scope.userId, content, now), now);
      return row.id;
    });
    // A sent message ends that person's typing signal without waiting for it to expire.
    await this.typingStore.clear(conversationId, scope.userId);
    return this.conversation(scope, id);
  }

  /** Short-lived and unpersisted: a member's signal that they are composing a message. */
  async typing(scope: Authorization, id: string, value: unknown): Promise<{ ok: true }> {
    const active = record(value).active;
    if (typeof active !== 'boolean')
      throw new MultiplayerError('Typing state must be true or false.');
    const actor = await this.threads.identity(scope);
    const row = await this.visible(scope, id, actor);
    if (active) await this.typingStore.touch(row.id, actor.user);
    else await this.typingStore.clear(row.id, scope.userId);
    return { ok: true };
  }

  async read(scope: Authorization, id: string): Promise<{ ok: true }> {
    await this.withConversation(scope, id, async (store, row) => {
      const now = Date.now();
      if ((row.json.reads?.[scope.userId] ?? 0) >= Number(row.updated_at)) return;
      await updateConversation(store, row.id, {
        ...row.json,
        reads: { ...row.json.reads, [scope.userId]: now },
      });
    });
    return { ok: true };
  }

  async candidates(scope: Authorization, id: string): Promise<PeopleConversationCandidates> {
    const actor = await this.threads.identity(scope);
    const row = await this.visible(scope, id, actor);
    const publications = new Map<string, Publication>();
    for (const bot of await this.threads.store(scope).bots()) {
      if (bot.multiplayerExecution) continue;
      try {
        publications.set(bot.id, await this.threads.ensureOwned(scope, bot.id));
      } catch (error) {
        if (!(error instanceof MultiplayerError)) throw error;
      }
    }
    for (const bot of (await this.threads.directory(scope)).bots)
      if (!publications.has(bot.id))
        publications.set(bot.id, await this.threads.publication(scope, bot.id));
    const others = await this.others(scope, row);
    const bots: PeopleConversationCandidate[] = [];
    for (const p of publications.values()) {
      const bot = await this.threads.dto(scope, p);
      if (row.json.bots.some((link) => link.botId === p.bot_id)) continue;
      bots.push({ bot, ...(await this.eligibility(scope, p, bot, others)) });
    }
    bots.sort(
      (a, b) => Number(b.eligible) - Number(a.eligible) || a.bot.name.localeCompare(b.bot.name),
    );
    return { bots };
  }

  async addBot(scope: Authorization, id: string, value: unknown): Promise<PeopleConversation> {
    const botId = identifierValue(record(value).botId, 'Bot ID');
    const actor = await this.threads.identity(scope);
    const row = await this.visible(scope, id, actor);
    if (row.json.bots.some((link) => link.botId === botId)) return this.conversation(scope, id);
    const p = await this.threads.publication(scope, botId);
    const bot = await this.threads.dto(scope, p);
    const verdict = await this.eligibility(scope, p, bot, await this.others(scope, row));
    if (!verdict.eligible) throw new MultiplayerError(verdict.reason, 409);
    await this.withConversation(scope, id, async (store, current, actor) => {
      if (current.json.bots.some((link) => link.botId === botId)) return;
      if (current.json.bots.length >= PEOPLE_CONVERSATION_MAX_BOTS)
        throw new MultiplayerError(
          `A conversation can include up to ${PEOPLE_CONVERSATION_MAX_BOTS} bots.`,
          409,
        );
      // Members may have changed while eligibility was checked outside this lock.
      if (current.member_user_ids.join() !== row.member_user_ids.join())
        throw new MultiplayerError('People in this conversation changed. Try again.', 409);
      const now = Date.now();
      const link: ConversationBotLink = {
        botId,
        name: bot.name,
        ...(bot.avatar ? { avatar: bot.avatar } : {}),
        addedBy: scope.userId,
        addedAt: now,
      };
      await this.event(store, current, actor, 'bot-added', link, now);
      await updateConversation(
        store,
        current.id,
        { ...current.json, bots: [...current.json.bots, link] },
        now,
      );
    });
    return this.conversation(scope, id);
  }

  async removeBot(scope: Authorization, id: string, botId: string): Promise<PeopleConversation> {
    await this.withConversation(scope, id, async (store, row, actor) => {
      const link = row.json.bots.find((item) => item.botId === botId);
      if (!link) return;
      const now = Date.now();
      await this.event(store, row, actor, 'bot-removed', link, now);
      await updateConversation(
        store,
        row.id,
        { ...row.json, bots: row.json.bots.filter((item) => item.botId !== botId) },
        now,
      );
    });
    return this.conversation(scope, id);
  }

  private async ask(
    scope: Authorization,
    id: string,
    requestId: string,
    content: string,
    botId: string,
  ): Promise<PeopleConversation> {
    // The bot reads everything said since it last spoke here, as the asker sees it.
    const before = await this.conversation(scope, id);
    const known = before.bots.find((item) => item.bot.id === botId);
    if (known?.status === 'pending')
      throw new MultiplayerError(
        `${known.bot.name} is waiting for its owner to approve the first request.`,
        409,
      );
    const planned = await this.withConversation(scope, id, async (store, row, actor) => {
      const link = row.json.bots.find((item) => item.botId === botId);
      if (!link) throw new MultiplayerError('Add this bot to the conversation first.', 409);
      const prior = await findConversationMessage(store, row.id, scope.userId, requestId);
      if (prior) {
        if (prior.json.digest !== hash({ content, botId }))
          throw new MultiplayerError('Request ID already used.', 409);
        return prior.json.delivered ? null : { row, link, message: prior };
      }
      const now = Date.now();
      const botPrompt = botContextPrompt(
        before.messages.filter(
          (message) =>
            message.createdAt > (link.seenUntil ?? 0) &&
            message.kind !== 'system' &&
            message.bot?.id !== botId &&
            // The bot already has messages that were sent in its own thread.
            !(message.to?.id === botId && message.id.startsWith(THREAD_MESSAGE_PREFIX)),
        ),
        actor.user.label,
        content,
      );
      const json: ConversationMessageData = {
        content,
        author: actor.user,
        digest: hash({ content, botId }),
        botId,
        botName: link.name,
        botPrompt,
        delivered: false,
      };
      await insertConversationMessage(store, row, scope.userId, requestId, json, now);
      await updateConversation(store, row.id, this.touched(row, scope.userId, content, now), now);
      const message = await findConversationMessage(store, row.id, scope.userId, requestId);
      if (!message) denied();
      return { row, link, message };
    });
    if (!planned) return this.conversation(scope, id);
    const { row, link, message } = planned;
    const prompt = message.json.botPrompt ?? content;
    // Idempotent per sender and message: a retried request reuses the same thread work.
    const threadRequestId = `pc-${hash({ id, userId: scope.userId, requestId }).slice(0, 40)}`;
    let threadId = link.threadId,
      requesterId = link.requesterId;
    try {
      const status = await this.requesterStatus(scope, link);
      if (threadId && status === 'pending')
        throw new MultiplayerError(
          `${link.name} is waiting for its owner to approve the first request.`,
          409,
        );
      if (threadId && requesterId && status === 'open') {
        await this.syncParticipants(scope, row, link);
        await this.threads.message(scope, threadId, { requestId: threadRequestId, prompt });
      } else {
        const thread = await this.threads.createThread(scope, botId, {
          requestId: threadRequestId,
          prompt,
          title:
            `With ${peopleConversationTitle(row.json.members, scope.userId, row.json.title)}`.slice(
              0,
              PEOPLE_CONVERSATION_TITLE_MAX_LENGTH,
            ),
        });
        threadId = thread.id;
        requesterId = scope.userId;
      }
    } catch (error) {
      // A definite refusal never reached the bot; drop the message so the sender can retry.
      // Anything uncertain stays saved and is resumed by retrying the same request.
      if (error instanceof MultiplayerError)
        await this.withConversation(scope, id, async (store) => {
          const current = await findConversationMessage(store, row.id, scope.userId, requestId);
          if (current && !current.json.delivered)
            await deleteConversationMessage(store, current.id);
        });
      throw error;
    }
    const linked = await this.withConversation(scope, id, async (store, current) => {
      const saved = await findConversationMessage(store, current.id, scope.userId, requestId);
      if (saved && !saved.json.delivered)
        await updateConversationMessage(store, saved.id, { ...saved.json, delivered: true });
      const createdAt = Number(saved?.created_at ?? Date.now());
      const bots = current.json.bots.map((item) =>
        item.botId === botId
          ? { ...item, threadId, requesterId, seenUntil: Math.max(item.seenUntil ?? 0, createdAt) }
          : item,
      );
      await updateConversation(store, current.id, { ...current.json, bots });
      return bots.find((item) => item.botId === botId);
    });
    if (linked && threadId) await this.syncParticipants(scope, row, linked);
    return this.conversation(scope, id);
  }

  /** Everyone in the conversation already has bot access; the requester shares the thread with them. */
  private async syncParticipants(
    scope: Authorization,
    row: ConversationRow,
    link: ConversationBotLink,
  ): Promise<void> {
    if (!link.threadId || !link.requesterId) return;
    const requester = await this.tenancy.companyMember(scope, link.requesterId);
    if (!requester) return;
    let thread: MultiplayerThread;
    try {
      thread = await this.threads.thread(requester.scope, link.threadId);
    } catch (error) {
      if (error instanceof MultiplayerError) return;
      throw error;
    }
    if (thread.status !== 'open' || !thread.canManageParticipants) return;
    const present = new Set([
      thread.requester.id,
      thread.bot.owner.id,
      ...thread.participants.map((person) => person.id),
    ]);
    for (const member of row.json.members) {
      if (present.has(member.id)) continue;
      try {
        await this.threads.participant(requester.scope, link.threadId, member.id);
      } catch (error) {
        if (!(error instanceof MultiplayerError)) throw error;
      }
    }
  }

  private async requesterStatus(
    scope: Authorization,
    link: ConversationBotLink,
  ): Promise<MultiplayerThreadStatus | undefined> {
    if (!link.threadId || !link.requesterId) return undefined;
    const requester = await this.tenancy.companyMember(scope, link.requesterId);
    if (!requester) return undefined;
    try {
      return (await this.threads.thread(requester.scope, link.threadId)).status;
    } catch (error) {
      if (error instanceof MultiplayerError) return undefined;
      throw error;
    }
  }

  private async botState(
    scope: Authorization,
    link: ConversationBotLink,
    sentFromConversation: ReadonlySet<string> = new Set(),
  ): Promise<{ bot: PeopleConversationBot; messages: PeopleConversationMessage[] } | undefined> {
    let p: Publication, bot: MultiplayerBot;
    try {
      p = await this.threads.publication(scope, link.botId);
      bot = await this.threads.dto(scope, p);
    } catch (error) {
      if (error instanceof MultiplayerError) return undefined;
      throw error;
    }
    const access = bot.access;
    const owner = access === 'owner' ? 'you' : bot.owner.label;
    const base = { bot, ...(link.threadId ? { threadId: link.threadId } : {}) };
    if (access === 'none')
      return {
        bot: {
          ...base,
          status: 'unavailable',
          working: false,
          canAsk: false,
          note: `You can’t use ${bot.name}.`,
        },
        messages: [],
      };
    let thread: MultiplayerThread | undefined;
    if (link.threadId)
      try {
        thread = await this.threads.thread(scope, link.threadId);
      } catch (error) {
        if (!(error instanceof MultiplayerError)) throw error;
      }
    if (!thread)
      return {
        bot: {
          ...base,
          status: link.threadId ? 'unavailable' : 'ready',
          working: false,
          canAsk: true,
          note: access === 'request' ? `${owner} approves each new request to ${bot.name}.` : '',
        },
        messages: [],
      };
    const fresh = TERMINAL.includes(thread.status);
    const botRef = { id: bot.id, name: bot.name, ...(bot.avatar ? { avatar: bot.avatar } : {}) };
    const messages: PeopleConversationMessage[] = [];
    for (const message of thread.messages) {
      if (message.kind === 'bot')
        messages.push({
          id: `bot:${thread.id}:${message.id}`,
          kind: 'bot',
          content: message.content,
          createdAt: message.createdAt,
          author: null,
          bot: botRef,
        });
      // Someone wrote to the bot from its own thread; show it here as theirs.
      else if (
        message.kind === 'user' &&
        message.author &&
        !sentFromConversation.has(message.content)
      )
        messages.push({
          id: `${THREAD_MESSAGE_PREFIX}${thread.id}:${message.id}`,
          kind: 'person',
          content: message.content,
          createdAt: message.createdAt,
          author: message.author,
          to: { id: bot.id, name: bot.name },
        });
    }
    for (const task of thread.tasks)
      if (task.error)
        messages.push({
          id: `task:${thread.id}:${task.id}`,
          kind: 'system',
          content: `${bot.name} couldn’t finish that request.`,
          createdAt: task.finishedAt ?? task.createdAt,
          author: null,
          bot: { id: bot.id, name: bot.name },
        });
    return {
      bot: {
        ...base,
        status: thread.status,
        working: working(thread),
        canAsk: fresh || thread.canSend,
        note:
          thread.status === 'pending'
            ? `Waiting for ${owner} to approve.`
            : fresh
              ? `Asking ${bot.name} again starts a new thread.`
              : !thread.canSend
                ? `Only people with chat access can ask ${bot.name} here.`
                : '',
      },
      messages,
    };
  }

  private async eligibility(
    scope: Authorization,
    p: Publication,
    bot: MultiplayerBot,
    others: CompanyIdentity[],
  ): Promise<{ eligible: boolean; reason: string }> {
    if (bot.access === 'none') return { eligible: false, reason: `You can’t use ${bot.name}.` };
    const own = bot.access === 'owner';
    if (p.json.visibility === 'private')
      return { eligible: false, reason: `${bot.name} is private. Share it first.` };
    const blocked: string[] = [];
    for (const person of others) {
      let access: MultiplayerBot['access'] = 'none';
      try {
        access = await this.threads.access(person.scope, p);
      } catch (error) {
        if (!(error instanceof MultiplayerError)) throw error;
      }
      if (access === 'none') blocked.push(person.user.label);
    }
    if (blocked.length)
      return {
        eligible: false,
        reason: own
          ? `Share ${bot.name} with ${blocked.join(', ')} first.`
          : `${blocked.join(', ')} can’t use ${bot.name}.`,
      };
    return {
      eligible: true,
      reason:
        bot.access === 'request'
          ? `${bot.owner.label} approves each request.`
          : own
            ? 'Your bot'
            : `${bot.owner.label}’s bot`,
    };
  }

  private async others(scope: Authorization, row: ConversationRow): Promise<CompanyIdentity[]> {
    const people: CompanyIdentity[] = [];
    for (const id of row.member_user_ids) {
      if (id === scope.userId) continue;
      const person = await this.tenancy.companyMember(scope, id);
      if (person) people.push(person);
    }
    return people;
  }

  private member(row: ConversationRow, scope: Authorization, actor: CompanyIdentity): boolean {
    return row.member_user_ids.includes(scope.userId) && row.company_id === actor.company.id;
  }

  /** Resolve under the caller's own SELECT policy before any owner-scope write. */
  private async visible(
    scope: Authorization,
    id: string,
    actor: CompanyIdentity,
  ): Promise<ConversationRow> {
    const row = await findConversation(this.threads.store(scope), identifierValue(id));
    if (!row || !this.member(row, scope, actor)) denied();
    return row;
  }

  private async withConversation<T>(
    scope: Authorization,
    id: string,
    fn: (store: Store, row: ConversationRow, actor: CompanyIdentity) => Promise<T>,
  ): Promise<T> {
    const actor = await this.threads.identity(scope);
    const visible = await this.visible(scope, id, actor);
    const owner =
      visible.workspace_id === scope.workspaceId
        ? actor
        : await this.tenancy.companyWorkspaceOwner(scope, visible.workspace_id);
    if (!owner || owner.company.id !== visible.company_id)
      throw new MultiplayerError(
        'This conversation is read-only because the person who started it left the company.',
        409,
      );
    const store = this.threads.store(owner.scope);
    return store.transaction(async () => {
      await this.threads.identity(scope);
      await this.threads.identity(owner.scope);
      const row = await findConversation(store, visible.id, true);
      if (!row || !this.member(row, scope, actor)) denied();
      return fn(store, row, actor);
    });
  }

  private async duplicate(
    store: Store,
    conversationId: string,
    userId: string,
    requestId: string,
    content: string,
    botId?: string,
  ): Promise<boolean> {
    const prior = await findConversationMessage(store, conversationId, userId, requestId);
    if (!prior) return false;
    if (prior.json.digest !== hash(botId ? { content, botId } : { content }))
      throw new MultiplayerError('Request ID already used.', 409);
    return true;
  }

  private async event(
    store: Store,
    row: ConversationRow,
    actor: CompanyIdentity,
    event: NonNullable<ConversationMessageData['event']>,
    link: ConversationBotLink,
    now: number,
  ): Promise<void> {
    await insertConversationMessage(
      store,
      row,
      actor.user.id,
      `${event}:${link.botId}:${now}`,
      {
        content: '',
        author: actor.user,
        digest: hash({ event, botId: link.botId, now }),
        event,
        botId: link.botId,
        botName: link.name,
      },
      now,
    );
  }

  private touched(row: ConversationRow, userId: string, content: string, now: number) {
    return {
      ...row.json,
      lastMessage: content.slice(0, 180),
      lastAuthorId: userId,
      reads: { ...row.json.reads, [userId]: now },
    };
  }

  private summary(
    scope: Authorization,
    row: ConversationRow,
    actor: CompanyIdentity,
  ): PeopleConversationSummary {
    const updatedAt = Number(row.updated_at);
    const lastAuthor =
      row.json.members.find((member) => member.id === row.json.lastAuthorId) ?? null;
    return {
      id: row.id,
      kind: row.direct_key ? 'direct' : 'group',
      title: peopleConversationTitle(row.json.members, scope.userId, row.json.title),
      members: row.json.members,
      bots: row.json.bots.map((link) => ({
        id: link.botId,
        name: link.name,
        ...(link.avatar ? { avatar: link.avatar } : {}),
        ...(link.threadId ? { threadId: link.threadId } : {}),
      })),
      createdAt: Number(row.created_at),
      updatedAt,
      lastMessage: row.json.lastMessage ?? '',
      lastAuthor,
      unread:
        !!row.json.lastAuthorId &&
        row.json.lastAuthorId !== scope.userId &&
        (row.json.reads?.[scope.userId] ?? 0) < updatedAt,
      canSend: row.company_id === actor.company.id,
    };
  }

  private async serialized<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.asking.get(key) ?? Promise.resolve();
    const next = previous.then(fn, fn);
    const tail = next.catch(() => undefined);
    this.asking.set(key, tail);
    try {
      return await next;
    } finally {
      if (this.asking.get(key) === tail) this.asking.delete(key);
    }
  }
}
