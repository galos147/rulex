import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { Settings } from '@/settings/controller';
import { matchShortcuts, type Shortcut } from '@/shortcuts/controller';
import { StopIcon, SendIcon } from './icons';
import { optionId, ShortcutMenu } from './ShortcutMenu';

interface ComposerProps {
  draft: string;
  onDraftChange: (draft: string) => void;
  sendKey: Settings['sendKey'];
  shortcuts: readonly Shortcut[];
  onCreateShortcut: () => void;
  disabled: boolean;
  busy: boolean;
  onSend: () => void;
  onStop: () => void;
}

const MAX_HEIGHT = 180;

export function Composer(props: ComposerProps) {
  const { draft, onDraftChange, sendKey, shortcuts, onCreateShortcut } = props;
  const { disabled, busy, onSend, onStop } = props;
  const input = useRef<HTMLTextAreaElement>(null);
  const canSend = !disabled && !busy && draft.trim() !== '';

  const menuId = useId();
  const [selected, setSelected] = useState(0);
  const [menuClosed, setMenuClosed] = useState(false);
  const matches = menuClosed ? undefined : matchShortcuts(draft, shortcuts);
  const highlighted = matches?.[selected];

  const pick = (shortcut: Shortcut) => {
    onDraftChange(shortcut.prompt);
    input.current?.focus();
  };

  /** Returns true when the open menu used the key. */
  const handleMenuKey = (key: string): boolean => {
    if (!matches) return false;
    if (key === 'Escape') {
      setMenuClosed(true);
      return true;
    }
    if (!highlighted) return false;
    if (key === 'Enter' || key === 'Tab') {
      pick(highlighted);
      return true;
    }
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      const step = key === 'ArrowDown' ? 1 : -1;
      setSelected((selected + step + matches.length) % matches.length);
      return true;
    }
    return false;
  };

  useEffect(() => {
    if (!disabled) input.current?.focus();
  }, [disabled]);

  useLayoutEffect(() => {
    const element = input.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${String(Math.min(element.scrollHeight, MAX_HEIGHT))}px`;
  }, [draft]);

  const handleKeyDown = (event: KeyboardEvent) => {
    // Keys also confirm text composed with an input method; that must not send or pick.
    if (event.nativeEvent.isComposing) return;
    const modified = event.shiftKey || event.ctrlKey || event.metaKey || event.altKey;
    if (!modified && handleMenuKey(event.key)) {
      event.preventDefault();
      return;
    }
    if (event.key !== 'Enter') return;
    const modifier = event.ctrlKey || event.metaKey;
    const shouldSend = modifier || (sendKey === 'enter' && !event.shiftKey);
    if (!shouldSend) return;
    event.preventDefault();
    if (canSend) onSend();
  };

  return (
    <div className="shrink-0 p-3 pt-0">
      {matches && (
        <ShortcutMenu
          id={menuId}
          items={matches}
          selected={selected}
          onPick={pick}
          onCreate={onCreateShortcut}
        />
      )}
      <div className="rounded-2xl border border-line bg-raised transition-colors focus-within:border-accent">
        <textarea
          ref={input}
          rows={1}
          dir="auto"
          aria-label="Message RULEX"
          aria-controls={highlighted ? menuId : undefined}
          aria-activedescendant={highlighted ? optionId(menuId, selected) : undefined}
          placeholder="Message RULEX"
          value={draft}
          disabled={disabled}
          onChange={(event) => {
            setSelected(0);
            setMenuClosed(false);
            onDraftChange(event.target.value);
          }}
          onKeyDown={handleKeyDown}
          className="block w-full resize-none bg-transparent px-4 pt-3 leading-relaxed outline-none placeholder:text-muted"
        />
        <div className="flex items-center justify-between py-2 pr-2 pl-4 text-xs text-muted">
          <span>
            {sendKey === 'enter' ? 'Enter to send' : 'Ctrl + Enter to send'}, / for shortcuts
          </span>
          <button
            type="button"
            aria-label={busy ? 'Stop' : 'Send'}
            title={busy ? 'Stop' : 'Send'}
            disabled={!busy && !canSend}
            onClick={busy ? onStop : onSend}
            className="grid size-8 place-items-center rounded-full bg-action text-white transition-colors hover:bg-action-hover disabled:bg-line disabled:text-muted"
          >
            {busy ? <StopIcon /> : <SendIcon />}
          </button>
        </div>
      </div>
    </div>
  );
}
