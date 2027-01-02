import { APP_CONFIG } from "./config.js";

let supabase = null;

export const PACK_KEYS = ["free", "rare", "super_rare", "epic", "mythic", "legendary", "elite", "ultra", "new_year"];

export function computePackCounts(packInventory) {
  const counts = {
    free: 0,
    rare: 0,
    super_rare: 0,
    epic: 0,
    mythic: 0,
    legendary: 0,
    elite: 0,
    ultra: 0,
    new_year: 0
  };
  if (Array.isArray(packInventory)) {
    for (const id of packInventory) {
      if (Object.prototype.hasOwnProperty.call(counts, id)) {
        counts[id]++;
      }
    }
  }
  return counts;
}

export function expandPackCounts(packCounts) {
  const arr = [];
  if (!packCounts || typeof packCounts !== "object") return arr;
  for (const key of PACK_KEYS) {
    const qty = Math.max(0, parseInt(packCounts[key], 10) || 0);
    for (let i = 0; i < qty; i++) arr.push(key);
  }
  return arr;
}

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
    const { createClient } = await import("./vendor/supabase.js");
    if (!supabase) supabase = createClient(url, key);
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
  if (!data.session || !data.user) throw new Error("Нет активной сессии. Проверьте настройки подтверждения регистрации в Supabase.");
  if (data.user) {
    const nowIso = new Date().toISOString();
    const baseRow = {
      id: data.user.id,
      username: cleanUser,
      auth_email: internalEmail,
      is_admin: isSuper,
      is_banned: false,
      coins: APP_CONFIG.STARTING_COINS,
      ud: 0,
      pack_counts: computePackCounts([]),
      total_packs: 0,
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
    };
    const { error: upErr } = await client.from("profiles").upsert(baseRow);
    if (upErr && /pack_counts|total_packs|auth_email|last_username_change_at/i.test(upErr.message || "")) {
      delete baseRow.pack_counts;
      delete baseRow.total_packs;
      delete baseRow.auth_email;
      await client.from("profiles").upsert(baseRow);
    }
  }
  return data.user;
}

