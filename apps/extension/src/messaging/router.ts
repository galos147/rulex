import { errorMessage } from './errors';
import {
  failure,
  isRulexMessage,
  isRulexRequest,
  type MessageType,
  type Payload,
  type Reply,
  type Result,
} from './protocol';

export type MessageHandlers = {
  [T in MessageType]?: (payload: Payload<T>) => Reply<T> | Promise<Reply<T>>;
};

interface Sender {
  id?: string;
  url?: string;
}

interface RouterOptions {
  /**
   * Accept messages only from pages under this address. Content scripts share the extension's id but
   * run inside web pages, so anything powerful must not be open to them.
   */
  onlyFrom?: string;
}

type SendResponse = (response: Result<unknown>) => void;

/**
 * Builds a `runtime.onMessage` listener. The listener returns true only when it will reply
 * asynchronously, which is how Chrome knows to keep the response channel open.
 */
export function createRouter(
  extensionId: string,
  handlers: MessageHandlers,
  { onlyFrom }: RouterOptions = {},
) {
  return (message: unknown, sender: Sender, sendResponse: SendResponse): boolean => {
    if (sender.id !== extensionId || !isRulexMessage(message)) return false;

    if (onlyFrom !== undefined && !sender.url?.startsWith(onlyFrom)) return false;

    const handler = isRulexRequest(message) ? handlers[message.type] : undefined;
    if (!handler || !isRulexRequest(message)) {
      sendResponse(failure('UNKNOWN_MESSAGE', 'This message type is not supported here.'));
      return false;
    }

    // The guards matched the payload to the message type, which TypeScript can't follow here.
    const call = handler as (payload: unknown) => unknown;
    void run(() => call(message.payload)).then(sendResponse);
    return true;
  };
}

async function run(handler: () => unknown): Promise<Result<unknown>> {
  try {
    return { ok: true, data: await handler() };
  } catch (error) {
    return failure('HANDLER_FAILED', errorMessage(error));
  }
}
