import type { Rating } from '../satisfaction';
import type { Report, Requirement } from '../types';
export type Job = { id: string; mode: string; prompt: string; status: string; createdAt: string; image?: Blob; repairs?: number; enhancedPrompt?: string; report?: Report; requirements?: Requirement[]; token?: string; inspection?: 'pending' | 'complete' | 'failed'; generationMs?: number; promptNote?: string; assumptions?: string[]; questions?: string[] } & Rating;
export type Asset = { id: string; jobId: string; version: number; parentId?: string; kind: 'original' | 'generated' | 'repaired'; blob: Blob; report?: Report };
const open = () => new Promise<IDBDatabase>((res, rej) => {
  const r = indexedDB.open('pixelguard', 2);
  r.onupgradeneeded = () => { for (const n of ['jobs', 'assets']) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n, { keyPath: 'id' }); };
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
  r.onblocked = () => rej(new Error('Close other PixelGuard tabs and reload.'));
});
async function tx<T>(name: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) {
  const db = await open();
  try {
    const t = db.transaction(name, mode);
    const r = fn(t.objectStore(name));
    await new Promise((res, rej) => { t.oncomplete = res; t.onabort = () => rej(t.error); });
    return r.result;
  } finally { db.close(); }
}
export const saveJob = (job: Job) => tx('jobs', 'readwrite', s => s.put(job));
export const addAsset = (a: Asset) => tx('assets', 'readwrite', s => s.add(a)); // add() never overwrites a version
// Attaches a report once; the stored image is never replaced.
export const setReport = async (id: string, report: Report) => { const a = await getAsset(id); if (a && !a.report) await tx('assets', 'readwrite', s => s.put({ ...a, report })); };
export async function listJobs() {
  const all = (await tx('jobs', 'readonly', s => s.getAll())) as Job[];
  return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
export const getJob = (id: string) => tx('jobs', 'readonly', s => s.get(id)) as Promise<Job | undefined>;
export const getAsset = (id: string) => tx('assets', 'readonly', s => s.get(id)) as Promise<Asset | undefined>;
// Asset ids are `${jobId}:${version}`, so a key range finds them without a database upgrade.
export async function listAssets(jobId: string) {
  const all = (await tx('assets', 'readonly', s => s.getAll(IDBKeyRange.bound(`${jobId}:`, `${jobId}:\uffff`)))) as Asset[];
  return all.sort((a, b) => a.version - b.version);
}
