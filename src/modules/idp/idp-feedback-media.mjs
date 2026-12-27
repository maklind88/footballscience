// Staff's media policy allows local video and blobs. Fetch just the authorized
// player export through the storage connection and release it with its viewer.
export async function feedbackMediaSource(source, signal) {
  const url = new URL(source, location.href);
  if (url.origin === location.origin) return url.href;
  if (url.protocol !== "https:" || !url.hostname.endsWith(".supabase.co")
    || !url.pathname.startsWith("/storage/v1/object/sign/football-science-video-reviews/")
    || !url.searchParams.has("token")) throw new Error("Unavailable video source");
  const response = await fetch(url, {
    signal, credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer",
  });
  const limit = 32 * 1024 * 1024; // MAX_PLAYER_CLIP_BYTES
  if (!response.ok || Number(response.headers.get("Content-Length")) > limit) {
    await response.body?.cancel();
    throw new Error("Unavailable video");
  }
  const data = await response.blob();
  signal.throwIfAborted();
  if (!data.size || data.size > limit) throw new Error("Unavailable video");
  const local = URL.createObjectURL(data);
  signal.addEventListener("abort", () => URL.revokeObjectURL(local), { once: true });
  return local;
}
