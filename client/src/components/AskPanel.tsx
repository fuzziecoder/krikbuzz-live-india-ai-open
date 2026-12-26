import { useEffect, useRef, useState, type FormEvent } from 'react';
import { askMatch, fetchAskHistory } from '../api/client';
import {
  cancelSpeech,
  getSpeechRecognitionCtor,
  isSpeechSynthesisSupported,
  speakAnswer,
  startVoiceRecognition,
  type ActiveVoiceSession,
  type VoiceWindowLike,
} from '../utils/voiceAsk';
import { Badge } from './Badge';
import { MicIcon } from './Icons';

const REFUSAL_TEXT = "I don't have enough verified match data to answer that question.";
const READ_ALOUD_KEY = 'krikbuzz_ask_read_aloud';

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

function getVoiceWindow(): VoiceWindowLike | undefined {
  return typeof window !== 'undefined' ? (window as unknown as VoiceWindowLike) : undefined;
}

export function AskPanel({ matchId, token }: AskPanelProps) {
  const [question, setQuestion] = useState('');
  const [thread, setThread] = useState<AskEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [listening, setListening] = useState(false);
  const [micBlocked, setMicBlocked] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [readAloud, setReadAloud] = useState<boolean>(() => {
    try {
      return localStorage.getItem(READ_ALOUD_KEY) === '1';
    } catch {
      return false;
    }
  });

  const voiceSessionRef = useRef<ActiveVoiceSession | null>(null);
  const readAloudRef = useRef(readAloud);
  readAloudRef.current = readAloud;

  const voiceWin = getVoiceWindow();
  const voiceSupported = getSpeechRecognitionCtor(voiceWin) !== null;
  const ttsSupported = isSpeechSynthesisSupported(voiceWin);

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

  useEffect(() => {
    return () => {
      voiceSessionRef.current?.stop();
      cancelSpeech(getVoiceWindow());
    };
  }, []);

  function toggleReadAloud() {
    setReadAloud((prev) => {
      const next = !prev;
      if (!next) {
        cancelSpeech(getVoiceWindow());
      }
      try {
        localStorage.setItem(READ_ALOUD_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }

  async function submitQuestion(q: string) {
    const trimmed = q.trim();
    if (!trimmed || loading) return;
    cancelSpeech(getVoiceWindow());
    setQuestion('');
    setError(null);
    setLoading(true);
    try {
      const res = await askMatch(matchId, trimmed, token);
      setThread((prev) => [
        ...prev,
        { id: Date.now(), question: trimmed, answer: res.answer, source: res.source },
      ]);
      if (readAloudRef.current) {
        speakAnswer(getVoiceWindow(), res.answer, REFUSAL_TEXT);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not ask the match');
    } finally {
      setLoading(false);
    }
  }

  function handleVoiceClick() {
    if (!voiceSupported || micBlocked || loading) return;

    if (listening) {
      voiceSessionRef.current?.stop();
      voiceSessionRef.current = null;
      setListening(false);
      return;
    }

    cancelSpeech(getVoiceWindow());
    setVoiceError(null);
    setListening(true);

    const session = startVoiceRecognition(getVoiceWindow(), {
      onTranscript: (text) => {
        setQuestion(text);
      },
      onComplete: (finalTranscript) => {
        void submitQuestion(finalTranscript);
      },
      onError: (kind) => {
        if (kind === 'blocked') {
          setMicBlocked(true);
          setVoiceError('Microphone blocked');
        } else {
          setVoiceError('Could not capture voice');
        }
      },
      onEnd: () => {
        setListening(false);
        voiceSessionRef.current = null;
      },
    });

    if (!session) {
      setListening(false);
    } else {
      voiceSessionRef.current = session;
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void submitQuestion(question);
  }

  return (
    <section
      aria-label="Ask the match"
      className="rounded-[28px] bg-[#232120] p-4 ring-1 ring-white/[0.06]"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-xs font-extrabold uppercase tracking-wider text-white/90">
            Ask the Match
          </h2>
          <p className="mt-1 text-xs text-white/60">
            Answers strictly from current-innings match data.
          </p>
        </div>

        {ttsSupported && (
          <button
            type="button"
            role="switch"
            aria-checked={readAloud}
            onClick={toggleReadAloud}
            className={`btn-press shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold ring-1 transition ${
              readAloud
                ? 'bg-[#F2F25A] text-[#121110] ring-[#F2F25A]'
                : 'bg-[#1a1816] text-white/70 ring-white/10 hover:text-white'
            }`}
          >
            Read aloud: {readAloud ? 'On' : 'Off'}
          </button>
        )}
      </div>

      <div className="mt-2.5 flex flex-wrap gap-1.5" role="group" aria-label="Question suggestions">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => void submitQuestion(s)}
            className="rounded-full bg-[#1a1816] px-3 py-1 text-[11px] font-semibold text-white/85 ring-1 ring-white/10 hover:bg-[#F2F25A]/15 hover:text-[#F2F25A]"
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
                  <div className="max-w-[85%] rounded-2xl bg-[#F2F25A] px-3 py-2 font-semibold text-[#121110]">
                    {item.question}
                  </div>
                </div>
                <div className="flex justify-start">
                  <div className="max-w-[90%] space-y-1.5 rounded-2xl bg-[#1a1816] px-3 py-2 text-white/95 ring-1 ring-white/10">
                    <p className="leading-relaxed">{item.answer}</p>
                    <div className="flex items-center justify-between gap-2 text-[10px] text-white/55">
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
          className="mt-3 inline-flex items-center gap-1 rounded-2xl bg-[#1a1816] px-3 py-2 text-xs text-white/80 ring-1 ring-white/10"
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

      {(!voiceSupported || micBlocked || voiceError) && (
        <p className="mt-2 text-[11px] text-white/60" role="status">
          {!voiceSupported
            ? "Voice isn't supported in this browser"
            : micBlocked
              ? 'Microphone blocked'
              : voiceError}
        </p>
      )}

      <form onSubmit={handleSubmit} className="mt-3 flex items-center gap-2">
        <label htmlFor="ask-input" className="sr-only">
          Ask a question about the match
        </label>
        <input
          id="ask-input"
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder={listening ? 'Listening…' : 'Ask about bowler, score, top scorer…'}
          className="min-w-0 flex-1 rounded-2xl bg-[#1a1816] px-3.5 py-2 text-sm text-white placeholder-white/40 ring-1 ring-white/10"
        />
        {voiceSupported && (
          <button
            type="button"
            aria-label="Ask by voice"
            aria-pressed={listening}
            disabled={micBlocked || loading}
            onClick={handleVoiceClick}
            className={`btn-press inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full ring-1 transition disabled:opacity-40 ${
              listening
                ? 'bg-[#F2F25A] text-[#121110] ring-[#F2F25A] motion-safe:animate-pulse'
                : 'bg-[#1a1816] text-white/85 ring-white/10 hover:text-white'
            }`}
          >
            <MicIcon className="h-4 w-4" />
          </button>
        )}
        <button
          type="submit"
          disabled={loading}
          className="btn-press rounded-2xl bg-[#F2F25A] px-4 py-2 text-xs font-black text-[#121110] hover:bg-[#ECEB4A] disabled:opacity-50"
        >
          Ask
        </button>
      </form>
    </section>
  );
}
