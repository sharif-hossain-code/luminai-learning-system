import type { MentorStreamEvent } from '@luminai/contracts';
import type { FastifyReply, FastifyRequest } from 'fastify';

/**
 * Writes events as Server-Sent Events (`event: <type>` + `data: <json>`).
 *
 * The reply is hijacked, so the headers Fastify hooks already set (request id,
 * security headers, CORS) are copied across first. When the client disconnects
 * the signal passed to `events` aborts, so the provider stops generating.
 */
export async function writeEventStream(
  request: FastifyRequest,
  reply: FastifyReply,
  events: (signal: AbortSignal) => AsyncIterable<MentorStreamEvent>,
): Promise<void> {
  const controller = new AbortController();
  const raw = reply.raw;
  raw.on('close', () => {
    if (!raw.writableFinished) controller.abort();
  });

  reply.hijack();
  const headers: Record<string, string | string[]> = {};
  for (const [name, value] of Object.entries(reply.getHeaders())) {
    if (value !== undefined) headers[name] = Array.isArray(value) ? value : String(value);
  }
  raw.writeHead(200, {
    ...headers,
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    'x-accel-buffering': 'no',
    connection: 'keep-alive',
  });
  // Flush the headers straight away so proxies start streaming.
  raw.write(': stream opened\n\n');

  try {
    for await (const event of events(controller.signal)) {
      if (controller.signal.aborted) break;
      raw.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    }
  } catch (error) {
    // Errors are handled inside the event source; this is a last resort so the
    // connection always ends cleanly and nothing internal is written to it.
    request.log.error({ err: error }, 'Mentor stream failed');
    if (!controller.signal.aborted) {
      const failed: MentorStreamEvent = {
        type: 'message.failed',
        code: 'AI_UNAVAILABLE',
        message: "The mentor couldn't answer just now. Please try again.",
        partial: null,
      };
      raw.write(`event: ${failed.type}\ndata: ${JSON.stringify(failed)}\n\n`);
    }
  } finally {
    raw.end();
  }
}
