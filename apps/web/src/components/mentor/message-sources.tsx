'use client';

import { sourceLabel, type MessageSource } from '@luminai/contracts';
import { BookOpen } from 'lucide-react';
import Link from 'next/link';
import { Fragment } from 'react';
import { lessonHref } from '@/lib/learning-links';
import { cn } from '@/lib/cn';

/** Where a source opens: its lesson in the player, or the course page for the overview. */
export const sourceHref = (source: MessageSource) =>
  source.lessonId
    ? lessonHref(source.courseSlug, source.lessonId)
    : `/courses/${source.courseSlug}`;

const CITATION = /\[(\d{1,2}(?:\s*,\s*\d{1,2})*)\]/g;

function Badge({ source, linked }: { source: MessageSource; linked: boolean }) {
  const label = `Source ${source.ref}: ${sourceLabel(source)}`;
  const className =
    'mx-px inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-secondary-subtle px-1.5 align-[2px] text-[11px] leading-none font-semibold text-secondary-strong no-underline';
  return linked ? (
    <Link
      href={sourceHref(source)}
      title={label}
      aria-label={label}
      className={cn(className, 'hover:bg-secondary/20')}
    >
      {source.ref}
    </Link>
  ) : (
    <span title={label} aria-label={label} className={className}>
      {source.ref}
    </span>
  );
}

/**
 * Reply text with "[1]" citations shown as numbered badges that open the source.
 * Numbers that don't match a source the server gave stay as plain text.
 * Badges link only once the reply is complete.
 */
export function CitedText({
  text,
  sources,
  linked,
}: {
  text: string;
  sources: MessageSource[];
  linked: boolean;
}) {
  const byRef = new Map(sources.map((source) => [source.ref, source]));
  const parts: React.ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(CITATION)) {
    const refs = match[1]!.split(',').map((part) => byRef.get(Number(part.trim())));
    if (refs.some((ref) => !ref)) continue;
    const start = match.index;
    // Drop the space before a citation so the badge sits against the word.
    parts.push(text.slice(last, start).replace(/ $/, ' '));
    refs.forEach((source) =>
      parts.push(<Badge key={`${start}-${source!.ref}`} source={source!} linked={linked} />),
    );
    last = start + match[0].length;
  }
  parts.push(text.slice(last));
  return (
    <>
      {parts.map((part, index) => (
        <Fragment key={index}>{part}</Fragment>
      ))}
    </>
  );
}

/** Under a finished reply: cited sources, related lessons it didn't cite, or the general-guidance label. */
export function MessageSources({
  sources,
  compact,
}: {
  sources: MessageSource[];
  compact: boolean;
}) {
  const cited = sources.filter((source) => source.cited);
  if (compact) {
    const first = cited[0];
    if (!first) return null;
    return (
      <Link href={sourceHref(first)} className="text-caption">
        From: {first.lessonTitle ?? first.courseTitle}
        {first.moduleNumber && first.lessonNumber
          ? `, lesson ${first.moduleNumber}.${first.lessonNumber}`
          : ''}
      </Link>
    );
  }
  if (cited.length) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-caption text-fg-muted">Sources</span>
        {cited.map((source) => (
          <Link
            key={source.ref}
            href={sourceHref(source)}
            className="inline-flex min-h-[30px] items-center gap-1.5 rounded-md border border-secondary/25 bg-surface px-2.5 py-1 text-caption font-medium text-fg no-underline hover:border-secondary/50"
          >
            <span
              aria-hidden
              className="inline-flex size-[18px] items-center justify-center rounded-full bg-secondary-subtle text-[11px] font-semibold text-secondary-strong"
            >
              {source.ref}
            </span>
            <span className="sr-only">Source {source.ref}: </span>
            {sourceLabel(source)}
            {sources.some((s) => s.courseId !== source.courseId) ? (
              <span className="text-fg-muted">· {source.courseTitle}</span>
            ) : null}
          </Link>
        ))}
      </div>
    );
  }
  const related = sources.filter((source) => source.lessonId).slice(0, 2);
  if (related.length) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-caption">
        <span className="text-fg-subtle">Related in your course</span>
        {related.map((source) => (
          <Link key={source.ref} href={sourceHref(source)}>
            {sourceLabel(source)}
          </Link>
        ))}
      </div>
    );
  }
  return null;
}

/** Shown above a reply when the learner's courses had nothing relevant. */
export function GeneralGuidanceLabel() {
  return (
    <span className="inline-flex h-6 items-center gap-1.5 self-start rounded-full bg-muted px-2.5 text-caption font-medium text-fg-muted">
      <BookOpen aria-hidden className="size-3.5" />
      General guidance · not from your courses
    </span>
  );
}
