import type { GoogleGenAI, Interactions } from '@google/genai';

export type AIProviderName = 'gemini' | 'groq' | 'cloudflare';

export type AIErrorCode =
  | 'not_configured'
  | 'auth_error'
  | 'quota_exhausted'
  | 'rate_limited'
  | 'timeout'
  | 'network_error'
  | 'http_error'
  | 'empty_response'
  | 'invalid_json'
  | 'unsupported_input';

export class AIProviderError extends Error {
  readonly provider: AIProviderName;
  readonly code: AIErrorCode;
  readonly status?: number;
  readonly retryableWithFallback: boolean;

  constructor(options: {
    provider: AIProviderName;
    code: AIErrorCode;
    message: string;
    status?: number;
    retryableWithFallback?: boolean;
  }) {
    super(options.message);
    this.name = 'AIProviderError';
    this.provider = options.provider;
    this.code = options.code;
    this.status = options.status;
    this.retryableWithFallback = options.retryableWithFallback ?? true;
  }
}

export type GeminiGenerateContentParams = Parameters<GoogleGenAI['models']['generateContent']>[0];
export type GeminiCreateInteractionParams =
  Interactions.InteractionCreateParams.CreateModelInteractionParamsNonStreaming;
export type GeminiGenerateContentConfig = NonNullable<GeminiGenerateContentParams['config']>;

export interface GenerateContentRequest {
  model: GeminiGenerateContentParams['model'];
  contents: GeminiGenerateContentParams['contents'];
  systemInstruction?: GeminiGenerateContentConfig['systemInstruction'];
  responseMimeType?: GeminiGenerateContentConfig['responseMimeType'];
  responseSchema?: GeminiGenerateContentConfig['responseSchema'];
}

export interface CreateInteractionRequest {
  model: GeminiCreateInteractionParams['model'];
  systemInstruction?: GeminiCreateInteractionParams['system_instruction'];
  input: GeminiCreateInteractionParams['input'];
  store?: GeminiCreateInteractionParams['store'];
  responseFormat?: GeminiCreateInteractionParams['response_format'];
}

export interface AIProviderTextResult {
  text: string | undefined;
  provider: AIProviderName;
  model: string;
}

export interface GeminiClientLike {
  models: {
    generateContent: (
      params: GeminiGenerateContentParams
    ) => Promise<{ text?: string }>;
  };
  interactions: {
    create: (
      params: GeminiCreateInteractionParams
    ) => Promise<{ output_text?: string }>;
  };
}

export type FetchLike = typeof fetch;

export interface AIProvider {
  readonly name: AIProviderName;
  generateContent(request: GenerateContentRequest): Promise<AIProviderTextResult>;
  createInteraction(request: CreateInteractionRequest): Promise<AIProviderTextResult>;
}
