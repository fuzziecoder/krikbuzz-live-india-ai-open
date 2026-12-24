import { logger } from '../logger';

export interface LlmGenerateOptions {
  timeoutMs?: number;
  model?: string;
  responseFormatJson?: boolean;
}

export interface LlmClient {
  generateText(prompt: string, options?: LlmGenerateOptions): Promise<string>;
}

export type LlmProvider = 'groq' | 'gemini' | 'none';

const DEFAULT_TIMEOUT_MS = 3000;
const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';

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

export class GroqLlmClient implements LlmClient {
  private readonly apiKey: string;
  private readonly defaultModel: string;
  private readonly fetchFn: typeof fetch;

  constructor(
    apiKey: string,
    defaultModel = 'llama-3.1-8b-instant',
    fetchFn: typeof fetch = fetch,
  ) {
    this.apiKey = apiKey;
    this.defaultModel = defaultModel;
    this.fetchFn = fetchFn;
  }

  public async generateText(
    prompt: string,
    options: LlmGenerateOptions = {},
  ): Promise<string> {
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const model = options.model ?? this.defaultModel;

    const body: Record<string, unknown> = {
      model,
      messages: [{ role: 'user', content: prompt }],
    };
    if (options.responseFormatJson) {
      body.response_format = { type: 'json_object' };
    }

    try {
      const res = await this.fetchFn(GROQ_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (!res.ok) {
        logger.warn({ status: res.status, model }, 'Groq API returned non-OK status; using fallback');
        throw new Error(`Groq API returned ${res.status}`);
      }

      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = data.choices?.[0]?.message?.content;
      if (!text) {
        logger.warn({ model }, 'Groq API returned empty content; using fallback');
        throw new Error('Groq API returned empty response');
      }
      return text.trim();
    } catch (err) {
      logger.warn({ err, model }, 'Groq API call failed; falling back');
      throw err;
    }
  }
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
    options: LlmGenerateOptions = {},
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
    throw new Error('LLM provider disabled or placeholder key; using deterministic fallback');
  }
}

export function createLlmClient(
  apiKey: string,
  provider: LlmProvider = 'none',
  defaultModel = 'llama-3.1-8b-instant',
): LlmClient {
  if (provider === 'none' || isPlaceholderApiKey(apiKey)) {
    logger.info({ provider }, 'Using deterministic fallback LLM client');
    return new DeterministicFallbackLlmClient();
  }
  if (provider === 'groq') {
    logger.info('Using GroqLlmClient');
    return new GroqLlmClient(apiKey, defaultModel);
  }
  logger.info('Using GeminiLlmClient');
  return new GeminiLlmClient(apiKey);
}
