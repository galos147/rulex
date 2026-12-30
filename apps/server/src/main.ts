import { fileURLToPath } from 'node:url';
import Anthropic from '@anthropic-ai/sdk';
import { SERVER_PORT } from '@rulex/protocol';
import { buildApp } from './app.ts';
import { createClaude } from './claude.ts';
import { extensionIdFor } from './extension-id.ts';

// An empty line in .env must not hide another way of signing in.
if (!process.env.ANTHROPIC_API_KEY?.trim()) delete process.env.ANTHROPIC_API_KEY;

const folders = ['chrome-mv3', 'chrome-mv3-dev'].map((name) =>
  fileURLToPath(new URL(`../../extension/.output/${name}`, import.meta.url)),
);
const allowedOrigins = new Set(
  folders.map((folder) => `chrome-extension://${extensionIdFor(folder)}`),
);

const claude = createClaude(new Anthropic(), (error) => {
  // Not the whole error: it can hold request details.
  console.error(`[RULEX] ${error instanceof Error ? error.message : String(error)}`);
});
const app = buildApp(claude, allowedOrigins);

try {
  // Only reachable from this computer.
  await app.listen({ port: SERVER_PORT, host: '127.0.0.1' });
} catch (error) {
  const taken = error instanceof Error && 'code' in error && error.code === 'EADDRINUSE';
  console.error(
    taken ? '[RULEX] The server is already running in another window.' : '[RULEX] Could not start.',
    taken ? '' : error,
  );
  process.exit(1);
}

console.log('[RULEX] Server is running. Keep this window open while you use RULEX.');
const status = await claude.status();
if (status.ok) console.log('[RULEX] Connected to Claude.');
else console.log(`[RULEX] Not connected to Claude: ${status.message}`);
