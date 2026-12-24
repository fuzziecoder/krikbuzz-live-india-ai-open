import { useState, type FormEvent } from 'react';
import type { AuthUser, WsServerMessage } from '../../../server/src/shared/types';
import { askMatch, postChatMessage } from '../api/client';

type ChatItem = Extract<WsServerMessage, { type: 'chat' }>;

interface ChatAndAskPanelProps {
  matchId: string;
  token: string | null;
  user: AuthUser | null;
  chatMessages: ChatItem[];
}

const SUGGESTIONS = [
  'Who is the top scorer?',
  'What is the current score?',
  'What is the run rate?',
  'How many boundaries?',
  'Who will win?',
] as const;

export function ChatAndAskPanel({
  matchId,
  token,
  user,
  chatMessages,
}: ChatAndAskPanelProps) {
  const [question, setQuestion] = useState('');
  const [askAnswer, setAskAnswer] = useState<string | null>(null);
  const [askLoading, setAskLoading] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);

  const [chatText, setChatText] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  async function submitAsk(q: string) {
    const trimmed = q.trim();
    if (!trimmed) return;
    setQuestion(trimmed);
    setAskError(null);
    setAskLoading(true);
    try {
      const answer = await askMatch(matchId, trimmed);
      setAskAnswer(answer);
    } catch (err) {
      setAskError(err instanceof Error ? err.message : 'Could not ask the match');
    } finally {
      setAskLoading(false);
    }
  }

  function handleAskSubmit(e: FormEvent) {
    e.preventDefault();
    void submitAsk(question);
  }

  async function handleChatSubmit(e: FormEvent) {
    e.preventDefault();
    if (!token || !user) {
      setChatError('Sign in above to join the fan chat.');
      return;
    }
    const trimmed = chatText.trim();
    if (!trimmed) return;
    setChatError(null);
    setChatSending(true);
    try {
      await postChatMessage(matchId, token, trimmed);
      setChatText('');
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Message failed');
    } finally {
      setChatSending(false);
    }
  }

  return (
    <div className="space-y-4">
      <section
        aria-label="Ask the match"
        className="rounded-3xl bg-slate-900/60 p-4 ring-1 ring-white/10"
      >
        <h2 className="text-sm font-bold uppercase tracking-wider text-slate-200">
          Ask the Match
        </h2>
        <p className="mt-1 text-xs text-slate-400">
          Grounded strictly in verified current-innings data.
        </p>

        <div className="mt-2.5 flex flex-wrap gap-1.5" role="group" aria-label="Question suggestions">
          {SUGGESTIONS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => void submitAsk(s)}
              className="rounded-full bg-slate-800/90 px-3 py-1 text-xs font-medium text-slate-200 ring-1 ring-white/10 hover:bg-emerald-500/20 hover:text-emerald-200"
            >
              {s}
            </button>
          ))}
        </div>

        <form onSubmit={handleAskSubmit} className="mt-3 flex gap-2">
          <label htmlFor="ask-input" className="sr-only">
            Ask a question about the match
          </label>
          <input
            id="ask-input"
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask about score, top scorer, run rate…"
            className="min-w-0 flex-1 rounded-2xl bg-slate-950 px-3.5 py-2 text-sm text-white placeholder-slate-500 ring-1 ring-white/10"
          />
          <button
            type="submit"
            disabled={askLoading}
            className="rounded-2xl bg-emerald-500 px-4 py-2 text-sm font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            {askLoading ? 'Asking…' : 'Ask'}
          </button>
        </form>

        {askError && (
          <p role="alert" className="mt-2 text-xs text-rose-300">
            {askError}
          </p>
        )}
        {askAnswer && (
          <div className="mt-3 rounded-2xl bg-slate-950/80 p-3 text-xs leading-relaxed text-slate-100 ring-1 ring-emerald-400/25">
            {askAnswer}
          </div>
        )}
      </section>

      <section
        aria-label="Live fan chat"
        className="rounded-3xl bg-slate-900/60 p-4 ring-1 ring-white/10"
      >
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-200">
            Fan Chat
          </h2>
          <span className="text-[11px] text-slate-400">Moderated • 5 msgs / 10s</span>
        </div>

        {chatMessages.length === 0 ? (
          <p className="rounded-2xl bg-slate-950/50 p-3 text-center text-xs text-slate-400">
            No chat messages yet. Say hello!
          </p>
        ) : (
          <ul className="max-h-56 space-y-2 overflow-y-auto pr-1">
            {chatMessages.map((m) => (
              <li
                key={m.id}
                className="rounded-2xl bg-slate-950/70 px-3 py-2 text-xs ring-1 ring-white/5"
              >
                <span className="font-semibold text-emerald-300">{m.userName}: </span>
                <span className="text-slate-200">{m.text}</span>
              </li>
            ))}
          </ul>
        )}

        <form onSubmit={(e) => void handleChatSubmit(e)} className="mt-3 flex gap-2">
          <label htmlFor="chat-input" className="sr-only">
            Fan chat message
          </label>
          <input
            id="chat-input"
            type="text"
            maxLength={280}
            value={chatText}
            onChange={(e) => setChatText(e.target.value)}
            placeholder={user ? 'Cheer on your team…' : 'Sign in to chat…'}
            className="min-w-0 flex-1 rounded-2xl bg-slate-950 px-3.5 py-2 text-sm text-white placeholder-slate-500 ring-1 ring-white/10"
          />
          <button
            type="submit"
            disabled={chatSending}
            className="rounded-2xl bg-indigo-500 px-4 py-2 text-sm font-bold text-white hover:bg-indigo-400 disabled:opacity-50"
          >
            Send
          </button>
        </form>
        {chatError && (
          <p role="alert" className="mt-2 text-xs text-rose-300">
            {chatError}
          </p>
        )}
      </section>
    </div>
  );
}
