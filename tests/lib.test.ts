import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { moras, pitch } from '../src/lib/accent';
import { analyze, type Ask } from '../src/lib/analyze';
import { addCost, blocked } from '../src/lib/budget';
import { countAudio, getCached, idOf, putCached } from '../src/lib/cache';
import { find, parseJa, type Dict } from '../src/lib/dict';
import { hedged, RateLimit, sse } from '../src/lib/gemini';
import { HETERONYMS } from '../src/lib/heteronyms';
import { arpabetToIpa } from '../src/lib/ipa';
import { detectLang } from '../src/lib/lang';
import { costOf, TEXT, TTS, TTS_FALLBACK } from '../src/lib/pricing';
import { sentenceAround } from '../src/lib/selection';
import { getSpeech, type SpeechIO } from '../src/lib/speech';
import { AppError } from '../src/lib/types';

const en = readFileSync('public/dict/en.txt', 'utf8');
const ja = readFileSync('public/dict/ja.txt', 'utf8');
const dict: Dict = { en: async (w) => find(en, w), ja: async (w) => parseJa(find(ja, w)) };
const select = (sentence: string, text: string, pageLang = '') => ({ text, sentence, offset: sentence.indexOf(text), pageLang });
const never: Ask = async () => { throw new Error('should not ask'); };

describe('IPA', () => {
  it.each([
    ['R EH1 D', 'ɹɛd'], ['HH AH0 L OW1', 'həˈloʊ'], ['R AH0 K AO1 R D', 'ɹəˈkɔɹd'], ['R EH1 K ER0 D', 'ˈɹɛkɚd'],
    ['EH2 JH AH0 K EY1 SH AH0 N', 'ˌɛdʒəˈkeɪʃən'], ['IH0 K S T R IY1 M', 'ɪkˈstɹim'], ['S IH1 NG ER0', 'ˈsɪŋɚ'], ['AH0 B AW1 T', 'əˈbaʊt'],
  ])('%s', (arpa, ipa) => expect(arpabetToIpa(arpa)).toBe(ipa));
  it('has at least two readings for every listed heteronym', () => {
    const bad = [...HETERONYMS].filter((w) => new Set(find(en, w).map(arpabetToIpa)).size < 2);
    expect(bad).toEqual([]);
  });
});

describe('accent', () => {
  it('splits moras', () => expect(moras('きょうとっきゅーん')).toEqual(['きょ', 'う', 'と', 'っ', 'きゅ', 'ー', 'ん']));
  it('follows Tokyo accent rules', () => {
    expect(pitch('はし', 1)).toEqual([true, false]);
    expect(pitch('はし', 2)).toEqual([false, true]);
    expect(pitch('さくら', 0)).toEqual([false, true, true]);
    expect(pitch('たまご', 2)).toEqual([false, true, false]);
  });
});

describe('language', () => {
  it.each([
    [select('I read it.', 'read'), 'en'], [select('今日は雨。', '今日'), 'ja'], [select('市場', '市場', 'ja-JP'), 'ja'],
    [select('股票市場', '市場', 'zh-TW'), 'ask'], [select('123', '123'), null],
  ])('%o', (sel, lang) => expect(detectLang(sel)).toBe(lang));
});

describe('sentence', () => {
  it('finds the sentence and the offset', () => {
    const all = 'First one. I read  that book. Last.';
    const at = all.indexOf('read');
    expect(sentenceAround(all, at, at + 4)).toEqual({ text: 'read', sentence: 'I read  that book.', offset: 2 });
  });
  it('does not cross lines, and joins a selection that does', () => {
    expect(sentenceAround('Title\nBody text', 6, 10)?.sentence).toBe('Body text');
    expect(sentenceAround('Title\nBody text', 0, 10)).toEqual({ text: 'Title Body', sentence: 'Title Body', offset: 0 });
  });
  it('keeps only the surroundings of a very long line', () => {
    const all = 'word '.repeat(400) + 'lead ' + 'word '.repeat(400);
    const s = sentenceAround(all, 2000, 2004)!;
    expect(s.text).toBe('lead');
    expect(s.sentence.length).toBeLessThanOrEqual(300);
    expect(s.sentence.slice(s.offset, s.offset + 4)).toBe('lead');
    expect(s.sentence).toMatch(/^word .* word$/);
  });
  it('handles Japanese', () => {
    const all = '昨日は寝た。今日は雨だ。明日は晴れ。';
    expect(sentenceAround(all, 6, 8)).toEqual({ text: '今日', sentence: '今日は雨だ。', offset: 0 });
  });
});

