export function readSavedSequenceLibraryFallback(win, sequenceLibraryStorageKey) {
  try {
    const raw = win.localStorage?.getItem(sequenceLibraryStorageKey);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed
      .filter((entry) => entry && entry.id && entry.name && entry.sequence?.steps)
      .sort((a, b) => new Date(b.savedAt ?? 0) - new Date(a.savedAt ?? 0));
  } catch {
    return [];
  }
}
