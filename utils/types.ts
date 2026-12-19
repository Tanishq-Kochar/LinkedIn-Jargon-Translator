export type GeminiModel =
  | 'gemini-3.5-flash-lite'
  | 'gemini-3.6-flash'
  | 'gemini-3.8-flash';

export type RoastTone = 'mild' | 'brutal' | 'hr';

export interface ExtensionSettings {
  apiKey: string;
  model: GeminiModel;
  roastTone: RoastTone;
}

export const DEFAULT_SETTINGS: ExtensionSettings = {
  apiKey: '',
  model: 'gemini-3.5-flash-lite',
  roastTone: 'brutal',
};

export interface TranslationResult {
  plain_english: string;
  cringe_score: number;
  buzzwords_detected: string[];
  one_line_roast: string;
}

export interface CachedTranslationEntry {
  result: TranslationResult;
  createdAt: number;
  model: GeminiModel;
  roastTone: RoastTone;
}

export interface TranslationCache {
  order: string[];
  entries: Record<string, CachedTranslationEntry>;
}

export interface SessionCringeStats {
  postsDecoded: number;
  totalCringeScore: number;
}

export const DEFAULT_SESSION_STATS: SessionCringeStats = {
  postsDecoded: 0,
  totalCringeScore: 0,
};

export type TranslationErrorCode =
  | 'MISSING_API_KEY'
  | 'INVALID_API_KEY'
  | 'RATE_LIMITED'
  | 'NETWORK_ERROR'
  | 'API_ERROR'
  | 'INVALID_RESPONSE';

export interface TranslatePostMessage {
  type: 'TRANSLATE_POST';
  payload: {
    text: string;
    bypassCache?: boolean;
  };
}

export interface TestApiKeyMessage {
  type: 'TEST_API_KEY';
  payload: {
    apiKey: string;
    model?: GeminiModel;
  };
}

export interface TranslateTopPostMessage {
  type: 'TRANSLATE_TOP_POST';
}

export type RuntimeMessage =
  | TranslatePostMessage
  | TestApiKeyMessage
  | TranslateTopPostMessage;

export type TranslatePostResponse =
  | {
      ok: true;
      data: TranslationResult;
      cached: boolean;
    }
  | {
      ok: false;
      error: string;
      code: TranslationErrorCode;
    };

export type TestApiKeyResponse =
  | {
      ok: true;
      message: string;
    }
  | {
      ok: false;
      error: string;
    };
