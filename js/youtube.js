import { APP_CONFIG } from "./config.js";

const CACHE_KEY = "ub_yt_cache_v7";
let serverProxyAvailable = null;
let ytQuotaExhausted = false;
const inFlight = new Map();

const PIPED_MIRRORS = [
  "https://pipedapi.kavin.rocks",
  "https://pipedapi.adminforge.de"
];

function loadCache() {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) || "{}");
  } catch {
    return {};
  }
}

function saveCache(cache) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {}
}

export function getEffectiveYouTubeKey() {
  return localStorage.getItem("ub_custom_yt_key") || APP_CONFIG.YOUTUBE_API_KEY || "";
}

export function setCustomYouTubeKey(key) {
  const clean = (key || "").trim();
  if (clean) localStorage.setItem("ub_custom_yt_key", clean);
  else localStorage.removeItem("ub_custom_yt_key");
  ytQuotaExhausted = false;
}

export function getThumbnailUrl(videoId) {
  if (!videoId) return null;
  return `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;
}

export function getCachedVideoId(card) {
  if (card.youtubeId) return card.youtubeId;
  const cache = loadCache();
  return cache[card.id] || null;
}

export function setCachedVideoId(cardId, videoId) {
  const cache = loadCache();
  if (videoId) cache[cardId] = videoId;
  else delete cache[cardId];
  saveCache(cache);
}

async function checkServerProxy() {
  if (APP_CONFIG.USE_SERVER_PROXY === false) return false;
  if (serverProxyAvailable !== null) return serverProxyAvailable;
  try {
    const res = await fetch("./api/health", { method: "GET" });
    serverProxyAvailable = res.ok && (await res.json()).youtube !== false;
  } catch {
    serverProxyAvailable = false;
  }
  return serverProxyAvailable;
}

async function searchViaPiped(qText) {
  for (const base of PIPED_MIRRORS) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 4500);
      const res = await fetch(`${base}/search?q=${encodeURIComponent(qText)}&filter=videos`, { signal: ctrl.signal });
      clearTimeout(t);
      if (!res.ok) continue;
      const data = await res.json();
      const first = (data?.items || []).find(it => it?.url && /v=([a-zA-Z0-9_-]{11})/.test(it.url));
      if (first) {
        const m = first.url.match(/v=([a-zA-Z0-9_-]{11})/);
        if (m?.[1]) return m[1];
      }
    } catch {}
  }
  return null;
}

export async function resolveCardYouTubeId(card, { force = false } = {}) {
  const existing = getCachedVideoId(card);
  if (existing && !force) return existing;
  if (card.needsSync && !force) return null;

  if (inFlight.has(card.id)) return inFlight.get(card.id);

  const task = (async () => {
    const baseQuery = card.youtubeQuery || `${card.artist} - ${card.song}`;
    const qText = `${baseQuery} official video`;

    // 1) Try server proxy first if running under server/server.mjs
    if (await checkServerProxy()) {
      try {
        const res = await fetch(`./api/youtube?q=${encodeURIComponent(qText)}`);
        if (res.ok) {
          const data = await res.json();
          if (data?.videoId) {
            setCachedVideoId(card.id, data.videoId);
            card.youtubeId = data.videoId;
            return data.videoId;
          }
        }
      } catch {}
    }

    // 2) Direct YouTube Data API v3 call (primary for static hosts like Vercel)
    const apiKey = getEffectiveYouTubeKey();
    if (apiKey && !ytQuotaExhausted) {
      const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoCategoryId=10&maxResults=1&q=${encodeURIComponent(qText)}&key=${apiKey}`;
      try {
        const res = await fetch(url);
        if (res.status === 403 || res.status === 429) {
          ytQuotaExhausted = true;
        } else if (res.ok) {
          const data = await res.json();
          const videoId = data?.items?.[0]?.id?.videoId || null;
          if (videoId) {
            setCachedVideoId(card.id, videoId);
            card.youtubeId = videoId;
            return videoId;
          }
        }
      } catch {}
    }

    // 3) Fallback to public Piped mirrors (no API key / no quota)
    const pipedId = await searchViaPiped(qText);
    if (pipedId) {
      setCachedVideoId(card.id, pipedId);
      card.youtubeId = pipedId;
      return pipedId;
    }

    return null;
  })();

  inFlight.set(card.id, task);
  try {
    return await task;
  } finally {
    inFlight.delete(card.id);
  }
}

export function getFallbackArtwork(card) {
  const palettes = {
    common:          ["#1e2430", "#64748b", "#e2e8f0"],
    rare:            ["#082914", "#22c55e", "#bbf7d0"],
    super_rare:      ["#071d3d", "#2563eb", "#bfdbfe"],
    epic:            ["#220b3d", "#9333ea", "#e9d5ff"],
    mythic:          ["#3b0816", "#e11d48", "#fecdd3"],
    legendary:       ["#382400", "#eab308", "#fef08a"],
    ultra_legendary: ["#12092e", "#06b6d4", "#f472b6"],
    ultra:           ["#07080a", "#3f444f", "#f8fafc"]
  };
  const [c1, c2, c3] = palettes[card.rarity] || palettes.common;
  const initials = (card.artist || card.country || "?")
    .split(/\s+/)
    .slice(0, 2)
    .map(w => Array.from(w)[0]?.toUpperCase() || "")
    .join("").replaceAll("&","&amp;").replaceAll("<","&lt;");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180">
    <defs>
      <radialGradient id="rg" cx="50%" cy="35%" r="75%">
        <stop offset="0%" stop-color="${c2}"/>
        <stop offset="100%" stop-color="${c1}"/>
      </radialGradient>
    </defs>
    <rect width="320" height="180" fill="url(#rg)"/>
    <circle cx="160" cy="80" r="44" fill="rgba(0,0,0,0.32)" stroke="${c3}" stroke-width="2.2"/>
    <text x="160" y="92" text-anchor="middle" font-family="Inerta,system-ui,sans-serif" font-weight="800" font-size="30" fill="${c3}">${initials}</text>
    <text x="160" y="156" text-anchor="middle" font-family="Inerta,system-ui,sans-serif" font-weight="700" font-size="12" letter-spacing="1.2" fill="rgba(255,255,255,0.88)">TUSC #${card.season} • ${String(card.country || "").toUpperCase().replaceAll("&","&amp;").replaceAll("<","&lt;")}</text>
  </svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}
