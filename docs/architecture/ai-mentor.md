# AI mentor

Phase 6. Decisions in ADR-007. The model is a free open-source one served by Ollama (`AI_PROVIDER=ollama`, default `llama3.2`); setup in the README. Designs: `designs/luminai-canvas/project/Mentor.dc.html` (chat), `Lesson.dc.html` (lesson panel) and `MentorStates.dc.html` (new, failed and stopped replies, daily limit, rename and delete, mobile, lesson panel before the first question, Settings → Mentor, dark).

## Data

| Table              | Holds                                                                                                                                   |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| `ai_mentors`       | One per learner: display name (default "Mentor"), teaching style (`BALANCED`, `STEP_BY_STEP`, `EXAMPLES_FIRST`, `BRIEF`)                |
| `ai_conversations` | Owner, title, context (`GENERAL`, `COURSE`, `LESSON`), course (set null if the course is deleted), lesson id and title, last message at |
| `ai_messages`      | Role, content, status, client request id (unique per conversation), reply-to, provider, model, tokens, latency, error code              |
| `ai_usage_events`  | Owner, kind (`MENTOR_MESSAGE`, `WRITING_FEEDBACK`), provider, model, status, tokens, latency. No content                                |

## API (`/api/v1/mentor`)

| Route                                        | Purpose                                                                          |
| -------------------------------------------- | -------------------------------------------------------------------------------- |
| `GET`, `PATCH /profile`                      | The learner's mentor name and teaching style                                     |
| `GET /usage`                                 | Limit, used, remaining, when the oldest counted message leaves the window        |
| `POST /conversations`                        | New conversation, optionally with `courseId` (enrolled) or `lessonId` (openable) |
| `GET /conversations[?lessonId=]`             | The learner's conversations, most recent first                                   |
| `DELETE /conversations`                      | Delete all of them                                                               |
| `GET`, `PATCH`, `DELETE /conversations/{id}` | One conversation; 404 for anyone else's                                          |
| `GET /conversations/{id}/messages?before=`   | Messages, newest page first, cursor for older ones                               |
| `POST /conversations/{id}/messages`          | Send `{requestId, content}`; replies as an SSE stream (see ADR-007)              |

Access is checked on every message, not only at creation: a learner who withdraws or loses access to a lesson can read old messages but not send new ones. Rate limits: 60 new conversations an hour, 20 messages a minute, on top of the daily allowance.

## Web

- `/mentor`: the conversation list (small screens) or a new conversation (large screens). `/mentor/new` and `/mentor/{id}` open the chat. A new conversation is created on the first message, then the address changes without reloading so the reply keeps streaming.
- The lesson player shows the mentor panel beside the lesson (below it, collapsed, on small screens). It keeps one conversation per lesson, named after the lesson; its chips send straight away and "Expand" opens the same conversation on the mentor page.
- Settings → Mentor: name, teaching style, delete all conversations.
- `useMentorChat` holds the thread, streaming, stop (aborts the request, the server stores `CANCELLED`), retry (same `requestId`) and the allowance.
- Replies are rendered as plain text, never HTML.

## Not in this phase

- Course retrieval (RAG) arrived in Phase 7: the mentor also gets cited passages from the learner's courses. See `docs/architecture/course-retrieval.md`.
- No conversation summaries: only recent history is sent.
- Voice ("Practise saying it out loud") is Phase 8.
