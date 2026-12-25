import test from "node:test";
import assert from "node:assert/strict";
import { listAnime, searchAnime, randomAnime, getAnimeById, getAnimeDetails } from "../src/api/shikimori.js";

const originalFetch = globalThis.fetch;
test.afterEach(() => { globalThis.fetch = originalFetch; });

test("empty search returns an empty list without a request", async () => {
  globalThis.fetch = () => { throw new Error("unexpected fetch"); };
  assert.deepEqual(await searchAnime("  "), []);
});

test("popular list is requested and normalized", async () => {
  let request = "";
  globalThis.fetch = async (url) => {
    request = String(url);
    return { ok: true, json: async () => [{
      id: 1, name: "Cowboy Bebop", russian: "Ковбой Бибоп", score: "8.75",
      aired_on: "1998-04-03", episodes: 26,
      image: { preview: "//shikimori.one/system/animes/example.jpg" },
      url: "/animes/1-cowboy-bebop"
    }] };
  };
  const [anime] = await listAnime({ order: "popularity", limit: 12 });
  const url = new URL(request);
  assert.equal(url.pathname, "/api/animes");
  assert.equal(url.searchParams.get("order"), "popularity");
  assert.equal(anime.title, "Ковбой Бибоп");
  assert.equal(anime.score, 8.75);
  assert.equal(anime.year, "1998");
  assert.equal(anime.poster, "https://shikimori.one/system/animes/example.jpg");
});

test("missing numeric fields remain null instead of becoming zero", async () => {
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => [{ id: 2, name: "Unknown", score: null, episodes: null, episodes_aired: null }]
  });
  const [anime] = await listAnime();
  assert.equal(anime.score, null);
  assert.equal(anime.episodes, null);
  assert.equal(anime.episodesAired, null);
});

test("search sends a query and catalog filters to Shikimori", async () => {
  let request = "";
  globalThis.fetch = async (url) => {
    request = String(url);
    return { ok: true, json: async () => [] };
  };
  assert.deepEqual(await searchAnime("naruto", {
    kind: "tv", status: "released", score: "8", order: "ranked"
  }), []);
  const url = new URL(request);
  assert.equal(url.searchParams.get("search"), "naruto");
  assert.equal(url.searchParams.get("kind"), "tv");
  assert.equal(url.searchParams.get("status"), "released");
  assert.equal(url.searchParams.get("score"), "8");
  assert.equal(url.searchParams.get("order"), "ranked");
});

test("random anime uses the random order", async () => {
  let request = "";
  globalThis.fetch = async (url) => {
    request = String(url);
    return { ok: true, json: async () => [] };
  };
  assert.equal(await randomAnime(), null);
  assert.equal(new URL(request).searchParams.get("order"), "random");
});

test("invalid filters are ignored and pagination is bounded", async () => {
  let request = "";
  globalThis.fetch = async (url) => {
    request = String(url);
    return { ok: true, json: async () => [] };
  };
  await listAnime({ page: -10, limit: 1000, order: "not-an-order", kind: "not-a-kind", status: "bad", score: 99 });
  const url = new URL(request);
  assert.equal(url.searchParams.get("page"), "1");
  assert.equal(url.searchParams.get("limit"), "50");
  assert.equal(url.searchParams.get("order"), "popularity");
  assert.equal(url.searchParams.has("kind"), false);
  assert.equal(url.searchParams.has("status"), false);
  assert.equal(url.searchParams.has("score"), false);
});

test("HTTP errors are surfaced with useful rate-limit messaging", async () => {
  globalThis.fetch = async () => ({ ok: false, status: 429 });
  await assert.rejects(() => listAnime(), /ограничил запросы/);
  globalThis.fetch = async () => ({ ok: false, status: 503 });
  await assert.rejects(() => listAnime(), /HTTP 503/);
});

test("unexpected JSON formats are rejected", async () => {
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ data: [] }) });
  await assert.rejects(() => listAnime(), /неожиданный формат/);
});

test("anime detail is fetched through the public Onika API", async () => {
  let request = "";
  globalThis.fetch = async url => {
    request = String(url);
    return { ok: true, json: async () => ({ id: 42, name: "Example", russian: "Пример", score: "8.2", image: { preview: "//shikimori.one/poster.jpg" } }) };
  };
  const anime = await getAnimeById(42);
  assert.equal(new URL(request).origin, "https://onika-public-api.support-onikaanime.workers.dev");
  assert.equal(new URL(request).pathname, "/api/animes/42");
  assert.equal(anime.id, "42");
  assert.equal(anime.title, "Пример");
});

test("anime detail loads screenshots through the Onika API", async () => {
  const requests = [];
  globalThis.fetch = async url => {
    requests.push(String(url));
    if (requests.length === 1) return {
      ok: true,
      json: async () => ({ id: 51, name: "Detail", russian: "Карточка", description: "Описание", genres: [{ russian: "Фантастика" }] })
    };
    return {
      ok: true,
      json: async () => [{ original: "https://shikimori.one/screens/one.jpg" }, { original: "https://evil.example/bad.jpg" }]
    };
  };
  const anime = await getAnimeDetails(51);
  assert.equal(anime.description, "Описание");
  assert.deepEqual(anime.genres, ["Фантастика"]);
  assert.deepEqual(anime.screenshots, ["https://shikimori.one/screens/one.jpg"]);
  assert.equal(new URL(requests[1]).pathname, "/api/animes/51/screenshots");
});
