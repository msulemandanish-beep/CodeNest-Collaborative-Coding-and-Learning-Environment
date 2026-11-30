export async function api(path, data, { signal } = {}) {
  const res = await fetch("/api/v2" + path, {
    method: data === undefined ? "GET" : "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: data === undefined ? {} : { "Content-Type": "application/json" },
    body: data === undefined ? undefined : JSON.stringify(data),
    signal: signal || AbortSignal.timeout(15000),
  });
  const value = await res.json().catch(() => {
    throw Error("CodeNest could not respond. Please try again.");
  });
  if (!res.ok) {
    const error = new Error(value.error || "Request failed");
    error.status = res.status;
    throw error;
  }
  return value;
}
