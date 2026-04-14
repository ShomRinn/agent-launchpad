import { env } from '../config/index.js';
import { createChildLogger } from '../utils/logger.js';

const logger = createChildLogger('llm-service');

// ============================================================================
// TYPES
// ============================================================================

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LLMRequest {
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  model?: string;
  /** Which provider to use (auto = try fallback chain) */
  provider?: ProviderName | 'auto';
}

export interface LLMResponse {
  text: string;
  inputTokens: number;
  outputTokens: number;
  model: string;
  provider: ProviderName;
  finishReason: string | null;
  latencyMs: number;
}

export interface LLMStreamChunk {
  text: string;
  done: boolean;
  inputTokens?: number;
  outputTokens?: number;
  model?: string;
  finishReason?: string | null;
}

export type ProviderName = 'openrouter' | 'custom' | 'openai' | 'anthropic';

interface ProviderConfig {
  name: ProviderName;
  baseUrl: string;
  apiKey: string;
  defaultModel: string;
  enabled: boolean;
  headers?: Record<string, string>;
}

/** OpenAI-compatible chat completion response */
interface ChatCompletionResponse {
  id: string;
  object: string;
  created: number;
  model: string;
  choices: Array<{
    index: number;
    message: {
      role: string;
      content: string | null;
    };
    finish_reason: string | null;
  }>;
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
}

/** SSE stream chunk (OpenAI-compatible) */
interface ChatCompletionChunk {
  id: string;
  object: string;
  created: number;
  model: string;
  choices: Array<{
    index: number;
    delta: {
      role?: string;
      content?: string;
    };
    finish_reason: string | null;
  }>;
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
}

// ============================================================================
// COST TABLE
// ============================================================================

/**
 * Approximate cost per 1K tokens for popular models.
 * Falls back to env defaults if model not listed.
 */
const MODEL_COSTS: Record<string, { input: number; output: number }> = {
  // OpenRouter / open-weight
  'mistralai/mistral-7b-instruct': { input: 0.00006, output: 0.00006 },
  'mistralai/mixtral-8x7b-instruct': { input: 0.00024, output: 0.00024 },
  'meta-llama/llama-3.1-8b-instruct': { input: 0.00006, output: 0.00006 },
  'meta-llama/llama-3.1-70b-instruct': { input: 0.00035, output: 0.0004 },
  'gryphe/mythomax-l2-13b': { input: 0.00012, output: 0.00012 },
  'nousresearch/hermes-3-llama-3.1-405b': { input: 0.0008, output: 0.0008 },
  // OpenAI
  'gpt-4o-mini': { input: 0.00015, output: 0.0006 },
  'gpt-4o': { input: 0.005, output: 0.015 },
  // Anthropic
  'claude-3-5-sonnet-20241022': { input: 0.003, output: 0.015 },
};

// ============================================================================
// SERVICE
// ============================================================================

class LLMService {
  private providers: ProviderConfig[] = [];

  constructor() {
    this.initProviders();
  }

  /**
   * Build the provider fallback chain from env configuration.
   */
  private initProviders(): void {
    // 1. OpenRouter — primary
    if (env.OPENROUTER_API_KEY) {
      this.providers.push({
        name: 'openrouter',
        baseUrl: env.OPENROUTER_BASE_URL.replace(/\/$/, ''),
        apiKey: env.OPENROUTER_API_KEY,
        defaultModel: env.OPENROUTER_MODEL,
        enabled: true,
        headers: {
          'HTTP-Referer': env.TELEGRAM_MINI_APP_URL || 'https://agent-launchpad.app',
          'X-Title': 'Agent Launchpad',
        },
      });
    }

    // 2. Custom OpenAI-compatible endpoint — self-hosted fallback
    if (env.CUSTOM_LLM_BASE_URL) {
      this.providers.push({
        name: 'custom',
        baseUrl: env.CUSTOM_LLM_BASE_URL.replace(/\/$/, ''),
        apiKey: env.CUSTOM_LLM_API_KEY || '',
        defaultModel: env.CUSTOM_LLM_MODEL || 'default',
        enabled: true,
      });
    }

    // 3. OpenAI — optional fallback
    if (env.OPENAI_API_KEY) {
      this.providers.push({
        name: 'openai',
        baseUrl: 'https://api.openai.com/v1',
        apiKey: env.OPENAI_API_KEY,
        defaultModel: env.OPENAI_MODEL,
        enabled: true,
      });
    }

    // 4. Anthropic — optional fallback (via OpenRouter-style compatible endpoint)
    // Anthropic native API uses a different format, so we only add it if
    // using an OpenAI-compatible proxy in front of it.
    // Direct Anthropic SDK integration could be added later if needed.

    if (this.providers.length === 0) {
      logger.warn('No LLM providers configured — bot responses will use fallback text');
    } else {
      logger.info(
        { providers: this.providers.map((p) => p.name) },
        'LLM providers initialized',
      );
    }
  }

