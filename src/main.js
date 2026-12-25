import { listAnime, searchAnime, randomAnime, getAnimeById } from "./api/shikimori.js";
import { supabase } from "./auth.js";

const $ = selector => document.querySelector(selector);
const form = $("#search-form");
const input = $("#anime-search");
const state = $("#catalog-state");
const results = $("#catalog-results");
const featured = $("#featured-content");
const heading = $("#catalog-title");
const pagination = $("#pagination");
const previousButton = $("#page-prev");
const nextButton = $("#page-next");
const pageIndicator = $("#page-indicator");
const randomButton = $("#random-anime");
const kindFilter = $("#filter-kind");
const statusFilter = $("#filter-status");
const scoreFilter = $("#filter-score");
const orderFilter = $("#filter-order");
const resetFiltersButton = $("#reset-filters");
const libraryResults = $("#library-results");
const libraryState = $("#library-state");
const libraryFilters = $("#library-filters");

const STORAGE = {
  library: "onika-anime-library-v1",
  profile: "onika-anime-profile-v1",
  settings: "onika-anime-settings-v1",
  pending: "onika-anime-library-pending-v1",
  removed: "onika-anime-library-removed-v1",
};
const PAGE_SIZE = 12;
const STATUS_LABELS = {
  favorite: "❤️ Избранное",
  watching: "Смотрю",
  completed: "Просмотрено",
  planned: "В планах",
  dropped: "Не понравилось",
};
const DEFAULT_PROFILE = { name: "Аниме-зритель" };
const DEFAULT_SETTINGS = { theme: "dark", autoplay: false, privateProfile: true };

let activeController = null;
let randomController = null;
let currentPage = 1;
let currentQuery = "";
let currentOrder = "popularity";
let libraryFilter = "all";
let filterChangeTimer = null;
let lastCatalogItems = [];
let activeUser = null;
let authSyncEpoch = 0;
let activeStorageScope = "guest";
function scopedStorageKey(key) {
  return activeStorageScope === "guest" ? key : `${key}:${activeStorageScope}`;
}
function readStoredArray(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(value) ? value.filter(item => typeof item === "string").slice(0, 1000) : [];
  } catch {
    return [];
  }
}
function updateStoredArray(key, value, add) {
  const values = new Set(readStoredArray(scopedStorageKey(key)));
  if (add) values.add(String(value));
  else values.delete(String(value));
  try { localStorage.setItem(scopedStorageKey(key), JSON.stringify([...values])); } catch {}
}
const storedLibrary = readStored(scopedStorageKey(STORAGE.library), []);
function safeShikimoriUrl(value) {
  if (typeof value !== "string" || !value) return "";
  try {
    const url = new URL(value, "https://shikimori.one");
    const hostAllowed = url.hostname === "shikimori.one" || url.hostname.endsWith(".shikimori.one");
    return url.protocol === "https:" && hostAllowed ? url.href : "";
  } catch {
    return "";
  }
}
function sanitizeLibraryEntry(item) {
  if (!item || typeof item !== "object" || !item.anime || typeof item.anime !== "object") return null;
  const source = item.anime;
  const id = source.id == null ? "" : String(source.id);
  const title = typeof source.title === "string" ? source.title.trim().slice(0, 300) : "";
  if (!id || !title || !Object.hasOwn(STATUS_LABELS, item.status)) return null;
  const score = source.score == null ? null : Number(source.score);
  const episodes = source.episodes == null ? null : Number(source.episodes);
  const rating = item.rating == null ? null : Number(item.rating);
  return {
    anime: {
      id,
      title,
      originalTitle: typeof source.originalTitle === "string" ? source.originalTitle.slice(0, 300) : "",
      score: Number.isFinite(score) && score >= 0 && score <= 10 ? score : null,
      year: typeof source.year === "string" ? source.year.slice(0, 4) : null,
      kind: typeof source.kind === "string" ? source.kind : "",
      status: typeof source.status === "string" ? source.status : "",
      episodes: Number.isFinite(episodes) && episodes >= 0 ? episodes : null,
      episodesAired: null,
      poster: safeShikimoriUrl(source.poster),
      url: safeShikimoriUrl(source.url),
    },
    status: item.status,
    rating: Number.isInteger(rating) && rating >= 1 && rating <= 10 ? rating : null,
    updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : "",
  };
}
let library = (Array.isArray(storedLibrary) ? storedLibrary : []).map(sanitizeLibraryEntry).filter(Boolean);
let profile = { ...DEFAULT_PROFILE, ...readStored(scopedStorageKey(STORAGE.profile), {}) };
let settings = { ...DEFAULT_SETTINGS, ...readStored(STORAGE.settings, {}) };
// The previous visual release defaulted to a light theme. Move that legacy preference to dark once.
if (settings.theme === "light") {
  settings.theme = "dark";
  persist(STORAGE.settings, settings);
}

