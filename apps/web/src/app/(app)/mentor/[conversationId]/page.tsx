import type { Metadata } from 'next';
import { Suspense } from 'react';
import { MentorUnavailable, MentorWorkspace } from '@/components/mentor/mentor-workspace';
import { getConversation } from '@/lib/mentor';
import { loadMentorWorkspace } from '@/lib/mentor-page';

export const metadata: Metadata = { title: 'AI mentor' };

type Params = Promise<{ conversationId: string }>;
type Search = Promise<{ course?: string | string[] }>;

/** One conversation, or a new one at /mentor/new. */
async function Conversation({ params, searchParams }: { params: Params; searchParams: Search }) {
  const { conversationId } = await params;
  const { course } = await searchParams;
  const isNew = conversationId === 'new';
  const [workspace, conversation] = await Promise.all([
    loadMentorWorkspace(),
    isNew ? Promise.resolve(null) : getConversation(conversationId),
  ]);
  if (!isNew && !conversation) return <MentorUnavailable />;
  const { profile, conversations, usage, courses } = workspace;
  const courseId =
    typeof course === 'string' && courses.some((item) => item.id === course) ? course : null;
  return (
    <MentorWorkspace
      // A fresh workspace per conversation, so chat state never carries over.
      key={conversation?.id ?? 'new'}
      profile={profile}
      initialConversations={conversations}
      conversation={conversation}
      courses={courses}
      initialUsage={usage}
      view="chat"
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

export default function ConversationPage(props: { params: Params; searchParams: Search }) {
  return (
    <Suspense fallback={<MentorSkeleton />}>
      <Conversation {...props} />
    </Suspense>
  );
}
