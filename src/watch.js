import { getRelease, getEpisode, selectHlsStream } from "./api/aniliberty.js";
import { pullPlayerProgress, savePlayerProgress } from "./api/player-progress.js";
import { readLocalProgress, writeLocalProgress } from "./api/progress-storage.js";

const $ = selector => document.querySelector(selector);
const video = $("#watch-video");
const message = $("#watch-message");
const episodeRoot = $("#episode-list");
let activeHls = null;
let episodeRequestController = null;
let playRequestVersion = 0;
let activeEpisode = null;
let releaseKey = "";
let animeId = "";
let release = null;
let currentEpisodes = [];
let activeUser = null;
let serverClockOffset = 0;
let lastSavedAt = 0;
let lastRemoteSavedAt = 0;
let remoteSyncPromise = null;
let remoteSyncUserId = "";

function readProgress() {
  return readLocalProgress(activeUser?.id || null);
}
function autoplayEnabled() {
  try {
    const value = JSON.parse(localStorage.getItem("onika-anime-settings-v1") || "{}");
    return value?.autoplay === true;
  } catch {
    return false;
  }
}
function startPlaybackWhenReady(version) {
  if (version !== playRequestVersion) return;
  if (!autoplayEnabled()) {
    message.textContent = "Поток готов. Нажми Play для воспроизведения.";
    return;
  }
  video.play().catch(() => {
    if (version === playRequestVersion) message.textContent = "Поток готов. Нажми Play для воспроизведения.";
  });
}
function progressKey(episode) {
  return `${releaseKey}:${String(episode?.ordinal ?? "")}`;
}
function saveLocalProgress(episode, force = false) {
  if (!releaseKey || !episode || !Number.isFinite(video.currentTime)) return null;
  const now = Date.now();
  if (!force && now - lastSavedAt < 5000 && video.currentTime < (video.duration || Infinity) - 2) return null;
  lastSavedAt = now;
  const all = readProgress();
  const key = progressKey(episode);
  const duration = Number.isFinite(video.duration) ? video.duration : Number(episode.duration || 0);
  const row = {
    position: Math.max(0, Math.floor(video.currentTime)),
    duration: Math.max(0, Math.floor(duration)),
    updatedAt: now,
    episodeId: episode.id,
    animeId,
    releaseKey,
    ordinal: String(episode.ordinal),
    title: $("#watch-title").textContent || "Аниме",
    releaseId: Number.isSafeInteger(Number(release?.id)) ? Number(release.id) : null,
    shikimoriId: animeId,
    total: Number.isInteger(release?.episodes_total) ? release.episodes_total : null
  };
  all[key] = row;
  const entries = Object.entries(all).sort((a,b)=>(Number(b[1]?.updatedAt)||0)-(Number(a[1]?.updatedAt)||0)).slice(0,500);
  writeLocalProgress(activeUser?.id || null, Object.fromEntries(entries));
  return row;
}
function restoreTimecode(position, version) {
  if (!Number.isFinite(position) || position <= 0) return;
  const apply = () => {
    if (version !== playRequestVersion) {
      video.removeEventListener("loadedmetadata", apply);
      video.removeEventListener("durationchange", apply);
      return;
    }
    if (!Number.isFinite(video.duration) || video.duration <= 0) return;
    if (position < video.duration - 5) {
      try { video.currentTime = position; } catch {}
    }
    video.removeEventListener("loadedmetadata", apply);
    video.removeEventListener("durationchange", apply);
  };
  if (video.readyState >= 1 && Number.isFinite(video.duration) && video.duration > 0) {
    apply();
    return;
  }
  video.addEventListener("loadedmetadata", apply);
  video.addEventListener("durationchange", apply);
}

