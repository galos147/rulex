import { useState, type ReactNode } from 'react';
import type { Shortcut, ShortcutsController, ShortcutsState } from '@/shortcuts/controller';
import { IconButton, TextButton } from './buttons';
import { TrashIcon } from './icons';
import { Notice } from './Notice';

interface ShortcutsViewProps {
  state: ShortcutsState;
  onSave: ShortcutsController['save'];
  onDelete: (id: string) => void;
}

export function ShortcutsView({ state, onSave, onDelete }: ShortcutsViewProps) {
  const [editing, setEditing] = useState<Shortcut | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  // A new number gives the form a fresh start after each save.
  const [formNumber, setFormNumber] = useState(0);

  const reset = () => {
    setEditing(null);
    setFormNumber((number) => number + 1);
  };

  return (
    <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-4">
      <p className="text-muted">
        Save a prompt you use often, then type / in the message box to insert it.
      </p>
      {state.saveFailed && (
        <Notice tone="danger" title="Your shortcuts aren’t saved">
          Changes will be lost when you close this panel.
        </Notice>
      )}
      <ShortcutForm
        key={editing?.id ?? formNumber}
        initial={editing}
        onSave={(input) => {
          const problem = onSave(input);
          if (problem === null) reset();
          return problem;
        }}
        onCancel={reset}
      />
      {state.items.length > 0 && (
        <ul className="divide-y divide-line border-t border-line">
          {state.items.map((item) =>
            item.id === deletingId ? (
              <li key={item.id} className="flex items-center gap-2 py-3">
                <span className="mr-auto min-w-0 truncate">Delete /{item.name}?</span>
                <TextButton
                  autoFocus
                  onClick={() => {
                    setDeletingId(null);
                  }}
                >
                  Keep
                </TextButton>
                <TextButton
                  tone="danger"
                  onClick={() => {
                    setDeletingId(null);
                    if (editing?.id === item.id) reset();
                    onDelete(item.id);
                  }}
                >
                  Delete
                </TextButton>
              </li>
            ) : (
              <li key={item.id} className="flex items-center gap-1 py-1">
                <button
                  type="button"
                  aria-label={`Edit /${item.name}`}
                  onClick={() => {
                    setEditing(item);
                  }}
                  className="min-w-0 flex-1 rounded-lg px-2 py-2 text-left hover:bg-raised"
                >
                  <span className="block truncate font-medium">/{item.name}</span>
                  <span className="block truncate text-xs text-muted">{item.prompt}</span>
                </button>
                <IconButton
                  label={`Delete /${item.name}`}
                  onClick={() => {
                    setDeletingId(item.id);
                  }}
                >
                  <TrashIcon />
                </IconButton>
              </li>
            ),
          )}
        </ul>
      )}
    </div>
  );
}

interface ShortcutFormProps {
  initial: Shortcut | null;
  onSave: ShortcutsController['save'];
  onCancel: () => void;
}

const FIELD =
  'mt-1 block w-full rounded-xl border border-line bg-raised px-3 py-2 outline-none focus:border-accent';

function ShortcutForm({ initial, onSave, onCancel }: ShortcutFormProps) {
  const [name, setName] = useState(initial?.name ?? '');
  const [prompt, setPrompt] = useState(initial?.prompt ?? '');
  const [problem, setProblem] = useState<string | null>(null);

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        setProblem(onSave({ id: initial?.id, name, prompt }));
      }}
    >
      <Field label="Name">
        <input
          value={name}
          maxLength={40}
          onChange={(event) => {
            setName(event.target.value);
          }}
          className={FIELD}
        />
      </Field>
      <Field label="Prompt">
        <textarea
          value={prompt}
          rows={4}
          onChange={(event) => {
            setPrompt(event.target.value);
          }}
          className={`${FIELD} resize-y`}
        />
      </Field>
      {problem && (
        <p role="alert" className="text-danger">
          {problem}
        </p>
      )}
      <div className="flex gap-2">
        <TextButton type="submit">{initial ? 'Save changes' : 'Save shortcut'}</TextButton>
        {initial && <TextButton onClick={onCancel}>Cancel</TextButton>}
      </div>
    </form>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="font-medium">{label}</span>
      {children}
    </label>
  );
}
