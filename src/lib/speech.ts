import { RateLimit } from './gemini';
import { TTS, TTS_FALLBACK, type Usage } from './pricing';
import { AppError, type ErrorCode } from './types';

export interface SpeechIO {
  get(model: string): Promise<Blob | undefined>;
  put(model: string, audio: Blob): Promise<void>;
  /** Streams from the API; resolves when the audio is complete. `audio` is null for a billed but silent answer. */
  stream(model: string): Promise<{ audio: Blob | null; usage: Usage; complete: boolean }>;
  wait(seconds: number): Promise<void>;
  onCost(model: string, usage: Usage): void;
}

/** A longer per-minute wait than this is worse for the user than the fallback voice. */
const MAX_WAIT = 20;

/**
 * Cached audio in either voice first, then the main voice, then the fallback voice once the main quota is used up.
 * `blocked` says why paid requests are not allowed (no key, spending cap); cached audio still plays.
 */
export async function getSpeech(
  blocked: ErrorCode | null, io: SpeechIO,
): Promise<{ audio: Blob; fallback: boolean; cached: boolean }> {
  const voices = [{ model: TTS, fallback: false }, { model: TTS_FALLBACK, fallback: true }];
  for (const { model, fallback } of voices) {
    const hit = await io.get(model).catch(() => undefined);
    if (hit) return { audio: hit, fallback, cached: true };
  }
  if (blocked) throw new AppError(blocked);
  for (const { model, fallback } of voices) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const { audio, usage, complete } = await io.stream(model);
        io.onCost(model, usage);
        if (!audio) throw new AppError('api', 'no audio');
        if (complete) await io.put(model, audio).catch(() => {});
        return { audio, fallback, cached: false };
      } catch (e) {
        if (!(e instanceof RateLimit)) throw e;
        if (e.daily || e.waitSeconds > MAX_WAIT || attempt > 0) break;
        await io.wait(e.waitSeconds);
      }
    }
  }
  throw new AppError('quota');
}
