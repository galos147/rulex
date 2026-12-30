import type { AgentMessage, ContentBlock, ReplyEvent } from '@rulex/protocol';
import type { PageTools, ToolResult } from '@/ai/page-tools';
import { DeclinedError } from '@/ai/permissions';
import { ChatServiceError, type ReplyOptions } from '@/chat/service';
import type { Step } from '@/chat/types';
import { errorMessage } from '@/messaging/errors';
import { createGuards, type Guards } from './guards';
import type { WorkClock } from './work-clock';

/** Together they bound what one message can cost. Times are in milliseconds. */
export interface Limits {
  rounds: number;
  /** Working time for the whole task, without waiting for the user. */
  task: number;
  /** One step on the page. Longer than the limits inside the page tools. */
  step: number;
  /** Silence from the model. It may think for minutes without writing. */
  model: number;
  /** Waits before asking a busy model again. */
  retries: readonly number[];
}

export const LIMITS: Limits = {
  rounds: 50,
  task: 30 * 60_000,
  step: 120_000,
  model: 5 * 60_000,
  retries: [2000, 10_000],
};
/** Longer than this, and the user should decide whether to wait. */
const MAX_RETRY_WAIT_MS = 60_000;

export interface Task {
  /** Asks the model. Problems arrive as an `error` event. */
  ask: (messages: AgentMessage[], signal: AbortSignal) => AsyncGenerator<ReplyEvent>;
  page: PageTools;
  messages: AgentMessage[];
  clock: WorkClock;
  limits: Limits;
  options: Omit<ReplyOptions, 'onQuestion'>;
}

/** Claude knows this exact text as "an earlier step failed". */
const NOT_EXECUTED = 'Not executed: an earlier action in this turn failed.';
const PAGE_LEFT = 'Not executed: another page may be open now. Look at it before you act on it.';
const REMINDER =
  'Before you finish: it is not certain that your last action worked. Look at the page. If it didn’t work, try again or say so. If it did, answer without repeating yourself.';
const UNCERTAIN = '\n\n[RULEX couldn’t confirm that its last step worked. Check the page.]';

const LOOKING = new Set(['read_page', 'get_page_text', 'screenshot', 'wait']);
/** These rarely change a page, so nothing needs to be confirmed. */
const HARMLESS = new Set(['hover', 'scroll', 'scroll_to']);

/** What these are given can be private, and error messages may repeat it. */
const WRITING = new Set(['type', 'key', 'form_input']);

const ACTIVITIES: Record<string, string> = {
  read_page: 'Reading the page',
  get_page_text: 'Reading the page',
  screenshot: 'Looking at the page',
  navigate: 'Opening a page',
  left_click: 'Clicking',
  double_click: 'Clicking',
  triple_click: 'Clicking',
  hover: 'Pointing',
  scroll: 'Scrolling',
  scroll_to: 'Scrolling',
  type: 'Typing',
  key: 'Pressing keys',
  form_input: 'Filling in a field',
  wait: 'Waiting',
};

/**
 * The agent loop: ask the model, carry out what it asks for, show it the result, repeat. Resolves to
 * everything the model wrote once it is finished.
 */
export async function runTask(task: Task): Promise<string> {
  const { messages, clock, limits, options } = task;
  const guards = createGuards();
  let reply = '';
  const write = (chunk: string) => {
    reply += chunk;
    options.onText(chunk);
  };
  /** The last action may not have worked, and nobody has looked since. */
  let uncertain = false;
  let reminded = false;

  for (let round = 1; ; round++) {
    let started = false;
    const { stopReason, content } = await askModel(task, (chunk) => {
      if (!started && reply) write('\n\n');
      started = true;
      write(chunk);
    });

    if (stopReason !== 'tool_use') {
      if (stopReason === 'max_tokens') write('\n\n[This reply was too long and was cut off.]');
      else if (uncertain && !reminded) {
        reminded = true;
        remind(messages, content);
        continue;
      }
      if (!reply.trim()) throw failed('The model sent an empty reply. Try again.');
      if (uncertain) write(UNCERTAIN);
      return reply;
    }
    if (round >= limits.rounds) {
      throw failed('RULEX took many steps without finishing. Check the page before you go on.');
    }
    if (clock.elapsed() >= limits.task) {
      throw failed('This is taking very long, so RULEX paused. Check the page before you go on.');
    }

    const outcome = await runTools(task, content, guards);
    // The model's own blocks go back exactly as they came; Claude's API checks that.
    messages.push({ role: 'assistant', content }, { role: 'user', content: outcome.results });
    if (outcome.problem !== null) throw failed(outcome.problem);
    uncertain = outcome.uncertain ?? uncertain;
  }
}

function remind(messages: AgentMessage[], content: ContentBlock[]) {
  const text = { type: 'text', text: REMINDER };
  const last = messages.at(-1);
  if (content.length > 0) {
    messages.push({ role: 'assistant', content }, { role: 'user', content: [text] });
  } else if (last && Array.isArray(last.content)) last.content.push(text);
}

const failed = (message: string) => new ChatServiceError('FAILED', message);

