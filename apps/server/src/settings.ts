export interface OtherModelSettings {
  /** Without a slash at the end, usually ending in /v1. */
  url: string;
  name: string;
  /** Some services on this computer need none. */
  token: string | null;
}

export type Settings =
  | { use: 'claude' }
  | { use: 'other'; other: OtherModelSettings }
  /** `message` is written for the user. */
  | { use: 'nothing'; message: string };

/**
 * Claude, unless any setting of another model is filled in. A half-filled setup is an error: falling
 * back to Claude would send pages to a company the user didn't choose.
 */
export function readSettings(env: Record<string, string | undefined>): Settings {
  const [address, name, token] = ['URL', 'NAME', 'TOKEN'].map(
    (part) => env[`RULEX_MODEL_${part}`]?.trim() ?? '',
  ) as [string, string, string];
  if (!address && !name && !token) return { use: 'claude' };
  if (!address || !name) {
    const missing = address ? 'RULEX_MODEL_NAME' : 'RULEX_MODEL_URL';
    return broken(`${missing} is empty in apps/server/.env. Fill it in, then restart the server.`);
  }

  const url = URL.canParse(address) ? new URL(address) : null;
  if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:')) {
    return broken('RULEX_MODEL_URL in apps/server/.env must be an address starting with https://.');
  }
  if (url.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    return broken(
      'RULEX_MODEL_URL must start with https://, or others on the network could read your token and pages.',
    );
  }
  // People copy the address with or without the last parts.
  const path = url.pathname.replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
  return {
    use: 'other',
    other: { url: url.origin + (path || '/v1'), name, token: token || null },
  };
}

function broken(message: string): Settings {
  return { use: 'nothing', message };
}
