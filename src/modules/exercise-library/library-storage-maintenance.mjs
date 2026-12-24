import { relocateLegacyLibrary } from "./library-legacy-storage.mjs";

import { exclusiveWindow } from "../../core/storage-maintenance-window.mjs";

export async function maintainLibraryStorage(options) {
  const { win } = options;
  const locks = win.navigator.locks;
  if (!locks || !win.navigator.serviceWorker) return { status: "unsupported" };
  return locks.request("footballscience-library-legacy-storage", { ifAvailable: true }, async lock => {
    if (!lock) return { status: "busy" };
    return relocateLegacyLibrary({ ...options, exclusive: () => exclusiveWindow(win) });
  });
}
