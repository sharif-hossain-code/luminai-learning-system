'use client';

import type { Conversation, EnrolledCourse, MentorProfile, MentorUsage } from '@luminai/contracts';
import { ChevronLeft } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useRef, useState } from 'react';
import { ButtonLink } from '@/components/ui/button';
import { apiFetch } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import { ChatThread, MentorAvatar } from './chat-thread';
import { Composer, SuggestionChips } from './composer';
import { ConversationList } from './conversation-list';
import { QuotaNotice } from './quota-notice';
import { useMentorChat } from './use-mentor-chat';

const SUGGESTIONS = [
  'Explain a lesson in simpler words',
  'Quiz me on what I’ve learned',
  'Check my writing',
  'Role-play a meeting',
];
const FOLLOW_UPS = ['Give me two alternatives', 'Explain why', 'Quiz me on this'];

function contextLabel(conversation: Conversation): string | null {
  const { context } = conversation;
  if (context.type === 'LESSON' && context.lesson && context.course) {
    return `${context.course.title} · ${context.lesson.title}`;
  }
  return context.course?.title ?? null;
}

function UsageNote({ usage }: { usage: MentorUsage | null }) {
  // Shown once half the allowance is used (MentorStates.dc.html, 1).
  if (!usage || usage.remaining > usage.limit / 2) return null;
  return (
    <span>
      {usage.remaining} of {usage.limit} messages left today
    </span>
  );
}

/**
 * The AI mentor page (Mentor.dc.html; states in MentorStates.dc.html): the
 * conversation list, then the chat. Below 1024px they are separate views.
 */
