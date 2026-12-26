import { useEffect, useState, type FormEvent } from 'react';
import { askMatch, fetchAskHistory } from '../api/client';
import { Badge } from './Badge';

const REFUSAL_TEXT = "I don't have enough verified match data to answer that question.";

interface AskEntry {
  id: number;
  question: string;
  answer: string;
  source?: 'llm' | 'template';
}

interface AskPanelProps {
  matchId: string;
  token?: string | null;
}

const SUGGESTIONS = [
  'Who is bowling?',
  'Who is the top scorer?',
  'What is the current score?',
  'What is the run rate?',
  'How many boundaries?',
  'Who will win?',
] as const;

export function AskPanel({ matchId, token }: AskPanelProps) {
  const [question, setQuestion] = useState('');
  const [thread, setThread] = useState<AskEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetchAskHistory(matchId, token)
      .then((items) => {
        if (!cancelled) {
          setThread(
            items.map((i) => ({
              id: i.id,
              question: i.question,
              answer: i.answer,
              source: i.source,
            })),
          );
        }
      })
      .catch(() => {
        // Ignore history fetch errors so user can still ask fresh questions
      });
    return () => {
      cancelled = true;
    };
  }, [matchId, token]);

  async function submitQuestion(q: string) {
    const trimmed = q.trim();
    if (!trimmed || loading) return;
    setQuestion('');
    setError(null);
    setLoading(true);
    try {
      const res = await askMatch(matchId, trimmed, token);
      setThread((prev) => [
        ...prev,
        { id: Date.now(), question: trimmed, answer: res.answer, source: res.source },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not ask the match');
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void submitQuestion(question);
  }

  return (
    <section
      aria-label="Ask the match"
      className="rounded-3xl bg-[#0b101b] p-4 ring-1 ring-white/10"
    >
      <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-200">
        Ask the Match
      </h2>
      <p className="mt-1 text-xs text-slate-400">
        Answers strictly from current-innings match data.
      </p>

      <div className="mt-2.5 flex flex-wrap gap-1.5" role="group" aria-label="Question suggestions">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => void submitQuestion(s)}
            className="rounded-full bg-white/[0.06] px-3 py-1 text-[11px] font-semibold text-slate-200 ring-1 ring-white/10 hover:bg-[#c4f53b]/20 hover:text-[#c4f53b]"
          >
            {s}
          </button>
        ))}
      </div>

      {thread.length > 0 && (
        <div className="mt-3 max-h-60 space-y-2.5 overflow-y-auto pr-1">
          {thread.map((item) => {
            const isRefusal = item.answer === REFUSAL_TEXT;
            return (
              <div key={item.id} className="space-y-1.5 text-xs">
                <div className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl bg-[#c4f53b] px-3 py-2 font-semibold text-[#05070b]">
                    {item.question}
                  </div>
                </div>
                <div className="flex justify-start">
                  <div className="max-w-[90%] space-y-1.5 rounded-2xl bg-black/50 px-3 py-2 text-slate-100 ring-1 ring-white/10">
                    <p className="leading-relaxed">{item.answer}</p>
                    <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400">
                      <span>
                        {isRefusal
                          ? 'Try one of the suggested questions'
                          : 'Verified from match data'}
                      </span>
                      {!isRefusal &&
                        (item.source === 'llm' ? (
                          <Badge variant="ai">AI</Badge>
                        ) : item.source === 'template' ? (
                          <Badge variant="auto">Auto</Badge>
                        ) : null)}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {loading && (
        <div
          aria-live="polite"
          className="mt-3 inline-flex items-center gap-1 rounded-2xl bg-black/40 px-3 py-2 text-xs text-slate-300 ring-1 ring-white/10"
        >
          <span>Checking match data</span>
          <span className="animate-pulse">…</span>
        </div>
      )}

      {error && (
        <p role="alert" className="mt-2 text-xs text-rose-300">
          {error}
        </p>
      )}

      <form onSubmit={handleSubmit} className="mt-3 flex gap-2">
        <label htmlFor="ask-input" className="sr-only">
          Ask a question about the match
        </label>
        <input
          id="ask-input"
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about bowler, score, top scorer…"
          className="min-w-0 flex-1 rounded-2xl bg-black/50 px-3.5 py-2 text-sm text-white placeholder-slate-500 ring-1 ring-white/10"
        />
        <button
          type="submit"
          disabled={loading}
          className="rounded-2xl bg-[#c4f53b] px-4 py-2 text-xs font-black text-[#05070b] hover:bg-[#d5ff5c] disabled:opacity-50"
        >
          Ask
        </button>
      </form>
    </section>
  );
}
