import { GoogleGenAI, ThinkingLevel, type Schema } from '@google/genai';
import {
  DEFAULT_GEMINI_MODEL,
  FALLBACK_GEMINI_MODEL,
  GEMINI_RETRY_BASE_MS,
  MAX_GEMINI_RETRIES,
} from './config.ts';
import {
  markProviderQuotaExhausted,
  recordProviderRequest,
} from './research/quotaAndCache.ts';

let sharedClient: GoogleGenAI | null = null;

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Add your free-tier Gemini API key in Settings > Secrets.'
    );
  }
  if (!sharedClient) {
    sharedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return sharedClient;
}

export interface GeminiExecutionResult<T> {
  data: T;
  modelUsed: string;
  promptTokens: number;
  outputTokens: number;
  totalTokens: number;
  durationMs: number;
  attempts: number;
}

export interface GroundedWebChunk {
  uri: string;
  title: string;
}

export interface GeminiGroundedSearchResult {
  text: string;
  chunks: GroundedWebChunk[];
  webSearchQueries: string[];
  modelUsed: string;
  promptTokens: number;
  outputTokens: number;
  totalTokens: number;
  durationMs: number;
  attempts: number;
}

function isQuotaExhaustedError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return (
    message.includes('429') ||
    message.includes('RESOURCE_EXHAUSTED') ||
    message.includes('quota')
  );
}

function isRetryableError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return (
    message.includes('503') ||
    message.includes('500') ||
    message.includes('UNAVAILABLE') ||
    message.includes('fetch failed') ||
    message.includes('ECONNRESET') ||
    message.includes('ETIMEDOUT')
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatGeminiError(err: unknown, fallbackMessage: string): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  if (isQuotaExhaustedError(err)) {
    return 'Gemini Free Tier daily quota reached (HTTP 429 RESOURCE_EXHAUSTED). Zero-budget mode has paused AI analysis automatically — no billing or paid upgrades will be triggered. Wait for your free-tier quota window to reset (typically midnight PT).';
  }
  if (raw.startsWith('{') && raw.includes('"message"')) {
    try {
      const parsed = JSON.parse(raw) as { error?: { message?: string }; message?: string };
      const clean = parsed.error?.message || parsed.message;
      if (clean) return clean.slice(0, 320);
    } catch {
      // fall through
    }
  }
  return raw ? raw.slice(0, 320) : fallbackMessage;
}

export async function runStructuredGemini<T>(params: {
  systemInstruction: string;
  userPrompt: string;
  responseSchema: Schema;
  model?: string;
  maxRetries?: number;
}): Promise<GeminiExecutionResult<T>> {
  const ai = getGeminiClient();
  const primaryModel = params.model || DEFAULT_GEMINI_MODEL;
  const modelsToTry =
    primaryModel === FALLBACK_GEMINI_MODEL
      ? [primaryModel]
      : [primaryModel, FALLBACK_GEMINI_MODEL];
  const maxAttempts = Math.min(4, Math.max(1, params.maxRetries ?? MAX_GEMINI_RETRIES));
  const startedAt = Date.now();

  let lastError: unknown = null;
  let totalAttempts = 0;

  for (const model of modelsToTry) {
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      totalAttempts += 1;
      try {
        const response = await ai.models.generateContent({
          model,
          contents: params.userPrompt,
          config: {
            systemInstruction: params.systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: params.responseSchema,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        });

        const rawText = (response.text ?? '').trim();
        if (!rawText) {
          throw new Error('Gemini returned an empty response body.');
        }

        let parsed: T;
        try {
          parsed = JSON.parse(rawText) as T;
        } catch {
          throw new Error('Gemini response did not match the expected structured JSON schema.');
        }

        const usage = response.usageMetadata;
        const promptTokens = Number(usage?.promptTokenCount ?? 0);
        const outputTokens = Number(usage?.candidatesTokenCount ?? 0);
        const totalTokens = Number(usage?.totalTokenCount ?? promptTokens + outputTokens);

        recordProviderRequest('gemini_analysis', 1);

        return {
          data: parsed,
          modelUsed: model,
          promptTokens,
          outputTokens,
          totalTokens,
          durationMs: Math.max(1, Date.now() - startedAt),
          attempts: totalAttempts,
        };
      } catch (err) {
        lastError = err;
        if (isQuotaExhaustedError(err)) {
          // Immediately try fallback model instead of burning retries on daily quota exhaustion
          break;
        }
        if (attempt < maxAttempts && isRetryableError(err)) {
          const delayMs = GEMINI_RETRY_BASE_MS * Math.pow(2, attempt - 1);
          await sleep(delayMs);
          continue;
        }
        break;
      }
    }
  }

  const message = formatGeminiError(lastError, 'Gemini request failed after retries.');
  if (isQuotaExhaustedError(lastError)) {
    markProviderQuotaExhausted('gemini_analysis', message);
  }
  const wrapped = new Error(message) as Error & { attempts?: number; durationMs?: number };
  wrapped.attempts = totalAttempts;
  wrapped.durationMs = Math.max(1, Date.now() - startedAt);
  throw wrapped;
}

