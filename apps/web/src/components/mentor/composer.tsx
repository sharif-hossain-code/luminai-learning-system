'use client';

import { SendHorizontal } from 'lucide-react';
import { useId, type FormEvent, type KeyboardEvent } from 'react';
import { MENTOR_MESSAGE_MAX } from '@luminai/contracts';
import { cn } from '@/lib/cn';

/** The message box: Enter sends, Shift+Enter adds a line. */
export function Composer({
  value,
  onChange,
  onSend,
  disabled,
  busy,
  placeholder,
  compact = false,
  inputRef,
}: {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  disabled: boolean;
  busy: boolean;
  placeholder: string;
  compact?: boolean;
  inputRef?: React.Ref<HTMLTextAreaElement>;
}) {
  const id = useId();
  const canSend = !disabled && !busy && value.trim().length > 0;
  function submit(event: FormEvent) {
    event.preventDefault();
    if (canSend) onSend();
  }
  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (canSend) onSend();
    }
  }
  return (
    <form
      onSubmit={submit}
      className={cn(
        'flex items-end gap-2 border border-input bg-surface focus-within:border-secondary focus-within:ring-3 focus-within:ring-secondary/20',
        compact ? 'rounded-[12px] py-1 pr-1 pl-3' : 'rounded-[16px] py-2 pr-2 pl-4',
        disabled && 'opacity-60',
      )}
    >
      <label htmlFor={id} className="sr-only">
        Message the mentor
      </label>
      <textarea
        id={id}
        ref={inputRef}
        rows={compact ? 1 : 2}
        value={value}
        maxLength={MENTOR_MESSAGE_MAX}
        disabled={disabled}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
        className={cn(
          'max-h-48 min-w-0 flex-1 resize-none bg-transparent py-2 text-fg outline-none placeholder:text-placeholder disabled:cursor-not-allowed',
          compact ? 'text-support' : 'text-[1rem] leading-6',
        )}
      />
      <button
        type="submit"
        aria-label="Send"
        disabled={!canSend}
        className={cn(
          'flex shrink-0 items-center justify-center rounded-[12px] bg-secondary text-white transition-opacity disabled:cursor-not-allowed disabled:opacity-50 dark:text-canvas',
          compact ? 'size-10' : 'size-11',
        )}
      >
        <SendHorizontal aria-hidden className="size-5" />
      </button>
    </form>
  );
}

export function SuggestionChips({
  suggestions,
  onPick,
  disabled,
  tinted = false,
}: {
  suggestions: string[];
  onPick: (text: string) => void;
  disabled?: boolean;
  tinted?: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {suggestions.map((text) => (
        <button
          key={text}
          type="button"
          disabled={disabled}
          onClick={() => onPick(text)}
          className={cn(
            'inline-flex h-[34px] items-center rounded-full border border-secondary/30 px-3.5 text-support font-medium text-secondary-strong hover:bg-secondary-subtle disabled:opacity-50',
            tinted ? 'bg-secondary-subtle' : 'bg-surface',
          )}
        >
          {text}
        </button>
      ))}
    </div>
  );
}
