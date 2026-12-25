import { supabase } from "./supabase.js";

async function invoke(action, items) {
  const { data, error } = await supabase.functions.invoke("onika-player-progress", {
    body: action === "pull" ? { action } : { action, items }
  });
  if (error) throw new Error("Не удалось синхронизировать прогресс просмотра с аккаунтом.");
  if (!data || !Array.isArray(data.items) || !Number.isSafeInteger(data.serverTime)) {
    throw new Error("Сервер прогресса вернул некорректный ответ.");
  }
  return data;
}

export function pullPlayerProgress() {
  return invoke("pull");
}
export function savePlayerProgress(items) {
  return invoke("save", items);
}
