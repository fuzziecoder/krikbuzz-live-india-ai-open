import { describe, expect, it, vi } from 'vitest';
import {
  DeterministicFallbackLlmClient,
  GroqLlmClient,
  createLlmClient,
} from './llmClient';

describe('GroqLlmClient & createLlmClient', () => {
  it('calls Groq chat completions endpoint with json_object format on success, and rejects on 429 and timeout', async () => {
    const fetchMock = vi.fn<typeof fetch>();

    // 1) Success
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"abusive":false,"reason":"ok"}' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const client = new GroqLlmClient('gsk_live_fake_key_123456', 'llama-3.1-8b-instant', fetchMock);
    const result = await client.generateText('moderate this', {
      timeoutMs: 3000,
      model: 'llama-3.1-8b-instant',
      responseFormatJson: true,
    });

    expect(result).toBe('{"abusive":false,"reason":"ok"}');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect(init?.headers).toMatchObject({
      Authorization: 'Bearer gsk_live_fake_key_123456',
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(String(init?.body))).toMatchObject({
      model: 'llama-3.1-8b-instant',
      response_format: { type: 'json_object' },
    });

    // 2) HTTP 429
    fetchMock.mockResolvedValueOnce(new Response('rate limited', { status: 429 }));
    await expect(client.generateText('hi')).rejects.toThrow('Groq API returned 429');

    // 3) Timeout
    fetchMock.mockRejectedValueOnce(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));
    await expect(client.generateText('hi', { timeoutMs: 50 })).rejects.toThrow(/timeout/i);
  });

  it('defaults to DeterministicFallbackLlmClient when key is missing or placeholder', () => {
    expect(createLlmClient('', 'groq')).toBeInstanceOf(DeterministicFallbackLlmClient);
    expect(createLlmClient('replace-with-llm-api-key', 'groq')).toBeInstanceOf(
      DeterministicFallbackLlmClient,
    );
    expect(createLlmClient('gsk_real_looking_key_123456', 'none')).toBeInstanceOf(
      DeterministicFallbackLlmClient,
    );
    expect(createLlmClient('gsk_real_looking_key_123456', 'groq')).toBeInstanceOf(GroqLlmClient);
  });
});
