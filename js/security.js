// ============================================================
// UNITED BATTLE — IP TRACKING, DEVICE INFO & ANTI-ALT FINGERPRINT
// ============================================================

const DEVICE_TOKEN_KEY = "ub_device_token_v1";
const COOKIE_NAME = "ub_dt";

let cachedIdentityPromise = null;

function fnv1aHex(str) {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
}

function readCookie(name) {
  try {
    const m = document.cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
    return m ? decodeURIComponent(m[1]) : "";
  } catch {
    return "";
  }
}

function writeCookie(name, value) {
  try {
    document.cookie = `${name}=${encodeURIComponent(value)}; max-age=31536000; path=/; SameSite=Lax`;
  } catch {}
}

export function getOrCreateDeviceToken() {
  let token = "";
  try {
    token = localStorage.getItem(DEVICE_TOKEN_KEY) || "";
  } catch {}
  if (!token) token = readCookie(COOKIE_NAME);
  if (!token) {
    if (typeof crypto !== "undefined" && crypto.randomUUID) {
      token = `dt_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    } else {
      token = `dt_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
    }
  }
  try { localStorage.setItem(DEVICE_TOKEN_KEY, token); } catch {}
  writeCookie(COOKIE_NAME, token);
  return token;
}

function getWebGLSignature() {
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl") || canvas.getContext("experimental-webgl");
    if (!gl) return "";
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    if (!dbg) return gl.getParameter(gl.RENDERER) || "";
    const vendor = gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) || "";
    const renderer = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || "";
    return `${vendor}|${renderer}`;
  } catch {
    return "";
  }
}

function getCanvasSignature() {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 160;
    canvas.height = 36;
    const ctx = canvas.getContext("2d");
    if (!ctx) return "";
    ctx.textBaseline = "top";
    ctx.font = "14px Arial, sans-serif";
    ctx.fillStyle = "#7c3aed";
    ctx.fillRect(4, 4, 48, 22);
    ctx.fillStyle = "#fde047";
    ctx.fillText("UB_FP_2026!", 8, 8);
    return fnv1aHex(canvas.toDataURL());
  } catch {
    return "";
  }
}

export function computeDeviceFingerprint() {
  const nav = typeof navigator !== "undefined" ? navigator : {};
  const scr = typeof screen !== "undefined" ? screen : {};
  let tz = "";
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch {}

  const parts = [
    nav.platform || "",
    nav.language || "",
    tz,
    `${scr.width || 0}x${scr.height || 0}x${scr.colorDepth || 0}`,
    String(nav.hardwareConcurrency || 0),
    String(nav.deviceMemory || 0),
    String(nav.maxTouchPoints || 0),
    getWebGLSignature(),
    getCanvasSignature()
  ];
  return `fp_${fnv1aHex(parts.join("||"))}`;
}

export function getReadableDeviceInfo() {
  const ua = (typeof navigator !== "undefined" && navigator.userAgent) ? navigator.userAgent : "";
  const scr = typeof screen !== "undefined" ? `${screen.width}×${screen.height}` : "";

  let os = "Unknown OS";
  if (/Windows NT 10/i.test(ua)) os = "Windows 10/11";
  else if (/Windows/i.test(ua)) os = "Windows";
  else if (/Android/i.test(ua)) {
    const m = ua.match(/Android\s+([\d.]+)/i);
    os = m ? `Android ${m[1]}` : "Android";
  } else if (/iPhone/i.test(ua)) os = "iPhone (iOS)";
  else if (/iPad/i.test(ua)) os = "iPad (iPadOS)";
  else if (/Mac OS X|Macintosh/i.test(ua)) os = "macOS";
  else if (/Linux/i.test(ua)) os = "Linux";

  let browser = "Browser";
  if (/YaBrowser\/([\d]+)/i.test(ua)) browser = `Yandex ${RegExp.$1}`;
  else if (/Edg\/([\d]+)/i.test(ua)) browser = `Edge ${RegExp.$1}`;
  else if (/OPR\/([\d]+)/i.test(ua)) browser = `Opera ${RegExp.$1}`;
  else if (/Firefox\/([\d]+)/i.test(ua)) browser = `Firefox ${RegExp.$1}`;
  else if (/CriOS\/([\d]+)/i.test(ua)) browser = `Chrome ${RegExp.$1}`;
  else if (/Chrome\/([\d]+)/i.test(ua)) browser = `Chrome ${RegExp.$1}`;
  else if (/Version\/([\d.]+).*Safari/i.test(ua)) browser = `Safari ${RegExp.$1}`;

  const isMobile = /Mobi|Android|iPhone|iPad/i.test(ua);
  const form = isMobile ? "Mobile" : "Desktop";
  return `${os} • ${browser} • ${form}${scr ? ` (${scr})` : ""}`;
}

async function fetchJsonTimeout(url, timeoutMs = 4000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, cache: "no-store" });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchPublicIp() {
  // 1) Try same-origin /api/ip (Vercel serverless function or Node server.mjs)
  const localData = await fetchJsonTimeout("./api/ip", 3000);
  if (localData?.ip && localData.ip !== "127.0.0.1" && localData.ip !== "::1") {
    return localData.ip;
  }

  // 2) Public IP fallbacks
  const providers = [
    { url: "https://api.ipify.org?format=json", pick: (d) => d?.ip },
    { url: "https://api64.ipify.org?format=json", pick: (d) => d?.ip },
    { url: "https://ipwho.is/", pick: (d) => d?.ip }
  ];
  for (const p of providers) {
    const data = await fetchJsonTimeout(p.url, 3500);
    const ip = p.pick(data);
    if (ip && typeof ip === "string" && ip.length >= 7) {
      return ip.trim();
    }
  }

  // Return local loopback if running locally without internet
  return localData?.ip || "";
}

export function mergeKnownIps(existing, newIp) {
  const list = Array.isArray(existing) ? existing.filter(Boolean) : [];
  const clean = (newIp || "").trim();
  if (clean && !list.includes(clean)) {
    list.unshift(clean);
  }
  return list.slice(0, 15);
}

export async function collectClientIdentity({ forceRefresh = false } = {}) {
  if (cachedIdentityPromise && !forceRefresh) return cachedIdentityPromise;
  cachedIdentityPromise = (async () => {
    const deviceId = getOrCreateDeviceToken();
    const deviceFp = computeDeviceFingerprint();
    const deviceInfo = getReadableDeviceInfo();
    const ip = await fetchPublicIp();
    return { ip, deviceId, deviceFp, deviceInfo };
  })();
  return cachedIdentityPromise;
}
