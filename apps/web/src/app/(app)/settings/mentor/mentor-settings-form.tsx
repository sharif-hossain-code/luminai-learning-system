'use client';

import {
  MENTOR_NAME_MAX,
  updateMentorProfileRequestSchema,
  type MentorLearningStyle,
  type MentorProfile,
} from '@luminai/contracts';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { SettingsSection } from '@/components/app/settings-tabs';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { TextField } from '@/components/ui/field';
import { ApiError, apiFetch } from '@/lib/api-client';
import { cn } from '@/lib/cn';

const STYLES: { value: MentorLearningStyle; label: string; description: string }[] = [
  {
    value: 'BALANCED',
    label: 'Balanced',
    description: 'A short explanation, an example and a next step.',
  },
  {
    value: 'STEP_BY_STEP',
    label: 'Step by step',
    description: 'Breaks things into small numbered steps and checks you’re following.',
  },
  {
    value: 'EXAMPLES_FIRST',
    label: 'Examples first',
    description: 'Starts with a real example, then explains the idea behind it.',
  },
  {
    value: 'BRIEF',
    label: 'Brief',
    description: 'Short, direct answers. Ask for more when you want it.',
  },
];

type Status = { tone: 'success' | 'danger'; message: string } | null;

/** Settings → Mentor (MentorStates.dc.html, 7). */
export function MentorSettingsForm({ profile }: { profile: MentorProfile }) {
  const router = useRouter();
  const [name, setName] = useState(profile.displayName);
  const [style, setStyle] = useState<MentorLearningStyle>(profile.learningStyle);
  const [nameError, setNameError] = useState<string | undefined>();
  const [status, setStatus] = useState<Status>(null);
  const [saving, setSaving] = useState(false);
  const [count, setCount] = useState(profile.conversationCount);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteStatus, setDeleteStatus] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = updateMentorProfileRequestSchema.safeParse({
      displayName: name,
      learningStyle: style,
    });
    if (!parsed.success) {
      setNameError(parsed.error.issues[0]?.message ?? 'Check the name.');
      return;
    }
    setNameError(undefined);
    setSaving(true);
    setStatus(null);
    try {
      const updated = await apiFetch<MentorProfile>('/mentor/profile', {
        method: 'PATCH',
        body: parsed.data,
      });
      setName(updated.displayName);
      setStyle(updated.learningStyle);
      setStatus({
        tone: 'success',
        message: 'Saved. Your mentor will use these from the next reply.',
      });
      router.refresh();
    } catch (caught) {
      setStatus({
        tone: 'danger',
        message: caught instanceof ApiError ? caught.message : 'Could not save. Please try again.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function deleteAll() {
    setDeleting(true);
    setDeleteError(null);
    try {
      await apiFetch('/mentor/conversations', { method: 'DELETE' });
      setCount(0);
      setConfirming(false);
      setDeleteStatus('All your mentor conversations were deleted.');
    } catch (caught) {
      setDeleteError(
        caught instanceof ApiError ? caught.message : 'Could not delete. Please try again.',
      );
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="overflow-hidden rounded-xl border border-subtle bg-surface">
      <form noValidate onSubmit={onSubmit}>
        <SettingsSection
          title="Your mentor"
          description="Choose how your mentor talks to you. It also uses your learning goals and levels from Profile."
        >
          <div className="flex flex-col gap-6">
            <TextField
              label="Mentor name"
              size="md"
              className="max-w-[360px]"
              value={name}
              maxLength={MENTOR_NAME_MAX}
              onChange={(event) => setName(event.target.value)}
              error={nameError}
              hint={`Shown above replies. Up to ${MENTOR_NAME_MAX} characters.`}
            />
            <fieldset className="flex flex-col gap-2.5">
              <legend className="mb-2 text-support font-medium">Teaching style</legend>
              {STYLES.map((option) => {
                const selected = option.value === style;
                return (
                  <label
                    key={option.value}
                    className={cn(
                      'flex cursor-pointer items-start gap-3 rounded-md border px-4 py-3 transition-colors',
                      selected
                        ? 'border-secondary bg-secondary-subtle/60'
                        : 'border-default hover:bg-hover',
                    )}
                  >
                    <input
                      type="radio"
                      name="learningStyle"
                      value={option.value}
                      checked={selected}
                      onChange={() => setStyle(option.value)}
                      className="mt-1 size-4 accent-secondary"
                    />
                    <span>
                      <span className="block font-semibold">{option.label}</span>
                      <span className="block text-support text-fg-muted">{option.description}</span>
                    </span>
                  </label>
                );
              })}
            </fieldset>
          </div>
        </SettingsSection>
        <div className="flex flex-wrap items-center justify-end gap-3 border-b border-subtle bg-surface-raised px-6 py-5 sm:px-7">
          {status ? (
            <Alert tone={status.tone} className="mr-auto py-2">
              {status.message}
            </Alert>
          ) : null}
          <Button type="submit" loading={saving}>
            Save changes
          </Button>
        </div>
      </form>

      <SettingsSection
        title="Your conversations"
        tone="danger"
        description="Only you can read your mentor conversations. Staff can’t open them."
      >
        <div className="flex flex-col items-start gap-3">
          <p className="text-fg-muted">
            {count === 0
              ? 'You have no conversations.'
              : `You have ${count} ${count === 1 ? 'conversation' : 'conversations'}.`}
          </p>
          {deleteStatus ? <Alert tone="success">{deleteStatus}</Alert> : null}
          <Button
            variant="danger"
            disabled={count === 0}
            onClick={() => {
              setDeleteError(null);
              setConfirming(true);
            }}
          >
            Delete all conversations
          </Button>
        </div>
      </SettingsSection>

      <ConfirmDialog
        open={confirming}
        title="Delete all conversations?"
        description={`All ${count} ${count === 1 ? 'conversation' : 'conversations'} and their messages will be deleted for good. This doesn’t change your course progress or your daily message allowance.`}
        confirmLabel="Delete all"
        busy={deleting}
        error={deleteError}
        onConfirm={() => void deleteAll()}
        onClose={() => {
          if (!deleting) setConfirming(false);
        }}
      />
    </div>
  );
}
