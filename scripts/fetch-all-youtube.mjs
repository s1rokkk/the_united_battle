/**
 * UnitedBattle v21 — Zero-Quota YouTube Video Preloader
 * Заполняет youtubeId для всех 213 карточек в data/cards.json БЕЗ расхода квоты YouTube API.
 * Запуск локально: node scripts/fetch-all-youtube.mjs
 * Или через GitHub Actions: Actions -> Fetch All YouTube Videos -> Run workflow
 */

import fs from "node:fs";
import path from "node:path";

const CARDS_PATH = path.resolve("data/cards.json");
const cards = JSON.parse(fs.readFileSync(CARDS_PATH, "utf-8"));

async function findYouTubeIdFree(query) {
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query + " official video")}`;
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
        "Accept-Language": "en-US,en;q=0.9"
      }
    });
    if (!res.ok) return "";
    const html = await res.text();
    const matches = [...html.matchAll(/"videoRenderer":\{"videoId":"([a-zA-Z0-9_-]{11})"/g)];
    if (matches.length > 0) return matches[0][1];
    const fallback = html.match(/"videoId":"([a-zA-Z0-9_-]{11})"/);
    return fallback ? fallback[1] : "";
  } catch {
    return "";
  }
}

async function run() {
  const missing = cards.filter(c => !c.youtubeId);
  console.log(`Total cards: ${cards.length}, missing YouTube IDs: ${missing.length}`);
  if (!missing.length) {
    console.log("All cards already have youtubeId!");
    return;
  }

  let found = 0;
  const CONCURRENCY = 5;
  for (let i = 0; i < missing.length; i += CONCURRENCY) {
    const chunk = missing.slice(i, i + CONCURRENCY);
    await Promise.all(chunk.map(async (card) => {
      const q = card.youtubeQuery || `${card.artist} - ${card.song}`;
      const vid = await findYouTubeIdFree(q);
      if (vid) {
        card.youtubeId = vid;
        found++;
      }
    }));
    process.stdout.write(`\rProcessed ${Math.min(i + CONCURRENCY, missing.length)} / ${missing.length} (found: ${found})`);
    await new Promise(r => setTimeout(r, 350));
  }

  console.log(`\nDone! Added ${found} video IDs.`);
  fs.writeFileSync(CARDS_PATH, JSON.stringify(cards, null, 2), "utf-8");
  console.log("Saved data/cards.json");
}

run();