export async function signInUsername(username, password) {
  const client = await initSupabase();
  if (!client) throw new Error("Сервер базы данных не подключён.");
  const cleanUser = (username || "").trim();
  if (!cleanUser || !password) throw new Error("Введите никнейм и пароль.");

  let loginEmail = "";
  try {
    const { data: resolved, error: rErr } = await client.rpc("resolve_login_email", {
      p_username: cleanUser
    });
    if (!rErr && typeof resolved === "string" && resolved.includes("@")) {
      loginEmail = resolved.trim();
    }
  } catch {}
  if (!loginEmail) loginEmail = usernameToInternalEmail(cleanUser);

  const { data, error } = await client.auth.signInWithPassword({
    email: loginEmail,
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

const UNSUPPORTED_PROFILE_COLUMNS = new Set();
const OPTIONAL_PROFILE_COLUMNS = [
  "avatar_url",
  "pack_counts",
  "total_packs",
  "card_upgrades",
  "ud",
  "last_ip",
  "known_ips",
  "device_id",
  "device_fp",
  "device_info",
  "last_seen_at",
  "last_daily_msk",
  "daily_streak",
  "free_drops_msk",
  "free_drops_used"
];

export async function loadCloudProfileDetailed(userId) {
  const client = await initSupabase();
  if (!client || !userId) return { status: "error", profile: null, error: new Error("offline") };

  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { data, error } = await client
        .from("profiles")
        .select("*")
        .eq("id", userId)
        .maybeSingle();
      if (!error) {
        return data
          ? { status: "ok", profile: data, error: null }
          : { status: "not_found", profile: null, error: null };
      }
      lastError = error;
    } catch (err) {
      lastError = err;
    }
    if (attempt === 0) await new Promise(r => setTimeout(r, 350));
  }
  return { status: "error", profile: null, error: lastError };
}

export async function loadCloudProfile(userId) {
  const res = await loadCloudProfileDetailed(userId);
  return res.profile || null;
}

function detectMissingProfileColumn(error, payload) {
  const msg = String(error?.message || error?.details || error?.hint || "");
  if (!msg) return null;

  // PostgREST schema cache error: "Could not find the 'avatar_url' column of 'profiles' in the schema cache"
  const m1 = msg.match(/'([a-zA-Z0-9_]+)'\s+column/i);
  if (m1 && Object.prototype.hasOwnProperty.call(payload, m1[1])) return m1[1];

  // Postgres error: column "pack_counts" of relation "profiles" does not exist
  const m2 = msg.match(/column\s+"?([a-zA-Z0-9_]+)"?\s+(?:of|does)/i);
  if (m2 && Object.prototype.hasOwnProperty.call(payload, m2[1])) return m2[1];

  // Fallback match against known optional columns mentioned in error text
  for (const col of OPTIONAL_PROFILE_COLUMNS) {
    if (Object.prototype.hasOwnProperty.call(payload, col) && msg.toLowerCase().includes(col)) {
      return col;
    }
  }
  return null;
}

export async function saveCloudProfile(userId, state) {
  const client = await initSupabase();
  if (!client || !userId) return { ok: false, error: new Error("offline") };
  const nowIso = new Date().toISOString();
  const inv = Array.isArray(state.packInventory) ? state.packInventory : [];
  const payload = {
    id: userId,
    username: state.username,
    avatar_url: state.avatarDataUrl || null,
    coins: state.coins,
    ud: Number((state.ud || 0).toFixed(2)),
    pack_counts: computePackCounts(inv),
    total_packs: inv.length,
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

  // Pre-strip columns already known to be absent in this Supabase project's schema
  for (const badCol of UNSUPPORTED_PROFILE_COLUMNS) {
    delete payload[badCol];
  }

  let lastError = null;
  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      const { error } = await client.from("profiles").upsert(payload);
      if (!error) {
        return { ok: true, updatedAt: nowIso };
      }
      lastError = error;

      const missingCol = detectMissingProfileColumn(error, payload);
      if (missingCol && missingCol !== "id" && missingCol !== "username" && missingCol !== "coins") {
        UNSUPPORTED_PROFILE_COLUMNS.add(missingCol);
        delete payload[missingCol];
        continue;
      }

      // If avatar_url is oversized (413 / payload too large), strip it and retry once
      if (payload.avatar_url && /413|too large|payload|size|limit/i.test(String(error.message || ""))) {
        delete payload.avatar_url;
        continue;
      }

      break;
    } catch (err) {
      lastError = err;
      break;
    }
  }
  console.warn("saveCloudProfile failed:", lastError);
  return { ok: false, error: lastError };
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
  const fullCols = "id, username, avatar_url, is_admin, is_banned, coins, ud, pack_counts, total_packs, collection, card_upgrades, quests_data, wins, losses, daily_streak, last_daily_msk, free_drops_used, last_ip, known_ips, device_id, device_fp, device_info, last_seen_at, created_at, updated_at";
  let { data, error } = await client
    .from("profiles")
    .select(fullCols)
    .order("is_admin", { ascending: false })
    .order("created_at", { ascending: false });
  if (error && /pack_counts|total_packs|avatar_url/i.test(error.message || "")) {
    const legacyCols = "id, username, is_admin, is_banned, coins, ud, collection, card_upgrades, quests_data, wins, losses, daily_streak, last_daily_msk, free_drops_used, last_ip, known_ips, device_id, device_fp, device_info, last_seen_at, created_at, updated_at";
    const retry = await client
      .from("profiles")
      .select(legacyCols)
      .order("is_admin", { ascending: false })
      .order("created_at", { ascending: false });
    data = retry.data;
    error = retry.error;
  }
  if (error) throw error;
  return data || [];
}

export async function updateProfileAdmin(targetId, patch) {
  const client = await initSupabase();
  if (!client) throw new Error("Сервер базы данных не подключён.");
  const fullPatch = { ...patch, updated_at: new Date().toISOString() };
  let { data, error } = await client
    .from("profiles")
    .update(fullPatch)
    .eq("id", targetId)
    .select()
    .single();
  if (error && /pack_counts|total_packs/i.test(error.message || "")) {
    delete fullPatch.pack_counts;
    delete fullPatch.total_packs;
    const retry = await client
      .from("profiles")
      .update(fullPatch)
      .eq("id", targetId)
      .select()
      .single();
    data = retry.data;
    error = retry.error;
  }
  if (error) throw error;
  return data;
}

// ============================================================
// LIVE ADMIN GRANTS DELIVERY (admin_grants + Realtime Broadcast)
// ============================================================
export async function pingUserInbox(targetUserId, payload = {}) {
  const client = await initSupabase();
  if (!client || !targetUserId) return;
  const ch = client.channel(`ub_inbox_${targetUserId}`, {
    config: { broadcast: { self: false, ack: true } }
  });
  await new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(guard);
      resolve();
    };
    const guard = setTimeout(finish, 2500);
    ch.subscribe(async (status) => {
      if (status === "SUBSCRIBED") {
        try {
          await ch.send({
            type: "broadcast",
            event: "grant_arrived",
            payload: { ...payload, at: Date.now() }
          });
        } catch {}
        finish();
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
        finish();
      }
    });
  });
  try { await ch.unsubscribe(); } catch {}
}

