import { buildCacheKey, normalizePostText } from '@/utils/hash';
import {
  getCachedTranslation,
  getSettings,
  recordDecodedPost,
  setCachedTranslation,
  VALID_MODELS,
} from '@/utils/storage';
import type {
  GeminiModel,
  RoastTone,
  RuntimeMessage,
  TestApiKeyResponse,
  TranslatePostResponse,
  TranslationResult,
} from '@/utils/types';

const GEMINI_API_BASE =
  'https://generativelanguage.googleapis.com/v1beta/models';
const MAX_POST_CHARS = 6000;
const TRANSLATE_TIMEOUT_MS = 25_000;
const TEST_KEY_TIMEOUT_MS = 12_000;

/**
 * Execute fetch with an AbortController timeout so stalled requests fail cleanly.
 */
async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timerId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timerId);
  }
}

const TONE_INSTRUCTIONS: Record<RoastTone, string> = {
  mild: 'Use a dry, understated, matter-of-fact tone. Gently puncture corporate fluff with subtle wit without being overly harsh.',
  brutal:
    'Use a sharp, unfiltered, brutally honest tone. Expose humblebrags, performative leadership, broetry, and engagement bait with biting wit.',
  hr: 'Use a devastatingly polite, passive-aggressive corporate HR tone ("per my last email", "let\'s circle back", "opportunity for alignment") that subtly eviscerates the post.',
};

const TRANSLATION_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    plain_english: {
      type: 'STRING',
      description:
        'A concise 1-2 sentence plain-English translation stripping away humblebrags, broetry line breaks, corporate buzzwords, and engagement bait.',
    },
    cringe_score: {
      type: 'INTEGER',
      description:
        'Integer from 0 (completely genuine, modest, and useful) to 100 (peak performative LinkedIn lunacy and corporate jargon).',
    },
    buzzwords_detected: {
      type: 'ARRAY',
      description:
        'Up to 5 specific corporate buzzwords, clichés, or engagement-bait phrases found in or exemplified by the post.',
      items: {
        type: 'STRING',
      },
    },
    one_line_roast: {
      type: 'STRING',
      description:
        'A sharp single-sentence roast summarizing the real underlying intent of the post.',
    },
  },
  required: [
    'plain_english',
    'cringe_score',
    'buzzwords_detected',
    'one_line_roast',
  ],
} as const;

function buildSystemInstruction(tone: RoastTone): string {
  return [
    'You are the "LinkedIn Jargon Translator & Cringe-O-Meter".',
    'Your job is to decode LinkedIn posts into what the author actually means in plain English, score their corporate cringe from 0 to 100, extract up to 5 buzzwords/clichés, and deliver a razor-sharp one-line roast of the post\'s real intent.',
    `Tone guideline: ${TONE_INSTRUCTIONS[tone]}`,
    'Rules:',
    '- plain_english must be 1 to 2 crisp sentences with zero corporate jargon.',
    '- cringe_score must be an integer between 0 and 100.',
    '- buzzwords_detected must contain 0 to 5 short terms or phrases (no leading # symbols).',
    '- one_line_roast must be a single punchy sentence.',
    '- Do not include markdown formatting or extra keys outside the JSON schema.',
  ].join('\n');
}

interface GeminiApiErrorBody {
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
}

interface GeminiGenerateContentResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: string;
      }>;
    };
    finishReason?: string;
  }>;
}

/**
 * Parse and validate Gemini's JSON translation output, clamping scores and buzzwords.
 */
