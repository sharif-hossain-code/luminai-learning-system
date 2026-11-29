'use client';

import type { Conversation } from '@luminai/contracts';
import { CONVERSATION_TITLE_MAX } from '@luminai/contracts';
import { MoreHorizontal, Plus } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { buttonClasses } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { ApiError, apiFetch } from '@/lib/api-client';
import { cn } from '@/lib/cn';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Groups by last activity: Today, This week (last 7 days), Earlier. */
export function groupConversations(items: Conversation[], now = new Date()) {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const groups: { label: string; items: Conversation[] }[] = [
    { label: 'Today', items: [] },
    { label: 'This week', items: [] },
    { label: 'Earlier', items: [] },
  ];
  for (const item of items) {
    const at = new Date(item.lastMessageAt).getTime();
    const group =
      at >= startOfToday ? groups[0] : at >= startOfToday - 6 * DAY_MS ? groups[1] : groups[2];
    group!.items.push(item);
  }
  return groups.filter((group) => group.items.length > 0);
}

function ConversationItem({
  conversation,
  active,
  onRenamed,
  onDelete,
}: {
  conversation: Conversation;
  active: boolean;
  onRenamed: (updated: Conversation) => void;
  onDelete: (conversation: Conversation) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(conversation.title);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const moreButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    function onPointer(event: PointerEvent) {
      if (!menu.current?.contains(event.target as Node)) setMenuOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        moreButton.current?.focus();
      }
    }
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    menu.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  async function save() {
    const next = title.trim();
    if (!next || next === conversation.title) {
      setEditing(false);
      setTitle(conversation.title);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const updated = await apiFetch<Conversation>(`/mentor/conversations/${conversation.id}`, {
        method: 'PATCH',
        body: { title: next },
      });
      onRenamed(updated);
      setEditing(false);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not rename. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  if (editing) {
    return (
      <li className="flex flex-col gap-1 px-1 py-1">
        <input
          autoFocus
          aria-label="Conversation title"
          value={title}
          maxLength={CONVERSATION_TITLE_MAX}
          disabled={saving}
          onChange={(event) => setTitle(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              void save();
            }
            if (event.key === 'Escape') {
              setTitle(conversation.title);
              setEditing(false);
              setError(null);
            }
          }}
          onBlur={() => void save()}
          className="h-9 w-full rounded-md border border-secondary bg-surface px-3 text-support text-fg outline-none ring-3 ring-secondary-subtle"
        />
        {error ? (
          <span role="alert" className="px-3 text-caption text-danger-text">
            {error}
          </span>
        ) : (
          <span className="px-3 text-caption text-fg-subtle">Enter to save, Esc to cancel</span>
        )}
      </li>
    );
  }

  return (
    <li
      className={cn(
        'group relative flex items-center rounded-md transition-colors',
        active ? 'bg-secondary-subtle' : 'hover:bg-hover',
      )}
    >
      <Link
        href={`/mentor/${conversation.id}`}
        aria-current={active ? 'page' : undefined}
        className={cn(
          'min-w-0 flex-1 truncate py-2.5 pr-1 pl-3 text-support',
          active ? 'font-semibold text-fg' : 'text-fg-muted group-hover:text-fg',
        )}
        onContextMenu={(event) => {
          event.preventDefault();
          setMenuOpen(true);
        }}
      >
        {conversation.title}
      </Link>
      <button
        ref={moreButton}
        type="button"
        aria-label={`More actions for ${conversation.title}`}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen((open) => !open)}
        className={cn(
          'mr-1 flex size-8 shrink-0 items-center justify-center rounded-md text-fg-muted hover:bg-surface hover:text-fg',
          !active &&
            !menuOpen &&
            'lg:opacity-0 lg:group-focus-within:opacity-100 lg:group-hover:opacity-100',
        )}
      >
        <MoreHorizontal aria-hidden className="size-[18px]" />
      </button>
      {menuOpen ? (
        <div
          ref={menu}
          role="menu"
          aria-label={`Actions for ${conversation.title}`}
          className="absolute top-full right-1 z-20 mt-1 flex w-[170px] flex-col rounded-md border border-subtle bg-surface p-1.5 shadow-lg"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              setEditing(true);
            }}
            className="rounded-sm px-3 py-2 text-left text-support text-fg hover:bg-hover"
          >
            Rename
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              onDelete(conversation);
            }}
            className="rounded-sm px-3 py-2 text-left text-support text-danger-text hover:bg-danger-subtle"
          >
            Delete
          </button>
        </div>
      ) : null}
    </li>
  );
}

/** The conversation list beside the chat (Mentor.dc.html; rename and delete in MentorStates.dc.html, 4). */
export function ConversationList({
  conversations,
  activeId,
  onRenamed,
  onRemoved,
  className,
}: {
  conversations: Conversation[];
  activeId: string | null;
  onRenamed: (updated: Conversation) => void;
  onRemoved: (id: string) => void;
  className?: string;
}) {
  const [deleting, setDeleting] = useState<Conversation | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirmDelete() {
    if (!deleting) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/mentor/conversations/${deleting.id}`, { method: 'DELETE' });
      onRemoved(deleting.id);
      setDeleting(null);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not delete. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const groups = groupConversations(conversations);

  return (
    <section
      aria-label="Conversations"
      className={cn(
        'min-h-0 shrink-0 flex-col border-r border-subtle bg-secondary-subtle/30 lg:w-[280px]',
        className,
      )}
    >
      <header className="flex items-center justify-between border-b border-subtle bg-surface p-4 lg:hidden">
        <h1 className="text-h3 font-semibold">AI mentor</h1>
        <Link
          href="/mentor/new"
          className={buttonClasses({
            size: 'sm',
            className: 'bg-secondary text-white hover:bg-secondary-strong dark:text-canvas',
          })}
        >
          <Plus aria-hidden className="size-4" />
          New
        </Link>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-3 py-4 lg:py-6">
        <Link
          href="/mentor/new"
          className={buttonClasses({
            block: true,
            className:
              'mb-3 hidden bg-secondary text-white hover:bg-secondary-strong lg:flex dark:text-canvas',
          })}
        >
          New conversation
        </Link>
        {groups.length === 0 ? (
          <p className="px-3 py-2 text-support text-fg-muted">
            No conversations yet. Start one to ask about a lesson or practise a skill.
          </p>
        ) : (
          groups.map((group, index) => (
            <div key={group.label} className="flex flex-col gap-1">
              <h2
                className={cn(
                  'px-3 pb-1 text-caption font-semibold tracking-[0.06em] text-fg-muted uppercase',
                  index > 0 && 'pt-3',
                )}
              >
                {group.label}
              </h2>
              <ul className="flex flex-col gap-1">
                {group.items.map((item) => (
                  <ConversationItem
                    key={item.id}
                    conversation={item}
                    active={item.id === activeId}
                    onRenamed={onRenamed}
                    onDelete={(conversation) => {
                      setError(null);
                      setDeleting(conversation);
                    }}
                  />
                ))}
              </ul>
            </div>
          ))
        )}
      </div>
      <ConfirmDialog
        open={deleting !== null}
        title="Delete this conversation?"
        description={
          <>
            “{deleting?.title}” and all its messages will be deleted for good. This doesn’t change
            your course progress.
          </>
        }
        confirmLabel="Delete conversation"
        busy={busy}
        error={error}
        onConfirm={() => void confirmDelete()}
        onClose={() => {
          if (!busy) setDeleting(null);
        }}
      />
    </section>
  );
}
