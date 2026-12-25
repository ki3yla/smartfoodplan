import { AIProviderError, type AIProviderName } from './types.ts';

export interface NormalizedJsonSchema {
  type?: string;
  description?: string;
  properties?: Record<string, NormalizedJsonSchema>;
  items?: NormalizedJsonSchema;
  required?: string[];
  enum?: string[];
}

const VALID_JSON_TYPES = new Set([
  'object',
  'array',
  'string',
  'number',
  'integer',
  'boolean',
  'null',
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Converts a @google/genai Type-enum schema (uppercase types) or a standard
 * lowercase JSON Schema into a plain lowercase JSON Schema object.
 */
export function normalizeJsonSchema(rawSchema: unknown): NormalizedJsonSchema | undefined {
  if (!isPlainObject(rawSchema)) {
    return undefined;
  }

  const normalized: NormalizedJsonSchema = {};

  if (typeof rawSchema.type === 'string') {
    const lower = rawSchema.type.toLowerCase();
    if (VALID_JSON_TYPES.has(lower)) {
      normalized.type = lower;
    }
  }

  if (typeof rawSchema.description === 'string') {
    normalized.description = rawSchema.description;
  }

  if (Array.isArray(rawSchema.enum)) {
    normalized.enum = rawSchema.enum.filter((v): v is string => typeof v === 'string');
  }

  if (Array.isArray(rawSchema.required)) {
    normalized.required = rawSchema.required.filter((v): v is string => typeof v === 'string');
  }

  if (isPlainObject(rawSchema.properties)) {
    const props: Record<string, NormalizedJsonSchema> = {};
    for (const [key, propSchema] of Object.entries(rawSchema.properties)) {
      const converted = normalizeJsonSchema(propSchema);
      if (converted) {
        props[key] = converted;
      }
    }
    normalized.properties = props;
  }

  if (isPlainObject(rawSchema.items)) {
    const convertedItem = normalizeJsonSchema(rawSchema.items);
    if (convertedItem) {
      normalized.items = convertedItem;
    }
  }

  return normalized;
}

export function extractSchemaFromResponseFormat(
  responseFormat: unknown
): NormalizedJsonSchema | undefined {
  if (isPlainObject(responseFormat) && isPlainObject(responseFormat.schema)) {
    return normalizeJsonSchema(responseFormat.schema);
  }
  if (Array.isArray(responseFormat)) {
    for (const entry of responseFormat) {
      if (isPlainObject(entry) && isPlainObject(entry.schema)) {
        return normalizeJsonSchema(entry.schema);
      }
    }
  }
  return undefined;
}

export function extractTextPrompt(input: unknown, provider: AIProviderName): string {
  if (typeof input === 'string') {
    return input;
  }

  if (isPlainObject(input) && Array.isArray(input.parts)) {
    const textParts: string[] = [];
    for (const part of input.parts) {
      if (typeof part === 'string') {
        textParts.push(part);
      } else if (isPlainObject(part) && typeof part.text === 'string' && !('inlineData' in part)) {
        textParts.push(part.text);
      } else {
        throw new AIProviderError({
          provider,
          code: 'unsupported_input',
          message: 'This text AI provider does not support image or binary inputs.',
          retryableWithFallback: false,
        });
      }
    }
    return textParts.join('\n');
  }

  if (typeof input === 'object' && input !== null && 'inlineData' in input) {
    throw new AIProviderError({
      provider,
      code: 'unsupported_input',
      message: 'This text AI provider does not support image or binary inputs.',
      retryableWithFallback: false,
    });
  }

  throw new AIProviderError({
    provider,
    code: 'unsupported_input',
    message: 'Unsupported prompt format for text AI provider.',
    retryableWithFallback: false,
  });
}

export function extractSystemInstructionText(systemInstruction: unknown): string {
  if (typeof systemInstruction === 'string') {
    return systemInstruction.trim();
  }
  if (isPlainObject(systemInstruction) && Array.isArray(systemInstruction.parts)) {
    return systemInstruction.parts
      .filter((p): p is { text: string } => isPlainObject(p) && typeof p.text === 'string')
      .map((p) => p.text)
      .join('\n')
      .trim();
  }
  return '';
}

export function buildJsonSystemPrompt(
  baseSystemInstruction: string,
  schema?: NormalizedJsonSchema
): string {
  const parts: string[] = [];
  if (baseSystemInstruction) {
    parts.push(baseSystemInstruction);
  }
  parts.push(
    'Respond with a single valid JSON object only. Do not include markdown code fences, prose, or extra keys outside the schema.'
  );
  if (schema) {
    parts.push(`Required JSON Schema:\n${JSON.stringify(schema)}`);
  }
  return parts.join('\n\n');
}

function stripSingleCodeFence(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : trimmed;
}

function validateValueAgainstSchema(
  value: unknown,
  schema: NormalizedJsonSchema,
  path: string
): string | null {
  if (schema.type) {
    if (schema.type === 'object') {
      if (!isPlainObject(value)) return `${path} must be an object`;
    } else if (schema.type === 'array') {
      if (!Array.isArray(value)) return `${path} must be an array`;
    } else if (schema.type === 'string') {
      if (typeof value !== 'string') return `${path} must be a string`;
    } else if (schema.type === 'number') {
      if (typeof value !== 'number' || !Number.isFinite(value)) return `${path} must be a finite number`;
    } else if (schema.type === 'integer') {
      if (typeof value !== 'number' || !Number.isFinite(value)) return `${path} must be a number`;
    } else if (schema.type === 'boolean') {
      if (typeof value !== 'boolean') return `${path} must be a boolean`;
    } else if (schema.type === 'null') {
      if (value !== null) return `${path} must be null`;
    }
  }

  if (schema.enum && schema.enum.length > 0 && typeof value === 'string') {
    if (!schema.enum.includes(value)) {
      return `${path} has unexpected enum value`;
    }
  }

  if (isPlainObject(value)) {
    if (schema.required) {
      for (const reqKey of schema.required) {
        if (!(reqKey in value) || value[reqKey] === undefined) {
          return `${path}.${reqKey} is required`;
        }
      }
    }
    if (schema.properties) {
      for (const [key, propSchema] of Object.entries(schema.properties)) {
        if (key in value && value[key] !== undefined) {
          const err = validateValueAgainstSchema(value[key], propSchema, `${path}.${key}`);
          if (err) return err;
        }
      }
    }
  }

  if (Array.isArray(value) && schema.items) {
    for (let i = 0; i < value.length; i += 1) {
      const err = validateValueAgainstSchema(value[i], schema.items, `${path}[${i}]`);
      if (err) return err;
    }
  }

  return null;
}

/**
 * Parses raw text into a plain JSON object and validates it against the
 * supplied schema (if any). Throws a sanitized Error on failure without
 * echoing the raw AI payload or business data.
 */
export function parseAndValidateJsonObject(
  rawText: string,
  schema?: NormalizedJsonSchema,
  options?: { allowLooseEnums?: boolean }
): Record<string, unknown> {
  const cleaned = stripSingleCodeFence(rawText);
  if (!cleaned) {
    throw new Error('AI returned an empty JSON response.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new Error('AI returned malformed JSON.');
  }

  if (!isPlainObject(parsed)) {
    throw new Error('AI JSON response must be an object.');
  }

  if (schema) {
    const schemaToCheck = options?.allowLooseEnums ? stripEnumsFromSchema(schema) : schema;
    const validationError = validateValueAgainstSchema(parsed, schemaToCheck, '$');
    if (validationError) {
      throw new Error(`AI JSON response failed schema validation (${validationError}).`);
    }
  }

  return parsed;
}

function stripEnumsFromSchema(schema: NormalizedJsonSchema): NormalizedJsonSchema {
  const copy: NormalizedJsonSchema = { ...schema };
  delete copy.enum;
  if (schema.properties) {
    const props: Record<string, NormalizedJsonSchema> = {};
    for (const [k, v] of Object.entries(schema.properties)) {
      props[k] = stripEnumsFromSchema(v);
    }
    copy.properties = props;
  }
  if (schema.items) {
    copy.items = stripEnumsFromSchema(schema.items);
  }
  return copy;
}

export function classifyHttpFailure(
  provider: AIProviderName,
  status: number,
  errorBodyText: string
): AIProviderError {
  const lower = errorBodyText.toLowerCase();

  if (status === 401 || status === 403) {
    return new AIProviderError({
      provider,
      code: 'auth_error',
      status,
      message: `${provider} authentication failed.`,
      retryableWithFallback: true,
    });
  }

  if (status === 429) {
    const isDailyOrQuotaExhausted =
      lower.includes('quota') ||
      lower.includes('daily') ||
      lower.includes('per day') ||
      lower.includes('tokens per day') ||
      lower.includes('requests per day') ||
      lower.includes('tpd') ||
      lower.includes('rpd') ||
      lower.includes('insufficient_quota') ||
      lower.includes('billing');

    if (isDailyOrQuotaExhausted) {
      return new AIProviderError({
        provider,
        code: 'quota_exhausted',
        status,
        message: `${provider} daily quota or allocation exhausted.`,
        retryableWithFallback: true,
      });
    }

    return new AIProviderError({
      provider,
      code: 'rate_limited',
      status,
      message: `${provider} rate limit reached.`,
      retryableWithFallback: true,
    });
  }

  if (status === 408) {
    return new AIProviderError({
      provider,
      code: 'timeout',
      status,
      message: `${provider} request timed out.`,
      retryableWithFallback: true,
    });
  }

  return new AIProviderError({
    provider,
    code: 'http_error',
    status,
    message: `${provider} returned HTTP ${status}.`,
    retryableWithFallback: true,
  });
}
