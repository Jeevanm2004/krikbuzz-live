import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { api, ApiError } from '../lib/api';
import type { AuthUser, ChatMessage } from '../types';

interface ChatTabProps {
  matchId: string;
  messages: ChatMessage[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  user: AuthUser | null;
  onOpenAuth: () => void;
  onMessageSent: (msg: ChatMessage) => void;
}

const QUICK_CHEERS = ['Six! 🔥', 'What a ball!', 'COME ON!', 'Huge wicket!'];

export function ChatTab({
  matchId,
  messages,
  loading,
  error,
  onRetry,
  user,
  onOpenAuth,
  onMessageSent
}: ChatTabProps) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);
  const listEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    // Only auto-scroll if the user is already near the bottom (don't hijack reading history)
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distFromBottom > 140) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    listEndRef.current?.scrollIntoView({ behavior: prefersReduced ? 'auto' : 'smooth' });
  }, [messages.length]);

  const send = async () => {
    if (!user) {
      onOpenAuth();
      return;
    }
    const clean = text.trim();
    if (!clean) return;
    setSending(true);
    setSendError(null);
    try {
      const res = await api.sendChat(matchId, clean);
      onMessageSent(res.message);
      setText('');
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 401) {
          setSendError('Session expired (401): Please sign in again to chat.');
        } else if (err.status === 422) {
          setSendError(`Blocked by AI Moderation (422): ${err.message}`);
        } else if (err.status === 429) {
          setSendError(`Rate Limit (429): ${err.message}`);
        } else if (err.status === 503) {
          setSendError(`Moderation Unavailable (503): ${err.message}`);
        } else {
          setSendError(err.message);
        }
      } else {
        setSendError('Failed to send message. Check your connection.');
      }
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void send();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  };

  return (
    <div className="flex flex-col gap-gutter-md flex-1">
      <section className="bg-surface-container border border-outline rounded-md p-gutter-md flex flex-col gap-gutter-sm min-h-[340px] max-h-[520px]">
        <div className="flex items-center justify-between border-b border-outline pb-gutter-sm">
          <h2 className="font-headline text-title-md text-on-surface">Live Fan Chat</h2>
          <span className="font-mono text-mono-sm text-on-surface-variant">
            AI Moderated • 5 msgs / 10s
          </span>
        </div>

        {loading ? (
          <div className="flex-1 flex items-center justify-center" aria-busy="true">
            <span className="font-body text-body-sm text-on-surface-variant">Loading chat...</span>
          </div>
        ) : error ? (
          <div role="alert" className="p-gutter-md text-wicket-crimson flex items-center gap-2">
            <span>{error}</span>
            <button type="button" onClick={onRetry} className="underline text-pitch-emerald min-h-[44px] px-2">
              Retry
            </button>
          </div>
        ) : messages.length === 0 ? (
          <div className="flex-1 flex items-center justify-center text-center p-gutter-lg">
            <p className="font-body text-body-sm text-on-surface-variant">
              No fan messages yet. Start the stadium banter!
            </p>
          </div>
        ) : (
          <ul ref={listRef} className="flex-1 overflow-y-auto flex flex-col gap-gutter-sm pr-1" aria-label="Chat messages">
            {messages.map((m) => (
              <li
                key={m.id}
                className="bg-surface-container-high border border-outline rounded p-gutter-sm flex flex-col gap-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-body text-label-sm text-pitch-emerald flex items-center gap-1.5">
                    <span>{m.userName}</span>
                    {m.userRole === 'admin' && (
                      <span className="px-1 rounded bg-boundary-amber-container text-on-boundary-amber-container text-[10px] font-mono">
                        ADMIN
                      </span>
                    )}
                  </span>
                  <span className="font-mono text-[11px] text-on-surface-variant">
                    {new Date(m.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit'
                    })}
                  </span>
                </div>
                <p className="font-body text-body-md text-on-surface text-pretty break-words">
                  {m.text}
                </p>
              </li>
            ))}
            <div ref={listEndRef} />
          </ul>
        )}
      </section>

      {sendError && (
        <div
          role="alert"
          className="p-gutter-sm rounded bg-wicket-crimson-container text-on-wicket-crimson-container border border-wicket-crimson font-body text-body-sm"
        >
          {sendError}
        </div>
      )}

      {!user ? (
        <div className="card-elevated bg-surface-container border border-outline rounded-md p-gutter-md flex items-center justify-between gap-gutter-sm">
          <p className="font-body text-body-sm text-on-surface-variant">
            Sign in to join live moderated match chat.
          </p>
          <button
            type="button"
            onClick={onOpenAuth}
            className="btn-primary min-h-[44px] px-gutter-md rounded bg-pitch-emerald text-on-pitch-emerald font-body text-label-lg shrink-0"
          >
            Sign in
          </button>
        </div>
      ) : (
        <div className="sticky bottom-0 flex flex-col gap-gutter-xs pb-[max(0.5rem,env(safe-area-inset-bottom))] bg-surface pt-1">
          <div className="flex flex-wrap gap-gutter-xs" role="group" aria-label="Quick cheer messages">
            {QUICK_CHEERS.map((cheer) => (
              <button
                key={cheer}
                type="button"
                disabled={sending}
                onClick={() => setText(cheer)}
                className="btn-chip min-h-[44px] px-gutter-md rounded-full bg-surface-container border border-outline text-on-surface-variant font-body text-label-sm"
              >
                {cheer}
              </button>
            ))}
          </div>
          <form
            onSubmit={handleSubmit}
            className="card-elevated bg-surface-container border border-outline rounded-md p-gutter-sm flex items-center gap-gutter-sm"
          >
            <label htmlFor="chat-input" className="visually-hidden">
              Send a fan chat message
            </label>
            <input
              id="chat-input"
              type="text"
              maxLength={500}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Cheer for your team..."
              className="control-border min-h-[44px] flex-1 px-gutter-md py-gutter-sm rounded bg-surface-container-high border text-on-surface placeholder:text-on-surface-variant font-body text-base"
            />
            {text.length >= 350 && (
              <span
                className={`font-mono text-mono-sm tabular-nums ${text.length >= 450 ? 'text-boundary-amber' : 'text-on-surface-variant'}`}
              >
                {text.length}/500
              </span>
            )}
            <button
              type="submit"
              disabled={sending || !text.trim()}
              className="btn-primary inline-flex items-center justify-center min-h-[44px] px-gutter-md rounded bg-pitch-emerald text-on-pitch-emerald font-body text-label-lg font-semibold shrink-0 disabled:opacity-50"
            >
              {sending ? 'Sending...' : 'Send'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
