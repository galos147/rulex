import type { Shortcut } from '@/shortcuts/controller';

interface ShortcutMenuProps {
  id: string;
  items: readonly Shortcut[];
  selected: number;
  onPick: (shortcut: Shortcut) => void;
  onCreate: () => void;
}

export const optionId = (menuId: string, index: number) => `${menuId}-${String(index)}`;

export function ShortcutMenu({ id, items, selected, onPick, onCreate }: ShortcutMenuProps) {
  return (
    <div className="mb-2 overflow-hidden rounded-xl border border-line bg-raised">
      {items.length > 0 ? (
        <ul id={id} role="listbox" aria-label="Shortcuts" className="max-h-52 overflow-y-auto p-1">
          {items.map((item, index) => (
            <li
              key={item.id}
              id={optionId(id, index)}
              role="option"
              aria-selected={index === selected}
              ref={(element) => {
                if (index === selected) element?.scrollIntoView({ block: 'nearest' });
              }}
              // Keeps the cursor in the message box.
              onMouseDown={(event) => {
                event.preventDefault();
              }}
              onClick={() => {
                onPick(item);
              }}
              className="cursor-pointer rounded-lg px-3 py-2 hover:bg-line aria-selected:bg-user"
            >
              <span className="block truncate font-medium">/{item.name}</span>
              <span className="block truncate text-xs text-muted">{item.prompt}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-4 pt-3 text-muted">No matching shortcuts</p>
      )}
      <button
        type="button"
        onClick={onCreate}
        className="w-full px-4 py-2.5 text-left text-accent hover:bg-line"
      >
        Create a shortcut
      </button>
    </div>
  );
}