  // ==========================================================================
  // MAIN API
  // ==========================================================================

  /**
   * Send a chat completion request. Tries providers in fallback order.
   */
  async chat(request: LLMRequest): Promise<LLMResponse> {
    const providersToTry = this.resolveProviders(request.provider);

    if (providersToTry.length === 0) {
      return this.fallbackResponse(request);
    }

    let lastError: Error | null = null;

    for (const provider of providersToTry) {
      try {
        return await this.callProvider(provider, request);
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        logger.warn(
          { provider: provider.name, error: lastError.message },
          'Provider failed, trying next',
        );
      }
    }

    logger.error({ error: lastError?.message }, 'All LLM providers failed');
    return this.fallbackResponse(request);
  }

  /**
   * Stream a chat completion. Returns an async generator of chunks.
   */
  async *chatStream(request: LLMRequest): AsyncGenerator<LLMStreamChunk> {
    const providersToTry = this.resolveProviders(request.provider);

    if (providersToTry.length === 0) {
      yield { text: this.fallbackText(), done: true };
      return;
    }

    // For streaming we only try the first available provider (no mid-stream fallback)
    const provider = providersToTry[0]!;

    try {
      yield* this.streamProvider(provider, request);
    } catch (error) {
      logger.error(
        { provider: provider.name, error: (error as Error).message },
        'Stream provider failed',
      );
      yield { text: this.fallbackText(), done: true };
    }
  }

  /**
   * Build messages array from character context and conversation history.
   */
  buildMessages(
    systemPrompt: string,
    conversationHistory: Array<{ role: 'user' | 'assistant'; content: string }>,
    currentMessage: string,
  ): ChatMessage[] {
    const messages: ChatMessage[] = [
      { role: 'system', content: systemPrompt },
    ];

    // Add conversation history (last N messages)
    const maxHistory = env.LLM_MAX_CONTEXT_MESSAGES;
    const history = conversationHistory.slice(-maxHistory);

    for (const msg of history) {
      messages.push({ role: msg.role, content: msg.content });
    }

    // Add current user message
    messages.push({ role: 'user', content: currentMessage });

    return messages;
  }

  /**
   * Estimate cost for a completion based on model and token counts.
   */
  estimateCost(
    model: string,
    inputTokens: number,
    outputTokens: number,
  ): { inputCost: number; outputCost: number; totalCost: number } {
    const costs = MODEL_COSTS[model] ?? {
      input: env.COST_PER_1K_INPUT_TOKENS,
      output: env.COST_PER_1K_OUTPUT_TOKENS,
    };

    const inputCost = (inputTokens / 1000) * costs.input;
    const outputCost = (outputTokens / 1000) * costs.output;

    return {
      inputCost,
      outputCost,
      totalCost: inputCost + outputCost,
    };
  }

  /**
   * Check if any provider is configured.
   */
  hasProvider(): boolean {
    return this.providers.length > 0;
  }

  /**
   * Get the list of configured provider names.
   */
  getProviderNames(): ProviderName[] {
    return this.providers.map((p) => p.name);
  }

  // ==========================================================================
  // PROVIDER CALLS
  // ==========================================================================

  private async callProvider(
    provider: ProviderConfig,
    request: LLMRequest,
  ): Promise<LLMResponse> {
    const model = request.model || provider.defaultModel;
    const startTime = Date.now();

    const body = {
      model,
      messages: request.messages,
      temperature: request.temperature ?? 0.7,
      max_tokens: request.maxTokens ?? env.LLM_MAX_OUTPUT_TOKENS,
      stream: false,
    };

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...provider.headers,
    };

