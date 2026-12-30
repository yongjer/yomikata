import type { Usage } from './pricing';
import type { Analysis, ErrorCode, Failable, Lang, Selected } from './types';

/** Panel -> service worker. */
export type PanelMessage =
  | { type: 'analyze'; sel: Selected; lang?: Lang; confirm?: boolean }
  | { type: 'speak'; text: string; lang: Lang; word: boolean; slow: boolean }
  | { type: 'stop' }
  | { type: 'options' };
export type AnalyzeReply = { ok: true; analysis: Analysis } | Failable;
export type SpeakReply = { ok: true; fallback: boolean; nearCap: boolean } | Failable;

/** Service worker -> offscreen page. */
export type OffscreenMessage =
  | { target: 'offscreen'; type: 'play'; text: string; style?: string; slow: boolean; key: string; blocked: ErrorCode | null; tabId?: number }
  | { target: 'offscreen'; type: 'stop' };
export type PlayReply = { ok: true; fallback: boolean } | Failable;

/** Offscreen page -> service worker. */
export type OffscreenEvent =
  | { type: 'cost'; model: string; usage: Usage }
  | { type: 'waiting'; seconds: number; tabId?: number };

export const MAX_CHARS = 600;
