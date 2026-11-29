/* eslint-disable @typescript-eslint/require-await -- fake fetch functions are async like the real one */
import { describe, expect, it } from 'vitest';
import { completeChat, type ChatInput } from './ai-provider.js';
import { OllamaProvider } from './ollama-provider.js';

const input: ChatInput = {
  system: 'Be helpful.',
  messages: [{ role: 'user', content: 'Hi' }],
  maxOutputTokens: 50,
};

/** The error a promise rejects with (fails the test if it resolves). */
async function failure(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise;
  } catch (caught) {
    return caught as Error;
  }
  throw new Error('expected a rejection');
}

type Call = { url: string; body: Record<string, unknown> };

/** A fake Ollama server: answers with the given NDJSON lines, split across chunks. */
function fakeFetch(lines: object[], status = 200, calls: Call[] = []) {
  return (async (url: URL, init: RequestInit) => {
    calls.push({
      url: String(url),
      body: JSON.parse(init.body as string) as Record<string, unknown>,
    });
    const text = lines.map((line) => JSON.stringify(line)).join('\n') + '\n';
    const bytes = new TextEncoder().encode(text);
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        // Split mid-line to exercise buffering.
        controller.enqueue(bytes.slice(0, 7));
        controller.enqueue(bytes.slice(7));
        controller.close();
      },
    });
    return new Response(status === 200 ? body : 'boom', { status });
  }) as unknown as typeof fetch;
}

describe('OllamaProvider', () => {
  it('streams text, usage and stop from /api/chat', async () => {
    const calls: Call[] = [];
    const provider = new OllamaProvider(
      'http://localhost:11434',
      'llama3.2',
      undefined,
      fakeFetch(
        [
          { message: { role: 'assistant', content: 'Hello ' } },
          { message: { role: 'assistant', content: 'there' } },
          {
            message: { content: '' },
            done: true,
            done_reason: 'stop',
            prompt_eval_count: 12,
            eval_count: 3,
          },
        ],
        200,
        calls,
      ),
    );
    const result = await completeChat(provider, input, new AbortController().signal);
    expect(result).toMatchObject({
      text: 'Hello there',
      inputTokens: 12,
      outputTokens: 3,
      stop: 'end',
    });
    expect(calls[0]!.url).toBe('http://localhost:11434/api/chat');
    expect(calls[0]!.body).toMatchObject({
      model: 'llama3.2',
      stream: true,
      options: { num_predict: 50 },
      messages: [
        { role: 'system', content: 'Be helpful.' },
        { role: 'user', content: 'Hi' },
      ],
    });
    expect(calls[0]!.body.format).toBeUndefined();
  });

  it('passes a JSON schema as format and reports a length stop', async () => {
    const calls: Call[] = [];
    const provider = new OllamaProvider(
      'http://ollama:11434',
      'qwen2.5',
      undefined,
      fakeFetch([{ message: { content: '{}' }, done: true, done_reason: 'length' }], 200, calls),
    );
    const schema = { type: 'object' };
    const result = await completeChat(
      provider,
      { ...input, jsonSchema: { name: 'x', schema } },
      new AbortController().signal,
    );
    expect(result.stop).toBe('max_tokens');
    expect(calls[0]!.body.format).toEqual(schema);
  });

  it('maps failures to safe errors', async () => {
    const signal = new AbortController().signal;
    const missing = new OllamaProvider('http://x', 'nope', undefined, fakeFetch([], 404));
    await expect(completeChat(missing, input, signal)).rejects.toMatchObject({
      kind: 'configuration',
    });

    const down = new OllamaProvider('http://x', 'm', undefined, async () => {
      throw new TypeError('fetch failed: ECONNREFUSED 127.0.0.1:11434 secret-detail');
    });
    const error = await failure(completeChat(down, input, signal));
    expect(error).toMatchObject({ kind: 'unavailable' });
    expect(error.message).not.toContain('secret-detail');

    const reported = new OllamaProvider(
      'http://x',
      'm',
      undefined,
      fakeFetch([{ error: 'model crashed: details' }]),
    );
    const reportedError = await failure(completeChat(reported, input, signal));
    expect(reportedError).toMatchObject({ kind: 'unavailable' });
    expect(reportedError.message).not.toContain('details');

    const cut = new OllamaProvider(
      'http://x',
      'm',
      undefined,
      fakeFetch([{ message: { content: 'Hal' } }]),
    );
    await expect(completeChat(cut, input, signal)).rejects.toMatchObject({ kind: 'unavailable' });
  });

  it('reports cancellation and timeouts', async () => {
    const hang = (async (_url: URL, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal!.addEventListener('abort', () => reject(init.signal!.reason as Error));
      })) as unknown as typeof fetch;
    const provider = new OllamaProvider('http://x', 'm', undefined, hang);

    const controller = new AbortController();
    const cancelled = completeChat(provider, input, controller.signal);
    controller.abort();
    await expect(cancelled).rejects.toMatchObject({ kind: 'cancelled' });

    await expect(completeChat(provider, input, AbortSignal.timeout(10))).rejects.toMatchObject({
      kind: 'timeout',
    });
  });

  it('sends the API key as a bearer token when set', async () => {
    let auth: string | null = null;
    const provider = new OllamaProvider('http://x', 'm', 'k', (async (
      _url: URL,
      init: RequestInit,
    ) => {
      auth = new Headers(init.headers).get('authorization');
      return new Response(JSON.stringify({ done: true }) + '\n');
    }) as unknown as typeof fetch);
    await completeChat(provider, input, new AbortController().signal);
    expect(auth).toBe('Bearer k');
  });
});
