// Lookups scan the packaged text directly, so there is nothing to import at install time.
const texts = new Map<string, Promise<string>>();

function load(file: string): Promise<string> {
  let t = texts.get(file);
  if (!t) {
    t = fetch(chrome.runtime.getURL(`/dict/${file}`)).then((r) => r.text());
    t.catch(() => texts.delete(file));
    texts.set(file, t);
  }
  return t;
}

export function find(text: string, key: string): string[] {
  if (!key || /[\t\n]/.test(key)) return [];
  const needle = `\n${key}\t`;
  const at = text.indexOf(needle);
  if (at < 0) return [];
  const from = at + needle.length;
  return text.slice(from, text.indexOf('\n', from)).split('|');
}

export interface Dict {
  /** ARPAbet variants. */
  en(word: string): Promise<string[]>;
  ja(word: string): Promise<{ kana: string; accents: number[] }[]>;
}

export const parseJa = (rows: string[]) =>
  rows.map((row) => {
    const [kana = '', accents = ''] = row.split(':');
    return { kana, accents: accents ? accents.split(',').map(Number) : [] };
  });

export const dict: Dict = {
  en: async (w) => find(await load('en.txt'), w),
  ja: async (w) => parseJa(find(await load('ja.txt'), w)),
};
