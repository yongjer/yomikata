import { settings, spend } from '../../lib/budget';
import { clearCache, countAudio } from '../../lib/cache';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const t = (name: string, ...args: string[]) => chrome.i18n.getMessage(name, args);

document.documentElement.lang = chrome.i18n.getUILanguage();
for (const e of document.querySelectorAll<HTMLElement>('[data-t]')) e.textContent = t(e.dataset.t!);

async function refresh() {
  const [{ cap }, { month, usd }, count, commands] = await Promise.all([
    settings(), spend(), countAudio(), chrome.commands.getAll(),
  ]);
  $('usage').textContent = t('opt_usage_text', month, usd.toFixed(4), cap ? cap.toFixed(2) : '-');
  $('count').textContent = t('opt_cache_text', String(count));
  $('shortcut').textContent = commands.find((c) => c.name === 'speak')?.shortcut || t('opt_no_shortcut');
}

const { key, cap } = await settings();
$<HTMLInputElement>('key').value = key;
$<HTMLInputElement>('cap').value = cap ? String(cap) : '';
await refresh();

document.querySelector('form')!.onsubmit = async (e) => {
  e.preventDefault();
  await chrome.storage.local.set({
    key: $<HTMLInputElement>('key').value.trim(),
    cap: Number($<HTMLInputElement>('cap').value),
  });
  await chrome.action.setBadgeText({ text: '' });
  $('saved').textContent = t('opt_saved');
  await refresh();
};
$('clear').onclick = async () => {
  await clearCache();
  await refresh();
};
$('shortcuts').onclick = () => void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
