export interface WorkClock {
  /** Milliseconds spent so far, without the time spent waiting for the user. */
  elapsed: () => number;
  /** Stops the clock until `waiting` ends. */
  pauseFor: <T>(waiting: Promise<T>) => Promise<T>;
  /** Rejects with `message` when the work takes longer. The work itself is not stopped. */
  limit: <T>(work: Promise<T>, ms: number, message: string) => Promise<T>;
}

export function createWorkClock(): WorkClock {
  let paused = 0;
  let pausedSince: number | null = null;
  const start = Date.now();
  const elapsed = () => (pausedSince ?? Date.now()) - start - paused;

  return {
    elapsed,
    pauseFor: async (waiting) => {
      pausedSince ??= Date.now();
      try {
        return await waiting;
      } finally {
        paused += Date.now() - pausedSince;
        pausedSince = null;
      }
    },
    limit: (work, ms, message) => {
      const end = elapsed() + ms;
      return new Promise((resolve, reject) => {
        let timer: ReturnType<typeof setTimeout>;
        const check = () => {
          const left = end - elapsed();
          if (left <= 0) reject(new Error(message));
          else timer = setTimeout(check, left);
        };
        check();
        void work.then(resolve, reject).finally(() => {
          clearTimeout(timer);
        });
      });
    },
  };
}
