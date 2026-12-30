import type { Lang, Selected } from './types';

const KANA = /[ぁ-ゟァ-ヺーｦ-ﾟ]/;
const HAN = /\p{Script=Han}/u;
const LATIN = /\p{Script=Latin}/u;

/** 'ask' means Han characters only, on a page that does not say it is Japanese. */
export function detectLang({ text, sentence, pageLang }: Selected): Lang | 'ask' | null {
  if (KANA.test(text)) return 'ja';
  if (HAN.test(text)) return KANA.test(sentence) || /^ja\b/i.test(pageLang) ? 'ja' : 'ask';
  return LATIN.test(text) ? 'en' : null;
}

export const hasHan = (s: string) => HAN.test(s);
