// ============================================================
// UNITED BATTLE v11 — CONFIGURATION
// ============================================================
// Поддерживает запуск на любом домене, подстранице или Node.js сервере.
// Для включения облачных аккаунтов вставьте SUPABASE_URL ниже.
// ============================================================

const EXTERNAL_OVERRIDE = (typeof window !== "undefined" && window.UNITEDBATTLE_CONFIG) || {};

export const APP_CONFIG = {
  // Вставьте Project URL из Supabase -> Project Settings -> API (например "https://abcdefgh.supabase.co")
  SUPABASE_URL: EXTERNAL_OVERRIDE.SUPABASE_URL ?? "",

  // Публичный ключ Supabase (подключён)
  SUPABASE_ANON_KEY: EXTERNAL_OVERRIDE.SUPABASE_ANON_KEY ?? "sb_publishable_4-xq3022Ec6hfw1IXFIv0g_C4tBQ4pQ",

  // YouTube Data API v3 Key (подключён)
  YOUTUBE_API_KEY: EXTERNAL_OVERRIDE.YOUTUBE_API_KEY ?? "AIzaSyCmFSdVahRNp8ZKckVMPVbvKvrz5glTogY",

  USE_SERVER_PROXY: EXTERNAL_OVERRIDE.USE_SERVER_PROXY ?? "auto",

  // Главный админ (невозможно снять права)
  SUPER_ADMINS: EXTERNAL_OVERRIDE.SUPER_ADMINS ?? ["s1rok_k"],

  CURRENCY_NAME: "United Coins",
  CURRENCY_SYMBOL: "UC",
  STARTING_COINS: 600
};
