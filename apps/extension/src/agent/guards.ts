import type { Effect } from './compare-pages';

/** The idea and the limits follow Nanobrowser's guards against loops. */
const WARN_WITHOUT_EFFECT = 2;
const STOP_WITHOUT_EFFECT = 4;
const STOP_AFTER_ERRORS = 5;

export interface Guards {
  /** Returns a hint for the model when an action keeps doing nothing. Throws when it is hopeless. */
  record: (tool: string, input: unknown, outcome: Effect | 'looked' | 'error') => string | null;
}

/** Notices when the agent goes in circles, which costs money and may annoy the website. */
export function createGuards(): Guards {
  let errors = 0;
  let withoutEffect = new Map<string, number>();
  return {
    record: (tool, input, outcome) => {
      errors = outcome === 'error' ? errors + 1 : 0;
      if (errors >= STOP_AFTER_ERRORS) {
        throw new Error(`${String(errors)} steps in a row didn’t work, so RULEX stopped.`);
      }
      // After a change, the same action may well do something.
      if (outcome === 'changed' || outcome === 'left') withoutEffect = new Map();
      if (outcome !== 'none') return null;

      const key = `${tool} ${JSON.stringify(input)}`;
      const times = (withoutEffect.get(key) ?? 0) + 1;
      withoutEffect.set(key, times);
      if (times >= STOP_WITHOUT_EFFECT) {
        throw new Error(`The same step did nothing ${String(times)} times, so RULEX stopped.`);
      }
      return times >= WARN_WITHOUT_EFFECT
        ? `This did nothing ${String(times)} times now. Try another way, or explain the problem to the user.`
        : null;
    },
  };
}
