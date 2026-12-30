import { Readable } from 'node:stream';
import { isReplyRequest, type ReplyEvent } from '@rulex/protocol';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Claude } from './claude.ts';

/** Room for a long chat with several screenshots, and Claude's own limit. */
const BODY_LIMIT = 32 * 1024 * 1024;

export function buildApp(claude: Claude, allowedOrigins: ReadonlySet<string>): FastifyInstance {
  const app = Fastify({ bodyLimit: BODY_LIMIT });

  // Every website can send requests to this computer, and each reply costs the user money. Browsers
  // set the origin themselves, so a website can't pretend to be the extension.
  app.addHook('onRequest', async (request, reply) => {
    if (!allowedOrigins.has(request.headers.origin ?? '')) {
      await reply.code(403).send({ error: 'Only the RULEX extension can use this server.' });
    }
  });

  // POST, because browsers leave the origin out of some GET requests.
  app.post('/v1/status', () => claude.status());

  app.post('/v1/reply', async (request, reply) => {
    if (!isReplyRequest(request.body)) {
      return reply.code(400).send({ error: 'Expected a list of messages.' });
    }
    const abort = new AbortController();
    // Also fires when the user stops the reply, so Claude stops writing and charging.
    reply.raw.on('close', () => {
      abort.abort();
    });
    return reply
      .type('application/x-ndjson')
      .send(Readable.from(toLines(claude.reply(request.body.messages, abort.signal))));
  });

  return app;
}

async function* toLines(events: AsyncIterable<ReplyEvent>) {
  for await (const event of events) yield `${JSON.stringify(event)}\n`;
}
