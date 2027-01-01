/**
 * The United Battle v3.9 — Автоматический Telegram-бот для публикации актуальных Gift-ссылок
 * Нулевые внешние зависимости (Node.js 18+ built-in fetch, FormData, zlib).
 *
 * Что делает бот:
 *  1. Следит за таблицей public.gift_links в Supabase.
 *  2. Находит все АКТУАЛЬНЫЕ подарки (is_active = true, expires_at > now(), claimed_count < max_claims),
 *     которые ещё не были опубликованы в Telegram (telegram_posted = false).
 *  3. Генерирует QR-код PNG прямо в памяти (ISO/IEC 18004) и публикует пост в Telegram-канал
 *     с фото QR-кода, описанием приза, таймером, лимитом мест и inline-кнопкой «🎁 Забрать приз».
 *  4. Помечает gift_links.telegram_posted = true и сохраняет telegram_message_id.
 *  5. Автоматически редактирует опубликованные посты, когда раздача закончилась
 *     (истёк таймер, разобрали все места или админ отключил ссылку) -> «🔒 РАЗДАЧА ЗАВЕРШЕНА».
 *
 * Переменные окружения (.env или Vercel / Railway / GitHub Actions):
 *   TELEGRAM_BOT_TOKEN        — токен бота от @BotFather
 *   TELEGRAM_CHANNEL_ID       — @username канала или числовой ID (-100xxxxxxxxxx)
 *   SUPABASE_URL              — URL проекта Supabase
 *   SUPABASE_SERVICE_ROLE_KEY — Service Role Key из Supabase -> Settings -> API
 *   SITE_URL                  — https://ваш-сайт.vercel.app
 *   POLL_INTERVAL_MS          — интервал проверки в мс (по умолчанию 15000 = 15 сек)
 *
 * Запуск:
 *   node scripts/telegram-gift-bot.mjs          # постоянный режим (бот работает 24/7)
 *   node scripts/telegram-gift-bot.mjs --once   # один проход (удобно для cron / GitHub Actions)
 */

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { generateQrMatrix } from "../js/qrcode.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

// Optional .env loader (supports server/.env and root .env)
for (const envFile of [path.join(ROOT, ".env"), path.join(ROOT, "server", ".env")]) {
  if (fs.existsSync(envFile)) {
    for (const line of fs.readFileSync(envFile, "utf-8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) {
        process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, "");
      }
    }
  }
}

const TG_TOKEN = (process.env.TELEGRAM_BOT_TOKEN || "").trim();
const TG_CHANNEL = (process.env.TELEGRAM_CHANNEL_ID || "").trim();
const SB_URL = (process.env.SUPABASE_URL || "https://ughmwnakotclyieqdxhp.supabase.co").replace(/\/+$/, "");
const SB_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || "").trim();
const SITE_URL = (process.env.SITE_URL || "https://theunitedbattle.vercel.app").replace(/\/+$/, "");
const POLL_MS = Math.max(5000, Number(process.env.POLL_INTERVAL_MS || 15000));
const ONCE_MODE = process.argv.includes("--once");

const PACK_NAMES = {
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

const RARITY_NAMES = {
  common: "Обычная",
  rare: "Редкая",
  super_rare: "Сверхредкая",
  epic: "Эпическая",
  mythic: "Мифическая",
  legendary: "Легендарная",
  ultra_legendary: "Сверхлегендарная (>100)",
  ultra: "ULTRA (115–125)"
};

let CARDS_MAP = new Map();
try {
  const cards = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "cards.json"), "utf-8"));
  cards.forEach((c) => CARDS_MAP.set(c.id, c));
} catch {}

