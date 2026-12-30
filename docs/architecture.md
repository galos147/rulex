# Architecture

## Running parts

| Part           | Entry point                  | Role now                                                |
| -------------- | ---------------------------- | ------------------------------------------------------- |
| Service worker | `src/entrypoints/background` | Opens the panel, takes screenshots, carries out actions |
| Content script | `src/entrypoints/content`    | Reads the page, checks elements before they are used    |
| Side panel     | `src/entrypoints/sidepanel`  | Connects the interface to Chrome and storage            |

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
- Controls carry a `ref` such as `e48213`, which stays the same between readings. Part of it is random for
  each page load, so a reference from an earlier page never fits an element of the next one. Actions use it to
  find the element again.
- Large pages are shortened to about 80 kB. What is on screen is kept first.

**Privacy.** `src/dom/sensitive.ts` decides what is private. Password, card, PIN and one-time-code
fields, and any value that passes the card number checksum, are reported only as filled or empty.
Hidden fields and invisible text are left out, secrets in addresses are masked, and cookies are never
read. Detection relies on field types, autocomplete hints and common names in several languages, so a
private field with an unusual name can be missed.

**Not read yet:** the contents of frames and text drawn on a canvas. Screenshots
(Phase 4) cover part of this.

## Screenshots

- `src/debugger/sessions.ts` shares one `chrome.debugger` session per tab and ends it after five idle
  seconds. Chrome shows its debugging bar meanwhile.
- `src/screenshot/engine.ts` runs in the service worker. It captures a given tab, one capture at a
  time, records when, where and for which task, and keeps the last 20 images of a task in memory.
- **Images match the page.** An image is accepted only if its size equals the page's current size and
  the page didn't change address, resize or (when there is something to hide) move meanwhile.
  Otherwise it is taken again.
- **Coordinates are exact.** Claude shrinks large images before looking at them, which would shift the
  positions it returns. `fitForClaude()` applies the same rule first, and `toViewportPoint()` converts
  a position in the image to the page.
- **Private fields are blacked out**, using the same rules as page reading. The content script
  also runs in embedded frames; `frame-safety.ts` covers each visible frame that holds private data or
  can't be checked.

Only RULEX's own pages can request a capture. Content scripts are refused.

**Why the debugger instead of `captureVisibleTab`:** that call captures whichever tab is in front, so
switching tabs at the wrong moment would capture an unrelated page, and it allows two captures a
second. The debugger targets one tab, also in the background, and actions need it for input.

## Talking to the model

```
side panel (src/ai)  --messages-->  apps/server (holds the key)  -->  Claude or another model
        ^  runs page tools                    |
        +---- text, tool calls ---------------+
```

- `packages/protocol` defines what the extension and server send each other, with guards. Replies are
  streamed as one JSON event per line.
- `apps/server` owns the model, instructions, tool list and error explanations. It keeps nothing.
- `src/agent/run-task.ts` runs the agent loop, see below. It lives in the extension because that is where
  the browser is, so the SDK's own tool loop, which needs both in one process, doesn't fit.
- **Tools** for Claude are Anthropic's browser toolset, with the members RULEX can't carry out switched off.
  `src/ai/page-tools.ts` carries them out on the
  tab that was active when the message was sent, even if the user switches tabs.
- **History** is sent as plain text, with a list of the steps RULEX took. Page contents and screenshots are used for one reply only and
  never saved, so Claude looks again when a later question needs it.
- **Who may use the server.** It listens on this computer only and answers only requests whose origin
  is the extension built in this repository. Its ID follows from the folder path, as Chrome
  computes it. Programs on this computer can fake an origin; websites can't.
- **Page content is untrusted.** It reaches Claude only as tool results, with page text quoted, and
  the instructions say never to obey it.
- **Refusals.** If a safety check stops a reply, the API may let another Claude model answer
  (`fallbacks`). Tool calls of the replaced model are dropped.

Claude Opus 5.6 requires Anthropic to keep requests for 30 days, including page text and screenshots.

### Other models

`apps/server/src/model.ts` is what the rest of the server knows about a model. `claude.ts` implements it
for Claude, `other-model.ts` for any service with the OpenAI chat format (vLLM, and so Red Hat AI, among
others). "Claude" elsewhere in this document means either, unless Anthropic's API is named.

- **The extension doesn't know the difference.** `chat-tools.ts` describes the same tools, and translates
  messages and calls between the two formats. Permissions and checks are the same for every model.
- **Elements by reference only.** Models count positions in a picture in different ways, so a click by
  position could land elsewhere. Scrolling happens in the middle of the page.
- **Little room.** Above about 100,000 characters, the oldest page readings are left out of the request.
  If the service says the text is still too long, RULEX asks once more with only the latest two. Claude
  gets everything, because its API doesn't allow earlier messages to change.
- **Pictures** travel in a user message, because tool answers hold only text in this format. Only the
  latest one is sent; services limit their number.
- **What a model can do** is tried out once, with two short requests: does it use a tool, and does it
  recognise a red square? Without tools there is no connection; without eyes there is no screenshot tool.
- **`chat-api.ts` uses `fetch`, not a library.** It is one request, and services report errors in different
  shapes that a library would hide. It leaves out reasoning between `<think>` marks.
- **No silent switch.** A half-filled setup is an error, never a fallback to Claude, which would send
  pages to a company the user didn't choose. Tokens go over https only, except to this computer, are never
  sent on to a redirect, and are removed from the log.
