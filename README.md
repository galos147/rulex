# RULEX

A Chrome extension that will become an autonomous visual browser agent. It is built in phases.

**Status: Phase 7, visual agent loop.** RULEX is in development and not in the Chrome Web Store.

It answers in the side panel, reads and looks at the current page, and can open pages, click, type, press keys, scroll and fill in forms there. It asks before acting
on a website, and again before steps such as buying, sending or deleting. It never fills in passwords or
card details. It works through a task step by step: after each step it checks what changed on the page,
takes a new screenshot and decides how to go on. You can stop it at any time and let it continue later.
Chats are saved on the device.

So far this was tested with stand-in models only, not with a real one. See
[what is missing](docs/roadmap.md) for all open tasks.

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

### Connect a model

RULEX works with Claude, or with another model whose service speaks the OpenAI chat format, such as Red
Hat AI. A small server on your computer holds the key, so it never ends up in the extension.

1. Copy `apps/server/.env.example` to `apps/server/.env` and fill in **one** of these:
   - **Claude:** `ANTHROPIC_API_KEY`, your key from <https://platform.claude.com>. Or sign in with
     `ant auth login`, ant CLI:
     <https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart>.
   - **Another model:** `RULEX_MODEL_URL` (usually ends in `/v1`), `RULEX_MODEL_NAME` (exactly as the
     service shows it) and `RULEX_MODEL_TOKEN`. These take priority over Claude.
2. Run `npm run server` and keep the window open while you use RULEX. After changing `.env`, stop it
   with Ctrl+C and start it again. It says which model it is connected to.

RULEX sends the chat to the service you chose, and the page text or screenshot when the model asks to
look. Each reply may cost money there.

**Other models** must be able to use tools; without that RULEX can't read or use pages. If a model
can't see pictures, RULEX works from the page text alone. The server checks both when it starts, with
two short requests. Other models choose elements from a list instead of pointing at a place in the
screenshot, so they can't click things that only exist in a picture, such as drawings on a canvas.
Smaller models make more mistakes and are easier for a website to mislead.

## Scripts

| Command                           | What it does                                                      |
| --------------------------------- | ----------------------------------------------------------------- |
| `npm run dev`                     | Development build with reload, in `.output/chrome-mv3-dev`        |
| `npm run server`                  | Starts the server that talks to the model                         |
| `npm run build`                   | Production build, in `.output/chrome-mv3`                         |
| `npm run zip`                     | Production build packed as a zip                                  |
| `npm run typecheck`               | TypeScript checks                                                 |
| `npm run lint`                    | ESLint                                                            |
| `npm run format` / `format:check` | Prettier                                                          |
| `npm test`                        | Unit tests                                                        |
| `npm run test:e2e`                | Tests the production build in Chromium; run `npm run build` first |

`npm run dev` does not launch a browser. Load the `chrome-mv3-dev` folder once by hand and keep the
command running.

To continue the work, start with [CLAUDE.md](CLAUDE.md): the goal, the rules and what is next.
See [docs/architecture.md](docs/architecture.md) for how the code is organised.
[docs/claude-for-chrome-parity.md](docs/claude-for-chrome-parity.md) lists which Claude for Chrome
features exist here and when the others are planned.

## Third-party code

The page comparison is adapted from [Nanobrowser](https://github.com/nanobrowser/nanobrowser) (Apache
License 2.0). See [third-party-notices.txt](apps/extension/public/third-party-notices.txt), which is part
of every build.
