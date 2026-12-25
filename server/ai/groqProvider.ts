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

export const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-20b';
const GROQ_CHAT_COMPLETIONS_URL = 'https://api.groq.com/openai/v1/chat/completions';
const DEFAULT_TIMEOUT_MS = 15000;

export interface GroqProviderOptions {
  apiKey?: string;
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

async function runGroqJsonCompletion(
  options: GroqProviderOptions,
  systemInstruction: string,
  userPrompt: string,
  schema?: NormalizedJsonSchema
): Promise<AIProviderTextResult> {
  const apiKey = options.apiKey !== undefined ? options.apiKey : process.env.GROQ_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    throw new AIProviderError({
      provider: 'groq',
      code: 'not_configured',
      message: 'GROQ_API_KEY is not configured in server environment secrets.',
      retryableWithFallback: true,
    });
  }

  const model = (options.model ?? process.env.GROQ_MODEL ?? DEFAULT_GROQ_MODEL).trim() || DEFAULT_GROQ_MODEL;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const fetchFn = options.fetchFn ?? fetch;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetchFn(GROQ_CHAT_COMPLETIONS_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey.trim()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        response_format: { type: 'json_object' },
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
      }),
      signal: controller.signal,
    });
  } catch (err: unknown) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    throw new AIProviderError({
      provider: 'groq',
      code: isAbort ? 'timeout' : 'network_error',
      message: isAbort ? 'groq request timed out.' : 'groq network request failed.',
      retryableWithFallback: true,
    });
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    const bodySnippet = await getSafeErrorBodySnippet(response);
    throw classifyHttpFailure('groq', response.status, bodySnippet);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new AIProviderError({
      provider: 'groq',
      code: 'invalid_json',
      message: 'groq returned invalid JSON envelope.',
      retryableWithFallback: true,
    });
  }

  const rawContent = extractGroqContent(payload);
  if (!rawContent || !rawContent.trim()) {
    throw new AIProviderError({
      provider: 'groq',
      code: 'empty_response',
      message: 'groq returned an empty response.',
      retryableWithFallback: true,
    });
  }

  // Validate JSON object and schema before returning; allows safe fallback if malformed.
  // Enums are normalized in server/gemini.ts for compatibility with existing behaviour.
  let validated: Record<string, unknown>;
  try {
    validated = parseAndValidateJsonObject(rawContent, schema, { allowLooseEnums: true });
  } catch (err: unknown) {
    throw new AIProviderError({
      provider: 'groq',
      code: 'invalid_json',
      message: err instanceof Error ? err.message : 'groq JSON validation failed.',
      retryableWithFallback: true,
    });
  }

  return {
    text: JSON.stringify(validated),
    provider: 'groq',
    model,
  };
}

function extractGroqContent(payload: unknown): string | undefined {
  if (typeof payload !== 'object' || payload === null) return undefined;
  const choices = (payload as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) return undefined;
  const first = choices[0];
  if (typeof first !== 'object' || first === null) return undefined;
  const message = (first as { message?: unknown }).message;
  if (typeof message !== 'object' || message === null) return undefined;
  const content = (message as { content?: unknown }).content;
  return typeof content === 'string' ? content : undefined;
}

export function createGroqProvider(options: GroqProviderOptions = {}): AIProvider {
  return {
    name: 'groq',

    async generateContent(request: GenerateContentRequest): Promise<AIProviderTextResult> {
      const prompt = extractTextPrompt(request.contents, 'groq');
      const systemInstruction = extractSystemInstructionText(request.systemInstruction);
      const schema = normalizeJsonSchema(request.responseSchema);
      return runGroqJsonCompletion(options, systemInstruction, prompt, schema);
    },

    async createInteraction(request: CreateInteractionRequest): Promise<AIProviderTextResult> {
      const prompt = extractTextPrompt(request.input, 'groq');
      const systemInstruction = extractSystemInstructionText(request.systemInstruction);
      const schema = extractSchemaFromResponseFormat(request.responseFormat);
      return runGroqJsonCompletion(options, systemInstruction, prompt, schema);
    },
  };
}
