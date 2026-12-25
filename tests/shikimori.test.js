import test from "node:test";
import assert from "node:assert/strict";
import { searchAnime } from "../src/api/shikimori.js";

test("empty query returns an empty list", async () => {
  assert.deepEqual(await searchAnime("   "), []);
});

test("adapter does not fabricate API responses before contract verification", async () => {
  await assert.rejects(() => searchAnime("naruto"), /not configured yet/);
});