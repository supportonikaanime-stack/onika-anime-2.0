import assert from "node:assert/strict";
import test from "node:test";
import { getEpisode, getRelease, searchReleases, selectHlsStream } from "../src/api/aniliberty.js";

test("searchReleases extracts a nested AniLiberty release array", async (t) => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async url => {
    assert.equal(new URL(String(url)).pathname, "/api/aniliberty/search");
    return Response.json({ data: { items: [{ id: 11, alias: "example" }] } });
  };
  t.after(() => { globalThis.fetch = originalFetch; });
  const result = await searchReleases("Example");
  assert.deepEqual(result, [{ id: 11, alias: "example" }]);
});

test("getRelease and getEpisode use fixed Onika API routes", async (t) => {
  const originalFetch = globalThis.fetch;
  const urls = [];
  globalThis.fetch = async url => {
    urls.push(String(url));
    return Response.json({ ok: true });
  };
  t.after(() => { globalThis.fetch = originalFetch; });
  await getRelease("example-alias");
  await getEpisode("a159552a-9fa7-4737-867b-d22cf7115602");
  assert.equal(new URL(urls[0]).pathname, "/api/aniliberty/release/example-alias");
  assert.equal(new URL(urls[1]).pathname, "/api/aniliberty/episode/a159552a-9fa7-4737-867b-d22cf7115602");
  assert.equal(new URL(urls[0]).origin, "https://onika-public-api.support-onikaanime.workers.dev");
});

test("nested HLS stream selection prefers the highest valid HTTPS playlist", () => {
  const selected = selectHlsStream({
    data: {
      streams: {
        hls_480: "https://cdn.example/480.m3u8",
        hls_1080: "https://cdn.example/1080.m3u8",
        hls_720: "https://cdn.example/720.m3u8",
        preview: "https://cdn.example/preview.m3u8",
        hls_2160: "http://cdn.example/insecure.m3u8"
      }
    }
  });
  assert.equal(selected, "https://cdn.example/1080.m3u8");
});
