export interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

export interface SpeechRecognitionResultLike {
  isFinal?: boolean;
  0: SpeechRecognitionAlternativeLike;
}

export interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

export interface SpeechRecognitionErrorEventLike {
  error: string;
}

export interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

export type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

export interface VoiceWindowLike {
  SpeechRecognition?: SpeechRecognitionCtor;
  webkitSpeechRecognition?: SpeechRecognitionCtor;
  speechSynthesis?: {
    speak: (utterance: unknown) => void;
    cancel: () => void;
  };
  SpeechSynthesisUtterance?: new (text: string) => unknown;
}

export function getSpeechRecognitionCtor(
  win: VoiceWindowLike | undefined,
): SpeechRecognitionCtor | null {
  if (!win) return null;
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function isSpeechSynthesisSupported(win: VoiceWindowLike | undefined): boolean {
  return Boolean(win?.speechSynthesis && win?.SpeechSynthesisUtterance);
}

export interface VoiceSessionCallbacks {
  onTranscript: (text: string) => void;
  onComplete: (finalTranscript: string) => void;
  onError: (kind: 'blocked' | 'error') => void;
  onEnd: () => void;
}

export interface ActiveVoiceSession {
  stop: () => void;
}

export function startVoiceRecognition(
  win: VoiceWindowLike | undefined,
  callbacks: VoiceSessionCallbacks,
): ActiveVoiceSession | null {
  const Ctor = getSpeechRecognitionCtor(win);
  if (!Ctor) return null;

  let latestTranscript = '';
  let hadBlockingError = false;

  try {
    const recognition = new Ctor();
    recognition.lang = 'en-IN';
    recognition.interimResults = true;
    recognition.continuous = false;

    recognition.onresult = (event) => {
      let combined = '';
      for (let i = 0; i < event.results.length; i += 1) {
        const result = event.results[i];
        const part = result?.[0]?.transcript ?? '';
        combined += part;
      }
      latestTranscript = combined.trim();
      callbacks.onTranscript(latestTranscript);
    };

    recognition.onerror = (event) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        hadBlockingError = true;
        callbacks.onError('blocked');
      } else if (event.error !== 'aborted' && event.error !== 'no-speech') {
        callbacks.onError('error');
      }
    };

    recognition.onend = () => {
      callbacks.onEnd();
      if (!hadBlockingError && latestTranscript.trim().length > 0) {
        callbacks.onComplete(latestTranscript.trim());
      }
    };

    recognition.start();

    return {
      stop: () => {
        try {
          recognition.stop();
        } catch {
          // Ignore stop errors if already ended
        }
      },
    };
  } catch {
    callbacks.onError('error');
    callbacks.onEnd();
    return null;
  }
}

export function cancelSpeech(win: VoiceWindowLike | undefined): void {
  try {
    win?.speechSynthesis?.cancel();
  } catch {
    // Never throw from speechSynthesis
  }
}

export function speakAnswer(
  win: VoiceWindowLike | undefined,
  answer: string,
  refusalText: string,
): boolean {
  const trimmed = answer.trim();
  if (!trimmed || trimmed === refusalText) return false;
  if (!win?.speechSynthesis || !win?.SpeechSynthesisUtterance) return false;

  try {
    win.speechSynthesis.cancel();
    const utterance = new win.SpeechSynthesisUtterance(trimmed);
    win.speechSynthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
}
