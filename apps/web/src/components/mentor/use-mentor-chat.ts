'use client';

import type { MentorMessage, MentorUsage, MessagePage } from '@luminai/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch, ApiError } from '@/lib/api-client';
import { streamMentorMessage } from '@/lib/mentor-stream';

/** A message as shown: server messages, plus the failure text for a failed reply. */
export type ChatItem = MentorMessage & { errorMessage?: string };

export interface ChatError {
  message: string;
  code: string;
}

const PENDING = 'pending-reply';

/**
 * State for one mentor conversation: history, the streaming reply, stop,
 * retry and the daily allowance. `ensureConversation` creates the conversation
 * on the first message, so empty conversations are never stored.
 */
export function useMentorChat({
  conversationId,
  ensureConversation,
  initialUsage,
}: {
  conversationId: string | null;
  ensureConversation: () => Promise<string>;
  initialUsage: MentorUsage | null;
}) {
  const [items, setItems] = useState<ChatItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(conversationId));
  const [streaming, setStreaming] = useState(false);
  const [usage, setUsage] = useState<MentorUsage | null>(initialUsage);
  const [error, setError] = useState<ChatError | null>(null);
  const controller = useRef<AbortController | null>(null);
  const idRef = useRef<string | null>(conversationId);

  useEffect(() => {
    // The page remounts the chat for another conversation, so this loads once.
    idRef.current = conversationId;
    if (!conversationId) return;
    let active = true;
    apiFetch<MessagePage>(`/mentor/conversations/${conversationId}/messages`)
      .then((page) => {
        if (!active) return;
        setItems(page.items);
        setCursor(page.nextCursor);
      })
      .catch((caught: unknown) => {
        if (active && caught instanceof ApiError)
          setError({ message: caught.message, code: caught.code });
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [conversationId]);

  // Stop a reply if the learner leaves the page.
  useEffect(() => () => controller.current?.abort(), []);

  const loadEarlier = useCallback(async () => {
    if (!idRef.current || !cursor) return;
    const page = await apiFetch<MessagePage>(
      `/mentor/conversations/${idRef.current}/messages?before=${encodeURIComponent(cursor)}`,
    );
    setItems((current) => [...page.items, ...current]);
    setCursor(page.nextCursor);
  }, [cursor]);

  const run = useCallback(
    async (content: string, requestId: string): Promise<boolean> => {
      setError(null);
      setStreaming(true);
      const abort = new AbortController();
      controller.current = abort;
      const now = new Date().toISOString();
      const localUser: ChatItem = {
        id: `local-${requestId}`,
        role: 'USER',
        content,
        status: 'COMPLETED',
        generatedBy: null,
        replyToId: null,
        requestId,
        sources: [],
        grounded: null,
        createdAt: now,
      };
      const placeholder: ChatItem = {
        id: PENDING,
        role: 'ASSISTANT',
        content: '',
        status: 'STREAMING',
        generatedBy: 'AI',
        replyToId: null,
        requestId: null,
        sources: [],
        grounded: null,
        createdAt: now,
      };
      setItems((current) => {
        const withoutOld = current.filter(
          (item) =>
            !(item.role === 'USER' && item.requestId === requestId) &&
            !isReplyTo(current, item, requestId),
        );
        const existing = current.find(
          (item) => item.role === 'USER' && item.requestId === requestId,
        );
        return [...withoutOld, existing ?? localUser, placeholder];
      });

      let assistantId = PENDING;
      const patchReply = (patch: (item: ChatItem) => ChatItem) =>
        setItems((current) =>
          current.map((item) => (item.id === assistantId ? patch(item) : item)),
        );
      try {
        const id = await ensureConversation();
        await streamMentorMessage(
          id,
          { requestId, content },
          (event) => {
            switch (event.type) {
              case 'message.started':
                setItems((current) =>
                  current.map((item) =>
                    item.role === 'USER' && item.requestId === requestId
                      ? event.userMessage
                      : item.id === PENDING
                        ? { ...item, id: event.assistantMessageId, replyToId: event.userMessage.id }
                        : item,
                  ),
                );
                assistantId = event.assistantMessageId;
                break;
              case 'message.delta':
                patchReply((item) => ({ ...item, content: item.content + event.text }));
                break;
              case 'message.completed':
                patchReply(() => event.message);
                break;
              case 'message.failed':
                patchReply((item) => ({
                  ...item,
                  status: 'FAILED',
                  content: event.partial?.content ?? '',
                  errorMessage: event.message,
                }));
                break;
              case 'usage.updated':
                setUsage(event.usage);
                break;
            }
          },
          abort.signal,
        );
        return true;
      } catch (caught) {
        if (caught instanceof DOMException && caught.name === 'AbortError') {
          patchReply((item) => ({ ...item, status: 'CANCELLED' }));
          return true;
        }
        // Nothing was stored (quota, locked lesson, network): take the message back.
        setItems((current) =>
          current.filter((item) => item.id !== assistantId && item.id !== `local-${requestId}`),
        );
        const apiError =
          caught instanceof ApiError
            ? caught
            : new ApiError(0, 'UNKNOWN', 'Something went wrong. Please try again.');
        setError({ message: apiError.message, code: apiError.code });
        if (apiError.code === 'MENTOR_QUOTA_EXCEEDED') {
          apiFetch<MentorUsage>('/mentor/usage').then(setUsage, () => undefined);
        }
        return false;
      } finally {
        controller.current = null;
        setStreaming(false);
      }
    },
    [ensureConversation],
  );

  const send = useCallback((content: string) => run(content, crypto.randomUUID()), [run]);

  /** Sends the same request again: a failed or stopped reply is generated again in its place. */
  const retry = useCallback(
    (reply: ChatItem) => {
      const question = items.find((item) => item.id === reply.replyToId && item.role === 'USER');
      if (question?.requestId) void run(question.content, question.requestId);
    },
    [items, run],
  );

  const stop = useCallback(() => controller.current?.abort(), []);

  return {
    items,
    loading,
    streaming,
    usage,
    error,
    setError,
    cursor,
    loadEarlier,
    send,
    retry,
    stop,
  };
}

function isReplyTo(items: ChatItem[], item: ChatItem, requestId: string): boolean {
  if (item.role !== 'ASSISTANT') return false;
  const question = items.find((candidate) => candidate.id === item.replyToId);
  return question?.requestId === requestId;
}
