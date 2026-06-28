import type { PoemForm } from '../types';

/**
 * Information about a recognized 近体诗 form, keyed by its exact character count.
 */
export interface PoemFormInfo {
  form: PoemForm;
  label: string;   // e.g. 五言绝句
  lines: number;   // 4 or 8
  perLine: number; // 5 or 7
}

/**
 * The four supported forms map to exactly one Chinese-character count each, so
 * an input whose character count matches one of these is almost certainly a
 * complete poem rather than free-form prose:
 *   五言绝句 = 4 × 5 = 20    七言绝句 = 4 × 7 = 28
 *   五言律诗 = 8 × 5 = 40    七言律诗 = 8 × 7 = 56
 */
export const FORM_BY_COUNT: Record<number, PoemFormInfo> = {
  20: { form: '5-jueju', label: '五言绝句', lines: 4, perLine: 5 },
  28: { form: '7-jueju', label: '七言绝句', lines: 4, perLine: 7 },
  40: { form: '5-lushi', label: '五言律诗', lines: 8, perLine: 5 },
  56: { form: '7-lushi', label: '七言律诗', lines: 8, perLine: 7 },
};

/** Upper bound (in Chinese characters) for prose we will offer to convert. */
export const PROSE_CHAR_LIMIT = 200;

export type Intent =
  | { kind: 'empty' }
  | { kind: 'poem'; charCount: number; formInfo: PoemFormInfo }
  | { kind: 'prose'; charCount: number }
  | { kind: 'too-long'; charCount: number; limit: number };

/** Counts only Chinese characters, ignoring punctuation, whitespace and latin text. */
export function countChinese(text: string): number {
  return (text.match(/[一-龥]/g) || []).length;
}

/**
 * Decides what the user most likely wants based on what they typed:
 * - an exact 20/28/40/56-character count → treat as a poem to be 格律-checked
 * - anything else within the prose limit → offer AI poem generation
 * - over the limit → ask the user to trim
 */
export function detectIntent(text: string): Intent {
  const charCount = countChinese(text);
  if (charCount === 0) return { kind: 'empty' };

  const formInfo = FORM_BY_COUNT[charCount];
  if (formInfo) return { kind: 'poem', charCount, formInfo };

  if (charCount > PROSE_CHAR_LIMIT) {
    return { kind: 'too-long', charCount, limit: PROSE_CHAR_LIMIT };
  }
  return { kind: 'prose', charCount };
}
