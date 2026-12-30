# What is missing

The open tasks, as of 2026-12-30. Phases 1 to 7 are built. See [architecture.md](architecture.md) for how
they work and [claude-for-chrome-parity.md](claude-for-chrome-parity.md) for the comparison with Claude for
Chrome.

## Before anything else: a real model

Everything so far was tested with stand-in models that give prepared answers.

- [ ] Get credit for the Claude API, or the address, name and token of another model
- [ ] Try real tasks on real websites and fix what goes wrong
- [ ] Check cost and speed of longer tasks

## Phase 8: Agent control center

Already there: start, stop, continue after an interruption, the current action, the list of steps, error
messages and approval questions.

- [ ] Pause and resume a running task
- [ ] A clear view of the task: running, paused, waiting for you, finished or failed
- [ ] Approval modes: ask every time, or work more on its own
- [ ] "Always allow on this site" next to "allow for this reply"
- [ ] Notifications when RULEX needs you or is finished
- [ ] Choose the model in the panel instead of in the server's settings file
- [ ] Attach images, and take a screenshot of a chosen part of the screen
- [ ] Suggestions that fit the current website

## Phase 9: Tasks on several pages

Already there: following links and opening pages in the current tab, and waiting for pages to load.

- [ ] Open, switch and close tabs, and keep track of which tabs belong to a task
- [ ] Keep working while you use another tab
- [ ] A colored tab group that shows where RULEX works
- [ ] Recover when a page doesn't load
- [ ] Tasks longer than today's limits of 50 rounds and 30 minutes

## Phase 10: History and memory

Already there: chats, their steps and settings, saved on the device only.

- [ ] PostgreSQL database for chats, tasks and results
- [ ] Preferences and sessions that are kept across devices
- [ ] Keep the state of a running task apart from the saved history

## Phase 11: Security and reliability

Already there: a question before RULEX acts on a site and before buying, sending or deleting; no passwords or
card details; website text is marked as untrusted; API keys stay on the server.

- [ ] Sign-in for the server, which only works on your own computer today
- [ ] Limit how many requests someone can make
- [ ] A list of allowed sites, where you can take permission back
- [ ] A log of what RULEX did and what you allowed
- [ ] Better recognition of risky steps; today it mostly depends on the wording of a button
- [ ] Attack tests with websites that try to give RULEX orders, using a real model

## Phase 12: Release

- [ ] Host the server, so that users don't have to run it themselves
- [ ] Final icons, screenshots and Chrome Web Store page
- [ ] Privacy policy
- [ ] Review of the extension's permissions
- [ ] Tests with the supported Chrome versions, and speed tests

## Smaller open points

- [ ] Choose a license for this repository
- [ ] `npm audit` reports a problem in `domutils`, which comes with the build tool WXT. It isn't part of the
      extension. No fixed version was available when last checked.
- [ ] Scheduled tasks and recording a workflow: in Claude for Chrome, not planned here yet
