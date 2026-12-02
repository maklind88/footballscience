const RETRY_DELAYS_MS = [450, 900, 1800];
const RETRY_HTTP = new Set([408, 429, 502, 503, 504]);

function abortError(signal) {
  return signal?.reason || new DOMException("Tracking was cancelled.", "AbortError");
}

function waitForRetry(milliseconds, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(abortError(signal)); return; }
    const abort = () => { clearTimeout(timer); reject(abortError(signal)); };
    const timer = setTimeout(() => { signal?.removeEventListener("abort", abort); resolve(); }, milliseconds);
    signal?.addEventListener("abort", abort, { once: true });
  });
}

// Retry reads of the same job only. Starting, cancelling and submitting jobs are never retried here.
export async function fetchTrackingJobStatus(statusUrl, sessionToken, {
  fetcher = fetch, signal, wait = waitForRetry, timeoutMs = 5000,
} = {}) {
  for (let attempt = 0; ; attempt++) {
    if (signal?.aborted) throw abortError(signal);
    const controller = new AbortController();
    const abort = () => controller.abort(abortError(signal));
    signal?.addEventListener("abort", abort, { once: true });
    const timeout = setTimeout(() => controller.abort(new DOMException("Status read timed out.", "TimeoutError")), timeoutMs);
    let response, result, failure;
    try {
      response = await fetcher(statusUrl, {
        method: "GET", headers: { "x-football-science-session": sessionToken }, signal: controller.signal,
      });
      if (!RETRY_HTTP.has(response.status)) {
        let payload;
        try { payload = await response.json(); }
        catch (error) {
          if (!(error instanceof SyntaxError)) throw error;
          payload = {};
        }
        result = { ok: response.ok, status: response.status, payload };
      }
    } catch (error) {
      if (signal?.aborted) throw abortError(signal);
      if (response && !response.ok && !RETRY_HTTP.has(response.status)) throw error;
      if (!(error instanceof TypeError) && !controller.signal.aborted) throw error;
      failure = error;
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", abort);
    }
    if (signal?.aborted) throw abortError(signal);
    if (result) return result;
    if (attempt >= RETRY_DELAYS_MS.length) {
      if (response && RETRY_HTTP.has(response.status)) {
        await response.body?.cancel().catch(() => {});
        return { ok: false, status: response.status, payload: {} };
      }
      throw failure;
    }
    // Release a failed response body before opening the next connection.
    await response?.body?.cancel().catch(() => {});
    await wait(RETRY_DELAYS_MS[attempt], signal);
  }
}
