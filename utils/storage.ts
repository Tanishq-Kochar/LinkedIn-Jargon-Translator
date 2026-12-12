import {
  DEFAULT_SESSION_STATS,
  DEFAULT_SETTINGS,
  type CachedTranslationEntry,
  type ExtensionSettings,
  type GeminiModel,
  type RoastTone,
  type SessionCringeStats,
  type TranslationCache,
} from './types';

export const STORAGE_KEYS = {
  SETTINGS: 'ljt_settings',
  CACHE: 'ljt_translation_cache',
  STATS: 'ljt_session_stats',
} as const;

export const MAX_CACHE_ENTRIES = 200;

const VALID_MODELS: readonly GeminiModel[] = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
];

const VALID_TONES: readonly RoastTone[] = ['mild', 'brutal', 'hr'];

export async function getSettings(): Promise<ExtensionSettings> {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
  const raw = stored[STORAGE_KEYS.SETTINGS] as
    | Partial<ExtensionSettings>
    | undefined;

  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_SETTINGS };
  }

  const model = VALID_MODELS.includes(raw.model as GeminiModel)
    ? (raw.model as GeminiModel)
    : DEFAULT_SETTINGS.model;

  const roastTone = VALID_TONES.includes(raw.roastTone as RoastTone)
    ? (raw.roastTone as RoastTone)
    : DEFAULT_SETTINGS.roastTone;

  return {
    apiKey: typeof raw.apiKey === 'string' ? raw.apiKey.trim() : '',
    model,
    roastTone,
  };
}

export async function saveSettings(
  settings: ExtensionSettings,
): Promise<ExtensionSettings> {
  const sanitized: ExtensionSettings = {
    apiKey: settings.apiKey.trim(),
    model: VALID_MODELS.includes(settings.model)
      ? settings.model
      : DEFAULT_SETTINGS.model,
    roastTone: VALID_TONES.includes(settings.roastTone)
      ? settings.roastTone
      : DEFAULT_SETTINGS.roastTone,
  };

  await chrome.storage.local.set({
    [STORAGE_KEYS.SETTINGS]: sanitized,
  });

  return sanitized;
}

export async function getTranslationCache(): Promise<TranslationCache> {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.CACHE);
  const raw = stored[STORAGE_KEYS.CACHE] as Partial<TranslationCache> | undefined;

  if (
    !raw ||
    typeof raw !== 'object' ||
    !Array.isArray(raw.order) ||
    !raw.entries ||
    typeof raw.entries !== 'object'
  ) {
    return { order: [], entries: {} };
  }

  // Ensure order only references existing entries
  const entries = { ...raw.entries } as Record<string, CachedTranslationEntry>;
  const order = raw.order.filter(
    (key): key is string => typeof key === 'string' && key in entries,
  );

  return { order, entries };
}

export async function getCachedTranslation(
  key: string,
): Promise<CachedTranslationEntry | null> {
  const cache = await getTranslationCache();
  return cache.entries[key] ?? null;
}

/**
 * Store a translation result in the bounded FIFO cache (max 200 entries).
 */
export async function setCachedTranslation(
  key: string,
  entry: CachedTranslationEntry,
): Promise<void> {
  const cache = await getTranslationCache();

  if (!(key in cache.entries)) {
    cache.order.push(key);
  }
  cache.entries[key] = entry;

  // FIFO eviction when exceeding MAX_CACHE_ENTRIES
  while (cache.order.length > MAX_CACHE_ENTRIES) {
    const oldestKey = cache.order.shift();
    if (oldestKey) {
      delete cache.entries[oldestKey];
    }
  }

  await chrome.storage.local.set({
    [STORAGE_KEYS.CACHE]: cache,
  });
}

export async function getCacheCount(): Promise<number> {
  const cache = await getTranslationCache();
  return cache.order.length;
}

export async function clearTranslationCache(): Promise<void> {
  await chrome.storage.local.set({
    [STORAGE_KEYS.CACHE]: { order: [], entries: {} } satisfies TranslationCache,
  });
}

export async function getSessionStats(): Promise<SessionCringeStats> {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.STATS);
  const raw = stored[STORAGE_KEYS.STATS] as
    | Partial<SessionCringeStats>
    | undefined;

  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_SESSION_STATS };
  }

  const postsDecoded =
    typeof raw.postsDecoded === 'number' &&
    Number.isFinite(raw.postsDecoded) &&
    raw.postsDecoded >= 0
      ? Math.floor(raw.postsDecoded)
      : 0;

  const totalCringeScore =
    typeof raw.totalCringeScore === 'number' &&
    Number.isFinite(raw.totalCringeScore) &&
    raw.totalCringeScore >= 0
      ? raw.totalCringeScore
      : 0;

  return { postsDecoded, totalCringeScore };
}

export async function recordDecodedPost(
  cringeScore: number,
): Promise<SessionCringeStats> {
  const clampedScore = Math.max(0, Math.min(100, Math.round(cringeScore)));
  const current = await getSessionStats();
  const updated: SessionCringeStats = {
    postsDecoded: current.postsDecoded + 1,
    totalCringeScore: current.totalCringeScore + clampedScore,
  };

  await chrome.storage.local.set({
    [STORAGE_KEYS.STATS]: updated,
  });

  return updated;
}

export async function resetSessionStats(): Promise<void> {
  await chrome.storage.local.set({
    [STORAGE_KEYS.STATS]: { ...DEFAULT_SESSION_STATS },
  });
}
