import test from "node:test";
import assert from "node:assert/strict";
import { listAnime, searchAnime } from "../src/api/shikimori.js";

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

test("search sends a query to Shikimori", async () => {
  let request = "";
  globalThis.fetch = async (url) => {
    request = String(url);
    return { ok: true, json: async () => [] };
  };
  assert.deepEqual(await searchAnime("naruto"), []);
  assert.equal(new URL(request).searchParams.get("search"), "naruto");
});

test("HTTP errors are surfaced", async () => {
  globalThis.fetch = async () => ({ ok: false, status: 503 });
  await assert.rejects(() => listAnime(), /HTTP 503/);
});
