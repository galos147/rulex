import type { AgentMessage, ContentBlock } from '@rulex/protocol';
import { ChatServiceError, type ChatService, type Connection } from '@/chat/service';
import type { Message } from '@/chat/types';
import { errorMessage } from '@/messaging/errors';
import { createStore } from '@/store';
import type { OpenPage, PageTools } from './page-tools';
import type { ServerClient } from './server-client';

/** Rounds of using the page for one message. Bounds the cost if Claude keeps going. */
const MAX_ROUNDS = 25;
const RECHECK_MS = 10_000;
/** Claude knows this exact text as "an earlier step failed". */
const NOT_EXECUTED = 'Not executed: an earlier action in this turn failed.';

const ACTIVITIES: Record<string, string> = {
  read_page: 'Reading the page…',
  get_page_text: 'Reading the page…',
  screenshot: 'Looking at the page…',
  navigate: 'Opening a page…',
  left_click: 'Clicking…',
  double_click: 'Clicking…',
  triple_click: 'Clicking…',
  hover: 'Pointing…',
  scroll: 'Scrolling…',
  scroll_to: 'Scrolling…',
  type: 'Typing…',
  key: 'Pressing keys…',
  form_input: 'Filling in a field…',
  wait: 'Waiting…',
};

export interface ClaudeService extends ChatService {
  /** Checks the connection now, and again regularly while there is none. */
  start: () => () => void;
}

export function createClaudeService(deps: {
  server: ServerClient;
  openPage: OpenPage;
}): ClaudeService {
  const { server, openPage } = deps;
  const connection = createStore<Connection>({ status: 'checking' });

  const check = async () => {
    const status = await server.status();
    connection.setState(
      status.ok ? { status: 'ready' } : { status: 'offline', message: status.message },
    );
  };

  /** One answer from Claude: text for the user, and possibly requests to look at the page. */
  const ask = async (
    messages: AgentMessage[],
    signal: AbortSignal,
    onText: (chunk: string) => void,
  ) => {
    for await (const event of server.reply(messages, signal)) {
      if (event.type === 'text') onText(event.text);
      else if (event.type === 'done') {
        connection.setState({ status: 'ready' });
        return event;
      } else {
        if (event.code === 'not_connected') {
          connection.setState({ status: 'offline', message: event.message });
          throw new ChatServiceError('NOT_CONNECTED', event.message);
        }
        throw new ChatServiceError('FAILED', event.message);
      }
    }
    throw new ChatServiceError('FAILED', 'The reply was cut off. Try again.');
  };

  return {
    connection: { getState: connection.getState, subscribe: connection.subscribe },

    start: () => {
      void check();
      const timer = setInterval(() => {
        if (connection.getState().status === 'offline') void check();
      }, RECHECK_MS);
      return () => {
        clearInterval(timer);
      };
    },

    reply: async (history, { signal, onText, onActivity, onQuestion }) => {
      // Decided now: the user may switch tabs while Claude is thinking.
      const page = await openPage({ ask: onQuestion, signal, continued: history.length > 1 });
      const messages = history.map(toAgentMessage);
      let reply = '';
      const write = (chunk: string) => {
        reply += chunk;
        onText(chunk);
      };

      for (let round = 1; ; round++) {
        let started = false;
        const { stopReason, content } = await ask(messages, signal, (chunk) => {
          if (!started && reply) write('\n\n');
          started = true;
          write(chunk);
        });

        if (stopReason !== 'tool_use') {
          if (stopReason === 'max_tokens') write('\n\n[This reply was too long and was cut off.]');
          if (!reply.trim()) {
            throw new ChatServiceError('FAILED', 'The model sent an empty reply. Try again.');
          }
          return reply;
        }
        if (round === MAX_ROUNDS) {
          throw new ChatServiceError(
            'FAILED',
            'RULEX took many steps without finishing. Check the page, then tell it how to go on.',
          );
        }
        const results = await runTools(page, content, signal, onActivity);
        // Claude's own blocks go back exactly as they came; the API checks that.
        messages.push({ role: 'assistant', content }, { role: 'user', content: results });
      }
    },
  };
}

function toAgentMessage({ role, text }: Message): AgentMessage {
  return { role, content: text };
}

/** Runs the requested tools in order. After a failure the rest is skipped, but still answered. */
async function runTools(
  page: PageTools,
  content: ContentBlock[],
  signal: AbortSignal,
  onActivity: (activity: string | null) => void,
): Promise<ContentBlock[]> {
  const results: ContentBlock[] = [];
  let failed = false;
  for (const call of content) {
    if (call.type !== 'tool_use') continue;
    signal.throwIfAborted();
    const answer = (output: unknown, isError: boolean) =>
      results.push({
        type: 'tool_result',
        tool_use_id: call.id,
        ...(call.toolset_name === undefined ? {} : { toolset_name: call.toolset_name }),
        content: output,
        is_error: isError,
      });
    if (failed) {
      answer(NOT_EXECUTED, true);
      continue;
    }
    const name = String(call.name);
    onActivity(ACTIVITIES[name] ?? null);
    try {
      answer(await page.run(name, call.input), false);
    } catch (error) {
      failed = true;
      answer(`Error: ${errorMessage(error)}`, true);
    }
  }
  signal.throwIfAborted();
  onActivity(null);
  return results;
}
