import type { AssistantRuntime } from '@assistant-ui/react';
import { useEffect } from 'react';
import { usePrivateSession } from '../../components/private-session';

/** Refresh well inside the server's 6-second expiry so steady typing never flickers. */
export const TYPING_REFRESH_MS = 3000;

/**
 * Tells the other members while this person edits an unsent draft. Signals are
 * best-effort: a lost request only shortens or delays the indicator, and the
 * server expires anything this page fails to clear.
 */
export function useTypingSignal(runtime: AssistantRuntime, conversationId: string, enabled: boolean) {
  const { scope } = usePrivateSession();
  useEffect(() => {
    if (!enabled) return;
    const path = `/api/multiplayer/conversations/${encodeURIComponent(conversationId)}/typing`;
    let active = false,
      sentAt = 0,
      last = runtime.thread.composer.getState().text;
    const send = (next: boolean) => {
      active = next;
      sentAt = Date.now();
      scope.json<unknown>(path, { active: next }).catch(() => undefined);
    };
    const stop = () => {
      if (active) send(false);
    };
    const unsubscribe = runtime.thread.composer.subscribe(() => {
      const text = runtime.thread.composer.getState().text;
      if (text === last) return;
      last = text;
      if (!text.trim()) stop();
      else if (!active || Date.now() - sentAt >= TYPING_REFRESH_MS) send(true);
    });
    window.addEventListener('pagehide', stop);
    return () => {
      unsubscribe();
      window.removeEventListener('pagehide', stop);
      stop();
    };
  }, [runtime, conversationId, enabled, scope]);
}
