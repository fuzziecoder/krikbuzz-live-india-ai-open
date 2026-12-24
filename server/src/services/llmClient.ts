import { logger } from '../logger';

export interface LlmClient {
  generateText(prompt: string, options?: { timeoutMs?: number }): Promise<string>;
}

const DEFAULT_TIMEOUT_MS = 3000;

export function isPlaceholderApiKey(apiKey: string): boolean {
  const trimmed = apiKey.trim().toLowerCase();
  return (
    !trimmed ||
    trimmed.startsWith('replace-with') ||
    trimmed.startsWith('dev-') ||
    trimmed.startsWith('test-') ||
    trimmed.startsWith('your-') ||
    trimmed.length < 12
  );
}

export class GeminiLlmClient implements LlmClient {
  private readonly apiKey: string;
  private readonly model: string;

  constructor(apiKey: string, model = 'gemini-2.0-flash') {
    this.apiKey = apiKey;
    this.model = model;
  }

  public async generateText(
    prompt: string,
    options: { timeoutMs?: number } = {},
  ): Promise<string> {
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent?key=${encodeURIComponent(this.apiKey)}`;

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!res.ok) {
      throw new Error(`Gemini API returned ${res.status}`);
    }

    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) {
      throw new Error('Gemini API returned empty response');
    }
    return text.trim();
  }
}

export class DeterministicFallbackLlmClient implements LlmClient {
  public async generateText(prompt: string): Promise<string> {
    if (prompt.includes('"abusive"')) {
      return '{"abusive":false,"reason":"clean"}';
    }
    // Returning empty triggers deterministic template fallback in commentary/ask services.
    throw new Error('Placeholder LLM_API_KEY configured; using deterministic fallback');
  }
}

export function createLlmClient(apiKey: string): LlmClient {
  if (isPlaceholderApiKey(apiKey)) {
    logger.info('Placeholder LLM_API_KEY detected; using deterministic fallback LLM client');
    return new DeterministicFallbackLlmClient();
  }
  return new GeminiLlmClient(apiKey);
}
