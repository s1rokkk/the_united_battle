// ============================================================
// UNITED BATTLE v20.10 — CONFIGURATION
// ============================================================

const EXTERNAL_OVERRIDE = (typeof window !== "undefined" && window.UNITEDBATTLE_CONFIG) || {};

export const APP_CONFIG = {
  SUPABASE_URL: EXTERNAL_OVERRIDE.SUPABASE_URL ?? "https://ughmwnakotclyieqdxhp.supabase.co",
  SUPABASE_ANON_KEY: EXTERNAL_OVERRIDE.SUPABASE_ANON_KEY ?? "sb_publishable_4-xq3022Ec6hfw1IXFIv0g_C4tBQ4pQ",
  YOUTUBE_API_KEY: EXTERNAL_OVERRIDE.YOUTUBE_API_KEY ?? "AIzaSyDAP6yyaTNY96Ygy5e6KaSZHzY3L6ahoYI",

  USE_SERVER_PROXY: EXTERNAL_OVERRIDE.USE_SERVER_PROXY ?? "auto",
  SUPER_ADMINS: EXTERNAL_OVERRIDE.SUPER_ADMINS ?? ["s1rok_k"],

  CURRENCY_NAME: "United Coins",
  CURRENCY_SYMBOL: "UC",
  STARTING_COINS: 600
};
