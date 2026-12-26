import { forecastStorage, nextSamples } from "./storage-forecast.mjs";

// These browser-wide measurements stay on this device. The series
// never shares a store, keys, schema or write transaction with user content.
const databaseName = "football-science-storage-forecast-v1";
const storeName = "daily";
const day = 86400000;
const minInterval = 6 * 3600000;

function readSeries(tx, current, canRecord, finish) {
  const store = tx.objectStore(storeName);
  const read = store.get("browser");
  let saved = null;
  tx.onabort = () => finish(null);
  tx.oncomplete = () => finish(saved);
  read.onsuccess = () => {
    const rows = read.result ?? [];
    if (!Array.isArray(rows) || rows.length > 31) return;
    saved = nextSamples(rows, null);
    if (tx.mode !== "readwrite" || !canRecord()) return;
    const last = saved.at(-1);
    // Serialize the check with the write across tabs. One entry per UTC
    // day, refreshed no more than four times a day even on a busy site.
    if (last && (last.time >= current.time ||
      (Math.floor(last.time / day) === Math.floor(current.time / day) &&
        current.time - last.time < minInterval))) return;
    try { store.put(nextSamples(saved, current), "browser"); }
    catch { tx.abort(); }
  };
}

function history(indexedDB, current, canRecord) {
  return new Promise(resolve => {
    let db, tx, stopped = false;
    const finish = result => {
      if (stopped) return;
      stopped = true;
      clearTimeout(timer);
      db?.close();
      resolve(result);
    };
    const timer = setTimeout(() => {
      try { tx?.abort(); } catch { /* already complete */ }
      finish(null);
    }, 1500);
    function open() {
      if (stopped) return;
      let request;
      try { request = indexedDB.open(databaseName, 1); }
      catch { finish(null); return; }
      attach(request);
    }
    if (canRecord()) open();
    else {
      // WebKit can list an empty database even after an aborted first open.
      // A manual check may only open an already installed schema.
      Promise.resolve().then(() => indexedDB.databases()).then(list => {
        const found = list.find(item => item.name === databaseName);
        if (found?.version === 1) open();
        else finish(found ? null : []);
      }).catch(() => finish(null));
    }
    function attach(request) {
      request.onblocked = request.onerror = () => finish(null);
      request.onupgradeneeded = event => {
        if (stopped || !canRecord() || event.oldVersion !== 0) {
          request.transaction.abort();
          finish(event.oldVersion === 0 ? [] : null);
          return;
        }
        request.result.createObjectStore(storeName);
      };
      request.onsuccess = () => {
        db = request.result;
        if (stopped) { db.close(); return; }
        db.onversionchange = () => db.close();
        try {
          const write = canRecord();
          tx = db.transaction(storeName, write ? "readwrite" : "readonly");
          readSeries(tx, current, canRecord, finish);
        } catch { finish(null); }
      };
    }
  });
}

// Manual inspection never creates a database or saves a reading. If the
// control cannot keep a trend, current quota pressure can still raise an alert.
export async function storageOutlook({ indexedDB, current, record = () => false }) {
  const immediate = forecastStorage([], current);
  if (immediate.level === "unknown") return immediate;
  const canRecord = () => immediate.remaining >= 1048576 && record();
  let samples = null;
  if (indexedDB) {
    try {
      samples = await history(indexedDB, current, canRecord);
    } catch { /* denied access to browser storage */ }
  }
  return { ...forecastStorage(samples, current), usage: current.usage, quota: current.quota,
    lastSample: samples?.filter(row => row.time <= current.time).at(-1)?.time ?? null,
    trendUnavailable: samples === null };
}