function clearPlayer() {
  episodeRequestController?.abort();
  episodeRequestController = null;
  playRequestVersion++;
  activeEpisode = null;
  if (activeHls) {
    activeHls.destroy();
    activeHls = null;
  }
  video.pause();
  video.removeAttribute("src");
  video.load();
}
function validEpisodeId(value) {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
function getEpisodeArray(payload) {
  if (Array.isArray(payload?.episodes)) return payload.episodes;
  const arrays = [];
  const seen = new Set();
  function visit(value, depth = 0) {
    if (!value || typeof value !== "object" || depth > 8 || seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) {
      if (value.some(item => item && typeof item === "object" &&
          (item.ordinal != null || item.episode != null || validEpisodeId(item.id)))) arrays.push(value);
      value.forEach(item => visit(item, depth + 1));
    } else Object.values(value).forEach(item => visit(item, depth + 1));
  }
  visit(payload);
  return arrays.sort((a, b) => b.length - a.length)[0] || [];
}
function normalizeEpisode(item, index) {
  const id = String(item?.id || item?.uuid || item?.episode_id || "");
  const ordinal = String(item?.ordinal ?? item?.episode ?? index + 1);
  const name = typeof item?.name === "string" ? item.name :
    item?.name?.russian || item?.name?.main || item?.title || "";
  return { id, ordinal, name: String(name || `Серия ${ordinal}`), duration: Number(item?.duration || 0) };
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
    if (!validEpisodeId(episode.id)) continue;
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
    const saved = progress[progressKey(episode)];
    const marker = document.createElement("span");
    marker.className = "episode-saved";
    marker.textContent = saved?.position > 10 ? `с ${Math.floor(saved.position / 60)} мин` : "";
    button.append(number, title, marker);
    button.addEventListener("click", () => playEpisode(episode));
    fragment.append(button);
  }
  episodeRoot.append(fragment);
}
function localRemotePayload(row, fallback = {}) {
  const duration = Math.max(0, Math.floor(Number(row.duration) || 0));
  const position = Math.max(0, Math.floor(Number(row.position) || 0));
  return {
    animeId: String(row.animeId || fallback.animeId || ""),
    releaseKey: String(row.releaseKey || fallback.releaseKey || ""),
    ordinal: String(row.ordinal || fallback.ordinal || ""),
    updated: Math.max(1, Math.round(Number(row.updatedAt) - serverClockOffset)),
    position,
    duration,
    done: duration > 0 && position >= duration - Math.max(1, duration * 0.001),
    title: String(row.title || fallback.title || "Аниме"),
    releaseId: Number.isSafeInteger(Number(row.releaseId || fallback.releaseId)) ? Number(row.releaseId || fallback.releaseId) : undefined,
    shikimoriId: String(row.shikimoriId || fallback.shikimoriId || row.animeId || fallback.animeId || ""),
    total: Number.isInteger(Number(row.total || fallback.total)) && Number(row.total || fallback.total) > 0
      ? Number(row.total || fallback.total) : undefined
  };
}
function remotePayload(episode, row) {
  return localRemotePayload({
    ...row,
    animeId,
    releaseKey,
    ordinal: String(episode.ordinal),
    title: $("#watch-title").textContent || "Аниме",
    releaseId: Number.isSafeInteger(Number(release?.id)) ? Number(release.id) : undefined,
    shikimoriId: animeId,
    total: Number.isInteger(release?.episodes_total) && release.episodes_total > 0 ? release.episodes_total : undefined
  });
}
async function syncRemoteProgress() {
  const user = activeUser;
  if (!user) return;
  if (remoteSyncPromise) {
    if (remoteSyncUserId === user.id) return remoteSyncPromise;
    await remoteSyncPromise.catch(() => {});
    if (activeUser?.id !== user.id) return;
  }
  const userAtStart = user.id;
  remoteSyncUserId = userAtStart;
  const task = (async () => {
    try {
      const result = await pullPlayerProgress();
      if (activeUser?.id !== userAtStart) return;
      serverClockOffset = Date.now() - result.serverTime;
      const all = readProgress();
      const upload = [];
      const remoteKeys = new Set();
      for (const row of result.items) {
        const key = `${row.releaseKey}:${String(row.ordinal)}`;
        remoteKeys.add(key);
        const updatedAt = Number(row.updated) + serverClockOffset;
        const local = all[key];
        if (!local || updatedAt > Number(local.updatedAt || 0)) {
          all[key] = {
            position: Number(row.position) || 0,
            duration: Number(row.duration) || 0,
            updatedAt,
            animeId: String(row.animeId || ""),
            releaseKey: String(row.releaseKey || ""),
            ordinal: String(row.ordinal || ""),
            title: String(row.title || "Аниме"),
            releaseId: row.releaseId || null,
            shikimoriId: String(row.shikimoriId || row.animeId || ""),
            total: row.total || null
          };
        } else if (Number(local.updatedAt) > updatedAt && upload.length < 12 &&
                   /^[1-9]\d{0,14}$/.test(String(local.animeId || row.animeId)) &&
                   /^[A-Za-z0-9_.-]{1,180}$/.test(String(row.releaseKey))) {
          upload.push(localRemotePayload(local, row));
        }
      }
      for (const [key, local] of Object.entries(all)) {
        if (upload.length >= 12 || remoteKeys.has(key)) continue;
        const separator = key.lastIndexOf(":");
        const fallback = separator > 0
          ? { releaseKey: key.slice(0, separator), ordinal: key.slice(separator + 1) }
          : {};
        const payload = localRemotePayload(local, fallback);
        if (/^[1-9]\d{0,14}$/.test(payload.animeId) &&
            /^[A-Za-z0-9_.-]{1,180}$/.test(payload.releaseKey) &&
            /^\d{1,6}(?:\.\d{1,6})?$/.test(payload.ordinal) &&
            Number.isSafeInteger(payload.updated) && payload.updated > 0) upload.push(payload);
      }
      writeLocalProgress(activeUser?.id || null, all);
      if (upload.length && activeUser?.id === userAtStart) await savePlayerProgress(upload);
      if (currentEpisodes.length) renderEpisodes(currentEpisodes);
      if (activeUser?.id === userAtStart) message.textContent = "Прогресс просмотра синхронизирован с аккаунтом.";
    } catch {
      if (activeUser?.id === userAtStart) message.textContent = "Не удалось синхронизировать прогресс. Локальное продолжение сохранено.";
    }
  })();
  remoteSyncPromise = task.finally(() => {
    if (remoteSyncUserId === userAtStart) {
      remoteSyncPromise = null;
      remoteSyncUserId = "";
    }
  });
  return remoteSyncPromise;
}
async function saveRemoteProgress(episode, row, force = false) {
  if (!activeUser || !animeId || !/^[1-9]\d{0,14}$/.test(animeId) || !row) return;
  if (!force && Date.now() - lastRemoteSavedAt < 10000 && row.position < row.duration - 2) return;
  lastRemoteSavedAt = Date.now();
  try {
    await savePlayerProgress([remotePayload(episode, row)]);
  } catch {
    message.textContent = "Прогресс сохранён на устройстве, но пока не синхронизирован с аккаунтом.";
  }
}
function saveProgress(force = false) {
  if (!activeEpisode) return;
  const row = saveLocalProgress(activeEpisode, force);
  if (row) void saveRemoteProgress(activeEpisode, row, force);
}
async function playEpisode(episode) {
  saveProgress(true);
  clearPlayer();
  const version = playRequestVersion;
  const controller = new AbortController();
  episodeRequestController = controller;
  activeEpisode = episode;
  lastSavedAt = 0;
  episodeRoot.querySelectorAll("button").forEach(button => {
    button.classList.toggle("is-active", button.dataset.episodeId === episode.id);
  });
  message.textContent = "Получаем данные серии и ссылку на видеопоток…";
  try {
    const data = await getEpisode(episode.id, { signal: controller.signal });
    if (controller.signal.aborted || version !== playRequestVersion) return;
    const stream = selectHlsStream(data);
    if (!stream) {
      message.textContent = "Список серий получен, но AniLiberty не предоставил доступный HLS-поток для этой серии.";
      return;
    }
    const saved = readProgress()[progressKey(episode)];
    const restore = Number(saved?.position) > 10 ? Number(saved.position) : 0;
    const nativeHls = video.canPlayType("application/vnd.apple.mpegurl");
    if (window.Hls?.isSupported()) {
      const instance = new window.Hls({ enableWorker: true, lowLatencyMode: false });
      activeHls = instance;
      restoreTimecode(restore, version);
      instance.attachMedia(video);
      instance.on(window.Hls.Events.MEDIA_ATTACHED, () => {
        if (version === playRequestVersion && activeHls === instance) instance.loadSource(stream);
      });
      instance.on(window.Hls.Events.MANIFEST_PARSED, () => {
        if (version !== playRequestVersion || activeHls !== instance) return;
        startPlaybackWhenReady(version);
      });
      instance.on(window.Hls.Events.ERROR, (_event, data) => {
        if (!data?.fatal || activeHls !== instance || version !== playRequestVersion) return;
        const detail = String(data.details || "");
        const resource = /manifest|level/i.test(detail) ? "HLS-плейлист" :
          /frag|segment/i.test(detail) ? "видеосегменты" :
          /key/i.test(detail) ? "ключ потока" : "видеопоток";
        const reason = data.type === window.Hls.ErrorTypes.NETWORK_ERROR ? "сеть/CDN" :
          data.type === window.Hls.ErrorTypes.MEDIA_ERROR ? "декодирование видео" : "HLS";
        message.textContent = `Список серий и данные серии получены, но не удалось загрузить ${resource}: ${reason}. Проверь VPN и попробуй позже.`;
        instance.destroy();
        activeHls = null;
      });
    } else if (nativeHls) {
      video.src = stream;
      restoreTimecode(restore, version);
      video.addEventListener("loadedmetadata", () => {
        if (version !== playRequestVersion) return;
        startPlaybackWhenReady(version);
      }, { once: true });
    } else {
      message.textContent = "Браузер не поддерживает HLS-воспроизведение.";
      return;
    }
    message.textContent = restore > 0 ? `Восстанавливаем просмотр с ${Math.floor(restore / 60)} мин.` : "Загружаем видеопоток…";
  } catch (error) {
    if (error.name !== "AbortError" && version === playRequestVersion) {
      message.textContent = error.message || "Не удалось получить данные серии от AniLiberty.";
    }
  } finally {
    if (episodeRequestController === controller) episodeRequestController = null;
  }
}
video.addEventListener("timeupdate", () => saveProgress());
video.addEventListener("pause", () => saveProgress(true));
video.addEventListener("ended", () => saveProgress(true));
window.addEventListener("pagehide", () => saveProgress(true));

