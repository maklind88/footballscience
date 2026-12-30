export function createVideoRequest(label, getAuthToken, { includeStatus = false, checkAbort = false } = {}) {
  return async function requestJson(url, options = {}) {
    const headers = { "Content-Type": "application/json" };
    const token = await (getAuthToken ? getAuthToken() : "");
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(url, { ...options, headers: { ...headers, ...(options.headers || {}) } });
    const payload = await response.json().catch(() => ({}));
    if (checkAbort) options.signal?.throwIfAborted();
    if (!response.ok || payload?.ok === false) {
      const error = new Error(payload?.reason || `${label} request failed (${response.status}).`);
      if (includeStatus) error.status = response.status;
      if (includeStatus && response.status === 429) {
        const seconds = Number(response.headers?.get?.("Retry-After"));
        if (seconds > 0 && seconds <= 120) error.retryAfter = Math.ceil(seconds);
      }
      throw error;
    }
    return payload;
  };
}
