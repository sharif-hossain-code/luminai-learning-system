'use client';

import { Sparkles } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import { CitedText, GeneralGuidanceLabel, MessageSources } from './message-sources';
import type { ChatItem } from './use-mentor-chat';

/** The mentor's tile: a sparkle on the secondary (violet) colour. */
export function MentorAvatar({ size = 'md' }: { size?: 'md' | 'lg' | 'xl' }) {
  return (
    <span
      aria-hidden
      className={cn(
        'flex shrink-0 items-center justify-center rounded-[10px] bg-secondary text-white dark:text-canvas',
        size === 'md' && 'size-8',
        size === 'lg' && 'size-9',
        size === 'xl' && 'size-12 rounded-[14px]',
      )}
    >
      <Sparkles className={size === 'xl' ? 'size-6' : 'size-4'} />
    </span>
  );
}

/** Plain text with paragraphs and line breaks; never HTML. Citations become source badges. */
export function MessageText({
  text,
  sources = [],
  linked = false,
}: {
  text: string;
  sources?: ChatItem['sources'];
  linked?: boolean;
}) {
  const paragraphs = text.split(/\n{2,}/).filter((part) => part.trim());
  return (
    <>
      {paragraphs.map((paragraph, index) => (
        <p key={index} className="m-0 whitespace-pre-wrap">
          {sources.length ? (
            <CitedText text={paragraph.trim()} sources={sources} linked={linked} />
          ) : (
            paragraph.trim()
          )}
        </p>
      ))}
    </>
  );
}

function Caret() {
  return (
    <span
      aria-hidden
      className="ml-0.5 inline-block h-[1.1em] w-0.5 animate-pulse bg-secondary align-[-3px] motion-reduce:animate-none"
    />
  );
}

function AssistantMessage({
  item,
  mentorName,
  compact,
  onRetry,
  onStop,
  busy,
}: {
  item: ChatItem;
  mentorName: string;
  compact: boolean;
  onRetry: (item: ChatItem) => void;
  onStop: () => void;
  busy: boolean;
}) {
  const streaming = item.status === 'STREAMING';
  const label = streaming ? `${mentorName} · writing…` : `${mentorName} · AI-generated`;
  return (
    <div className={cn('flex max-w-[88%] items-start gap-3', compact && 'max-w-full')}>
      {compact ? null : <MentorAvatar />}
      <div className="flex min-w-0 flex-col gap-2">
        <span className="text-caption font-semibold text-secondary-strong">{label}</span>
        {item.status === 'COMPLETED' && item.grounded === false ? <GeneralGuidanceLabel /> : null}
        {item.status === 'FAILED' && !item.content ? null : (
          <div
            className={cn(
              'flex flex-col gap-2.5 rounded-[4px_18px_18px_18px] border border-secondary/25 bg-surface text-fg',
              compact
                ? 'px-3 py-2.5 text-support'
                : 'px-[18px] py-4 text-[1rem] leading-[1.5625rem]',
            )}
          >
            {item.content ? (
              <MessageText
                text={item.content}
                sources={item.sources}
                linked={item.status === 'COMPLETED'}
              />
            ) : null}
            {streaming ? (
              item.content ? (
                <Caret />
              ) : (
                <span className="flex items-center gap-1.5 text-support text-fg-muted">
                  <span className="size-1.5 animate-pulse rounded-full bg-secondary motion-reduce:animate-none" />
                  Thinking…
                </span>
              )
            ) : null}
          </div>
        )}
        {item.status === 'COMPLETED' ? (
          <MessageSources sources={item.sources} compact={compact} />
        ) : null}
        {streaming ? (
          <Button
            variant="secondary"
            size="sm"
            className="h-8 self-start text-caption"
            onClick={onStop}
          >
            Stop generating
          </Button>
        ) : null}
        {item.status === 'FAILED' ? (
          <div
            role="alert"
            className="flex flex-wrap items-center gap-2.5 rounded-md bg-danger-subtle px-3.5 py-3 text-support text-danger-text"
          >
            <span>{item.errorMessage ?? "The mentor couldn't answer this one."}</span>
            <Button
              variant="secondary"
              size="sm"
              className="h-8"
              onClick={() => onRetry(item)}
              disabled={busy}
            >
              Try again
            </Button>
          </div>
        ) : null}
        {item.status === 'CANCELLED' ? (
          <div className="flex flex-wrap items-center gap-2.5 text-caption text-fg-muted">
            <span className="rounded-full bg-muted px-2 py-0.5">Stopped</span>
            <span>You stopped this reply, so it is incomplete.</span>
            <Button
              variant="secondary"
              size="sm"
              className="h-7 text-caption"
              onClick={() => onRetry(item)}
              disabled={busy}
            >
              Regenerate
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function ChatThread({
  items,
  mentorName,
  compact = false,
  busy,
  onRetry,
  onStop,
}: {
  items: ChatItem[];
  mentorName: string;
  compact?: boolean;
  busy: boolean;
  onRetry: (item: ChatItem) => void;
  onStop: () => void;
}) {
  const end = useRef<HTMLDivElement>(null);
  const last = items.at(-1);
  useEffect(() => {
    // Scroll the nearest scrolling box only, never the page (the lesson panel sits mid-page).
    let box = end.current?.parentElement ?? null;
    while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
    if (box) box.scrollTop = box.scrollHeight;
  }, [items.length, last?.content.length, last?.status]);

  return (
    <div
      role="log"
      aria-live="polite"
      aria-relevant="additions"
      aria-label="Conversation"
      className={cn('flex flex-col', compact ? 'gap-3.5' : 'gap-5')}
    >
      {items.map((item) =>
        item.role === 'USER' ? (
          <div
            key={item.id}
            className={cn(
              'max-w-[75%] self-end rounded-[18px_18px_4px_18px] bg-primary whitespace-pre-wrap text-primary-fg',
              compact ? 'max-w-[85%] px-3 py-2.5 text-support' : 'px-4 py-3 text-[1rem] leading-6',
            )}
          >
            <span className="sr-only">You: </span>
            {item.content}
          </div>
        ) : (
          <AssistantMessage
            key={item.id}
            item={item}
            mentorName={mentorName}
            compact={compact}
            onRetry={onRetry}
            onStop={onStop}
            busy={busy}
          />
        ),
      )}
      <div ref={end} />
    </div>
  );
}
