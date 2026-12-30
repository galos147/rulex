/** Bit values from the Chrome DevTools Protocol. */
const MODIFIERS: Record<string, number> = { alt: 1, ctrl: 2, control: 2, shift: 8 };

export interface KeyPress {
  /** As in KeyboardEvent.key. */
  key: string;
  code: string;
  keyCode: number;
  modifiers: number;
  /** What the key writes, if anything. */
  text?: string;
}

const NAMED: Record<string, Pick<KeyPress, 'key' | 'code' | 'keyCode' | 'text'>> = {
  enter: { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' },
  tab: { key: 'Tab', code: 'Tab', keyCode: 9 },
  escape: { key: 'Escape', code: 'Escape', keyCode: 27 },
  backspace: { key: 'Backspace', code: 'Backspace', keyCode: 8 },
  delete: { key: 'Delete', code: 'Delete', keyCode: 46 },
  space: { key: ' ', code: 'Space', keyCode: 32, text: ' ' },
  arrowup: { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
  arrowdown: { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 },
  arrowleft: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
  arrowright: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
  pageup: { key: 'PageUp', code: 'PageUp', keyCode: 33 },
  pagedown: { key: 'PageDown', code: 'PageDown', keyCode: 34 },
  home: { key: 'Home', code: 'Home', keyCode: 36 },
  end: { key: 'End', code: 'End', keyCode: 35 },
};
const ALIASES: Record<string, string> = {
  return: 'enter',
  esc: 'escape',
  del: 'delete',
  up: 'arrowup',
  down: 'arrowdown',
  left: 'arrowleft',
  right: 'arrowright',
};

/** Shortcuts that only affect the field. Others could reach the clipboard or the browser. */
const CTRL_SHORTCUTS = new Set(['a', 'z', 'Enter', 'Home', 'End', 'ArrowLeft', 'ArrowRight']);

/** Understands "Enter", "a" or "ctrl+a". Throws with an explanation for anything not allowed. */
export function parseKey(combination: string): KeyPress {
  const parts = combination === '+' ? ['+'] : combination.split('+');
  const name = parts.pop() ?? '';
  let modifiers = 0;
  for (const part of parts) {
    const bit = MODIFIERS[part.toLowerCase()];
    if (!bit) throw new Error(`The key "${combination}" is not supported.`);
    modifiers |= bit;
  }
  const press = { ...findKey(name, combination), modifiers };
  if (modifiers & 1 || (modifiers & 2 && !CTRL_SHORTCUTS.has(press.key))) {
    throw new Error(`RULEX doesn’t use the shortcut "${combination}".`);
  }
  // With Ctrl held, keys give commands instead of writing.
  if (modifiers & 2) delete press.text;
  return press;
}

function findKey(name: string, combination: string): Omit<KeyPress, 'modifiers'> {
  const lower = name.toLowerCase().replace('_', '');
  const named = NAMED[ALIASES[lower] ?? lower];
  if (named) return { ...named };
  if (!/^.$/u.test(name)) throw new Error(`The key "${combination}" is not supported.`);
  const upper = name.toUpperCase();
  const code = /[A-Z]/.test(upper) ? `Key${upper}` : /\d/.test(name) ? `Digit${name}` : '';
  return { key: name, code, keyCode: code ? upper.charCodeAt(0) : 0, text: name };
}
