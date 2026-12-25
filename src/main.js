import { searchAnime } from "./api/shikimori.js";

const form = document.querySelector("#search-form");
const input = document.querySelector("#anime-search");
const state = document.querySelector("#catalog-state");
const results = document.querySelector("#catalog-results");
let activeController = null;

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const query = input.value.trim();
  if (!query) {
    state.textContent = "Введите название аниме для поиска.";
    results.replaceChildren();
    return;
  }
  activeController?.abort();
  activeController = new AbortController();
  const controller = activeController;
  state.textContent = "Ищем…";
  results.replaceChildren();
  try {
    const items = await searchAnime(query, { signal: controller.signal });
    if (controller !== activeController) return;
    if (items.length === 0) {
      state.textContent = "По этому запросу ничего не найдено.";
      return;
    }
    state.textContent = `Найдено результатов: ${items.length}`;
    for (const anime of items) {
      const card = document.createElement("article");
      card.className = "anime-card";
      const title = document.createElement("h3");
      title.textContent = anime.title;
      const detail = document.createElement("p");
      detail.textContent = anime.year ? String(anime.year) : "Год не указан";
      card.append(title, detail);
      results.append(card);
    }
  } catch (error) {
    if (error.name === "AbortError") return;
    state.textContent = "Каталог пока не подключён. API-адаптер ожидает проверки схемы и CORS.";
  }
});