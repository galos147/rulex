# Architecture

## Running parts

| Part           | Entry point                  | Role now                                           |
| -------------- | ---------------------------- | -------------------------------------------------- |
| Service worker | `src/entrypoints/background` | Links the toolbar icon to the panel, answers pings |
| Content script | `src/entrypoints/content`    | Answers pings and reads the page when asked        |
| Side panel     | `src/entrypoints/sidepanel`  | Connects the interface to Chrome and storage       |

Paths are relative to `apps/extension`. Entry points stay thin and wire modules together.

## Messaging

All internal messages go through `src/messaging`:

- `protocol.ts` defines each message, its reply type and a runtime guard. To add a message, add it to
  `MessageContract`; the compiler then asks for its guard.
- `router.ts` receives messages. It ignores other extensions and rejects unknown types.
- `client.ts` sends messages. It always resolves to a `Result`, with a timeout, and never throws.
- `transports.ts` holds the Chrome calls, so the rest can be unit tested without a browser.

## Browser context

- `src/context/browser-context.ts` follows the active tab of its window: switches, navigation, in-page
  address changes and loading. If the content script is missing, it adds it; if Chrome refuses, the
  page is `restricted`. `readPage()` discards a reading if the page changed meanwhile.
- `src/dom/read-page.ts` runs in the content script and returns a `PageSnapshot`: text, headings and
  controls in reading order, with roles, names, states and positions.
- Controls carry a `ref` such as `e12`, which stays the same between readings. Phase 6 will use it to
  act on the element.
- Large pages are shortened to about 80 kB. What is on screen is kept first.

**Privacy.** `src/dom/sensitive.ts` decides what is private. Password, card, PIN and one-time-code
fields, and any value that passes the card number checksum, are reported only as filled or empty.
Hidden fields and invisible text are left out, secrets in addresses are masked, and cookies are never
read. Detection relies on field types, autocomplete hints and English names, so a private field with
neither hint nor English name can be missed.

**Not read yet:** the contents of frames, closed shadow roots, and text drawn on a canvas. Screenshots
(Phase 4) cover part of this.

## Interface

- `src/ui` holds the React components. They never call Chrome directly; `App` receives a `Platform`,
  a chat controller and a settings controller, so the whole interface can be tested without a browser.
- `src/chat/controller.ts` owns chat state: sending, streaming, stopping, retrying and deleting.
- `src/chat/service.ts` defines `ChatService`, the interface the AI integration implements in Phase 5.
  Until then `unconnectedService` reports that no AI is connected. It never invents replies.
- `src/shortcuts` holds saved prompts and the matching for the "/" menu.
- `src/storage` wraps `chrome.storage.local`. Each conversation has its own key, and changes made in
  another window are picked up.
- Colors are theme tokens in `src/styles/global.css`. Sizes are in rem so the text size setting
  scales everything.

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
- **Least privilege.** The manifest requests `sidePanel`, `storage` and `scripting`. Each phase adds
  what it needs. The
  content script already matches all http(s) sites, because the agent must work anywhere; Chrome
  therefore warns that RULEX can read and change data on all websites.
- **Chrome 116 or newer**, for `sidePanel.open()`.
- **Content scripts can't read storage.** Chrome allows it by default; `restrictStorage()` turns it
  off before anything is stored.
- **Chats live on the device for now.** Phase 10 adds PostgreSQL behind `ConversationStore`.
- **No secrets in the extension.** The Anthropic key will live only in the backend.
- **E2E tests use Playwright's Chromium.** Branded Chrome no longer accepts `--load-extension`.
