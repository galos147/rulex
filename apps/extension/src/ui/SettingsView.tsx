import { useState, type ReactNode } from 'react';
import type { Connection } from '@/chat/service';
import type { Settings } from '@/settings/controller';
import { TextButton } from './buttons';
import { StatusRow } from './StatusRow';
import type { ConnectionStatus } from './useConnectionStatus';

interface SettingsViewProps {
  settings: Settings;
  onChange: (changes: Partial<Settings>) => void;
  onManageShortcuts: () => void;
  connection: Connection;
  background: ConnectionStatus;
  page: ConnectionStatus;
  version: string;
  chatCount: number;
  onDeleteAll: () => void;
}

export function SettingsView(props: SettingsViewProps) {
  const {
    settings,
    onChange,
    onManageShortcuts,
    connection,
    background,
    page,
    version,
    chatCount,
    onDeleteAll,
  } = props;
  return (
    <div className="min-h-0 flex-1 space-y-7 overflow-y-auto p-4">
      <Choice
        legend="Send messages with"
        value={settings.sendKey}
        options={[
          ['enter', 'Enter'],
          ['mod-enter', 'Ctrl + Enter'],
        ]}
        onChange={(sendKey) => {
          onChange({ sendKey });
        }}
      />
      <Choice
        legend="Text size"
        value={settings.textSize}
        options={[
          ['default', 'Default'],
          ['large', 'Large'],
        ]}
        onChange={(textSize) => {
          onChange({ textSize });
        }}
      />
      <Section title="Shortcuts">
        <p className="mb-3 text-muted">Saved prompts you insert by typing / in a message.</p>
        <TextButton onClick={onManageShortcuts}>Manage shortcuts</TextButton>
      </Section>
      <Section title="Connections">
        <ul className="divide-y divide-line">
          <StatusRow
            id="ai-status"
            label="Claude"
            status={toStatus(connection)}
            unavailable={{
              text: 'Not connected',
              hint: connection.status === 'offline' ? connection.message : '',
            }}
          />
          <StatusRow
            id="background-status"
            label="Service worker"
            status={background}
            unavailable={{ text: 'Not running', hint: 'Reload RULEX from chrome://extensions.' }}
          />
          <StatusRow
            id="page-connection"
            label="Current page"
            status={page}
            unavailable={{
              text: 'Not available on this page',
              hint: 'Chrome protects its own pages and the Web Store. Switch to a regular website.',
            }}
          />
        </ul>
      </Section>
      <Section title="Saved chats">
        <DeleteAll count={chatCount} onDelete={onDeleteAll} />
      </Section>
      <p className="text-xs text-muted">RULEX {version}</p>
    </div>
  );
}

function toStatus({ status }: Connection): ConnectionStatus {
  if (status === 'checking') return { state: 'loading' };
  return { state: status === 'ready' ? 'connected' : 'unavailable' };
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-1 font-medium">{title}</h2>
      {children}
    </section>
  );
}

function DeleteAll({ count, onDelete }: { count: number; onDelete: () => void }) {
  const [confirming, setConfirming] = useState(false);
  if (count === 0) return <p className="text-muted">There are no chats on this device.</p>;
  const amount = count === 1 ? '1 chat' : `${String(count)} chats`;
  return (
    <>
      <p className="mb-3 text-muted">
        {confirming
          ? `Delete ${amount}? This can’t be undone.`
          : `${amount} stored on this device. When you ask for a reply, RULEX sends that chat to Anthropic, along with what it needs from the page.`}
      </p>
      {confirming ? (
        <div className="flex gap-2">
          <TextButton
            autoFocus
            onClick={() => {
              setConfirming(false);
            }}
          >
            Keep chats
          </TextButton>
          <TextButton
            tone="danger"
            onClick={() => {
              setConfirming(false);
              onDelete();
            }}
          >
            Delete {amount}
          </TextButton>
        </div>
      ) : (
        <TextButton
          onClick={() => {
            setConfirming(true);
          }}
        >
          Delete all chats
        </TextButton>
      )}
    </>
  );
}

interface ChoiceProps<T extends string> {
  legend: string;
  value: T;
  options: readonly (readonly [value: T, label: string])[];
  onChange: (value: T) => void;
}

function Choice<T extends string>({ legend, value, options, onChange }: ChoiceProps<T>) {
  return (
    <fieldset>
      <legend className="mb-2 font-medium">{legend}</legend>
      <div className="flex rounded-xl border border-line p-1">
        {options.map(([option, label]) => (
          <label
            key={option}
            className="flex-1 cursor-pointer rounded-lg px-3 py-1.5 text-center text-muted transition-colors hover:text-ink has-checked:bg-user has-checked:text-ink has-focus-visible:outline-2 has-focus-visible:outline-accent"
          >
            <input
              type="radio"
              name={legend}
              className="sr-only"
              checked={option === value}
              onChange={() => {
                onChange(option);
              }}
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
