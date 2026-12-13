import type { RoastTone } from './types';

/**
 * Normalize post text for consistent hashing across minor DOM whitespace differences.
 */
export function normalizePostText(text: unknown): string {
  if (typeof text !== 'string') {
    return '';
  }
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Fast, deterministic 53-bit string hash (cyrb53) suitable for cache keys.
 */
export function hashString(input: unknown, seed = 0): string {
  const safeInput = typeof input === 'string' ? input : '';
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;

  for (let i = 0; i < safeInput.length; i++) {
    const ch = safeInput.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }

  h1 =
    Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
    Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 =
    Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
    Math.imul(h1 ^ (h1 >>> 13), 3266489909);

  const combined = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  return combined.toString(36);
}

/**
 * Build a deterministic cache key from normalized post text and roast tone.
 */
export function buildCacheKey(postText: string, roastTone: RoastTone): string {
  const normalized = normalizePostText(postText);
  return `${roastTone}:${hashString(normalized)}`;
}
