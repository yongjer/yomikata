import { AppError } from './types';
import { TEXT, type Usage } from './pricing';

export const API_BASE =
  import.meta.env.MODE === 'e2e' ? 'http://127.0.0.1:8977' : 'https://generativelanguage.googleapis.com';

export class RateLimit extends Error {
  /** Seconds the API asks us to wait. Over a minute means the daily quota is gone. */
  constructor(readonly waitSeconds: number) {
    super(`rate limited for ${waitSeconds}s`);
  }
  get daily() {
    return this.waitSeconds > 60;
  }
}

async function post(key: string, body: object, signal?: AbortSignal): Promise<Response> {
  let r: Response;
  try {
    r = await fetch(`${API_BASE}/v1beta/interactions`, {
      method: 'POST',
      headers: { 'x-goog-api-key': key, 'Api-Revision': '2026-05-20', 'Content-Type': 'application/json' },
      body: JSON.stringify({ store: false, ...body }),
      signal,
    });
  } catch (e) {
    throw new AppError('network', String(e));
  }
  if (r.ok) return r;
  const text = await r.text().catch(() => '');
  if (r.status === 429) {
    const header = Number(r.headers.get('retry-after'));
    throw new RateLimit(header > 0 ? header : /per day/i.test(text) ? 86400 : 30);
  }
  if (r.status === 401 || r.status === 403 || /api.?key/i.test(text)) throw new AppError('bad-key');
  throw new AppError('api', `HTTP ${r.status}`);
}

const usageOf = (u: Record<string, number> | undefined): Usage | null =>
  u ? { input: u.total_input_tokens ?? 0, output: (u.total_output_tokens ?? 0) + (u.total_thought_tokens ?? 0) } : null;

/** Asks the text model for JSON matching `schema`. */
export async function askJson<T>(key: string, prompt: string, schema: object): Promise<{ value: T | null; usage: Usage }> {
  const r = await post(
    key,
    {
      model: TEXT,
      input: [{ type: 'text', text: prompt }],
      response_format: { type: 'text', mime_type: 'application/json', schema },
      generation_config: { thinking_level: 'low' },
    },
    AbortSignal.timeout(15000),
  );
  const j = await r.json();
  const text = (j.steps ?? [])
    .filter((s: any) => s.type === 'model_output')
    .flatMap((s: any) => s.content ?? [])
    .map((c: any) => c.text ?? '')
    .join('');
  let value: T | null = null;
  try {
    value = JSON.parse(text);
  } catch {
    // Billed all the same, so the caller still gets the usage.
  }
  return { value, usage: usageOf(j.usage) ?? { input: 0, output: 0 } };
}

/** Runs `run`, and once more if it is slow; the first success wins. Cuts the long tail of response times. */
export function hedged<T>(run: () => Promise<T>, ms = 2500): Promise<T> {
  return new Promise((ok, no) => {
    let left = 1;
    const go = () =>
      void run().then(
        (v) => {
          clearTimeout(timer);
          ok(v);
        },
        (e) => {
          if (--left) return;
          clearTimeout(timer);
          no(e);
        },
      );
    const timer = setTimeout(() => {
      left++;
      go();
    }, ms);
    go();
  });
}

/** Splits a server-sent event stream into the JSON payloads of its `data:` lines. */
export async function* sse(body: ReadableStream<Uint8Array>): AsyncGenerator<any> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    buf += done ? '\n' : decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line.startsWith('data:') && line !== 'data: [DONE]') yield JSON.parse(line.slice(5));
    }
    if (done) return;
  }
}

export const SAMPLE_RATE = 24000;
/** Gemini bills audio at 25 tokens per second; used only if the stream ends without usage. */
const TOKENS_PER_SECOND = 25;

/**
 * Streams 24 kHz mono 16-bit PCM to `onPcm`. `complete` is false when the connection broke midway:
 * the part already received is billed, so its usage is still returned. The same goes for an answer
 * without any audio, for which `onPcm` is never called.
 */
export async function streamSpeech(
  key: string, model: string, text: string, style: string | undefined, onPcm: (pcm: Uint8Array) => void,
): Promise<{ usage: Usage; complete: boolean }> {
  const content = { type: 'text', text, ...(style && { annotations: [{ type: 'speech_metadata', style }] }) };
  const r = await post(key, {
    model,
    stream: true,
    input: [{ type: 'user_input', content: [content] }],
    response_format: { type: 'audio' },
    generation_config: { speech_config: [{ voice: 'Kore' }] },
  });
  let bytes = 0;
  let usage: Usage | null = null;
  let complete = false;
  try {
    for await (const e of sse(r.body!)) {
      if (e.delta?.data) {
        const pcm = Uint8Array.from(atob(e.delta.data), (c) => c.charCodeAt(0));
        bytes += pcm.length;
        onPcm(pcm);
      }
      usage = usageOf(e.interaction?.usage) ?? usage;
      complete ||= e.event_type === 'interaction.completed';
    }
  } catch (e) {
    if (!bytes && !usage) throw new AppError('network', String(e));
  }
  if (!bytes && !usage) throw new AppError('api', 'no audio');
  return {
    usage: usage ?? { input: text.length, output: Math.ceil((bytes / 2 / SAMPLE_RATE) * TOKENS_PER_SECOND) },
    complete,
  };
}