export function MentorWorkspace({
  profile,
  initialConversations,
  conversation: initialConversation,
  courses,
  initialUsage,
  view,
  initialCourseId,
}: {
  profile: MentorProfile;
  initialConversations: Conversation[];
  conversation: Conversation | null;
  courses: EnrolledCourse[];
  initialUsage: MentorUsage;
  /** "list" shows the list on small screens; on large screens it is the new-conversation view. */
  view: 'list' | 'chat';
  initialCourseId: string | null;
}) {
  const router = useRouter();
  const [conversations, setConversations] = useState(initialConversations);
  const [conversation, setConversation] = useState(initialConversation);
  const [courseId, setCourseId] = useState(initialCourseId ?? '');
  const [draft, setDraft] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);
  const creating = useRef<Promise<string> | null>(null);

  // Also picks up the title the first message gives a new conversation.
  const refreshList = useCallback(() => {
    apiFetch<Conversation[]>('/mentor/conversations').then(
      (items) => {
        setConversations(items);
        setConversation((current) => items.find((item) => item.id === current?.id) ?? current);
      },
      () => undefined,
    );
  }, []);

  const ensureConversation = useCallback(async (): Promise<string> => {
    if (conversation) return conversation.id;
    creating.current ??= apiFetch<Conversation>('/mentor/conversations', {
      method: 'POST',
      body: courseId ? { courseId } : {},
    }).then((created) => {
      setConversation(created);
      setConversations((current) => [created, ...current]);
      // Update the address without a navigation, so the streaming reply keeps going.
      window.history.replaceState(null, '', `/mentor/${created.id}`);
      return created.id;
    });
    try {
      return await creating.current;
    } finally {
      creating.current = null;
    }
  }, [conversation, courseId]);

  const chat = useMentorChat({
    conversationId: initialConversation?.id ?? null,
    ensureConversation,
    initialUsage,
  });

  const outOfMessages = chat.usage !== null && chat.usage.remaining <= 0;

  async function sendDraft(text = draft) {
    const content = text.trim();
    if (!content) return;
    setDraft('');
    const sent = await chat.send(content);
    if (!sent) setDraft(content);
    refreshList();
  }

  function onRemoved(id: string) {
    setConversations((current) => current.filter((item) => item.id !== id));
    if (conversation?.id === id) router.replace('/mentor/new');
  }

  const title = conversation?.title ?? 'New conversation';
  const empty = !chat.loading && chat.items.length === 0;

  return (
    <div className="-mx-4 -my-8 flex h-[calc(100dvh-4rem)] sm:-mx-8 lg:-mx-10 lg:-my-9 lg:h-dvh">
      <ConversationList
        conversations={conversations}
        activeId={conversation?.id ?? null}
        onRenamed={(updated) => {
          setConversations((current) =>
            current.map((item) => (item.id === updated.id ? updated : item)),
          );
          if (conversation?.id === updated.id) setConversation(updated);
        }}
        onRemoved={onRemoved}
        className={cn(view === 'chat' ? 'hidden lg:flex' : 'flex w-full lg:w-auto')}
      />

      <section
        aria-label="Chat"
        className={cn(
          'min-w-0 flex-1 flex-col bg-canvas',
          view === 'list' ? 'hidden lg:flex' : 'flex',
        )}
      >
        <header className="flex flex-wrap items-center gap-3 border-b border-subtle bg-surface px-4 py-3 sm:px-8 sm:py-4">
          <Link
            href="/mentor"
            className="flex items-center gap-1 text-support font-semibold text-primary lg:hidden"
          >
            <ChevronLeft aria-hidden className="size-4" />
            Conversations
          </Link>
          <div className="w-full min-w-0 flex-1 basis-[200px]">
            <h1 className="truncate text-[1.25rem] leading-7 font-semibold">{title}</h1>
            {conversation && contextLabel(conversation) ? (
              <p className="truncate text-caption text-fg-muted">
                Context: {contextLabel(conversation)}
              </p>
            ) : null}
          </div>
          {!conversation ? (
            <label className="flex items-center gap-2 text-support text-fg-muted">
              Context
              <select
                value={courseId}
                onChange={(event) => setCourseId(event.target.value)}
                disabled={chat.streaming}
                className="h-10 max-w-[260px] rounded-md border border-input bg-surface px-3 text-support font-medium text-fg"
              >
                <option value="">No course context</option>
                {courses.map((course) => (
                  <option key={course.id} value={course.id}>
                    {course.title}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </header>

        <div className="flex-1 overflow-y-auto">
          <div className="mx-auto flex w-full max-w-[820px] flex-col gap-5 px-4 py-6 sm:px-8 sm:py-8">
            {chat.cursor ? (
              <button
                type="button"
                onClick={() => void chat.loadEarlier()}
                className="self-center text-support font-semibold text-primary hover:underline"
              >
                Load earlier messages
              </button>
            ) : null}
            {chat.loading ? (
              <div role="status" className="flex flex-col gap-4">
                <span className="sr-only">Loading conversation…</span>
                <div className="h-12 w-2/3 animate-pulse self-end rounded-xl bg-subtle" />
                <div className="h-24 w-3/4 animate-pulse rounded-xl bg-subtle" />
              </div>
            ) : empty ? (
              <div className="flex flex-col items-center gap-3 px-2 pt-10 text-center sm:pt-14">
                <MentorAvatar size="xl" />
                <h2 className="text-h2 font-semibold">How can I help you learn today?</h2>
                <p className="max-w-[520px] text-fg-muted">
                  Ask about a lesson, practise a conversation, or get feedback on something you’ve
                  written. Pick a course as context to keep answers on topic.
                </p>
                <div className="mt-3 flex justify-center">
                  <SuggestionChips
                    suggestions={SUGGESTIONS}
                    disabled={outOfMessages}
                    onPick={(text) => {
                      setDraft(text);
                      input.current?.focus();
                    }}
                  />
                </div>
              </div>
            ) : (
              <ChatThread
                items={chat.items}
                mentorName={profile.displayName}
                busy={chat.streaming}
                onRetry={chat.retry}
                onStop={chat.stop}
              />
            )}
          </div>
        </div>

        <div className="mx-auto flex w-full max-w-[820px] flex-col gap-3 px-4 pt-3 pb-5 sm:px-8 sm:pb-7">
          {chat.error && chat.error.code !== 'MENTOR_QUOTA_EXCEEDED' ? (
            <div
              role="alert"
              className="rounded-md bg-danger-subtle px-4 py-3 text-support text-danger-text"
            >
              {chat.error.message}
            </div>
          ) : null}
          {outOfMessages && chat.usage ? <QuotaNotice usage={chat.usage} /> : null}
          {!empty && !outOfMessages && !chat.streaming ? (
            <SuggestionChips suggestions={FOLLOW_UPS} onPick={(text) => void sendDraft(text)} />
          ) : null}
          <Composer
            value={draft}
            onChange={setDraft}
            onSend={() => void sendDraft()}
            disabled={outOfMessages}
            busy={chat.streaming}
            inputRef={input}
            placeholder={
              outOfMessages ? 'Daily limit reached' : 'Ask your mentor anything about your courses'
            }
          />
          <div className="flex flex-wrap justify-between gap-2 text-caption text-fg-muted">
            <span>
              The mentor can make mistakes. Course content is the source of truth.{' '}
              <Link
                href="/ai-disclosure"
                className="text-primary underline-offset-4 hover:underline"
              >
                How the mentor works
              </Link>
            </span>
            <UsageNote usage={chat.usage} />
          </div>
        </div>
      </section>
    </div>
  );
}

export function MentorUnavailable() {
  return (
    <div className="flex max-w-[460px] flex-col items-start gap-4 rounded-lg border border-subtle bg-surface p-8">
      <h1 className="text-h1 font-semibold">Conversation not found</h1>
      <p className="text-fg-muted">
        It may have been deleted. Your other conversations are still here.
      </p>
      <ButtonLink href="/mentor">Back to the mentor</ButtonLink>
    </div>
  );
}
