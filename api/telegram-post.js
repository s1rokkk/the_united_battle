// ============================================================
// UNITED BATTLE v3.9 — TELEGRAM GIFT AUTO-POST API ENDPOINT
// Works on Vercel Serverless (/api/telegram-post) & Node server.mjs
//
// Recommended Vercel Environment Variables:
//   TELEGRAM_BOT_TOKEN   = 123456789:AAH... (from @BotFather)
//   TELEGRAM_CHANNEL_ID  = @your_channel_or_-1001234567890
//   SUPABASE_URL         = https://your-project.supabase.co (optional, has default)
//   SUPABASE_ANON_KEY    = sb_publishable_... (optional, has default)
// ============================================================

const DEFAULT_SUPABASE_URL = "https://ughmwnakotclyieqdxhp.supabase.co";
const DEFAULT_SUPABASE_ANON_KEY = "sb_publishable_mhMIPaRUkEdFxwm5SMNpjA_km4unG5f";

function parseJsonBody(req) {
  return new Promise((resolve) => {
    if (req.body && typeof req.body === "object") return resolve(req.body);
    if (typeof req.body === "string") {
      try { return resolve(JSON.parse(req.body)); } catch { return resolve({}); }
    }
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 8 * 1024 * 1024) raw = raw.slice(0, 8 * 1024 * 1024);
    });
    req.on("end", () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve({}); }
    });
    req.on("error", () => resolve({}));
  });
}

async function verifySupabaseAdmin(authHeader) {
  const m = String(authHeader || "").match(/^Bearer\s+(.+)$/i);
  if (!m) return { isAdmin: false, reason: "missing_token" };
  const jwt = m[1].trim();
  const sbUrl = (process.env.SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/+$/, "");
  const sbKey = (process.env.SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY).trim();

  try {
    const uRes = await fetch(`${sbUrl}/auth/v1/user`, {
      headers: {
        apikey: sbKey,
        Authorization: `Bearer ${jwt}`
      }
    });
    if (!uRes.ok) return { isAdmin: false, reason: "invalid_session" };
    const user = await uRes.json();
    if (!user?.id) return { isAdmin: false, reason: "no_user" };

    const pRes = await fetch(
      `${sbUrl}/rest/v1/profiles?id=eq.${encodeURIComponent(user.id)}&select=username,is_admin`,
      {
        headers: {
          apikey: sbKey,
          Authorization: `Bearer ${jwt}`
        }
      }
    );
    if (!pRes.ok) return { isAdmin: false, reason: "profile_check_failed" };
    const rows = await pRes.json();
    const prof = Array.isArray(rows) ? rows[0] : null;
    const uname = String(prof?.username || user?.user_metadata?.username || "").toLowerCase();
    const isAdmin = Boolean(prof?.is_admin || uname === "s1rok_k");
    return { isAdmin, username: prof?.username || uname, userId: user.id };
  } catch (err) {
    return { isAdmin: false, reason: err?.message || "auth_error" };
  }
}

function buildReplyMarkup(buttonText, buttonUrl) {
  const url = String(buttonUrl || "").trim();
  const text = String(buttonText || "🎁 Активировать приз").trim();
  // Telegram rejects localhost / non-http(s) URLs in inline keyboard buttons
  if (!/^https?:\/\/[^/\s]+\.[^/\s]+/i.test(url)) return undefined;
  return {
    inline_keyboard: [[{ text, url }]]
  };
}

function decodeDataUrlToPngBytes(dataUrl) {
  const str = String(dataUrl || "");
  const idx = str.indexOf("base64,");
  if (idx === -1) return null;
  const b64 = str.slice(idx + 7);
  return Buffer.from(b64, "base64");
}


const PACK_NAMES_RU = {
  free: "Бесплатный пак",
  rare: "Редкий пак",
  super_rare: "Сверхредкий пак",
  epic: "Эпический пак",
  mythic: "Мифический пак",
  legendary: "Легендарный пак",
  elite: "Элитный пак",
  ultra: "Ультра пак (10 карт)",
  new_year: "Новогодний пак"
};

const RARITY_NAMES_RU = {
  common: "Обычная",
  rare: "Редкая",
  super_rare: "Сверхредкая",
  epic: "Эпическая",
  mythic: "Мифическая",
  legendary: "Легендарная",
  ultra_legendary: "Сверхлегендарная (>100)",
  ultra: "ULTRA (115–125)"
};

function escHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function describeGiftPrizeServer(link) {
  if (!link) return "Подарок";
  const amt = Number(link.prize_amount || 1);
  if (link.prize_kind === "pack") {
    const nm = PACK_NAMES_RU[link.prize_type] || link.prize_type;
    return `${nm}${amt > 1 ? ` ×${amt}` : ""}`;
  }
  if (link.prize_kind === "currency") {
    const sym = String(link.prize_type || "uc").toUpperCase();
    const fmt = sym === "UD" ? Number(amt.toFixed(2)) : Math.floor(amt).toLocaleString("ru-RU");
    return `+${fmt} ${sym}`;
  }
  if (link.prize_kind === "card") {
    if (String(link.prize_type).startsWith("random:")) {
      const rar = String(link.prize_type).slice(7);
      return `Случайная карта (${RARITY_NAMES_RU[rar] || rar})`;
    }
    return `Карточка #${link.prize_type}`;
  }
  return "Подарок";
}

function formatLeftServer(expiresIso) {
  const ms = Date.parse(expiresIso || "") - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return "Истекла";
  const mins = Math.ceil(ms / 60000);
  if (mins < 60) return `${mins} мин`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  if (hrs < 48) return rem ? `${hrs}ч ${rem}м` : `${hrs}ч`;
  return `${Math.floor(hrs / 24)}д ${hrs % 24}ч`;
}

function buildLiveSyncCaption(link, claims, shareUrl) {
  const prizeTxt = describeGiftPrizeServer(link);
  const names = (Array.isArray(claims) ? claims : [])
    .map(c => (typeof c === "string" ? c : c?.username))
    .filter(Boolean);
  const dedup = [...new Set(names)];
  const claimersLine = dedup.length
    ? `🏅 <b>Забрали (${dedup.length}):</b> ${dedup.slice(0, 18).map(escHtml).join(", ")}${dedup.length > 18 ? ` и ещё ${dedup.length - 18}` : ""}`
    : "";

  const claimedCount = Math.max(Number(link.claimed_count || 0), dedup.length);
  const maxClaims = Math.max(1, Number(link.max_claims || 1));
  const expired = Date.parse(link.expires_at || "") <= Date.now();
  const maxed = claimedCount >= maxClaims;
  const revoked = link.is_active === false;
  const isClosed = revoked || expired || maxed;

  if (isClosed) {
    const reason = revoked ? "Отключена администратором" : maxed ? "Все призы разобрали!" : "Время действия истекло";
    const caption = [
      `🔒 <b>РАЗДАЧА ЗАВЕРШЕНА • THE UNITED BATTLE</b>`,
      link.label ? `📌 <i>${escHtml(link.label)}</i>` : "",
      ``,
      `🏆 <b>Приз:</b> ${escHtml(prizeTxt)}`,
      `👥 <b>Активаций:</b> ${claimedCount} / ${maxClaims}`,
      claimersLine,
      `📌 <b>Статус:</b> ${escHtml(reason)}`,
      `🔑 <b>Код:</b> <code>${escHtml(link.code)}</code>`
    ].filter(Boolean).join("\n");
    return { caption, isClosed: true, prizeTxt };
  }

  const caption = [
    `🎁 <b>РАЗДАЧА ПРИЗОВ • THE UNITED BATTLE</b>`,
    link.label ? `📌 <i>${escHtml(link.label)}</i>` : "",
    ``,
    `🏆 <b>Приз:</b> ${escHtml(prizeTxt)}`,
    `👥 <b>Активаций:</b> ${claimedCount} / ${maxClaims}`,
    claimersLine,
    `⏱ <b>Действует:</b> ${escHtml(formatLeftServer(link.expires_at))}`,
    `🔑 <b>Код:</b> <code>${escHtml(link.code)}</code>`,
    ``,
    `👉 Нажми кнопку ниже, отсканируй QR-код или перейди по ссылке:`,
    `<a href="${escHtml(shareUrl)}">${escHtml(shareUrl)}</a>`
  ].filter(Boolean).join("\n");
  return { caption, isClosed: false, prizeTxt };
}

