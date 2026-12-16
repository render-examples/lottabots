import type { Lab } from '../lab.ts';
import type { NotificationService } from '../notifications/service.ts';
import { startMaintenanceJobs } from './maintenance-jobs.ts';

type PendingWork = { reminders: boolean; notifications: boolean; scheduler: boolean };

// This is only a wake-up hint. Each worker still claims work and checks its
// authority in its own transaction. A concurrent insert is seen next second.
export async function pendingWorkspaceWork(store: Lab['store']): Promise<PendingWork> {
  const [work] = await store.query<PendingWork>(
    `SELECT
       EXISTS (SELECT 1 FROM reminders WHERE status='pending') AS reminders,
       (EXISTS (SELECT 1 FROM notification_outbox WHERE status IN ('pending','sending') OR created_at<$2)
        OR EXISTS (SELECT 1 FROM notification_presence WHERE expires_at<=$1)
        OR EXISTS (SELECT 1 FROM notification_installations WHERE expires_at<=$1)) AS notifications,
       (EXISTS (SELECT 1 FROM tasks WHERE json->>'status' IN ('queued','dispatching','running'))
        OR EXISTS (SELECT 1 FROM bot_event_deliveries WHERE json->>'status'='pending')
        OR EXISTS (SELECT 1 FROM routines WHERE json->>'deletedAt' IS NULL AND json->>'enabled'='true')
        OR EXISTS (SELECT 1 FROM result_outbox WHERE digest IS NOT NULL AND delivered_at IS NULL)
        OR EXISTS (SELECT 1 FROM recovery_payloads WHERE payload IS NOT NULL AND applied_at IS NULL
                   AND payload_phase IN ('complete','checkpoint'))) AS scheduler`,
    [Date.now(), Date.now() - 7 * 86400_000],
  );
  return work;
}

export function startWorkspaceJobs(
  ready: () => boolean,
  lab: Lab,
  notifications: Pick<NotificationService, 'tick'>,
  sweep: () => Promise<unknown> | void,
) {
  // Share the single in-flight lookup, never a result from a previous tick.
  // If the hint is unavailable, run the independent jobs as usual.
  let reading: Promise<PendingWork> | undefined;
  const pending = () =>
    (reading ??= pendingWorkspaceWork(lab.store)
      .catch(() => ({ reminders: true, notifications: true, scheduler: true }))
      .finally(() => {
        reading = undefined;
      }));
  return startMaintenanceJobs(ready, {
    'Reminder scheduler': async () => {
      if ((await pending()).reminders && ready()) await lab.reminders.tick();
    },
    'Workspace scheduler': async () => {
      const { scheduler } = await pending();
      if (
        ready() &&
        (scheduler ||
          lab.pendingEvents.length ||
          [...lab.sessions.values()].some((s) => !s.stopped))
      )
        await lab.tick();
    },
    'Notification delivery': async () => {
      if ((await pending()).notifications && ready()) await notifications.tick();
    },
    'Session cleanup': sweep,
  });
}
