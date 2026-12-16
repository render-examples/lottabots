type Job = () => Promise<unknown> | void;

/** Jobs run independently, at most once per interval, without overlap or catch-up.
 * Stop admission synchronously. Callers persist interruption before awaiting the drain. */
export function startMaintenanceJobs(ready: () => boolean, jobs: Record<string, Job>) {
  let stopped = false;
  const running = new Map<string, Promise<void>>();
  const entries = Object.entries(jobs);
  const timer = setInterval(() => {
    for (const [name, run] of entries) {
      if (!ready() || running.has(name)) continue;
      const task = Promise.resolve()
        .then(async () => {
          if (!stopped && ready()) await run();
        })
        .catch(() => {
          // Provider and persistence errors can contain private payloads.
          console.error(`${name} failed`);
        })
        .finally(() => running.delete(name));
      running.set(name, task);
    }
  }, 1000);
  timer.unref();
  return function stop() {
    stopped = true;
    clearInterval(timer);
    return Promise.all(running.values());
  };
}
