import { Component, type ReactNode } from 'react';
import { TextButton } from './buttons';
import { Notice } from './Notice';

/** Keeps a rendering bug from leaving the user with a blank panel. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="p-4">
        <Notice
          tone="danger"
          title="RULEX ran into a problem"
          action={
            <TextButton
              onClick={() => {
                window.location.reload();
              }}
            >
              Reload panel
            </TextButton>
          }
        >
          Your saved chats are not affected.
        </Notice>
      </div>
    );
  }
}
