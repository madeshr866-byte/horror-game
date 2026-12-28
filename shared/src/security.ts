import { MAX_PLAYER_NAME_LENGTH } from './constants.js';

/** Placeholder profanity filter list — extend or replace with a curated word list in production. */
export const PROFANITY_PLACEHOLDER_LIST: readonly string[] = [
  'badword',
  'curseword',
  'slurplaceholder',
  'offensiveword',
];

/**
 * Sanitizes a user-supplied display name: trims, strips control/HTML/unsafe punctuation,
 * collapses whitespace, filters placeholder profanity words, and caps length.
 */
export function sanitizePlayerName(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  // Strip HTML tag markers into spaces, then keep letters, digits, spaces, hyphen, underscore, apostrophe.
  const cleaned = raw
    .replace(/<[^>]*>/g, ' ')
    .replace(/[<>&"'`\\/]/g, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[^a-zA-Z0-9 _'-]/g, '')
    .trim()
    .replace(/\s+/g, ' ');
  if (cleaned.length === 0) return fallback;

  let filtered = cleaned;
  for (const word of PROFANITY_PLACEHOLDER_LIST) {
    const regex = new RegExp(`\\b${word}\\b`, 'gi');
    filtered = filtered.replace(regex, '*'.repeat(word.length));
  }

  return filtered.slice(0, MAX_PLAYER_NAME_LENGTH);
}

/** Validates room code characters and length strictly to harden lookup endpoints. */
export function isValidRoomCodeFormat(raw: string): boolean {
  const normalized = raw.trim().toUpperCase();
  return /^[A-Z0-9]{4,8}$/.test(normalized);
}
