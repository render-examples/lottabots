import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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

export function usePeopleConversations(enabled = true) {
  const { scope } = usePrivateSession();
  return useQuery({
    queryKey: peopleConversationsKey,
    queryFn: async ({ signal }) =>
      parsePeopleConversationList(
        await scope.json<unknown>('/api/multiplayer/conversations', undefined, signal),
      ),
    enabled,
    refetchInterval: 4000,
    retry: false,
  });
}
export function usePeopleConversation(id: string) {
  const { scope } = usePrivateSession();
  return useQuery({
    queryKey: [...peopleConversationsKey, id],
    queryFn: async ({ signal }) =>
      parsePeopleConversation(await scope.json<unknown>(path(id), undefined, signal)),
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
/** Opens the direct conversation with one coworker, creating it on first use. */
export function useStartPeopleConversation() {
  const { scope } = usePrivateSession(),
    client = useQueryClient(),
    identities = useRequestIdentity();
  return useMutation({
    mutationFn: async (memberIds: string[]) => {
      const body = { memberIds };
      return parsePeopleConversation(
        await scope.json<unknown>('/api/multiplayer/conversations', {
          ...body,
          requestId: identities.get('start', body),
        }),
      );
    },
    onSuccess: async (conversation) => {
      scope.assertActive();
      identities.clear('start');
      client.setQueryData([...peopleConversationsKey, conversation.id], conversation);
      await client.invalidateQueries({ queryKey: peopleConversationsKey, exact: true });
    },
    retry: false,
  });
}
export function useConversationAction(id: string) {
  const { scope } = usePrivateSession(),
    client = useQueryClient();
  return useMutation({
    mutationFn: async ({ action, body }: { action: string; body: unknown }) =>
      parsePeopleConversation(await scope.json<unknown>(path(id, action), body)),
    onSuccess: async (conversation) => {
      scope.assertActive();
      client.setQueryData([...peopleConversationsKey, id], conversation);
      await client.invalidateQueries({ queryKey: peopleConversationsKey, exact: true });
    },
    retry: false,
  });
}
export function useMarkConversationRead(id: string) {
  const { scope } = usePrivateSession(),
    client = useQueryClient();
  return useMutation({
    mutationFn: async () => scope.json<unknown>(path(id, 'read'), {}),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: peopleConversationsKey, exact: true });
    },
    retry: false,
  });
}