function readStored(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "null");
    return value && typeof value === "object" && !Array.isArray(value) ? value : fallback;
  } catch {
    return fallback;
  }
}
function persist(key, value, messageTarget) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    if (messageTarget) messageTarget.textContent = "Не удалось сохранить данные. Проверь настройки хранилища браузера.";
    return false;
  }
}
function setState(message) {
  state.replaceChildren(document.createTextNode(message));
  state.removeAttribute("data-error");
}
function showCatalogError(error, request) {
  state.replaceChildren();
  const message = document.createElement("span");
  message.textContent = error.message || "Не удалось загрузить каталог Shikimori.";
  const retry = document.createElement("button");
  retry.type = "button";
  retry.className = "inline-retry";
  retry.textContent = "Повторить";
  retry.addEventListener("click", () => loadCatalog(request), { once: true });
  state.append(message, retry);
  state.dataset.error = "true";
}
function currentFilters() {
  return {
    kind: kindFilter.value,
    status: statusFilter.value,
    score: scoreFilter.value,
    order: orderFilter.value || "popularity",
  };
}
function cancelRandomRequest() {
  randomController?.abort();
  randomController = null;
  randomButton.disabled = false;
  randomButton.textContent = "✳ Удиви меня";
}

function createPoster(anime, className = "anime-poster") {
  if (anime.poster) {
    const image = document.createElement("img");
    image.className = className;
    image.src = anime.poster;
    image.alt = `Постер: ${anime.title}`;
    image.loading = className === "featured-poster" ? "eager" : "lazy";
    image.decoding = "async";
    if (className === "featured-poster") image.fetchPriority = "high";
    image.referrerPolicy = "no-referrer";
    image.addEventListener("error", () => {
      const fallback = document.createElement("div");
      fallback.className = `${className} poster-fallback`;
      fallback.textContent = "ONIKA";
      image.replaceWith(fallback);
    }, { once: true });
    return image;
  }
  const fallback = document.createElement("div");
  fallback.className = `${className} poster-fallback`;
  fallback.textContent = "ONIKA";
  return fallback;
}

