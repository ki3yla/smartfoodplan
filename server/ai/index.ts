import { createCloudflareProvider } from './cloudflareProvider.ts';
import { createFallbackProvider } from './fallbackProvider.ts';
import { createGeminiProvider } from './geminiProvider.ts';
import { createGroqProvider } from './groqProvider.ts';
import type { AIProvider } from './types.ts';

const defaultTextProvider: AIProvider = createFallbackProvider([
  createGroqProvider(),
  createCloudflareProvider(),
]);
const defaultVisionProvider: AIProvider = createGeminiProvider();

let testProviderOverride: AIProvider | null = null;
let testVisionProviderOverride: AIProvider | null = null;

/**
 * Default text AI provider: Groq (openai/gpt-oss-20b) primary,
 * Cloudflare Workers AI (@cf/meta/llama-3.1-8b-instruct-fp8-fast) fallback.
 */
export function getAIProvider(): AIProvider {
  if (process.env.NODE_ENV !== 'production' && testProviderOverride) {
    return testProviderOverride;
  }
  return defaultTextProvider;
}

/**
 * Vision AI provider: Gemini (kept exclusively for Receipt Scanner OCR).
 */
export function getVisionAIProvider(): AIProvider {
  if (process.env.NODE_ENV !== 'production' && testVisionProviderOverride) {
    return testVisionProviderOverride;
  }
  return defaultVisionProvider;
}

export function __setAIProviderForTesting(provider: AIProvider | null): void {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Test provider override is disabled in production.');
  }
  testProviderOverride = provider;
}

export function __setVisionAIProviderForTesting(provider: AIProvider | null): void {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Test vision provider override is disabled in production.');
  }
  testVisionProviderOverride = provider;
}

export { createCloudflareProvider, DEFAULT_CLOUDFLARE_MODEL } from './cloudflareProvider.ts';
export { createFallbackProvider } from './fallbackProvider.ts';
export { createGeminiProvider } from './geminiProvider.ts';
export { createGroqProvider, DEFAULT_GROQ_MODEL } from './groqProvider.ts';
export { AIProviderError } from './types.ts';
export type {
  AIErrorCode,
  AIProvider,
  AIProviderName,
  AIProviderTextResult,
  CreateInteractionRequest,
  FetchLike,
  GeminiClientLike,
  GenerateContentRequest,
} from './types.ts';
