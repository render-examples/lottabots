import { useEffect, useRef, useState } from 'react';
import type { VisibleBotProgress } from './bot-progress.ts';
import type { SessionScope } from './session-scope.ts';
import { readBotProgressStream, retainBotProgress } from './bot-progress-stream.ts';

function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const aborted = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', aborted);
      resolve();
    }, ms);
    signal.addEventListener('abort', aborted, { once: true });
  });
}

export function useBotProgress(
  botId: string | undefined,
  scope: SessionScope,
  onRefresh: () => void,
  onUnauthorized: () => void,
): { progress: VisibleBotProgress | null; connected: boolean } {
  const [progress, setProgress] = useState<VisibleBotProgress | null>(null);
  const [connectedBot, setConnectedBot] = useState<string | null>(null);
  const callbacks = useRef({ onRefresh, onUnauthorized });
  callbacks.current = { onRefresh, onUnauthorized };
  useEffect(() => {
    const controller = new AbortController(),
      signal = controller.signal;
    setProgress(null);
    setConnectedBot(null);
    if (!botId) return () => controller.abort();
    let signature = '';
    const run = async () => {
      let failures = 0;
      while (!signal.aborted) {
        try {
          scope.assertActive();
          const response = await scope.fetch(`/api/bots/${encodeURIComponent(botId)}/progress`, {
            headers: { Accept: 'text/event-stream' },
            signal,
          });
          await readBotProgressStream(response, {
            signal,
            assertActive: scope.assertActive,
            onProgress: (snapshot) => {
              if (snapshot.botId !== botId) throw new Error('Bot progress scope changed');
              failures = 0;
              setConnectedBot(botId);
              setProgress((previous) => retainBotProgress(previous, snapshot));
              const current = JSON.stringify(
                snapshot.tasks.map((task) => [
                  task.id,
                  task.status,
                  task.resumeCount,
                  task.partialReply?.turn,
                ]),
              );
              if (signature !== current) {
                signature = current;
                callbacks.current.onRefresh();
              }
            },
            onRefresh: () => callbacks.current.onRefresh(),
            onUnauthorized: () => {
              scope.dispose();
              controller.abort();
              callbacks.current.onUnauthorized();
            },
          });
          if (signal.aborted) return;
          setConnectedBot(null);
          scope.assertActive();
          // The server rotates healthy streams periodically to rebind session auth.
          await delay(100, signal);
        } catch {
          if (signal.aborted) return;
          setConnectedBot(null);
          try {
            scope.assertActive();
          } catch {
            return;
          }
          if (++failures >= 4) return; // Canonical polling remains the fallback.
          await delay(250 * 2 ** (failures - 1), signal);
        }
      }
    };
    void run().catch(() => {});
    return () => {
      controller.abort();
    };
  }, [botId, scope]);
  return {
    progress: progress?.botId === botId ? progress : null,
    connected: connectedBot === botId && !!botId,
  };
}
