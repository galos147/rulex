/**
 * Turns what Claude wants to open into a safe address. Throws with an explanation otherwise. Local
 * addresses are off limits: a manipulated page could use them to reach routers and other devices.
 */
export function parseAddress(input: string): URL {
  const text = input.trim();
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z\d+.-]*:(?!\d)/i.test(text) ? text : `https://${text}`);
  } catch {
    throw new Error(`"${text.slice(0, 200)}" is not a web address.`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Navigation refused. Only http and https addresses are allowed.');
  }
  if (url.username || url.password) {
    throw new Error('Navigation refused. The address contains a user name or password.');
  }
  if (isLocal(url.hostname)) {
    throw new Error('Navigation refused. RULEX doesn’t open addresses on the local network.');
  }
  return url;
}

/** True for a page RULEX must not end up on, for example after a redirect. */
export function isLocalAddress(address: string | null): boolean {
  return address !== null && URL.canParse(address) && /^https?:/.test(address)
    ? isLocal(new URL(address).hostname)
    : false;
}

/** Expects a host name from URL, which writes every form of an IPv4 address the same way. */
function isLocal(hostname: string): boolean {
  const host = hostname.replace(/\.$/, '');
  if (host.startsWith('[')) return true; // IPv6 literals are never what a user asks for.
  if (!host.includes('.')) return true;
  if (/\.(localhost|local|internal|lan|home|arpa)$/.test(host)) return true;
  if (!/^\d+(\.\d+){3}$/.test(host)) return false;
  const [a = 0, b = 0] = host.split('.').map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 100 && b >= 64 && b < 128) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b < 32) ||
    (a === 192 && b === 168)
  );
}
