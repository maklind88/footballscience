export async function requestWeek(operation, start, token, body) {
  const response = await fetch("/api/app-state?" + new URLSearchParams({ [operation]: start }), {
    method: body ? "POST" : "GET", cache: "no-store", signal: AbortSignal.timeout(18000),
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.ok || data.start !== start || (body && data.savedRevision !== body.revision + 1)) {
    throw Object.assign(new Error(), { status: response.status, reason: data?.reason });
  }
  return data;
}
