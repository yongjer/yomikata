import { SAMPLE_RATE } from './gemini';

/** Wraps 24 kHz mono 16-bit PCM in a WAV header. */
export function wav(pcm: Uint8Array[]): Blob {
  const size = pcm.reduce((n, p) => n + p.length, 0);
  const h = new DataView(new ArrayBuffer(44));
  const ascii = (at: number, s: string) => [...s].forEach((c, i) => h.setUint8(at + i, c.charCodeAt(0)));
  ascii(0, 'RIFF');
  h.setUint32(4, 36 + size, true);
  ascii(8, 'WAVEfmt ');
  h.setUint32(16, 16, true);
  h.setUint16(20, 1, true);
  h.setUint16(22, 1, true);
  h.setUint32(24, SAMPLE_RATE, true);
  h.setUint32(28, SAMPLE_RATE * 2, true);
  h.setUint16(32, 2, true);
  h.setUint16(34, 16, true);
  ascii(36, 'data');
  h.setUint32(40, size, true);
  return new Blob([h.buffer, ...(pcm as BlobPart[])], { type: 'audio/wav' });
}
