// Spoken audio and reading answers, kept on this computer. Repeats never call the API.
const LIMIT = 1000;
type Store = 'audio' | 'answers';

const wrap = <T>(r: IDBRequest<T>) =>
  new Promise<T>((ok, no) => {
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });

let db: Promise<IDBDatabase> | undefined;
function open(): Promise<IDBDatabase> {
  if (!db) {
    const r = indexedDB.open('yomikata', 1);
    r.onupgradeneeded = () => {
      for (const name of ['audio', 'answers']) r.result.createObjectStore(name, { keyPath: 'id' }).createIndex('at', 'at');
    };
    db = wrap(r);
    db.catch(() => (db = undefined));
  }
  return db;
}
const store = async (name: Store, mode: IDBTransactionMode) => (await open()).transaction(name, mode).objectStore(name);

/** Hashes everything that affects the result. */
export async function idOf(...parts: unknown[]): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(parts)));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function getCached<T>(name: Store, id: string): Promise<T | undefined> {
  return (await wrap((await store(name, 'readonly')).get(id)))?.value;
}

/** Stores a value and drops the oldest ones past the limit. */
export async function putCached(name: Store, id: string, value: unknown, limit = LIMIT): Promise<void> {
  const s = await store(name, 'readwrite');
  await wrap(s.put({ id, value, at: Date.now() }));
  let extra = (await wrap(s.count())) - limit;
  if (extra <= 0) return;
  await new Promise<void>((ok, no) => {
    const r = s.index('at').openCursor();
    r.onerror = () => no(r.error);
    r.onsuccess = () => {
      const c = r.result;
      if (!c || extra-- <= 0) return ok();
      c.delete();
      c.continue();
    };
  });
}

export const countAudio = async () => wrap((await store('audio', 'readonly')).count());
export async function clearCache(): Promise<void> {
  for (const name of ['audio', 'answers'] as const) await wrap((await store(name, 'readwrite')).clear());
}
