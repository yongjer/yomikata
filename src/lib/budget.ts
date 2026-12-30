import { AppError } from './types';

export interface Settings { key: string; cap: number }
export interface Spend { month: string; usd: number }

const month = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

export async function settings(): Promise<Settings> {
  const s = await chrome.storage.local.get(['key', 'cap']);
  return { key: (s.key as string) ?? '', cap: (s.cap as number) ?? 0 };
}

export async function spend(now = new Date()): Promise<Spend> {
  const s = (await chrome.storage.local.get('spend')).spend as Spend | undefined;
  return s?.month === month(now) ? s : { month: month(now), usd: 0 };
}

/** Why a paid request may not be sent now, or null when it may. */
export async function blocked(): Promise<'no-key' | 'no-cap' | 'cap-reached' | null> {
  const [{ key, cap }, { usd }] = await Promise.all([settings(), spend()]);
  if (!key) return 'no-key';
  if (!(cap > 0)) return 'no-cap';
  return usd >= cap ? 'cap-reached' : null;
}

export async function assertAllowed(): Promise<string> {
  const why = await blocked();
  if (why) throw new AppError(why);
  return (await settings()).key;
}

let queue: Promise<unknown> = Promise.resolve();

/** Adds a cost, one write at a time. Resolves to how much of the cap is used (0..1+). */
export function addCost(usd: number): Promise<number> {
  const run = queue.then(async () => {
    const s = await spend();
    s.usd += usd;
    await chrome.storage.local.set({ spend: s });
    const { cap } = await settings();
    return cap > 0 ? s.usd / cap : 1;
  });
  queue = run.catch(() => {});
  return run;
}