// ---------- Zero-dependency Pure-JS Monochrome PNG Encoder for QR Codes ----------
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function buildQrPngBuffer(urlText, targetPx = 560) {
  const grid = generateQrMatrix(urlText);
  const n = grid.length;
  const quiet = 4;
  const totalMods = n + quiet * 2;
  const scale = Math.max(6, Math.floor(targetPx / totalMods));
  const qrPx = totalMods * scale;
  const pad = 44; // sleek dark monochrome frame around white QR
  const W = qrPx + pad * 2;
  const H = qrPx + pad * 2;

  const stride = W * 3 + 1;
  const raw = Buffer.alloc(stride * H);

  for (let y = 0; y < H; y++) {
    const rowOff = y * stride;
    raw[rowOff] = 0; // filter None
    for (let x = 0; x < W; x++) {
      let r = 8, g = 8, b = 10; // #08080a obsidian frame
      if (x === 12 || x === W - 13 || y === 12 || y === H - 13) {
        if (x >= 12 && x <= W - 13 && y >= 12 && y <= H - 13) {
          r = 72; g = 72; b = 80; // hairline border
        }
      }
      if (x >= pad && x < pad + qrPx && y >= pad && y < pad + qrPx) {
        const mx = Math.floor((x - pad) / scale) - quiet;
        const my = Math.floor((y - pad) / scale) - quiet;
        const isDark = mx >= 0 && my >= 0 && mx < n && my < n && grid[my][mx] === 1;
        if (isDark) {
          r = 8; g = 8; b = 10;
        } else {
          r = 255; g = 255; b = 255;
        }
      }
      const p = rowOff + 1 + x * 3;
      raw[p] = r;
      raw[p + 1] = g;
      raw[p + 2] = b;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const idat = zlib.deflateSync(raw, { level: 6 });

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0))
  ]);
}

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function describePrize(link) {
  const amt = Number(link.prize_amount || 1);
  if (link.prize_kind === "pack") {
    const name = PACK_NAMES[link.prize_type] || link.prize_type;
    return `${name}${amt > 1 ? ` ×${amt}` : ""}`;
  }
  if (link.prize_kind === "currency") {
    const sym = String(link.prize_type || "uc").toUpperCase();
    const fmt = sym === "UD" ? Number(amt.toFixed(2)) : Math.floor(amt).toLocaleString("ru-RU");
    return `+${fmt} ${sym}`;
  }
  if (link.prize_kind === "card") {
    if (String(link.prize_type).startsWith("random:")) {
      const rar = String(link.prize_type).slice(7);
      return `Случайная карта (${RARITY_NAMES[rar] || rar})`;
    }
    const card = CARDS_MAP.get(link.prize_type);
    return card ? `${card.artist} — ${card.song} (${card.country})` : `Карточка #${link.prize_type}`;
  }
  return "Подарок";
}

function formatDurationLeft(expiresIso) {
  const ms = Date.parse(expiresIso || "") - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return "Истекла";
  const mins = Math.ceil(ms / 60000);
  if (mins < 60) return `${mins} мин`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  if (hrs < 48) return rem ? `${hrs}ч ${rem}м` : `${hrs}ч`;
  return `${Math.floor(hrs / 24)}д ${hrs % 24}ч`;
}

function buildActiveCaption(link, url, claims = []) {
  const prizeTxt = describePrize(link);
  const claimersLine = formatClaimersLine(claims);
  const claimedCount = Math.max(Number(link.claimed_count || 0), Array.isArray(claims) ? claims.length : 0);
  const lines = [
    `🎁 <b>РАЗДАЧА ПРИЗОВ • THE UNITED BATTLE</b>`,
    link.label ? `📌 <i>${escapeHtml(link.label)}</i>` : "",
    ``,
    `🏆 <b>Приз:</b> ${escapeHtml(prizeTxt)}`,
    `👥 <b>Активаций:</b> ${claimedCount} / ${link.max_claims}`,
    claimersLine,
    `⏱ <b>Действует:</b> ${formatDurationLeft(link.expires_at)}`,
    `🔑 <b>Код:</b> <code>${escapeHtml(link.code)}</code>`,
    ``,
    `👉 Активируй по кнопке ниже, отсканируй QR-код или перейди по ссылке:`,
    `<a href="${escapeHtml(url)}">${escapeHtml(url)}</a>`
  ].filter((x) => x !== "");
  return lines.join("\n");
}

const LIVE_CLAIMS_SEEN = new Map();

