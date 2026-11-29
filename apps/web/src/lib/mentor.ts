import 'server-only';
import {
  conversationSchema,
  mentorProfileSchema,
  mentorUsageSchema,
  type Conversation,
  type MentorProfile,
  type MentorUsage,
} from '@luminai/contracts';
import { z } from 'zod';
import { serverGet, ServerApiError } from './server-api';

const data =
  <T extends z.ZodType>(schema: T) =>
  (body: unknown): z.output<T> =>
    schema.parse(z.object({ data: z.unknown() }).parse(body).data);

export function getConversations(lessonId?: string): Promise<Conversation[]> {
  const query = lessonId ? `?lessonId=${lessonId}&limit=1` : '';
  return serverGet(`/mentor/conversations${query}`, data(z.array(conversationSchema)));
}

/** The learner's own conversation, or null (someone else's is 404 too). */
export async function getConversation(id: string): Promise<Conversation | null> {
  try {
    return await serverGet(`/mentor/conversations/${id}`, data(conversationSchema));
  } catch (error) {
    if (error instanceof ServerApiError && (error.status === 404 || error.status === 422))
      return null;
    throw error;
  }
}

export function getMentorProfile(): Promise<MentorProfile> {
  return serverGet('/mentor/profile', data(mentorProfileSchema));
}

export function getMentorUsage(): Promise<MentorUsage> {
  return serverGet('/mentor/usage', data(mentorUsageSchema));
}