/** One answer from the model. Asks again when it was only busy and hasn’t written anything yet. */
async function askModel(task: Task, onText: (chunk: string) => void) {
  const { limits, options } = task;
  for (let attempt = 0; ; attempt++) {
    const progress = { wrote: false };
    const event = await askOnce(task, (chunk) => {
      progress.wrote = true;
      onText(chunk);
    });
    if (event.type === 'done') return event;
    if (event.code === 'not_connected') throw new ChatServiceError('NOT_CONNECTED', event.message);
    const planned = limits.retries[attempt];
    if (event.retryAfter === undefined || planned === undefined || progress.wrote) {
      throw failed(event.message);
    }
    const wait = Math.max(planned, event.retryAfter * 1000);
    if (wait > MAX_RETRY_WAIT_MS) throw failed(event.message);
    options.onActivity('The model is busy. Trying again soon…');
    await pause(wait, options.signal);
    options.onActivity(null);
  }
}

/** Passes the text on and returns how the answer ended. */
async function askOnce(
  { ask, messages, clock, limits, options }: Task,
  onText: (chunk: string) => void,
) {
  const silence = new AbortController();
  const events = ask(messages, AbortSignal.any([options.signal, silence.signal]));
  try {
    for (;;) {
      const next = await clock.limit(
        events.next(),
        limits.model,
        'The model stopped answering. Try again.',
      );
      if (next.done) throw failed('The reply was cut off. Try again.');
      if (next.value.type !== 'text') return next.value;
      onText(next.value.text);
    }
  } finally {
    // Ends the request if it is still open.
    silence.abort();
  }
}

interface Outcome {
  results: ContentBlock[];
  /** Null when these tools say nothing about it. */
  uncertain: boolean | null;
  /** Why the task can't go on. */
  problem: string | null;
}

/** Runs the requested tools in order. After a failure the rest is skipped, but still answered. */
async function runTools(task: Task, content: ContentBlock[], guards: Guards): Promise<Outcome> {
  const { page, clock, limits, options } = task;
  const { signal, onActivity, onStep, onScreenshot } = options;
  const outcome: Outcome = { results: [], uncertain: null, problem: null };
  let failedBefore = false;
  let pageLeft = false;
  /** The last result without an error, where a picture may be added. */
  let latest: { output: ContentBlock[]; stepId: string; hasPicture: boolean } | null = null;
  let acted = false;

  for (const call of content) {
    if (call.type !== 'tool_use') continue;
    signal.throwIfAborted();
    const answer = (output: unknown, isError: boolean) =>
      outcome.results.push({
        type: 'tool_result',
        tool_use_id: call.id,
        ...(call.toolset_name === undefined ? {} : { toolset_name: call.toolset_name }),
        content: output,
        is_error: isError,
      });
    const name = String(call.name);
    const looks = LOOKING.has(name);
    if (failedBefore || outcome.problem !== null) {
      answer(NOT_EXECUTED, true);
      continue;
    }
    if (pageLeft && !looks) {
      answer(PAGE_LEFT, true);
      continue;
    }

    const doing = ACTIVITIES[name] ?? 'Working';
    onActivity(`${doing}…`);
    const step: Omit<Step, 'label'> = {
      id: crypto.randomUUID(),
      kind: looks ? 'look' : 'act',
      ok: true,
    };
    const judge = (effect: Parameters<Guards['record']>[2]) => {
      try {
        return guards.record(name, call.input, effect);
      } catch (error) {
        outcome.problem = errorMessage(error);
        return null;
      }
    };

    let result: ToolResult;
    try {
      result = await clock.limit(
        page.run(name, call.input),
        limits.step,
        'This took too long. It may still have happened, so look at the page.',
      );
    } catch (error) {
      signal.throwIfAborted();
      failedBefore = true;
      const message = errorMessage(error);
      const reason =
        error instanceof DeclinedError
          ? 'you said no'
          : // The explanation could repeat what was typed.
            WRITING.has(name)
            ? 'RULEX couldn’t do this'
            : message;
      answer(`Error: ${message}`, true);
      judge('error');
      onStep({
        ...step,
        ok: false,
        label: `${doing}: ${reason}`,
      });
      continue;
    }

    const { effect } = result;
    const output = [...result.output];
    const hint = judge(effect);
    if (hint !== null) output.unshift({ type: 'text', text: hint });
    answer(output, false);
    onStep({ ...step, label: result.label });
    if (result.shot) onScreenshot(step.id, result.shot);
    latest = { output, stepId: step.id, hasPicture: result.shot !== undefined };

    if (looks) {
      if (name !== 'wait') outcome.uncertain = false;
    } else {
      acted = true;
      // Not knowing is as good as a new page: the plan was made for the old one.
      pageLeft ||= effect === 'left' || effect === 'unknown';
      if (effect === 'changed' || effect === 'left') outcome.uncertain = false;
      else if (!HARMLESS.has(name)) outcome.uncertain = true;
    }
  }

  // The model sees the page after every turn in which it acted, without having to ask.
  if (acted && latest && !latest.hasPicture && !signal.aborted) {
    onActivity('Checking the result…');
    const seen = await clock.limit(page.look(), limits.step, 'Too slow.').catch(() => null);
    if (seen) {
      // Before the block about the tab, which comes last.
      latest.output.splice(-1, 0, seen.image);
      onScreenshot(latest.stepId, seen.shot);
    }
  }
  signal.throwIfAborted();
  onActivity(null);
  return outcome;
}

export function pause(ms: number, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(new Error('Stopped.'));
    });
  });
}