async function updateActiveTelegramPost(link, claims) {
  const chatId = link.telegram_channel_id || TG_CHANNEL;
  const msgId = Number(link.telegram_message_id || 0);
  if (!chatId || !msgId) return;
  const shareUrl = `${SITE_URL}/?gift=${encodeURIComponent(link.code)}`;
  const caption = buildActiveCaption(link, shareUrl, claims);
  const payload = {
    chat_id: chatId,
    message_id: msgId,
    caption: caption.slice(0, 1020),
    parse_mode: "HTML"
  };
  if (/^https?:\/\/[^/\s]+\.[^/\s]+/i.test(shareUrl)) {
    payload.reply_markup = {
      inline_keyboard: [[{ text: "🎁 Активировать приз", url: shareUrl }]]
    };
  }
  await fetch(`https://api.telegram.org/bot${TG_TOKEN}/editMessageCaption`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  }).catch(() => {});
}

function formatClaimersLine(claims) {
  const names = (Array.isArray(claims) ? claims : [])
    .map((c) => (typeof c === "string" ? c : c?.username))
    .filter(Boolean);
  if (!names.length) return "";
  const shown = names.slice(0, 12).map((n) => escapeHtml(n)).join(", ");
  const extra = names.length > 12 ? ` и ещё ${names.length - 12}` : "";
  return `🏅 <b>Забрали:</b> ${shown}${extra}`;
}

function buildClosedCaption(link, reason, claims = []) {
  const prizeTxt = describePrize(link);
  const claimersLine = formatClaimersLine(claims);
  return [
    `🔒 <b>РАЗДАЧА ЗАВЕРШЕНА • THE UNITED BATTLE</b>`,
    link.label ? `📌 <i>${escapeHtml(link.label)}</i>` : "",
    ``,
    `🏆 <b>Приз:</b> ${escapeHtml(prizeTxt)}`,
    `👥 <b>Активаций:</b> ${link.claimed_count || 0} / ${link.max_claims}`,
    claimersLine,
    `📌 <b>Статус:</b> ${escapeHtml(reason)}`,
    `🔑 <b>Код:</b> <code>${escapeHtml(link.code)}</code>`
  ].filter(Boolean).join("\n");
}

