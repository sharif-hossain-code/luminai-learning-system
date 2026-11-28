import 'server-only';
import { getMyCourses } from './learning';
import { getConversations, getMentorProfile, getMentorUsage } from './mentor';

/** Everything the mentor page needs besides the open conversation. */
export async function loadMentorWorkspace() {
  const [profile, conversations, usage, courses] = await Promise.all([
    getMentorProfile(),
    getConversations(),
    getMentorUsage(),
    getMyCourses('in-progress'),
  ]);
  return { profile, conversations, usage, courses };
}
