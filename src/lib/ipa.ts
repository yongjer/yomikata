// CMUdict ARPAbet -> General American IPA.
const VOWELS: Record<string, string> = {
  AA: 'ɑ', AE: 'æ', AH: 'ʌ', AO: 'ɔ', AW: 'aʊ', AY: 'aɪ', EH: 'ɛ', ER: 'ɝ', EY: 'eɪ',
  IH: 'ɪ', IY: 'i', OW: 'oʊ', OY: 'ɔɪ', UH: 'ʊ', UW: 'u',
};
const CONSONANTS: Record<string, string> = {
  B: 'b', CH: 'tʃ', D: 'd', DH: 'ð', F: 'f', G: 'ɡ', HH: 'h', JH: 'dʒ', K: 'k', L: 'l', M: 'm',
  N: 'n', NG: 'ŋ', P: 'p', R: 'ɹ', S: 's', SH: 'ʃ', T: 't', TH: 'θ', V: 'v', W: 'w', Y: 'j',
  Z: 'z', ZH: 'ʒ',
};
const CLUSTERS = new Set(
  ('P L,P R,B L,B R,T R,D R,K L,K R,G L,G R,F L,F R,TH R,SH R,T W,D W,K W,G W,S P,S T,S K,S M,S N,' +
    'S L,S W,S F,P Y,B Y,K Y,M Y,F Y,V Y,HH Y,S P R,S P L,S T R,S K R,S K W,S K Y,S P Y').split(','),
);

export function arpabetToIpa(phones: string): string {
  const p = phones.split(' ');
  const isVowel = (x: string) => /\d$/.test(x);
  const syllables = p.filter(isVowel).length;
  const marks: string[] = [];
  const sounds: string[] = [];
  let lastVowel = -1;
  p.forEach((x, i) => {
    if (!isVowel(x)) {
      sounds[i] = CONSONANTS[x] ?? '';
      return;
    }
    const stress = x.at(-1);
    const v = x.slice(0, -1);
    sounds[i] = stress === '0' && v === 'AH' ? 'ə' : stress === '0' && v === 'ER' ? 'ɚ' : (VOWELS[v] ?? '');
    if (syllables > 1 && stress !== '0') {
      // Put the mark before the longest onset English allows.
      let start = i;
      if (lastVowel < 0) start = 0;
      else if (start - 1 > lastVowel && p[start - 1] !== 'NG') {
        start--;
        while (start - 1 > lastVowel && CLUSTERS.has(p.slice(start - 1, i).join(' '))) start--;
      }
      marks[start] = stress === '1' ? 'ˈ' : 'ˌ';
    }
    lastVowel = i;
  });
  return sounds.map((s, i) => (marks[i] ?? '') + s).join('');
}
