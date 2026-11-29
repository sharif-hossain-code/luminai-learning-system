import type { MentorUsage } from '@luminai/contracts';
import { Clock } from 'lucide-react';

/** The daily allowance is used up (MentorStates.dc.html, 3). */
export function QuotaNotice({ usage }: { usage: MentorUsage }) {
  const time = usage.resetsAt
    ? new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(
        new Date(usage.resetsAt),
      )
    : null;
  return (
    <div
      role="status"
      className="flex items-start gap-3 rounded-md bg-warning-subtle px-4 py-3.5 text-support text-warning-text"
    >
      <Clock aria-hidden className="mt-0.5 size-[18px] shrink-0" />
      <span>
        <strong>You’ve used today’s {usage.limit} mentor messages.</strong>{' '}
        {time ? `You can send more after ${time}. ` : ''}Your conversations are still here to read.
      </span>
    </div>
  );
}
