'use client';

import type { Conversation, MentorUsage } from '@luminai/contracts';
import { ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useRef, useState } from 'react';
import { apiFetch } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import { ChatThread, MentorAvatar } from './chat-thread';
import { Composer, SuggestionChips } from './composer';
import { QuotaNotice } from './quota-notice';
import { useMentorChat } from './use-mentor-chat';

const LESSON_CHIPS = ['Give me an example', 'Quiz me', 'Simplify this'];

/**
 * The mentor beside a lesson (Lesson.dc.html; first state in MentorStates.dc.html, 6).
 * One conversation per lesson: it resumes the latest one, or starts one on the first question.
 * A side panel on large screens, a disclosure below the lesson on small ones.
 */
export function LessonMentorPanel({
  lessonId,
  lessonTitle,
  mentorName,
  initialConversation,
  initialUsage,
}: {
  lessonId: string;
  lessonTitle: string;
  mentorName: string;
  initialConversation: Conversation | null;
  initialUsage: MentorUsage | null;
}) {
  const [conversation, setConversation] = useState(initialConversation);
  const [draft, setDraft] = useState('');
  const [open, setOpen] = useState(false);
  const creating = useRef<Promise<string> | null>(null);

  const ensureConversation = useCallback(async (): Promise<string> => {
    if (conversation) return conversation.id;
    creating.current ??= apiFetch<Conversation>('/mentor/conversations', {
      method: 'POST',
      body: { lessonId },
    }).then((created) => {
      setConversation(created);
      return created.id;
    });
    try {
      return await creating.current;
    } finally {
      creating.current = null;
    }
  }, [conversation, lessonId]);

  const chat = useMentorChat({
    conversationId: initialConversation?.id ?? null,
    ensureConversation,
    initialUsage,
  });
  const outOfMessages = chat.usage !== null && chat.usage.remaining <= 0;
  const empty = !chat.loading && chat.items.length === 0;

  async function send(text: string) {
    const content = text.trim();
    if (!content) return;
    setDraft('');
    const sent = await chat.send(content);
    if (!sent) setDraft(content);
  }

  return (
    <aside
      aria-label="AI mentor"
      className="flex flex-col rounded-lg border border-secondary/25 bg-secondary-subtle/40 backdrop-blur-sm"
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex items-center gap-2.5 p-4 text-left lg:hidden"
      >
        <MentorAvatar size="lg" />
        <span className="flex-1 font-semibold">Ask the mentor</span>
        <ChevronDown
          aria-hidden
          className={cn('size-5 text-fg-muted transition-transform', open && 'rotate-180')}
        />
      </button>

      <div className={cn('flex-col gap-3.5 px-5 pb-5 lg:flex lg:pt-5', open ? 'flex' : 'hidden')}>
        <div className="flex items-center gap-2.5 max-lg:hidden">
          <MentorAvatar size="lg" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{mentorName}</p>
            <p className="text-caption text-secondary-strong">Using this lesson as context</p>
          </div>
          <Link
            href={conversation ? `/mentor/${conversation.id}` : '/mentor/new'}
            className="text-[0.8125rem] font-semibold text-primary hover:underline"
          >
            Expand
          </Link>
        </div>
        {conversation ? (
          <Link
            href={`/mentor/${conversation.id}`}
            className="self-start text-[0.8125rem] font-semibold text-primary hover:underline lg:hidden"
          >
            Open on the mentor page
          </Link>
        ) : null}

        {chat.loading ? (
          <div role="status" className="flex flex-col gap-3">
            <span className="sr-only">Loading conversation…</span>
            <div className="h-10 w-2/3 animate-pulse self-end rounded-lg bg-subtle" />
            <div className="h-16 animate-pulse rounded-lg bg-subtle" />
          </div>
        ) : empty ? (
          <p className="text-support text-fg-muted">
            Stuck on something in “{lessonTitle}”? Ask a question or try one of these.
          </p>
        ) : (
          <div className="max-h-[420px] overflow-y-auto pr-1">
            {chat.cursor ? (
              <Link
                href={`/mentor/${conversation?.id ?? ''}`}
                className="mb-3 block text-center text-caption font-semibold text-primary hover:underline"
              >
                See earlier messages
              </Link>
            ) : null}
            <ChatThread
              items={chat.items}
              mentorName={mentorName}
              compact
              busy={chat.streaming}
              onRetry={chat.retry}
              onStop={chat.stop}
            />
          </div>
        )}

        {chat.error && chat.error.code !== 'MENTOR_QUOTA_EXCEEDED' ? (
          <div
            role="alert"
            className="rounded-md bg-danger-subtle px-3 py-2.5 text-support text-danger-text"
          >
            {chat.error.message}
          </div>
        ) : null}
        {outOfMessages && chat.usage ? <QuotaNotice usage={chat.usage} /> : null}
        {!outOfMessages && !chat.streaming ? (
          <SuggestionChips
            suggestions={LESSON_CHIPS}
            tinted
            disabled={chat.loading}
            onPick={(text) => void send(text)}
          />
        ) : null}
        <Composer
          value={draft}
          onChange={setDraft}
          onSend={() => void send(draft)}
          disabled={outOfMessages}
          busy={chat.streaming}
          compact
          placeholder={outOfMessages ? 'Daily limit reached' : 'Ask about this lesson'}
        />
        <p className="text-caption text-fg-subtle">
          AI-generated answers can be wrong. The lesson is the source of truth.
        </p>
      </div>
    </aside>
  );
}
