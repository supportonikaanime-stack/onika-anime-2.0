const API_BASE = "https://onika-public-api.support-onikaanime.workers.dev/api/animes";
const IMAGE_HOST = "shikimori.one";
const REQUEST_TIMEOUT_MS = 12000;
const ALLOWED_ORDERS = new Set(["popularity", "ranked", "aired_on", "episodes", "name", "random"]);
const ALLOWED_KINDS = new Set(["tv", "movie", "ova", "ona", "special", "tv_special", "music"]);
const ALLOWED_STATUSES = new Set(["anons", "ongoing", "released"]);

function safeImageUrl(value) {
  if (typeof value !== "string" || !value) return "";
  try {
    const url = new URL(value.startsWith("//") ? `https:${value}` : value, "https://shikimori.one");
    const trustedHost = url.hostname === IMAGE_HOST || url.hostname.endsWith(`.${IMAGE_HOST}`);
    return url.protocol === "https:" && trustedHost ? url.href : "";
  } catch {
    return "";
  }
}

function normalizeAnime(item) {
  if (!item || typeof item !== "object" || item.id == null) return null;
  const title = String(item.russian || item.name || "").trim();
  if (!title) return null;
  const rawScore = item.score;
  const score = rawScore == null || rawScore === "" ? null : Number(rawScore);
  const rawEpisodes = item.episodes;
  const episodes = rawEpisodes == null || rawEpisodes === "" ? null : Number(rawEpisodes);
  const rawAired = item.episodes_aired;
  const episodesAired = rawAired == null || rawAired === "" ? null : Number(rawAired);
  const safeScore = Number.isFinite(score) && score >= 0 && score <= 10 ? score : null;
  return {
    id: String(item.id),
    title,
    originalTitle: String(item.name || ""),
    score: safeScore,
    year: item.aired_on ? String(item.aired_on).slice(0, 4) : null,
    kind: String(item.kind || ""),
    status: String(item.status || ""),
    episodes: Number.isFinite(episodes) && episodes >= 0 ? episodes : null,
    episodesAired: Number.isFinite(episodesAired) && episodesAired >= 0 ? episodesAired : null,
    poster: safeImageUrl(item.image?.original || item.image?.preview),
    url: typeof item.url === "string" && item.url.startsWith("/")
      ? new URL(item.url, "https://shikimori.one").href
      : "",
    description: typeof item.description === "string" ? item.description.slice(0, 12000) : "",
    genres: Array.isArray(item.genres) ? item.genres.map(genre => String(genre?.russian || genre?.name || "").trim()).filter(Boolean).slice(0, 20) : [],
  };
}

function positiveInteger(value, fallback, max = Number.MAX_SAFE_INTEGER) {
  const number = Math.floor(Number(value));
  return Number.isFinite(number) && number > 0 ? Math.min(number, max) : fallback;
}

