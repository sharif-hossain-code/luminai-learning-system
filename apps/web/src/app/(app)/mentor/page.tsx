import type { Metadata } from 'next';
import { Suspense } from 'react';
import { MentorWorkspace } from '@/components/mentor/mentor-workspace';
import { loadMentorWorkspace } from '@/lib/mentor-page';

export const metadata: Metadata = { title: 'AI mentor' };

type Search = Promise<{ course?: string | string[] }>;

/** The mentor: the conversation list (small screens) or a new conversation (large screens). */
async function Mentor({ searchParams }: { searchParams: Search }) {
  const { course } = await searchParams;
  const { profile, conversations, usage, courses } = await loadMentorWorkspace();
  const courseId =
    typeof course === 'string' && courses.some((item) => item.id === course) ? course : null;
  return (
    <MentorWorkspace
      profile={profile}
      initialConversations={conversations}
      conversation={null}
      courses={courses}
      initialUsage={usage}
      view="list"
      initialCourseId={courseId}
    />
  );
}

function MentorSkeleton() {
  return (
    <div role="status" className="flex flex-1 gap-6">
      <span className="sr-only">Loading the mentor…</span>
      <div className="hidden h-[420px] w-72 animate-pulse rounded-lg bg-subtle lg:block" />
      <div className="h-[420px] flex-1 animate-pulse rounded-lg bg-subtle" />
    </div>
  );
}

export default function MentorPage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<MentorSkeleton />}>
      <Mentor searchParams={searchParams} />
    </Suspense>
  );
}