export async function sendAdminGrant({
  targetUserId,
  targetUsername,
  grantedBy,
  coinsDelta = 0,
  udDelta = 0,
  packId = null,
  packQty = 0,
  grantAllCards = false,
  grantPassTier = null,
  note = null
}) {
  const client = await initSupabase();
  if (!client) throw new Error("Сервер базы данных не подключён.");

  const cleanPassTier = grantPassTier === "plus" ? "plus" : grantPassTier === "std" ? "std" : null;

  // 1) Try atomic SECURITY DEFINER RPC first (with optional v3.10 pass tier parameter)
  const rpcParams = {
    p_target_user_id: targetUserId,
    p_coins_delta: Math.trunc(Number(coinsDelta) || 0),
    p_ud_delta: Number((Number(udDelta) || 0).toFixed(2)),
    p_pack_id: packId || null,
    p_pack_qty: Math.max(0, Math.trunc(Number(packQty) || 0)),
    p_grant_all_cards: Boolean(grantAllCards),
    p_note: note || null
  };
  if (cleanPassTier) rpcParams.p_grant_pass_tier = cleanPassTier;

  let { data: rpcData, error: rpcError } = await client.rpc("admin_send_grant", rpcParams);
  if (rpcError && cleanPassTier && (/p_grant_pass_tier|admin_send_grant/i.test(String(rpcError.message || "")) || rpcError.code === "PGRST202")) {
    return { mode: "schema_missing", error: rpcError };
  }

  if (!rpcError && rpcData) {
    pingUserInbox(targetUserId, { grantId: rpcData.id }).catch(() => {});
    return { mode: "live_queue", grant: rpcData };
  }

  // 2) Fallback: direct insert into admin_grants if table exists without RPC
  const rpcMsg = String(rpcError?.message || "");
  if (/admin_send_grant/i.test(rpcMsg) || rpcError?.code === "PGRST202") {
    const { data: insData, error: insError } = await client
      .from("admin_grants")
      .insert({
        target_user_id: targetUserId,
        target_username: targetUsername,
        granted_by: grantedBy || "Admin",
        coins_delta: Math.trunc(Number(coinsDelta) || 0),
        ud_delta: Number((Number(udDelta) || 0).toFixed(2)),
        pack_id: packId || null,
        pack_qty: Math.max(0, Math.trunc(Number(packQty) || 0)),
        grant_all_cards: Boolean(grantAllCards),
        note: note || null,
        claimed: false
      })
      .select()
      .single();

    if (!insError && insData) {
      pingUserInbox(targetUserId, { grantId: insData.id }).catch(() => {});
      return { mode: "live_queue", grant: insData };
    }

    if (insError && (/admin_grants/i.test(insError.message || "") || insError.code === "42P01" || insError.code === "PGRST205")) {
      return { mode: "schema_missing", error: insError };
    }
    throw insError;
  }

  if (/admin_grants/i.test(rpcMsg) || rpcError?.code === "42P01" || rpcError?.code === "PGRST205") {
    return { mode: "schema_missing", error: rpcError };
  }

  throw rpcError;
}

export async function claimMyAdminGrants() {
  const client = await initSupabase();
  if (!client) return [];

  const { data, error } = await client.rpc("claim_my_admin_grants");
  if (!error) {
    return Array.isArray(data) ? data : [];
  }

  // Fallback if RPC not yet deployed but table exists
  const msg = String(error?.message || "");
  if (/claim_my_admin_grants/i.test(msg) || error?.code === "PGRST202") {
    const { data: userWrap } = await client.auth.getUser();
    const uid = userWrap?.user?.id;
    if (!uid) return [];
    const { data: rows, error: selErr } = await client
      .from("admin_grants")
      .select("*")
      .eq("target_user_id", uid)
      .eq("claimed", false)
      .order("created_at", { ascending: true });
    if (selErr || !Array.isArray(rows) || !rows.length) return [];
    const ids = rows.map(r => r.id);
    const { data: updated } = await client
      .from("admin_grants")
      .update({ claimed: true, claimed_at: new Date().toISOString() })
      .in("id", ids)
      .eq("claimed", false)
      .select();
    return Array.isArray(updated) ? updated : [];
  }

  return [];
}

