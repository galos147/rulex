/** Gives elements short, stable names that can cross the messaging boundary. */
export interface ElementRefs {
  /** Different for every page that loads, also at the same address. */
  readonly document: string;
  refFor: (element: Element) => string;
  /** Undefined when the element is unknown or no longer in the page. */
  resolve: (ref: string) => Element | undefined;
}

export function createElementRefs(): ElementRefs {
  const refs = new WeakMap<Element, string>();
  const elements = new Map<string, WeakRef<Element>>();
  let count = 0;
  // Part of every reference, so one from an earlier page never fits an element of this one.
  const document = String(crypto.getRandomValues(new Uint32Array(1))[0] ?? 0);
  const prefix = document.slice(-4).padStart(4, '1');

  return {
    document,
    refFor: (element) => {
      const known = refs.get(element);
      if (known) return known;
      const ref = `e${prefix}${String(++count)}`;
      refs.set(element, ref);
      elements.set(ref, new WeakRef(element));
      return ref;
    },
    resolve: (ref) => {
      const element = elements.get(ref)?.deref();
      if (element?.isConnected) return element;
      if (!element) elements.delete(ref);
      return undefined;
    },
  };
}
