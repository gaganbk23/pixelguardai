// Kept apart from the IndexedDB image history, so saving a profile can never touch it.
export type Profile = { name: string; age: string; country: string; style: string };
export const EMPTY: Profile = { name: '', age: '', country: '', style: '' };
const KEY = 'pixelguard-profile';
export function loadProfile(): Profile {
  try { return { ...EMPTY, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return EMPTY; }
}
export const saveProfile = (p: Profile) => localStorage.setItem(KEY, JSON.stringify(p));
