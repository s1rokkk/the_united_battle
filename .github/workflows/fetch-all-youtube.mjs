/**
 * UnitedBattle v2.1.7 — Reliable All-213 YouTube Video Preloader
 * Заполняет youtubeId для всех 213 карточек в data/cards.json.
 *
 * Как работает:
 *  1. Обходит страницу согласия YouTube (CONSENT / SOCS cookies).
 *  2. Пробует несколько запросов: "<artist> - <song> official video", затем "<artist> - <song>".
 *  3. Если YouTube временно ограничивает IP дата-центра, автоматически переключается
 *     на зеркала Piped API и Invidious API (и на YouTube Data API v3, если задан YOUTUBE_API_KEY).
 *  4. Делает второй проход (retry) для всех ненайденных треков после паузы.
 *  5. Сохраняет data/cards.json каждые 20 карточек и в конце работы.
 *
 * Запуск локально: node scripts/fetch-all-youtube.mjs
 * Или через GitHub Actions: Actions -> Fetch All YouTube Videos -> Run workflow
 */

import fs from "node:fs";
import path from "node:path";

const CARDS_PATH = path.resolve("data/cards.json");
const cards = JSON.parse(fs.readFileSync(CARDS_PATH, "utf-8"));

const YT_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  "Accept-Language": "en-US,en;q=0.9",
  "Cookie": "CONSENT=YES+cb.20240101-01-p0.en+FX+999; SOCS=CAESHAgBEhJnd3NfMjAyNDAxMDEtMF9SQzEaAmVuIAEaBgiA_LyaBg"
};

const PIPED_MIRRORS = [
  "https://pipedapi.kavin.rocks",
  "https://pipedapi.adminforge.de",
  "https://pipedapi.leptons.xyz"
];

const INVIDIOUS_MIRRORS = [
  "https://inv.nadeko.net",
  "https://yewtu.be"
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchWithTimeout(url, options = {}, timeoutMs = 7000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
}

async function searchYouTubeHtml(query) {
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&hl=en&gl=US`;
  try {
    const res = await fetchWithTimeout(url, { headers: YT_HEADERS }, 8000);
    if (!res.ok) return "";
    const html = await res.text();
    // Ignore consent redirect pages
    if (html.includes("consent.youtube.com") && !html.includes("videoRenderer")) {
      return "";
    }
    const matches = [...html.matchAll(/"videoRenderer":\{"videoId":"([a-zA-Z0-9_-]{11})"/g)];
    if (matches.length > 0) return matches[0][1];
    const fallback = html.match(/"videoId":"([a-zA-Z0-9_-]{11})"/);
    return fallback ? fallback[1] : "";
  } catch {
    return "";
  }
}

async function searchPiped(query) {
  for (const base of PIPED_MIRRORS) {
    try {
      const res = await fetchWithTimeout(
        `${base}/search?q=${encodeURIComponent(query)}&filter=videos`,
        { headers: { "User-Agent": YT_HEADERS["User-Agent"] } },
        6000
      );
      if (!res.ok) continue;
      const data = await res.json();
      const first = (data?.items || []).find(
        (it) => it?.url && /v=([a-zA-Z0-9_-]{11})/.test(it.url)
      );
      if (first) {
        const m = first.url.match(/v=([a-zA-Z0-9_-]{11})/);
        if (m?.[1]) return m[1];
      }
    } catch {}
  }
  return "";
}

async function searchInvidious(query) {
  for (const base of INVIDIOUS_MIRRORS) {
    try {
      const res = await fetchWithTimeout(
        `${base}/api/v1/search?q=${encodeURIComponent(query)}&type=video`,
        { headers: { "User-Agent": YT_HEADERS["User-Agent"] } },
        6000
      );
      if (!res.ok) continue;
      const data = await res.json();
      const first = Array.isArray(data) ? data.find((it) => it?.videoId && /^[a-zA-Z0-9_-]{11}$/.test(it.videoId)) : null;
      if (first?.videoId) return first.videoId;
    } catch {}
  }
  return "";
}

async function searchYouTubeApi(query) {
  const apiKey = process.env.YOUTUBE_API_KEY || "";
  if (!apiKey) return "";
  try {
    const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=1&q=${encodeURIComponent(query)}&key=${apiKey}`;
    const res = await fetchWithTimeout(url, {}, 7000);
    if (!res.ok) return "";
    const data = await res.json();
    return data?.items?.[0]?.id?.videoId || "";
  } catch {
    return "";
  }
}

async function resolveCard(card) {
  const baseQ = (card.youtubeQuery || `${card.artist} - ${card.song}`).trim();
  const queries = [
    `${baseQ} official video`,
    baseQ,
    `${card.artist} ${card.song} audio`
  ];

  // 1. Direct YouTube HTML with consent cookies
  for (const q of queries.slice(0, 2)) {
    const id = await searchYouTubeHtml(q);
    if (id) return id;
    await sleep(250);
  }

  // 2. Piped mirrors
  const pipedId = await searchPiped(queries[0]) || await searchPiped(queries[1]);
  if (pipedId) return pipedId;

  // 3. Invidious mirrors
  const invId = await searchInvidious(queries[1]);
  if (invId) return invId;

  // 4. Optional YouTube Data API v3 fallback
  const apiId = await searchYouTubeApi(queries[0]);
  if (apiId) return apiId;

  return "";
}

async function processMissing(passName, concurrency, delayMs) {
  const missing = cards.filter((c) => !c.youtubeId);
  console.log(`\n[${passName}] Total: ${cards.length}, missing: ${missing.length}`);
  if (!missing.length) return 0;

  let found = 0;
  for (let i = 0; i < missing.length; i += concurrency) {
    const chunk = missing.slice(i, i + concurrency);
    await Promise.all(
      chunk.map(async (card) => {
        const vid = await resolveCard(card);
        if (vid) {
          card.youtubeId = vid;
          found++;
        }
      })
    );

    const done = Math.min(i + concurrency, missing.length);
    process.stdout.write(`\r[${passName}] ${done} / ${missing.length} (found: ${found})`);

    if (done % 20 === 0 || done === missing.length) {
      fs.writeFileSync(CARDS_PATH, JSON.stringify(cards, null, 2), "utf-8");
    }
    await sleep(delayMs);
  }
  console.log("");
  return found;
}

async function run() {
  const found1 = await processMissing("Pass 1", 2, 850);
  const leftAfter1 = cards.filter((c) => !c.youtubeId).length;

  if (leftAfter1 > 0) {
    console.log(`Waiting 5s before retry pass for ${leftAfter1} remaining tracks...`);
    await sleep(5000);
    await processMissing("Pass 2 (Retry)", 1, 1400);
  }

  const totalWithVideo = cards.filter((c) => Boolean(c.youtubeId)).length;
  const stillMissing = cards.filter((c) => !c.youtubeId);

  fs.writeFileSync(CARDS_PATH, JSON.stringify(cards, null, 2), "utf-8");
  console.log(`\nDone! Videos filled: ${totalWithVideo} / ${cards.length} (added in Pass 1: ${found1})`);
  if (stillMissing.length > 0) {
    console.log("Still missing:", stillMissing.map((c) => `${c.id}: ${c.artist} - ${c.song}`).join(", "));
  }
}

run();
