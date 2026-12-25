import {
  buildJsonSystemPrompt,
  classifyHttpFailure,
  extractSchemaFromResponseFormat,
  extractSystemInstructionText,
  extractTextPrompt,
  normalizeJsonSchema,
  parseAndValidateJsonObject,
  type NormalizedJsonSchema,
} from './schema.ts';
import {
  AIProviderError,
  type AIProvider,
  type AIProviderTextResult,
  type CreateInteractionRequest,
  type FetchLike,
  type GenerateContentRequest,
} from './types.ts';

export const DEFAULT_CLOUDFLARE_MODEL = '@cf/meta/llama-3.1-8b-instruct-fp8-fast';
const DEFAULT_TIMEOUT_MS = 15000;

export interface CloudflareProviderOptions {
  accountId?: string;
  apiToken?: string;
  model?: string;
  timeoutMs?: number;
  fetchFn?: FetchLike;
}

function getSafeErrorBodySnippet(response: Response): Promise<string> {
  return response
    .text()
    .then((t) => t.slice(0, 500))
    .catch(() => '');
}

async function runCloudflareJsonCompletion(
  options: CloudflareProviderOptions,
  systemInstruction: string,
  userPrompt: string,
  schema?: NormalizedJsonSchema
): Promise<AIProviderTextResult> {
  const accountId =
    options.accountId !== undefined ? options.accountId : process.env.CLOUDFLARE_ACCOUNT_ID;
  const apiToken =
    options.apiToken !== undefined ? options.apiToken : process.env.CLOUDFLARE_API_TOKEN;

  if (!accountId || !accountId.trim() || !apiToken || !apiToken.trim()) {
    throw new AIProviderError({
      provider: 'cloudflare',
      code: 'not_configured',
      message:
        'CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_API_TOKEN is not configured in server environment secrets.',
      retryableWithFallback: true,
    });
  }

  const model =
    (options.model ?? process.env.CLOUDFLARE_AI_MODEL ?? DEFAULT_CLOUDFLARE_MODEL).trim() ||
    DEFAULT_CLOUDFLARE_MODEL;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const fetchFn = options.fetchFn ?? fetch;

  const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(
    accountId.trim()
  )}/ai/run/${model}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetchFn(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiToken.trim()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messages: [
          {
            role: 'system',
            content: buildJsonSystemPrompt(systemInstruction, schema),
          },
          {
            role: 'user',
            content: userPrompt,
          },
        ],
        response_format: { type: 'json_object' },
      }),
      signal: controller.signal,
    });
  } catch (err: unknown) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    throw new AIProviderError({
      provider: 'cloudflare',
      code: isAbort ? 'timeout' : 'network_error',
      message: isAbort ? 'cloudflare request timed out.' : 'cloudflare network request failed.',
      retryableWithFallback: true,
    });
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    const bodySnippet = await getSafeErrorBodySnippet(response);
    throw classifyHttpFailure('cloudflare', response.status, bodySnippet);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new AIProviderError({
      provider: 'cloudflare',
      code: 'invalid_json',
      message: 'cloudflare returned invalid JSON envelope.',
      retryableWithFallback: true,
    });
  }

  const rawText = extractCloudflareResponseText(payload);
  if (!rawText || !rawText.trim()) {
    throw new AIProviderError({
      provider: 'cloudflare',
      code: 'empty_response',
      message: 'cloudflare returned an empty response.',
      retryableWithFallback: true,
    });
  }

  // Validate JSON object and schema before returning to domain normalization.
  let validated: Record<string, unknown>;
  try {
    validated = parseAndValidateJsonObject(rawText, schema, { allowLooseEnums: true });
  } catch (err: unknown) {
    throw new AIProviderError({
      provider: 'cloudflare',
      code: 'invalid_json',
      message: err instanceof Error ? err.message : 'cloudflare JSON validation failed.',
      retryableWithFallback: true,
    });
  }

  return {
    text: JSON.stringify(validated),
    provider: 'cloudflare',
    model,
  };
}

function extractCloudflareResponseText(payload: unknown): string | undefined {
  if (typeof payload !== 'object' || payload === null) return undefined;
  const envelope = payload as { success?: unknown; result?: unknown };
  if (envelope.success === false) {
    throw new AIProviderError({
      provider: 'cloudflare',
      code: 'http_error',
      message: 'cloudflare reported an unsuccessful AI execution.',
      retryableWithFallback: true,
    });
  }
  if (typeof envelope.result !== 'object' || envelope.result === null) return undefined;
  const inner = (envelope.result as { response?: unknown }).response;
  if (typeof inner === 'string') return inner;
  if (typeof inner === 'object' && inner !== null && !Array.isArray(inner)) {
    return JSON.stringify(inner);
  }
  return undefined;
}

export function createCloudflareProvider(options: CloudflareProviderOptions = {}): AIProvider {
  return {
    name: 'cloudflare',

    async generateContent(request: GenerateContentRequest): Promise<AIProviderTextResult> {
      const prompt = extractTextPrompt(request.contents, 'cloudflare');
      const systemInstruction = extractSystemInstructionText(request.systemInstruction);
      const schema = normalizeJsonSchema(request.responseSchema);
      return runCloudflareJsonCompletion(options, systemInstruction, prompt, schema);
    },

    async createInteraction(request: CreateInteractionRequest): Promise<AIProviderTextResult> {
      const prompt = extractTextPrompt(request.input, 'cloudflare');
      const systemInstruction = extractSystemInstructionText(request.systemInstruction);
      const schema = extractSchemaFromResponseFormat(request.responseFormat);
      return runCloudflareJsonCompletion(options, systemInstruction, prompt, schema);
    },
  };
}
