import { listAnime, searchAnime, randomAnime } from "./api/shikimori.js";

const form = document.querySelector("#search-form");
const input = document.querySelector("#anime-search");
const state = document.querySelector("#catalog-state");
const results = document.querySelector("#catalog-results");
const featured = document.querySelector("#featured-content");
const heading = document.querySelector("#catalog-title");
const pagination = document.querySelector("#pagination");
const previousButton = document.querySelector("#page-prev");
const nextButton = document.querySelector("#page-next");
const pageIndicator = document.querySelector("#page-indicator");
const randomButton = document.querySelector("#random-anime");
const libraryResults = document.querySelector("#library-results");
const libraryState = document.querySelector("#library-state");
const libraryFilters = document.querySelector("#library-filters");

const STORAGE_KEY = "onika-anime-library-v1";
const PAGE_SIZE = 12;
const STATUS_LABELS = {
  watching: "Смотрю",
  completed: "Просмотрено",
  planned: "В планах",
  dropped: "Не понравилось",
};
let activeController = null;
let currentPage = 1;
let currentQuery = "";
let currentOrder = "popularity";
let libraryFilter = "all";
let library = readLibrary();

function readLibrary() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.filter(item => item && item.anime && item.status in STATUS_LABELS) : [];
  } catch {
    return [];
  }
}
function saveLibrary() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(library));
    return true;
  } catch {
    libraryState.textContent = "Браузер не разрешил сохранить библиотеку. Проверь настройки хранилища.";
    return false;
  }
}
function setState(message) { state.textContent = message; }
function createPoster(anime, className = "anime-poster") {
  if (anime.poster) {
    const image = document.createElement("img");
    image.className = className;
    image.src = anime.poster;
    image.alt = `Постер: ${anime.title}`;
    image.loading = "lazy";
    image.decoding = "async";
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
function getLibraryEntry(id) { return library.find(item => String(item.anime.id) === String(id)); }
function createStatusSelect(anime) {
  const wrapper = document.createElement("label");
  wrapper.className = "library-control";
  const label = document.createElement("span");
  label.textContent = "Мой статус";
  const select = document.createElement("select");
  select.setAttribute("aria-label", `Статус аниме ${anime.title}`);
  const current = getLibraryEntry(anime.id);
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
  select.value = current?.status || "";
  select.addEventListener("change", () => {
    const existing = getLibraryEntry(anime.id);
    if (!select.value) {
      library = library.filter(item => String(item.anime.id) !== String(anime.id));
    } else if (existing) {
      existing.status = select.value;
      existing.updatedAt = new Date().toISOString();
    } else {
      library.push({ anime, status: select.value, updatedAt: new Date().toISOString() });
    }
    saveLibrary();
    renderLibrary();
    renderCardsFromCurrent();
  });
  wrapper.append(label, select);
  return wrapper;
}
function createCard(anime, { inLibrary = false } = {}) {
  const card = document.createElement("article");
  card.className = "anime-card";
  card.append(createPoster(anime));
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
  body.append(meta);
  body.append(createStatusSelect(anime));
  if (inLibrary) {
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "remove-button";
    remove.textContent = "Убрать из моего";
    remove.addEventListener("click", () => {
      library = library.filter(item => String(item.anime.id) !== String(anime.id));
      saveLibrary();
      renderLibrary();
      renderCardsFromCurrent();
    });
    body.append(remove);
  }
  card.append(body);
  return card;
}
let lastCatalogItems = [];
function renderCards(items) {
  lastCatalogItems = items;
  results.replaceChildren();
  const fragment = document.createDocumentFragment();
  for (const anime of items) fragment.append(createCard(anime));
  results.append(fragment);
}
function renderCardsFromCurrent() { renderCards(lastCatalogItems); }
function renderFeatured(anime) {
  featured.replaceChildren();
  if (!anime) return;
  const copy = document.createElement("div");
  copy.className = "featured-copy";
  const eyebrow = document.createElement("p");
  eyebrow.className = "eyebrow";
  eyebrow.textContent = "ПОПУЛЯРНОЕ НА SHIKIMORI";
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
  action.href = anime.url || "#catalog";
  if (anime.url) { action.target = "_blank"; action.rel = "noopener noreferrer"; }
  action.textContent = "Подробнее на Shikimori";
  copy.append(eyebrow, title, description, action);
  const art = document.createElement("div");
  art.className = "featured-art";
  art.append(createPoster(anime, "featured-poster"));
  featured.append(copy, art);
}
function updatePagination(totalItems) {
  pagination.hidden = false;
  pageIndicator.textContent = `Страница ${currentPage}`;
  previousButton.disabled = currentPage <= 1;
  nextButton.disabled = totalItems < PAGE_SIZE;
}
async function loadCatalog({ page = 1, query = currentQuery, order = currentOrder } = {}) {
  activeController?.abort();
  activeController = new AbortController();
  const controller = activeController;
  currentPage = page;
  currentQuery = query;
  currentOrder = order;
  heading.textContent = query ? "Результаты поиска" : order === "random" ? "Случайное аниме" : "Популярные аниме";
  setState(query ? "Ищем аниме в Shikimori…" : "Загружаем каталог из Shikimori…");
  results.replaceChildren();
  pagination.hidden = true;
  try {
    const items = query
      ? await searchAnime(query, { page, limit: PAGE_SIZE, signal: controller.signal })
      : await listAnime({ page, limit: PAGE_SIZE, order, signal: controller.signal });
    if (controller !== activeController) return;
    renderCards(items);
    setState(items.length ? `Показано аниме: ${items.length}` : "По этому запросу ничего не найдено.");
    updatePagination(items.length);
  } catch (error) {
    if (error.name === "AbortError") return;
    setState(error.message || "Не удалось загрузить каталог Shikimori.");
  }
}
function renderLibrary() {
  libraryResults.replaceChildren();
  const items = libraryFilter === "all" ? library : library.filter(item => item.status === libraryFilter);
  libraryState.textContent = items.length
    ? `В библиотеке: ${items.length}. Изменения хранятся в этом браузере.`
    : libraryFilter === "all" ? "Пока пусто. Добавь аниме через статус в карточке каталога." : "В этом разделе пока нет аниме.";
  const fragment = document.createDocumentFragment();
  for (const item of items) fragment.append(createCard(item.anime, { inLibrary: true }));
  libraryResults.append(fragment);
}
async function loadFeatured() {
  try {
    const items = await listAnime({ page: 1, limit: 1, order: "popularity" });
    if (items[0]) renderFeatured(items[0]);
  } catch {
    // Каталог показывает собственное состояние ошибки, баннер остаётся с базовым оформлением.
  }
}
form.addEventListener("submit", event => {
  event.preventDefault();
  loadCatalog({ page: 1, query: input.value.trim(), order: "popularity" });
});
previousButton.addEventListener("click", () => {
  if (currentPage > 1) loadCatalog({ page: currentPage - 1 });
});
nextButton.addEventListener("click", () => loadCatalog({ page: currentPage + 1 }));
randomButton.addEventListener("click", async () => {
  randomButton.disabled = true;
  randomButton.textContent = "Подбираем…";
  activeController?.abort();
  const controller = new AbortController();
  activeController = controller;
  try {
    const anime = await randomAnime({ signal: controller.signal });
    if (controller !== activeController) return;
    if (!anime) { setState("Shikimori не вернул случайное аниме."); return; }
    renderFeatured(anime);
    heading.textContent = "Случайное аниме";
    renderCards([anime]);
    setState("Случайный выбор от Shikimori. Нажми ещё раз, чтобы получить другой.");
    pagination.hidden = true;
    document.querySelector("#catalog").scrollIntoView({ behavior: "smooth" });
  } catch (error) {
    if (error.name !== "AbortError") setState(error.message || "Не удалось получить случайное аниме.");
  } finally {
    if (controller === activeController) {
      randomButton.disabled = false;
      randomButton.textContent = "🎲 Случайное аниме";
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
document.querySelectorAll(".nav-link").forEach(link => {
  link.addEventListener("click", () => {
    document.querySelectorAll(".nav-link").forEach(item => item.classList.toggle("is-active", item === link));
  });
});
loadFeatured();
loadCatalog();
renderLibrary();
