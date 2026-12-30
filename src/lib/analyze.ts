import type { Dict } from './dict';
import { HETERONYMS } from './heteronyms';
import { arpabetToIpa } from './ipa';
import { hasHan } from './lang';
import { AppError, SETUP_ERRORS, type Analysis, type Lang, type Note, type Reading, type Selected } from './types';

export type Ask = <T>(prompt: string, schema: object) => Promise<T>;

/** Lets settings problems reach the user; anything else means "speak it as written". */
function tolerate(e: unknown) {
  if (e instanceof AppError && SETUP_ERRORS.includes(e.code)) throw e;
}

const str = { type: 'string' };
const obj = (properties: Record<string, object>) => ({ type: 'object', properties, required: Object.keys(properties) });

/**
 * Without `confirm`, an English heteronym comes back `pending` at once: only the sentence is spoken,
 * so playback need not wait for the model to say which reading it is.
 */
export async function analyze(sel: Selected, lang: Lang, dict: Dict, ask: Ask, confirm = false): Promise<Analysis> {
  return lang === 'en' ? english(sel, dict, ask, confirm) : japanese(sel, dict, ask);
}

const sentenceOnly = (lang: Lang, speech: string, notes: Note[] = []): Analysis => ({
  lang, kind: 'sentence', readings: [], wordSpeech: null, sentenceSpeech: speech, notes,
});

async function english(sel: Selected, dict: Dict, ask: Ask, confirm: boolean): Promise<Analysis> {
  const word = sel.text.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  if (!word || /\s/.test(word)) return sentenceOnly('en', sel.text);
  const key = word.toLowerCase().replace(/’/g, "'");
  const labels = [...new Set((await dict.en(key)).map(arpabetToIpa))];
  const readings: Reading[] = labels.map((label) => ({ label, accents: [], chosen: labels.length === 1 }));
  const out: Analysis = {
    lang: 'en', kind: 'word', readings, wordSpeech: word, sentenceSpeech: sel.sentence,
    notes: labels.length ? [] : ['not-in-dictionary'],
  };
  if (labels.length > 1 && HETERONYMS.has(key)) {
    // Spoken alone these come out wrong too often; inside the sentence they were right 12/12.
    if (sel.sentence.trim() !== sel.text.trim()) {
      out.wordSpeech = null;
      out.notes.push('sentence-only');
    }
    if (!confirm) return { ...out, pending: true };
    try {
      const { ipa } = await ask<{ ipa: string }>(
        `In the sentence below, how is "${word}" pronounced in General American English? Choose one option.\nSentence: ${JSON.stringify(sel.sentence)}\nOptions: ${labels.join(', ')}`,
        obj({ ipa: { type: 'string', enum: labels } }),
      );
      for (const r of readings) r.chosen = r.label === ipa;
    } catch (e) {
      tolerate(e);
      out.notes.push('reading-unsure');
    }
  }
  return out;
}

const JA_WORD_MAX = 12;

async function japanese(sel: Selected, dict: Dict, ask: Ask): Promise<Analysis> {
  const text = sel.text;
  const inSentence = (speech: string) =>
    sel.sentence.slice(0, sel.offset) + speech + sel.sentence.slice(sel.offset + text.length);
  const word = (readings: Reading[], speech: string, notes: Note[], base?: string): Analysis => ({
    lang: 'ja', kind: 'word', readings, base, wordSpeech: speech, sentenceSpeech: inSentence(speech), notes,
  });

  const entries = await dict.ja(text);
  if (entries.length === 1) {
    return word([{ label: entries[0]!.kana, accents: entries[0]!.accents, chosen: true }], text, []);
  }
  if (entries.length > 1) {
    const readings = entries.map((e): Reading => ({ label: e.kana, accents: e.accents, chosen: false }));
    try {
      const { reading } = await ask<{ reading: string }>(
        `次の文の中の「${text}」の読みを、ひらがなだけで答えてください。\n文: ${sel.sentence}\n辞書にある読み: ${entries.map((e) => e.kana).join('、')}`,
        obj({ reading: str }),
      );
      const hit = readings.find((r) => r.label === reading);
      if (hit) hit.chosen = true;
      else readings.unshift({ label: reading, accents: [], chosen: true });
      return word(readings, reading, ['accent-by-label']);
    } catch (e) {
      tolerate(e);
      return word(readings, text, ['reading-unsure']);
    }
  }
  if (text.length > JA_WORD_MAX || /[\s、。！？!?「」]/.test(text)) return jaSentence(text, ask);

  // Not in the dictionary: an inflected form, a phrase, or a rare word.
  try {
    const a = await ask<{ is_single_word: boolean; reading: string; base: string; base_reading: string }>(
      `次の文の中の「${text}」について答えてください。is_single_word: 一語（活用形を含む）なら true、複数の語や句なら false。reading: そのままの読み（ひらがな）。base: 辞書形。base_reading: 辞書形の読み（ひらがな）。\n文: ${sel.sentence}`,
      obj({ is_single_word: { type: 'boolean' }, reading: str, base: str, base_reading: str }),
    );
    if (!a.is_single_word) return jaSentence(text, ask);
    const baseEntry = (await dict.ja(a.base)).find((e) => e.kana === a.base_reading);
    const readings: Reading[] = [{ label: a.reading, accents: [], chosen: true }];
    if (baseEntry && a.base !== text) readings.push({ label: a.base_reading, accents: baseEntry.accents, chosen: false });
    return word(readings, hasHan(text) ? a.reading : text, baseEntry ? [] : ['not-in-dictionary'], a.base);
  } catch (e) {
    tolerate(e);
    return word([], text, ['reading-unsure']);
  }
}

async function jaSentence(text: string, ask: Ask): Promise<Analysis> {
  if (!hasHan(text)) return sentenceOnly('ja', text);
  try {
    const { segments } = await ask<{ segments: { t: string; r: string; risky: boolean }[] }>(
      `次の日本語を語ごとに順番どおり分割し、各語に t（原文のまま）、r（文脈に合った読み、ひらがな）、risky を付けてください。risky は、文脈によって読みが変わる漢字語（例: 今日=きょう/こんにち、人気=にんき/ひとけ、市場=いちば/しじょう、上手=じょうず/かみて）のときだけ true。t をつなげると必ず原文と完全に一致すること。\n原文: ${text}`,
      obj({ segments: { type: 'array', items: obj({ t: str, r: str, risky: { type: 'boolean' } }) } }),
    );
    if (segments.map((s) => s.t).join('') !== text) return sentenceOnly('ja', text, ['reading-unsure']);
    return {
      ...sentenceOnly('ja', segments.map((s) => (s.risky && hasHan(s.t) ? s.r : s.t)).join('')),
      furigana: segments.map((s) => ({ t: s.t, r: hasHan(s.t) ? s.r : '' })),
    };
  } catch (e) {
    tolerate(e);
    return sentenceOnly('ja', text, ['reading-unsure']);
  }
}
