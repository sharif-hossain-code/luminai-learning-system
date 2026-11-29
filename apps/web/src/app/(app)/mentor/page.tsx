import type { Metadata } from 'next';
import { MentorWorkspace } from '@/components/mentor/mentor-workspace';
import { loadMentorWorkspace } from '@/lib/mentor-page';

export const metadata: Metadata = { title: 'AI mentor' };

type Search = Promise<{ course?: string | string[] }>;

/** The mentor: the conversation list (small screens) or a new conversation (large screens). */
export default async function MentorPage({ searchParams }: { searchParams: Search }) {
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
