// Time budget for a cron that runs many steps in one function. A function
// killed at maxDuration never writes its cron_invocation_log outcome, so every
// step is bounded by its own cap and by what is left of the total.
// A step that runs out of time is not cancelled; we only stop waiting for it.

export class StepTimeoutError extends Error {
  constructor(ms: number) {
    super(ms > 0 ? `timeout ${ms}ms` : 'skipped: no time left');
    this.name = 'StepTimeoutError';
  }
}

// Below this there is no point starting a step.
const MIN_STEP_MS = 500;

export function createStepBudget(totalMs: number) {
  const deadline = Date.now() + totalMs;
  const timedOut: string[] = [];
  const timings: Record<string, number> = {};

  async function run<T>(name: string, capMs: number, fn: (ms: number) => Promise<T>): Promise<T> {
    const ms = Math.min(capMs, deadline - Date.now());
    if (ms < MIN_STEP_MS) {
      timedOut.push(name);
      throw new StepTimeoutError(0);
    }
    const start = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        timedOut.push(name);
        reject(new StepTimeoutError(ms));
      }, ms);
    });
    try {
      return await Promise.race([fn(ms), timeout]);
    } finally {
      clearTimeout(timer);
      timings[name] = Date.now() - start;
    }
  }

  return { run, timedOut, timings };
}
