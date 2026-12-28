/**
 * UnitedBattle v4 — Автоматический сборщик ВСЕХ участников The United Song Contest (Сезоны 1–8)
 *
 * Работает автоматически на серверах GitHub Actions (.github/workflows/sync-tusc.yml)
 * или локально (Node.js 18+):
 *   node scripts/sync-tusc.mjs
 *
 * Особенности:
 *  - Если страница рендерится на клиенте (React/Vue/Next/SPA), автоматически использует Playwright Chromium.
 *  - Кликает по вкладкам Полуфиналов / Финала, чтобы собрать ВСЕ заявки (и финалистов, и NQ).
 *  - Сопоставляет места и баллы с официальными итогами в data/final-results.json.
 *  - Назначает редкости: NQ и 19–26 -> common (белые), 6–18 -> bronze, 2–5 -> silver,
 *    1-е места и Igoris Jarmolenka -> gold (легендарки).
 *  - Подбирает YouTube ID по Артисту и Песне (с сохранением уже найденных ID, чтобы не тратить квоту).
 */

import fs from "node:fs";
import path from "node:path";

const DEFAULT_YT_KEY = "AIzaSyDAP6yyaTNY96Ygy5e6KaSZHzY3L6ahoYI";
const FINAL_RESULTS = JSON.parse(
  fs.readFileSync(path.resolve("data/final-results.json"), "utf-8")
);

let EXISTING_CARDS = [];
try {
  EXISTING_CARDS = JSON.parse(
    fs.readFileSync(path.resolve("data/cards.json"), "utf-8")
  );
} catch {}

const EXISTING_YT = new Map(
  EXISTING_CARDS.filter(c => c.youtubeId).map(c => [c.id, c.youtubeId])
);

const COUNTRY_CODES = {
  "albania": "al", "andorra": "ad", "armenia": "am", "australia": "au", "austria": "at",
  "azerbaijan": "az", "belarus": "by", "belgium": "be", "bosnia & herzegovina": "ba",
  "bosnia and herzegovina": "ba", "brazil": "br", "bulgaria": "bg", "canada": "ca",
  "croatia": "hr", "cyprus": "cy", "czechia": "cz", "czech republic": "cz", "denmark": "dk",
  "estonia": "ee", "finland": "fi", "france": "fr", "georgia": "ge", "germany": "de",
  "greece": "gr", "hungary": "hu", "iceland": "is", "ireland": "ie", "israel": "il",
  "italy": "it", "japan": "jp", "kazakhstan": "kz", "kosovo": "xk", "latvia": "lv",
  "liechtenstein": "li", "lithuania": "lt", "luxembourg": "lu", "malta": "mt", "mexico": "mx",
  "moldova": "md", "monaco": "mc", "montenegro": "me", "morocco": "ma", "netherlands": "nl",
  "the netherlands": "nl", "new zealand": "nz", "north macedonia": "mk", "norway": "no",
  "poland": "pl", "portugal": "pt", "republic of korea": "kr", "south korea": "kr",
  "romania": "ro", "russia": "ru", "san marino": "sm", "serbia": "rs", "slovakia": "sk",
  "slovenia": "si", "spain": "es", "sweden": "se", "switzerland": "ch",
  "turkiye": "tr", "türkiye": "tr", "turkey": "tr", "ukraine": "ua",
  "united kingdom": "gb", "uk": "gb", "united states": "us", "usa": "us", "vatican city": "va"
};

const COUNTRY_NAMES_SORTED = Object.keys(COUNTRY_CODES).sort((a, b) => b.length - a.length);

function normalizeCountry(raw) {
  if (!raw) return null;
  const clean = raw.replace(/[^\p{L}\s&-]/gu, "").trim().toLowerCase();
  if (COUNTRY_CODES[clean]) return { name: raw.trim(), code: COUNTRY_CODES[clean] };
  return null;
}

