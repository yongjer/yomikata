export type Lang = 'en' | 'ja';

/** One dictionary pronunciation. `label` is IPA for English, kana for Japanese. */
export interface Reading {
  label: string;
  /** Japanese pitch accent positions (0 = flat). Empty when unknown. */
  accents: number[];
  chosen: boolean;
}

export interface Selected {
  text: string;
  /** The sentence around the selection; equals `text` when a sentence was selected. */
  sentence: string;
  /** Offset of `text` inside `sentence`. */
  offset: number;
  pageLang: string;
}

export type Note = 'accent-by-label' | 'not-in-dictionary' | 'sentence-only' | 'reading-unsure';

export interface Analysis {
  lang: Lang;
  kind: 'word' | 'sentence';
  readings: Reading[];
  /** Dictionary form, when the selection is an inflected Japanese word. */
  base?: string;
  /** Kana above the text, for Japanese sentences. */
  furigana?: { t: string; r: string }[];
  /** TTS input for the word button; null when only the sentence is reliable. */
  wordSpeech: string | null;
  sentenceSpeech: string;
  notes: Note[];
  /** The speech is settled but which reading applies is not; analyze again with `confirm`. */
  pending?: boolean;
}

export type ErrorCode =
  | 'no-key' | 'no-cap' | 'cap-reached' | 'bad-key' | 'too-long' | 'unsupported'
  | 'needs-lang' | 'quota' | 'network' | 'api' | 'cancelled';

/** Problems the user has to fix in the settings; retrying or guessing would not help. */
export const SETUP_ERRORS: ErrorCode[] = ['no-key', 'no-cap', 'cap-reached', 'bad-key'];

export type Failable = { ok: false; error: ErrorCode };

export class AppError extends Error {
  constructor(readonly code: ErrorCode, detail = '') {
    super(detail || code);
  }
}