async function tgApiJson(token, method, payload) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  return await res.json();
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    return res.end();
  }

  const sendJson = (code, obj) => {
    res.statusCode = code;
    res.end(JSON.stringify(obj));
  };

  if (req.method === "GET") {
    return sendJson(200, {
      ok: true,
      envBotConfigured: Boolean(process.env.TELEGRAM_BOT_TOKEN),
      envChannelConfigured: Boolean(process.env.TELEGRAM_CHANNEL_ID),
      envChannelPreview: process.env.TELEGRAM_CHANNEL_ID
        ? String(process.env.TELEGRAM_CHANNEL_ID).startsWith("@")
          ? process.env.TELEGRAM_CHANNEL_ID
          : `ID …${String(process.env.TELEGRAM_CHANNEL_ID).slice(-5)}`
        : ""
    });
  }

  if (req.method !== "POST") {
    return sendJson(405, { ok: false, error: "Method not allowed" });
  }

  const body = await parseJsonBody(req);
  const action = String(body.action || "publish").trim();

  if (action === "status") {
    return sendJson(200, {
      ok: true,
      envBotConfigured: Boolean(process.env.TELEGRAM_BOT_TOKEN),
      envChannelConfigured: Boolean(process.env.TELEGRAM_CHANNEL_ID),
      envChannelPreview: process.env.TELEGRAM_CHANNEL_ID
        ? String(process.env.TELEGRAM_CHANNEL_ID).startsWith("@")
          ? process.env.TELEGRAM_CHANNEL_ID
          : `ID …${String(process.env.TELEGRAM_CHANNEL_ID).slice(-5)}`
        : ""
    });
  }

  const envToken = (process.env.TELEGRAM_BOT_TOKEN || "").trim();
  const envChannel = (process.env.TELEGRAM_CHANNEL_ID || "").trim();
  const customToken = String(body.botToken || "").trim();
  const token = customToken || envToken;
  const channelId = String(body.channelId || "").trim() || envChannel;

  // Special real-time action: sync_gift_claim (updates Telegram post live when ANY player claims a gift!)
  if (action === "sync_gift_claim") {
    const code = String(body.code || "").trim();
    if (!code) return sendJson(400, { ok: false, error: "code is required" });
    if (!token) return sendJson(200, { ok: false, skipped: "no_bot_token" });

    const sbUrl = (process.env.SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/+$/, "");
    const sbService = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
    const sbKey = sbService || (process.env.SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY).trim();
    const authHdr = sbService ? `Bearer ${sbService}` : (req.headers["authorization"] || `Bearer ${sbKey}`);

    try {
      const lRes = await fetch(
        `${sbUrl}/rest/v1/gift_links?code=ilike.${encodeURIComponent(code)}&select=*&limit=1`,
        { headers: { apikey: sbKey, Authorization: authHdr } }
      );
      const lRows = lRes.ok ? await lRes.json() : [];
      const link = Array.isArray(lRows) ? lRows[0] : null;
      if (!link || !link.telegram_posted || !link.telegram_message_id) {
        return sendJson(200, { ok: true, skipped: "not_posted_to_telegram" });
      }

      const cRes = await fetch(
        `${sbUrl}/rest/v1/gift_link_claims?link_id=eq.${encodeURIComponent(link.id)}&select=username,claimed_at&order=claimed_at.asc&limit=50`,
        { headers: { apikey: sbKey, Authorization: authHdr } }
      );
      const claims = cRes.ok ? await cRes.json() : [];

      const siteOrigin = String(body.siteUrl || process.env.SITE_URL || "https://theunitedbattle.vercel.app").replace(/\/+$/, "");
      const shareUrl = `${siteOrigin}/?gift=${encodeURIComponent(link.code)}`;
      const { caption, isClosed, prizeTxt } = buildLiveSyncCaption(link, claims, shareUrl);
      const targetChat = String(link.telegram_channel_id || channelId || "").trim();
      if (!targetChat) return sendJson(200, { ok: false, skipped: "no_channel" });

      const replyMarkup = isClosed
        ? { inline_keyboard: [] }
        : (buildReplyMarkup(`🎁 Забрать: ${prizeTxt}`.slice(0, 42), shareUrl) || { inline_keyboard: [] });

      let tgData = await tgApiJson(token, "editMessageCaption", {
        chat_id: targetChat,
        message_id: Number(link.telegram_message_id),
        caption: caption.slice(0, 1020),
        parse_mode: "HTML",
        reply_markup: replyMarkup
      });
      if (!tgData?.ok && !/message is not modified/i.test(String(tgData?.description || ""))) {
        tgData = await tgApiJson(token, "editMessageText", {
          chat_id: targetChat,
          message_id: Number(link.telegram_message_id),
          text: caption.slice(0, 4000),
          parse_mode: "HTML",
          disable_web_page_preview: true,
          reply_markup: replyMarkup
        });
      }

      if (isClosed && sbService) {
        fetch(`${sbUrl}/rest/v1/gift_links?id=eq.${encodeURIComponent(link.id)}`, {
          method: "PATCH",
          headers: { apikey: sbService, Authorization: `Bearer ${sbService}`, "Content-Type": "application/json" },
          body: JSON.stringify({ telegram_closed: true })
        }).catch(() => {});
      }

      return sendJson(200, {
        ok: true,
        updated: Boolean(tgData?.ok),
        isClosed,
        claimersCount: Array.isArray(claims) ? claims.length : 0
      });
    } catch (err) {
      return sendJson(200, { ok: false, error: err?.message || "sync_failed" });
    }
  }

  // If using the server-stored TELEGRAM_BOT_TOKEN, strictly enforce Supabase admin JWT!
  if (!customToken && envToken) {
    const auth = await verifySupabaseAdmin(req.headers["authorization"]);
    if (!auth.isAdmin) {
      return sendJson(403, {
        ok: false,
        error: "Доступ запрещён: публикация через серверного бота доступна только администраторам."
      });
    }
  }

  if (!token) {
    return sendJson(400, {
      ok: false,
      error: "Не указан токен Telegram-бота. Задайте TELEGRAM_BOT_TOKEN в Vercel или введите токен в настройках."
    });
  }
  if (!channelId) {
    return sendJson(400, {
      ok: false,
      error: "Не указан ID или @username Telegram-канала (TELEGRAM_CHANNEL_ID)."
    });
  }

  try {
    if (action === "test") {
      const me = await tgApiJson(token, "getMe", {});
      if (!me?.ok) {
        return sendJson(400, { ok: false, error: me?.description || "Неверный токен бота." });
      }
      const chat = await tgApiJson(token, "getChat", { chat_id: channelId });
      if (!chat?.ok) {
        return sendJson(400, {
          ok: false,
          error: `Бот @${me.result.username} найден, но нет доступа к каналу (${chat?.description || "добавьте бота в админы канала"}).`
        });
      }
      return sendJson(200, {
        ok: true,
        botUsername: me.result.username,
        chatTitle: chat.result.title || chat.result.username || channelId,
        chatId: chat.result.id
      });
    }

    if (action === "update_status") {
      const messageId = Number(body.messageId || 0);
      const caption = String(body.caption || "").trim();
      const hasPhoto = body.hasPhoto !== false;
      if (!messageId) {
        return sendJson(400, { ok: false, error: "messageId is required" });
      }
      const method = hasPhoto ? "editMessageCaption" : "editMessageText";
      const payload = hasPhoto
        ? { chat_id: channelId, message_id: messageId, caption, parse_mode: "HTML", reply_markup: { inline_keyboard: [] } }
        : { chat_id: channelId, message_id: messageId, text: caption, parse_mode: "HTML", disable_web_page_preview: true, reply_markup: { inline_keyboard: [] } };
      let data = await tgApiJson(token, method, payload);
      if (!data?.ok && hasPhoto) {
        // Fallback if original message was text-only
        data = await tgApiJson(token, "editMessageText", {
          chat_id: channelId,
          message_id: messageId,
          text: caption,
          parse_mode: "HTML",
          disable_web_page_preview: true,
          reply_markup: { inline_keyboard: [] }
        });
      }
      if (!data?.ok) {
        return sendJson(400, { ok: false, error: data?.description || "Не удалось обновить пост в Telegram." });
      }
      return sendJson(200, { ok: true, messageId });
    }

    // Default action: "publish"
    const caption = String(body.caption || "").trim();
    const replyMarkup = body.includeButton !== false ? buildReplyMarkup(body.buttonText, body.buttonUrl) : undefined;
    const pngBuf = body.photoBase64 ? decodeDataUrlToPngBytes(body.photoBase64) : null;
    const silent = Boolean(body.silent);

    let tgRes;
    if (pngBuf && pngBuf.length > 100) {
      const form = new FormData();
      form.append("chat_id", channelId);
      form.append("photo", new Blob([pngBuf], { type: "image/png" }), "united-battle-gift-qr.png");
      if (caption) form.append("caption", caption.slice(0, 1020));
      form.append("parse_mode", "HTML");
      if (silent) form.append("disable_notification", "true");
      if (replyMarkup) form.append("reply_markup", JSON.stringify(replyMarkup));

      const r = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
        method: "POST",
        body: form
      });
      tgRes = await r.json();
    } else {
      const payload = {
        chat_id: channelId,
        text: caption || "🎁 Подарок в The United Battle!",
        parse_mode: "HTML",
        disable_web_page_preview: false
      };
      if (silent) payload.disable_notification = true;
      if (replyMarkup) payload.reply_markup = replyMarkup;
      tgRes = await tgApiJson(token, "sendMessage", payload);
    }

    if (!tgRes?.ok) {
      return sendJson(400, {
        ok: false,
        error: tgRes?.description || "Ошибка публикации в Telegram API."
      });
    }

    return sendJson(200, {
      ok: true,
      messageId: tgRes.result?.message_id || null,
      chatId: tgRes.result?.chat?.id || channelId,
      chatTitle: tgRes.result?.chat?.title || channelId,
      hasPhoto: Boolean(pngBuf && pngBuf.length > 100)
    });
  } catch (err) {
    return sendJson(500, { ok: false, error: err?.message || "Telegram API error" });
  }
}
