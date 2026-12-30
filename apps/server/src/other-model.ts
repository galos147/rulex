import type { ReplyError, ReplyEvent, ServerStatus } from '@rulex/protocol';
import { ChatApiError, streamChat, type ChatAnswer, type ChatMessage } from './chat-api.ts';
import { shortenHistory, toBlocks, toChat, toolsFor } from './chat-tools.ts';
import { busy, failed, notConnected, type Model } from './model.ts';
import { otherModelPrompt } from './prompt.ts';
import type { OtherModelSettings } from './settings.ts';

/** The panel gives up after 15 seconds, but a model that has to start first can take minutes. */
const STATUS_WAIT_MS = 10_000;
const CHECK_TIMEOUT_MS = 180_000;
/** Roughly 25,000 tokens. Models that can take in less say so, and then get as little as possible. */
const MAX_CHARACTERS = 100_000;

/** A small red square. */
const RED =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAS0lEQVR42u3PQQkAAAgAsetfWiP4FgYrsKZeS0BAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEDgsqnc8OJg6Ln3AAAAAElFTkSuQmCC';

class NoToolsError extends Error {}

interface Abilities {
  canSee: boolean;
}

/** Any model behind a service that speaks the OpenAI chat format, such as Red Hat AI. */
export function createOtherModel(
  settings: OtherModelSettings,
  log: (message: string) => void,
  statusWait = STATUS_WAIT_MS,
): Model {
  const { name, token } = settings;

  const explain = (error: unknown): ReplyError => {
    const cause = error instanceof Error ? error.cause : undefined;
    const detail = [error, cause]
      .filter((part) => part !== undefined)
      .map((part) => (part instanceof Error ? part.message : 'unknown problem'))
      .join(': ');
    // Some services repeat the token in their error.
    log(token === null ? detail : detail.replaceAll(token, '[token]'));
    return explainError(error);
  };

  const askOnce = async (messages: ChatMessage[], withTools: boolean): Promise<ChatAnswer> => {
    const signal = AbortSignal.timeout(CHECK_TIMEOUT_MS);
    const answer = streamChat(settings, messages, withTools ? toolsFor(false) : [], signal);
    for (;;) {
      const { done, value } = await answer.next();
      if (done) return value;
    }
  };

  /** Two short requests, because services rarely say what their models can do. */
  const examine = async (): Promise<Abilities> => {
    const request = 'Call the read_page tool now. Do not write anything else.';
    const { toolCalls } = await askOnce([{ role: 'user', content: request }], true).catch(
      (error: unknown) => {
        if (error instanceof ChatApiError && NO_TOOLS.test(error.message)) {
          throw new NoToolsError(error.message);
        }
        throw error;
      },
    );
    if (toolCalls.length === 0) {
      log(`${name} didn’t use a tool when asked to. It may only be able to chat, not use pages.`);
    }

    let canSee = false;
    try {
      const text = 'What color is this picture? Answer with one word.';
      const picture = { type: 'image_url', image_url: { url: RED } } as const;
      const { text: color } = await askOnce(
        [{ role: 'user', content: [{ type: 'text', text }, picture] }],
        false,
      );
      canSee = /\bred\b/i.test(color);
    } catch (error) {
      // Models without eyes answer with an error; which one differs between services.
      const refused =
        error instanceof ChatApiError && [400, 404, 415, 422, 500, 501].includes(error.status);
      if (!refused) throw error;
    }
    if (!canSee) log(`${name} can’t see pictures. RULEX will only use the text of pages.`);
    return { canSee };
  };

  /** Kept until a request shows that the connection no longer works. */
  let abilities: Promise<Abilities> | null = null;
  const getAbilities = () => {
    const current = (abilities ??= examine());
    current.catch(() => {
      if (abilities === current) abilities = null;
    });
    return current;
  };

  return {
    name,

    status: () => {
      const check = getAbilities().then(
        (): ServerStatus => ({ ok: true }),
        (error: unknown): ServerStatus => ({ ok: false, message: explain(error).message }),
      );
      let timer: NodeJS.Timeout | undefined;
      const waiting = new Promise<ServerStatus>((resolve) => {
        timer = setTimeout(() => {
          resolve({ ok: false, message: `Waiting for ${name} to answer. This can take a minute.` });
        }, statusWait);
      });
      return Promise.race([check, waiting]).finally(() => {
        clearTimeout(timer);
      });
    },

    async *reply(messages, signal): AsyncGenerator<ReplyEvent> {
      try {
        const { canSee } = await getAbilities();
        signal.throwIfAborted();
        const chat: ChatMessage[] = [
          { role: 'system', content: otherModelPrompt(canSee) },
          ...toChat(messages, canSee),
        ];
        const ask = async (maxCharacters: number) => {
          const shorter = shortenHistory(chat, maxCharacters);
          const stream = streamChat(settings, shorter, toolsFor(canSee), signal);
          return { stream, first: await stream.next() };
        };
        const { stream, first } = await ask(MAX_CHARACTERS).catch((error: unknown) => {
          if (!isTooLong(error)) throw error;
          return ask(0);
        });
        let step = first;
        for (; !step.done; step = await stream.next()) yield { type: 'text', text: step.value };
        yield finish(step.value);
      } catch (error) {
        if (signal.aborted) return;
        const problem = explain(error);
        if (problem.code === 'not_connected') abilities = null;
        yield problem;
      }
    },
  };
}