async function fetchClaimsForLink(linkId) {
  try {
    const rows = await sbFetch(
      `gift_link_claims?link_id=eq.${encodeURIComponent(linkId)}&select=username,claimed_at&order=claimed_at.asc&limit=30`
    );
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

async function sbFetch(pathAndQuery, options = {}) {
  const res = await fetch(`${SB_URL}/rest/v1/${pathAndQuery}`, {
    ...options,
    headers: {
      apikey: SB_KEY,
      Authorization: `Bearer ${SB_KEY}`,
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new Error(`Supabase ${res.status}: ${txt}`);
  }
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

async function publishGiftToTelegram(link) {
  const shareUrl = `${SITE_URL}/?gift=${encodeURIComponent(link.code)}`;
  const caption = buildActiveCaption(link, shareUrl);
  const pngBuf = buildQrPngBuffer(shareUrl, 560);

  const form = new FormData();
  form.append("chat_id", TG_CHANNEL);
  form.append("photo", new Blob([pngBuf], { type: "image/png" }), `UB-QR-${link.code}.png`);
  form.append("caption", caption.slice(0, 1020));
  form.append("parse_mode", "HTML");
  if (/^https?:\/\/[^/\s]+\.[^/\s]+/i.test(shareUrl)) {
    form.append("reply_markup", JSON.stringify({
      inline_keyboard: [[{ text: "🎁 Активировать приз", url: shareUrl }]]
    }));
  }

  const r = await fetch(`https://api.telegram.org/bot${TG_TOKEN}/sendPhoto`, {
    method: "POST",
    body: form
  });
  const data = await r.json();
  if (!data?.ok) {
    throw new Error(`Telegram sendPhoto error: ${data?.description || JSON.stringify(data)}`);
  }
  return data.result;
}

async function closeTelegramPost(link, reason) {
  const chatId = link.telegram_channel_id || TG_CHANNEL;
  const msgId = Number(link.telegram_message_id || 0);
  if (!chatId || !msgId) return;
  const claims = await fetchClaimsForLink(link.id);
  const caption = buildClosedCaption(link, reason, claims);
  const r = await fetch(`https://api.telegram.org/bot${TG_TOKEN}/editMessageCaption`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      message_id: msgId,
      caption: caption.slice(0, 1020),
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [] }
    })
  });
  const data = await r.json().catch(() => null);
  if (!data?.ok) {
    console.warn(`[TG] Не удалось отредактировать пост #${msgId}:`, data?.description || "unknown");
  }
}

async function runCycle() {
  const nowIso = new Date().toISOString();

  // 1) Find active, non-expired gifts not yet posted to Telegram
  const unposted = await sbFetch(
    `gift_links?telegram_posted=eq.false&is_active=eq.true&expires_at=gt.${encodeURIComponent(nowIso)}&order=created_at.asc&limit=10`
  );

  for (const link of (unposted || [])) {
    if (Number(link.claimed_count || 0) >= Number(link.max_claims || 1)) continue;
    try {
      const msg = await publishGiftToTelegram(link);
      const patch = {
        telegram_posted: true,
        telegram_message_id: msg?.message_id || null,
        telegram_channel_id: String(msg?.chat?.id || TG_CHANNEL)
      };
      try {
        await sbFetch(`gift_links?id=eq.${encodeURIComponent(link.id)}`, {
          method: "PATCH",
          body: JSON.stringify(patch)
        });
      } catch {
        // Fallback if v3.9 columns aren't migrated yet
        await sbFetch(`gift_links?id=eq.${encodeURIComponent(link.id)}`, {
          method: "PATCH",
          body: JSON.stringify({ telegram_posted: true })
        });
      }
      console.log(`✅ [POSTED] ${link.code} -> ${TG_CHANNEL} (msg #${msg?.message_id})`);
    } catch (err) {
      console.error(`❌ [FAILED] ${link.code}:`, err.message);
    }
  }

  // 2) Auto-update Telegram posts for gifts that expired, hit limit, or were revoked
  try {
    const postedOpen = await sbFetch(
      `gift_links?telegram_posted=eq.true&telegram_closed=eq.false&telegram_message_id=not.is.null&limit=25`
    );
    const nowMs = Date.now();
    for (const link of (postedOpen || [])) {
      const expired = Date.parse(link.expires_at) <= nowMs;
      const maxed = Number(link.claimed_count || 0) >= Number(link.max_claims || 1);
      const revoked = !link.is_active;
      if (!expired && !maxed && !revoked) {
        const curCnt = Number(link.claimed_count || 0);
        const prevCnt = LIVE_CLAIMS_SEEN.has(link.id) ? LIVE_CLAIMS_SEEN.get(link.id) : -1;
        if (curCnt > 0 && curCnt !== prevCnt) {
          const claims = await fetchClaimsForLink(link.id);
          await updateActiveTelegramPost(link, claims);
          LIVE_CLAIMS_SEEN.set(link.id, curCnt);
          console.log(`🔄 [LIVE UPDATE] ${link.code} -> ${curCnt}/${link.max_claims} (${claims.map(c => c.username).join(", ")})`);
        }
        continue;
      }

      const reason = revoked
        ? "Отключена администратором"
        : maxed
          ? "Все призы разобрали!"
          : "Время действия истекло";
      await closeTelegramPost(link, reason);
      await sbFetch(`gift_links?id=eq.${encodeURIComponent(link.id)}`, {
        method: "PATCH",
        body: JSON.stringify({ telegram_closed: true })
      });
      console.log(`🔒 [CLOSED] ${link.code} (${reason})`);
    }
  } catch {
    // Skip auto-close silently if telegram_closed column isn't added yet
  }
}

async function main() {
  if (!TG_TOKEN || !TG_CHANNEL) {
    console.error("Ошибка: задайте TELEGRAM_BOT_TOKEN и TELEGRAM_CHANNEL_ID в переменных окружения.");
    process.exit(1);
  }
  if (!SB_KEY) {
    console.error("Ошибка: задайте SUPABASE_SERVICE_ROLE_KEY в переменных окружения.");
    process.exit(1);
  }

  console.log(`🤖 United Battle Telegram Gift Bot запущен!`);
  console.log(`   Канал: ${TG_CHANNEL} | Сайт: ${SITE_URL} | Режим: ${ONCE_MODE ? "once" : `poll ${POLL_MS}ms`}`);

  await runCycle();
  if (ONCE_MODE) return;

  setInterval(() => {
    runCycle().catch((err) => console.error("[POLL ERROR]", err.message));
  }, POLL_MS);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
