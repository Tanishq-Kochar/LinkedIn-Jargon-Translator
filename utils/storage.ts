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

export const VALID_MODELS: readonly GeminiModel[] = [
  'gemini-3.5-flash-lite',
  'gemini-3.6-flash',
  'gemini-3.8-flash',
];

export const VALID_TONES: readonly RoastTone[] = ['mild', 'brutal', 'hr'];

function isValidCachedEntry(value: unknown): value is CachedTranslationEntry {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const candidate = value as Partial<CachedTranslationEntry>;
  const result = candidate.result;
  if (!result || typeof result !== 'object') {
    return false;
  }
  return (
    typeof result.plain_english === 'string' &&
    result.plain_english.trim().length > 0 &&
    typeof result.one_line_roast === 'string' &&
    result.one_line_roast.trim().length > 0 &&
    typeof result.cringe_score === 'number' &&
    Number.isFinite(result.cringe_score) &&
    Array.isArray(result.buzzwords_detected)
  );
}

/**
 * Retrieve extension settings from chrome.storage.local, falling back to defaults
 * if storage is unavailable or contains invalid values.
 */
export async function getSettings(): Promise<ExtensionSettings> {
  try {
    if (!chrome?.storage?.local) {
      return { ...DEFAULT_SETTINGS };
    }
    const stored = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
    const raw = stored?.[STORAGE_KEYS.SETTINGS] as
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
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/**
 * Persist sanitized user settings to chrome.storage.local.
 */
export async function saveSettings(
  settings: ExtensionSettings,
): Promise<ExtensionSettings> {
  const sanitized: ExtensionSettings = {
    apiKey: typeof settings?.apiKey === 'string' ? settings.apiKey.trim() : '',
    model: VALID_MODELS.includes(settings?.model)
      ? settings.model
      : DEFAULT_SETTINGS.model,
    roastTone: VALID_TONES.includes(settings?.roastTone)
      ? settings.roastTone
      : DEFAULT_SETTINGS.roastTone,
  };

  await chrome.storage.local.set({
    [STORAGE_KEYS.SETTINGS]: sanitized,
  });

  return sanitized;
}

/**
 * Load and validate the bounded FIFO translation cache from chrome.storage.local.
 */
export async function getTranslationCache(): Promise<TranslationCache> {
  try {
    if (!chrome?.storage?.local) {
      return { order: [], entries: {} };
    }
    const stored = await chrome.storage.local.get(STORAGE_KEYS.CACHE);
    const raw = stored?.[STORAGE_KEYS.CACHE] as
      | Partial<TranslationCache>
      | undefined;

    if (
      !raw ||
      typeof raw !== 'object' ||
      !Array.isArray(raw.order) ||
      !raw.entries ||
      typeof raw.entries !== 'object'
    ) {
      return { order: [], entries: {} };
    }

    const entries: Record<string, CachedTranslationEntry> = {};
    const order: string[] = [];
    const seen = new Set<string>();

    for (const key of raw.order) {
      if (typeof key !== 'string' || seen.has(key)) {
        continue;
      }
      const entry = (raw.entries as Record<string, unknown>)[key];
      if (isValidCachedEntry(entry)) {
        seen.add(key);
        order.push(key);
        entries[key] = entry;
      }
    }

    return { order, entries };
  } catch {
    return { order: [], entries: {} };
  }
}

/**
 * Look up a single cached translation entry by deterministic cache key.
 */
export async function getCachedTranslation(
  key: string,
): Promise<CachedTranslationEntry | null> {
  if (!key) {
    return null;
  }
  const cache = await getTranslationCache();
  return cache.entries[key] ?? null;
}

/**
 * Store a translation result in the bounded FIFO cache (max 200 entries).
 * Fails softly if chrome.storage.local is temporarily unavailable or full.
 */
export async function setCachedTranslation(
  key: string,
  entry: CachedTranslationEntry,
): Promise<void> {
  if (!key || !isValidCachedEntry(entry)) {
    return;
  }

  try {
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
  } catch {
    // Non-fatal: translation succeeded even if cache persistence failed
  }
}

/**
 * Return the current number of valid entries in the translation cache.
 */
export async function getCacheCount(): Promise<number> {
  const cache = await getTranslationCache();
  return cache.order.length;
}

/**
 * Reset the local translation cache to an empty state.
 */
export async function clearTranslationCache(): Promise<void> {
  try {
    if (!chrome?.storage?.local) {
      return;
    }
    await chrome.storage.local.set({
      [STORAGE_KEYS.CACHE]: {
        order: [],
        entries: {},
      } satisfies TranslationCache,
    });
  } catch {
    // Ignore storage clear errors
  }
}

/**
 * Read cumulative session toxicity statistics from chrome.storage.local.
 */
export async function getSessionStats(): Promise<SessionCringeStats> {
  try {
    if (!chrome?.storage?.local) {
      return { ...DEFAULT_SESSION_STATS };
    }
    const stored = await chrome.storage.local.get(STORAGE_KEYS.STATS);
    const raw = stored?.[STORAGE_KEYS.STATS] as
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
  } catch {
    return { ...DEFAULT_SESSION_STATS };
  }
}

/**
 * Increment decoded post count and cumulative cringe score (non-fatal on write failure).
 */
export async function recordDecodedPost(
  cringeScore: number,
): Promise<SessionCringeStats> {
  const safeScore = Number.isFinite(cringeScore) ? cringeScore : 0;
  const clampedScore = Math.max(0, Math.min(100, Math.round(safeScore)));
  const current = await getSessionStats();
  const updated: SessionCringeStats = {
    postsDecoded: current.postsDecoded + 1,
    totalCringeScore: current.totalCringeScore + clampedScore,
  };

  try {
    await chrome.storage.local.set({
      [STORAGE_KEYS.STATS]: updated,
    });
  } catch {
    // Non-fatal: do not disrupt translation response if stats write fails
  }

  return updated;
}

/**
 * Reset cumulative session toxicity statistics to zero.
 */
export async function resetSessionStats(): Promise<void> {
  try {
    if (!chrome?.storage?.local) {
      return;
    }
    await chrome.storage.local.set({
      [STORAGE_KEYS.STATS]: { ...DEFAULT_SESSION_STATS },
    });
  } catch {
    // Ignore storage reset errors
  }
}
