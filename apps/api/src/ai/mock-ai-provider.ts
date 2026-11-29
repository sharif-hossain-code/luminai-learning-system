import {
  AiProviderError,
  estimateTokens,
  type AiProvider,
  type ChatChunk,
  type ChatInput,
} from './ai-provider.js';

/**
 * A deterministic stand-in for a real model, for development and tests (never
 * production: config refuses it). It says plainly that it is a practice reply.
 *
 * Test directives in the last learner message:
 * - `[[mock:fail]]` fails before any text
 * - `[[mock:fail-midway]]` sends some text, then fails
 * - `[[mock:slow]]` streams slowly (for cancellation and timeout tests)
 * - `[[mock:empty]]` finishes without any text
 */
export class MockAiProvider implements AiProvider {
  readonly name = 'mock';
  readonly model = 'mock-1';

  constructor(private readonly chunkDelayMs = 15) {}

  supports(capability: string): boolean {
    return capability === 'chat';
  }

  async *streamChat(input: ChatInput, signal: AbortSignal): AsyncIterable<ChatChunk> {
    const last = [...input.messages].reverse().find((turn) => turn.role === 'user')?.content ?? '';
    const directive = /\[\[mock:([a-z-]+)\]\]/.exec(last)?.[1];
    if (directive === 'fail') throw new AiProviderError('unavailable', 'mock: scripted failure');
    if (directive === 'empty') {
      yield { type: 'stop', reason: 'end' };
      return;
    }

    const text = input.jsonSchema ? '{}' : this.reply(input, last);
    const words = text.split(/(?<=\s)/);
    const delay = directive === 'slow' ? 250 : this.chunkDelayMs;
    let sent = 0;
    for (const word of words) {
      if (signal.aborted) throw new AiProviderError('cancelled', 'mock: aborted');
      if (delay > 0) await sleep(delay, signal);
      yield { type: 'text', text: word };
      sent += 1;
      if (directive === 'fail-midway' && sent === 4) {
        throw new AiProviderError('unavailable', 'mock: scripted failure midway');
      }
    }
    const prompt = input.system + input.messages.map((turn) => turn.content).join('\n');
    yield {
      type: 'usage',
      inputTokens: estimateTokens(prompt),
      outputTokens: estimateTokens(text),
    };
    yield { type: 'stop', reason: 'end' };
  }

  private reply(input: ChatInput, question: string): string {
    const lesson = /<lesson_title>([^<]{1,200})<\/lesson_title>/.exec(input.system)?.[1];
    const lessonRef = /<lesson_text source="(\d+)">/.exec(input.system)?.[1];
    const passage = /<source id="(\d+)" title="([^"]{1,200})"/.exec(input.system);
    const nothingFound = input.system.includes('<retrieved_passages>none');
    const quoted = question
      .replace(/\[\[mock:[a-z-]+\]\]/g, '')
      .trim()
      .slice(0, 160);
    return [
      'This is a practice reply from the built-in mentor, because no AI provider is connected yet.',
      lesson ? `You're asking about "${lesson}".` : '',
      `You asked: "${quoted}".`,
      // Cites like a real model would, so sources and citations can be tested.
      passage
        ? `Your course covers this in "${passage[2]}" [${passage[1]}].`
        : lesson && lessonRef
          ? `This lesson covers it [${lessonRef}].`
          : nothingFound
            ? "Your course doesn't cover this, so this is general guidance."
            : '',
      'Once an AI provider is set up, your mentor will answer here using your courses as context.',
    ]
      .filter(Boolean)
      .join(' ');
  }
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new AiProviderError('cancelled', 'mock: aborted'));
      },
      { once: true },
    );
  });
}