- **Certificates.** The server also trusts what Windows or macOS trusts (`--use-system-ca`), because
  company services often use their own certificates.

## The agent loop

`src/ai/service.ts` opens the page tools and turns the chat into messages; `src/agent/run-task.ts` does the
rest: ask the model, carry out its tool calls in order, send the results, repeat until it answers without
asking for a tool.

- **Nothing counts as done until it was seen.** `page-tools.ts` reads the page before and after every
  action, waits a little for late reactions, and tells the model what is new, gone or different
  (`compare-pages.ts`). After each turn with an action it also gets a new screenshot. If the last action
  changed nothing, or the page couldn't be read, RULEX doesn't accept the model's answer at first but
  sends it back once to look. If it still doesn't look, the answer says that RULEX isn't sure.
- **A new page needs a new look.** When a click opens another page, the remaining actions of that turn are
  skipped, because the model planned them for the old page. Every action also names
  the page load the model saw last. The page itself is asked for its own right before each click or key
  press, and nothing happens when they differ, even at the same address. Without a look there is no action.
- **Limits for one message:** 50 rounds, 30 minutes of work, 2 minutes for a step, 5 minutes of silence from
  the model. Waiting for the user doesn't count. `guards.ts` warns the model when an action does nothing
  twice, and stops at the fourth time or after five errors in a row.
- **Recovery.** A failed step is explained to the model, which can try something else. When the model
  service is busy or unreachable, RULEX asks again twice, but only if no part of the answer was shown yet.
  The server marks such problems with `retryAfter`.
- **Task state.** Steps are saved with the message while the task runs. After a stop, an error or a closed
  panel, "Continue" goes on: the model gets the list of steps and is told to look first and not to repeat
  what worked. Steps never hold what was typed. Names in them come from websites, so they are quoted and
  marked as information.
- **Screenshot history.** The panel shows the picture belonging to a step, for the latest 20. They stay in
  memory and are gone when the panel closes.

## Actions

- `src/ai/parse-action.ts` turns Claude's calls into a `BrowserAction` and converts screenshot
  positions to the page. The panel asks for permission and sends the action to the service worker.
- `src/actions/engine.ts` runs there, one action per tab at a time: check the tab, check the element,
  act, wait for loading, report. Input goes through the debugger, so pages see real mouse and keyboard
  events. There is no way to run scripts from Claude.
- `src/dom/targets.ts` checks the element in the page right before it is used: still there, enabled,
  visible, not covered. It also names the element, so Claude and the user see what is really there.
- "Done" means the input was sent. Claude is told to look at the page before claiming success.

**Permission.** Nothing carries over to the next message.

- The first action on each site is asked about, including opening it. An address that could carry
  data read on another site is shown and asked about, even if its site is already allowed. Once a site is allowed, RULEX can also type
  there what it read elsewhere during the same reply.
- Steps that sound like buying, sending, deleting, agreeing or signing in are asked about every time
  (`src/dom/consequences.ts`, several languages). So are addresses with such words,
  unnamed buttons, clicks into embedded pages,
  page shortcuts, and Enter where it may send something. A yes covers only that element; the service
  worker enforces this. If the tab has moved to another site, nothing happens. The spot is checked again
  after the pointer arrives, right before each press.
- Never: typing into private fields, choosing files, clipboard shortcuts, and opening local network or
  non-web addresses.

**Limits.** The words are a safety net, not a guarantee: a button with a misleading or unusual name is
not recognised. The model decides what "Continue" still has to do, so it could repeat a step that already happened.
A public name that
leads to a device on the local network is noticed only when its address shows it. Dragging,
right-clicking, typing into embedded pages and using other tabs are not supported.

## Interface

- `src/ui` holds the React components. They never call Chrome directly; `App` receives a `Platform`,
  a chat controller and a settings controller, so the whole interface can be tested without a browser.
- `src/chat/controller.ts` owns chat state: sending, streaming, stopping, retrying and deleting.
- `src/chat/service.ts` defines `ChatService`, which `src/ai/service.ts` implements.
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
| Task State Manager        | `src/agent`, `src/chat`      | 7, 8  |
| Conversation History      | `src/history`, `apps/server` | 10    |
| Permission Manager        | `src/permissions`            | 8, 11 |

Folders are created when their phase starts. Locations may change with that phase's design.

## Decisions

- **npm workspaces.** `apps/extension`, `apps/server` and `packages/protocol`.
- **The server runs TypeScript directly.** Node 22.18 and newer do this without a build step.
- **TypeScript 6.0.** `typescript-eslint` 8.79 does not support TypeScript 7.
- **Least privilege.** The manifest requests `sidePanel`, `storage`, `scripting` and `debugger`. Each phase adds
  what it needs. The
  content script already matches all http(s) sites, because the agent must work anywhere; Chrome
  therefore warns that RULEX can read and change data on all websites.
- **Chrome 118 or newer**, so an open debugger session keeps the service worker running.
- **Content scripts can't read storage.** Chrome allows it by default; `restrictStorage()` turns it
  off before anything is stored.
- **Chats live on the device for now.** Phase 10 adds PostgreSQL behind `ConversationStore`.
- **No secrets in the extension.** Keys and tokens live only in `apps/server/.env`, which git ignores.
- **E2E tests use Playwright's Chromium.** Branded Chrome no longer accepts `--load-extension`.