function parseTranslationResult(rawText: string): TranslationResult | null {
  try {
    const cleaned = rawText
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '');
    const parsed = JSON.parse(cleaned) as Partial<TranslationResult>;

    if (
      typeof parsed.plain_english !== 'string' ||
      typeof parsed.one_line_roast !== 'string' ||
      typeof parsed.cringe_score !== 'number' ||
      !Number.isFinite(parsed.cringe_score)
    ) {
      return null;
    }

    const clampedScore = Math.max(
      0,
      Math.min(100, Math.round(parsed.cringe_score)),
    );

    const buzzwords = Array.isArray(parsed.buzzwords_detected)
      ? parsed.buzzwords_detected
          .filter((item): item is string => typeof item === 'string')
          .map((item) => item.replace(/^#+/, '').trim())
          .filter((item) => item.length > 0)
          .slice(0, 5)
      : [];

    const plainEnglish = parsed.plain_english.trim();
    const oneLineRoast = parsed.one_line_roast.trim();

    if (!plainEnglish || !oneLineRoast) {
      return null;
    }

    return {
      plain_english: plainEnglish,
      cringe_score: clampedScore,
      buzzwords_detected: buzzwords,
      one_line_roast: oneLineRoast,
    };
  } catch {
    return null;
  }
}

/**
 * Translate Gemini HTTP error responses into user-facing messages and error codes.
 */
async function mapHttpError(
  response: Response,
): Promise<{ message: string; code: 'INVALID_API_KEY' | 'RATE_LIMITED' | 'API_ERROR' }> {
  let apiMessage = '';
  try {
    const body = (await response.json()) as GeminiApiErrorBody;
    apiMessage = body?.error?.message ?? '';
  } catch {
    // Ignore non-JSON error payloads
  }

  if (response.status === 401 || response.status === 403) {
    return {
      code: 'INVALID_API_KEY',
      message:
        'Your Gemini API key was rejected (401/403). Please verify your key in the extension popup.',
    };
  }

  if (response.status === 429) {
    return {
      code: 'RATE_LIMITED',
      message:
        'Gemini API rate limit reached (429). Wait a moment or switch to gemini-3.5-flash-lite in settings.',
    };
  }

  if (
    response.status === 400 &&
    /api[_\s-]?key/i.test(apiMessage)
  ) {
    return {
      code: 'INVALID_API_KEY',
      message:
        'Invalid Gemini API key format. Please check your key in the extension popup.',
    };
  }

  return {
    code: 'API_ERROR',
    message: apiMessage
      ? `Gemini API error (${response.status}): ${apiMessage}`
      : `Gemini API request failed with status ${response.status}.`,
  };
}

async function callGeminiTranslate(
  postText: string,
  apiKey: string,
  model: GeminiModel,
  roastTone: RoastTone,
): Promise<TranslatePostResponse> {
  const endpoint = `${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`;
  const trimmedPost =
    postText.length > MAX_POST_CHARS
      ? `${postText.slice(0, MAX_POST_CHARS)}...`
      : postText;

  let response: Response;
  try {
    response = await fetchWithTimeout(
      endpoint,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: buildSystemInstruction(roastTone) }],
          },
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `Analyze and translate this LinkedIn post:\n\n"""\n${trimmedPost}\n"""`,
                },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.5,
            responseMimeType: 'application/json',
            responseSchema: TRANSLATION_RESPONSE_SCHEMA,
          },
        }),
      },
      TRANSLATE_TIMEOUT_MS,
    );
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      error: isTimeout
        ? 'Gemini API request timed out. Please retry in a moment.'
        : 'Network error reaching Gemini API. Check your internet connection and try again.',
    };
  }

  if (!response.ok) {
    const mapped = await mapHttpError(response);
    return {
      ok: false,
      code: mapped.code,
      error: mapped.message,
    };
  }

  let data: GeminiGenerateContentResponse;
  try {
    data = (await response.json()) as GeminiGenerateContentResponse;
  } catch {
    return {
      ok: false,
      code: 'INVALID_RESPONSE',
      error: 'Received an unreadable response from Gemini API.',
    };
  }

  const firstCandidate = data.candidates?.[0];
  const rawText =
    firstCandidate?.content?.parts
      ?.map((part) => part.text ?? '')
      .join('') ?? '';

  const parsed = parseTranslationResult(rawText);
  if (!parsed) {
    const finishReason = firstCandidate?.finishReason;
    if (finishReason === 'SAFETY' || finishReason === 'RECITATION') {
      return {
        ok: false,
        code: 'INVALID_RESPONSE',
        error:
          'Gemini declined to analyze this post due to content filters.',
      };
    }
    return {
      ok: false,
      code: 'INVALID_RESPONSE',
      error:
        'Gemini returned an unexpected format. Please retry the translation.',
    };
  }

  return {
    ok: true,
    data: parsed,
    cached: false,
  };
}

/**
 * Handle a TRANSLATE_POST request using local FIFO cache before falling back to Gemini.
 */
