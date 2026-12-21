import { useEffect, useState } from 'react';

// ---------------------------------------------------------------
// Red number on the Saved Properties button.
//
// Shows only the properties saved since the person last opened
// Saved Properties. Opening Saved Properties clears it.
// Remembered on this device only (nothing is stored in Convex).
// ---------------------------------------------------------------

const SEEN_KEY = 'rentike-seen-saved';
const SEEN_EVENT = 'rentike:saved-seen';

const idOf = (item: unknown): string => {
  if (typeof item === 'string') return item;
  const record = item as { id?: unknown; _id?: unknown } | null;
  return String(record?.id ?? record?._id ?? '');
};

const readSeen = (): string[] => {
  try {
    const raw = localStorage.getItem(SEEN_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
};

export const useUnseenSavedCount = (
  savedProperties: ReadonlyArray<unknown>,
  currentView: string
): number => {
  const [seen, setSeen] = useState<string[]>(() => readSeen());

  const savedIds = savedProperties.map(idOf).filter(Boolean);
  const savedKey = savedIds.join('|');

  // Keep the phone menu and the sidebar in step with each other.
  useEffect(() => {
    const sync = () => setSeen(readSeen());
    window.addEventListener(SEEN_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(SEEN_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  // While Saved Properties is open, everything saved counts as seen.
  useEffect(() => {
    if (currentView !== 'saved') return;
    const ids = savedKey ? savedKey.split('|') : [];
    try {
      localStorage.setItem(SEEN_KEY, JSON.stringify(ids));
    } catch {
      // Storage blocked (private mode): the number still clears for now.
    }
    setSeen(ids);
    window.dispatchEvent(new Event(SEEN_EVENT));
  }, [currentView, savedKey]);

  if (currentView === 'saved') return 0;

  const seenSet = new Set(seen);
  return savedIds.filter((id) => !seenSet.has(id)).length;
};