import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { SessionScope } from '../../lib/session-scope';
import { usePrivateSession } from '../../components/private-session';
import { multiplayerKey } from './queries';
import {
  parsePeopleConversation,
  parsePeopleConversationCandidates,
  parsePeopleConversationList,
} from './people-validation';
import { useRequestIdentity } from './use-request-identity';

export const peopleConversationsKey = [...multiplayerKey, 'conversations'] as const;
const path = (id: string, action = '') =>
  `/api/multiplayer/conversations/${encodeURIComponent(id)}${action ? `/${action}` : ''}`;

export function usePeopleConversations(enabled = true, { poll = false } = {}) {
  const { scope } = usePrivateSession();
  return useQuery({
    queryKey: peopleConversationsKey,
    queryFn: async ({ signal }) =>
      parsePeopleConversationList(
        await scope.json<unknown>('/api/multiplayer/conversations', undefined, signal),
      ),
    enabled,
    refetchInterval: poll ? 4000 : false,
    retry: false,
  });
}
export function usePeopleConversation(id: string) {
  const { scope } = usePrivateSession();
  return useQuery({
    queryKey: [...peopleConversationsKey, id],
    queryFn: async ({ signal }) =>
      parsePeopleConversation(await scope.json<unknown>(path(id), undefined, signal), id),
    refetchInterval: 1500,
    retry: false,
  });
}
export function usePeopleConversationCandidates(id: string, enabled: boolean) {
  const { scope } = usePrivateSession();
  return useQuery({
    queryKey: [...peopleConversationsKey, id, 'candidates'],
    queryFn: async ({ signal }) =>
      parsePeopleConversationCandidates(
        await scope.json<unknown>(path(id, 'bots'), undefined, signal),
      ),
    enabled,
    retry: false,
  });
}
async function cacheConversation(
  client: QueryClient,
  scope: Pick<SessionScope, 'assertActive'>,
  conversation: ReturnType<typeof parsePeopleConversation>,
) {
  const key = [...peopleConversationsKey, conversation.id];
  await client.cancelQueries({ queryKey: key, exact: true });
  scope.assertActive();
  client.setQueryData(key, conversation);
  // The confirmed message is already visible. Refresh the sidebar in the background.
  void client.invalidateQueries({ queryKey: peopleConversationsKey, exact: true });
}

/** Opens the direct conversation with one coworker, creating it on first use. */
export function useStartPeopleConversation() {
  const { scope } = usePrivateSession(),
    client = useQueryClient(),
    identities = useRequestIdentity();
  return useMutation({
    mutationFn: async ({
      memberIds,
      firstMessage,
    }: {
      memberIds: string[];
      firstMessage?: string;
    }) => {
      const body = { memberIds };
      const conversation = parsePeopleConversation(
        await scope.json<unknown>('/api/multiplayer/conversations', {
          ...body,
          requestId: identities.get('start', body),
        }),
      );
      if (!firstMessage) return conversation;
      const message = { content: firstMessage };
      return parsePeopleConversation(
        await scope.json<unknown>(path(conversation.id, 'messages'), {
          ...message,
          requestId: identities.get(conversation.id, message),
        }),
        conversation.id,
      );
    },
    onSuccess: async (conversation, { firstMessage }) => {
      scope.assertActive();
      identities.clear('start');
      if (firstMessage) identities.clear(conversation.id);
      await cacheConversation(client, scope, conversation);
    },
    retry: false,
  });
}
export function useConversationAction(id: string) {
  const { scope } = usePrivateSession(),
    client = useQueryClient();
  return useMutation({
    mutationFn: async ({ action, body }: { action: string; body: unknown }) =>
      parsePeopleConversation(await scope.json<unknown>(path(id, action), body), id),
    onSuccess: async (conversation) => {
      scope.assertActive();
      await cacheConversation(client, scope, conversation);
    },
    retry: false,
  });
}
export function useMarkConversationRead(id: string) {
  const { scope } = usePrivateSession(),
    client = useQueryClient();
  return useMutation({
    mutationFn: async (readThroughId: string) =>
      scope.json<unknown>(path(id, 'read'), { readThroughId }),
    onSuccess: async () => {
      scope.assertActive();
      await client.invalidateQueries({ queryKey: peopleConversationsKey, exact: true });
    },
    retry: false,
  });
}