window.addEventListener("onika:auth", event => {
  const next = event.detail?.user || null;
  if (activeUser?.id !== next?.id) {
    activeUser = next;
    serverClockOffset = 0;
    lastRemoteSavedAt = 0;
    if (activeUser) void syncRemoteProgress();
  }
});

async function init() {
  const params = new URLSearchParams(location.search);
  releaseKey = params.get("release") || "";
  animeId = params.get("anime") || "";
  const title = params.get("title") || "Просмотр аниме";
  $("#watch-title").textContent = title;
  $("#watch-back").href = animeId ? `./anime.html?id=${encodeURIComponent(animeId)}` : "./catalog.html";
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(releaseKey)) {
    $("#episode-state").textContent = "В ссылке отсутствует корректный идентификатор релиза.";
    return;
  }
  try {
    release = await getRelease(releaseKey);
    const releaseTitle = release?.name?.main || release?.name?.russian || release?.alias || title;
    $("#watch-title").textContent = `${title} · ${releaseTitle}`;
    currentEpisodes = getEpisodeArray(release).map(normalizeEpisode).filter(episode => validEpisodeId(episode.id));
    renderEpisodes(currentEpisodes);
    if (!currentEpisodes.length) message.textContent = "Релиз найден, но список серий пуст.";
    if (activeUser) void syncRemoteProgress();
  } catch (error) {
    $("#episode-state").textContent = error.message || "Не удалось получить список серий.";
    message.textContent = "Ошибка получения списка серий. Видеоплеер ещё не запускался.";
  }
}
init();
