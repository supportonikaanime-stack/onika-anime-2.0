import assert from "node:assert/strict";
import test from "node:test";
import { progressStorageKey, readLocalProgress, writeLocalProgress } from "../src/api/progress-storage.js";

class MemoryStorage {
  values = new Map();
  getItem(key) { return this.values.has(key) ? this.values.get(key) : null; }
  setItem(key, value) { this.values.set(key, String(value)); }
}

test("guest and account playback progress are isolated", () => {
  const storage = new MemoryStorage();
  writeLocalProgress("user-a", { "release:1": { position: 100 } }, storage);
  writeLocalProgress("user-b", { "release:1": { position: 200 } }, storage);
  assert.equal(readLocalProgress("user-a", storage)["release:1"].position, 100);
  assert.equal(readLocalProgress("user-b", storage)["release:1"].position, 200);
  assert.deepEqual(readLocalProgress(null, storage), {});
  assert.notEqual(progressStorageKey("user-a"), progressStorageKey("user-b"));
});

test("legacy unscoped progress migrates only into guest storage", () => {
  const storage = new MemoryStorage();
  storage.setItem("onika-watch-progress-v1", JSON.stringify({ "release:2": { position: 240 } }));
  assert.equal(readLocalProgress(null, storage)["release:2"].position, 240);
  assert.deepEqual(readLocalProgress("user-a", storage), {});
  assert.equal(storage.getItem("onika-watch-progress-v1:guest") !== null, true);
});

test("malformed progress storage safely falls back to an empty object", () => {
  const storage = new MemoryStorage();
  storage.setItem(progressStorageKey("user-a"), "not-json");
  assert.deepEqual(readLocalProgress("user-a", storage), {});
});
