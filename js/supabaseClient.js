import { APP_CONFIG } from "./config.js";

let supabase = null;

function sanitizeSupabaseUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  try {
    const u = new URL(s.startsWith("http") ? s : `https://${s}`);
    return u.origin;
  } catch {
    return "";
  }
}

export function getSupabaseConfig() {
  const savedKey = localStorage.getItem("ub_custom_sb_key");
  if (savedKey === "sb_publishable_4-xq3022Ec6hfw1IXFIv0g_C4tBQ4pQ") {
    localStorage.removeItem("ub_custom_sb_key");
  }
  const rawSavedUrl = localStorage.getItem("ub_custom_sb_url");
  const cleanSavedUrl = sanitizeSupabaseUrl(rawSavedUrl);
  if (rawSavedUrl && rawSavedUrl !== cleanSavedUrl) {
    if (cleanSavedUrl) localStorage.setItem("ub_custom_sb_url", cleanSavedUrl);
    else localStorage.removeItem("ub_custom_sb_url");
  }
  const url = cleanSavedUrl || sanitizeSupabaseUrl(APP_CONFIG.SUPABASE_URL) || "";
  const key = (localStorage.getItem("ub_custom_sb_key") || APP_CONFIG.SUPABASE_ANON_KEY || "").trim();
  return { url, key };
}

export function setCustomSupabaseConfig(url, key) {
  const cleanUrl = sanitizeSupabaseUrl(url);
  if (cleanUrl) localStorage.setItem("ub_custom_sb_url", cleanUrl);
  else localStorage.removeItem("ub_custom_sb_url");
  if (key?.trim()) localStorage.setItem("ub_custom_sb_key", key.trim());
  else localStorage.removeItem("ub_custom_sb_key");
  supabase = null;
}

export function isSupabaseConfigured() {
  const { url, key } = getSupabaseConfig();
  return Boolean(url && key);
}

export function usernameToInternalEmail(username) {
  const raw = (username || "").trim().toLowerCase();
  const bytes = new TextEncoder().encode(raw);
  let hash = 2166136261;
  for (const b of bytes) {
    hash ^= b;
    hash = Math.imul(hash, 16777619);
  }
  const h = (hash >>> 0).toString(16);
  const slug = raw.replace(/[^a-z0-9]+/g, "").slice(0, 20) || "player";
  return `ub_${slug}_${h}@unitedbattle.app`;
}

export async function initSupabase() {
  const { url, key } = getSupabaseConfig();
  if (!url || !key) return null;
  if (supabase) return supabase;
  try {
    const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2");
    supabase = createClient(url, key);
    return supabase;
  } catch (err) {
    console.warn("Cloud DB init failed:", err);
    return null;
  }
}

export async function checkCloudRegistrationAllowed(identity = {}) {
  const client = await initSupabase();
  if (!client) return { allowed: true, reason: null };
  try {
    const { data, error } = await client.rpc("check_registration_allowed", {
      p_ip: identity.ip || "",
      p_device_fp: identity.deviceFp || "",
      p_device_id: identity.deviceId || ""
    });
    if (error) {
      // If SQL function not deployed yet, do not crash registration
      console.warn("check_registration_allowed RPC unavailable:", error.message);
      return { allowed: true, reason: null };
    }
    if (data && typeof data.allowed === "boolean") {
      return data;
    }
  } catch {}
  return { allowed: true, reason: null };
}

export async function signUpUsername(username, password, identity = {}) {
  const client = await initSupabase();
  if (!client) throw new Error("Сервер базы данных не подключён.");
  const cleanUser = (username || "").trim();
  if (cleanUser.length < 2) throw new Error("Никнейм должен быть от 2 символов.");
  if (!password || password.length < 6) throw new Error("Пароль должен быть минимум 6 символов.");

  const isSuper = APP_CONFIG.SUPER_ADMINS.map(u => u.toLowerCase()).includes(cleanUser.toLowerCase());

  // Server-side anti-alt check (skipped for super-admin)
  if (!isSuper) {
    const check = await checkCloudRegistrationAllowed(identity);
    if (!check.allowed) {
      if (check.reason === "ip") {
        throw new Error("Защита от вторых аккаунтов: с этого IP-адреса уже зарегистрирован аккаунт. Войдите в существующий.");
      }
      throw new Error("Защита от вторых аккаунтов: с этого устройства уже зарегистрирован аккаунт. Войдите в существующий.");
    }
  }

  const internalEmail = usernameToInternalEmail(cleanUser);

  const { data, error } = await client.auth.signUp({
    email: internalEmail,
    password,
    options: { data: { username: cleanUser } }
  });
  if (error) {
    const msg = String(error.message || "");
    if (/already registered/i.test(msg)) {
      throw new Error("Этот никнейм уже занят. Выберите другой или нажмите «Войти».");
    }
    if (/invalid path|email_address_invalid|invalid email/i.test(msg)) {
      throw new Error("Некорректный формат никнейма для сервера. Используйте буквы/цифры без спецсимволов.");
    }
    throw new Error(msg || "Ошибка регистрации");
  }
  if (data.user) {
    const nowIso = new Date().toISOString();
    await client.from("profiles").upsert({
      id: data.user.id,
      username: cleanUser,
      is_admin: isSuper,
      is_banned: false,
      coins: APP_CONFIG.STARTING_COINS,
      ud: 0,
      collection: [],
      card_upgrades: {},
      squad: [null, null, null, null, null],
      wins: 0,
      losses: 0,
      last_daily_msk: null,
      daily_streak: 0,
      free_drops_msk: null,
      free_drops_used: 0,
      quests_data: {},
      last_ip: identity.ip || null,
      known_ips: identity.ip ? [identity.ip] : [],
      device_id: identity.deviceId || null,
      device_fp: identity.deviceFp || null,
      device_info: identity.deviceInfo || null,
      last_seen_at: nowIso
    });
  }
  return data.user;
}

