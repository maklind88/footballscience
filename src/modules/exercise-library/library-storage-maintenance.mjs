import { relocateLegacyLibrary } from "./library-legacy-storage.mjs";

async function exclusiveWindow(win) {
  const workers = win.navigator.serviceWorker;
  if (!workers) return false;
  const registration = await workers.register("/footballscience-sw.js", { updateViaCache: "none" });
  const worker = registration.active || (await Promise.race([
    workers.ready, new Promise(resolve => win.setTimeout(resolve, 5000)),
  ]))?.active;
  if (!worker) return false;
  return new Promise(resolve => {
    const channel = new MessageChannel();
    const finish = result => {
      clearTimeout(timer);
      channel.port1.close();
      resolve(result);
    };
    const timer = setTimeout(() => finish(false), 1800);
    channel.port1.onmessage = event => finish(event.data?.exclusive === true);
    worker.postMessage({ type: "library-storage-exclusive" }, [channel.port2]);
  });
}

export async function maintainLibraryStorage(options) {
  const { win } = options;
  const locks = win.navigator.locks;
  if (!locks || !win.navigator.serviceWorker) return { status: "unsupported" };
  return locks.request("footballscience-library-legacy-storage", { ifAvailable: true }, async lock => {
    if (!lock) return { status: "busy" };
    return relocateLegacyLibrary({ ...options, exclusive: () => exclusiveWindow(win) });
  });
}
