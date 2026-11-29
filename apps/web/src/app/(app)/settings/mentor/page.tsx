import type { Metadata } from 'next';
import { Suspense } from 'react';
import { getMentorProfile } from '@/lib/mentor';
import { MentorSettingsForm } from './mentor-settings-form';

export const metadata: Metadata = { title: 'Mentor settings' };

async function MentorSettings() {
  const profile = await getMentorProfile();
  return <MentorSettingsForm profile={profile} />;
}

export default function MentorSettingsPage() {
  return (
    <Suspense
      fallback={
        <div role="status" className="h-[480px] animate-pulse rounded-lg bg-subtle">
          <span className="sr-only">Loading mentor settings…</span>
        </div>
      }
    >
      <MentorSettings />
    </Suspense>
  );
}
