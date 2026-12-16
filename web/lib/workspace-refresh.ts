import { ApiError, type Bot, type Task } from './api.ts';

type RefreshBot = Pick<Bot, 'paused' | 'deletingAt' | 'workspace' | 'desktop'> & {
  tasks: readonly Pick<Task, 'status'>[];
};

/** The selected bot streams changes. Keep polling for everything else in the
 * workspace, with a fast fallback during a run if streaming is unavailable. */
export function workspaceRefreshInterval(
  bots: readonly RefreshBot[] | undefined,
  error: Error | null,
  connected: boolean,
): number | false {
  if (error instanceof ApiError && error.status === 401) return false;
  if (!bots || error) return 1500;
  if (
    bots.some(
      (bot) =>
        !bot.paused &&
        bot.tasks.some((task) => ['running', 'dispatching', 'queued'].includes(task.status)),
    )
  )
    return connected ? 1500 : 250;
  if (
    bots.some(
      (bot) =>
        bot.deletingAt ||
        bot.desktop?.agentBusy ||
        bot.desktop?.draining ||
        bot.desktop?.status === 'ready' ||
        [bot.desktop?.status, bot.workspace?.status].some(
          (status) => status === 'starting' || status === 'dispatch-unknown',
        ),
    )
  )
    return 1500;
  return 5000;
}