function finish(answer: ChatAnswer): ReplyEvent {
  if (answer.finishReason === 'content_filter') {
    return failed('The model’s safety check stopped this reply. Try asking in a different way.');
  }
  // The last tool call may be incomplete, so none of them is used.
  if (answer.finishReason === 'length') {
    const content = toBlocks({ ...answer, toolCalls: [] });
    return { type: 'done', stopReason: 'max_tokens', content };
  }
  // Not from the reason: some services say "stop" even when the model asked for tools.
  const stopReason = answer.toolCalls.length > 0 ? 'tool_use' : 'end_turn';
  return { type: 'done', stopReason, content: toBlocks(answer) };
}

const TOO_LONG = /context (length|window|size)|maximum model length|too long|too many tokens/i;
const NO_TOOLS = /tool[ _-]?(choice|call|use)|(support|enable)\w* tools?/i;
const CERTIFICATE = /CERT|SIGNATURE/;

const isTooLong = (error: unknown) =>
  error instanceof ChatApiError && (error.status === 413 || TOO_LONG.test(error.message));

function explainError(error: unknown): ReplyError {
  if (error instanceof ChatApiError) {
    const { status, retryAfter } = error;
    if (status === 401) {
      return notConnected(
        'The model service didn’t accept the token. It may have expired. Put a new one in apps/server/.env, then restart the server.',
      );
    }
    if (status === 403) {
      return notConnected('Your token isn’t allowed to use this model.');
    }
    if (isTooLong(error)) {
      return failed(
        'This is more text than your model can take. Start a new chat, or try a shorter page.',
      );
    }
    if (status === 429) {
      return busy(
        retryAfter > 0
          ? `Too many requests to the model. Try again in ${String(Math.ceil(retryAfter))} seconds.`
          : 'Too many requests to the model, or your limit is used up. Wait a minute and try again.',
        retryAfter > 0 ? retryAfter : 30,
      );
    }
    if (status === 404 || status === 405 || status < 400) {
      return notConnected(
        'The model wasn’t found. Check RULEX_MODEL_URL and RULEX_MODEL_NAME in apps/server/.env.',
      );
    }
    if (status === 502 || status === 503 || status === 504) {
      return busy('The model is busy or still starting. Try again in a moment.');
    }
    return failed('The model reported a problem. The RULEX server window shows the details.');
  }
  if (error instanceof NoToolsError) {
    return notConnected(
      'This model service doesn’t let the model use tools, which RULEX needs. Choose another model, or ask its administrator to turn on tool calling.',
    );
  }
  if (error instanceof DOMException && error.name === 'TimeoutError') {
    return failed('The model didn’t answer in time. Try again in a moment.');
  }
  if (error instanceof TypeError && error.message === 'fetch failed') {
    const { cause } = error;
    const code = cause instanceof Error && 'code' in cause ? String(cause.code) : '';
    if (CERTIFICATE.test(code)) {
      return notConnected(
        'This computer doesn’t trust the certificate of the model service. Ask its administrator how to install the certificate.',
      );
    }
    return busy(
      'The RULEX server can’t reach the model. Check your internet connection, any VPN it needs, and RULEX_MODEL_URL.',
    );
  }
  return failed('The model’s answer was cut off or unreadable. Try again.');
}
