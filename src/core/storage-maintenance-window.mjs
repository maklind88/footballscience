// The service worker checks uncontrolled tabs too, including older clients
// which did not participate in Web Locks. Reuse the deployed message name.
export async function exclusiveWindow(win) {
  return (await createWindowProbe(win))();
}

// Reuse the registration, never the answer. Every swap checks live clients.
export async function createWindowProbe(win, reportCounts, { archiveHints = false } = {}) {
  const workers = win.navigator.serviceWorker;
  if (!workers) return () => false;
  const registration = await workers.register("/footballscience-sw.js", { updateViaCache: "none" });
  const worker = registration.active || (await Promise.race([
    workers.ready, new Promise(resolve => win.setTimeout(resolve, 5000)),
  ]))?.active;
  if (!worker) return () => false;
  return () => new Promise(resolve => {
    if (worker !== registration.active) { resolve(false); return; }
    const channel = new MessageChannel();
    const finish = result => {
      clearTimeout(timer);
      channel.port1.close();
      resolve(result);
    };
    const timer = setTimeout(() => finish(false), 1800);
    channel.port1.onmessage = event => {
      const data = event.data;
      if (typeof reportCounts === "function" && Number.isSafeInteger(data?.windows) && data.windows >= 0 &&
          Number.isSafeInteger(data.embedded) && data.embedded >= 0 && data.embedded <= data.windows) {
        reportCounts(data.windows, data.embedded, data.label, data.background, data.labels);
      }
      finish(data?.exclusive === true);
    };
    worker.postMessage({ type: "library-storage-exclusive", ...(typeof reportCounts === "function" ?
      { includeCounts: true, reviewHint: true, ...(archiveHints ? { archiveHints: true } : {}) } : {}) }, [channel.port2]);
  });
}