export async function signInUsername(username, password) {
  const client = await initSupabase();
  if (!client) throw new Error("Сервер базы данных не подключён.");
  const cleanUser = (username || "").trim();
  if (!cleanUser || !password) throw new Error("Введите никнейм и пароль.");

  const internalEmail = usernameToInternalEmail(cleanUser);
  const { data, error } = await client.auth.signInWithPassword({
    email: internalEmail,
    password
  });
  if (error) {
    if (/invalid login/i.test(error.message)) {
      throw new Error("Неверный никнейм или пароль.");
    }
    if (/email not confirmed/i.test(error.message)) {
      throw new Error("Аккаунт не подтверждён на сервере. Обратитесь к администратору.");
    }
    throw error;
  }
  return data.user;
}

export async function signOutUser() {
  const client = await initSupabase();
  if (client) await client.auth.signOut();
}

export async function getCurrentUser() {
  const client = await initSupabase();
  if (!client) return null;
  const { data } = await client.auth.getUser();
  return data?.user || null;
}

export async function loadCloudProfile(userId) {
  const client = await initSupabase();
  if (!client || !userId) return null;
  const { data, error } = await client
    .from("profiles")
    .select("*")
    .eq("id", userId)
    .single();
  if (error) return null;
  return data;
}

export async function saveCloudProfile(userId, state) {
  const client = await initSupabase();
  if (!client || !userId) return;
  const nowIso = new Date().toISOString();
  const payload = {
    id: userId,
    username: state.username,
    coins: state.coins,
    ud: Number((state.ud || 0).toFixed(2)),
    collection: state.collection,
    card_upgrades: state.cardUpgrades || {},
    squad: state.squad,
    wins: state.wins,
    losses: state.losses,
    last_daily_msk: state.lastDailyMsk || null,
    daily_streak: state.dailyStreak || 0,
    free_drops_msk: state.freeDropsMsk || null,
    free_drops_used: state.freeDropsUsed || 0,
    quests_data: state.quests || {},
    updated_at: nowIso
  };
  if (state.lastIp) payload.last_ip = state.lastIp;
  if (Array.isArray(state.knownIps) && state.knownIps.length) payload.known_ips = state.knownIps;
  if (state.deviceId) payload.device_id = state.deviceId;
  if (state.deviceFp) payload.device_fp = state.deviceFp;
  if (state.deviceInfo) payload.device_info = state.deviceInfo;
  payload.last_seen_at = nowIso;

  await client.from("profiles").upsert(payload);
}

export async function fetchLeaderboard() {
  const client = await initSupabase();
  if (!client) return [];
  const { data, error } = await client.from("leaderboard").select("*").limit(30);
  if (error) return [];
  return data || [];
}

export async function fetchAllProfilesAdmin() {
  const client = await initSupabase();
  if (!client) return null;
  const { data, error } = await client
    .from("profiles")
    .select("id, username, is_admin, is_banned, coins, ud, collection, card_upgrades, quests_data, wins, losses, daily_streak, last_daily_msk, free_drops_used, last_ip, known_ips, device_id, device_fp, device_info, last_seen_at, created_at, updated_at")
    .order("is_admin", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function updateProfileAdmin(targetId, patch) {
  const client = await initSupabase();
  if (!client) throw new Error("Сервер базы данных не подключён.");
  const { data, error } = await client
    .from("profiles")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("id", targetId)
    .select()
    .single();
  if (error) throw error;
  return data;
}
