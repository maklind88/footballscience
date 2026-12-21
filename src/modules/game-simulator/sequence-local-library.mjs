export function createSequenceLocalLibrary({
  defaultScenarioInfo, logEvent, sequenceLibraryStorageKey, sequenceStorageKey, win, state,
}) {
  function cloneScenarioInfo(info = defaultScenarioInfo) {
    return {
      title: info.title,
      text: info.text,
      meta: info.meta,
    };
  }
  function markSimulatorDirty() {
    state.simulatorDirty = true;
  }
  function markSequenceDirty() {
    state.sequence.dirty = true;
    markSimulatorDirty();
  }
  function markSimulatorSaved() {
    state.simulatorDirty = false;
    state.sequence.dirty = false;
  }
  function readSavedSequenceLibrary() {
    try {
      const raw = win.localStorage.getItem(sequenceLibraryStorageKey);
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
  function writeSavedSequenceLibrary(entries) {
    const sortedEntries = [...entries].sort(
      (a, b) => new Date(b.savedAt ?? 0) - new Date(a.savedAt ?? 0)
    );
    state.savedSequences = sortedEntries;
    try {
      win.localStorage.setItem(
        sequenceLibraryStorageKey,
        JSON.stringify(sortedEntries)
      );
      if (sortedEntries[0]?.sequence) {
        win.localStorage.setItem(
          sequenceStorageKey,
          JSON.stringify(sortedEntries[0].sequence)
        );
      } else {
        win.localStorage.removeItem(sequenceStorageKey);
      }
    } catch {
      logEvent("The browser could not write to local storage.");
    }
  }
  function sanitizeFileName(input) {
    return input
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "football-sequence";
  }

  return {
    cloneScenarioInfo, markSimulatorDirty, markSequenceDirty, markSimulatorSaved,
    readSavedSequenceLibrary, writeSavedSequenceLibrary, sanitizeFileName,
  };
}
