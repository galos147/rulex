/** Gives elements short, stable names that can cross the messaging boundary. */
export interface ElementRefs {
  refFor: (element: Element) => string;
  /** Undefined when the element is unknown or no longer in the page. */
  resolve: (ref: string) => Element | undefined;
}

export function createElementRefs(): ElementRefs {
  const refs = new WeakMap<Element, string>();
  const elements = new Map<string, WeakRef<Element>>();
  let count = 0;

  return {
    refFor: (element) => {
      const known = refs.get(element);
      if (known) return known;
      const ref = `e${String(++count)}`;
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
