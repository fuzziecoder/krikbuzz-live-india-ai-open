import type { AiStatus } from '../shared/types';

export class AiStatusTracker {
  private readonly provider: AiStatus['provider'];
  private llmCalls = 0;
  private fallbacks = 0;
  private lastError: string | null = null;

  constructor(provider: AiStatus['provider'] = 'none') {
    this.provider = provider;
  }

  public recordLlmSuccess(): void {
    this.llmCalls += 1;
  }

  public recordFallback(errMsg?: string): void {
    this.fallbacks += 1;
    if (errMsg) {
      this.lastError = errMsg;
    }
  }

  public getStatus(): AiStatus {
    return {
      provider: this.provider,
      llmCalls: this.llmCalls,
      fallbacks: this.fallbacks,
      lastError: this.lastError,
    };
  }
}