export async function listAnime({
  page = 1,
  limit = 12,
  order = "popularity",
  search = "",
  kind = "",
  status = "",
  score = "",
  signal,
} = {}) {
  const safeOrder = ALLOWED_ORDERS.has(order) ? order : "popularity";
  const params = new URLSearchParams({
    page: String(positiveInteger(page, 1)),
    limit: String(positiveInteger(limit, 12, 50)),
    order: safeOrder,
    censored: "true",
  });
  if (typeof search === "string" && search.trim()) params.set("search", search.trim().slice(0, 120));
  if (ALLOWED_KINDS.has(kind)) params.set("kind", kind);
  if (ALLOWED_STATUSES.has(status)) params.set("status", status);
  const minimumScore = Number(score);
  if (score !== "" && Number.isInteger(minimumScore) && minimumScore >= 1 && minimumScore <= 10) {
    params.set("score", String(minimumScore));
  }

  const controller = new AbortController();
  const abortFromCaller = () => controller.abort(signal?.reason);
  if (signal?.aborted) abortFromCaller();
  else signal?.addEventListener("abort", abortFromCaller, { once: true });
  const timeoutId = setTimeout(() => controller.abort(new DOMException("Request timed out", "TimeoutError")), REQUEST_TIMEOUT_MS);

  try {
    let response;
    try {
      response = await fetch(`${API_BASE}?${params}`, {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: controller.signal,
        credentials: "omit",
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      if (controller.signal.aborted) {
        throw new Error("Shikimori не ответил за 12 секунд. Попробуй ещё раз.", { cause: error });
      }
      throw new Error("Не удалось связаться с Shikimori. Проверь подключение к интернету.", { cause: error });
    }
    if (!response.ok) {
      if (response.status === 429) throw new Error("Shikimori временно ограничил запросы. Подожди немного и попробуй снова.");
      if (response.status >= 500) throw new Error(`Shikimori временно недоступен (HTTP ${response.status}).`);
      throw new Error(`Shikimori вернул HTTP ${response.status}.`);
    }
    let payload;
    try {
      payload = await response.json();
    } catch (error) {
      throw new Error("Shikimori вернул некорректный ответ.", { cause: error });
    }
    if (!Array.isArray(payload)) throw new Error("Shikimori вернул неожиданный формат каталога.");
    return payload.map(normalizeAnime).filter(Boolean);
  } finally {
    clearTimeout(timeoutId);
    signal?.removeEventListener("abort", abortFromCaller);
  }
}

export async function getAnimeById(id, { signal } = {}) {
  const safeId = String(id ?? "");
  if (!/^[1-9]\d{0,14}$/.test(safeId)) throw new Error("Некорректный идентификатор аниме.");
  const controller = new AbortController();
  const abortFromCaller = () => controller.abort(signal?.reason);
  if (signal?.aborted) abortFromCaller();
  else signal?.addEventListener("abort", abortFromCaller, { once: true });
  const timeoutId = setTimeout(() => controller.abort(new DOMException("Request timed out", "TimeoutError")), REQUEST_TIMEOUT_MS);
  try {
    let response;
    try {
      response = await fetch(`${API_BASE}/${safeId}`, {
        headers: { Accept: "application/json" },
        credentials: "omit",
        signal: controller.signal
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new Error(controller.signal.aborted
        ? "Shikimori не ответил за 12 секунд. Попробуй ещё раз."
        : "Не удалось связаться с Shikimori. Проверь подключение к интернету.", { cause: error });
    }
    if (!response.ok) throw new Error(response.status === 404
      ? "Аниме не найдено."
      : `Не удалось загрузить карточку аниме (HTTP ${response.status}).`);
    const payload = await response.json();
    const anime = normalizeAnime(payload);
    if (!anime) throw new Error("Shikimori вернул некорректную карточку аниме.");
    return anime;
  } finally {
    clearTimeout(timeoutId);
    signal?.removeEventListener("abort", abortFromCaller);
  }
}

export async function getAnimeDetails(id, { signal } = {}) {
  const anime = await getAnimeById(id, { signal });
  const controller = new AbortController();
  const abortFromCaller = () => controller.abort(signal?.reason);
  if (signal?.aborted) abortFromCaller();
  else signal?.addEventListener("abort", abortFromCaller, { once: true });
  const timeoutId = setTimeout(() => controller.abort(new DOMException("Request timed out", "TimeoutError")), 8000);
  try {
    let response;
    try {
      response = await fetch(`${API_BASE}/${encodeURIComponent(String(id))}/screenshots`, {
        headers: { Accept: "application/json" },
        credentials: "omit",
        signal: controller.signal
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      return { ...anime, screenshots: [] };
    }
    if (!response.ok) return { ...anime, screenshots: [] };
    const payload = await response.json().catch(() => []);
    const screenshots = Array.isArray(payload)
      ? payload.map(item => safeImageUrl(item?.original || item?.x166 || item?.url || "")).filter(Boolean).slice(0, 12)
      : [];
    return { ...anime, screenshots };
  } finally {
    clearTimeout(timeoutId);
    signal?.removeEventListener("abort", abortFromCaller);
  }
}

export async function searchAnime(query, { signal, page = 1, limit = 12, kind = "", status = "", score = "", order = "popularity" } = {}) {
  if (typeof query !== "string" || !query.trim()) return [];
  return listAnime({ search: query, page, limit, order, kind, status, score, signal });
}

export async function randomAnime({ signal } = {}) {
  const items = await listAnime({ page: 1, limit: 1, order: "random", signal });
  return items[0] || null;
}
