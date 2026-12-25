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
  const arrays = [];
  const seen = new Set();
  function visit(value, depth = 0) {
    if (!value || typeof value !== "object" || depth > 8 || seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) {
      if (value.length && value.some(item => item && typeof item === "object") &&
          value.some(item => item.id != null || item.alias || item.release_id)) arrays.push(value);
      value.forEach(item => visit(item, depth + 1));
    } else Object.values(value).forEach(item => visit(item, depth + 1));
  }
  visit(payload);
  if (Array.isArray(payload)) return payload;
  if (arrays.length) return arrays.sort((a, b) => b.length - a.length)[0];
  if (payload && typeof payload === "object") return [payload];
  throw new Error("AniLiberty вернул неожиданный формат списка релизов.");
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

export function selectHlsStream(payload) {
  const streams = new Map();
  const visited = new Set();
  function walk(value, path = "", depth = 0) {
    if (!value || typeof value !== "object" || depth > 8 || visited.has(value)) return;
    visited.add(value);
    for (const [key, child] of Object.entries(value)) {
      const label = path ? `${path}_${key}` : key;
      if (typeof child !== "string") {
        walk(child, label, depth + 1);
        continue;
      }
      if (!child.trim() || /(^|_)(preview|thumbnail|poster|sprite|trailer|teaser|opening|ending)(_|$)/i.test(label)) continue;
      if (!/\\.m3u8(?:[?#]|$)/i.test(child) && !/hls|m3u8/i.test(label)) continue;
      let url;
      try { url = new URL(child, "https://aniliberty.top/api/v1/"); } catch { continue; }
      if (url.protocol !== "https:" || url.username || url.password) continue;
      const height = Number(label.match(/(?:^|_)(2160|1440|1080|720|576|540|480|360|288|240)(?:p)?(?:_|$)/i)?.[1]) || 0;
      const previous = streams.get(url.href);
      if (!previous || height > previous.height) streams.set(url.href, { url: url.href, height });
    }
  }
  walk(payload);
  return [...streams.values()].sort((a, b) => b.height - a.height)[0]?.url || "";
}
