import { analyze } from '../lib/analyze';
import { addCost, assertAllowed, blocked, settings, spend } from '../lib/budget';
import { getCached, idOf, putCached } from '../lib/cache';
import { dict } from '../lib/dict';
import { askJson, hedged } from '../lib/gemini';
import { detectLang } from '../lib/lang';
import { MAX_CHARS, type AnalyzeReply, type OffscreenEvent, type OffscreenMessage, type PanelMessage, type PlayReply, type SpeakReply } from '../lib/messages';
import { costOf, TEXT, type Usage } from '../lib/pricing';
import { AppError, type Failable, type Lang, type Selected } from '../lib/types';

const NEAR_CAP = 0.8;

export default defineBackground(() => {
  // Web pages and the panel must not be able to read the API key.
  void chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });

  chrome.runtime.onInstalled.addListener(async ({ reason }) => {
    chrome.contextMenus.create({ id: 'speak', title: chrome.i18n.getMessage('menu'), contexts: ['selection'] });
    if (reason === 'install') await chrome.runtime.openOptionsPage();
  });
  chrome.action.onClicked.addListener(() => void chrome.runtime.openOptionsPage());
  chrome.commands.onCommand.addListener((name, tab) => {
    if (name === 'speak' && tab?.id) void start(tab.id);
  });
  chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === 'speak' && tab?.id) void start(tab.id, info.frameId ?? 0, info.selectionText);
  });

  chrome.runtime.onMessage.addListener((m: PanelMessage | OffscreenEvent | OffscreenMessage, sender, reply) => {
    if (sender.id !== chrome.runtime.id || 'target' in m) return;
    switch (m.type) {
      case 'analyze':
        void attempt<AnalyzeReply>(async () => ({ ok: true, analysis: await analyzeSelection(m.sel, m.lang, m.confirm) })).then(reply);
        return true;
      case 'speak':
        void attempt<SpeakReply>(() => speak(m.text, m.lang, m.word, m.slow, sender.tab?.id)).then(reply);
        return true;
      case 'stop':
        turn++;
        void chrome.offscreen.hasDocument().then(async (open) => {
          if (open) await toOffscreen({ target: 'offscreen', type: 'stop' });
        });
        return;
      case 'options':
        void chrome.runtime.openOptionsPage();
        return;
      case 'cost':
        // Answering late keeps the worker alive until the cost is stored.
        void charge(m.model, m.usage).then(() => reply(true));
        return true;
      case 'waiting':
        if (m.tabId) void chrome.tabs.sendMessage(m.tabId, m).catch(() => {});
        return;
    }
  });
});

async function attempt<T>(run: () => Promise<T>): Promise<T | Failable> {
  try {
    return await run();
  } catch (e) {
    console.error(e);
    return { ok: false, error: e instanceof AppError ? e.code : 'api' };
  }
}

/** Opens the panel where the selection is. Pages that forbid scripts (PDF viewer) just get the sound. */
async function start(tabId: number, frameId?: number, selectionText?: string) {
  const target = frameId === undefined ? { tabId, allFrames: true } : { tabId, frameIds: [frameId] };
  try {
    await chrome.scripting.executeScript({ target, files: ['/panel.js'] });
    const results = await chrome.scripting.executeScript({
      target,
      func: (anyFocus: boolean) => (globalThis as any).__yomikata.run(anyFocus) as boolean,
      args: [frameId !== undefined],
    });
    if (results.some((r) => r.result)) return;
    if (!selectionText) {
      await chrome.scripting.executeScript({ target: { tabId }, func: () => (globalThis as any).__yomikata.hint() });
      return;
    }
  } catch (e) {
    console.warn('panel unavailable', e);
  }
  const text = selectionText?.trim() ?? '';
  const lang = detectLang({ text, sentence: text, offset: 0, pageLang: '' });
  const r = await attempt<SpeakReply>(async () => {
    if (!text || !lang) throw new AppError('unsupported');
    return speak(text, lang === 'ask' ? 'ja' : lang, false, false);
  });
  if (!r.ok) {
    await chrome.action.setBadgeText({ text: '!', tabId });
    await chrome.action.setTitle({ title: chrome.i18n.getMessage(`error_${r.error.replace(/-/g, '_')}`), tabId });
  }
}

/** Questions under way, so asking the same thing twice in a row is paid once. */
const asking = new Map<string, Promise<unknown>>();

async function analyzeSelection(sel: Selected, forced?: Lang, confirm?: boolean) {
  if (sel.text.length > MAX_CHARS) throw new AppError('too-long');
  const lang = forced ?? detectLang(sel);
  if (!lang) throw new AppError('unsupported');
  if (lang === 'ask') throw new AppError('needs-lang');
  return analyze(sel, lang, dict, async <T>(prompt: string, schema: object): Promise<T> => {
    const id = await idOf(TEXT, prompt);
    const known = await getCached<T>('answers', id).catch(() => undefined);
    if (known !== undefined) return known;
    const key = await assertAllowed();
    const joined = asking.get(id) as Promise<T> | undefined;
    if (joined) return joined;
    const question = hedged(async () => {
      const { value, usage } = await askJson<T>(key, prompt, schema);
      await charge(TEXT, usage);
      if (value === null) throw new AppError('api', 'invalid JSON from model');
      return value;
    });
    asking.set(id, question);
    try {
      const answer = await question;
      await putCached('answers', id, answer).catch(() => {});
      return answer;
    } finally {
      asking.delete(id);
    }
  }, confirm);
}

/** Bumped by every speak and stop, so a request overtaken while reading the settings is dropped. */
let turn = 0;

async function speak(text: string, lang: Lang, word: boolean, slow: boolean, tabId?: number): Promise<SpeakReply> {
  const mine = ++turn;
  if (text.length > MAX_CHARS) throw new AppError('too-long');
  const style = word ? `clear dictionary-style reading${lang === 'ja' ? ', standard Tokyo accent' : ''}` : undefined;
  const [why, { key, cap }, { usd }] = await Promise.all([blocked(), settings(), spend()]);
  if (mine !== turn) throw new AppError('cancelled');
  const r = await toOffscreen({ target: 'offscreen', type: 'play', text, style, slow, key, blocked: why, tabId });
  return r.ok ? { ...r, nearCap: usd >= cap * NEAR_CAP } : r;
}

async function charge(model: string, usage: Usage) {
  const used = await addCost(costOf(model, usage));
  await chrome.action.setBadgeText({ text: used >= 1 ? 'MAX' : used >= NEAR_CAP ? '80%' : '' });
}

let creating: Promise<void> | undefined;
async function toOffscreen(m: OffscreenMessage): Promise<PlayReply> {
  if (creating || !(await chrome.offscreen.hasDocument())) {
    creating ??= chrome.offscreen
      .createDocument({
        url: '/offscreen.html',
        // AUDIO_PLAYBACK alone lets Chrome close the page after 30 silent seconds.
        reasons: ['AUDIO_PLAYBACK', 'BLOBS'],
        justification: 'Play and store generated speech',
      })
      .catch(async (e) => {
        // Two callers can both see "no document"; the second creation fails harmlessly.
        if (!(await chrome.offscreen.hasDocument())) throw e;
      })
      .finally(() => (creating = undefined));
    await creating;
  }
  return chrome.runtime.sendMessage(m);
}
