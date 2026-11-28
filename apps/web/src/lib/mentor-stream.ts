import {
  CSRF_HEADER,
  CSRF_HEADER_VALUE,
  errorEnvelopeSchema,
  mentorStreamEventSchema,
  type MentorStreamEvent,
  type SendMessageRequest,
} from '@luminai/contracts';
import { ApiError } from './api-client';

/**
 * Sends a mentor message and reads the Server-Sent Events reply. Errors before
 * the stream opens (quota, locked lesson, validation) throw ApiError; aborting
 * the signal stops the reply on the server too.
 */
export async function streamMentorMessage(
  conversationId: string,
  body: SendMessageRequest,
  onEvent: (event: MentorStreamEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`/api/v1/mentor/conversations/${conversationId}/messages`, {
      method: 'POST',
      headers: {
        accept: 'text/event-stream',
        'content-type': 'application/json',
        [CSRF_HEADER]: CSRF_HEADER_VALUE,
      },
      credentials: 'same-origin',
      cache: 'no-store',
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      "We couldn't reach Luminai. Check your connection and try again.",
    );
  }

  if (!response.ok || !response.body) {
    const payload: unknown = await response.json().catch(() => null);
    const parsed = errorEnvelopeSchema.safeParse(payload);
    const retryAfter = Number(response.headers.get('retry-after'));
    if (parsed.success) {
      const { code, message, fieldErrors } = parsed.data.error;
      throw new ApiError(
        response.status,
        code,
        message,
        fieldErrors,
        Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined,
      );
    }
    throw new ApiError(response.status, 'UNKNOWN', 'Something went wrong. Please try again.');
  }

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    let boundary = buffer.indexOf('\n\n');
    while (boundary !== -1) {
      const frame = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      const data = frame
        .split('\n')
        .filter((line) => line.startsWith('data: '))
        .map((line) => line.slice(6))
        .join('\n');
      if (data) {
        const parsed = mentorStreamEventSchema.safeParse(JSON.parse(data));
        if (parsed.success) onEvent(parsed.data);
      }
      boundary = buffer.indexOf('\n\n');
    }
  }
}
