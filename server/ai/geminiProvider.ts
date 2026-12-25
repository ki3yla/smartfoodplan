import { GoogleGenAI } from '@google/genai';
import type {
  AIProvider,
  AIProviderTextResult,
  CreateInteractionRequest,
  GeminiClientLike,
  GenerateContentRequest,
} from './types.ts';

function createDefaultGeminiClient(): GeminiClientLike {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server environment secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function createGeminiProvider(
  clientFactory: () => GeminiClientLike = createDefaultGeminiClient
): AIProvider {
  return {
    name: 'gemini',

    async generateContent(request: GenerateContentRequest): Promise<AIProviderTextResult> {
      // Lazy client initialization per call, matching prior getClient() behaviour
      const ai = clientFactory();
      const response = await ai.models.generateContent({
        model: request.model,
        contents: request.contents,
        config: {
          systemInstruction: request.systemInstruction,
          responseMimeType: request.responseMimeType,
          responseSchema: request.responseSchema,
        },
      });
      return {
        text: response.text,
        provider: 'gemini',
        model: String(request.model),
      };
    },

    async createInteraction(request: CreateInteractionRequest): Promise<AIProviderTextResult> {
      // Lazy client initialization per call, matching prior getClient() behaviour
      const ai = clientFactory();
      const interaction = await ai.interactions.create({
        model: request.model,
        system_instruction: request.systemInstruction,
        input: request.input,
        store: request.store,
        response_format: request.responseFormat,
      });
      return {
        text: interaction.output_text,
        provider: 'gemini',
        model: String(request.model),
      };
    },
  };
}