async function handleTranslatePost(
  rawText: string,
  bypassCache = false,
): Promise<TranslatePostResponse> {
  const safeRawText = typeof rawText === 'string' ? rawText.trim() : '';
  const normalizedText = normalizePostText(safeRawText);
  if (normalizedText.length < 40) {
    return {
      ok: false,
      code: 'API_ERROR',
      error: 'Post is too short to analyze.',
    };
  }

  const settings = await getSettings();
  if (!settings.apiKey) {
    return {
      ok: false,
      code: 'MISSING_API_KEY',
      error:
        'No Gemini API key configured. Click the extension icon in your toolbar to add your API key.',
    };
  }

  const cacheKey = buildCacheKey(normalizedText, settings.roastTone);

  if (!bypassCache) {
    const cached = await getCachedTranslation(cacheKey);
    if (cached) {
      await Promise.allSettled([
        recordDecodedPost(cached.result.cringe_score),
      ]);
      return {
        ok: true,
        data: cached.result,
        cached: true,
      };
    }
  }

  const result = await callGeminiTranslate(
    safeRawText,
    settings.apiKey,
    settings.model,
    settings.roastTone,
  );

  if (result.ok) {
    await Promise.allSettled([
      setCachedTranslation(cacheKey, {
        result: result.data,
        createdAt: Date.now(),
        model: settings.model,
        roastTone: settings.roastTone,
      }),
      recordDecodedPost(result.data.cringe_score),
    ]);
  }

  return result;
}

/**
 * Verify connectivity and authorization of a user-supplied Gemini API key.
 */
async function handleTestApiKey(
  apiKey: unknown,
  model?: GeminiModel,
): Promise<TestApiKeyResponse> {
  const trimmedKey = typeof apiKey === 'string' ? apiKey.trim() : '';
  if (!trimmedKey) {
    return {
      ok: false,
      error: 'Please enter a Gemini API key first.',
    };
  }

  const settings = await getSettings();
  const targetModel: GeminiModel =
    model && VALID_MODELS.includes(model) ? model : settings.model;
  const endpoint = `${GEMINI_API_BASE}/${encodeURIComponent(targetModel)}:generateContent`;

  let response: Response;
  try {
    response = await fetchWithTimeout(
      endpoint,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': trimmedKey,
        },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [{ text: 'Reply with OK.' }],
            },
          ],
          generationConfig: {
            maxOutputTokens: 8,
            temperature: 0,
          },
        }),
      },
      TEST_KEY_TIMEOUT_MS,
    );
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      error: isTimeout
        ? 'Connection test timed out. Please try again.'
        : 'Network error while testing API key. Check your connection.',
    };
  }

  if (!response.ok) {
    const mapped = await mapHttpError(response);
    return {
      ok: false,
      error: mapped.message,
    };
  }

  return {
    ok: true,
    message: `Connected successfully using ${targetModel}.`,
  };
}

export default defineBackground(() => {
  chrome.runtime.onMessage.addListener(
    (
      message: RuntimeMessage,
      _sender,
      sendResponse: (
        response: TranslatePostResponse | TestApiKeyResponse,
      ) => void,
    ) => {
      if (!message || typeof message !== 'object' || !('type' in message)) {
        return false;
      }

      const safeSend = (
        payload: TranslatePostResponse | TestApiKeyResponse,
      ) => {
        try {
          sendResponse(payload);
        } catch {
          // Tab or popup closed before async response resolved
        }
      };

      if (message.type === 'TRANSLATE_POST') {
        void handleTranslatePost(
          typeof message.payload?.text === 'string' ? message.payload.text : '',
          Boolean(message.payload?.bypassCache),
        )
          .then(safeSend)
          .catch(() => {
            safeSend({
              ok: false,
              code: 'API_ERROR',
              error: 'Unexpected background worker error while translating.',
            });
          });
        return true;
      }

      if (message.type === 'TEST_API_KEY') {
        void handleTestApiKey(
          message.payload?.apiKey ?? '',
          message.payload?.model,
        )
          .then(safeSend)
          .catch(() => {
            safeSend({
              ok: false,
              error: 'Unexpected error while testing API key.',
            });
          });
        return true;
      }

      return false;
    },
  );

  chrome.commands?.onCommand?.addListener((command) => {
    if (command !== 'translate-top-post') {
      return;
    }

    void (async () => {
      try {
        const [activeTab] = await chrome.tabs.query({
          active: true,
          currentWindow: true,
        });

        if (!activeTab?.id) {
          return;
        }

        if (
          typeof activeTab.url === 'string' &&
          !activeTab.url.startsWith('https://www.linkedin.com/')
        ) {
          return;
        }

        await chrome.tabs.sendMessage(activeTab.id, {
          type: 'TRANSLATE_TOP_POST',
        });
      } catch {
        // Ignore when active tab is not a LinkedIn page or content script is unavailable
      }
    })();
  });
});
