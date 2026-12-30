/**
 * Returns the same value to every copy of the content script in a page. Chrome or RULEX can add the
 * script again at any time, and what the earlier copy knew must not be lost. Web pages can't see
 * this: content scripts have their own global object.
 */
export function shared<T>(name: string, create: () => T): T {
  const store = globalThis as unknown as Record<symbol, T | undefined>;
  return (store[Symbol.for(`rulex:${name}`)] ??= create());
}