export async function fetchPendingGrantsAdmin() {
  const client = await initSupabase();
  if (!client) return [];
  try {
    let { data, error } = await client
      .from("admin_grants")
      .select("id, target_user_id, target_username, granted_by, coins_delta, ud_delta, pack_id, pack_qty, grant_all_cards, grant_pass_tier, created_at")
      .eq("claimed", false)
      .order("created_at", { ascending: false });
    if (error && /grant_pass_tier/i.test(error.message || "")) {
      const retry = await client
        .from("admin_grants")
        .select("id, target_user_id, target_username, granted_by, coins_delta, ud_delta, pack_id, pack_qty, grant_all_cards, created_at")
        .eq("claimed", false)
        .order("created_at", { ascending: false });
      data = retry.data;
      error = retry.error;
    }
    if (error) return [];
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

export async function subscribeToAdminGrants(userId, onGrantSignal) {
  const client = await initSupabase();
  if (!client || !userId) return () => {};

  const ch = client.channel(`ub_inbox_${userId}`, {
    config: { broadcast: { self: false } }
  });

  ch.on("broadcast", { event: "grant_arrived" }, (msg) => {
    onGrantSignal?.({ source: "broadcast", payload: msg?.payload || {} });
  });

  ch.on(
    "postgres_changes",
    {
      event: "INSERT",
      schema: "public",
      table: "admin_grants",
      filter: `target_user_id=eq.${userId}`
    },
    (payload) => {
      onGrantSignal?.({ source: "postgres", payload: payload?.new || {} });
    }
  );

  ch.subscribe();

  return async () => {
    try { await ch.unsubscribe(); } catch {}
  };
}


// ============================================================
// GLOBAL NEW YEAR EVENT (global_events + Realtime Sync)
// ============================================================
export async function fetchGlobalEvent(eventId = "ny_2027") {
  const client = await initSupabase();
  if (!client) return null;
  try {
    const { data, error } = await client
      .from("global_events")
      .select("*")
      .eq("id", eventId)
      .single();
    if (error) return null;
    return data || null;
  } catch {
    return null;
  }
}

export async function broadcastGlobalEventUpdate(eventId = "ny_2027", eventRow = null) {
  const client = await initSupabase();
  if (!client) return;
  const ch = client.channel(`ub_global_event_${eventId}`, {
    config: { broadcast: { self: false, ack: false } }
  });
  await new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(guard);
      resolve();
    };
    const guard = setTimeout(finish, 2000);
    ch.subscribe(async (status) => {
      if (status === "SUBSCRIBED") {
        try {
          await ch.send({
            type: "broadcast",
            event: "event_updated",
            payload: { eventId, row: eventRow, at: Date.now() }
          });
        } catch {}
        finish();
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
        finish();
      }
    });
  });
  try { await ch.unsubscribe(); } catch {}
}

export async function incrementGlobalEventProgress(eventId = "ny_2027", { winsDelta = 0, packsDelta = 0 } = {}) {
  const client = await initSupabase();
  if (!client) return null;
  const { data, error } = await client.rpc("increment_global_event_progress", {
    p_event_id: eventId,
    p_wins_delta: Math.trunc(Number(winsDelta) || 0),
    p_packs_delta: Math.trunc(Number(packsDelta) || 0)
  });
  if (error) {
    console.warn("increment_global_event_progress error:", error.message || error);
    return null;
  }
  if (data) {
    broadcastGlobalEventUpdate(eventId, data).catch(() => {});
  }
  return data || null;
}

export async function adminSetGlobalEvent(eventId = "ny_2027", { mode = null, totalWins = null, nyPacksOpened = null } = {}) {
  const client = await initSupabase();
  if (!client) throw new Error("Сервер базы данных не подключён.");
  const { data, error } = await client.rpc("admin_set_global_event", {
    p_event_id: eventId,
    p_mode: mode,
    p_total_wins: totalWins !== null && totalWins !== undefined ? Math.trunc(Number(totalWins)) : null,
    p_ny_packs_opened: nyPacksOpened !== null && nyPacksOpened !== undefined ? Math.trunc(Number(nyPacksOpened)) : null
  });
  if (!error && data) {
    broadcastGlobalEventUpdate(eventId, data).catch(() => {});
    return data;
  }

  // Fallback if RPC not yet deployed but table exists
  const msg = String(error?.message || "");
  if (/admin_set_global_event/i.test(msg) || error?.code === "PGRST202") {
    const patch = { updated_at: new Date().toISOString() };
    if (mode !== null) patch.mode = mode;
    if (totalWins !== null && totalWins !== undefined) patch.total_wins = Math.max(0, Math.trunc(Number(totalWins)));
    if (nyPacksOpened !== null && nyPacksOpened !== undefined) patch.ny_packs_opened = Math.max(0, Math.trunc(Number(nyPacksOpened)));
    const { data: upd, error: updErr } = await client
      .from("global_events")
      .update(patch)
      .eq("id", eventId)
      .select()
      .single();
    if (updErr) throw updErr;
    if (upd) broadcastGlobalEventUpdate(eventId, upd).catch(() => {});
    return upd;
  }
  throw error;
}

