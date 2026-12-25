import { getRelease, getEpisode } from "./api/aniliberty.js";

const $ = selector => document.querySelector(selector);
const video = $("#watch-video");
const message = $("#watch-message");
const episodeRoot = $("#episode-list");
const PROGRESS_KEY = "onika-watch-progress-v1";
let activeHls = null;
let activeEpisodeId = "";
let lastSavedAt = 0;
let releaseKey = "";

function readProgress() {
  try {
    const value = JSON.parse(localStorage.getItem(PROGRESS_KEY) || "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}
function saveProgress() {
  if (!releaseKey || !activeEpisodeId || !Number.isFinite(video.currentTime)) return;
  const now = Date.now();
  if (now - lastSavedAt < 5000 && video.currentTime < (video.duration || Infinity) - 2) return;
  lastSavedAt = now;
  const all = readProgress();
  all[`${releaseKey}:${activeEpisodeId}`] = {
    position: Math.max(0, Math.floor(video.currentTime)),
    duration: Number.isFinite(video.duration) ? Math.floor(video.duration) : 0,
    updatedAt: now
  };
  try { localStorage.setItem(PROGRESS_KEY, JSON.stringify(all)); } catch {}
}
function clearPlayer() {
  if (activeHls) {
    activeHls.destroy();
    activeHls = null;
  }
  video.pause();
  video.removeAttribute("src");
  video.load();
}
function validStream(value) {
  if (typeof value !== "string" || value.length > 4096) return "";
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
  } catch { return ""; }
}
function episodeLabel(item) {
  const ordinal = Number(item.ordinal);
  const number = Number.isFinite(ordinal) ? String(ordinal) : "?";
  return { number, title: typeof item.name === "string" && item.name.trim() ? item.name.trim() : `Серия ${number}` };
}
function renderEpisodes(episodes) {
  episodeRoot.replaceChildren();
  if (!episodes.length) {
    $("#episode-state").textContent = "В этом релизе пока нет списка серий.";
    return;
  }
  $("#episode-state").textContent = `Серий: ${episodes.length}`;
  const progress = readProgress();
  const fragment = document.createDocumentFragment();
  for (const episode of episodes) {
    if (typeof episode.id !== "string" || !/^[0-9a-f-]{36}$/i.test(episode.id)) continue;
    const label = episodeLabel(episode);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "episode-button";
    button.dataset.episodeId = episode.id;
    const number = document.createElement("span");
    number.className = "episode-number";
    number.textContent = label.number;
    const title = document.createElement("span");
    title.className = "episode-name";
    title.textContent = label.title;
    const saved = progress[`${releaseKey}:${episode.id}`];
    const marker = document.createElement("span");
    marker.className = "episode-saved";
    marker.textContent = saved?.position > 10 ? `с ${Math.floor(saved.position / 60)} мин` : "";
    button.append(number, title, marker);
    button.addEventListener("click", () => playEpisode(episode));
    fragment.append(button);
  }
  episodeRoot.append(fragment);
}
async function playEpisode(episode) {
  activeEpisodeId = episode.id;
  lastSavedAt = 0;
  episodeRoot.querySelectorAll("button").forEach(button => {
    button.classList.toggle("is-active", button.dataset.episodeId === episode.id);
  });
  clearPlayer();
  message.textContent = "Получаем данные серии и ссылку на видеопоток…";
  try {
    const data = await getEpisode(episode.id);
    const stream = validStream(data.hls_1080) || validStream(data.hls_720) || validStream(data.hls_480);
    if (!stream) {
      message.textContent = "Список серий получен, но AniLiberty не предоставил доступный HLS-поток для этой серии.";
      return;
    }
    const saved = readProgress()[`${releaseKey}:${episode.id}`];
    const restore = Number(saved?.position) > 10 ? Number(saved.position) : 0;
    const nativeHls = video.canPlayType("application/vnd.apple.mpegurl");
    if (nativeHls) {
      video.src = stream;
      video.addEventListener("loadedmetadata", () => {
        if (restore > 0 && Number.isFinite(video.duration) && restore < video.duration - 5) video.currentTime = restore;
        video.play().catch(() => { message.textContent = "Поток готов. Нажми Play для воспроизведения."; });
      }, { once: true });
    } else if (window.Hls?.isSupported()) {
      activeHls = new window.Hls({ enableWorker: true, lowLatencyMode: false });
      activeHls.attachMedia(video);
      activeHls.on(window.Hls.Events.MEDIA_ATTACHED, () => activeHls?.loadSource(stream));
      activeHls.on(window.Hls.Events.MANIFEST_PARSED, () => {
        if (restore > 0) video.currentTime = restore;
        video.play().catch(() => { message.textContent = "Поток готов. Нажми Play для воспроизведения."; });
      });
      activeHls.on(window.Hls.Events.ERROR, (_event, data) => {
        if (!data?.fatal) return;
        const reason = data.type === window.Hls.ErrorTypes.NETWORK_ERROR ? "сеть/CDN" :
          data.type === window.Hls.ErrorTypes.MEDIA_ERROR ? "декодирование видео" : "HLS";
        message.textContent = `Список серий загружен, но видеопоток оборвался: ${reason}. Проверь VPN и попробуй открыть серию позже.`;
        activeHls?.destroy();
        activeHls = null;
      });
    } else {
      message.textContent = "Браузер не поддерживает HLS-воспроизведение.";
      return;
    }
    message.textContent = restore > 0 ? `Восстанавливаем просмотр с ${Math.floor(restore / 60)} мин.` : "Загружаем видеопоток…";
  } catch (error) {
    message.textContent = error.message || "Не удалось получить данные серии от AniLiberty.";
  }
}
video.addEventListener("timeupdate", saveProgress);
video.addEventListener("pause", saveProgress);
video.addEventListener("ended", saveProgress);

async function init() {
  const params = new URLSearchParams(location.search);
  releaseKey = params.get("release") || "";
  const animeId = params.get("anime") || "";
  const title = params.get("title") || "Просмотр аниме";
  $("#watch-title").textContent = title;
  $("#watch-back").href = animeId ? `./anime.html?id=${encodeURIComponent(animeId)}` : "./catalog.html";
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(releaseKey)) {
    $("#episode-state").textContent = "В ссылке отсутствует корректный идентификатор релиза.";
    return;
  }
  try {
    const release = await getRelease(releaseKey);
    const releaseTitle = release?.name?.main || release?.name?.russian || release?.alias || title;
    $("#watch-title").textContent = `${title} · ${releaseTitle}`;
    const episodes = Array.isArray(release?.episodes) ? release.episodes : [];
    renderEpisodes(episodes);
    if (!episodes.length) message.textContent = "Релиз найден, но список серий пуст.";
  } catch (error) {
    $("#episode-state").textContent = error.message || "Не удалось получить список серий.";
    message.textContent = "Ошибка получения списка серий. Видеоплеер ещё не запускался.";
  }
}
init();