describe('analyze English', () => {
  it('speaks an ordinary word without asking', async () => {
    const a = await analyze(select('The cat sat.', 'cat'), 'en', dict, never);
    expect(a).toMatchObject({ kind: 'word', wordSpeech: 'cat', notes: [], readings: [{ label: 'kæt', chosen: true }] });
  });
  it('does not treat free variants as heteronyms', async () => {
    const a = await analyze(select('Say hello.', 'hello'), 'en', dict, never);
    expect(a.wordSpeech).toBe('hello');
  });
  it('plays only the sentence for a heteronym and marks the reading', async () => {
    const a = await analyze(select('I read that book last year.', 'read'), 'en', dict, (async () => ({ ipa: 'ɹɛd' })) as Ask, true);
    expect(a.wordSpeech).toBeNull();
    expect(a.sentenceSpeech).toBe('I read that book last year.');
    expect(a.readings.filter((r) => r.chosen).map((r) => r.label)).toEqual(['ɹɛd']);
  });
});

it('lets an English heteronym play before its reading is confirmed', async () => {
  const a = await analyze(select('I read that book.', 'read'), 'en', dict, never);
  expect(a).toMatchObject({ pending: true, sentenceSpeech: 'I read that book.', wordSpeech: null });
});

describe('hedged', () => {
  const after = <T>(ms: number, v: T) => new Promise<T>((r) => setTimeout(r, ms, v));
  it('asks once when the answer is quick or an error', async () => {
    const quick = vi.fn(async () => 1);
    expect(await hedged(quick, 20)).toBe(1);
    const bad = vi.fn(async () => { throw new Error('no'); });
    await expect(hedged(bad, 20)).rejects.toThrow('no');
    await after(40, 0);
    expect([quick.mock.calls.length, bad.mock.calls.length]).toEqual([1, 1]);
  });
  it('asks again when slow and takes the first answer', async () => {
    let n = 0;
    expect(await hedged(() => (n++ ? after(5, 'second') : after(200, 'first')), 20)).toBe('second');
  });
});

describe('analyze Japanese', () => {
  it('speaks a single-reading word as written, with its accent', async () => {
    const a = await analyze(select('箸を使う。', '箸'), 'ja', dict, never);
    expect(a).toMatchObject({ wordSpeech: '箸', readings: [{ label: 'はし', accents: [1], chosen: true }] });
  });
  it('sends kana when the kanji has several readings', async () => {
    const a = await analyze(select('夜の校舎は人気がなくて不気味だ。', '人気'), 'ja', dict, (async () => ({ reading: 'ひとけ' })) as Ask);
    expect(a.wordSpeech).toBe('ひとけ');
    expect(a.sentenceSpeech).toBe('夜の校舎はひとけがなくて不気味だ。');
    expect(a.notes).toEqual(['accent-by-label']);
  });
  it('looks up the base form of an inflected word', async () => {
    const reply = { is_single_word: true, reading: 'たべなかった', base: '食べる', base_reading: 'たべる' };
    const a = await analyze(select('何も食べなかった。', '食べなかった'), 'ja', dict, (async () => reply) as Ask);
    expect(a).toMatchObject({ base: '食べる', wordSpeech: 'たべなかった' });
    expect(a.readings[1]).toMatchObject({ label: 'たべる', accents: [2] });
  });
  it('replaces only risky words in a sentence', async () => {
    const segments = [{ t: '今日', r: 'こんにち', risky: true }, { t: 'の', r: 'の', risky: false }, { t: '社会、変化。', r: 'しゃかい、へんか。', risky: false }];
    const s = '今日の社会、変化。';
    const a = await analyze(select(s, s), 'ja', dict, (async () => ({ segments })) as Ask);
    expect(a.sentenceSpeech).toBe('こんにちの社会、変化。');
    expect(a.furigana?.[0]).toEqual({ t: '今日', r: 'こんにち' });
  });
  it('reports settings problems instead of guessing', async () => {
    const ask: Ask = async () => { throw new AppError('cap-reached'); };
    await expect(analyze(select('今日は雨。', '今日'), 'ja', dict, ask)).rejects.toMatchObject({ code: 'cap-reached' });
  });
  it('falls back to the original when the model changed the text or failed', async () => {
    const s = '今日の社会、変化。';
    for (const ask of [async () => ({ segments: [{ t: '今日', r: 'きょう', risky: true }] }), async () => { throw new Error('x'); }]) {
      const a = await analyze(select(s, s), 'ja', dict, ask as Ask);
      expect(a).toMatchObject({ sentenceSpeech: s, notes: ['reading-unsure'] });
    }
  });
});

