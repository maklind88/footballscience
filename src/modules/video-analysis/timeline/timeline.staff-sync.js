export const timelineClipLimit = 10000;

// Compare server revisions for this exact video. Only a change warrants a full
// clip request; no collaboration session, shared draft or timeline write is needed.
export function createStaffSync({ win, list, active, refresh }) {
  let timer;
  let generation = 0;
  let controller;

  function stop() {
    generation++;
    win.clearTimeout(timer);
    controller?.abort();
  }

  function watch(query, versions, viewerId) {
    stop();
    if (!viewerId || !query.matchId || !query.videoId) return;
    const current = generation;
    let delay = 4000;
    async function check() {
      try {
        if (!active(query)) return;
        controller = new AbortController();
        const latest = [];
        for (let offset = 0; offset < timelineClipLimit; offset += 1000) {
          const page = await list({ ...query, timeline: "check", offset }, { signal: controller.signal });
          if (generation !== current || !active(query) || page.viewerId !== viewerId || !Array.isArray(page.versions)) return;
          latest.push(...page.versions);
          if (page.pageSize < 1000) break;
        }
        if (latest.length !== versions.length || latest.some((value, i) => value !== versions[i])) {
          await refresh();
        }
        delay = 4000;
      } catch {
        // Keep the last good snapshot while offline. Retry without disturbing playback.
        delay = Math.min(delay * 2, 60000);
      } finally {
        if (generation === current) timer = win.setTimeout(check, delay);
      }
    }
    timer = win.setTimeout(check, delay);
  }

  return { watch, stop };
}