export async function subscribeToGlobalEvent(eventId = "ny_2027", onUpdate) {
  const client = await initSupabase();
  if (!client) return () => {};

  const ch = client.channel(`ub_global_event_${eventId}`, {
    config: { broadcast: { self: false } }
  });

  ch.on("broadcast", { event: "event_updated" }, (msg) => {
    onUpdate?.({ source: "broadcast", row: msg?.payload?.row || null });
  });

  ch.on(
    "postgres_changes",
    {
      event: "*",
      schema: "public",
      table: "global_events",
      filter: `id=eq.${eventId}`
    },
    (payload) => {
      onUpdate?.({ source: "postgres", row: payload?.new || null });
    }
  );

  ch.subscribe();

  return async () => {
    try { await ch.unsubscribe(); } catch {}
  };
}


// ============================================================
// ROCKET ODDS GLOBAL CONFIG (stored in custom_cards as "__rocket_config__")
// ============================================================
export async function fetchRocketConfigCloud() {
  const client = await initSupabase();
  if (!client) return null;
  try {
    const { data, error } = await client
      .from("custom_cards")
      .select("payload, updated_at")
      .eq("id", "__rocket_config__")
      .single();
    if (error || !data?.payload) return null;
    return data.payload;
  } catch {
    return null;
  }
}

export async function saveRocketConfigCloud(configObj) {
  const client = await initSupabase();
  if (!client) throw new Error("Database not connected");
  const { data, error } = await client
    .from("custom_cards")
    .upsert({
      id: "__rocket_config__",
      payload: configObj,
      updated_at: new Date().toISOString()
    })
    .select()
    .single();
  if (error) throw error;

  // Broadcast live update to connected clients
  const ch = client.channel("ub_rocket_config", {
    config: { broadcast: { self: false, ack: false } }
  });
  await new Promise((resolve) => {
    let done = false;
    const finish = () => { if (!done) { done = true; clearTimeout(g); resolve(); } };
    const g = setTimeout(finish, 1800);
    ch.subscribe(async (status) => {
      if (status === "SUBSCRIBED") {
        try { await ch.send({ type: "broadcast", event: "rocket_cfg", payload: configObj }); } catch {}
        finish();
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
        finish();
      }
    });
  });
  try { await ch.unsubscribe(); } catch {}
  return data?.payload || configObj;
}

export async function subscribeToRocketConfig(onUpdate) {
  const client = await initSupabase();
  if (!client) return () => {};
  const ch = client.channel("ub_rocket_config", {
    config: { broadcast: { self: false } }
  });
  ch.on("broadcast", { event: "rocket_cfg" }, (msg) => {
    if (msg?.payload) onUpdate?.(msg.payload);
  });
  ch.subscribe();
  return async () => {
    try { await ch.unsubscribe(); } catch {}
  };
}


// ============================================================
// USERNAME CHANGE (ONCE EVERY 7 DAYS)
// ============================================================
export async function changeCloudUsername(userId, newUsername, lastChangedIso = null) {
  const client = await initSupabase();
  if (!client || !userId) throw new Error("Сервер базы данных не подключён.");

  const clean = String(newUsername || "").trim().replace(/\s+/g, " ");
  if (clean.length < 2 || clean.length > 24) {
    return { ok: false, error: "invalid_length" };
  }

  // 1) Try atomic SECURITY DEFINER RPC first
  const { data, error } = await client.rpc("change_my_username", {
    p_new_username: clean
  });
  if (!error && data && typeof data === "object") {
    return data;
  }

  // 2) Graceful fallback if schema.sql v3.1.2 has not been run yet
  const msg = String(error?.message || "");
  if (/change_my_username/i.test(msg) || error?.code === "PGRST202") {
    const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
    if (lastChangedIso) {
      const prevMs = Date.parse(lastChangedIso);
      if (Number.isFinite(prevMs) && (Date.now() - prevMs) < WEEK_MS) {
        return {
          ok: false,
          error: "cooldown",
          next_allowed_at: new Date(prevMs + WEEK_MS).toISOString()
        };
      }
    }
    const nowIso = new Date().toISOString();
    const { error: upErr } = await client
      .from("profiles")
      .update({ username: clean, updated_at: nowIso })
      .eq("id", userId);
    if (upErr) {
      if (/duplicate|unique/i.test(upErr.message || "") || upErr.code === "23505") {
        return { ok: false, error: "username_taken" };
      }
      throw upErr;
    }
    return { ok: true, username: clean, last_username_change_at: nowIso, fallback: true };
  }

  throw error;
}


