import {
  AIProviderError,
  type AIProvider,
  type AIProviderTextResult,
  type CreateInteractionRequest,
  type GenerateContentRequest,
} from './types.ts';

function formatSafeFailureSummary(errors: AIProviderError[]): string {
  const details = errors.map((e) => `${e.provider}: ${e.code}`).join('; ');
  if (errors.length > 0 && errors.every((e) => e.code === 'not_configured')) {
    return `AI service is not configured on the server (${details}).`;
  }
  return `AI service is temporarily unavailable (${details}). Please try again later.`;
}

function toSafeProviderError(provider: AIProvider, err: unknown): AIProviderError {
  if (err instanceof AIProviderError) {
    return err;
  }
  return new AIProviderError({
    provider: provider.name,
    code: 'http_error',
    message: `${provider.name} request failed.`,
    retryableWithFallback: true,
  });
}

async function runWithFallback(
  providers: AIProvider[],
  invoke: (provider: AIProvider) => Promise<AIProviderTextResult>
): Promise<AIProviderTextResult> {
  const errors: AIProviderError[] = [];

  for (const provider of providers) {
    try {
      return await invoke(provider);
    } catch (err: unknown) {
      const safeErr = toSafeProviderError(provider, err);
      errors.push(safeErr);
      if (!safeErr.retryableWithFallback) {
        throw safeErr;
      }
    }
  }

  const primaryProvider = providers[0]?.name ?? 'groq';
  throw new AIProviderError({
    provider: primaryProvider,
    code: errors.every((e) => e.code === 'not_configured') ? 'not_configured' : 'http_error',
    message: formatSafeFailureSummary(errors),
    retryableWithFallback: false,
  });
}

export function createFallbackProvider(providers: AIProvider[]): AIProvider {
  if (providers.length === 0) {
    throw new Error('createFallbackProvider requires at least one provider.');
  }

  return {
    name: providers[0].name,

    generateContent(request: GenerateContentRequest): Promise<AIProviderTextResult> {
      return runWithFallback(providers, (provider) => provider.generateContent(request));
    },

    createInteraction(request: CreateInteractionRequest): Promise<AIProviderTextResult> {
      return runWithFallback(providers, (provider) => provider.createInteraction(request));
    },
  };
}
