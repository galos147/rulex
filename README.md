# RULEX

A Chrome extension that will become an autonomous visual browser agent. It is built in phases.

**Status: Phase 4, screenshots.** The side panel has the chat, history, shortcuts and settings screens. Chats are
saved on the device. RULEX can read the active tab and take
screenshots of it; select the page title under the header to see
exactly what it reads. No AI is connected yet, so RULEX does not reply, and it cannot control the
browser.

## Setup

Requires Node 22.12 or newer.

```sh
npm install
npx playwright install chromium   # only for the E2E tests
npm run build
```

Then open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked**, select
`apps/extension/.output/chrome-mv3`, and click the RULEX icon in the toolbar. Reload any tab that was
already open: Chrome does not add content scripts to existing tabs.

## Scripts

| Command                           | What it does                                                      |
| --------------------------------- | ----------------------------------------------------------------- |
| `npm run dev`                     | Development build with reload, in `.output/chrome-mv3-dev`        |
| `npm run build`                   | Production build, in `.output/chrome-mv3`                         |
| `npm run zip`                     | Production build packed as a zip                                  |
| `npm run typecheck`               | TypeScript checks                                                 |
| `npm run lint`                    | ESLint                                                            |
| `npm run format` / `format:check` | Prettier                                                          |
| `npm test`                        | Unit tests                                                        |
| `npm run test:e2e`                | Tests the production build in Chromium; run `npm run build` first |

`npm run dev` does not launch a browser. Load the `chrome-mv3-dev` folder once by hand and keep the
command running.

See [docs/architecture.md](docs/architecture.md) for how the code is organised.
[docs/claude-for-chrome-parity.md](docs/claude-for-chrome-parity.md) lists which Claude for Chrome
features exist here and when the others are planned.
