// The phone's files (client 0007 decision 2): the core keeps drafts and recommendations in files on
// the PC; on the phone the same reads and writes go to this store, held in memory and saved to
// IndexedDB, so they survive closing the app and stay on the phone. load() runs before anything
// else, so reads stay synchronous like the PC's.
const DB = "huddle";
const STORE = "files";
const files = new Map<string, string>();
let db: IDBDatabase | null = null;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB unavailable"));
  });
}

/** Reads every file into memory. Without IndexedDB (private mode) files last until the page closes. */
export async function load(): Promise<void> {
  try {
    db = await open();
  } catch {
    return;
  }
  await new Promise<void>((resolve) => {
    const tx = db!.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).openCursor();
    req.onsuccess = () => {
      const c = req.result;
      if (!c) return resolve();
      files.set(String(c.key), String(c.value));
      c.continue();
    };
    req.onerror = () => resolve();
  });
}

export function read(path: string): string | null {
  return files.get(norm(path)) ?? null;
}

export function write(path: string, text: string | null): void {
  const key = norm(path);
  if (text === null) files.delete(key);
  else files.set(key, text);
  if (!db) return;
  const tx = db.transaction(STORE, "readwrite");
  if (text === null) tx.objectStore(STORE).delete(key);
  else tx.objectStore(STORE).put(text, key);
}

export function exists(path: string): boolean {
  return files.has(norm(path));
}

export const norm = (p: string) => p.replace(/\\/g, "/").replace(/\/+/g, "/");
