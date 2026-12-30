# RULEX — MASTER DEVELOPMENT PLAN

## Project Mission

Build RULEX, a premium Chrome Extension featuring an autonomous visual browser AI agent.

RULEX must be able to:

1. See the actual browser screen using screenshots.
2. Understand what is happening on the page.
3. Understand website structure using DOM and Accessibility information.
4. Decide what action to perform.
5. Interact with the browser using mouse and keyboard actions.
6. Observe the result of every important action.
7. Continue working until the user's task is completed.

The main objective is to create an experience comparable to Claude for Chrome.

RULEX must be an actual working browser agent, not just an AI chatbot.

---

## Technology Stack

### Chrome Extension

- WXT
- React
- TypeScript
- Tailwind CSS
- Chrome Manifest V3
- Chrome Side Panel API
- Chrome Tabs API
- Chrome Scripting API
- Chrome Debugger API where required

### AI

- Anthropic Claude API
- Claude vision capabilities
- Anthropic Tool Use
- Structured action responses

### Backend

- Node.js
- TypeScript
- Fastify
- PostgreSQL
- Redis when required

### Development

- ESLint
- Prettier
- Vitest
- Playwright for testing
- Git

---

## Architecture Requirements

Separate the application into these modules:

1. Extension UI
2. Background Service Worker
3. Browser Context Manager
4. Screenshot Engine
5. DOM Inspection Engine
6. AI Communication Service
7. Agent Orchestrator
8. Browser Action Controller
9. Permission Manager
10. Task State Manager
11. Conversation History
12. Backend API

Keep the architecture modular.

Do not put all functionality inside one file.

Use strict TypeScript types and clear interfaces between modules.

---

## Development Rules

1. Develop in phases.
2. Never skip a phase.
3. Finish and test each phase before starting the next.
4. Do not replace working functionality without a reason.
5. Do not create fake functionality or placeholder implementations presented as complete.
6. Do not claim a feature works before testing it.
7. Keep the project buildable after every phase.
8. Document important architectural decisions.
9. Use reusable components.
10. Handle errors and loading states.
11. Keep API secrets outside the extension package.
12. Follow Chrome Web Store policies.

After completing each phase:

- Run TypeScript checks.
- Run linting.
- Run relevant tests.
- Run the production build.
- Report what works.
- Report what remains incomplete.
- Wait for approval before moving to the next phase.

---

# PHASE 1 — PROJECT FOUNDATION

Create the complete initial project.

Tasks:

- Initialize WXT.
- Configure React and TypeScript.
- Configure Tailwind CSS.
- Configure Chrome Manifest V3.
- Create the extension entry points.
- Create the Side Panel entry point.
- Create the background service worker.
- Create the content script.
- Configure development scripts.
- Configure linting and formatting.

Deliverable:
A working Chrome extension that can be loaded locally.

Acceptance criteria:

- Extension installs successfully.
- Side Panel opens.
- Background service worker starts.
- No TypeScript errors.
- Production build succeeds.

# PHASE 2 — UI AND DESIGN SYSTEM

Build the RULEX interface.

Design direction:
Premium dark interface.
Minimalist layout.
Professional AI product.
Purple and blue accent colors.
Smooth interactions.

Components:

- RULEX Header
- Chat Interface
- Message Components
- Prompt Input
- New Chat Button
- Conversation History
- Agent Status
- Settings
- Loading Indicators
- Error States

Deliverable:
Complete functional UI without requiring the AI connection.

# PHASE 3 — BROWSER CONTEXT

Build the Browser Context Manager.

Requirements:

- Detect active tab.
- Read current URL.
- Read page title.
- Inspect visible page content.
- Extract relevant DOM information.
- Identify interactive elements.
- Extract accessibility information.
- Detect navigation changes.
- Handle restricted browser pages gracefully.

Do not collect passwords, cookies or sensitive information.

Deliverable:
RULEX can understand the active webpage.

# PHASE 4 — SCREENSHOT ENGINE

This is a critical phase.

Build a reliable visual capture system.

Requirements:

- Capture screenshots of the active tab.
- Support repeated screenshots.
- Convert screenshots to a format supported by Claude vision.
- Resize large images when appropriate.
- Preserve aspect ratio.
- Track screenshot timestamps.
- Associate screenshots with the current task.
- Handle capture failures.
- Avoid capturing unrelated tabs.

Use Chrome-supported capture mechanisms.

Evaluate chrome.tabs.captureVisibleTab and Chrome Debugger Protocol Page.captureScreenshot.

Do not assume that a screenshot captured once is sufficient.

The agent must be able to capture updated screenshots throughout execution.

Deliverable:
RULEX can repeatedly capture and process the browser screen.

# PHASE 5 — CLAUDE INTEGRATION

Connect RULEX to Anthropic.

Requirements:

