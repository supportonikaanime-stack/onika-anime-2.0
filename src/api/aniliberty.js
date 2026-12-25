const API_BASE = "https://onika-public-api.support-onikaanime.workers.dev";
const TIMEOUT_MS = 9000;
async function requestJson(path, { signal, timeout = TIMEOUT_MS } = {}) {
  const controller = new AbortController();
  const abort = () => controller.abort(signal?.reason);
  if (signal?.aborted) abort();
  else signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(() => controller.abort(new DOMException("Request timed out", "TimeoutError")), timeout);
  try {
    let response;
    try {
      response = await fetch(new URL(path, API_BASE), {
        headers: { Accept: "application/json" },
        credentials: "omit",
        redirect: "error",
        signal: controller.signal
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new Error(controller.signal.aborted
        ? "AniLiberty не ответил вовремя."
        : "Не удалось связаться с AniLiberty через Onika API.");
    }
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      if (response.status === 404) throw new Error("Релиз или серия не найдены.");
      if (response.status === 429) throw new Error("AniLiberty ограничил запросы. Попробуй позже.");
      throw new Error(`AniLiberty временно недоступен (HTTP ${response.status}).`);
    }
    return payload;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}
export async function searchReleases(query, options = {}) {
  const value = typeof query === "string" ? query.trim().slice(0, 256) : "";
  if (!value) return [];
  const payload = await requestJson(`/api/aniliberty/search?query=${encodeURIComponent(value)}`, options);
  if (!Array.isArray(payload)) throw new Error("AniLiberty вернул неожиданный формат списка релизов.");
  return payload;
}
export async function getRelease(key, options = {}) {
  const value = String(key ?? "");
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(value)) throw new Error("Некорректный идентификатор релиза.");
  return requestJson(`/api/aniliberty/release/${encodeURIComponent(value)}`, options);
}
export async function getEpisode(id, options = {}) {
  const value = String(id ?? "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new Error("Некорректный идентификатор серии.");
  }
  return requestJson(`/api/aniliberty/episode/${encodeURIComponent(value)}`, { ...options, timeout: 12000 });
}
