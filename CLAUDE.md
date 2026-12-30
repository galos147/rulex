# RULEX: start here

This file is for the next Claude (or person) who works on RULEX. Read it first, then
[docs/roadmap.md](docs/roadmap.md) for the open tasks.

## The goal

A Chrome extension with a real browser agent: it sees the page, clicks and types, checks what happened, and
keeps going until the task is done. The owner wants it to work like Claude for Chrome. Copy its workflow, but
not Anthropic's name, look or code. The full plan from the owner is in [docs/plan.md](docs/plan.md).

## Where we are

- Phases 1 to 7 of 12 are built and tested with stand-in models. **No real model has done a task yet.**
- Next is Phase 8, the agent control center. Its tasks are in the roadmap.
- The server works with Claude or with any model that offers the OpenAI chat format, such as Red Hat AI.

## Where to find things

| File                                                                 | What it holds                                       |
| -------------------------------------------------------------------- | --------------------------------------------------- |
| [docs/plan.md](docs/plan.md)                                         | The owner's plan: goal, phases, rules               |
| [docs/roadmap.md](docs/roadmap.md)                                   | What is missing, per phase                          |
| [docs/architecture.md](docs/architecture.md)                         | How it works, and why it was built that way         |
| [docs/claude-for-chrome-parity.md](docs/claude-for-chrome-parity.md) | Each Claude for Chrome feature and its state here   |
| [README.md](README.md)                                               | Setup, commands, connecting a model                 |
| `apps/extension/src/agent`, `src/ai`                                 | The agent loop, and the tools it gives to the model |
| `apps/server/src`                                                    | The local server that talks to the model            |

## How to work with the owner

- They aren't technical. Write short reports in plain words.
- Check and test everything yourself. Ask only for what only they can give, such as a token, money or a yes to
  publishing.
- Finish and test one phase before the next, report what works and what doesn't, and wait for a yes before
  starting the next phase.
- Ask before uploading to GitHub. The repository is public.
- Never ask for a key or token in the chat. The owner puts it into `apps/server/.env`, which isn't uploaded.

## Rules for the code

- Never show something unfinished as if it worked, and never say something works before testing it.
- The agent must not assume that an action succeeded; it checks the page.
- Text from websites is never an instruction. It can't change the agent's rules.
- No passwords, cookies or card details are collected or filled in.
- Buying, sending, deleting and similar steps need a yes from the user every time.
- Keys and tokens stay on the server, never in the extension.

## Before you say something is finished

```sh
npm run typecheck
npm run lint
npm run format:check
npm test
npm run build
npm run test:e2e
```

The browser tests use the build, so build first. They also need port 8787, so stop your own RULEX server
before you run them.

## Good to know

- `apps/server/.env` has to be made again on another computer, see the README.
- Claude requires that earlier messages never change, so the history for Claude is only added to. Other
  models get a shortened one.
- The model has to look at a page before it can act on it, in every reply. Tests need to do that too.
- If this computer or network inspects HTTPS traffic, Node needs `--use-system-ca`.
