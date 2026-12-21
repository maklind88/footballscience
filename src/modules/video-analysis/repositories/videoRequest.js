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
      throw error;
    }
    return payload;
  };
}