function cloudRating(value) {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isInteger(number) && number >= 1 && number <= 10
    ? Number((1 + (number - 1) * 4 / 9).toFixed(4))
    : null;
}
async function persistCloudLibraryEntry(animeId) {
  const user = activeUser;
  if (!user) return false;
  const id = String(animeId);
  const entry = getLibraryEntry(id);
  updateStoredArray(STORAGE.pending, id, Boolean(entry));
  updateStoredArray(STORAGE.removed, id, !entry);
  const result = await supabase.from("user_lists").upsert({
    user_id: user.id,
    anime_id: `shikimori_${id}`,
    status: entry ? entry.status : "removed",
    rating: entry ? cloudRating(entry.rating) : null
  }, { onConflict: "user_id,anime_id" });
  if (activeUser?.id !== user.id) return false;
  if (result.error) {
    libraryState.textContent = "Изменение сохранено локально, но синхронизация аккаунта не удалась. Повторим при следующей загрузке.";
    return false;
  }
  updateStoredArray(entry ? STORAGE.pending : STORAGE.removed, id, false);
  return true;
}
async function loadCloudLibrary(user) {
  const epoch = ++authSyncEpoch;
  const [profileResult, listResult] = await Promise.all([
    supabase.from("users").select("name").eq("id", user.id).maybeSingle(),
    supabase.from("user_lists").select("anime_id,status,rating").eq("user_id", user.id).limit(500)
  ]);
  if (activeUser?.id !== user.id || epoch !== authSyncEpoch) return;
  if (typeof profileResult.data?.name === "string" && profileResult.data.name.trim()) {
    profile = { name: profileResult.data.name.trim().slice(0, 32) };
    persist(scopedStorageKey(STORAGE.profile), profile, libraryState);
    renderProfile();
  }
  const { data: rows, error } = listResult;
  if (error || activeUser?.id !== user.id || epoch !== authSyncEpoch) {
    if (error && activeUser?.id === user.id) libraryState.textContent = "Не удалось загрузить коллекцию из аккаунта. Локальные данные сохранены.";
    return;
  }

  const remoteRows = Array.isArray(rows) ? rows : [];
  const removedIds = new Set(remoteRows
    .filter(row => row.status === "removed")
    .map(row => String(row.anime_id || "").replace(/^shikimori_/, ""))
    .filter(id => /^[1-9]\d{0,14}$/.test(id)));
  const pendingIds = new Set(readStoredArray(scopedStorageKey(STORAGE.pending)));
  for (const id of readStoredArray(scopedStorageKey(STORAGE.removed))) {
    if (!/^[1-9]\d{0,14}$/.test(id)) continue;
    removedIds.add(id);
    const result = await supabase.from("user_lists").upsert({
      user_id: user.id, anime_id: `shikimori_${id}`, status: "removed", rating: null
    }, { onConflict: "user_id,anime_id" });
    if (activeUser?.id !== user.id || epoch !== authSyncEpoch) return;
    if (!result.error) updateStoredArray(STORAGE.removed, id, false);
  }
  for (const id of removedIds) {
    pendingIds.delete(id);
    updateStoredArray(STORAGE.pending, id, false);
  }

  const cloudIds = new Set();
  const merged = new Map();
  const cloudRows = remoteRows.filter(row => {
    const id = String(row.anime_id || "").replace(/^shikimori_/, "");
    return /^[1-9]\d{0,14}$/.test(id) && !removedIds.has(id) && row.status !== "removed";
  });
  const resolvedRows = new Array(cloudRows.length);
  let resolveCursor = 0;
  async function resolveCloudRows() {
    while (resolveCursor < cloudRows.length) {
      const index = resolveCursor++;
      const row = cloudRows[index];
      const id = String(row.anime_id || "").replace(/^shikimori_/, "");
      cloudIds.add(id);
      const existing = getLibraryEntry(id);
      if (pendingIds.has(id) && existing) {
        resolvedRows[index] = [id, existing];
        continue;
      }
      const anime = existing?.anime || await getAnimeById(id).catch(() => null);
      if (!anime || activeUser?.id !== user.id || epoch !== authSyncEpoch) continue;
      resolvedRows[index] = [id, {
        anime,
        status: Object.hasOwn(STATUS_LABELS, row.status) ? row.status : "planned",
        rating: row.rating == null ? null : Math.max(1, Math.min(10, Math.round(1 + (Number(row.rating) - 1) * 9 / 4))),
        updatedAt: existing?.updatedAt || ""
      }];
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, cloudRows.length) }, () => resolveCloudRows()));
  if (activeUser?.id !== user.id || epoch !== authSyncEpoch) return;
  for (const item of resolvedRows) if (item) merged.set(item[0], item[1]);
  for (const id of pendingIds) {
    if (cloudIds.has(id) || removedIds.has(id)) continue;
    const local = getLibraryEntry(id);
    if (local) merged.set(id, local);
  }
  if (activeUser?.id !== user.id || epoch !== authSyncEpoch) return;
  library = [...merged.values()];
  persist(scopedStorageKey(STORAGE.library), library, libraryState);
  renderLibrary();
  renderProfile();
  renderCards(lastCatalogItems);

  for (const id of pendingIds) {
    if (!getLibraryEntry(id) || removedIds.has(id)) continue;
    await persistCloudLibraryEntry(id);
    if (activeUser?.id !== user.id || epoch !== authSyncEpoch) return;
  }
  libraryState.textContent = `Синхронизировано с аккаунтом: ${library.length} записей.`;
}
window.addEventListener("onika:auth", event => {
  const nextUser = event.detail?.user || null;
  const previousId = activeUser?.id || null;
  const nextId = nextUser?.id || null;
  if (previousId === nextId) return;
  activeUser = nextUser;
  authSyncEpoch++;
  activeStorageScope = nextId || "guest";
  const stored = readStored(scopedStorageKey(STORAGE.library), []);
  library = (Array.isArray(stored) ? stored : []).map(sanitizeLibraryEntry).filter(Boolean);
  profile = { ...DEFAULT_PROFILE, ...readStored(scopedStorageKey(STORAGE.profile), {}) };
  renderLibrary();
  renderProfile();
  renderCards(lastCatalogItems);
  if (nextUser) void loadCloudLibrary(nextUser);
});