// ============================================================
// LIVE SITE ONLINE PLAYERS PRESENCE (Supabase Realtime)
// ============================================================
export async function joinSitePresence({ key, userId = null, username = "Guest", avatarUrl = "", onCountChange = null, onUsersChange = null } = {}) {
  const client = await initSupabase();
  if (!client) {
    onCountChange?.(1);
    onUsersChange?.([{ userId, username, avatarUrl }]);
    return {
      updateMeta: async () => {},
      leave: async () => {}
    };
  }

  const presenceKey = key || `tab_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
  const channel = client.channel("ub_site_presence", {
    config: { presence: { key: presenceKey } }
  });

  const emitCount = () => {
    try {
      const state = channel.presenceState() || {};
      const entries = Object.values(state).flat().filter(Boolean);
      const count = Math.max(1, Object.keys(state).length);
      onCountChange?.(count);
      if (onUsersChange) {
        const dedup = new Map();
        entries.forEach((m) => {
          const idKey = m.userId || m.username || Math.random().toString(36);
          if (!dedup.has(idKey) || (!dedup.get(idKey).avatarUrl && m.avatarUrl)) {
            dedup.set(idKey, {
              userId: m.userId || null,
              username: m.username || "Player",
              avatarUrl: m.avatarUrl || ""
            });
          }
        });
        onUsersChange([...dedup.values()]);
      }
    } catch {
      onCountChange?.(1);
    }
  };

  channel
    .on("presence", { event: "sync" }, emitCount)
    .on("presence", { event: "join" }, emitCount)
    .on("presence", { event: "leave" }, emitCount);

  let subscribed = false;
  let currentMeta = { userId, username, avatarUrl, at: Date.now() };

  channel.subscribe(async (status) => {
    if (status === "SUBSCRIBED") {
      subscribed = true;
      try {
        await channel.track(currentMeta);
      } catch {}
      emitCount();
    }
  });

  return {
    updateMeta: async (meta = {}) => {
      currentMeta = { ...currentMeta, ...meta, at: Date.now() };
      if (subscribed) {
        try { await channel.track(currentMeta); } catch {}
      }
    },
    leave: async () => {
      try { await channel.untrack(); } catch {}
      try { await channel.unsubscribe(); } catch {}
    }
  };
}


// ============================================================
// v3.8: GIFT ACTIVATION LINKS & QR CODES (gift_links + RPC)
// ============================================================
export async function createGiftLinkCloud({
  code,
  label = "",
  prizeKind = "pack",
  prizeType = "epic",
  prizeAmount = 1,
  maxClaims = 10,
  durationMinutes = 60
}) {
  const client = await initSupabase();
  if (!client) return { mode: "local_only" };

  const { data, error } = await client.rpc("create_gift_link", {
    p_code: code,
    p_label: label || null,
    p_prize_kind: prizeKind,
    p_prize_type: prizeType,
    p_prize_amount: Number(prizeAmount) || 1,
    p_max_claims: Math.max(1, parseInt(maxClaims, 10) || 1),
    p_duration_minutes: Math.max(1, parseInt(durationMinutes, 10) || 60)
  });

  if (!error && data) {
    return { mode: "cloud", link: data };
  }

  const msg = String(error?.message || "");
  if (/create_gift_link|gift_links/i.test(msg) || error?.code === "PGRST202" || error?.code === "42P01" || error?.code === "PGRST205") {
    return { mode: "schema_missing", error };
  }
  throw error;
}

export async function listGiftLinksCloud() {
  const client = await initSupabase();
  if (!client) return null;
  let { data, error } = await client
    .from("gift_links")
    .select("*, gift_link_claims(username, claimed_at)")
    .order("created_at", { ascending: false })
    .limit(40);
  if (error) {
    const retry = await client
      .from("gift_links")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(40);
    if (retry.error) return null;
    data = retry.data;
  }
  return Array.isArray(data) ? data : [];
}

export async function getGiftLinkCloud(code) {
  const client = await initSupabase();
  if (!client || !code) return null;
  let { data, error } = await client
    .from("gift_links")
    .select("*, gift_link_claims(username, claimed_at)")
    .ilike("code", String(code).trim())
    .limit(1)
    .maybeSingle();
  if (error) {
    const retry = await client
      .from("gift_links")
      .select("*")
      .ilike("code", String(code).trim())
      .limit(1)
      .maybeSingle();
    if (retry.error) return null;
    data = retry.data;
  }
  return data || null;
}

export async function claimGiftLinkCloud(code) {
  const client = await initSupabase();
  if (!client) return { ok: false, error: "offline" };
  const { data, error } = await client.rpc("claim_gift_link", {
    p_code: String(code || "").trim()
  });
  if (!error && data && typeof data === "object") {
    return data;
  }
  const msg = String(error?.message || "");
  if (/claim_gift_link|gift_links/i.test(msg) || error?.code === "PGRST202" || error?.code === "42P01") {
    return { ok: false, error: "schema_missing" };
  }
  throw error;
}

export async function revokeGiftLinkCloud(linkId) {
  const client = await initSupabase();
  if (!client || !linkId) return false;
  const { error } = await client
    .from("gift_links")
    .update({ is_active: false })
    .eq("id", linkId);
  return !error;
}


// ============================================================
// v3.9: TELEGRAM GIFT AUTO-POST HELPERS
// ============================================================
export async function getAccessToken() {
  const client = await initSupabase();
  if (!client) return "";
  try {
    const { data } = await client.auth.getSession();
    return data?.session?.access_token || "";
  } catch {
    return "";
  }
}

export async function markGiftLinkTelegramPostedCloud(linkId, { messageId = null, channelId = null } = {}) {
  const client = await initSupabase();
  if (!client || !linkId) return false;
  const patch = { telegram_posted: true };
  if (messageId) patch.telegram_message_id = Number(messageId);
  if (channelId) patch.telegram_channel_id = String(channelId);
  const { error } = await client.from("gift_links").update(patch).eq("id", linkId);
  if (error && /telegram_message_id|telegram_channel_id/i.test(error.message || "")) {
    const retry = await client.from("gift_links").update({ telegram_posted: true }).eq("id", linkId);
    return !retry.error;
  }
  return !error;
}

export async function markGiftLinkTelegramClosedCloud(linkId) {
  const client = await initSupabase();
  if (!client || !linkId) return false;
  const { error } = await client.from("gift_links").update({ telegram_closed: true }).eq("id", linkId);
  return !error;
}


// ============================================================
// v3.10: GLOBAL PROMOTIONS & DISCOUNTS CONFIG (__promo_config__)
// ============================================================
export async function fetchPromotionsCloud() {
  const client = await initSupabase();
  if (!client) return null;
  try {
    const { data, error } = await client
      .from("custom_cards")
      .select("payload, updated_at")
      .eq("id", "__promo_config__")
      .single();
    if (error || !data?.payload) return null;
    return data.payload;
  } catch {
    return null;
  }
}

export async function savePromotionsCloud(promosPayload) {
  const client = await initSupabase();
  if (!client) throw new Error("Database not connected");
  const { data, error } = await client
    .from("custom_cards")
    .upsert({
      id: "__promo_config__",
      payload: promosPayload,
      updated_at: new Date().toISOString()
    })
    .select()
    .single();
  if (error) throw error;

  const ch = client.channel("ub_promo_config", {
    config: { broadcast: { self: false, ack: false } }
  });
  await new Promise((resolve) => {
    let done = false;
    const finish = () => { if (!done) { done = true; clearTimeout(g); resolve(); } };
    const g = setTimeout(finish, 1800);
    ch.subscribe(async (status) => {
      if (status === "SUBSCRIBED") {
        try { await ch.send({ type: "broadcast", event: "promo_cfg", payload: promosPayload }); } catch {}
        finish();
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
        finish();
      }
    });
  });
  try { await ch.unsubscribe(); } catch {}
  return data?.payload || promosPayload;
}

export async function subscribeToPromotions(onUpdate) {
  const client = await initSupabase();
  if (!client) return () => {};
  const ch = client.channel("ub_promo_config", {
    config: { broadcast: { self: false } }
  });
  ch.on("broadcast", { event: "promo_cfg" }, (msg) => {
    if (msg?.payload) onUpdate?.(msg.payload);
  });
  ch.subscribe();
  return async () => {
    try { await ch.unsubscribe(); } catch {}
  };
}


// ============================================================
// v3.12: THE UNITED NON STOP HITS — GLOBAL CONFIG & REALTIME SYNC ROOM
// ============================================================
export async function fetchNonStopConfigCloud() {
  const client = await initSupabase();
  if (!client) return null;
  try {
    const { data, error } = await client
      .from("custom_cards")
      .select("payload, updated_at")
      .eq("id", "__nonstop_config__")
      .single();
    if (error || !data?.payload) return null;
    return data.payload;
  } catch {
    return null;
  }
}

export async function saveNonStopConfigCloud(cfgPayload) {
  const client = await initSupabase();
  if (!client) throw new Error("Database not connected");
  const { data, error } = await client
    .from("custom_cards")
    .upsert({
      id: "__nonstop_config__",
      payload: cfgPayload,
      updated_at: new Date().toISOString()
    })
    .select()
    .single();
  if (error) throw error;
  return data?.payload || cfgPayload;
}

export async function joinNonStopBroadcastRoom({
  clientId,
  isAdmin = false,
  username = "Guest",
  onSyncState = null,
  onConfigUpdate = null,
  onWhoRequest = null,
  onViewersChange = null
} = {}) {
  const client = await initSupabase();
  if (!client) return null;

  const joinedAt = Date.now();
  const ch = client.channel("ub_nonstop_live", {
    config: {
      presence: { key: clientId },
      broadcast: { self: false, ack: false }
    }
  });

  const emitPresence = () => {
    try {
      const stateMap = ch.presenceState() || {};
      const peers = [];
      for (const [k, list] of Object.entries(stateMap)) {
        const meta = Array.isArray(list) && list.length ? list[0] : {};
        peers.push({
          clientId: meta.clientId || k,
          isAdmin: Boolean(meta.isAdmin),
          username: meta.username || "Guest",
          joinedAt: Number(meta.joinedAt) || Date.now()
        });
      }
      // Deterministic Sync Beacon election: earliest connected admin, else earliest connected viewer
      peers.sort((a, b) => {
        if (a.isAdmin !== b.isAdmin) return a.isAdmin ? -1 : 1;
        if (a.joinedAt !== b.joinedAt) return a.joinedAt - b.joinedAt;
        return String(a.clientId).localeCompare(String(b.clientId));
      });
      const leaderId = peers.length ? peers[0].clientId : clientId;
      onViewersChange?.(Math.max(1, peers.length), leaderId, peers);
    } catch {}
  };

  ch.on("presence", { event: "sync" }, emitPresence);
  ch.on("presence", { event: "join" }, emitPresence);
  ch.on("presence", { event: "leave" }, emitPresence);

  ch.on("broadcast", { event: "nsh_sync" }, (msg) => {
    if (msg?.payload) onSyncState?.(msg.payload);
  });
  ch.on("broadcast", { event: "nsh_cfg" }, (msg) => {
    if (msg?.payload) onConfigUpdate?.(msg.payload);
  });
  ch.on("broadcast", { event: "nsh_who" }, (msg) => {
    onWhoRequest?.(msg?.payload || {});
  });

  await new Promise((resolve) => {
    let done = false;
    const finish = () => { if (!done) { done = true; clearTimeout(guard); resolve(); } };
    const guard = setTimeout(finish, 3000);
    ch.subscribe(async (status) => {
      if (status === "SUBSCRIBED") {
        try {
          await ch.track({ clientId, isAdmin: Boolean(isAdmin), username, joinedAt });
        } catch {}
        emitPresence();
        finish();
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
        finish();
      }
    });
  });

  return {
    sendSync: async (payload) => {
      try { await ch.send({ type: "broadcast", event: "nsh_sync", payload }); } catch {}
    },
    sendConfig: async (payload) => {
      try { await ch.send({ type: "broadcast", event: "nsh_cfg", payload }); } catch {}
    },
    sendWho: async (payload = {}) => {
      try { await ch.send({ type: "broadcast", event: "nsh_who", payload: { clientId, ...payload } }); } catch {}
    },
    leave: async () => {
      try { await ch.untrack(); } catch {}
      try { await ch.unsubscribe(); } catch {}
    }
  };
}
