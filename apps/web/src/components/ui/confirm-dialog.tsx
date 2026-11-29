'use client';

import { useEffect, useId, useRef } from 'react';
import { Button } from './button';

/** A modal confirmation built on the native <dialog> (focus trap and Esc come for free). */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  busy = false,
  error,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  description: React.ReactNode;
  confirmLabel: string;
  busy?: boolean;
  error?: string | null;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onClose={onClose}
      onCancel={(event) => {
        if (busy) event.preventDefault();
      }}
      className="m-auto w-[min(440px,calc(100vw-32px))] rounded-lg border border-subtle bg-surface p-0 text-fg shadow-xl backdrop:bg-black/40"
    >
      <div className="flex flex-col gap-3 p-6">
        <h2 id={titleId} className="text-h3 font-semibold">
          {title}
        </h2>
        <div id={descriptionId} className="text-support text-fg-muted">
          {description}
        </div>
        {error ? (
          <p
            role="alert"
            className="rounded-md bg-danger-subtle px-3 py-2 text-support text-danger-text"
          >
            {error}
          </p>
        ) : null}
        <div className="mt-3 flex justify-end gap-3">
          <Button variant="secondary" size="sm" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            size="sm"
            className="bg-danger text-surface hover:bg-danger/90 disabled:bg-danger/50"
            loading={busy}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
