import type { Metadata } from 'next';
import { getMentorProfile } from '@/lib/mentor';
import { MentorSettingsForm } from './mentor-settings-form';

export const metadata: Metadata = { title: 'Mentor settings' };

export default async function MentorSettingsPage() {
  const profile = await getMentorProfile();
  return <MentorSettingsForm profile={profile} />;
}
