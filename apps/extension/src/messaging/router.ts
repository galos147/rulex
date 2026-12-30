import { errorMessage } from './errors';
import {
  failure,
  isRulexMessage,
  isRulexRequest,
  type MessageContract,
  type MessageType,
  type Result,
} from './protocol';

export type MessageHandlers = {
  [T in MessageType]?: () => MessageContract[T] | Promise<MessageContract[T]>;
};

type SendResponse = (response: Result<unknown>) => void;

/**
 * Builds a `runtime.onMessage` listener. The listener returns true only when it will reply
 * asynchronously, which is how Chrome knows to keep the response channel open.
 */
export function createRouter(extensionId: string, handlers: MessageHandlers) {
  return (message: unknown, sender: { id?: string }, sendResponse: SendResponse): boolean => {
    if (sender.id !== extensionId || !isRulexMessage(message)) return false;

    const handler = isRulexRequest(message) ? handlers[message.type] : undefined;
    if (!handler) {
      sendResponse(failure('UNKNOWN_MESSAGE', 'This message type is not supported here.'));
      return false;
    }

    void run(handler).then(sendResponse);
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