    if (provider.apiKey) {
      headers['Authorization'] = `Bearer ${provider.apiKey}`;
    }

    const res = await fetch(`${provider.baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    });

    if (!res.ok) {
      const errorText = await res.text().catch(() => 'unknown error');
      throw new Error(
        `${provider.name} returned ${res.status}: ${errorText.slice(0, 300)}`,
      );
    }

    const json = (await res.json()) as ChatCompletionResponse;
    const choice = json.choices?.[0];
    const latencyMs = Date.now() - startTime;

    if (!choice?.message?.content) {
      throw new Error(`${provider.name} returned empty response`);
    }

    const response: LLMResponse = {
      text: choice.message.content,
      inputTokens: json.usage?.prompt_tokens ?? 0,
      outputTokens: json.usage?.completion_tokens ?? 0,
      model: json.model || model,
      provider: provider.name,
      finishReason: choice.finish_reason,
      latencyMs,
    };

    logger.debug(
      {
        provider: provider.name,
        model: response.model,
        inputTokens: response.inputTokens,
        outputTokens: response.outputTokens,
        latencyMs,
      },
      'LLM completion',
    );

    return response;
  }

  private async *streamProvider(
    provider: ProviderConfig,
    request: LLMRequest,
  ): AsyncGenerator<LLMStreamChunk> {
    const model = request.model || provider.defaultModel;

    const body = {
      model,
      messages: request.messages,
      temperature: request.temperature ?? 0.7,
      max_tokens: request.maxTokens ?? env.LLM_MAX_OUTPUT_TOKENS,
      stream: true,
    };

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...provider.headers,
    };

    if (provider.apiKey) {
      headers['Authorization'] = `Bearer ${provider.apiKey}`;
    }

    const res = await fetch(`${provider.baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120_000),
    });

    if (!res.ok) {
      const errorText = await res.text().catch(() => 'unknown error');
      throw new Error(
        `${provider.name} stream returned ${res.status}: ${errorText.slice(0, 300)}`,
      );
    }

    if (!res.body) {
      throw new Error(`${provider.name} returned no stream body`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || !trimmed.startsWith('data: ')) continue;

          const data = trimmed.slice(6);
          if (data === '[DONE]') {
            yield { text: '', done: true };
            return;
          }

          try {
            const chunk = JSON.parse(data) as ChatCompletionChunk;
            const delta = chunk.choices?.[0]?.delta;
            const finishReason = chunk.choices?.[0]?.finish_reason ?? null;

            if (delta?.content) {
              yield {
                text: delta.content,
                done: false,
                model: chunk.model || model,
              };
            }

            if (finishReason) {
              yield {
                text: '',
                done: true,
                inputTokens: chunk.usage?.prompt_tokens,
                outputTokens: chunk.usage?.completion_tokens,
                model: chunk.model || model,
                finishReason,
              };
              return;
            }
          } catch {
            // Skip malformed chunks
          }
        }
      }
    } finally {
      reader.releaseLock();
    }
  }

  // ==========================================================================
  // HELPERS
  // ==========================================================================

  private resolveProviders(preferred?: ProviderName | 'auto'): ProviderConfig[] {
    if (!preferred || preferred === 'auto') {
      return this.providers.filter((p) => p.enabled);
    }

    const specific = this.providers.find((p) => p.name === preferred && p.enabled);
    if (specific) return [specific];

    logger.warn({ preferred }, 'Requested provider not available, falling back');
    return this.providers.filter((p) => p.enabled);
  }

  private fallbackResponse(_request: LLMRequest): LLMResponse {
    return {
      text: this.fallbackText(),
      inputTokens: 0,
      outputTokens: 0,
      model: 'none',
      provider: 'openrouter',
      finishReason: 'error',
      latencyMs: 0,
    };
  }

  private fallbackText(): string {
    return (
      "I'm having trouble connecting to my brain right now. " +
      'Please try again in a moment!'
    );
  }
}

export const llmService = new LLMService();
