# Phase 1: Project Foundation (approved 2026-12-30)

**Goal:** a real, loadable MV3 extension whose side panel, service worker and content script run and
exchange typed messages. **Not in scope:** chat UI, AI, screenshots, backend, or anything that
pretends to be them.

**Approaches considered**

- npm workspaces with the extension in `apps/extension` (chosen): the backend can join later without
  moving files.
- Single package at the root: simpler now, restructured in Phase 5.
- WXT starter template: brings demo code and lacks Tailwind, lint and tests.

**Behavior**

- The toolbar icon opens the side panel.
- The panel shows the name, version, and live checks of the service worker and the active tab.
- Pages Chrome blocks show "Not available on this page" with a hint. The page check reruns when the
  active tab changes or finishes loading.
- Unknown messages are rejected; messages from other extensions are ignored.

**Acceptance:** installs, side panel opens, service worker starts, no TypeScript errors, production
build succeeds. Technical decisions are in [architecture.md](../../architecture.md).
