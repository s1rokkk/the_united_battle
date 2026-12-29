// ============================================================
// UNITED BATTLE v21 — RELEASE — CONFIGURATION
// ============================================================

const EXTERNAL_OVERRIDE = (typeof window !== "undefined" && window.UNITEDBATTLE_CONFIG) || {};

export const APP_CONFIG = {
  SUPABASE_URL: EXTERNAL_OVERRIDE.SUPABASE_URL ?? "https://ughmwnakotclyieqdxhp.supabase.co",
  SUPABASE_ANON_KEY: EXTERNAL_OVERRIDE.SUPABASE_ANON_KEY ?? "sb_publishable_mhMIPaRUkEdFxwm5SMNpjA_km4unG5f",
  YOUTUBE_API_KEY: EXTERNAL_OVERRIDE.YOUTUBE_API_KEY ?? "AIzaSyDAP6yyaTNY96Ygy5e6KaSZHzY3L6ahoYI",

  USE_SERVER_PROXY: EXTERNAL_OVERRIDE.USE_SERVER_PROXY ?? "auto",
  SUPER_ADMINS: EXTERNAL_OVERRIDE.SUPER_ADMINS ?? ["s1rok_k"],

  CURRENCY_NAME: "United Coins",
  CURRENCY_SYMBOL: "UC",
  STARTING_COINS: 600
};
