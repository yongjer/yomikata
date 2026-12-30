import type { Selected } from './types';

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー、。！？「」]/u;
const SKIP = 'rt, rp, script, style, noscript, template';

/** Collects readable text: collapses whitespace, and drops it between CJK characters. */
class Collector {
  out = '';
  private space = false;
  push(c: string) {
    if (/\s/.test(c)) {
      this.space = true;
      return;
    }
    const last = this.out.at(-1);
    if (this.space && last && last !== '\n' && !(CJK.test(last) && CJK.test(c))) this.out += ' ';
    this.space = false;
    this.out += c;
  }
  newline() {
    this.space = false;
    if (this.out && !this.out.endsWith('\n')) this.out += '\n';
  }
}

/** Longest context to keep: enough to choose a reading, short enough to speak. */
const MAX_SENTENCE = 300;

/** Cuts text without sentence marks down to the part around the selection, at a space or punctuation. */
function clip(sentence: string, offset: number, length: number): { sentence: string; offset: number } {
  if (sentence.length <= Math.max(MAX_SENTENCE, length)) return { sentence, offset };
  const side = Math.max(0, (MAX_SENTENCE - length) >> 1);
  let from = Math.max(0, offset - side);
  let to = Math.min(sentence.length, offset + length + side);
  const edge = /[\s、,;:，；：]/;
  if (from > 0) {
    const at = [...sentence.slice(from, offset)].findIndex((c) => edge.test(c));
    if (at >= 0) from += at + 1;
  }
  if (to < sentence.length) {
    let at = to;
    while (at > offset + length && !edge.test(sentence[at - 1]!)) at--;
    if (at > offset + length) to = at;
  }
  const raw = sentence.slice(from, to);
  const lead = raw.length - raw.trimStart().length;
  return { sentence: raw.trim(), offset: offset - from - lead };
}

/** Finds the sentence that contains out[start, end). A selection over several lines is its own sentence. */
export function sentenceAround(all: string, start: number, end: number): Omit<Selected, 'pageLang'> | null {
  while (start < end && /\s/.test(all[start]!)) start++;
  while (end > start && /\s/.test(all[end - 1]!)) end--;
  const text = all.slice(start, end);
  if (!text) return null;
  if (text.includes('\n')) {
    const flat = text.replace(/\n+/g, ' ');
    return { text: flat, sentence: flat, offset: 0 };
  }
  const from = all.lastIndexOf('\n', start) + 1;
  const to = all.indexOf('\n', end);
  const line = all.slice(from, to < 0 ? undefined : to);
  const a = start - from;
  const b = end - from;
  let first = -1;
  let last = -1;
  for (const s of new Intl.Segmenter(undefined, { granularity: 'sentence' }).segment(line)) {
    const stop = s.index + s.segment.length;
    if (stop > a && first < 0) first = s.index;
    if (s.index < b) last = stop;
  }
  const raw = line.slice(first, last);
  const lead = raw.length - raw.trimStart().length;
  return { text, ...clip(raw.trim(), a - first - lead, text.length) };
}

function blockOf(node: Node): Element {
  let e = node.parentElement;
  while (e?.parentElement && /^(inline|contents|ruby)/.test(getComputedStyle(e).display)) e = e.parentElement;
  return e ?? document.documentElement;
}

function fromRange(range: Range): Omit<Selected, 'pageLang'> | null {
  const common = range.commonAncestorContainer;
  const root = common instanceof Element && !/^(inline|contents|ruby)/.test(getComputedStyle(common).display) ? common : blockOf(common);
  // Over several blocks the selection is its own sentence, so text outside it need not be read.
  const several = blockOf(range.startContainer) !== blockOf(range.endContainer);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, (n) => {
    if (several && !range.intersectsNode(n)) return NodeFilter.FILTER_REJECT;
    if (n instanceof Element && (n.matches(SKIP) || getComputedStyle(n).display === 'none')) return NodeFilter.FILTER_REJECT;
    return NodeFilter.FILTER_ACCEPT;
  });
  const c = new Collector();
  let start = -1;
  let end = -1;
  let block: Element | null = null;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n instanceof Element) {
      if (n.localName === 'br') c.newline();
      continue;
    }
    const b = blockOf(n);
    if (block && b !== block) c.newline();
    block = b;
    const data = n.nodeValue ?? '';
    const touched = range.intersectsNode(n);
    const lo = !touched ? Infinity : n === range.startContainer ? range.startOffset : 0;
    const hi = !touched ? -1 : n === range.endContainer ? range.endOffset : data.length;
    for (let i = 0; i < data.length; i++) {
      const before = c.out.length;
      c.push(data[i]!);
      if (c.out.length > before && i >= lo && i < hi) {
        if (start < 0) start = c.out.length - 1;
        end = c.out.length;
      }
    }
  }
  return start < 0 ? null : sentenceAround(c.out, start, end);
}

/** Reads the current selection, including inside text boxes, with the box to anchor the panel to. */
export function readSelection(): { sel: Selected; rect: DOMRect } | null {
  const active = document.activeElement;
  const pageLang = active?.closest('[lang]')?.getAttribute('lang') ?? document.documentElement.lang ?? '';
  if (active instanceof HTMLTextAreaElement || (active instanceof HTMLInputElement && active.type !== 'password')) {
    const { selectionStart: a, selectionEnd: b, value } = active;
    if (a !== null && b !== null && b > a) {
      const found = sentenceAround(value, a, b);
      return found && { sel: { ...found, pageLang }, rect: active.getBoundingClientRect() };
    }
  }
  const s = getSelection();
  if (!s?.rangeCount || s.isCollapsed) return null;
  const range = s.getRangeAt(0);
  const found = fromRange(range);
  const near = range.startContainer.parentElement?.closest('[lang]')?.getAttribute('lang');
  return found && { sel: { ...found, pageLang: near ?? pageLang }, rect: range.getBoundingClientRect() };
}
