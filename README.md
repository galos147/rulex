# RULEX

A Chrome extension that will become an autonomous visual browser agent. It is built in phases.

**Status: Phase 6, browser actions.** RULEX answers in the side panel, reads and looks at the current
page, and can open pages, click, type, press keys, scroll and fill in forms there. It asks before acting
on a website, and again before steps such as buying, sending or deleting. It never fills in passwords or
card details. Chats are saved on the device.

## Setup

Requires Node 22.18 or newer.

```sh
npm install
npx playwright install chromium   # only for the E2E tests
npm run build
```

Then open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked**, select
`apps/extension/.output/chrome-mv3`, and click the RULEX icon in the toolbar. Reload any tab that was
already open: Chrome does not add content scripts to existing tabs.

### Connect Claude

The server holds your Anthropic key, so it never ends up in the extension.

1. Copy `apps/server/.env.example` to `apps/server/.env` and paste your key from
   <https://platform.claude.com>. Or sign in with `ant auth login`, ant CLI:
   <https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart>.
2. Run `npm run server` and keep the window open while you use RULEX.

Each reply uses API credit. RULEX sends the chat to Anthropic, and the page text or screenshot when
Claude asks to look.

## Scripts

| Command                           | What it does                                                      |
| --------------------------------- | ----------------------------------------------------------------- |
| `npm run dev`                     | Development build with reload, in `.output/chrome-mv3-dev`        |
| `npm run server`                  | Starts the server that talks to Claude                            |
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
