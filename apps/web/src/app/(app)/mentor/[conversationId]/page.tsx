import type { Metadata } from 'next';
import { MentorUnavailable, MentorWorkspace } from '@/components/mentor/mentor-workspace';
import { getConversation } from '@/lib/mentor';
import { loadMentorWorkspace } from '@/lib/mentor-page';

export const metadata: Metadata = { title: 'AI mentor' };

type Params = Promise<{ conversationId: string }>;
type Search = Promise<{ course?: string | string[] }>;

/** One conversation, or a new one at /mentor/new. */
export default async function ConversationPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: Search;
}) {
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
