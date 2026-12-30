import { moras, pitch } from '../lib/accent';
import type { AnalyzeReply, OffscreenEvent, PanelMessage, SpeakReply } from '../lib/messages';
import { readSelection } from '../lib/selection';
import { SETUP_ERRORS, type Analysis, type ErrorCode, type Lang, type Reading, type Selected } from '../lib/types';

const CSS = `
:host { all: initial; position: fixed; z-index: 2147483647; }
.box { box-sizing: border-box; width: max-content; min-width: 220px; max-width: min(420px, calc(100vw - 16px)); max-height: 60vh; overflow: auto;
  padding: 10px 12px; border-radius: 10px; border: 1px solid #8885; background: #fff; color: #1b1b1f;
  box-shadow: 0 6px 24px #0003; font: 15px/1.6 system-ui, "Noto Sans TC", "Noto Sans JP", sans-serif; }
.text { font-weight: 600; margin-inline-end: 24px; overflow-wrap: anywhere; }
.ruby { line-height: 2.2; font-weight: 400; } rt { font-size: .65em; color: #555; }
.close { position: absolute; top: 4px; right: 6px; border: 0; background: none; color: inherit; font-size: 18px; cursor: pointer; padding: 2px 6px; }
ul { list-style: none; margin: 4px 0; padding: 0; } li { color: #666; margin-top: 8px; line-height: 1.35; } li.on { color: inherit; font-weight: 600; }
.used { font-size: .75em; font-weight: 400; margin-inline-start: 6px; padding: 0 6px; border-radius: 8px; background: #2563eb22; }
.kana { margin-inline-end: 10px; white-space: nowrap; }
.m { border-top: 2px solid transparent; padding: 1px 0 0; } .m.h { border-top-color: #d33; } .m.d { border-right: 2px solid #d33; }
.row { display: flex; align-items: center; gap: 6px; margin-top: 6px; } .row span { min-width: 3em; color: #666; font-size: .85em; }
button.act { font: inherit; font-size: .9em; padding: 2px 12px; border-radius: 8px; border: 1px solid #8886; background: #f3f4f6; color: inherit; cursor: pointer; }
button:focus-visible { outline: 2px solid #2563eb; outline-offset: 1px; }
.note { font-size: .8em; color: #666; margin-top: 4px; } .status { font-size: .85em; margin-top: 4px; min-height: 1.3em; } .status.bad { color: #b91c1c; }
@media (prefers-color-scheme: dark) {
  .box { background: #1f2024; color: #eee; } li, .note, rt, .row span { color: #aaa; } button.act { background: #2e3036; } .status.bad { color: #fca5a5; }
}`;

const t = (name: string, ...args: string[]) => chrome.i18n.getMessage(name.replace(/-/g, '_'), args);
const send = <T>(m: PanelMessage) => chrome.runtime.sendMessage(m) as Promise<T>;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

function kana(reading: Reading): HTMLElement {
  const wrap = el('span');
  const shapes = reading.accents.length ? reading.accents : [null];
  for (const accent of shapes) {
    const word = el('span', 'kana');
    const high = accent === null ? [] : pitch(reading.label, accent);
    moras(reading.label).forEach((m, i) => {
      const drop = accent !== null && accent > 0 && i === accent - 1;
      word.append(el('span', `m${high[i] ? ' h' : ''}${drop ? ' d' : ''}`, m));
    });
    if (accent !== null) word.append(` [${accent}]`);
    wrap.append(word);
  }
  return wrap;
}

