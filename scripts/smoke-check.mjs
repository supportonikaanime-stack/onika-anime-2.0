const API_BASE = (process.env.ONIKA_API_BASE || "https://onika-public-api.support-onikaanime.workers.dev").replace(/\/$/, "");
const SITE_BASE = (process.env.ONIKA_SITE_BASE || "https://supportonikaanime-stack.github.io/onika-anime-2.0/").replace(/\/$/, "") + "/";
const timeout = () => AbortSignal.timeout(10000);

async function fetchWithRetry(url, attempts = 3) {
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const response = await fetch(url, { signal: timeout(), redirect: "error" });
      if (response.ok || response.status !== 404 || attempt === attempts - 1) return response;
      await new Promise(resolve => setTimeout(resolve, 1000 * (attempt + 1)));
    } catch (error) {
      lastError = error;
      if (attempt === attempts - 1) throw error;
      await new Promise(resolve => setTimeout(resolve, 1000 * (attempt + 1)));
    }
  }
  throw lastError || new Error("Smoke request failed.");
}

const pages = [
  ["", "ONIKA"],
  ["catalog.html", "catalog-results"],
  ["collection.html", "library-results"],
  ["profile.html", "profile-heading"],
  ["settings.html", "settings-form"],
  ["anime.html", "anime-detail"],
  ["watch.html", "watch-video"],
  ["auth.html", "login-form"]
];
for (const [path, marker] of pages) {
  const response = await fetchWithRetry(new URL(path, SITE_BASE));
  if (!response.ok) throw new Error(`Page ${path || "/"} returned HTTP ${response.status}`);
  const html = await response.text();
  if (!html.includes(marker)) throw new Error(`Page ${path || "/"} is missing expected marker ${marker}`);
  console.log(`OK page ${path || "/"}: HTTP ${response.status}`);
}

const healthResponse = await fetchWithRetry(new URL("/health", API_BASE));
if (!healthResponse.ok) throw new Error(`API health returned HTTP ${healthResponse.status}`);
const health = await healthResponse.json();
if (health?.ok !== true || health?.service !== "onika-public-api") throw new Error("Unexpected API health payload.");
console.log("OK API health");

const catalogUrl = new URL("/api/animes", API_BASE);
catalogUrl.search = new URLSearchParams({ page: "1", limit: "1", order: "popularity", censored: "true" });
const catalogResponse = await fetchWithRetry(catalogUrl);
if (!catalogResponse.ok) throw new Error(`Catalog API returned HTTP ${catalogResponse.status}`);
const catalog = await catalogResponse.json();
if (!Array.isArray(catalog)) throw new Error("Catalog API did not return an array.");
console.log(`OK catalog API: ${catalog.length} item(s)`);

const SUPABASE_URL = "https://wsaykqhojwfhpqzxptke.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_POCZfCJH8M-9Oj3qVKV6pw_GrzJBppw";
const restUrl = new URL("/rest/v1/users", SUPABASE_URL);
restUrl.search = new URLSearchParams({ select: "id", limit: "0" });
const restResponse = await fetch(restUrl, { headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Accept: "application/json" }, signal: timeout() });
if (!restResponse.ok) throw new Error(`Supabase Data API returned HTTP ${restResponse.status}`);
console.log("OK Supabase Data API");

const progressUrl = new URL("/functions/v1/onika-player-progress", SUPABASE_URL);
const origin = "https://supportonikaanime-stack.github.io";
const preflight = await fetch(progressUrl, {
  method: "OPTIONS",
  headers: {
    Origin: origin,
    "access-control-request-method": "POST",
    "access-control-request-headers": "authorization, apikey, content-type"
  },
  signal: timeout()
});
if (preflight.status !== 204 || preflight.headers.get("access-control-allow-origin") !== origin) {
  throw new Error(`Player progress CORS preflight failed (HTTP ${preflight.status})`);
}
console.log("OK player progress CORS");

const authGate = await fetch(progressUrl, {
  method: "POST",
  headers: { apikey: SUPABASE_PUBLISHABLE_KEY, "content-type": "application/json" },
  body: JSON.stringify({ action: "pull" }),
  signal: timeout()
});
if (authGate.status !== 401) {
  throw new Error(`Player progress function should reject anonymous calls with HTTP 401, got ${authGate.status}`);
}
console.log("OK player progress function rejects anonymous requests");

