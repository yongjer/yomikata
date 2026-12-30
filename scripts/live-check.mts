// Runs the 24 heteronym cases against the real API and saves the audio for listening.
// Usage: GEMINI_API_KEY=... node scripts/live-check.mts <output dir>. Uses about 36 of the 100 daily TTS requests.
// TEXT_ONLY=1 checks only the readings and their timing.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';

const CASES: ['en' | 'ja', string, string, string][] = [
  ['en', 'read', 'I read that book last year.', 'ɹɛd'], ['en', 'read', 'I read a book every night before bed.', 'ɹid'],
  ['en', 'lead', 'The old pipes were made of lead.', 'lɛd'], ['en', 'lead', 'She will lead the team tomorrow.', 'lid'],
  ['en', 'live', 'We watched a live concert on TV.', 'laɪv'], ['en', 'live', 'They live in a small town.', 'lɪv'],
  ['en', 'wind', 'The wind blew the door open.', 'wɪnd'], ['en', 'wind', 'Please wind the clock every morning.', 'waɪnd'],
  ['en', 'tear', 'A tear rolled down her cheek.', 'tɪɹ'], ['en', 'tear', 'Be careful not to tear the paper.', 'tɛɹ'],
  ['en', 'bass', 'He caught a huge bass in the lake.', 'bæs'], ['en', 'bass', 'He plays the bass in a rock band.', 'beɪs'],
  ['ja', '今日', '今日は雨が降っています。', 'きょう'], ['ja', '今日', '今日の日本社会は多くの課題を抱えている。', 'こんにち'],
  ['ja', '人気', 'この店はとても人気がある。', 'にんき'], ['ja', '人気', '夜の校舎は人気がなくて不気味だ。', 'ひとけ'],
  ['ja', '辛い', 'このカレーは辛いけど美味しい。', 'からい'], ['ja', '辛い', '失恋して辛い毎日を送っている。', 'つらい'],
  ['ja', '市場', '朝、魚の市場で新鮮な鮪を買った。', 'いちば'], ['ja', '市場', '株式市場は大きく値下がりした。', 'しじょう'],
  ['ja', '上手', '彼女は歌がとても上手だ。', 'じょうず'], ['ja', '上手', '役者が舞台の上手から登場した。', 'かみて'],
  ['ja', '一日', '昨日は一日中寝ていた。', 'いちにち'], ['ja', '一日', '来月の一日に引っ越します。', 'ついたち'],
];
const key = process.env.GEMINI_API_KEY;
const out = process.argv[2];
if (!key || !out) throw new Error('usage: GEMINI_API_KEY=... node scripts/live-check.mts <output dir>');
mkdirSync(out, { recursive: true });

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const lib = (name: string) => vite.ssrLoadModule(`/src/lib/${name}.ts`);
const [{ analyze }, { find, parseJa }, { askJson, hedged, streamSpeech, RateLimit }, { wav }, { costOf, TEXT, TTS, TTS_FALLBACK }] =
  (await Promise.all(['analyze', 'dict', 'gemini', 'wav', 'pricing'].map(lib))) as any;
const [en, ja] = ['en', 'ja'].map((l) => readFileSync(`public/dict/${l}.txt`, 'utf8'));
const dict = { en: async (w: string) => find(en, w), ja: async (w: string) => parseJa(find(ja, w)) };
let usd = 0;
const ask = async (prompt: string, schema: object) => {
  return hedged(async () => {
    const { value, usage } = await askJson(key, prompt, schema);
    usd += costOf(TEXT, usage);
    return value;
  });
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let model = process.env.TTS_MODEL ?? TTS;
async function speak(file: string, text: string, style?: string): Promise<number> {
  if (process.env.TEXT_ONLY) return 0;
  for (;;) {
    const chunks: Uint8Array[] = [];
    const t = Date.now();
    let first = 0;
    try {
      const { usage } = await streamSpeech(key, model, text, style, (c: Uint8Array) => { first ||= Date.now() - t; chunks.push(c); });
      usd += costOf(model, usage);
      writeFileSync(`${out}/${file}.wav`, new Uint8Array(await wav(chunks).arrayBuffer()));
      return first;
    } catch (e: any) {
      if (!(e instanceof RateLimit)) throw e;
      if (!e.daily) await sleep(e.waitSeconds * 1000 + 500);
      else if (model === TTS) model = TTS_FALLBACK;
      else throw e;
    }
  }
}
const rows: string[] = [];
for (const [i, [lang, text, sentence, want]] of CASES.entries()) {
  const t = Date.now();
  const a = await analyze({ text, sentence, offset: sentence.indexOf(text), pageLang: lang }, lang, dict, ask, true);
  const thinking = Date.now() - t;
  const got = a.readings.find((r: any) => r.chosen)?.label;
  const speech = a.wordSpeech ?? a.sentenceSpeech;
  const style = a.wordSpeech ? 'clear dictionary-style reading' + (lang === 'ja' ? ', standard Tokyo accent' : '') : undefined;
  const first = await speak(`${String(i).padStart(2, '0')}_${lang}_${want}`, speech, style);
  let extra = '';
  if (lang === 'ja') {
    // The same sentence selected as a whole.
    const s0 = Date.now();
    const s = await analyze({ text: sentence, sentence, offset: 0, pageLang: 'ja' }, 'ja', dict, ask);
    const took = Date.now() - s0;
    const f = await speak(`${String(i).padStart(2, '0')}_ja_${want}_sentence`, s.sentenceSpeech);
    const seg = s.furigana?.find((x: any) => x.t.includes(text));
    extra = ` | sentence ${took}+${f}ms ${seg ? `${seg.t}=${seg.r}` : 'no segment'} -> ${s.sentenceSpeech} ${s.notes}`;
  }
  rows.push(`${got === want ? 'ok  ' : 'BAD '} ${text} want ${want} got ${got} | ${thinking}+${first}ms -> ${speech}${extra}`);
  console.log(rows.at(-1));
}
console.log(`${rows.filter((r) => r.startsWith('ok')).length}/${CASES.length} readings right; last voice ${model}; about ${usd.toFixed(4)} USD`);
await vite.close();
