// USD per million tokens. Source: https://ai.google.dev/gemini-api/docs/pricing (read 2026-12-30).
// When Google changes a price, add a row; the latest row whose `from` has passed applies.
interface Price { from: string; input: number; output: number }

export const TTS = 'gemini-3.8-flash-tts';
export const TTS_FALLBACK = 'gemini-3.8-flash-lite-tts';
export const TEXT = 'gemini-3.8-flash';

const PRICES: Record<string, Price[]> = {
  [TTS]: [
    { from: '2026-01-01', input: 0.5, output: 9 },
    { from: '2027-01-01', input: 1, output: 18 },
  ],
  [TTS_FALLBACK]: [
    { from: '2026-01-01', input: 0.5, output: 6 },
    { from: '2027-01-01', input: 1, output: 12 },
  ],
  [TEXT]: [
    { from: '2026-01-01', input: 0.75, output: 3.75 },
    { from: '2027-01-01', input: 1.5, output: 7.5 },
  ],
};

export interface Usage { input: number; output: number }

export function costOf(model: string, usage: Usage, now = new Date()): number {
  const price = PRICES[model]?.filter((p) => now >= new Date(p.from)).at(-1);
  if (!price) throw new Error(`No price for ${model}`);
  return (usage.input * price.input + usage.output * price.output) / 1e6;
}
