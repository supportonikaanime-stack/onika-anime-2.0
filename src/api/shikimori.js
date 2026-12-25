/**
 * Shikimori adapter.
 * Verify the current official API contract and browser CORS policy before
 * enabling network requests. Provider-specific behavior belongs here.
 */
export async function searchAnime(query, { signal } = {}) {
  if (typeof query !== "string" || !query.trim()) return [];
  if (signal?.aborted) throw new DOMException("Request aborted", "AbortError");
  // Fail closed until the current API contract is verified.
  throw new Error("Shikimori API adapter is not configured yet");
}