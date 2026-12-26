import { describe, expect, it, vi } from 'vitest';
import {
  cancelSpeech,
  getSpeechRecognitionCtor,
  speakAnswer,
  startVoiceRecognition,
  type SpeechRecognitionLike,
  type VoiceWindowLike,
} from './voiceAsk';

describe('voiceAsk utilities', () => {
  it('configures en-IN, interimResults, single utterance, updates transcript, and auto-submits on end', () => {
    let instance: SpeechRecognitionLike | null = null;
    class FakeRecognition implements SpeechRecognitionLike {
      lang = '';
      interimResults = false;
      continuous = true;
      onresult: SpeechRecognitionLike['onresult'] = null;
      onerror: SpeechRecognitionLike['onerror'] = null;
      onend: SpeechRecognitionLike['onend'] = null;
      start = vi.fn();
      stop = vi.fn();
      constructor() {
        instance = this;
      }
    }

    const fakeWin: VoiceWindowLike = {
      webkitSpeechRecognition: FakeRecognition,
    };

    expect(getSpeechRecognitionCtor(fakeWin)).toBe(FakeRecognition);

    const onTranscript = vi.fn();
    const onComplete = vi.fn();
    const onError = vi.fn();
    const onEnd = vi.fn();

    const session = startVoiceRecognition(fakeWin, {
      onTranscript,
      onComplete,
      onError,
      onEnd,
    });

    expect(session).not.toBeNull();
    expect(instance).not.toBeNull();
    expect(instance!.lang).toBe('en-IN');
    expect(instance!.interimResults).toBe(true);
    expect(instance!.continuous).toBe(false);
    expect(instance!.start).toHaveBeenCalledTimes(1);

    instance!.onresult?.({
      results: [{ 0: { transcript: 'who is bowling' }, isFinal: true }],
    });
    expect(onTranscript).toHaveBeenCalledWith('who is bowling');

    instance!.onend?.();
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith('who is bowling');
    expect(onError).not.toHaveBeenCalled();
  });

  it('reports blocked on not-allowed permission error and does not submit', () => {
    let instance: SpeechRecognitionLike | null = null;
    class FakeRecognition implements SpeechRecognitionLike {
      lang = '';
      interimResults = false;
      continuous = false;
      onresult: SpeechRecognitionLike['onresult'] = null;
      onerror: SpeechRecognitionLike['onerror'] = null;
      onend: SpeechRecognitionLike['onend'] = null;
      start = vi.fn();
      stop = vi.fn();
      constructor() {
        instance = this;
      }
    }

    const onComplete = vi.fn();
    const onError = vi.fn();
    const onEnd = vi.fn();

    startVoiceRecognition(
      { SpeechRecognition: FakeRecognition },
      {
        onTranscript: vi.fn(),
        onComplete,
        onError,
        onEnd,
      },
    );

    instance!.onerror?.({ error: 'not-allowed' });
    instance!.onend?.();

    expect(onError).toHaveBeenCalledWith('blocked');
    expect(onComplete).not.toHaveBeenCalled();
  });

  it('speaks real answers, skips refusal text, and cancels prior speech', () => {
    const speak = vi.fn();
    const cancel = vi.fn();
    class FakeUtterance {
      text: string;
      constructor(text: string) {
        this.text = text;
      }
    }

    const fakeWin: VoiceWindowLike = {
      speechSynthesis: { speak, cancel },
      SpeechSynthesisUtterance: FakeUtterance,
    };

    const refusal = "I don't have enough verified match data to answer that question.";
    expect(speakAnswer(fakeWin, refusal, refusal)).toBe(false);
    expect(speak).not.toHaveBeenCalled();

    expect(speakAnswer(fakeWin, 'India are 142 for 3.', refusal)).toBe(true);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(speak).toHaveBeenCalledTimes(1);
    expect((speak.mock.calls[0][0] as FakeUtterance).text).toBe('India are 142 for 3.');

    cancelSpeech(fakeWin);
    expect(cancel).toHaveBeenCalledTimes(2);
  });
});
