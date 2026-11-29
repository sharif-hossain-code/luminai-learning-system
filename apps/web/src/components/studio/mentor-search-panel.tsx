'use client';

import { contentIndexSummarySchema, type ContentIndexSummary } from '@luminai/contracts';
import { Search } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api-client';
import { cn } from '@/lib/cn';

type Tone = 'success' | 'info' | 'warning' | 'danger' | 'neutral';

const TONES: Record<Tone, string> = {
  success: 'bg-success-subtle text-success-text',
  info: 'bg-primary-subtle text-primary-strong',
  warning: 'bg-warning-subtle text-warning-text',
  danger: 'bg-danger-subtle text-danger-text',
  neutral: 'bg-muted text-fg-muted',
};

/** What the panel says for an index state (Retrieval.dc.html, board 4). */
export function describeIndex(index: ContentIndexSummary): {
  label: string;
  tone: Tone;
  text: string;
} {
  if (index.version === null) {
    return {
      label: 'Not published',
      tone: 'neutral',
      text: 'Only published versions are searchable. Drafts never reach the mentor.',
    };
  }
  switch (index.status) {
    case 'PENDING':
    case 'INDEXING':
      return {
        label: index.status === 'PENDING' ? 'Waiting to index' : 'Indexing…',
        tone: 'info',
        text: `Version ${index.version} is being prepared. Until it's ready, the mentor searches the previous version.`,
      };
    case 'FAILED':
      return {
        label: 'Failed',
        tone: 'danger',
        text: 'Indexing stopped with an error. Try again; if it keeps failing, check the worker logs.',
      };
    case 'NOT_INDEXED':
      return {
        label: 'Not indexed',
        tone: 'warning',
        text: "This version hasn't been indexed yet, so the mentor can't cite it.",
      };
    default:
      if (!index.current) {
        return {
          label: 'Out of date',
          tone: 'warning',
          text: 'Built with a different embedding model. Re-index so questions and lessons are compared with the same model.',
        };
      }
      if (index.searchMode === 'TEXT_ONLY' && index.embeddingKey !== 'none') {
        return {
          label: 'Keywords only',
          tone: 'warning',
          text: "The embedding model couldn't be reached, so the mentor matches words, not meaning. Start Ollama and pull the model, then re-index.",
        };
      }
      return {
        label: 'Ready',
        tone: 'success',
        text: "The mentor can find and cite this course's published lessons.",
      };
  }
}

const SEARCH_LABELS: Record<ContentIndexSummary['searchMode'], string> = {
  HYBRID: 'Meaning + keywords',
  TEXT_ONLY: 'Keywords',
  NONE: 'Not searchable',
};

/** Course studio: the mentor's search index for the live version (Phase 7). */
export function MentorSearchPanel({
  courseId,
  liveVersion,
}: {
  courseId: string;
  liveVersion: number | null;
}) {
  const [index, setIndex] = useState<ContentIndexSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const fetchIndex = useCallback(
    () =>
      apiFetch(`/admin/courses/${courseId}/content-index`).then((data) =>
        contentIndexSummarySchema.parse(data),
      ),
    [courseId],
  );

  // Reload when a new version goes live; poll while a run is in progress.
  useEffect(() => {
    let active = true;
    fetchIndex()
      .then((data) => {
        if (!active) return;
        setIndex(data);
        setError(null);
      })
      .catch(() => active && setError("The mentor search status couldn't be loaded."));
    return () => {
      active = false;
    };
  }, [fetchIndex, liveVersion]);
  const running = index?.status === 'PENDING' || index?.status === 'INDEXING';
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      fetchIndex()
        .then(setIndex)
        .catch(() => undefined);
    }, 3000);
    return () => clearInterval(timer);
  }, [running, fetchIndex]);

  async function reindex() {
    setBusy(true);
    try {
      setIndex(
        contentIndexSummarySchema.parse(
          await apiFetch(`/admin/courses/${courseId}/content-index`, { method: 'POST' }),
        ),
      );
      setError(null);
    } catch {
      setError('Re-indexing could not start. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const format = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  const state = index ? describeIndex(index) : null;
  return (
    <section
      aria-labelledby="mentor-search-heading"
      className="flex flex-col gap-3 rounded-lg border border-subtle bg-surface p-5"
    >
      <h2 id="mentor-search-heading" className="flex items-center gap-2 text-h3 font-semibold">
        <Search aria-hidden className="size-4 text-fg-subtle" />
        Mentor search
      </h2>
      {index && state ? (
        <>
          <span
            className={cn(
              'w-fit rounded-full px-2.5 py-0.5 text-caption font-medium',
              TONES[state.tone],
            )}
          >
            {state.label}
          </span>
          <p className="text-support text-fg-muted">{state.text}</p>
          {index.version !== null && index.status !== 'NOT_INDEXED' ? (
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-support">
              <dt className="text-fg-muted">Version</dt>
              <dd className="text-right">v{index.version}</dd>
              <dt className="text-fg-muted">Sections</dt>
              <dd className="text-right tabular-nums">{index.chunkCount}</dd>
              <dt className="text-fg-muted">Search</dt>
              <dd className="text-right">{SEARCH_LABELS[index.searchMode]}</dd>
              {index.finishedAt ? (
                <>
                  <dt className="text-fg-muted">Updated</dt>
                  <dd className="text-right">{format.format(new Date(index.finishedAt))}</dd>
                </>
              ) : null}
            </dl>
          ) : null}
          {index.canReindex ? (
            <Button
              variant="secondary"
              size="sm"
              className="self-start"
              onClick={() => void reindex()}
              disabled={busy || running}
            >
              Re-index
            </Button>
          ) : null}
        </>
      ) : !error ? (
        <p className="text-support text-fg-muted">Loading…</p>
      ) : null}
      {error ? (
        <p role="alert" className="text-support text-danger-text">
          {error}
        </p>
      ) : null}
    </section>
  );
}
