// Rebuilds public/dict/*.txt from pinned upstream commits. Run: npm run dict
import { mkdir, writeFile } from 'node:fs/promises';

const CMUDICT = 'https://raw.githubusercontent.com/cmusphinx/cmudict/74790861f652b15e4ac49015a90074ad62a27690/cmudict.dict';
const KANJIUM = 'https://raw.githubusercontent.com/mvf/kanjium/8a0cdaa16d64a281a2048de2eee2ec5e3a440fa6/data/source_files/raw/accents.txt';

const get = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.text();
};
const group = (pairs) => {
  const m = new Map();
  for (const [k, v] of pairs) {
    const list = m.get(k) ?? m.set(k, []).get(k);
    if (!list.includes(v)) list.push(v);
  }
  // Leading newline: lookups search for "\nword\t".
  return '\n' + [...m].map(([k, v]) => `${k}\t${v.join('|')}`).join('\n') + '\n';
};

const en = (await get(CMUDICT)).split('\n').filter(Boolean).map((line) => {
  const [head, ...phones] = line.replace(/ #.*/, '').trim().split(/\s+/);
  return [head.replace(/\(\d+\)$/, ''), phones.join(' ')];
});
// Upstream accents look like "0,2" or "(副)1,(形動)0"; keep the numbers only.
const ja = (await get(KANJIUM)).split('\n').filter(Boolean).map((line) => {
  const [word, reading, accent] = line.trimEnd().split('\t');
  return [word, `${reading || word}:${(accent.match(/\d+/g) ?? []).join(',')}`];
});
await mkdir('public/dict', { recursive: true });
await writeFile('public/dict/en.txt', group(en));
await writeFile('public/dict/ja.txt', group(ja));
console.log(`en ${en.length} rows, ja ${ja.length} rows`);
