// Drives the built extension in real Chromium against a mock API. Run: npm run e2e
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { startMock } from './mock.mjs';

const ext = resolve('.output/chrome-mv3-e2e');
const mock = await startMock();
const { state } = mock;
const context = await chromium.launchPersistentContext('', {
  channel: 'chromium', headless: true, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
const step = async (name, run) => {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (e) {
    console.log(`FAIL ${name}\n${e.stack}`);
    process.exitCode = 1;
  }
};
const until = async (check, what, ms = 8000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 25))) if (await check()) return;
  throw new Error(`timed out: ${what}`);
};
try {
  const sw = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  await until(() => context.pages().some((p) => p.url().endsWith('/options.html')), 'options page on install');
  const options = context.pages().find((p) => p.url().endsWith('/options.html'));
  const page = await context.newPage();
  await page.goto(mock.url);
  await page.bringToFront();

  const panel = page.locator('yomikata-panel');
  const ttsCalls = () => state.calls.filter((c) => c.model.includes('tts'));
  const select = (selector, text) =>
    page.evaluate(([s, t]) => {
      const root = document.querySelector(s);
      if (!t) return getSelection().selectAllChildren(root);
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n; (n = w.nextNode()); ) {
        const i = n.data.indexOf(t);
        if (i < 0 || n.parentElement.localName === 'rt') continue;
        getSelection().setBaseAndExtent(n, i, n, i + t.length);
        return;
      }
      throw new Error(`no ${t}`);
    }, [selector, text]);
  const shortcut = () =>
    sw.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      chrome.commands.onCommand.dispatch('speak', tab);
    });
  const status = () => panel.locator('.status').textContent();
  const settled = () => until(async () => (await panel.count()) && !/準備中|Preparing/.test(await status()), 'panel settled');
  const trigger = async (selector, text) => {
    await page.keyboard.press('Escape');
    await select(selector, text);
    await shortcut();
    await panel.waitFor();
    await settled();
  };
  const spent = () => sw.evaluate(async () => (await chrome.storage.local.get('spend')).spend?.usd ?? 0);

  await step('asks for a key first and sends nothing', async () => {
    await trigger('#en', 'cat');
    assert.match(await status(), /key/i);
    assert.equal(state.calls.length, 0);
  });
  await step('saves settings', async () => {
    await options.fill('#key', 'test-key');
    await options.fill('#cap', '5');
    await options.click('form button');
    await until(() => sw.evaluate(async () => (await chrome.storage.local.get('cap')).cap === 5), 'saved');
  });
  await step('English word: IPA, one request, cost recorded', async () => {
    const t = Date.now();
    await trigger('#en', 'cat');
    console.log(`     sound after ${Date.now() - t} ms (mock API)`);
    assert.match(await panel.locator('li.on').textContent(), /kæt/);
    assert.deepEqual(state.calls.map((c) => [c.model, c.text, c.key]), [['gemini-3.8-flash-tts', 'cat', 'test-key']]);
    await until(async () => (await spent()) > 0, 'cost');
  });
  await step('replay and slow playback use the saved audio', async () => {
    const before = ttsCalls().length;
    await trigger('#en', 'cat');
    for (const i of [0, 1]) {
      await panel.locator('.row').first().locator('button').nth(i).click();
      await settled();
      assert.equal(await status(), '');
    }
    assert.equal(ttsCalls().length, before);
  });
  await step('English heteronym: plays the sentence only', async () => {
    await trigger('#en', 'read');
    await until(async () => (await panel.locator('li.on').count()) === 1, 'reading confirmed');
    assert.match(await panel.locator('li.on').textContent(), /ɹɛd/);
    assert.equal(await panel.locator('.row').count(), 1);
    assert.equal(ttsCalls().at(-1).text, 'I read that book last year.');
  });
  await step('Japanese word: accent line, furigana on the page ignored', async () => {
    await trigger('#ja', '箸');
    assert.equal(await panel.locator('li .m.h').textContent(), 'は');
    assert.equal(ttsCalls().at(-1).text, '箸');
    await panel.locator('.row').nth(1).locator('button').first().click();
    await settled();
    assert.equal(ttsCalls().at(-1).text, 'まず箸を使う。');
  });
  await step('Japanese heteronym: sends kana', async () => {
    await trigger('#ja', '今日');
    assert.equal(ttsCalls().at(-1).text, 'こんにち');
  });
  await step('the same heteronym again: no request at all', async () => {
    const before = state.calls.length;
    await trigger('#ja', '今日');
    assert.equal(state.calls.length, before);
  });
  await step('hidden text is neither spoken nor a sentence break', async () => {
    await trigger('#hid', 'lead');
    assert.equal(ttsCalls().at(-1).text, 'They often lead the way.');
  });
  await step('closing the panel while waiting for the limit cancels the request', async () => {
    Object.assign(state, { tts: 'minute', minuteHits: 0 });
    await page.keyboard.press('Escape');
    await select('#en', 'sat');
    await shortcut();
    await until(async () => /2/.test((await panel.count()) ? await status() : ''), 'waiting shown');
    const before = ttsCalls().length;
    await page.keyboard.press('Escape');
    await page.waitForTimeout(2600);
    assert.equal(ttsCalls().length, before);
    state.tts = 'ok';
  });
  await step('Japanese sentence: kana above, risky word replaced', async () => {
    await page.keyboard.press('Escape');
    await page.evaluate(() => {
      const n = [...document.querySelector('#ja').childNodes].at(-1);
      getSelection().setBaseAndExtent(n, n.data.indexOf('今日'), n, n.data.indexOf('終わり'));
    });
    await shortcut();
    await panel.waitFor();
    await settled();
    assert.equal(await panel.locator('rt').first().textContent(), 'こんにち');
    assert.equal(ttsCalls().at(-1).text, 'こんにちの日本社会は多くの課題を抱えている。');
  });
  await step('Han-only text on a Chinese page: asks before reading as Japanese', async () => {
    const before = state.calls.length;
    await trigger('#zh', '市場');
    assert.equal(state.calls.length, before);
    await panel.locator('.status button').click();
    await settled();
    assert.ok(state.calls.length > before);
  });
  await step('text box selection', async () => {
    await page.keyboard.press('Escape');
    await page.evaluate(() => { const t = document.querySelector('#ta'); t.focus(); t.setSelectionRange(5, 10); });
    await shortcut();
    await panel.waitFor();
    await settled();
    assert.match(await panel.locator('.text').textContent(), /typed/);
  });
  await step('per-minute limit: waits, then retries the main voice', async () => {
    Object.assign(state, { tts: 'minute', minuteHits: 0 });
    await trigger('#en', 'down');
    await until(async () => (await status()) === '', 'retry finished');
    assert.deepEqual(ttsCalls().slice(-2).map((c) => c.model), ['gemini-3.8-flash-tts', 'gemini-3.8-flash-tts']);
  });
  await step('daily limit: labelled fallback voice', async () => {
    state.tts = 'daily';
    await trigger('#en', 'book');
    assert.match(await status(), /Flash-Lite/);
    assert.equal(ttsCalls().at(-1).model, 'gemini-3.8-flash-lite-tts');
    state.tts = 'ok';
  });
  await step('spending cap: nothing sent, saved audio still plays', async () => {
    await until(async () => (await spent()) > 0, 'cost');
    await sw.evaluate(() => chrome.storage.local.set({ cap: 0.000001 }));
    const before = state.calls.length;
    await trigger('#en', 'Goodbye');
    assert.match(await status(), /cap|上限/);
    await trigger('#en', 'cat');
    assert.doesNotMatch(await status(), /nothing was sent|沒有送出/);
    assert.equal(state.calls.length, before);
    await sw.evaluate(() => chrome.storage.local.set({ cap: 5 }));
  });
  await step('pages cannot read the key', async () => {
    const got = await sw.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      const [r] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => chrome.storage.local.get('key').then((v) => JSON.stringify(v), (e) => `denied: ${e.message}`),
      });
      return r.result;
    });
    assert.match(got, /^denied/);
  });
  await step('no selection: shows a hint; Escape closes', async () => {
    await page.keyboard.press('Escape');
    await page.evaluate(() => { document.activeElement.blur(); getSelection().removeAllRanges(); });
    await shortcut();
    await panel.waitFor();
    assert.match(await status(), /先反白|Select/);
    await page.keyboard.press('Escape');
    assert.equal(await panel.count(), 0);
  });
  await step('options page: shows usage and clears audio', async () => {
    await options.reload();
    await until(async () => /[1-9]/.test(await options.locator('#count').textContent()), 'count');
    await options.click('#clear');
    await until(async () => /^0 /.test(await options.locator('#count').textContent()), 'cleared');
  });
  if (process.env.SHOTS) {
    for (const [name, sel, text] of [['en', '#en', 'read'], ['ja', '#ja', '箸']]) {
      await trigger(sel, text);
      await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, clip: { x: 0, y: 0, width: 640, height: 330 } });
    }
    await options.screenshot({ path: `${process.env.SHOTS}/options.png` });
  }
} finally {
  await context.close();
  mock.close();
}