function computeRarity(place, artist) {
  if (/igoris\s+jarmolenka/i.test(artist || "")) return "gold";
  if (!place) return "common";
  if (place === 1) return "gold";
  if (place >= 2 && place <= 5) return "silver";
  if (place >= 6 && place <= 18) return "bronze";
  return "common";
}

function deterministicStats(rarity, place, points, seedStr) {
  let hash = 0;
  for (const ch of seedStr) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const jitter = (shift) => ((hash >> shift) % 5) - 2;

  let base = 69;
  if (rarity === "gold") base = points >= 350 ? 96 : 94;
  else if (rarity === "silver") base = 89 - (place - 2);
  else if (rarity === "bronze") base = 83 - Math.floor((place - 6) / 2);
  else if (place) base = 74 - Math.min(5, Math.max(0, place - 19));

  const clamp = (v) => Math.max(62, Math.min(99, v));
  const mel = clamp(base + jitter(0));
  const lyr = clamp(base + jitter(4));
  const ins = clamp(base + jitter(8));
  const ovr = Math.round((mel + lyr + ins) / 3);
  return { mel, lyr, ins, ovr };
}

async function fetchYouTubeId(artist, song, apiKey) {
  if (!apiKey) return "";
  const q = encodeURIComponent(`${artist} - ${song} official video`);
  const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoCategoryId=10&maxResults=1&q=${q}&key=${apiKey}`;
  try {
    const res = await fetch(url);
    if (!res.ok) return "";
    const data = await res.json();
    return data?.items?.[0]?.id?.videoId || "";
  } catch {
    return "";
  }
}

/**
 * Extracts entries from any JSON API payloads captured during page load.
 */
function extractFromJsonPayload(obj, season, map) {
  if (!obj || typeof obj !== "object") return;
  if (Array.isArray(obj)) {
    for (const item of obj) extractFromJsonPayload(item, season, map);
    return;
  }

  const countryVal = obj.country || obj.countryName || obj.country_name || obj.nation;
  const artistVal = obj.artist || obj.performer || obj.singer || obj.act;
  const songVal = obj.song || obj.title || obj.track || obj.songTitle || obj.song_title;

  if (typeof countryVal === "string" && typeof artistVal === "string" && typeof songVal === "string") {
    const norm = normalizeCountry(countryVal);
    if (norm && artistVal.trim() && songVal.trim()) {
      const key = `${season}-${norm.code}`;
      if (!map.has(key)) {
        map.set(key, {
          season,
          country: norm.name,
          code: norm.code,
          artist: artistVal.trim(),
          song: songVal.trim()
        });
      }
    }
  }

  for (const val of Object.values(obj)) {
    if (val && typeof val === "object") extractFromJsonPayload(val, season, map);
  }
}

/**
 * Extracts entries from rendered text lines (handles "Country\nArtist — Song", "Country Artist - Song", table rows, etc.)
 */
function extractFromTextLines(lines, season, map) {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    // Pattern A: line has "Artist — Song" or "Artist - Song"
    const sepMatch = line.match(/\s+(?:—|–|-)\s+/);
    if (sepMatch) {
      const idx = sepMatch.index;
      const leftRaw = line.slice(0, idx).trim();
      const songRaw = line.slice(idx + sepMatch[0].length).trim();
      if (leftRaw && songRaw && songRaw.length <= 120) {
        let countryObj = null;
        let artist = leftRaw;

        // Check previous 1-2 lines for country name
        for (let back = 1; back <= 2; back++) {
          const prev = lines[i - back]?.trim();
          const c = normalizeCountry(prev);
          if (c) {
            countryObj = c;
            break;
          }
        }

        // Or check if leftRaw starts with a country name
        if (!countryObj) {
          const lowerLeft = leftRaw.toLowerCase();
          for (const cName of COUNTRY_NAMES_SORTED) {
            if (lowerLeft.startsWith(cName)) {
              const rest = leftRaw.slice(cName.length).replace(/^[\s:|•-]+/, "").trim();
              if (rest) {
                countryObj = { name: leftRaw.slice(0, cName.length).trim(), code: COUNTRY_CODES[cName] };
                artist = rest;
                break;
              }
            }
          }
        }

        if (countryObj && artist && !/^\d+$/.test(artist)) {
          const key = `${season}-${countryObj.code}`;
          if (!map.has(key)) {
            map.set(key, {
              season,
              country: countryObj.name,
              code: countryObj.code,
              artist,
              song: songRaw
            });
          }
        }
      }
    }

    // Pattern B: 3 consecutive lines: Country / Artist / Song (common in card/table layouts)
    const cDirect = normalizeCountry(line);
    if (cDirect && i + 2 < lines.length) {
      const next1 = lines[i + 1].trim();
      const next2 = lines[i + 2].trim();
      if (
        next1 && next2 &&
        !normalizeCountry(next1) && !normalizeCountry(next2) &&
        !/^\d+(\s*pts?)?$/i.test(next1) && !/^\d+(\s*pts?)?$/i.test(next2) &&
        next1.length < 80 && next2.length < 100 &&
        !/(points|jury|tele|total|place|semi|final|season|results)/i.test(next1)
      ) {
        const key = `${season}-${cDirect.code}`;
        if (!map.has(key)) {
          map.set(key, {
            season,
            country: cDirect.name,
            code: cDirect.code,
            artist: next1,
            song: next2
          });
        }
      }
    }
  }
}

async function scrapeWithPlainFetch(season) {
  const map = new Map();
  const url = `https://theunitedsong.online/scoreboard/results?season=${season}`;
  try {
    const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 UnitedBattleSync/4.0" } });
    const html = await res.text();
    const nextDataMatch = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
    if (nextDataMatch) {
      try {
        extractFromJsonPayload(JSON.parse(nextDataMatch[1]), season, map);
      } catch {}
    }
    const lines = html
      .replace(/<script[\s\S]*?<\/script>/gi, "\n")
      .replace(/<style[\s\S]*?<\/style>/gi, "\n")
      .replace(/<[^>]+>/g, "\n")
      .split(/\r?\n/)
      .map(s => s.trim())
      .filter(Boolean);
    extractFromTextLines(lines, season, map);
  } catch (err) {
    console.warn(`  fetch error S${season}:`, err.message);
  }
  return map;
}

