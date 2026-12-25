import { supabase } from "./api/supabase.js";

let currentUser = null;

function setMessage(message, isError = false) {
  const target = document.querySelector("#auth-message");
  if (!target) return;
  target.textContent = message;
  target.dataset.error = isError ? "true" : "false";
}

function setMode(mode) {
  for (const section of document.querySelectorAll("[data-auth-panel]")) {
    section.hidden = section.dataset.authPanel !== mode;
  }
  for (const button of document.querySelectorAll("[data-auth-mode]")) {
    button.classList.toggle("is-active", button.dataset.authMode === mode);
  }
  setMessage("");
}

async function ensureProfile(user, preferredName = "") {
  if (!user?.id) return;
  const nickname = String(preferredName || user.user_metadata?.nickname ||
    user.user_metadata?.name || user.email?.split("@")[0] || "Аниме-зритель").trim().slice(0, 32);
  const { error } = await supabase.from("users").upsert(
    { id: user.id, name: nickname, avatar_url: "" },
    { onConflict: "id", ignoreDuplicates: true }
  );
  if (error) throw error;
}

function updateHeader(user) {
  currentUser = user || null;
  const link = document.querySelector("#auth-shortcut");
  if (!link) return;
  const avatar = document.querySelector("#header-avatar");
  if (avatar) avatar.textContent = Array.from(String(user?.user_metadata?.nickname || user?.email || "O"))[0]?.toLocaleUpperCase("ru-RU") || "O";
  if (currentUser) {
    link.textContent = "Выйти";
    link.href = "#sign-out";
    link.setAttribute("aria-label", "Выйти из аккаунта");
  } else {
    link.textContent = "Войти";
    link.href = "./auth.html";
    link.setAttribute("aria-label", "Войти или зарегистрироваться");
  }
}

async function handleHeaderClick(event) {
  if (!currentUser) return;
  event.preventDefault();
  const link = event.currentTarget;
  link.setAttribute("aria-busy", "true");
  try {
    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (error) throw error;
    setMessage("Вы вышли из аккаунта.");
    if (document.body.dataset.page === "auth") setMode("login");
  } catch {
    link.textContent = "Ошибка выхода";
  } finally {
    link.removeAttribute("aria-busy");
  }
}

async function initAuthPage() {
  for (const button of document.querySelectorAll("[data-auth-mode]")) {
    button.addEventListener("click", () => setMode(button.dataset.authMode));
  }

  const login = document.querySelector("#login-form");
  login?.addEventListener("submit", async event => {
    event.preventDefault();
    const button = login.querySelector("button[type=submit]");
    button.disabled = true;
    setMessage("Выполняем вход…");
    try {
      const email = login.elements.email.value.trim();
      const password = login.elements.password.value;
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      await ensureProfile(data.user);
      window.location.assign("./index.html");
    } catch (error) {
      const status = Number(error?.status || 0);
      setMessage(status === 429 ? "Слишком много попыток. Подожди немного." :
        /invalid login credentials/i.test(error?.message || "") ? "Неверная почта или пароль." :
        /email not confirmed/i.test(error?.message || "") ? "Сначала подтверди почту по ссылке из письма." :
        "Не удалось войти. Проверь соединение и настройки авторизации.", true);
    } finally {
      button.disabled = false;
    }
  });

  const register = document.querySelector("#register-form");
  register?.addEventListener("submit", async event => {
    event.preventDefault();
    const button = register.querySelector("button[type=submit]");
    button.disabled = true;
    setMessage("Создаём аккаунт…");
    try {
      const email = register.elements.email.value.trim();
      const nickname = register.elements.nickname.value.trim();
      const password = register.elements.password.value;
      if (nickname.length < 2 || nickname.length > 32) throw new Error("Имя должно содержать от 2 до 32 символов.");
      if (password.length < 8) throw new Error("Пароль должен содержать минимум 8 символов.");
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { nickname } }
      });
      if (error) throw error;
      if (data.session && data.user) {
        await ensureProfile(data.user, nickname);
        window.location.assign("./index.html");
      } else {
        setMessage("Аккаунт создан. Проверь почту и подтверди адрес, затем войди.");
      }
    } catch (error) {
      setMessage(error?.message || "Не удалось создать аккаунт. Попробуй позже.", true);
    } finally {
      button.disabled = false;
    }
  });

  const reset = document.querySelector("#reset-form");
  reset?.addEventListener("submit", async event => {
    event.preventDefault();
    const button = reset.querySelector("button[type=submit]");
    button.disabled = true;
    setMessage("Отправляем письмо…");
    try {
      const email = reset.elements.email.value.trim();
      const redirectTo = new URL("./auth.html?mode=recovery", window.location.href).href;
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
      if (error) throw error;
      setMessage("Если аккаунт с такой почтой существует, письмо для восстановления уже отправлено.");
    } catch {
      setMessage("Не удалось отправить письмо. Проверь настройки URL перенаправления в Supabase.", true);
    } finally {
      button.disabled = false;
    }
  });

  const recovery = document.querySelector("#recovery-form");
  recovery?.addEventListener("submit", async event => {
    event.preventDefault();
    const button = recovery.querySelector("button[type=submit]");
    button.disabled = true;
    setMessage("Обновляем пароль…");
    try {
      const password = recovery.elements.password.value;
      if (password.length < 8) throw new Error("Пароль должен содержать минимум 8 символов.");
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      setMessage("Пароль обновлён. Теперь можно пользоваться аккаунтом.");
      setMode("login");
    } catch (error) {
      setMessage(error?.message || "Не удалось обновить пароль.", true);
    } finally {
      button.disabled = false;
    }
  });

  if (new URLSearchParams(location.search).get("mode") === "recovery") setMode("recovery");
  else setMode("login");
}

supabase.auth.onAuthStateChange((event, session) => {
  const user = session?.user || null;
  updateHeader(user);
  window.dispatchEvent(new CustomEvent("onika:auth", { detail: { user, event } }));
  if (event === "PASSWORD_RECOVERY" && document.body.dataset.page === "auth") setMode("recovery");
});

const authLink = document.querySelector("#auth-shortcut");
if (authLink) authLink.addEventListener("click", handleHeaderClick);
if (document.body.dataset.page === "auth") initAuthPage();

supabase.auth.getSession().then(({ data }) => {
  updateHeader(data?.session?.user || null);
  window.dispatchEvent(new CustomEvent("onika:auth", {
    detail: { user: data?.session?.user || null, event: "INITIAL_SESSION" }
  }));
}).catch(() => updateHeader(null));

export { currentUser };