export default defineUnlistedScript(() => {
  const g = globalThis as any;
  g.__yomikata?.dispose();

  let host: HTMLElement | null = null;
  let box: HTMLElement;
  let status: HTMLElement;

  function close() {
    if (!host) return;
    host.remove();
    host = null;
    void send({ type: 'stop' }).catch(() => {});
  }

  function open(rect: DOMRect | null, title: string) {
    speaking++;
    host?.remove();
    host = document.createElement('yomikata-panel');
    const root = host.attachShadow({ mode: 'open' });
    box = el('div', 'box');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Yomikata');
    const x = el('button', 'close', '×');
    x.ariaLabel = t('close');
    x.onclick = close;
    status = el('div', 'status');
    status.setAttribute('role', 'status');
    box.append(x, el('div', 'text', title), status);
    root.append(el('style', '', CSS), box);
    document.documentElement.append(host);
    place(rect);
  }

  function place(rect: DOMRect | null) {
    if (!host) return;
    const { offsetWidth: w, offsetHeight: h } = box;
    const r = rect ?? new DOMRect(innerWidth - w - 16, 8, 0, 0);
    const below = r.bottom + 8 + h <= innerHeight;
    host.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`;
    host.style.top = `${Math.max(8, below ? r.bottom + 8 : Math.min(r.top - h - 8, innerHeight - h - 8))}px`;
  }

  function say(text: string, bad = false) {
    status.textContent = text;
    status.classList.toggle('bad', bad);
  }

  function fail(error: ErrorCode, retry?: () => void) {
    say(t(`error_${error}`), true);
    const button = (label: string, act: () => void) => {
      const b = el('button', 'act', label);
      b.onclick = act;
      status.append(' ', b);
    };
    if (SETUP_ERRORS.includes(error)) button(t('settings'), () => void send({ type: 'options' }));
    if (error === 'needs-lang' && retry) button(t('as_japanese'), retry);
  }

  let speaking = 0;
  async function speak(text: string, lang: Lang, word: boolean, slow: boolean) {
    const mine = ++speaking;
    say(t('loading'));
    const r = await send<SpeakReply>({ type: 'speak', text, lang, word, slow }).catch((): SpeakReply => ({ ok: false, error: 'network' }));
    if (mine !== speaking || !host) return;
    if (!r.ok) return r.error === 'cancelled' ? say('') : fail(r.error);
    say([r.fallback && t('fallback_voice'), r.nearCap && t('near_cap')].filter(Boolean).join(' '));
  }

  function show(sel: Selected, a: Analysis, rect: DOMRect) {
    if (a.furigana) {
      const line = el('div', 'text ruby');
      for (const { t: base, r } of a.furigana) {
        if (!r) {
          line.append(base);
          continue;
        }
        const ruby = el('ruby', '', base);
        ruby.append(el('rt', '', r));
        line.append(ruby);
      }
      box.querySelector('.text')!.replaceWith(line);
    }
    const list = el('ul');
    const fill = (a: Analysis) => {
      list.replaceChildren();
      for (const r of a.readings) {
        const li = el('li', r.chosen ? 'on' : '');
        li.append(a.lang === 'en' ? `/${r.label}/` : kana(r));
        if (r.chosen && a.readings.length > 1 && !a.base) li.append(el('span', 'used', t('used_here')));
        if (a.base && !r.chosen) li.append(el('span', 'used', t('base_form', a.base)));
        list.append(li);
      }
    };
    fill(a);
    status.before(list);
    const row = (label: string, text: string, word: boolean) => {
      const div = el('div', 'row');
      div.append(el('span', '', label));
      for (const slow of [false, true]) {
        const b = el('button', 'act', t(slow ? 'slow' : 'play'));
        b.onclick = () => void speak(text, a.lang, word, slow);
        div.append(b);
      }
      status.before(div);
    };
    if (a.wordSpeech) row(t('word'), a.wordSpeech, true);
    if (a.kind === 'sentence' || sel.sentence !== sel.text) row(t('sentence'), a.sentenceSpeech, false);
    for (const n of a.notes) status.before(el('div', 'note', t(`note_${n}`)));
    place(rect);
    void speak(a.wordSpeech ?? a.sentenceSpeech, a.lang, a.wordSpeech !== null, false);
    if (a.pending) {
      void send<AnalyzeReply>({ type: 'analyze', sel, lang: a.lang, confirm: true }).then(
        (r) => {
          if (!r.ok) return;
          fill(r.analysis);
          if (r.analysis.notes.includes('reading-unsure')) list.after(el('div', 'note', t('note_reading_unsure')));
        },
        () => {},
      );
    }
  }

  async function begin(sel: Selected, rect: DOMRect, lang?: Lang) {
    open(rect, sel.text.length > 160 ? `${sel.text.slice(0, 160)}…` : sel.text);
    say(t('loading'));
    const mine = host;
    const r = await send<AnalyzeReply>({ type: 'analyze', sel, lang }).catch((): AnalyzeReply => ({ ok: false, error: 'network' }));
    if (host !== mine) return;
    if (r.ok) show(sel, r.analysis, rect);
    else fail(r.error, () => void begin(sel, rect, 'ja'));
  }

  const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
  const onDown = (e: Event) => host && !e.composedPath().includes(host) && close();
  const onMessage = (m: OffscreenEvent) => {
    if (host && m.type === 'waiting') say(t('waiting', String(Math.ceil(m.seconds))));
  };
  addEventListener('keydown', onKey, true);
  addEventListener('pointerdown', onDown, true);
  chrome.runtime.onMessage.addListener(onMessage);

  g.__yomikata = {
    /** Returns false when this frame has no selection the user is looking at. */
    run(anyFocus: boolean): boolean {
      if (!anyFocus && (!document.hasFocus() || /^i?frame$/.test(document.activeElement?.localName ?? ''))) return false;
      const found = readSelection();
      if (found) void begin(found.sel, found.rect);
      return !!found;
    },
    hint() {
      open(null, 'Yomikata');
      say(t('select_first'));
    },
    dispose() {
      host?.remove();
      removeEventListener('keydown', onKey, true);
      removeEventListener('pointerdown', onDown, true);
      try {
        chrome.runtime.onMessage.removeListener(onMessage);
      } catch {
        // The extension was reloaded; its old listeners are already dead.
      }
    },
  };
});
