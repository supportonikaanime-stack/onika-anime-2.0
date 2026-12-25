import { listAnime, searchAnime } from "./api/shikimori.js";

const form = document.querySelector("#search-form");
const input = document.querySelector("#anime-search");
const state = document.querySelector("#catalog-state");
const results = document.querySelector("#catalog-results");
const featured = document.querySelector("#featured-content");
const moreButton = document.querySelector("#load-more");
const heading = document.querySelector("#catalog-title");

let activeController = null;
let popularPage = 1;
let showingSearch = false;

function setState(message) {
  state.textContent = message;
}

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

function createCard(anime) {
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

  if (anime.url) {
    const link = document.createElement("a");
    link.className = "anime-source-link";
    link.href = anime.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "На Shikimori";
    body.append(link);
  }

  card.append(body);
  return card;
}

function renderCards(items, { append = false } = {}) {
  if (!append) results.replaceChildren();
  const fragment = document.createDocumentFragment();
  for (const anime of items) fragment.append(createCard(anime));
  results.append(fragment);
}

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
  if (anime.url) {
    action.target = "_blank";
    action.rel = "noopener noreferrer";
  }
  action.textContent = "Подробнее";
  copy.append(eyebrow, title, description, action);

  const poster = createPoster(anime, "featured-poster");
  const backdrop = document.createElement("div");
  backdrop.className = "featured-art";
  backdrop.append(poster);
  featured.append(copy, backdrop);
}

async function loadPopular({ append = false } = {}) {
  activeController?.abort();
  activeController = new AbortController();
  const controller = activeController;
  if (!append) {
    popularPage = 1;
    showingSearch = false;
    heading.textContent = "Популярные аниме";
    setState("Загружаем популярные аниме из Shikimori…");
    results.replaceChildren();
  } else {
    moreButton.disabled = true;
    moreButton.textContent = "Загружаем…";
  }

  try {
    const items = await listAnime({
      page: popularPage,
      limit: 12,
      order: "popularity",
      signal: controller.signal,
    });
    if (controller !== activeController) return;
    if (items.length === 0 && !append) {
      setState("Shikimori вернул пустой список популярных аниме.");
      featured.replaceChildren();
      moreButton.hidden = true;
      return;
    }
    if (!append) renderFeatured(items[0]);
    renderCards(items, { append });
    setState(append ? "Показаны дополнительные популярные аниме." : `Загружено популярных аниме: ${items.length}`);
    moreButton.hidden = items.length < 12;
    if (append) moreButton.disabled = false;
    popularPage += 1;
  } catch (error) {
    if (error.name === "AbortError") return;
    setState(error.message || "Не удалось загрузить каталог Shikimori.");
    if (append) moreButton.disabled = false;
    moreButton.hidden = true;
  } finally {
    if (controller === activeController && append) moreButton.textContent = "Показать ещё";
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const query = input.value.trim();
  if (!query) {
    await loadPopular();
    return;
  }

  activeController?.abort();
  activeController = new AbortController();
  const controller = activeController;
  showingSearch = true;
  moreButton.hidden = true;
  heading.textContent = "Результаты поиска";
  setState("Ищем аниме в Shikimori…");
  results.replaceChildren();
  try {
    const items = await searchAnime(query, { signal: controller.signal });
    if (controller !== activeController) return;
    if (items.length === 0) {
      setState("По этому запросу ничего не найдено.");
      return;
    }
    renderCards(items);
    setState(`Найдено аниме: ${items.length}`);
  } catch (error) {
    if (error.name === "AbortError") return;
    setState(error.message || "Не удалось выполнить поиск в Shikimori.");
  }
});

moreButton.addEventListener("click", () => {
  if (!showingSearch) loadPopular({ append: true });
});

loadPopular();