describe('speech flow', () => {
  const usage = { input: 1, output: 25 };
  const io = (stream: SpeechIO['stream'], stored: Record<string, Blob> = {}) => ({
    get: async (m: string) => stored[m], put: vi.fn(async (m: string, b: Blob) => void (stored[m] = b)),
    stream: vi.fn(stream), wait: vi.fn(async () => {}), onCost: vi.fn(),
  });
  const audio = new Blob(['x']);
  const ok = async () => ({ audio, usage, complete: true });

  it('calls the API once, then uses the cache', async () => {
    const x = io(ok);
    expect(await getSpeech(null, x)).toMatchObject({ cached: false, fallback: false });
    expect(await getSpeech(null, x)).toMatchObject({ cached: true });
    expect(x.stream).toHaveBeenCalledTimes(1);
    expect(x.onCost).toHaveBeenCalledTimes(1);
  });
  it('switches to the fallback voice when the daily quota is gone', async () => {
    const x = io(async (m) => { if (m === TTS) throw new RateLimit(13347); return ok(); });
    expect(await getSpeech(null, x)).toMatchObject({ fallback: true });
    expect(x.stream.mock.calls.map((c) => c[0])).toEqual([TTS, TTS_FALLBACK]);
    expect(x.wait).not.toHaveBeenCalled();
  });
  it('waits and retries once on the per-minute limit', async () => {
    let n = 0;
    const x = io(async () => { if (!n++) throw new RateLimit(7); return ok(); });
    expect(await getSpeech(null, x)).toMatchObject({ fallback: false });
    expect(x.wait).toHaveBeenCalledWith(7);
  });
  it('sends nothing when blocked, but still plays cached audio', async () => {
    const x = io(ok);
    await expect(getSpeech('cap-reached', x)).rejects.toMatchObject({ code: 'cap-reached' });
    expect(x.stream).not.toHaveBeenCalled();
    expect(await getSpeech('cap-reached', io(ok, { [TTS_FALLBACK]: audio }))).toMatchObject({ cached: true, fallback: true });
  });
  it('replays fallback audio without trying the main voice again', async () => {
    const x = io(ok, { [TTS_FALLBACK]: audio });
    expect(await getSpeech(null, x)).toMatchObject({ cached: true, fallback: true });
    expect(x.stream).not.toHaveBeenCalled();
  });
  it('records the cost of an answer without audio', async () => {
    const x = io(async () => ({ audio: null, usage, complete: true }));
    await expect(getSpeech(null, x)).rejects.toMatchObject({ code: 'api' });
    expect(x.onCost).toHaveBeenCalledTimes(1);
  });
  it('does not cache a broken stream', async () => {
    const x = io(async () => ({ audio, usage, complete: false }));
    await getSpeech(null, x);
    expect(x.put).not.toHaveBeenCalled();
  });
  it('reports quota when both voices are exhausted', async () => {
    await expect(getSpeech(null, io(async () => { throw new RateLimit(9999); }))).rejects.toMatchObject({ code: 'quota' });
  });
});

describe('money', () => {
  let data: Record<string, any>;
  beforeEach(() => {
    data = {};
    vi.stubGlobal('chrome', { storage: { local: {
      get: async (k: string | string[]) => Object.fromEntries([k].flat().filter((x) => x in data).map((x) => [x, structuredClone(data[x])])),
      set: async (o: object) => void Object.assign(data, structuredClone(o)),
    } } });
  });
  it('uses the price in force on the day', () => {
    const u = { input: 0, output: 1e6 };
    expect(costOf(TTS, u, new Date('2026-12-31'))).toBe(9);
    expect(costOf(TTS, u, new Date('2027-01-02'))).toBe(18);
    expect(costOf(TEXT, u, new Date('2027-01-02'))).toBe(7.5);
  });
  it('blocks without a key, without a cap, and at the cap', async () => {
    expect(await blocked()).toBe('no-key');
    data.key = 'k';
    expect(await blocked()).toBe('no-cap');
    data.cap = 1;
    expect(await blocked()).toBeNull();
    await addCost(1);
    expect(await blocked()).toBe('cap-reached');
    data.spend.month = '2000-01';
    expect(await blocked()).toBeNull();
  });
  it('does not lose concurrent costs', async () => {
    data.cap = 100;
    await Promise.all(Array.from({ length: 20 }, () => addCost(1)));
    expect(data.spend.usd).toBe(20);
  });
});

describe('cache', () => {
  it('drops the oldest audio past the limit', async () => {
    for (let i = 0; i < 5; i++) {
      await putCached('audio', `id${i}`, i, 3);
      await new Promise((r) => setTimeout(r, 2));
    }
    expect(await countAudio()).toBe(3);
    expect(await getCached('audio', 'id0')).toBeUndefined();
    expect(await getCached('audio', 'id4')).toBe(4);
  });
  it('gives different parts different ids', async () => {
    const ids = await Promise.all([idOf('a', 'bc'), idOf('ab', 'c'), idOf('a', 'bc', '')]);
    expect(new Set(ids).size).toBe(3);
  });
});

it('parses an event stream split at any byte', async () => {
  const bytes = new TextEncoder().encode('event: a\ndata: {"v":"日本"}\n\ndata: {"v":2}\n\ndata: [DONE]\n\n');
  for (const size of [1, 7, 1000]) {
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        for (let i = 0; i < bytes.length; i += size) c.enqueue(bytes.slice(i, i + size));
        c.close();
      },
    });
    const got = [];
    for await (const e of sse(body)) got.push(e.v);
    expect(got).toEqual(['日本', 2]);
  }
});