function getLibraryEntry(id) {
  return library.find(item => String(item.anime.id) === String(id));
}
function updateLibrary(anime, statusValue, ratingValue) {
  const existing = getLibraryEntry(anime.id);
  if (!statusValue && !ratingValue) {
    library = library.filter(item => String(item.anime.id) !== String(anime.id));
  } else if (existing) {
    existing.anime = anime;
    existing.status = statusValue || existing.status || "favorite";
    existing.rating = ratingValue ? Number(ratingValue) : null;
    existing.updatedAt = new Date().toISOString();
  } else {
    library.push({
      anime,
      status: statusValue || "favorite",
      rating: ratingValue ? Number(ratingValue) : null,
      updatedAt: new Date().toISOString(),
    });
  }
  persist(scopedStorageKey(STORAGE.library), library, libraryState);
  void persistCloudLibraryEntry(anime.id);
  renderLibrary();
  renderProfile();
  renderCards(lastCatalogItems);
}
function createLibraryControls(anime) {
  const entry = getLibraryEntry(anime.id);
  const wrapper = document.createElement("div");
  wrapper.className = "library-controls";

  const statusLabel = document.createElement("label");
  statusLabel.className = "library-control";
  const statusText = document.createElement("span");
  statusText.textContent = "Мой статус";
  const select = document.createElement("select");
  select.setAttribute("aria-label", `Статус аниме ${anime.title}`);
  const empty = document.createElement("option");
  empty.value = "";
  empty.textContent = "Не добавлено";
  select.append(empty);
  for (const [value, title] of Object.entries(STATUS_LABELS)) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = title;
    select.append(option);
  }
  select.value = entry?.status || "";
  statusLabel.append(statusText, select);

  const ratingLabel = document.createElement("label");
  ratingLabel.className = "library-control";
  const ratingText = document.createElement("span");
  ratingText.textContent = "Моя оценка";
  const rating = document.createElement("select");
  rating.setAttribute("aria-label", `Моя оценка аниме ${anime.title}`);
  const noRating = document.createElement("option");
  noRating.value = "";
  noRating.textContent = "Без оценки";
  rating.append(noRating);
  for (let score = 10; score >= 1; score--) {
    const option = document.createElement("option");
    option.value = String(score);
    option.textContent = `${score} / 10`;
    rating.append(option);
  }
  rating.value = entry?.rating ? String(entry.rating) : "";
  ratingLabel.append(ratingText, rating);

  const save = () => updateLibrary(anime, select.value, rating.value);
  select.addEventListener("change", save);
  rating.addEventListener("change", save);
  wrapper.append(statusLabel, ratingLabel);
  return wrapper;
}
function createCard(anime, { inLibrary = false } = {}) {
  const card = document.createElement("article");
  card.className = "anime-card";
  const poster = createPoster(anime);
  poster.classList.add("card-poster");
  const posterFrame = document.createElement("div");
  posterFrame.className = "card-poster-frame";
  posterFrame.append(poster);
  if (anime.score !== null && anime.score > 0) {
    const score = document.createElement("span");
    score.className = "card-score";
    score.textContent = `★ ${anime.score.toFixed(2)}`;
    posterFrame.append(score);
  }
  card.append(posterFrame);
  const body = document.createElement("div");
  body.className = "anime-card-body";
  const title = document.createElement("h3");
  title.textContent = anime.title;
  body.append(title);
  const meta = document.createElement("p");
  const parts = [];
  if (anime.year) parts.push(anime.year);
  if (anime.score !== null && anime.score > 0) parts.push(`★ ${anime.score.toFixed(2)}`);
  if (anime.episodes) parts.push(`${anime.episodes} сер.`);
  meta.textContent = parts.join(" · ") || "Данные Shikimori";
  body.append(meta, createLibraryControls(anime));
  if (anime.id) {
    const details = document.createElement("a");
    details.className = "card-details-link";
    details.href = `./anime.html?id=${encodeURIComponent(anime.id)}`;
    details.textContent = "Открыть карточку →";
    body.append(details);
  }
  if (inLibrary) {
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "remove-button";
    remove.textContent = "Убрать из моего";
    remove.addEventListener("click", () => {
      library = library.filter(item => String(item.anime.id) !== String(anime.id));
      persist(scopedStorageKey(STORAGE.library), library, libraryState);
      void persistCloudLibraryEntry(anime.id);
      renderLibrary();
      renderProfile();
      renderCards(lastCatalogItems);
    });
    body.append(remove);
  }
  card.append(body);
  return card;
}
function renderCards(items) {
  lastCatalogItems = items;
  results.replaceChildren();
  const fragment = document.createDocumentFragment();
  for (const anime of items) fragment.append(createCard(anime));
  results.append(fragment);
}
function renderFeatured(anime) {
  featured.replaceChildren();
  if (!anime) return;
  const copy = document.createElement("div");
  copy.className = "featured-copy";
  const kicker = document.createElement("span");
  kicker.className = "hero-kicker";
  kicker.textContent = "✦ ВЫБОР ONIKAANIME";
  const eyebrow = document.createElement("p");
  eyebrow.className = "eyebrow";
  eyebrow.textContent = "РЕКОМЕНДУЕМ ПОСМОТРЕТЬ";
  const title = document.createElement("h1");
  title.textContent = anime.title;
  const description = document.createElement("p");
  description.className = "featured-meta";
  const details = [];
  if (anime.year) details.push(anime.year);
  if (anime.score !== null && anime.score > 0) details.push(`Рейтинг ${anime.score.toFixed(2)}`);
  if (anime.episodes) details.push(`${anime.episodes} серий`);
  description.textContent = details.join(" · ");
  const action = document.createElement("a");
  action.className = "primary";
  action.href = `./anime.html?id=${encodeURIComponent(anime.id)}`;
  action.textContent = "Открыть карточку аниме →";
  copy.append(kicker, eyebrow, title, description, action);
  const art = document.createElement("div");
  art.className = "featured-art";
  art.append(createPoster(anime, "featured-poster"));
  featured.append(copy, art);
}
function updatePagination(totalItems) {
  pagination.hidden = totalItems === 0;
  pageIndicator.textContent = `Страница ${currentPage}`;
  previousButton.disabled = currentPage <= 1;
  nextButton.disabled = totalItems < PAGE_SIZE;
}
async function loadCatalog({ page = 1, query = currentQuery } = {}) {
  clearTimeout(filterChangeTimer);
  filterChangeTimer = null;
  cancelRandomRequest();
  activeController?.abort();
  const controller = new AbortController();
  activeController = controller;
  currentPage = page;
  currentQuery = query;
  const filters = currentFilters();
  currentOrder = filters.order;
  heading.textContent = query ? "Результаты поиска" : "Популярное аниме";
  setState(query ? "Ищем аниме в Shikimori…" : "Загружаем каталог из Shikimori…");
  results.replaceChildren();
  pagination.hidden = true;
  previousButton.disabled = true;
  nextButton.disabled = true;
  state.dataset.loading = "true";
  try {
    const options = { page, limit: PAGE_SIZE, ...filters, signal: controller.signal };
    const items = query
      ? await searchAnime(query, options)
      : await listAnime(options);
    if (controller !== activeController) return;
    renderCards(items);
    setState(items.length ? `Найдено аниме: ${items.length}` : "Ничего не найдено. Измени запрос или фильтры.");
    updatePagination(items.length);
    if (!query && page === 1 && items[0]) renderFeatured(items[0]);
  } catch (error) {
    if (error.name === "AbortError" || controller !== activeController) return;
    showCatalogError(error, { page, query });
  } finally {
    if (controller === activeController) {
      delete state.dataset.loading;
      previousButton.disabled = currentPage <= 1;
    }
  }
}
function renderLibrary() {
  libraryResults.replaceChildren();
  const items = libraryFilter === "all" ? library : library.filter(item => item.status === libraryFilter);
  libraryState.textContent = items.length
    ? (activeUser ? `В аккаунте: ${items.length} записей.` : `В библиотеке: ${items.length}. Данные сохранены в этом браузере.`)
    : libraryFilter === "all" ? "Пока пусто. Добавь аниме через статус в карточке каталога." : "В этом разделе пока нет аниме.";
  const fragment = document.createDocumentFragment();
  for (const item of items) fragment.append(createCard(item.anime, { inLibrary: true }));
  libraryResults.append(fragment);
}
function renderProfile() {
  const name = String(profile.name || DEFAULT_PROFILE.name).trim().slice(0, 32) || DEFAULT_PROFILE.name;
  $("#profile-heading").textContent = name;
  $("#profile-name").value = name;
  const initial = Array.from(name)[0]?.toLocaleUpperCase("ru-RU") || "O";
  $("#profile-avatar").textContent = initial;
  $("#header-avatar").textContent = initial;
  $("#stat-total").textContent = String(library.length);
  $("#stat-watching").textContent = String(library.filter(item => item.status === "watching").length);
  $("#stat-completed").textContent = String(library.filter(item => item.status === "completed").length);
  $("#stat-favorite").textContent = String(library.filter(item => item.status === "favorite").length);
  const ratings = library.map(item => Number(item.rating)).filter(value => Number.isFinite(value) && value >= 1 && value <= 10);
  $("#stat-rating").textContent = ratings.length
    ? (ratings.reduce((sum, value) => sum + value, 0) / ratings.length).toFixed(1)
    : "—";
}
function applySettings() {
  document.documentElement.dataset.theme = settings.theme === "light" ? "light" : "dark";
  $("#theme-setting").value = settings.theme === "light" ? "light" : "dark";
  $("#autoplay-setting").checked = Boolean(settings.autoplay);
  $("#private-setting").checked = settings.privateProfile !== false;
}
form.addEventListener("submit", event => {
  event.preventDefault();
  loadCatalog({ page: 1, query: input.value.trim() });
});
for (const filter of [kindFilter, statusFilter, scoreFilter, orderFilter]) {
  filter.addEventListener("change", () => {
    clearTimeout(filterChangeTimer);
    filterChangeTimer = setTimeout(() => loadCatalog({ page: 1 }), 350);
  });
}
resetFiltersButton.addEventListener("click", () => {
  clearTimeout(filterChangeTimer);
  filterChangeTimer = null;
  kindFilter.value = "";
  statusFilter.value = "";
  scoreFilter.value = "";
  orderFilter.value = "popularity";
  input.value = "";
  loadCatalog({ page: 1, query: "" });
});
previousButton.addEventListener("click", () => {
  if (currentPage > 1) loadCatalog({ page: currentPage - 1 });
});
nextButton.addEventListener("click", () => loadCatalog({ page: currentPage + 1 }));
randomButton.addEventListener("click", async () => {
  clearTimeout(filterChangeTimer);
  filterChangeTimer = null;
  activeController?.abort();
  activeController = null;
  delete state.dataset.loading;
  previousButton.disabled = currentPage <= 1;
  nextButton.disabled = true;
  pagination.hidden = true;
  setState("Подбираем случайное аниме…");
  randomController?.abort();
  const controller = new AbortController();
  randomController = controller;
  randomButton.disabled = true;
  randomButton.textContent = "Подбираем…";
  try {
    const anime = await randomAnime({ signal: controller.signal });
    if (controller !== randomController) return;
    if (!anime) { setState("Shikimori не вернул случайное аниме."); return; }
    renderFeatured(anime);
    heading.textContent = "Случайное аниме";
    renderCards([anime]);
    setState("Случайный выбор от Shikimori. Нажми ещё раз, чтобы получить другой.");
    pagination.hidden = true;
    window.scrollTo({ top: 0, behavior: "smooth" });
  } catch (error) {
    if (error.name !== "AbortError" && controller === randomController) setState(error.message || "Не удалось получить случайное аниме.");
  } finally {
    if (controller === randomController) {
      randomController = null;
      randomButton.disabled = false;
      randomButton.textContent = "✳ Удиви меня";
    }
  }
});
libraryFilters.addEventListener("click", event => {
  const button = event.target.closest("button[data-status]");
  if (!button) return;
  libraryFilter = button.dataset.status;
  libraryFilters.querySelectorAll("button").forEach(item => item.classList.toggle("is-active", item === button));
  renderLibrary();
});
$("#profile-form").addEventListener("submit", async event => {
  event.preventDefault();
  const name = $("#profile-name").value.trim();
  if (!name) {
    $("#profile-state").textContent = "Имя не может быть пустым.";
    return;
  }
  profile = { name };
  if (persist(scopedStorageKey(STORAGE.profile), profile, $("#profile-state"))) {
    $("#profile-state").textContent = "Профиль сохранён на этом устройстве.";
    renderProfile();
    if (activeUser) {
      const { error } = await supabase.from("users").update({ name }).eq("id", activeUser.id);
      $("#profile-state").textContent = error
        ? "Имя сохранено локально, но не синхронизировано с аккаунтом."
        : "Профиль синхронизирован с аккаунтом.";
    }
  }
});
$("#settings-form").addEventListener("submit", event => {
  event.preventDefault();
  settings = {
    theme: $("#theme-setting").value === "light" ? "light" : "dark",
    autoplay: $("#autoplay-setting").checked,
    privateProfile: $("#private-setting").checked,
  };
  if (persist(STORAGE.settings, settings, $("#settings-state"))) {
    applySettings();
    $("#settings-state").textContent = "Настройки сохранены.";
  }
});
function syncNavigation() {
  const target = document.body.dataset.page || "home";
  document.querySelectorAll(".nav-link").forEach(link => {
    const active = link.dataset.view === target;
    link.classList.toggle("is-active", active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
}
window.addEventListener("pageshow", syncNavigation);
syncNavigation();

applySettings();
renderProfile();
const activePageName = document.body.dataset.page || "home";
if (activePageName === "home" || activePageName === "catalog") loadCatalog();
if (activePageName === "collection") renderLibrary();

