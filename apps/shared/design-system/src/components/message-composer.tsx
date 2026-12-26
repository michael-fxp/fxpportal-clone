"use client";
import { useEffect, useRef } from "react";
import type { FormEvent, ReactNode } from "react";
import { Button } from "./button";
import { TextareaField } from "./field";
import { Icon } from "./icons";
import { cx } from "./utils";

const INLINE_MAX_HEIGHT = 140;
/** The player composer grows with the lines of the text, so a prefilled message can be read before it is sent (issue #794); past this it scrolls. */
const PLAYER_MAX_ROWS = 7;
const counterThreshold = (maxLength: number) => Math.max(1, maxLength - Math.min(200, Math.ceil(maxLength * 0.15)));

/**
 * Reply composer for direct threads and groups.
 * - `variant="default"` (player screens): bordered textarea, always-visible counter and Send button; Ctrl/Cmd+Enter sends.
 * - `variant="chat"` (staff chat pane): compact single-row rounded bar with an auto-growing textarea and an inline paper-plane send button;
 *   Enter sends, Shift+Enter inserts a newline, and the character counter shows only when near or over the limit.
 * - Issue #563, `variant="player"` (the player's dark-and-gold screens): two columns, the textarea and a flush square gold send button (paper plane, named `sendLabel`),
 *   with the counter always shown in mono under them on the right. Input stops at `maxLength`; Ctrl/Cmd+Enter sends.
 */
export function MessageComposer({ value, onChange, onSend, maxLength = 2000, sending = false, disabled = false, error, label = "Message", placeholder = "Write a message", sendLabel = "Send", variant = "default", className }: {
  value: string; onChange: (value: string) => void; onSend: () => void; maxLength?: number; sending?: boolean; disabled?: boolean; error?: ReactNode; label?: string; placeholder?: string; sendLabel?: string;
  variant?: "default" | "chat" | "player"; className?: string;
}) {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const blank = !value.trim();
  const overLimit = maxLength > 0 && value.length > maxLength;
  const showCounter = maxLength > 0 && value.length >= counterThreshold(maxLength);

  useEffect(() => {
    const element = inputRef.current;
    if (!element || variant !== "chat") return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, INLINE_MAX_HEIGHT)}px`;
    element.style.overflowY = element.scrollHeight > INLINE_MAX_HEIGHT ? "auto" : "hidden";
  }, [value, variant]);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!blank && !sending && !disabled && !overLimit) onSend();
  }

  if (variant === "chat") {
    return (
      <form className={cx("ds-message-composer ds-message-composer--chat", className)} onSubmit={submit}>
        <div className="ds-message-composer__bar" data-invalid={error || overLimit ? true : undefined}>
          <textarea
            ref={inputRef}
            className="ds-message-composer__input"
            aria-label={label}
            placeholder={placeholder}
            value={value}
            maxLength={maxLength}
            rows={1}
            disabled={disabled}
            aria-invalid={!!error || overLimit || undefined}
            onChange={event => onChange(event.target.value)}
            onKeyDown={event => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) submit(event);
            }}
          />
          <button
            type="submit"
            className="ds-message-composer__send"
            aria-label={sendLabel}
            disabled={blank || sending || disabled || overLimit}
            aria-busy={sending || undefined}
          >
            <Icon name="paper-plane" size={18} />
          </button>
        </div>
        {(error || showCounter) && (
          <div className="ds-message-composer__foot">
            {error ? <p className="ds-message-composer__error" role="alert">{error}</p> : <span />}
            {showCounter && <span className={cx("ds-message-composer__counter", overLimit && "is-over")}>{value.length}/{maxLength}</span>}
          </div>
        )}
      </form>
    );
  }

  if (variant === "player") {
    return (
      <form className={cx("ds-message-composer ds-message-composer--player", className)} onSubmit={submit}>
        <div className="ds-message-composer__row" data-invalid={error || overLimit ? true : undefined}>
          <textarea
            className="ds-message-composer__input"
            aria-label={label}
            placeholder={placeholder}
            value={value}
            maxLength={maxLength > 0 ? maxLength : undefined}
            rows={Math.min(PLAYER_MAX_ROWS, Math.max(2, value.split("\n").length))}
            disabled={disabled}
            aria-invalid={!!error || overLimit || undefined}
            onChange={event => onChange(event.target.value)}
            onKeyDown={event => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) submit(event); }}
          />
          <button type="submit" className="ds-message-composer__send" aria-label={sendLabel} disabled={blank || sending || disabled || overLimit} aria-busy={sending || undefined}>
            <Icon name="paper-plane" size={20} weight="fill" />
          </button>
        </div>
        <div className="ds-message-composer__foot">
          {error ? <p className="ds-message-composer__error" role="alert">{error}</p> : <span />}
          {maxLength > 0 && <span className={cx("ds-message-composer__counter", overLimit && "is-over")}>{value.length}/{maxLength}</span>}
        </div>
      </form>
    );
  }

  return (
    <form className={cx("ds-message-composer", className)} onSubmit={submit}>
      <TextareaField bare aria-label={label} placeholder={placeholder} value={value} maxLength={maxLength} rows={3} disabled={disabled} invalid={!!error}
        onChange={event => onChange(event.target.value)} onKeyDown={event => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) submit(event); }} />
      {error && <p className="ds-message-composer__error" role="alert">{error}</p>}
      <div className="ds-message-composer__actions">
        <Button type="submit" icon="paper-plane" loading={sending} disabled={blank || disabled}>{sendLabel}</Button>
      </div>
    </form>
  );
}
