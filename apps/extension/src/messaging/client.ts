import { errorMessage } from './errors';
import {
  createRequest,
  failure,
  parseReply,
  type MessageContract,
  type MessageType,
  type Result,
  type RulexRequest,
} from './protocol';

export type Transport = (request: RulexRequest) => Promise<unknown>;

const DEFAULT_TIMEOUT_MS = 3000;

/** Sends a request and always resolves to a Result; it never rejects. */
export async function sendRequest<T extends MessageType>(
  type: T,
  transport: Transport,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<Result<MessageContract[T]>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<Result<never>>((resolve) => {
    timer = setTimeout(() => {
      resolve(failure('TIMEOUT', `No reply to "${type}" within ${String(timeoutMs)} ms.`));
    }, timeoutMs);
  });

  try {
    const reply = transport(createRequest(type)).then((value) => parseReply(type, value));
    return await Promise.race([reply, timeout]);
  } catch (error) {
    const message = errorMessage(error);
    // Chrome reports a missing listener only through this message text.
    const missing = message.includes('Receiving end does not exist');
    return failure(missing ? 'NO_RECEIVER' : 'TRANSPORT_FAILED', message);
  } finally {
    clearTimeout(timer);
  }
}
