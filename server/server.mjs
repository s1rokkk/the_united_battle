/**
 * UnitedBattle v5 — Портативный HTTP-сервер (без сторонних зависимостей, Node.js 18+)
 *
 * Поддерживает:
 *  - Запуск на любом домене или подпути (например BASE_PATH=/game)
 *  - Проксирование YouTube API с кешем на сервере (чтобы экономить квоту и не светить ключ)
 *  - Автоматический запуск sync-tusc.mjs при необходимости
 *
 * Запуск:
 *   PORT=3000 BASE_PATH=/ node server/server.mjs
 */

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import telegramPostHandler from "../api/telegram-post.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");

// Load server/.env if present (without external dotenv package)
const envPath = path.join(__dirname, ".env");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf-8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) {
      process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, "");
    }
  }
}

const PORT = Number(process.env.PORT || 3000);
const BASE_PATH = (process.env.BASE_PATH || "/").replace(/\/+$/, "") || "";
const YT_KEY = process.env.YOUTUBE_API_KEY || "";
const ytMemCache = new Map();

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".otf": "font/otf",
  ".woff2": "font/woff2",
  ".woff": "font/woff"
};

const server = http.createServer(async (req, res) => {
  try {
    const reqUrl = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    let pathname = reqUrl.pathname;

    // Strip configured BASE_PATH when hosted on a subpath (e.g. /unitedbattle)
    if (BASE_PATH && pathname.startsWith(BASE_PATH)) {
      pathname = pathname.slice(BASE_PATH.length) || "/";
    }

    // Security: never expose .env, .git, server/, or supabase/ over HTTP
    if (/^\/(\.|server\/|scripts\/|supabase\/)/i.test(pathname)) {
      res.writeHead(403);
      return res.end("Forbidden");
    }

    // Health check
    if (pathname === "/api/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ ok: true, youtube: Boolean(YT_KEY), basePath: BASE_PATH || "/" }));
    }

    // Server UTC clock endpoint for synchronized Non Stop Hits 24/7 broadcast (v3.12)
    if (pathname === "/api/time") {
      const nowMs = Date.now();
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0"
      });
      return res.end(JSON.stringify({ nowMs, iso: new Date(nowMs).toISOString() }));
    }

    // Telegram Gift Auto-Post Bot API endpoint (v3.9)
    if (pathname === "/api/telegram-post") {
      return await telegramPostHandler(req, res);
    }

    // Client IP endpoint (for IP tracking & anti-alt protection)
    if (pathname === "/api/ip") {
      const xff = req.headers["x-forwarded-for"];
      const rawIp =
        (typeof xff === "string" ? xff.split(",")[0].trim() : "") ||
        req.headers["x-real-ip"] ||
        req.socket?.remoteAddress ||
        "";
      const ip = String(rawIp).replace(/^::ffff:/, "").trim();
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store"
      });
      return res.end(JSON.stringify({ ip, userAgent: req.headers["user-agent"] || "" }));
    }

    // Server-side cached YouTube search proxy
    if (pathname === "/api/youtube") {
      if (!YT_KEY) { res.writeHead(503); return res.end("YouTube search not configured"); }
      const q = (reqUrl.searchParams.get("q") || "").trim();
      if (!q) {
        res.writeHead(400, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ error: "Missing q" }));
      }
      if (ytMemCache.has(q)) {
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ videoId: ytMemCache.get(q), cached: true }));
      }
      const ytUrl = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoCategoryId=10&maxResults=1&q=${encodeURIComponent(q)}&key=${YT_KEY}`;
      const r = await fetch(ytUrl);
      const data = await r.json();
      const videoId = data?.items?.[0]?.id?.videoId || null;
      if (videoId) ytMemCache.set(q, videoId);
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ videoId }));
    }

    // Serve static files (with SPA fallback for /ShopPage, /MyProfilePage, etc.)
    const relPath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
    let safePath = path.resolve(ROOT_DIR, relPath);
    if (!safePath.startsWith(ROOT_DIR + path.sep) || relPath.split("/").some(part => part.startsWith(".")) || !fs.existsSync(safePath) || fs.statSync(safePath).isDirectory()) {
      if (!path.extname(pathname)) {
        safePath = path.resolve(ROOT_DIR, "index.html");
      } else {
        res.writeHead(404);
        return res.end("Not Found");
      }
    }

    const ext = path.extname(safePath).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Cache-Control": [".json",".html",".js",".css"].includes(ext) ? "no-cache" : "public, max-age=3600"
    });
    fs.createReadStream(safePath).pipe(res);
  } catch (err) {
    res.writeHead(500);
    res.end("Internal Server Error");
  }
});

server.listen(PORT, () => {
  console.log(`🎵 UnitedBattle server running at http://localhost:${PORT}${BASE_PATH || "/"}`);
});
