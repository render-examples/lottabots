import { drainEventQueue } from '../triggers/queue.ts';
import type { Lab } from '../lab.ts';
import { reconcileTaskLiveness } from './task-watchdog.ts';
type Context = Pick<
  Lab,
  | 'closing'
  | 'reconcileSkillResults'
  | 'reconcileRecoveryPayloads'
  | 'store'
  | 'config'
  | 'deps'
  | 'sessions'
  | 'stop'
  | 'pause'
  | 'atomic'
  | 'flushEvents'
  | 'routines'
  | 'pump'
>;
export async function tick(this: Context): Promise<void> {
  if (this.closing) return;
  await this.reconcileSkillResults();
  await this.reconcileRecoveryPayloads();
  await reconcileTaskLiveness.call(this);
  for (const s of this.sessions.values()) {
    if (!s.stopped && Date.now() > s.expiresAt) await this.stop(s, !!s.activeTaskId);
    if (!s.stopped && s.agentBusy && s.mode !== 'agent')
      await this.pause(
        s.botId,
        'An action outcome is uncertain. Inspect the desktop before resuming.',
      );
  }
  await this.atomic(() => this.flushEvents());
  if (!this.closing)
    await drainEventQueue(this, (work) =>
      this.atomic(() => (this.closing ? Promise.resolve() : work())),
    );
  if (!this.closing) await this.routines.tick();
  await Promise.all((await this.store.bots()).map((bot: { id: string }) => this.pump(bot.id)));
}
