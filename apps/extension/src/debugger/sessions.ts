import { errorMessage } from '@/messaging/errors';

/** The chrome.debugger calls RULEX needs, so they can be replaced in tests. */
export interface DebuggerGateway {
  attach: (tabId: number) => Promise<void>;
  detach: (tabId: number) => Promise<void>;
  send: (tabId: number, method: string, params?: Record<string, unknown>) => Promise<unknown>;
  onDetach: (listener: (tabId: number, reason: string) => void) => void;
}

export interface DebuggerSessions {
  /** Attaches when needed. Chrome shows its debugging bar until the session ends. */
  send: (tabId: number, method: string, params?: Record<string, unknown>) => Promise<unknown>;
}

interface Session {
  attached: Promise<void>;
  running: number;
  idleTimer?: ReturnType<typeof setTimeout>;
}

/** Shares one debugger session per tab and ends it after a period without commands. */
export function createDebuggerSessions(
  gateway: DebuggerGateway,
  { idleMs }: { idleMs: number },
): DebuggerSessions {
  const sessions = new Map<number, Session>();

  const forget = (tabId: number) => {
    clearTimeout(sessions.get(tabId)?.idleTimer);
    sessions.delete(tabId);
  };
  gateway.onDetach(forget);

  const attach = async (tabId: number) => {
    try {
      await gateway.attach(tabId);
    } catch (error) {
      if (!errorMessage(error).includes('already attached')) throw error;
      // Either ours, left over from a previous service worker, or another tool's. Only ours can be
      // detached; otherwise this throws.
      await gateway.detach(tabId);
      await gateway.attach(tabId);
    }
  };

  return {
    send: async (tabId, method, params) => {
      let session = sessions.get(tabId);
      if (!session) {
        session = { attached: attach(tabId), running: 0 };
        sessions.set(tabId, session);
      }
      const current = session;
      clearTimeout(current.idleTimer);
      current.running++;
      try {
        try {
          await current.attached;
        } catch (error) {
          if (sessions.get(tabId) === current) forget(tabId);
          throw error;
        }
        return await gateway.send(tabId, method, params);
      } finally {
        current.running--;
        if (current.running === 0 && sessions.get(tabId) === current) {
          clearTimeout(current.idleTimer);
          current.idleTimer = setTimeout(() => {
            forget(tabId);
            // The tab may already be gone, which ends the session as well.
            gateway.detach(tabId).catch(() => undefined);
          }, idleMs);
        }
      }
    },
  };
}
