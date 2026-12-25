import { getAnimeDetails } from "./api/shikimori.js";
import { searchReleases } from "./api/aniliberty.js";

const $ = selector => document.querySelector(selector);
const state = $("#anime-state");
const detail = $("#anime-detail");

function text(value, fallback = "") {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}
function addMeta(label, value) {
  if (!value) return;
  const item = document.createElement("span");
  item.textContent = `${label}: ${value}`;
  $("#anime-meta").append(item);
}
function releaseName(release) {
  const name = release?.name;
  if (typeof name === "string") return name;
  return text(name?.main || name?.russian || name?.english || release?.title || release?.name_english, text(release?.alias, "Релиз AniLiberty"));
}
function renderReleases(releases, anime) {
  const root = $("#release-results");
  root.replaceChildren();
  if (!releases.length) {
    $("#release-state").textContent = "Пока не нашли подходящий релиз. Попробуй позже или проверь название.";
    return;
  }
  $("#release-state").textContent = `Найдено релизов: ${releases.length}. Выбери озвучку.`;
  const fragment = document.createDocumentFragment();
  for (const release of releases) {
    const key = String(release.alias || release.id || "");
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(key)) continue;
    const link = document.createElement("a");
    link.className = "release-card";
    link.href = `./watch.html?release=${encodeURIComponent(key)}&anime=${encodeURIComponent(anime.id)}&title=${encodeURIComponent(anime.title)}`;
    const copy = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = releaseName(release);
    const meta = document.createElement("span");
    const count = Number(release.episodes_total || release.episodes?.length || 0);
    meta.textContent = [release.type?.description || release.type?.value, count ? `${count} серий` : ""].filter(Boolean).join(" · ") || "Открыть список серий";
    copy.append(title, meta);
    const arrow = document.createElement("span");
    arrow.textContent = "Открыть →";
    link.append(copy, arrow);
    fragment.append(link);
  }
  root.append(fragment);
  if (!root.childElementCount) $("#release-state").textContent = "AniLiberty не вернул релизы с поддерживаемыми идентификаторами.";
}

async function init() {
  const id = new URLSearchParams(location.search).get("id");
  if (!id || !/^[1-9]\d{0,14}$/.test(id)) {
    state.textContent = "В ссылке отсутствует корректный идентификатор аниме.";
    return;
  }
  try {
    const anime = await getAnimeDetails(id);
    $("#anime-title").textContent = anime.title;
    $("#anime-original-title").textContent = anime.originalTitle && anime.originalTitle !== anime.title ? anime.originalTitle : "";
    const poster = $("#anime-poster");
    poster.src = anime.poster;
    poster.alt = `Постер: ${anime.title}`;
    poster.referrerPolicy = "no-referrer";
    poster.addEventListener("error", () => { poster.hidden = true; }, { once: true });
    addMeta("Год", anime.year);
    addMeta("Рейтинг", anime.score ? anime.score.toFixed(2) : "");
    addMeta("Эпизодов", anime.episodes ? String(anime.episodes) : "");
    addMeta("Формат", anime.kind.toUpperCase());
    addMeta("Статус", anime.status);
    const genres = $("#anime-genres");
    for (const value of anime.genres || []) {
      const chip = document.createElement("span");
      chip.className = "genre-chip";
      chip.textContent = value;
      genres.append(chip);
    }
    $("#anime-description").textContent = anime.description || "Описание пока не добавлено.";
    const source = $("#anime-source");
    if (anime.url) source.href = anime.url;
    else source.hidden = true;
    const screenshots = $("#anime-screenshots");
    for (const url of anime.screenshots || []) {
      const image = document.createElement("img");
      image.src = url;
      image.alt = `Кадр из аниме ${anime.title}`;
      image.loading = "lazy";
      image.decoding = "async";
      image.referrerPolicy = "no-referrer";
      image.addEventListener("error", () => image.remove(), { once: true });
      screenshots.append(image);
    }
    $("#screenshots-section").hidden = !screenshots.childElementCount;
    detail.hidden = false;
    state.textContent = "";
    try {
      const releases = await searchReleases(anime.title);
      renderReleases(releases, anime);
    } catch (error) {
      $("#release-state").textContent = error.message || "Не удалось получить релизы AniLiberty.";
    }
  } catch (error) {
    state.textContent = error.message || "Не удалось загрузить карточку аниме.";
  }
}
init();
