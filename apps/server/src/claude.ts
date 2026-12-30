import Anthropic from '@anthropic-ai/sdk';
import type {
  AgentMessage,
  ContentBlock,
  ReplyError,
  ReplyEvent,
  ServerStatus,
} from '@rulex/protocol';
import { SYSTEM_PROMPT } from './prompt.ts';

const MODEL = 'claude-opus-5-6';
const MAX_TOKENS = 32_000;

type Toolset = Anthropic.Beta.BetaBrowserToolset20260801;

/** Only what the extension can really do. Phase 6 turns on the members that act on the page. */
const BROWSER: Toolset = {
  type: 'browser_toolset_20260801',
  configs: {
    navigate: { enabled: false },
    zoom: { enabled: false },
    left_click: { enabled: false },
    right_click: { enabled: false },
    middle_click: { enabled: false },
    double_click: { enabled: false },
    triple_click: { enabled: false },
    hover: { enabled: false },
    left_click_drag: { enabled: false },
    left_mouse_down: { enabled: false },
    left_mouse_up: { enabled: false },
    mouse_move: { enabled: false },
    scroll: { enabled: false },
    scroll_to: { enabled: false },
    type: { enabled: false },
    key: { enabled: false },
    hold_key: { enabled: false },
    wait: { enabled: false },
    find: { enabled: false },
    form_input: { enabled: false },
    new_tab: { enabled: false },
    list_tabs: { enabled: false },
    switch_tab: { enabled: false },
    close_tab: { enabled: false },
  },
};

export interface Claude {
  /** Checks the sign-in with a free request. */
  status: () => Promise<ServerStatus>;
  /** Never throws; problems arrive as an `error` event. */
  reply: (messages: AgentMessage[], signal: AbortSignal) => AsyncGenerator<ReplyEvent>;
}

export function createClaude(client: Anthropic, log: (error: unknown) => void): Claude {
  const explain = (error: unknown): ReplyError => {
    log(error);
    return explainError(error);
  };

  return {
    status: async () => {
      try {
        await client.models.retrieve(MODEL);
        return { ok: true };
      } catch (error) {
        return { ok: false, message: explain(error).message };
      }
    },

    async *reply(messages, signal) {
      try {
        const stream = client.beta.messages.stream(
          {
            model: MODEL,
            max_tokens: MAX_TOKENS,
            system: SYSTEM_PROMPT,
            tools: [BROWSER],
            // The API checks the blocks; the extension only passes them back and forth.
            messages: messages as Anthropic.Beta.BetaMessageParam[],
            output_config: { effort: 'medium' },
            cache_control: { type: 'ephemeral' },
            // If a safety check wrongly stops a harmless request, another model may answer it.
            betas: ['server-side-fallback-2026-07-01'],
            fallbacks: 'default',
          },
          { signal },
        );
        for await (const event of stream) {
          if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
            yield { type: 'text', text: event.delta.text };
          }
        }
        const message = await stream.finalMessage();
        yield finish(message.stop_reason, message.content);
      } catch (error) {
        if (!signal.aborted) yield explain(error);
      }
    },
  };
}

function finish(stopReason: string | null, content: Anthropic.Beta.BetaContentBlock[]): ReplyEvent {
  if (stopReason === 'refusal') {
    return failed('Claude’s safety check stopped this reply. Try asking in a different way.');
  }
  if (stopReason === 'model_context_window_exceeded') return failed(TOO_LONG);
  return {
    type: 'done',
    stopReason: stopReason ?? 'end_turn',
    content: afterFallback(content) as unknown as ContentBlock[],
  };
}

/**
 * When another model took over halfway, the first model's reasoning and tool calls are void and must
 * not be run or sent back.
 */
function afterFallback(content: Anthropic.Beta.BetaContentBlock[]) {
  const boundary = content.findLastIndex(({ type }) => type === 'fallback');
  return content.filter(
    ({ type }, index) => index >= boundary || type === 'text' || type === 'fallback',
  );
}

const TOO_LONG = 'This chat has become too long. Start a new chat to continue.';

function failed(message: string): ReplyError {
  return { type: 'error', code: 'failed', message };
}

function notConnected(message: string): ReplyError {
  return { type: 'error', code: 'not_connected', message };
}

function explainError(error: unknown): ReplyError {
  if (error instanceof Anthropic.APIConnectionError) {
    return failed('The RULEX server can’t reach Claude. Check your internet connection.');
  }
  if (error instanceof Anthropic.AuthenticationError) {
    return notConnected('Claude didn’t accept the API key. Check it in apps/server/.env.');
  }
  if (error instanceof Anthropic.PermissionDeniedError) {
    return notConnected('This Anthropic account isn’t allowed to use the model RULEX needs.');
  }
  if (error instanceof Anthropic.APIError) {
    // Errors inside a running stream have a type but no specific class.
    if (error.type === 'billing_error' || /credit balance/i.test(error.message)) {
      return notConnected('Your Anthropic account is out of credit. Add some under Billing.');
    }
    if (error.type === 'rate_limit_error') {
      const wait = Number((error.headers as Headers | undefined)?.get('retry-after'));
      return failed(
        wait > 0
          ? `Too many requests to Claude. Try again in ${String(Math.ceil(wait))} seconds.`
          : 'Too many requests to Claude. Wait a minute and try again.',
      );
    }
    if (error.type === 'overloaded_error') {
      return failed('Claude is very busy right now. Try again in a moment.');
    }
    if (
      error instanceof Anthropic.ContentTooLargeError ||
      /prompt is too long/i.test(error.message)
    ) {
      return failed(TOO_LONG);
    }
    return failed('Claude reported a problem. The RULEX server window shows the details.');
  }
  if (error instanceof Anthropic.AnthropicError) {
    return notConnected(
      'No Anthropic API key yet. Add it to apps/server/.env, then restart the server.',
    );
  }
  return failed('Something went wrong in the RULEX server. Its window shows the details.');
}
