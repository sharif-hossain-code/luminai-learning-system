import type { Metadata } from 'next';
import { DraftLegalPage } from '@/components/draft-legal-page';

export const metadata: Metadata = { title: 'AI disclosure' };

export default function AiDisclosurePage() {
  return (
    <DraftLegalPage title="AI disclosure">
      <p>
        Luminai uses an AI model to power the mentor and the feedback on written quiz answers. Every
        AI reply is labelled “AI-generated”.
      </p>
      <h2>What the AI sees</h2>
      <p>
        When you message the mentor, it receives your message, recent messages from the same
        conversation, the course or lesson you picked as context, and your name, language, learning
        goals and levels from your profile. For written answers, it receives the question, the
        marking guide and your answer. It never sees your password, email address or payment
        details.
      </p>
      <h2>How the mentor uses your courses</h2>
      <p>
        To answer, the mentor searches the published lessons of the courses you are enrolled in, and
        only the lessons you can open. It never sees drafts, other learners’ courses or quiz
        answers. When a reply uses a lesson, it shows the lesson as a numbered source you can open.
        When your courses don’t cover a question, the reply says so and is labelled “General
        guidance”.
      </p>
      <h2>Who can read your conversations</h2>
      <p>
        Only you. Staff can’t open mentor conversations. You can rename or delete a conversation at
        any time, or delete them all from Settings → Mentor. We keep a count of messages (not their
        content) to apply the daily message allowance.
      </p>
      <h2>Limits</h2>
      <p>
        AI replies can be inaccurate. The course content is the source of truth. Scores and comments
        from AI feedback are guidance, not formal grades, unless a course says otherwise. There is a
        daily limit on mentor messages.
      </p>
    </DraftLegalPage>
  );
}