export async function runGroundedWebSearchGemini(params: {
  systemInstruction: string;
  userPrompt: string;
  model?: string;
}): Promise<GeminiGroundedSearchResult> {
  const ai = getGeminiClient();
  const primaryModel = params.model || DEFAULT_GEMINI_MODEL;
  const modelsToTry =
    primaryModel === FALLBACK_GEMINI_MODEL
      ? [primaryModel]
      : [primaryModel, FALLBACK_GEMINI_MODEL];
  const startedAt = Date.now();
  let lastError: unknown = null;
  let attempts = 0;

  for (const model of modelsToTry) {
    for (let retry = 1; retry <= 2; retry++) {
      attempts += 1;
      try {
        const response = await ai.models.generateContent({
          model,
          contents: params.userPrompt,
          config: {
            systemInstruction: params.systemInstruction,
            tools: [{ googleSearch: {} }],
          },
        });

        const candidate = response.candidates?.[0];
        const metadata = candidate?.groundingMetadata as
          | {
              groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
              webSearchQueries?: string[];
            }
          | undefined;

        const chunks: GroundedWebChunk[] = [];
        for (const chunk of metadata?.groundingChunks || []) {
          const uri = String(chunk.web?.uri || '').trim();
          const title = String(chunk.web?.title || '').trim();
          if (uri && /^https?:\/\//i.test(uri)) {
            chunks.push({ uri, title: title || uri });
          }
        }

        const webSearchQueries = Array.isArray(metadata?.webSearchQueries)
          ? metadata!.webSearchQueries.map((q) => String(q).trim()).filter(Boolean)
          : [];

        const usage = response.usageMetadata;
        const promptTokens = Number(usage?.promptTokenCount ?? 0);
        const outputTokens = Number(usage?.candidatesTokenCount ?? 0);
        const totalTokens = Number(usage?.totalTokenCount ?? promptTokens + outputTokens);

        recordProviderRequest('gemini_google_search', 1);

        return {
          text: (response.text ?? '').trim(),
          chunks,
          webSearchQueries,
          modelUsed: model,
          promptTokens,
          outputTokens,
          totalTokens,
          durationMs: Math.max(1, Date.now() - startedAt),
          attempts,
        };
      } catch (err) {
        lastError = err;
        if (isQuotaExhaustedError(err)) {
          break;
        }
        if (retry < 2 && isRetryableError(err)) {
          await sleep(GEMINI_RETRY_BASE_MS);
          continue;
        }
        break;
      }
    }
  }

  const message = formatGeminiError(lastError, 'Gemini Google Search grounding request failed.');
  if (isQuotaExhaustedError(lastError)) {
    markProviderQuotaExhausted('gemini_google_search', message);
  }
  throw new Error(message);
}
