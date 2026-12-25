import assert from "node:assert/strict";
import test from "node:test";
import worker from "../workers/onika-public-api/index.js";

const originalFetch = globalThis.fetch;
const originalCaches = globalThis.caches;
function cacheHarness() {
  const values = new Map();
  return {
    values,
    api: {
      async match(request) {
        const response = values.get(String(request.url));
        return response ? response.clone() : undefined;
      },
      async put(request, response) {
        values.set(String(request.url), response.clone());
      }
    }
  };
}
function context() {
  return { waitUntil(promise) { Promise.resolve(promise).catch(() => {}); } };
}
test.afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalCaches === undefined) delete globalThis.caches;
  else globalThis.caches = originalCaches;
});

test("health endpoint returns service identity without upstream access", async () => {
  globalThis.fetch = () => { throw new Error("upstream must not be called"); };
  const response = await worker.fetch(new Request("https://worker.test/health"), {}, context());
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, service: "onika-public-api", build: "onika-public-api-1" });
});

test("public proxy rejects write methods and unknown paths", async () => {
  const write = await worker.fetch(new Request("https://worker.test/api/animes", { method: "POST" }), {}, context());
  const unknown = await worker.fetch(new Request("https://worker.test/api/anything"), {}, context());
  assert.equal(write.status, 405);
  assert.equal(unknown.status, 404);
});

test("catalog proxy validates query parameters before upstream fetch", async () => {
  globalThis.fetch = () => { throw new Error("upstream must not be called"); };
  const response = await worker.fetch(new Request("https://worker.test/api/animes?unexpected=1"), {}, context());
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: "unsupported_catalog_filter" });
});

test("fresh catalog response is cached under the exact page and filters", async () => {
  const cache = cacheHarness();
  globalThis.caches = { default: cache.api };
  let target = "";
  globalThis.fetch = async url => {
    target = String(url);
    return Response.json([{ id: 17, russian: "Тест" }]);
  };
  const request = new Request("https://worker.test/api/animes?page=2&limit=1&order=ranked&censored=true");
  const response = await worker.fetch(request, {}, context());
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), [{ id: 17, russian: "Тест" }]);
  assert.ok(target.includes("/api/animes?page=2"));
  assert.equal(cache.values.size, 1);
  assert.ok([...cache.values.keys()][0].includes("page=2&limit=1&order=ranked&censored=true"));
});

test("transient upstream failure serves only the exact cached query", async () => {
  const cache = cacheHarness();
  globalThis.caches = { default: cache.api };
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return calls === 1
      ? Response.json([{ id: 42, russian: "Сохранённый ответ" }])
      : new Response("unavailable", { status: 503 });
  };
  const request = new Request("https://worker.test/api/animes?page=1&limit=1&order=popularity&censored=true");
  const first = await worker.fetch(request, {}, context());
  const second = await worker.fetch(request, {}, context());
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(second.headers.get("x-onika-cache"), "STALE");
  assert.deepEqual(await second.json(), [{ id: 42, russian: "Сохранённый ответ" }]);
  const different = await worker.fetch(new Request("https://worker.test/api/animes?page=2&limit=1&order=popularity&censored=true"), {}, context());
  assert.equal(different.status, 502);
});

test("a valid 404 is never replaced with stale content", async () => {
  const cache = cacheHarness();
  globalThis.caches = { default: cache.api };
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return calls === 1 ? Response.json({ id: 3 }) : new Response("missing", { status: 404 });
  };
  const request = new Request("https://worker.test/api/animes/3");
  await worker.fetch(request, {}, context());
  const response = await worker.fetch(request, {}, context());
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: "not_found" });
});

