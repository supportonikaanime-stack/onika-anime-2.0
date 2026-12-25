const API_BASE = "https://shikimori.one/api/animes";
const IMAGE_HOST = "shikimori.one";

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
  return {
    id: String(item.id),
    title,
    originalTitle: String(item.name || ""),
    score: Number.isFinite(Number(item.score)) ? Number(item.score) : null,
    year: item.aired_on ? String(item.aired_on).slice(0, 4) : null,
    kind: String(item.kind || ""),
    status: String(item.status || ""),
    episodes: Number.isFinite(Number(item.episodes)) ? Number(item.episodes) : null,
    episodesAired: Number.isFinite(Number(item.episodes_aired)) ? Number(item.episodes_aired) : null,
    poster: safeImageUrl(item.image?.original || item.image?.preview),
    url: typeof item.url === "string" && item.url.startsWith("/") ? new URL(item.url, "https://shikimori.one").href : "",
  };
}

export async function listAnime({ page = 1, limit = 12, order = "popularity", search = "", signal } = {}) {
  const params = new URLSearchParams({
    page: String(Math.max(1, Math.floor(Number(page) || 1))),
    limit: String(Math.min(50, Math.max(1, Math.floor(Number(limit) || 12)))),
    order,
    censored: "true",
  });
  if (search.trim()) params.set("search", search.trim());
  let response;
  try {
    response = await fetch(`${API_BASE}?${params}`, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    });
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    throw new Error("Не удалось связаться с Shikimori. Возможна сетевая ошибка или ограничение CORS.", { cause: error });
  }
  if (!response.ok) throw new Error(`Shikimori вернул HTTP ${response.status}.`);
  const payload = await response.json();
  if (!Array.isArray(payload)) throw new Error("Shikimori вернул неожиданный формат каталога.");
  return payload.map(normalizeAnime).filter(Boolean);
}

export async function searchAnime(query, { signal, page = 1, limit = 12 } = {}) {
  if (typeof query !== "string" || !query.trim()) return [];
  return listAnime({ search: query, page, limit, order: "popularity", signal });
}

export async function randomAnime({ signal } = {}) {
  const items = await listAnime({ page: 1, limit: 1, order: "random", signal });
  return items[0] || null;
}
