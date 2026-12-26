import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { AuthUser, WsServerMessage } from '../../../server/src/shared/types';
import { ApiError, fetchChatHistory, postChatMessage } from '../api/client';
import { Skeleton } from './Skeleton';

type ChatItem = Extract<WsServerMessage, { type: 'chat' }>;

interface ChatProps {
  matchId: string;
  token: string | null;
  user: AuthUser | null;
  messages: ChatItem[];
  onHydrateHistory?: (history: ChatItem[]) => void;
  onRequireAuth: () => void;
  onUnauthorized?: () => void;
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function Chat({
  matchId,
  token,
  user,
  messages,
  onHydrateHistory,
  onRequireAuth,
  onUnauthorized,
}: ChatProps) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const history = await fetchChatHistory(matchId, 50);
      onHydrateHistory?.(history);
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : 'Failed to load chat history');
    } finally {
      setHistoryLoading(false);
    }
  }, [matchId, onHydrateHistory]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages.length, historyLoading]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!token || !user) {
      onRequireAuth();
      return;
    }
    const trimmed = text.trim();
    if (!trimmed) return;
    setError(null);
    setSending(true);
    try {
      await postChatMessage(matchId, token, trimmed);
      setText('');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onUnauthorized?.();
        return;
      }
      if (err instanceof ApiError && err.status === 422) {
        setError('Message blocked by moderation');
      } else if (err instanceof ApiError && err.status === 429) {
        const retryMatch = err.message.match(/(\d+)/);
        const seconds = retryMatch ? retryMatch[1] : '10';
        setError(`Slow down, try again in ${seconds}s`);
      } else {
        setError(err instanceof Error ? err.message : 'Message failed');
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <section
      aria-label="Live fan chat"
      className="rounded-3xl bg-[#0b101b] p-4 ring-1 ring-white/10"
    >
      <div className="mb-2.5 flex items-center justify-between">
        <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-200">
          Fan Chat
        </h2>
        <span className="text-[11px] text-slate-400">5 msgs / 10s</span>
      </div>

      {historyLoading && messages.length === 0 ? (
        <div className="space-y-2" aria-busy="true">
          <Skeleton className="h-10 w-3/4" />
          <Skeleton className="h-10 w-2/3" />
        </div>
      ) : historyError && messages.length === 0 ? (
        <div className="rounded-2xl bg-rose-950/40 p-3 text-xs text-rose-200 ring-1 ring-rose-500/30">
          <p>{historyError}</p>
          <button
            type="button"
            onClick={() => void loadHistory()}
            className="mt-2 rounded-full bg-rose-500/25 px-3 py-1 text-[11px] font-bold hover:bg-rose-500/35"
          >
            Retry
          </button>
        </div>
      ) : messages.length === 0 ? (
        <p className="rounded-2xl bg-black/30 p-4 text-center text-xs text-slate-400">
          No chat messages yet. Start the conversation!
        </p>
      ) : (
        <ul ref={listRef} className="max-h-60 space-y-2 overflow-y-auto pr-1">
          {messages.map((m) => {
            const isOwn = user?.id === m.userId;
            return (
              <li
                key={m.id}
                className={`flex flex-col ${isOwn ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-3 py-2 text-xs ${
                    isOwn
                      ? 'bg-[#c4f53b]/20 text-white ring-1 ring-[#c4f53b]/40'
                      : 'bg-black/40 text-slate-200 ring-1 ring-white/10'
                  }`}
                >
                  <div className="mb-0.5 flex items-center justify-between gap-3 text-[10px] text-slate-400">
                    <span className="font-bold text-[#c4f53b]">{m.userName}</span>
                    <span className="tabular-nums">{formatTime(m.createdAt)}</span>
                  </div>
                  <p className="break-words">{m.text}</p>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {error && (
        <p
          role="alert"
          className="mt-2.5 rounded-xl bg-rose-950/60 px-3 py-2 text-xs font-medium text-rose-200 ring-1 ring-rose-500/40"
        >
          {error}
        </p>
      )}

      {!user ? (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-[14px] bg-[#1a1816] px-3.5 py-2.5 ring-1 ring-white/[0.06]">
          <span className="text-xs text-white/70">Sign in to predict and chat</span>
          <button
            type="button"
            onClick={onRequireAuth}
            className="rounded-full bg-[#F2F25A] px-3 py-1 text-[11px] font-bold text-[#121110]"
          >
            Sign in
          </button>
        </div>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} className="mt-3 space-y-1.5">
          <div className="flex gap-2">
            <label htmlFor="chat-input" className="sr-only">
              Fan chat message
            </label>
            <input
              id="chat-input"
              type="text"
              maxLength={280}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Cheer on your team…"
              className="min-w-0 flex-1 rounded-full bg-[#1a1816] px-4 py-2 text-sm text-white placeholder-white/40 ring-1 ring-white/10"
            />
            <button
              type="submit"
              disabled={sending}
              className="btn-press rounded-full bg-[#F2F25A] px-4 py-2 text-xs font-bold text-[#121110] hover:bg-[#ECEB4A] disabled:opacity-50"
            >
              Send
            </button>
          </div>
          <div className="flex items-center justify-between text-[10px] text-white/45 tabular-nums">
            <span>AI moderated</span>
            <span>{text.length}/280</span>
          </div>
        </form>
      )}
    </section>
  );
}
