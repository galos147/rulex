# Architecture

## Running parts

| Part           | Entry point                  | Role in Phase 1                                    |
| -------------- | ---------------------------- | -------------------------------------------------- |
| Service worker | `src/entrypoints/background` | Links the toolbar icon to the panel, answers pings |
| Content script | `src/entrypoints/content`    | Answers pings; reads no page content               |
| Side panel     | `src/entrypoints/sidepanel`  | Shows the live state of the other two              |

Paths are relative to `apps/extension`. Entry points stay thin and wire modules together.

## Messaging

All internal messages go through `src/messaging`:

- `protocol.ts` defines each message, its reply type and a runtime guard. To add a message, add it to
  `MessageContract`; the compiler then asks for its guard.
- `router.ts` receives messages. It ignores other extensions and rejects unknown types.
- `client.ts` sends messages. It always resolves to a `Result`, with a timeout, and never throws.
- `transports.ts` holds the Chrome calls, so the rest can be unit tested without a browser.

## Planned modules

| Module                    | Location                     | Phase |
| ------------------------- | ---------------------------- | ----- |
| Extension UI              | `src/ui`, side panel entry   | 1, 2  |
| Background service worker | `src/background`             | 1     |
| Browser Context Manager   | `src/context`                | 3     |
| DOM Inspection Engine     | `src/dom`                    | 3     |
| Screenshot Engine         | `src/screenshot`             | 4     |
| AI Communication Service  | `src/ai`, `apps/server`      | 5     |
| Backend API               | `apps/server`                | 5, 10 |
| Browser Action Controller | `src/actions`                | 6     |
| Agent Orchestrator        | `src/agent`                  | 7     |
| Task State Manager        | `src/agent`                  | 7, 8  |
| Conversation History      | `src/history`, `apps/server` | 10    |
| Permission Manager        | `src/permissions`            | 8, 11 |

Folders are created when their phase starts. Locations may change with that phase's design.

## Decisions

- **npm workspaces.** The backend will join as `apps/server` without moving the extension.
- **TypeScript 6.0.** `typescript-eslint` 8.79 does not support TypeScript 7.
- **Least privilege.** The manifest requests only `sidePanel`. Each phase adds what it needs. The
  content script already matches all http(s) sites, because the agent must work anywhere; Chrome
  therefore warns that RULEX can read and change data on all websites.
- **Chrome 116 or newer**, for `sidePanel.open()`.
- **No secrets in the extension.** The Anthropic key will live only in the backend.
- **E2E tests use Playwright's Chromium.** Branded Chrome no longer accepts `--load-extension`.
