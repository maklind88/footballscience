export const timelineClipLimit = 10000;

// Load pages contain 200 clips, check pages 1000. The setup revision is
// appended to the first page only, so compare it separately from ordered hashes.
function comparable(versions) {
  const setup = [], clips = [];
  for (const version of versions) {
    if (String(version).startsWith("training:")) setup.push(version);
    else clips.push(version);
  }
  return clips.concat(setup);
}

// Compare server revisions for this exact video. Only a change warrants a full
// clip request; no collaboration session, shared draft or timeline write is needed.
export function createStaffSync({ win, list, active, refresh, onStatus = () => {} }) {
  let timer;
  let generation = 0;
  let controller;
  let wake;
  let offline;
  let status = "";
  function report(message) {
    status = message;
    onStatus(message);
  }
  const synced = () => report("Checked " + new Date().toLocaleTimeString("en-GB"));

  function stop() {
    generation++;
    win.clearTimeout(timer);
    controller?.abort();
    if (wake) {
      win.removeEventListener?.("online", wake);
      win.removeEventListener?.("offline", offline);
      win.document?.removeEventListener?.("visibilitychange", wake);
      wake = null;
    }
    report("");
  }

  function watch(query, versions, viewerId) {
    stop();
    if (!viewerId || !query.matchId || !query.videoId) return;
    synced();
    const current = generation;
    const expected = comparable(versions);
    let delay = 4000;
    let checking = false;
    function schedule(ms) {
      win.clearTimeout(timer);
      timer = win.setTimeout(check, ms);
    }
    async function check() {
      if (checking || current !== generation) return;
      checking = true;
      try {
        if (win.navigator?.onLine === false) return report("Offline");
        if (!active(query)) return;
        controller = new AbortController();
        const latest = [];
        for (let offset = 0; offset < timelineClipLimit; offset += 1000) {
          const page = await list({ ...query, timeline: "check", offset }, { signal: controller.signal });
          if (generation !== current || !active(query)) return;
          if (page.viewerId !== viewerId || !Array.isArray(page.versions)) {
            stop();
            report("Reopen video");
            return;
          }
          latest.push(...page.versions);
          if (page.pageSize < 1000) break;
        }
        if (latest.length !== expected.length || comparable(latest).some((value, i) => value !== expected[i])) {
          await refresh(viewerId);
        } else synced();
        delay = 4000;
      } catch {
        if (generation !== current) return;
        report(win.navigator?.onLine === false ? "Offline" : "Retry pending");
        // Keep the last good snapshot while offline. Retry without disturbing playback.
        delay = Math.min(delay * 2, 60000);
      } finally {
        checking = false;
        if (generation === current) schedule(delay);
      }
    }
    wake = () => {
      if (!checking && current === generation && !win.document?.hidden) schedule(0);
    };
    offline = () => {
      report("Offline");
      controller?.abort();
    };
    win.addEventListener?.("offline", offline);
    win.addEventListener?.("online", wake);
    win.document?.addEventListener?.("visibilitychange", wake);
    schedule(delay);
  }

  return { watch, stop, checkNow: () => wake?.(), paint: () => onStatus(status) };
}