async function scrapeAllWithPlaywright() {
  let playwright;
  try {
    playwright = await import("playwright");
  } catch {
    console.log("Playwright не установлен, пропускаю браузерный рендер.");
    return null;
  }

  const browser = await playwright.chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const resultsBySeason = new Map();

  for (let s = 1; s <= 8; s++) {
    const map = new Map();
    const page = await context.newPage();

    page.on("response", async (resp) => {
      try {
        const ct = resp.headers()["content-type"] || "";
        if (ct.includes("application/json")) {
          const json = await resp.json();
          extractFromJsonPayload(json, s, map);
        }
      } catch {}
    });

    const url = `https://theunitedsong.online/scoreboard/results?season=${s}`;
    console.log(`[Playwright] Открываю сезон #${s}: ${url}`);
    try {
      await page.goto(url, { waitUntil: "networkidle", timeout: 45000 });
      await page.waitForTimeout(2000);

      const collectDom = async () => {
        const text = await page.evaluate(() => document.body.innerText || "");
        extractFromTextLines(text.split(/\r?\n/), s, map);
      };

      await collectDom();

      // Try clicking any Semi-Final / Grand Final / Participants tabs so NQ entries are included
      const tabButtons = await page.locator("button, a, [role='tab']").all();
      for (const btn of tabButtons) {
        try {
          const txt = (await btn.innerText()).trim();
          if (/^(semi|sf|final|grand|полуфинал|финал|участник|all|все)/i.test(txt) && txt.length < 35) {
            await btn.click({ timeout: 2500 });
            await page.waitForTimeout(1200);
            await collectDom();
          }
        } catch {}
      }
    } catch (err) {
      console.warn(`  [Playwright] Ошибка S${s}:`, err.message);
    }

    await page.close();
    console.log(`  [Playwright] Найдено участников в S${s}: ${map.size}`);
    resultsBySeason.set(s, map);
  }

  await browser.close();
  return resultsBySeason;
}