const aniSearchUrl = new URL("/api/aniliberty/search", API_BASE);
aniSearchUrl.searchParams.set("query", "Naruto");
const aniSearchResponse = await fetch(aniSearchUrl, { signal: timeout() });
if (!aniSearchResponse.ok) throw new Error(`AniLiberty search returned HTTP ${aniSearchResponse.status}`);
const aniSearchPayload = await aniSearchResponse.json();
function findRelease(value, depth = 0, seen = new Set()) {
  if (!value || typeof value !== "object" || depth > 8 || seen.has(value)) return null;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findRelease(item, depth + 1, seen);
      if (found) return found;
    }
    return null;
  }
  const key = String(value.alias || value.id || "");
  if (/^[A-Za-z0-9_-]{1,128}$/.test(key) && (value.name || value.title || value.episodes_total != null)) return value;
  for (const item of Object.values(value)) {
    const found = findRelease(item, depth + 1, seen);
    if (found) return found;
  }
  return null;
}
const sampleRelease = findRelease(aniSearchPayload);
if (sampleRelease) {
  const releaseKey = String(sampleRelease.alias || sampleRelease.id);
  const releaseResponse = await fetch(new URL(`/api/aniliberty/release/${encodeURIComponent(releaseKey)}`, API_BASE), { signal: timeout() });
  if (!releaseResponse.ok) throw new Error(`AniLiberty release list returned HTTP ${releaseResponse.status}`);
  const releasePayload = await releaseResponse.json();
  if (!releasePayload || typeof releasePayload !== "object") throw new Error("AniLiberty release list returned an unexpected payload.");
  console.log("OK AniLiberty release list");
  function collectEpisodeIds(value, depth = 0, seen = new Set(), insideEpisodeList = false, output = []) {
    if (!value || typeof value !== "object" || depth > 8 || seen.has(value)) return output;
    seen.add(value);
    if (Array.isArray(value)) {
      const looksLikeEpisodeList = value.some(item => item && typeof item === "object" &&
        (item.ordinal != null || item.episode != null || item.sort_order != null));
      for (const item of value) {
        if (looksLikeEpisodeList && item && typeof item === "object") {
          const candidate = String(item.uuid || item.episode_id || item.id || "");
          if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(candidate)) output.push(candidate);
        }
        collectEpisodeIds(item, depth + 1, seen, insideEpisodeList || looksLikeEpisodeList, output);
      }
      return output;
    }
    if (insideEpisodeList) {
      const candidate = String(value.uuid || value.episode_id || value.id || "");
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(candidate)) output.push(candidate);
    }
    for (const [key, item] of Object.entries(value)) {
      collectEpisodeIds(item, depth + 1, seen, insideEpisodeList || /episodes?/i.test(key), output);
    }
    return output;
  }
  const episodeIds = [...new Set(collectEpisodeIds(releasePayload))].slice(0, 5);
  let episodeResolved = false;
  for (const episodeId of episodeIds) {
    const episodeResponse = await fetch(new URL(`/api/aniliberty/episode/${episodeId}`, API_BASE), { signal: timeout() });
    console.log(`AniLiberty episode candidate ${episodeId}: HTTP ${episodeResponse.status}`);
    if (episodeResponse.status === 404) continue;
    if (!episodeResponse.ok) throw new Error(`AniLiberty episode metadata returned HTTP ${episodeResponse.status}`);
    const episodePayload = await episodeResponse.json();
    if (!episodePayload || typeof episodePayload !== "object") throw new Error("AniLiberty episode metadata returned an unexpected payload.");
    episodeResolved = true;
    console.log("OK AniLiberty episode metadata (HLS stream URL only)");
    break;
  }
  if (episodeIds.length && !episodeResolved) {
    throw new Error("No episode ID from the selected AniLiberty release resolved through the episode API.");
  }
  if (!episodeIds.length) console.log("AniLiberty release has no UUID episode to smoke-test");
} else {
  console.log("OK AniLiberty search (no matching release to inspect)");
}


