import { getCached, idOf, putCached } from '../../lib/cache';
import { SAMPLE_RATE, streamSpeech } from '../../lib/gemini';
import type { OffscreenEvent, OffscreenMessage, PlayReply } from '../../lib/messages';
import { getSpeech } from '../../lib/speech';
import { AppError } from '../../lib/types';
import { wav } from '../../lib/wav';

const SLOW = 0.7;
const emit = (e: OffscreenEvent) => void chrome.runtime.sendMessage(e).catch((err) => console.error('lost', e, err));

/**
 * Bumped by every play and stop. Work from an older turn sends no new request, but a download that
 * has begun runs on into the cache: it is billed either way.
 */
let turn = 0;
let silence = () => {};
/** Ends a wait for the per-minute limit early. */
let wake = () => {};
/** Requests under way, by content: asking again joins the first download instead of paying twice. */
const running = new Map<string, Promise<unknown>>();

function stop() {
  turn++;
  wake();
  silence();
  silence = () => {};
}

async function playBlob(blob: Blob, rate: number) {
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  audio.defaultPlaybackRate = audio.playbackRate = rate;
  audio.preservesPitch = true;
  audio.onended = () => URL.revokeObjectURL(url);
  silence = () => {
    audio.pause();
    URL.revokeObjectURL(url);
  };
  await audio.play();
}

/** Plays PCM chunks back to back while they arrive. */
function livePlayer() {
  const ctx = new AudioContext({ sampleRate: SAMPLE_RATE });
  let at = 0;
  let odd: number | null = null;
  silence = () => void ctx.close().catch(() => {});
  return (pcm: Uint8Array) => {
    if (ctx.state === 'closed') return;
    let bytes = pcm;
    if (odd !== null) {
      bytes = new Uint8Array(pcm.length + 1);
      bytes[0] = odd;
      bytes.set(pcm, 1);
    }
    odd = bytes.length % 2 ? bytes[bytes.length - 1]! : null;
    const n = bytes.length >> 1;
    if (!n) return;
    const view = new DataView(bytes.buffer, bytes.byteOffset);
    const buffer = ctx.createBuffer(1, n, SAMPLE_RATE);
    const out = buffer.getChannelData(0);
    for (let i = 0; i < n; i++) out[i] = view.getInt16(i * 2, true) / 32768;
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    node.connect(ctx.destination);
    at = Math.max(at, ctx.currentTime + 0.05);
    node.start(at);
    at += buffer.duration;
  };
}

function play(m: Extract<OffscreenMessage, { type: 'play' }>): Promise<PlayReply> {
  stop();
  const mine = turn;
  const id = (model: string) => idOf(model, 'Kore', m.style ?? '', m.text);
  const same = JSON.stringify([m.style, m.text]);
  const before = running.get(same);
  return new Promise((reply) => {
    let live = false;
    const work = Promise.resolve(before).catch(() => {}).then(() => getSpeech(m.blocked, {
      get: async (model) => getCached<Blob>('audio', await id(model)),
      put: async (model, audio) => putCached('audio', await id(model), audio),
      wait: (seconds) => {
        emit({ type: 'waiting', seconds, tabId: m.tabId });
        return new Promise((r) => {
          wake = r;
          setTimeout(r, seconds * 1000);
        });
      },
      onCost: (model, usage) => emit({ type: 'cost', model, usage }),
      stream: async (model) => {
        if (mine !== turn) throw new AppError('cancelled');
        const chunks: Uint8Array[] = [];
        let push: ((pcm: Uint8Array) => void) | undefined;
        const { usage, complete } = await streamSpeech(m.key, model, m.text, m.style, (pcm) => {
          chunks.push(pcm);
          if (m.slow || mine !== turn) return;
          push ??= livePlayer();
          push(pcm);
          if (!live) {
            live = true;
            reply({ ok: true, fallback: model !== 'gemini-3.8-flash-tts' });
          }
        });
        return { audio: chunks.length ? wav(chunks) : null, usage, complete };
      },
    }));
    running.set(same, work);
    void work.catch(() => {}).then(() => running.get(same) === work && running.delete(same));
    work.then(
      async ({ audio, fallback }) => {
        if (!live) {
          if (mine !== turn) throw new AppError('cancelled');
          await playBlob(audio, m.slow ? SLOW : 1).catch((e) => {
            // Stopping a clip before it starts rejects play(); that is not an error.
            throw mine === turn ? e : new AppError('cancelled');
          });
        }
        reply({ ok: true, fallback });
      },
    ).catch((e) => {
      if (!(e instanceof AppError && e.code === 'cancelled')) console.error(e);
      reply({ ok: false, error: e instanceof AppError ? e.code : 'api' });
    });
  });
}

chrome.runtime.onMessage.addListener((m: OffscreenMessage, sender, reply) => {
  if (sender.id !== chrome.runtime.id || m.target !== 'offscreen') return;
  if (m.type === 'stop') return void stop();
  void play(m).then(reply);
  return true;
});