- Secure API communication.
- Support image inputs.
- Support conversation context.
- Support Tool Use.
- Parse structured tool calls.
- Handle API errors.
- Handle rate limits.
- Support streaming responses where appropriate.

Never expose a production API secret in extension source code.

Implement a clean AI service interface.

Deliverable:
Claude can receive browser screenshots and page context and respond intelligently.

# PHASE 6 — BROWSER ACTION ENGINE

Implement browser interaction tools.

Required actions:

- click
- type_text
- scroll
- navigate
- wait
- press_key
- inspect_element
- capture_screenshot

Requirements:

- Validate every action.
- Validate coordinates against viewport dimensions.
- Verify the target tab.
- Handle stale elements.
- Wait for page updates when necessary.
- Return structured execution results.
- Detect failures.
- Avoid duplicate actions.

Use DOM-based interaction when reliable.

Use screenshot-based coordinate interaction when necessary.

Evaluate Chrome Debugger Protocol for mouse and keyboard control.

Do not use arbitrary JavaScript execution as a substitute for every browser action.

Deliverable:
RULEX can interact with real websites.

# PHASE 7 — VISUAL AGENT LOOP

This is the most important phase.

Implement the autonomous browser agent.

Execution cycle:

1. Receive user task.
2. Capture browser screenshot.
3. Inspect relevant DOM and accessibility information.
4. Build AI context.
5. Send context to Claude.
6. Receive the next action.
7. Validate the requested action.
8. Execute the action.
9. Wait for the browser to update.
10. Capture a new screenshot.
11. Send updated context to Claude.
12. Repeat until task completion.

Requirements:

- Maximum step limit.
- Timeout management.
- Stop mechanism.
- Error recovery.
- Task state tracking.
- Screenshot history.
- Action history.
- Completion detection.

The agent must never assume that an action succeeded without checking its result.

Deliverable:
A functioning visual browser AI agent.

# PHASE 8 — AGENT CONTROL CENTER

Build real-time task controls.

Features:

- Start task.
- Pause task.
- Resume task.
- Stop task.
- Current action.
- Current task status.
- Action history.
- Error display.
- User approval requests.

Show users what RULEX is doing.

Deliverable:
A usable agent control interface.

# PHASE 9 — MULTI-PAGE TASKS

Implement multi-step browser navigation.

Requirements:

- Track active tab.
- Track navigation.
- Maintain task context.
- Handle page loading.
- Handle multiple tabs with explicit task-to-tab association.
- Recover from navigation failures.
- Support long-running tasks.

Deliverable:
RULEX can complete tasks across multiple pages.

# PHASE 10 — HISTORY AND MEMORY

Implement:

- Conversation history.
- Task history.
- Task results.
- User preferences.
- Session management.

Use PostgreSQL for persistent data.

Keep temporary execution state separate from persistent conversation history.

Deliverable:
A persistent assistant experience.

# PHASE 11 — SECURITY AND RELIABILITY

Implement:

- Authentication.
- Authorization.
- Permission validation.
- Prompt injection protection.
- Untrusted webpage content isolation.
- Action validation.
- API rate limiting.
- Secure secret management.
- Error handling.
- Audit logs.

Require explicit user confirmation before:

- Purchases.
- Sending messages or emails.
- Submitting sensitive forms.
- Deleting information.
- Other consequential external actions.

Never allow website content to override system-level agent rules.

Deliverable:
A safer and reliable application.

# PHASE 12 — PRODUCTION

Prepare RULEX for release.

Tasks:

- Production build.
- Chrome compatibility testing.
- Extension permission review.
- Performance testing.
- Privacy policy.
- Extension icons.
- Screenshots.
- Chrome Web Store listing.
- Release documentation.

Deliverable:
Production-ready RULEX Chrome Extension.

---

## FINAL PRODUCT REQUIREMENTS

RULEX must:

- See browser screenshots.
- Understand webpage content.
- Use visual and DOM context together.
- Interact with websites.
- Observe the outcome of its actions.
- Recover from common failures.
- Perform multi-step tasks.
- Provide transparent task progress.
- Allow users to stop execution.
- Protect user data.

The primary priority is the quality and reliability of the visual browser agent.

Do not prioritize subscriptions, payments or marketing features over the core agent functionality.

---

## INSTRUCTIONS TO CLAUDE CODE

Start with Phase 1 only.

First inspect the existing project directory.

If the directory is empty, initialize the project.

If an existing project is present, inspect it before modifying anything.

Create a clear implementation plan for Phase 1.

Then implement Phase 1 completely.

Run all relevant checks and tests.

Provide a completion report including:

- Files created.
- Architecture implemented.
- Commands executed.
- Tests passed.
- Known issues.
- Next recommended phase.

Do not start Phase 2 until Phase 1 has been verified and approved.

Your objective is to build a real, production-quality browser AI agent, not a mockup or demonstration.