async function run() {
  const apiKey = process.env.YOUTUBE_API_KEY || DEFAULT_YT_KEY;
  const seasonMaps = new Map();
  let totalFoundPlain = 0;

  for (let s = 1; s <= 8; s++) {
    const m = await scrapeWithPlainFetch(s);
    seasonMaps.set(s, m);
    totalFoundPlain += m.size;
  }

  console.log(`Обычный fetch нашёл участников: ${totalFoundPlain}`);

  if (totalFoundPlain < 40) {
    console.log("Переключаюсь на Playwright Chromium для полного JS-рендера всех 8 сезонов...");
    const pwMaps = await scrapeAllWithPlaywright();
    if (pwMaps) {
      for (let s = 1; s <= 8; s++) {
        const merged = new Map([...(seasonMaps.get(s) || []), ...(pwMaps.get(s) || [])]);
        seasonMaps.set(s, merged);
      }
    }
  }

  const finalCards = [];
  let ytLookups = 0;
  const MAX_YT_LOOKUPS_PER_RUN = 90; // stays safely within free YouTube API daily quota

  for (let s = 1; s <= 8; s++) {
    const scrapedMap = seasonMaps.get(s) || new Map();
    const seasonFinals = FINAL_RESULTS[String(s)] || [];
    const seenCodes = new Set();

    // 1. Add all scraped entries (both finalists & semi-finalists NQ)
    for (const item of scrapedMap.values()) {
      seenCodes.add(item.code);
      const fin = seasonFinals.find(
        f => (COUNTRY_CODES[f.country.toLowerCase()] || "") === item.code
      );
      const place = fin ? fin.place : null;
      const points = fin ? fin.points : 0;
      const rarity = computeRarity(place, item.artist);
      const stats = deterministicStats(rarity, place, points, `${s}-${item.artist}-${item.song}`);
      const id = `s${s}-${item.code}`;

      let youtubeId = EXISTING_YT.get(id) || "";
      if (!youtubeId && apiKey && ytLookups < MAX_YT_LOOKUPS_PER_RUN) {
        youtubeId = await fetchYouTubeId(item.artist, item.song, apiKey);
        ytLookups++;
      }

      finalCards.push({
        id,
        season: s,
        country: fin ? fin.country : item.country,
        code: item.code,
        artist: item.artist,
        song: item.song,
        place,
        points,
        ...stats,
        rarity,
        status: place ? `#${place} Финал` : "Полуфинал (NQ)",
        youtubeId,
        needsSync: false
      });
    }

    // 2. Ensure every official finalist from final-results.json is still present
    for (const fin of seasonFinals) {
      const code = COUNTRY_CODES[fin.country.toLowerCase()] || "eu";
      if (seenCodes.has(code)) continue;
      const id = `s${s}-${code}`;
      const existing = EXISTING_CARDS.find(c => c.id === id);
      if (existing) {
        finalCards.push(existing);
      }
    }
  }

  const syncedCount = finalCards.filter(c => !c.needsSync).length;
  console.log(`Итого карточек: ${finalCards.length} (с реальными песнями: ${syncedCount}, YouTube запросов: ${ytLookups})`);

  if (finalCards.length >= 100 && syncedCount > 0) {
    fs.writeFileSync(
      path.resolve("data/cards.json"),
      JSON.stringify(finalCards, null, 2),
      "utf-8"
    );
    console.log("✅ data/cards.json успешно обновлён!");
  } else {
    console.log("Новых реальных заявок не найдено, текущий data/cards.json оставлен без изменений.");
  }
}

run();