test("release episode lists use exact-key stale fallback", async () => {
  const cache = cacheHarness();
  globalThis.caches = { default: cache.api };
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return calls === 1
      ? Response.json({ alias: "naruto", episodes: [{ ordinal: 1 }] })
      : new Response("unavailable", { status: 503 });
  };
  const request = new Request("https://worker.test/api/aniliberty/release/naruto");
  const first = await worker.fetch(request, {}, context());
  const second = await worker.fetch(request, {}, context());
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(second.headers.get("x-onika-cache"), "STALE");
  assert.deepEqual(await second.json(), { alias: "naruto", episodes: [{ ordinal: 1 }] });
});

test("episode stream metadata is fetched fresh and never cached", async () => {
  const cache = cacheHarness();
  globalThis.caches = { default: cache.api };
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return Response.json({ hls: { url: `https://cdn.example/${calls}.m3u8` } });
  };
  const request = new Request("https://worker.test/api/aniliberty/episode/123e4567-e89b-12d3-a456-426614174000");
  await worker.fetch(request, {}, context());
  await worker.fetch(request, {}, context());
  assert.equal(calls, 2);
  assert.equal(cache.values.size, 0);
});

test("release 404 remains a real empty result, not stale data", async () => {
  const cache = cacheHarness();
  globalThis.caches = { default: cache.api };
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return calls === 1 ? Response.json({ episodes: [{ ordinal: 1 }] }) : new Response("missing", { status: 404 });
  };
  const request = new Request("https://worker.test/api/aniliberty/release/known");
  await worker.fetch(request, {}, context());
  const response = await worker.fetch(request, {}, context());
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: "release_not_found" });
});
test("a valid empty catalog response replaces stale data", async () => {
  const cache = cacheHarness();
  globalThis.caches = { default: cache.api };
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return calls === 1 ? Response.json([{ id: 8 }]) : Response.json([]);
  };
  const request = new Request("https://worker.test/api/animes?page=8&limit=1&order=popularity&censored=true");
  await worker.fetch(request, {}, context());
  const response = await worker.fetch(request, {}, context());
  assert.equal(response.status, 200);
  assert.notEqual(response.headers.get("x-onika-cache"), "STALE");
  assert.deepEqual(await response.json(), []);
});


test("AniLiberty uses its official mirror after a transient primary failure", async () => {
  const cache = cacheHarness();
  globalThis.caches = { default: cache.api };
  const hosts = [];
  globalThis.fetch = async url => {
    const target = new URL(String(url));
    hosts.push(target.hostname);
    if (target.hostname === "aniliberty.top") return new Response("unavailable", { status: 503 });
    return Response.json({ alias: "test-release", episodes: [] });
  };
  const request = new Request("https://worker.test/api/aniliberty/release/test-release");
  const response = await worker.fetch(request, {}, context());
  assert.equal(response.status, 200);
  assert.deepEqual(hosts, ["aniliberty.top", "anilibria.top"]);
  assert.deepEqual(await response.json(), { alias: "test-release", episodes: [] });
});

test("AniLiberty retries on the mirror after a primary network error", async () => {
  const hosts = [];
  globalThis.fetch = async url => {
    const target = new URL(String(url));
    hosts.push(target.hostname);
    if (target.hostname === "aniliberty.top") throw new Error("primary unreachable");
    return Response.json({ id: "episode" });
  };
  const request = new Request("https://worker.test/api/aniliberty/episode/123e4567-e89b-12d3-a456-426614174000");
  const response = await worker.fetch(request, {}, context());
  assert.equal(response.status, 200);
  assert.deepEqual(hosts, ["aniliberty.top", "anilibria.top"]);
});

test("AniLiberty does not query the mirror for a valid primary 404", async () => {
  const hosts = [];
  globalThis.fetch = async url => {
    hosts.push(new URL(String(url)).hostname);
    return new Response("missing", { status: 404 });
  };
  const request = new Request("https://worker.test/api/aniliberty/release/does-not-exist");
  const response = await worker.fetch(request, {}, context());
  assert.equal(response.status, 404);
  assert.deepEqual(hosts, ["aniliberty.top"]);
});
