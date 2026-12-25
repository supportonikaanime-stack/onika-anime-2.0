const LEGACY_KEY = "onika-watch-progress-v1";
export function progressStorageKey(userId = null) {
  return userId ? `${LEGACY_KEY}:${String(userId)}` : `${LEGACY_KEY}:guest`;
}
export function readLocalProgress(userId = null, storage = globalThis.localStorage) {
  const key = progressStorageKey(userId);
  try {
    let raw = storage.getItem(key);
    if (raw === null && !userId) {
      raw = storage.getItem(LEGACY_KEY);
      if (raw !== null) storage.setItem(key, raw);
    }
    const value = JSON.parse(raw || "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}
export function writeLocalProgress(userId, value, storage = globalThis.localStorage) {
  try {
    storage.setItem(progressStorageKey(userId), JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
