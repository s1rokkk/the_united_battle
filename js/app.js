import {available, cents, purchase, spend, bonus} from "./wallet.js";
import {installTour} from "./tour.js";
import {grantLimited, TIME_LIMIT, drawCard, remix} from "./tourEngine.js";
import { APP_CONFIG } from "./config.js";
import { findMatchOrBot, joinMatchRoom } from "./multiplayer.js";
import { I18N, LANG_META, getLangFlagUrl, RU_1991_FLAG_DATA_URI, BY_OPP_FLAG_DATA_URI, autoTranslateString, autoLocalizeDOM, initAutoLocalizer } from "./i18n.js";
import { collectClientIdentity, mergeKnownIps } from "./security.js";
import {
  getCachedVideoId,
  setCachedVideoId,
  getThumbnailUrl,
  getFallbackArtwork,
  resolveCardYouTubeId,
  getEffectiveYouTubeKey,
  setCustomYouTubeKey
} from "./youtube.js";
import {
  PACK_KEYS,
  computePackCounts,
  expandPackCounts,
  getSupabaseConfig,
  setCustomSupabaseConfig,
  isSupabaseConfigured,
  getCurrentUser,
  signInUsername,
  signUpUsername,
  signOutUser,
  loadCloudProfile,
  loadCloudProfileDetailed,
  saveCloudProfile,
  fetchLeaderboard,
  fetchAllProfilesAdmin,
  updateProfileAdmin,
  sendAdminGrant,
  claimMyAdminGrants,
  fetchPendingGrantsAdmin,
  subscribeToAdminGrants,
  pingUserInbox,
  fetchGlobalEvent,
  incrementGlobalEventProgress,
  adminSetGlobalEvent,
  subscribeToGlobalEvent,
  fetchRocketConfigCloud,
  saveRocketConfigCloud,
  subscribeToRocketConfig,
  changeCloudUsername,
  joinSitePresence,
  createGiftLinkCloud,
  listGiftLinksCloud,
  getGiftLinkCloud,
  claimGiftLinkCloud,
  revokeGiftLinkCloud,
  getAccessToken,
  markGiftLinkTelegramPostedCloud,
  markGiftLinkTelegramClosedCloud,
  fetchPromotionsCloud,
  savePromotionsCloud,
  subscribeToPromotions,
  fetchNonStopConfigCloud,
  saveNonStopConfigCloud,
  joinNonStopBroadcastRoom
} from "./supabaseClient.js";
import { renderQrToCanvas, renderShareableQrCardDataUrl } from "./qrcode.js";
import {
  isMuted,
  toggleMute,
  playFlip,
  playGoldWalkout,
  playWin,
  playLose,
  playCoin,
  playUltraWalkout
} from "./sfx.js";

const LOCAL_STATE_KEY = "ub_local_state_v20";
const LANG_KEY = "ub_lang_v16";
let CURRENT_LANG = localStorage.getItem(LANG_KEY) || "ru";
function t(key) { return (I18N[CURRENT_LANG] && I18N[CURRENT_LANG][key]) || I18N.en[key] || key; }
const LOCAL_USERS_DB_KEY = "ub_local_users_db_v9";
const CUSTOM_CARDS_KEY = "ub_admin_cards_v9";

const FREE_DROP_DAILY_LIMIT = 50;
const DUPES_PER_UPGRADE = 5;

// ============================================================
// BRAWL STARS RARITY SYSTEM + DUPLICATE EVOLUTION
// ============================================================
const RARITY_ORDER = [
  "common",
  "rare",
  "super_rare",
  "epic",
  "mythic",
  "legendary",
  "ultra_legendary",
  "ultra"
];

const RARITY_META = {
  common:          { label: "Common",            icon: "", sell: 15   },
  rare:            { label: "Rare",              icon: "", sell: 35   },
  super_rare:      { label: "Super Rare",        icon: "", sell: 75   },
  epic:            { label: "Epic",              icon: "", sell: 160  },
  mythic:          { label: "Mythic",            icon: "", sell: 350  },
  legendary:       { label: "Legendary",         icon: "", sell: 900  },
  ultra_legendary: { label: "Super Legendary",   icon: "", sell: 1800 },
  ultra:           { label: "ULTRA",             icon: "", sell: 4000 }
};

// Лимиты эволюции строго +2 к изначальной редкости (v3.5):
// common -> rare -> super_rare
// rare -> super_rare -> epic
// super_rare -> epic -> mythic
// epic -> mythic -> legendary
// mythic -> legendary -> ultra_legendary (Сверхлегендарный)
// legendary -> ultra_legendary -> ultra (УЛЬТРА, 115-125!)
const MAX_RARITY_BY_BASE = {
  common: "super_rare",
  rare: "epic",
  super_rare: "mythic",
  epic: "legendary",
  mythic: "ultra_legendary",
  legendary: "ultra",
  ultra_legendary: "ultra",
  ultra: "ultra"
};

// Прибавка к каждому показателю (МЕЛ / ТКС / ИНС) при переходе на следующую редкость
const STEP_BOOST_INTO = {
  rare: 5,
  super_rare: 5,
  epic: 5,
  mythic: 5,
  legendary: 6,
  ultra_legendary: 10, // > 100 stats
  ultra: 16            // 115-125 ULTRA stats!
};

// ============================================================
// UNITED PACKS (BRAWL STARS STYLE PACKS)
// ============================================================
const PACKS = [
  {
    id: "free",
    i18nKey: "packFree",
    name: "Free Pack",
    shortName: "FREE PACK",
    starIcon: "⭐",
    price: 0,
    count: 1,
    isFree: true,
    dailyLimit: FREE_DROP_DAILY_LIMIT,
    oddsLabel: "78% Common • 20.5% Rare • 1.5% Super Rare",
    weights: { common: 78, rare: 20.5, super_rare: 1.5 }
  },
  {
    id: "rare",
    i18nKey: "packRare",
    name: "Rare Pack",
    shortName: "RARE",
    starIcon: "⭐",
    price: 200,
    count: 3,
    oddsLabel: "30% Common • 55% Rare • 14% Super Rare • 1% Epic",
    weights: { common: 30, rare: 55, super_rare: 14, epic: 1 }
  },
  {
    id: "super_rare",
    i18nKey: "packSuperRare",
    name: "Super Rare Pack",
    shortName: "SUPER RARE",
    starIcon: "⭐",
    price: 500,
    count: 3,
    oddsLabel: "25% Rare • 57% Super Rare • 16% Epic • 2% Mythic",
    weights: { rare: 25, super_rare: 57, epic: 16, mythic: 2 }
  },
  {
    id: "epic",
    i18nKey: "packEpic",
    name: "Epic Pack",
    shortName: "EPIC",
    starIcon: "⭐",
    price: 1200,
    count: 3,
    oddsLabel: "16% Super Rare • 66% Epic • 17% Mythic • 1% Leg",
    weights: { super_rare: 16, epic: 66, mythic: 17, legendary: 1 }
  },
  {
    id: "mythic",
    i18nKey: "packMythic",
    name: "Mythic Pack",
    shortName: "MYTHIC",
    starIcon: "⭐",
    price: 3000,
    count: 3,
    oddsLabel: "24% Epic • 72% Mythic • 4% Legendary",
    weights: { epic: 24, mythic: 72, legendary: 4 }
  },
  {
    id: "legendary",
    i18nKey: "packLegendary",
    name: "Legendary Pack",
    shortName: "LEGENDARY",
    starIcon: "🌟",
    price: 7500,
    count: 3,
    oddsLabel: "12% Epic • 73% Mythic • 15% Legendary!",
    weights: { epic: 12, mythic: 73, legendary: 15 }
  },
  {
    id: "elite",
    i18nKey: "packElite",
    name: "Elite Pack",
    shortName: "ELITE",
    starIcon: "💎",
    price: 100,
    currency: "ud",
    count: 3,
    oddsLabel: "48% Mythic • 35% Legendary • 15% Super Leg • 2% ULTRA!",
    weights: { mythic: 48, legendary: 35, ultra_legendary: 15, ultra: 2 }
  },
  {
    id: "ultra",
    i18nKey: "packUltra",
    name: "Ultra Pack",
    shortName: "ULTRA",
    starIcon: "🖤",
    price: 200,
    currency: "ud",
    altPrice: 20000,
    altCurrency: "uc",
    count: 10,
    oddsLabel: "10 CARDS: 42% Epic • 35% Mythic • 15% Legendary • 6% Super Leg • 2% ULTRA!",
    weights: { epic: 42, mythic: 35, legendary: 15, ultra_legendary: 6, ultra: 2 }
  },
  {
    id: "new_year",
    i18nKey: "packNewYear",
    name: "New Year Pack",
    shortName: "NEW YEAR",
    starIcon: "🎄",
    price: 900,
    count: 3,
    eventOnly: "ny_2027",
    oddsLabel: "32% Common • 26% Rare • 18% S.Rare • 12% Epic • 7% Mythic • 4% Leg • 1% Super Leg!",
    weights: { common: 32, rare: 26, super_rare: 18, epic: 12, mythic: 7, legendary: 4, ultra_legendary: 1 }
  }
];

// Акционные наборы UD за UC (v3.5)
const UD_BUNDLES = [
  { id: "ud_5",   ud: 5,   ucCost: 450,  normalUc: 500,   discountPct: 10, tagKey: null },
  { id: "ud_10",  ud: 10,  ucCost: 900,  normalUc: 1000,  discountPct: 10, tagKey: null },
  { id: "ud_45",  ud: 45,  ucCost: 4000, normalUc: 4500,  discountPct: 11, tagKey: "udBundlePopular", featured: true },
  { id: "ud_100", ud: 100, ucCost: 9500, normalUc: 10000, discountPct: 5,  tagKey: "udBundleBest",    featured: true }
];

// 7-дневная линейка разных ежедневных подарков по МСК (сброс в 00:00 МСК)
const DAILY_GIFTS = [
  { day: 1, icon: "🪙", title: "+15 UC", desc: "Стартовый бонус дня", coins: 15 },
  { day: 2, icon: "🟢", title: "Редкий Пак", desc: "3 закрытые карты", packId: "rare" },
  { day: 3, icon: "🪙", title: "+25 UC", desc: "Поддержка зрителей", coins: 25 },
  { day: 4, icon: "🔵", title: "Сверхредкий Пак", desc: "3 карты (до Мифика)", packId: "super_rare" },
  { day: 5, icon: "💰", title: "+40 UC", desc: "Награда за серию", coins: 40 },
  { day: 6, icon: "💰", title: "+60 UC", desc: "Почти у финиша!", coins: 60 },
  { day: 7, icon: "🟣", title: "+100 UC + Эпик Пак", desc: "Главный приз недели!", coins: 100, packId: "epic" }
];

// ============================================================
// QUESTS SYSTEM (DAILY BY MSK + PERMANENT MILESTONES)
// ============================================================
const DAILY_QUESTS = [
  { id: "d_free5",       titleKey: "q_d_free5_t",       descKey: "q_d_free5_d",       key: "freeDrops",     target: 5,  reward: 90 },
  { id: "d_free25",      titleKey: "q_d_free25_t",      descKey: "q_d_free25_d",      key: "freeDrops",     target: 25, reward: 220 },
  { id: "d_paid1",       titleKey: "q_d_paid1_t",       descKey: "q_d_paid1_d",       key: "paidDrops",     target: 1,  reward: 180 },
  { id: "d_drop1",       titleKey: "q_d_drop1_t",       descKey: "q_d_drop1_d",       key: "dropPlayed",    target: 1,  reward: 150 },
  { id: "d_drop_win2",   titleKey: "q_d_drop_win2_t",   descKey: "q_d_drop_win2_d",   key: "dropWon",       target: 2,  reward: 300 },
  { id: "d_drop_hits30", titleKey: "q_d_drop_hits30_t", descKey: "q_d_drop_hits30_d", key: "dropHits",      target: 30, reward: 170 },
  { id: "d_blind1",      titleKey: "q_d_blind1_t",      descKey: "q_d_blind1_d",      key: "blindPlayed",   target: 1,  reward: 160 },
  { id: "d_blind_win1",  titleKey: "q_d_blind_win1_t",  descKey: "q_d_blind_win1_d",  key: "blindWon",      target: 1,  reward: 260 },
  { id: "d_draft1",      titleKey: "q_d_draft1_t",      descKey: "q_d_draft1_d",      key: "draftPlayed",   target: 1,  reward: 160 },
  { id: "d_draft_win1",  titleKey: "q_d_draft_win1_t",  descKey: "q_d_draft_win1_d",  key: "draftWon",      target: 1,  reward: 280 },
  { id: "d_rocket_win2", titleKey: "q_d_rocket_win2_t", descKey: "q_d_rocket_win2_d", key: "rocketWon",     target: 2,  reward: 200 },
  { id: "d_evo1",        titleKey: "q_d_evo1_t",        descKey: "q_d_evo1_d",        key: "upgradesToday", target: 1,  reward: 350 }
];

const MILESTONE_QUESTS = [
  { id: "m_col25",       titleKey: "q_m_col25_t",       descKey: "q_m_col25_d",       getVal: () => new Set(state.collection).size, target: 25,  reward: 300 },
  { id: "m_col75",       titleKey: "q_m_col75_t",       descKey: "q_m_col75_d",       getVal: () => new Set(state.collection).size, target: 75,  reward: 800 },
  { id: "m_col150",      titleKey: "q_m_col150_t",      descKey: "q_m_col150_d",      getVal: () => new Set(state.collection).size, target: 150, reward: 1800 },
  { id: "m_col250",      titleKey: "q_m_col250_t",      descKey: "q_m_col250_d",      getVal: () => new Set(state.collection).size, target: 250, reward: 4000 },
  { id: "m_squad5",      titleKey: "q_m_squad5_t",      descKey: "q_m_squad5_d",      getVal: () => state.squad.filter(Boolean).length, target: 5, reward: 200 },
  { id: "m_evo1",        titleKey: "q_m_evo1_t",        descKey: "q_m_evo1_d",        getVal: () => Object.values(state.cardUpgrades || {}).reduce((a, b) => a + b, 0), target: 1, reward: 250 },
  { id: "m_evo10",       titleKey: "q_m_evo10_t",       descKey: "q_m_evo10_d",       getVal: () => Object.values(state.cardUpgrades || {}).reduce((a, b) => a + b, 0), target: 10, reward: 1500 },
  { id: "m_superleg1",   titleKey: "q_m_superleg1_t",   descKey: "q_m_superleg1_d",   getVal: () => countUltraLegendaries(), target: 1, reward: 2500 },
  { id: "m_ultra1",      titleKey: "q_m_ultra1_t",      descKey: "q_m_ultra1_d",      getVal: () => countUltraCards(), target: 1, reward: 5000 },
  { id: "m_blind_wins5", titleKey: "q_m_blind_wins5_t", descKey: "q_m_blind_wins5_d", getVal: () => state.quests?.blindWinsTotal || 0, target: 5, reward: 750 },
  { id: "m_draft_wins5", titleKey: "q_m_draft_wins5_t", descKey: "q_m_draft_wins5_d", getVal: () => state.quests?.draftWinsTotal || 0, target: 5, reward: 900 },
  { id: "m_wins10",      titleKey: "q_m_wins10_t",      descKey: "q_m_wins10_d",      getVal: () => state.wins || 0, target: 10, reward: 1000 },
  { id: "m_wins50",      titleKey: "q_m_wins50_t",      descKey: "q_m_wins50_d",      getVal: () => state.wins || 0, target: 50, reward: 3000 },
  { id: "m_wins100",     titleKey: "q_m_wins100_t",     descKey: "q_m_wins100_d",     getVal: () => state.wins || 0, target: 100, reward: 6000 }
];

const DIFFICULTIES = {
  semi: {
    id: "semi",
    name: "Полуфинал",
    desc: "Сбалансированный соперник (Обычные, Редкие, Сверхредкие)",
    rewardWin: 11,
    rewardDraw: 5,
    rewardLose: 2,
    filter: c => c.ovr <= 81
  },
  final: {
    id: "final",
    name: "Гранд-финал",
    desc: "Сильные финалисты (Эпические, Мифические и редкие Леги)",
    rewardWin: 24,
    rewardDraw: 10,
    rewardLose: 4,
    filter: c => c.ovr >= 80
  },
  legends: {
    id: "legends",
    name: "Арена Легенд",
    desc: "Элита TUSC (Мифические и Легендарки) + бонусная Эпик/Мифик карта за победу!",
    rewardWin: 45,
    rewardDraw: 18,
    rewardLose: 7,
    bonusCard: true,
    filter: c => c.ovr >= 87
  }
};

const STAT_META = {
  mel: { get label() { return t("catMelody"); }, get short() { return t("catMelody"); } },
  lyr: { get label() { return t("catLyrics"); }, get short() { return t("catLyrics"); } },
  ins: { get label() { return t("catStaging"); }, get short() { return t("catStaging"); } },
  ovr: { get label() { return t("catOverall"); }, get short() { return t("catOverall"); } }
};

const SQUAD_SIZE = 15;
const SQUAD_ROLES = [
  "★ Top 5 • Captain / Drop",
  "★ Top 5 • Melody / Drop",
  "★ Top 5 • Lyrics / Drop",
  "★ Top 5 • Staging / Drop",
  "★ Top 5 • Joker / Drop",
  "Draft Slot #6",
  "Draft Slot #7",
  "Draft Slot #8",
  "Draft Slot #9",
  "Draft Slot #10",
  "Draft Slot #11",
  "Draft Slot #12",
  "Draft Slot #13",
  "Draft Slot #14",
  "Draft Slot #15"
];

function normalizeSquadArray(raw) {
  const arr = Array.isArray(raw) ? raw.slice(0, SQUAD_SIZE) : [];
  while (arr.length < SQUAD_SIZE) arr.push(null);
  return arr;
}

const COUNTRY_CODES = {
  "albania": "al", "andorra": "ad", "armenia": "am", "australia": "au", "austria": "at",
  "azerbaijan": "az", "belarus": "by", "belgium": "be", "bosnia & herzegovina": "ba",
  "bosnia and herzegovina": "ba", "brazil": "br", "bulgaria": "bg", "canada": "ca",
  "croatia": "hr", "cyprus": "cy", "czechia": "cz", "denmark": "dk", "estonia": "ee",
  "finland": "fi", "france": "fr", "georgia": "ge", "germany": "de", "greece": "gr",
  "hungary": "hu", "iceland": "is", "ireland": "ie", "israel": "il", "italy": "it",
  "kazakhstan": "kz", "latvia": "lv", "liechtenstein": "li", "lithuania": "lt",
  "luxembourg": "lu", "malta": "mt", "mexico": "mx", "moldova": "md", "monaco": "mc",
  "montenegro": "me", "netherlands": "nl", "north macedonia": "mk", "norway": "no",
  "poland": "pl", "portugal": "pt", "republic of korea": "kr", "south korea": "kr",
  "romania": "ro", "russia": "ru", "san marino": "sm", "serbia": "rs", "slovakia": "sk",
  "slovenia": "si", "spain": "es", "sweden": "se", "switzerland": "ch",
  "turkiye": "tr", "turkey": "tr", "ukraine": "ua", "united kingdom": "gb",
  "united states": "us", "usa": "us"
};

let ALL_CARDS = [];
let CARD_MAP = new Map();
let CURRENT_USER = null;
let ADMIN_USERS_CACHE = [];
let ADMIN_PENDING_GRANTS_CACHE = [];
let liveGrantUnsubscribe = null;
let liveGrantPollHandle = null;
let liveGrantClaimInFlight = false;
let lastOpenedPack = null;
let mskTimerHandle = null;

// Arena & Blitz states
let selectedDifficulty = "final";
let battle = null;
let blitz = {
  streak: 0,
  bestStreak: Number(localStorage.getItem("ub_blitz_best") || 0),
  leftCard: null,
  rightCard: null,
  statKey: "mel",
  locked: false
};

const REGISTERED_DEVICE_USER_KEY = "ub_registered_user_v1";
let CLIENT_IDENTITY = { ip: "", deviceId: "", deviceFp: "", deviceInfo: "" };

let state = {
  username: "Guest",
  lastUsernameChangeAt: null,
  isLoggedIn: false,
  isAdmin: false,
  isBanned: false,
  lastIp: "",
  knownIps: [],
  deviceId: "",
  deviceFp: "",
  deviceInfo: "",
  coins: APP_CONFIG.STARTING_COINS,
  ud: 0,
  avatarDataUrl: "",
  collection: [],
  packInventory: [],
  claimedCollectionSets: {},
  cardUpgrades: {},
  squad: Array(SQUAD_SIZE).fill(null),
  wins: 0,
  losses: 0,
  lastDailyMsk: null,
  dailyStreak: 0,
  freeDropsMsk: null,
  freeDropsUsed: 0,
  quests: {
    dailyDateMsk: null,
    dailyProgress: {},
    dailyClaimed: [],
    milestoneClaimed: []
  }
};

// ---------------- Moscow Time (UTC+3) Helpers ----------------
const moscowClock = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Moscow",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  });
function getMoscowNowParts(date = new Date()) {
  const parts = Object.fromEntries(moscowClock.formatToParts(date).map(p => [p.type, p.value]));
  const h = Number(parts.hour === "24" ? 0 : parts.hour);
  const m = Number(parts.minute);
  const s = Number(parts.second);
  const dateKey = `${parts.year}-${parts.month}-${parts.day}`;
  return { dateKey, h, m, s, timeStr: `${String(h).padStart(2, "0")}:${parts.minute}:${parts.second}` };
}

function getPreviousDateKey(dateKey) {
  const [y, mo, d] = dateKey.split("-").map(Number);
  const utc = new Date(Date.UTC(y, mo - 1, d - 1));
  return utc.toISOString().slice(0, 10);
}

function ensureMskDailyFreshness() {
  const { dateKey } = getMoscowNowParts();
  if (state.freeDropsMsk !== dateKey) {
    state.freeDropsMsk = dateKey;
    state.freeDropsUsed = 0;
  }
  if (!state.quests || typeof state.quests !== "object") {
    state.quests = { dailyDateMsk: dateKey, dailyProgress: {}, dailyClaimed: [], milestoneClaimed: [] };
  }
  if (state.quests.dailyDateMsk !== dateKey) {
    state.quests.dailyDateMsk = dateKey;
    state.quests.dailyProgress = {};
    state.quests.dailyClaimed = [];
    state.quests.dailyAllBonusClaimed = false;
  }
  if (!Array.isArray(state.quests.dailyClaimed)) state.quests.dailyClaimed = [];
  if (!Array.isArray(state.quests.milestoneClaimed)) state.quests.milestoneClaimed = [];
  if (!state.quests.dailyProgress) state.quests.dailyProgress = {};
}

function getFreeDropsRemaining() {
  ensureMskDailyFreshness();
  return Math.max(0, FREE_DROP_DAILY_LIMIT - (state.freeDropsUsed || 0));
}

function addDailyQuestProgress(key, amount = 1, { mode = "add" } = {}) {
  ensureMskDailyFreshness();
  const prev = state.quests.dailyProgress[key] || 0;
  state.quests.dailyProgress[key] = mode === "max" ? Math.max(prev, amount) : prev + amount;
  updateQuestsNotificationDot();
  if (typeof trackUnitedPassAction === "function") {
    trackUnitedPassAction(key, amount);
  }
}

function getNextDailyGiftInfo() {
  const { dateKey } = getMoscowNowParts();
  const yesterday = getPreviousDateKey(dateKey);
  if (state.lastDailyMsk === dateKey) {
    return { alreadyClaimed: true, currentDay: ((Math.max(1, state.dailyStreak) - 1) % 7) + 1, nextStreak: state.dailyStreak };
  }
  const continues = state.lastDailyMsk === yesterday;
  const nextStreak = continues ? (state.dailyStreak || 0) + 1 : 1;
  const currentDay = ((nextStreak - 1) % 7) + 1;
  return { alreadyClaimed: false, currentDay, nextStreak };
}

function syncDrawerNotifDot() {
  const drawerDot = document.getElementById("drawer-notif-dot");
  if (!drawerDot) return;
  const dailyVis = document.getElementById("daily-notif")?.classList.contains("visible");
  const questsVis = document.getElementById("quests-notif")?.classList.contains("visible");
  const isCompact = window.matchMedia && window.matchMedia("(max-width: 1024px)").matches;
  const colVis = isCompact && document.getElementById("collection-notif")?.classList.contains("visible");
  const evVis = isCompact && document.getElementById("event-notif")?.classList.contains("visible");
  const passVis = isCompact && document.getElementById("pass-notif")?.classList.contains("visible");
  drawerDot.classList.toggle("visible", Boolean(dailyVis || questsVis || colVis || evVis || passVis));
}

function updateDailyNotificationDot() {
  const dot = document.getElementById("daily-notif");
  if (!dot) return;
  const { alreadyClaimed } = getNextDailyGiftInfo();
  dot.classList.toggle("visible", !alreadyClaimed);
  syncDrawerNotifDot();
}

function updateQuestsNotificationDot() {
  const dot = document.getElementById("quests-notif");
  if (!dot) return;
  ensureMskDailyFreshness();
  const hasDaily = DAILY_QUESTS.some(q =>
    !state.quests.dailyClaimed.includes(q.id) && (state.quests.dailyProgress[q.key] || 0) >= q.target
  );
  const hasMilestone = MILESTONE_QUESTS.some(q =>
    !state.quests.milestoneClaimed.includes(q.id) && q.getVal() >= q.target
  );
  const allDailyDone = DAILY_QUESTS.every(q => (state.quests.dailyProgress[q.key] || 0) >= q.target);
  const hasDailyAllBonus = allDailyDone && !state.quests.dailyAllBonusClaimed;
  dot.classList.toggle("visible", hasDaily || hasMilestone || hasDailyAllBonus);
  syncDrawerNotifDot();
}

// ============================================================
// EFFECTIVE CARD STATS & DUPLICATE EVOLUTION ENGINE
// ============================================================
function getCollectionCounts() {
  const counts = {};
  for (let i = 0; i < state.collection.length; i++) {
    const id = state.collection[i];
    counts[id] = (counts[id] || 0) + 1;
  }
  return counts;
}

function getEffectiveCard(baseCard, { usePlayerUpgrade = true } = {}) {
  if (!baseCard) return null;
  const baseRarity = baseCard.baseRarity || baseCard.rarity || "common";
  const baseIdx = Math.max(0, RARITY_ORDER.indexOf(baseRarity));
  const maxRarity = MAX_RARITY_BY_BASE[baseRarity] || "legendary";
  const maxIdx = Math.max(baseIdx, RARITY_ORDER.indexOf(maxRarity));
  const maxSteps = maxIdx - baseIdx;

  const rawSteps = usePlayerUpgrade ? (state.cardUpgrades?.[baseCard.id] || 0) : 0;
  const steps = Math.max(0, Math.min(maxSteps, rawSteps));
  const currentRarity = RARITY_ORDER[baseIdx + steps];
  const nextRarity = steps < maxSteps ? RARITY_ORDER[baseIdx + steps + 1] : null;

  let mel = baseCard.mel;
  let lyr = baseCard.lyr;
  let ins = baseCard.ins;

  for (let s = 1; s <= steps; s++) {
    const stepRarity = RARITY_ORDER[baseIdx + s];
    const boost = STEP_BOOST_INTO[stepRarity] || 5;
    if (stepRarity === "ultra") {
      // УЛЬТРА: строго показатели 115–125!
      mel = Math.max(115, Math.min(125, mel + boost));
      lyr = Math.max(115, Math.min(125, lyr + boost));
      ins = Math.max(115, Math.min(125, ins + boost));
    } else if (stepRarity === "ultra_legendary") {
      // Сверхлегендарная пробивает 100!
      mel += boost;
      lyr += boost;
      ins += boost;
    } else {
      mel = Math.min(99, mel + boost);
      lyr = Math.min(99, lyr + boost);
      ins = Math.min(99, ins + boost);
    }
  }

  const ovr = Math.round((mel + lyr + ins) / 3);
  return {
    ...baseCard,
    baseRarity,
    maxRarity,
    rarity: currentRarity,
    nextRarity,
    upgradeLevel: steps,
    maxSteps,
    isMaxed: steps >= maxSteps,
    mel,
    lyr,
    ins,
    ovr
  };
}

function countUltraLegendaries() {
  let n = 0;
  const ownedIds = new Set(state.collection || []);
  for (const id of ownedIds) {
    const base = CARD_MAP.get(id);
    if (!base) continue;
    const eff = getEffectiveCard(base);
    if (eff.rarity === "ultra_legendary" || eff.rarity === "ultra") n++;
  }
  return n;
}

function countUltraCards() {
  let n = 0;
  const ownedIds = new Set(state.collection || []);
  for (const id of ownedIds) {
    const base = CARD_MAP.get(id);
    if (!base) continue;
    const eff = getEffectiveCard(base);
    if (eff.rarity === "ultra") n++;
  }
  return n;
}

function upgradeCardRarity(cardId, { silent = false } = {}) {
  if (!requireAuthenticated()) return false;
  const base = CARD_MAP.get(cardId);
  if (!base) return false;
  const eff = getEffectiveCard(base);
  if (eff.isMaxed) {
    if (!silent) toast("Карта уже на максимальной редкости!");
    return false;
  }

  const totalCopies = state.collection.filter(id => id === cardId).length;
  const dupes = Math.max(0, totalCopies - 1);
  if (dupes < DUPES_PER_UPGRADE) {
    if (!silent) toast(`Нужно ${DUPES_PER_UPGRADE} повторок (сейчас ${dupes}/${DUPES_PER_UPGRADE}).`);
    return false;
  }

  // Списываем ровно 5 повторок (оставляем минимум 1 саму карту + лишние дубликаты)
  let removed = 0;
  for (let i = state.collection.length - 1; i >= 0 && removed < DUPES_PER_UPGRADE; i--) {
    if (state.collection[i] === cardId) {
      state.collection.splice(i, 1);
      removed++;
    }
  }

  if (!state.cardUpgrades) state.cardUpgrades = {};
  state.cardUpgrades[cardId] = (state.cardUpgrades[cardId] || 0) + 1;

  const upgraded = getEffectiveCard(base);
  addDailyQuestProgress("upgradesToday", 1);
  saveState();

  if (!silent) {
    renderCollection();
    renderSquad();
    if (upgraded.rarity === "ultra") {
      triggerUltraWalkout(upgraded, { subtitlePrefix: t("ultraWalkoutEvo") });
    } else if (upgraded.rarity === "ultra_legendary" || upgraded.rarity === "legendary") {
      triggerWalkout(upgraded, {
        title: upgraded.rarity === "ultra_legendary" ? t("walkoutEvoUltra") : t("walkoutEvoLeg"),
        ultra: upgraded.rarity === "ultra_legendary"
      });
    } else {
      playWin();
      toast(`⬆️ ${upgraded.artist} → ${getRarityLabel(upgraded.rarity)} (${upgraded.ovr} OVR)!`);
    }
  }
  return true;
}

function upgradeAllAvailableCards() {
  if (!requireAuthenticated()) return;
  const counts = getCollectionCounts();
  let upgradedCount = 0;
  let latestUltraTier = null;
  let latestSuperLeg = null;

  for (const card of ALL_CARDS) {
    let safety = 0;
    while (safety++ < 10) {
      const eff = getEffectiveCard(card);
      const total = state.collection.filter(id => id === card.id).length;
      if (!eff.isMaxed && (total - 1) >= DUPES_PER_UPGRADE) {
        if (upgradeCardRarity(card.id, { silent: true })) {
          upgradedCount++;
          const after = getEffectiveCard(card);
          if (after.rarity === "ultra") latestUltraTier = after;
          else if (after.rarity === "ultra_legendary") latestSuperLeg = after;
        }
      } else {
        break;
      }
    }
  }

  if (!upgradedCount) return toast("Нет карточек с 5+ повторками для прокачки.");
  renderCollection();
  renderSquad();
  if (latestUltraTier) {
    triggerUltraWalkout(latestUltraTier, { subtitlePrefix: t("ultraWalkoutEvo") });
  } else if (latestSuperLeg) {
    triggerWalkout(latestSuperLeg, { title: t("walkoutEvoUltra"), ultra: true });
  } else {
    playWin();
  }
  toast(`⬆️ Прокачано улучшений редкости: ${upgradedCount}!`);
}

// ---------------- Helpers ----------------
function toast(msg) {
  const el = document.getElementById("toast");
  el.textContent = autoTranslateString(String(msg ?? ""), CURRENT_LANG);
  el.classList.add("show");
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => el.classList.remove("show"), 3400);
}

function debounce(fn, delay = 150) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), delay);
  };
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function refreshClientIdentity(force = false) {
  try {
    CLIENT_IDENTITY = await collectClientIdentity({ forceRefresh: force });
    if (CLIENT_IDENTITY.ip) {
      state.lastIp = CLIENT_IDENTITY.ip;
      state.knownIps = mergeKnownIps(state.knownIps, CLIENT_IDENTITY.ip);
    }
    if (CLIENT_IDENTITY.deviceId) state.deviceId = CLIENT_IDENTITY.deviceId;
    if (CLIENT_IDENTITY.deviceFp) state.deviceFp = CLIENT_IDENTITY.deviceFp;
    if (CLIENT_IDENTITY.deviceInfo) state.deviceInfo = CLIENT_IDENTITY.deviceInfo;
  } catch {}
  return CLIENT_IDENTITY;
}

function computeAltMatches(users) {
  const byIp = new Map();
  const byDevId = new Map();
  const byDevFp = new Map();

  const addTo = (map, key, uname) => {
    const clean = String(key || "").trim();
    if (!clean) return;
    if (!map.has(clean)) map.set(clean, new Set());
    map.get(clean).add(uname);
  };

  users.forEach((u) => {
    const uname = u.username || u.id;
    addTo(byIp, u.last_ip, uname);
    if (Array.isArray(u.known_ips)) {
      u.known_ips.forEach((ip) => addTo(byIp, ip, uname));
    }
    addTo(byDevId, u.device_id, uname);
    addTo(byDevFp, u.device_fp, uname);
  });

  const sharedIps = new Set([...byIp.entries()].filter(([, set]) => set.size > 1).map(([ip]) => ip));

  const matchesByUser = new Map();
  users.forEach((u) => {
    const uname = u.username || u.id;
    const ipPeers = new Set();
    const devPeers = new Set();

    const ips = [u.last_ip, ...(Array.isArray(u.known_ips) ? u.known_ips : [])].filter(Boolean);
    ips.forEach((ip) => {
      const s = byIp.get(String(ip).trim());
      if (s && s.size > 1) s.forEach((p) => { if (p !== uname) ipPeers.add(p); });
    });

    [byDevId.get(String(u.device_id || "").trim()), byDevFp.get(String(u.device_fp || "").trim())].forEach((s) => {
      if (s && s.size > 1) s.forEach((p) => { if (p !== uname) devPeers.add(p); });
    });

    matchesByUser.set(uname, {
      isAlt: ipPeers.size > 0 || devPeers.size > 0,
      ipPeers: [...ipPeers],
      devPeers: [...devPeers],
      sharedIps
    });
  });

  return { matchesByUser, sharedIps };
}

function isSuperAdminName(name) {
  if (!name) return false;
  return APP_CONFIG.SUPER_ADMINS.map(u => u.toLowerCase()).includes(name.trim().toLowerCase());
}

function isAdminUser() {
  return Boolean(state.isLoggedIn && (state.isAdmin || isSuperAdminName(state.username)));
}

function isAuthenticatedPlayer() {
  if (!state.isLoggedIn || state.isBanned) return false;
  if (isSupabaseConfigured()) return Boolean(CURRENT_USER);
  return Boolean(state.username && state.username !== "Guest" && state.username !== "Гость");
}

function setAuthGateError(msg = "") {
  const el = document.getElementById("auth-gate-error");
  if (!el) return;
  if (msg) {
    el.textContent = msg;
    el.style.display = "block";
  } else {
    el.textContent = "";
    el.style.display = "none";
  }
}

function syncAuthGateUI({ checking = false } = {}) {
  if (!checking) renderTour();
  const loadingEl = document.getElementById("auth-gate-loading");
  const formEl = document.getElementById("auth-gate-form-box");

  if (checking) {
    document.body.classList.add("auth-locked");
    if (loadingEl) loadingEl.style.display = "flex";
    if (formEl) formEl.style.display = "none";
    return;
  }

  if (isAuthenticatedPlayer()) {
    const wasLocked = document.body.classList.contains("auth-locked");
    document.body.classList.remove("auth-locked");
    setAuthGateError("");
    if (wasLocked && typeof checkPendingGiftLink === "function") {
      setTimeout(() => checkPendingGiftLink(), 250);
    }
  } else {
    document.body.classList.add("auth-locked");
    if (loadingEl) loadingEl.style.display = "none";
    if (formEl) formEl.style.display = "block";
    // Close any open modals/stages and stop running mini-games when locked
    document.querySelectorAll(".modal-backdrop.open").forEach(m => m.classList.remove("open"));
    document.getElementById("detail-yt-wrap").replaceChildren();
    document.getElementById("pack-stage")?.classList.remove("open");
    document.getElementById("walkout-overlay")?.classList.remove("active");
    if (typeof dropGame !== "undefined" && (dropGame.running || dropGame.phase !== "idle" || mmSession)) stopDropGame(false);
    if (typeof rocket !== "undefined" && rocket.flying) {
      rocket.flying = false;
      cancelAnimationFrame(rocket.raf);
    }
  }
}

function requireAuthenticated() {
  if (isAuthenticatedPlayer()) return true;
  syncAuthGateUI({ checking: false });
  toast(t("authRequiredToast"));
  return false;
}

function rebuildCardMap() {
  CARD_MAP = new Map();
  ALL_CARDS.forEach(c => CARD_MAP.set(c.id, c));
}

function populateCountryFilter() {
  const sel = document.getElementById("filter-country");
  if (!sel) return;
  const prev = sel.value || "all";
  const countries = [...new Set(ALL_CARDS.map(c => c.country).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const frag = document.createDocumentFragment();
  const allOpt = document.createElement("option");
  allOpt.value = "all";
  allOpt.textContent = t("allCountries");
  frag.appendChild(allOpt);
  countries.forEach(c => {
    const opt = document.createElement("option");
    opt.value = c;
    opt.textContent = c;
    frag.appendChild(opt);
  });
  sel.innerHTML = "";
  sel.appendChild(frag);
  sel.value = countries.includes(prev) ? prev : "all";
}

function saveAdminCardsLocal() {
  try { localStorage.setItem(CUSTOM_CARDS_KEY, JSON.stringify(ALL_CARDS)); } catch {}
}

function loadLocalUsersDB() {
  try { return JSON.parse(localStorage.getItem(LOCAL_USERS_DB_KEY) || "{}"); } catch { return {}; }
}

function saveLocalUsersDB(db) {
  try { localStorage.setItem(LOCAL_USERS_DB_KEY, JSON.stringify(db)); } catch {}
}

function simplePassHash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

function syncCurrentToLocalDB() {
  if (!state.isLoggedIn || CURRENT_USER) return;
  const db = loadLocalUsersDB();
  const key = state.username.toLowerCase();
  if (db[key]) {
    db[key] = {
      ...db[key],
      username: state.username,
      is_admin: Boolean(state.isAdmin || isSuperAdminName(state.username)),
      coins: state.coins,
      ud: Number((state.ud || 0).toFixed(2)),
      collection: state.collection,
      card_upgrades: state.cardUpgrades,
      squad: state.squad,
      wins: state.wins,
      losses: state.losses,
      last_daily_msk: state.lastDailyMsk,
      daily_streak: state.dailyStreak,
      free_drops_msk: state.freeDropsMsk,
      free_drops_used: state.freeDropsUsed,
      avatar_url: state.avatarDataUrl || "",
      is_banned: Boolean(state.isBanned),
      last_ip: state.lastIp || CLIENT_IDENTITY.ip || null,
      known_ips: mergeKnownIps(state.knownIps, state.lastIp || CLIENT_IDENTITY.ip),
      device_id: state.deviceId || CLIENT_IDENTITY.deviceId || null,
      device_fp: state.deviceFp || CLIENT_IDENTITY.deviceFp || null,
      device_info: state.deviceInfo || CLIENT_IDENTITY.deviceInfo || null,
      last_seen_at: new Date().toISOString(),
      pack_counts: computePackCounts(state.packInventory),
      total_packs: Array.isArray(state.packInventory) ? state.packInventory.length : 0,
      quests_data: state.quests,
      updated_at: new Date().toISOString()
    };
    saveLocalUsersDB(db);
  }
}

const CLOUD_DIRTY_KEY = "ub_cloud_dirty_v1";
let _cloudSaveInFlight = false;
let _cloudSaveQueued = null;
let _cloudSaveWaiters = [];
let _cloudRetryTimer = null;
let _cloudRetryCount = 0;

function markCloudDirty(userId, ts) {
  if (!userId) return;
  try {
    localStorage.setItem(CLOUD_DIRTY_KEY, JSON.stringify({ userId, ts: Number(ts || Date.now()) }));
  } catch {}
}

function getCloudDirty(userId) {
  try {
    const raw = localStorage.getItem(CLOUD_DIRTY_KEY);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (obj && obj.userId === userId) return obj;
  } catch {}
  return null;
}

function clearCloudDirty(userId, syncedTs) {
  try {
    const cur = getCloudDirty(userId);
    if (!cur) return;
    if (!syncedTs || Number(cur.ts || 0) <= Number(syncedTs)) {
      localStorage.removeItem(CLOUD_DIRTY_KEY);
    }
  } catch {}
}

function cloneStateForCloud(st) {
  try {
    return JSON.parse(JSON.stringify(st));
  } catch {
    return { ...st };
  }
}

function resolveCloudWaiters() {
  if (_cloudSaveInFlight || _cloudSaveQueued) return;
  const list = _cloudSaveWaiters;
  _cloudSaveWaiters = [];
  list.forEach(fn => { try { fn(); } catch {} });
}

function enqueueCloudSave(userId) {
  if (!userId) return;
  _cloudSaveQueued = {
    userId,
    snapshot: cloneStateForCloud(state),
    ts: Number(state._localUpdatedAt || Date.now())
  };
  if (_cloudRetryTimer) {
    clearTimeout(_cloudRetryTimer);
    _cloudRetryTimer = null;
  }
  if (!_cloudSaveInFlight) {
    drainCloudSaveQueue();
  }
}

async function drainCloudSaveQueue() {
  if (_cloudSaveInFlight) return;
  _cloudSaveInFlight = true;
  try {
    while (_cloudSaveQueued) {
      const job = _cloudSaveQueued;
      _cloudSaveQueued = null;
      const res = await saveCloudProfile(job.userId, job.snapshot);
      if (res && res.ok) {
        _cloudRetryCount = 0;
        clearCloudDirty(job.userId, job.ts);
      } else {
        // Keep dirty flag so progress is never lost on reload; schedule bounded retry
        markCloudDirty(job.userId, job.ts);
        if (_cloudRetryCount < 3 && !_cloudSaveQueued) {
          _cloudRetryCount++;
          const delay = _cloudRetryCount * 3500;
          _cloudRetryTimer = setTimeout(() => {
            _cloudRetryTimer = null;
            if (CURRENT_USER && CURRENT_USER.id === job.userId && getCloudDirty(job.userId)) {
              enqueueCloudSave(job.userId);
            }
          }, delay);
        }
      }
    }
  } finally {
    _cloudSaveInFlight = false;
    resolveCloudWaiters();
  }
}

async function flushCloudSave(timeoutMs = 4000) {
  if (!CURRENT_USER) return;
  if (!_cloudSaveInFlight && !_cloudSaveQueued && getCloudDirty(CURRENT_USER.id)) {
    enqueueCloudSave(CURRENT_USER.id);
  }
  if (!_cloudSaveInFlight && !_cloudSaveQueued) return;
  await Promise.race([
    new Promise(resolve => _cloudSaveWaiters.push(resolve)),
    new Promise(resolve => setTimeout(resolve, timeoutMs))
  ]);
}

function refreshAllStateUI() {
  updateTopbar();
  updateHeroStats();
  updateDailyNotificationDot();
  updateQuestsNotificationDot();
  updateMskClockUI();
  if (document.getElementById("daily-modal")?.classList.contains("open")) renderDailyGiftsModal();
  renderHomeDashboard({ refreshLeaderboard: false });
  renderMyPacks();
  renderProfileSection();
  updateCollectionNotifDot();

  syncNewYearEventVisibility();
  if (document.getElementById("sec-event")?.classList.contains("active")) {
    renderNewYearEventPage();
  }
  if (typeof syncUnitedPassUI === "function") syncUnitedPassUI();
  if (typeof renderTimeRewardUI === "function") renderTimeRewardUI();
}

function saveState({ skipCloud = false } = {}) {
  ensureMskDailyFreshness();
  if (!state.claimedCollectionSets || typeof state.claimedCollectionSets !== "object") {
    state.claimedCollectionSets = {};
  }
  if (!Array.isArray(state.packInventory)) {
    state.packInventory = [];
  }
  if (state.quests.bonusCents) state.quests.bonusCents = bonus(state);
  state.quests.claimedCollectionSets = state.claimedCollectionSets;
  state.quests.packInventory = state.packInventory;
  if (state.avatarDataUrl) state.quests.avatarUrl = state.avatarDataUrl;
  else delete state.quests.avatarUrl;
  if (state.lastUsernameChangeAt) state.quests.lastUsernameChangeAt = state.lastUsernameChangeAt;
  if (CURRENT_USER) {
    state._ownerId = CURRENT_USER.id;
    state._localUpdatedAt = Date.now();
  }
  try {
    localStorage.setItem(LOCAL_STATE_KEY, JSON.stringify(state));
  } catch {}
  syncCurrentToLocalDB();
  if (CURRENT_USER && !skipCloud) {
    markCloudDirty(CURRENT_USER.id, state._localUpdatedAt);
    enqueueCloudSave(CURRENT_USER.id);
  }
  refreshAllStateUI();
}

// Cross-tab state sync & safe cloud flush when hiding/leaving tab (v3.8.1)
window.addEventListener("storage", (e) => {
  if (e.key !== LOCAL_STATE_KEY || !e.newValue) return;
  try {
    const incoming = JSON.parse(e.newValue);
    if (!incoming || typeof incoming !== "object") return;
    if (CURRENT_USER && incoming._ownerId && incoming._ownerId !== CURRENT_USER.id) return;
    const inTs = Number(incoming._localUpdatedAt || 0);
    const curTs = Number(state._localUpdatedAt || 0);
    if (inTs && inTs < curTs) return;
    if (_cloudRetryTimer) { clearTimeout(_cloudRetryTimer); _cloudRetryTimer = null; }
    if (_cloudSaveQueued && Number(_cloudSaveQueued.ts || 0) <= inTs) {
      _cloudSaveQueued = null;
    }
    state = {
      ...state,
      ...incoming,
      packInventory: Array.isArray(incoming.packInventory) ? incoming.packInventory : (Array.isArray(incoming.quests?.packInventory) ? incoming.quests.packInventory : []),
      claimedCollectionSets: incoming.claimedCollectionSets || incoming.quests?.claimedCollectionSets || {},
      cardUpgrades: incoming.cardUpgrades || {},
      quests: incoming.quests || state.quests
    };
    refreshAllStateUI();
  } catch {}
});

document.addEventListener("visibilitychange", () => {
  if (document.hidden && CURRENT_USER) {
    flushCloudSave(2500).catch(() => {});
  }
});
window.addEventListener("pagehide", () => {
  if (CURRENT_USER) {
    flushCloudSave(2000).catch(() => {});
  }
});

function loadLocalState() {
  try {
    const raw = localStorage.getItem(LOCAL_STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      state = {
        ...state,
        ...parsed,
        packInventory: Array.isArray(parsed.packInventory) ? parsed.packInventory : (Array.isArray(parsed.quests?.packInventory) ? parsed.quests.packInventory : []),
        lastUsernameChangeAt: parsed.lastUsernameChangeAt || parsed.quests?.lastUsernameChangeAt || null,
        claimedCollectionSets: parsed.claimedCollectionSets || parsed.quests?.claimedCollectionSets || {},
        squad: normalizeSquadArray(parsed.squad),
        cardUpgrades: parsed.cardUpgrades || {},
        quests: parsed.quests || state.quests
      };
    }
  } catch {}
  ensureMskDailyFreshness();
}

// Строго 3:2 векторные флаги (country-flag-icons/3x2) с тремя зеркалами
function getFlagMirrors(code) {
  const iso = (code || "EU").toUpperCase();
  if (iso === "RU") return [RU_1991_FLAG_DATA_URI];
  if (iso === "BY") return [BY_OPP_FLAG_DATA_URI];
  return [
    `https://cdn.jsdelivr.net/npm/country-flag-icons@1/3x2/${iso}.svg`,
    `https://purecatamphetamine.github.io/country-flag-icons/3x2/${iso}.svg`,
    `https://catamphetamine.gitlab.io/country-flag-icons/3x2/${iso}.svg`
  ];
}

function getFlagUrl(code) {
  return getFlagMirrors(code)[0];
}

function getFlagFallbackUrl(code) {
  return getFlagMirrors(code)[1];
}

window.__ubFlagFallback = function(img, code) {
  const step = Number(img.dataset.flagStep || "0") + 1;
  const mirrors = getFlagMirrors(code);
  if (step < mirrors.length) {
    img.dataset.flagStep = String(step);
    img.src = mirrors[step];
  } else {
    img.onerror = null;
  }
};

function getRarityLabel(r) {
  if (r === "ultra") return t("rarityUltraLabel");
  if (r === "ultra_legendary") return t("raritySuperLegLabel");
  return RARITY_META[r]?.label || r;
}

// ---------------- Stat Number Roll-Up Animation (v21) ----------------
function animateNumberEl(el, targetVal, { duration = 640, delay = 0 } = {}) {
  if (!el) return;
  const finalNum = Number(targetVal);
  if (!Number.isFinite(finalNum)) {
    el.textContent = targetVal;
    return;
  }
  el.textContent = "0";
  el.classList.remove("stat-locked");
  el.classList.add("stat-counting");

  const startFn = () => {
    const start = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      const val = Math.round(eased * finalNum);
      el.textContent = String(val);
      if (p < 1) {
        requestAnimationFrame(step);
      } else {
        el.textContent = String(finalNum);
        el.classList.remove("stat-counting");
        el.classList.add("stat-locked");
      }
    };
    requestAnimationFrame(step);
  };

  if (delay > 0) setTimeout(startFn, delay);
  else startFn();
}

function animateCardNumbers(cardEl, card, { duration = 680 } = {}) {
  if (!cardEl || !card) return;
  const ovrEl = cardEl.querySelector(".card-ovr");
  const statEls = cardEl.querySelectorAll(".card-stats .stat-val");
  animateNumberEl(ovrEl, card.ovr, { duration: duration + 140, delay: 40 });
  if (statEls[0]) animateNumberEl(statEls[0], card.mel, { duration, delay: 110 });
  if (statEls[1]) animateNumberEl(statEls[1], card.lyr, { duration, delay: 180 });
  if (statEls[2]) animateNumberEl(statEls[2], card.ins, { duration, delay: 250 });
}

// ---------------- Card Renderer ----------------
function createCardElement(rawCard, { count = 0, onClick = null, hideStats = false, autoFetch = true, applyUpgrade = true } = {}) {
  const card = applyUpgrade ? getEffectiveCard(rawCard) : rawCard;
  const div = document.createElement("div");
  div.className = `tusc-card rarity-${card.rarity}`;
  div.dataset.cardId = card.id;
  div.tabIndex = 0;
  div.setAttribute("role","button");
  div.addEventListener("keydown", e => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); div.click(); }
  });

  const ytId = getCachedVideoId(card);
  const imgSrc = ytId ? getThumbnailUrl(ytId) : getFallbackArtwork(card);

  const dupes = Math.max(0, count - 1);
  const canUpgrade = count > 0 && !card.isMaxed && dupes >= DUPES_PER_UPGRADE;

  let badgeHtml = "";
  if (card.rarity === "ultra") {
    badgeHtml = `<span class="dup-badge is-ultra-tier">◆ ULTRA${dupes > 0 ? ` +${dupes}` : ""}</span>`;
  } else if (canUpgrade) {
    badgeHtml = `<span class="dup-badge can-upgrade">⬆️ ${dupes}/5</span>`;
  } else if (card.rarity === "ultra_legendary") {
    badgeHtml = `<span class="dup-badge is-max">${card.isMaxed ? `🌈 MAX${dupes > 0 ? ` +${dupes}` : ""}` : `🌈 ${dupes}/5`}</span>`;
  } else if (card.isMaxed && count > 0) {
    badgeHtml = `<span class="dup-badge">MAX${dupes > 0 ? ` +${dupes}` : ""}</span>`;
  } else if (dupes > 0) {
    badgeHtml = `<span class="dup-badge">${dupes}/5</span>`;
  }

  const evoPct = card.isMaxed ? 100 : Math.min(100, Math.round((dupes / DUPES_PER_UPGRADE) * 100));
  const showEvoBar = count > 0 && !hideStats;

  div.innerHTML = `
    <div class="card-top">
      <div class="card-rating-col">
        <div class="card-rating-left">
          <div class="card-ovr">${hideStats ? "??" : card.ovr}</div>
          <img class="card-flag" src="${getFlagUrl(card.code)}" onerror="window.__ubFlagFallback(this,'${card.code}')" alt="${escapeHtml(card.country)}" loading="lazy" decoding="async" />
        </div>
        <span class="card-season-tag ${card.isNationalFinal ? "is-nf" : ""}">${card.isNationalFinal ? `NF • S${card.season}` : `S${card.season}`}</span>
      </div>
      <div class="card-thumb-wrap">
        ${badgeHtml}
        <img class="card-thumb" src="${imgSrc}" alt="${escapeHtml(card.song)}" loading="lazy" decoding="async" />
        <span class="card-play-badge">PLAY</span>
      </div>
    </div>
    <div class="card-meta">
      <div class="card-artist" title="${escapeHtml(card.artist)}">${escapeHtml(card.artist)}</div>
      <div class="card-song" title="${escapeHtml(card.song)}">${escapeHtml(card.song)}</div>
    </div>
    <div class="card-stats">
      <div class="stat-cell"><div class="stat-val">${hideStats ? "??" : card.mel}</div><div class="stat-lbl">${t("catMelody")}</div></div>
      <div class="stat-cell"><div class="stat-val">${hideStats ? "??" : card.lyr}</div><div class="stat-lbl">${t("catLyrics")}</div></div>
      <div class="stat-cell"><div class="stat-val">${hideStats ? "??" : card.ins}</div><div class="stat-lbl">${t("catStaging")}</div></div>
    </div>
    ${showEvoBar ? `<div class="evo-mini-bar"><div class="evo-mini-fill" style="width:${evoPct}%"></div></div>` : ""}
    <div class="card-footer-badge">
      <span>${card.isNationalFinal && card.nfName ? `${escapeHtml(card.nfName)} ${card.nfPlace ? `#${card.nfPlace}` : "NQ"}` : card.country}</span>
      <span>${getRarityLabel(card.rarity)}</span>
    </div>
  `;

  if (ytId) {
    const thumb = div.querySelector(".card-thumb");
    thumb.addEventListener("error", () => { thumb.src = getFallbackArtwork(card); }, {once:true});
  }
  if (autoFetch && !ytId && !card.needsSync && getEffectiveYouTubeKey()) {
    resolveCardYouTubeId(card).then(foundId => {
      if (foundId) {
        const img = div.querySelector(".card-thumb");
        if (img) img.src = getThumbnailUrl(foundId);
      }
    });
  }

  div.addEventListener("click", (e) => {
    if (onClick) onClick(card, e);
    else openCardDetailModal(CARD_MAP.get(card.id) || rawCard);
  });

  return div;
}

// ---------------- UI Updates ----------------
let _prevDisplayedUc = null;
let _prevDisplayedUd = null;

function spawnCurrencyDeltaFX(pillSelector, diff, sym) {
  if (!diff || document.body.dataset.motionFx !== "1") return;
  const pill = document.querySelector(pillSelector);
  if (!pill) return;
  pill.classList.remove("fx-pop");
  void pill.offsetWidth;
  pill.classList.add("fx-pop");
  const rect = pill.getBoundingClientRect();
  if (!rect.width) return;
  const el = document.createElement("div");
  el.className = `fx-coin-delta ${diff > 0 ? "is-pos" : "is-neg"}`;
  const fmt = Number.isInteger(diff) ? Math.abs(diff).toLocaleString() : Math.abs(diff).toFixed(2);
  el.textContent = `${diff > 0 ? "+" : "−"}${fmt} ${sym}`;
  el.style.left = `${rect.left + rect.width / 2}px`;
  el.style.top = `${rect.bottom + 4}px`;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1100);
}

function updateTopbar() {
  const coinAmt = Number(state.coins || 0);
  const udFmt = Number((state.ud || 0).toFixed(2));
  if (_prevDisplayedUc !== null && _prevDisplayedUc !== coinAmt && isAuthenticatedPlayer()) {
    spawnCurrencyDeltaFX(".uc-pill", coinAmt - _prevDisplayedUc, "UC");
  }
  if (_prevDisplayedUd !== null && Math.abs(_prevDisplayedUd - udFmt) >= 0.005 && isAuthenticatedPlayer()) {
    spawnCurrencyDeltaFX(".ud-pill", Number((udFmt - _prevDisplayedUd).toFixed(2)), "UD");
  }
  _prevDisplayedUc = coinAmt;
  _prevDisplayedUd = udFmt;

  document.getElementById("coin-amount").textContent = `${state.coins} UC`;
  const udEl = document.getElementById("ud-amount");
  if (udEl) udEl.textContent = `${udFmt} UD`;
  const exUc = document.getElementById("ex-uc-bal");
  const exUd = document.getElementById("ex-ud-bal");
  if (exUc) exUc.textContent = `${state.coins} UC`;
  if (exUd) exUd.textContent = `${udFmt} UD`;
  document.getElementById("ex-available").textContent = CURRENT_LANG === "ru"
    ? `Для обмена: ${available(state)/100} UD. Бонусные ${bonus(state)/100} UD тратятся первыми на паки и улучшения.`
    : `Exchangeable: ${available(state)/100} UD. Bonus ${bonus(state)/100} UD is spent first on packs and upgrades.`;
  document.getElementById("mute-btn").textContent = isMuted() ? "SFX OFF" : "SFX ON";

  const adminTab = document.getElementById("nav-admin-btn");
  const settingsBtn = document.getElementById("settings-btn");
  const isAdm = isAdminUser();
  const isSuper = isAdm && isSuperAdminName(state.username);

  adminTab.style.display = isAdm ? "inline-block" : "none";
  if (settingsBtn) settingsBtn.style.display = isAdm ? "inline-block" : "none";
  if (typeof syncNshControlsUI === "function") syncNshControlsUI();

  const roleBadge = document.getElementById("admin-role-badge");
  if (roleBadge) {
    roleBadge.textContent = isSuper ? `СУПЕР-АДМИН • ${state.username}` : `АДМИН • ${state.username}`;
    roleBadge.className = `admin-badge ${isSuper ? "super-badge" : ""}`;
  }

  const userBtn = document.getElementById("user-btn");
  if (state.isLoggedIn) {
    const avHtml = state.avatarDataUrl ? `<img src="${state.avatarDataUrl}" alt="" class="user-btn-avatar" />` : (isAdm ? "👑 " : "👤 ");
    userBtn.innerHTML = isAdm
      ? `${avHtml}${state.username} <span class="admin-badge ${isSuper ? "super-badge" : ""}" style="margin-left:4px">${isSuper ? "OWNER" : "ADMIN"}</span>`
      : `${avHtml}${state.username}`;
  } else {
    userBtn.textContent = t("signIn");
  }
}

function updateHeroStats() {
  const uniqueIds = [...new Set(state.collection)];
  const legOwned = uniqueIds
    .map(id => getEffectiveCard(CARD_MAP.get(id)))
    .filter(c => c && (c.rarity === "legendary" || c.rarity === "ultra_legendary" || c.rarity === "ultra")).length;
  document.getElementById("hero-owned").textContent = `${uniqueIds.length}/${ALL_CARDS.length}`;
  document.getElementById("hero-golds").textContent = legOwned;
  document.getElementById("hero-free-left").textContent = `${getFreeDropsRemaining()}/${FREE_DROP_DAILY_LIMIT}`;
  document.getElementById("hero-wins").textContent = state.wins;
}


// ---------------- MY PACKS (INVENTORY) & SHOP BUYING (v22) ----------------
function buyPackToInventory(pack, { currencyOverride = null } = {}) {
  if (!requireAuthenticated()) return;
  ensureMskDailyFreshness();
  if (pack.isFree) {
    if (getFreeDropsRemaining() <= 0) {
      toast(t("freeLimitToast"));
      renderPacks();
      return;
    }
    state.freeDropsUsed = (state.freeDropsUsed || 0) + 1;
    addDailyQuestProgress("freeDrops", 1);
  } else {
    const pricing = getPackEffectivePricing(pack);
    const useAlt = currencyOverride && pack.altCurrency && currencyOverride === pack.altCurrency;
    const payCur = useAlt ? pack.altCurrency : (pack.currency || "uc");
    const payPrice = useAlt ? pricing.altFinalPrice : pricing.finalPrice;

    if (payCur === "ud") {
      if ((state.ud || 0) < payPrice) {
        toast(t("notEnoughCoins")(`${payPrice} UD`));
        return;
      }
      if (!spend(state, payPrice)) return;
    } else {
      if (state.coins < payPrice) {
        toast(t("notEnoughCoins")(`${payPrice} ${APP_CONFIG.CURRENCY_SYMBOL}`));
        return;
      }
      state.coins -= payPrice;
    }
    addDailyQuestProgress("paidDrops", 1);
  }

  if (!Array.isArray(state.packInventory)) state.packInventory = [];
  state.packInventory.push(pack.id);
  saveState();
  playCoin();
  renderPacks();
  renderMyPacks();
  toast(`Пак «${t(pack.i18nKey) || pack.name}» добавлен в «Мои паки»! (Всего: ${state.packInventory.length})`);
}

function openPackFromInventory(packId) {
  if (!requireAuthenticated()) return;
  if (!Array.isArray(state.packInventory)) state.packInventory = [];
  const idx = state.packInventory.indexOf(packId);
  if (idx === -1) return;
  const pack = PACKS.find(p => p.id === packId);
  if (!pack) return;
  if (!ALL_CARDS.length) return;
  state.packInventory.splice(idx, 1);
  openPack(pack, { free: true, labelOverride: t(pack.i18nKey) || pack.name });
}

function renderMyPacks() {
  const grid = document.getElementById("mypacks-grid");
  const badge = document.getElementById("mypacks-count-badge");
  const inv = Array.isArray(state.packInventory) ? state.packInventory : [];

  if (badge) {
    badge.textContent = String(inv.length);
    badge.style.display = inv.length > 0 ? "inline-flex" : "none";
  }
  const mobBadge = document.getElementById("mob-mypacks-badge");
  if (mobBadge) {
    mobBadge.textContent = String(inv.length);
    mobBadge.style.display = inv.length > 0 ? "inline-flex" : "none";
  }
  if (!grid) return;

  if (!inv.length) {
    grid.innerHTML = `
      <div class="mypacks-empty">
        <h3 style="margin-bottom:8px;color:#fff">${t("myPacksEmptyTitle")}</h3>
        <p style="margin-bottom:14px">${t("myPacksEmptySub")}</p>
        <button class="btn btn-gold" id="mypacks-go-shop-btn">${t("openShopBtn")}</button>
      </div>
    `;
    grid.querySelector("#mypacks-go-shop-btn")?.addEventListener("click", () => {
      document.querySelector('[data-tab="packs"]')?.click();
    });
    return;
  }

  const counts = {};
  inv.forEach(id => { counts[id] = (counts[id] || 0) + 1; });

  const frag = document.createDocumentFragment();
  Object.entries(counts).forEach(([packId, qty]) => {
    const pack = PACKS.find(p => p.id === packId);
    if (!pack) return;
    const box = document.createElement("div");
    box.className = `pack-box pack-${pack.id}`;
    box.style.cursor = "pointer";
    const btnClass = pack.id === "ultra" ? "btn-obsidian" : pack.id === "elite" ? "btn-ultra" : pack.id === "legendary" ? "btn-gold" : "btn-primary";
    box.innerHTML = `
      <div class="pack-foil">
        <img src="./assets/logo.png" alt="the united" class="pack-foil-logo" />
        <div class="pack-foil-tier">${t(pack.i18nKey)}</div>
        <div class="pack-foil-bar">${t("inStock")(qty)}</div>
      </div>
      <h3 class="pack-title">${t(pack.i18nKey) || pack.name} (×${qty})</h3>
      <div class="pack-odds">${pack.oddsLabel}</div>
      <button class="btn ${btnClass} pack-buy-btn">${t("openPackBtn")}</button>
    `;
    box.addEventListener("click", () => openPackFromInventory(pack.id));
    frag.appendChild(box);
  });

  grid.innerHTML = "";
  grid.appendChild(frag);
}

function renderProfileSection() {
  const uniqueIds = [...new Set(state.collection)];
  const squadCards = state.squad.map(id => getEffectiveCard(CARD_MAP.get(id))).filter(Boolean);
  const avgOvr = squadCards.length ? Math.round(squadCards.reduce((s, c) => s + c.ovr, 0) / squadCards.length) : 0;
  const invLen = Array.isArray(state.packInventory) ? state.packInventory.length : 0;

  const uEl = document.getElementById("profile-username");
  const rEl = document.getElementById("profile-role-sub");
  if (uEl) uEl.textContent = state.username || "Гость";
  if (rEl) {
    rEl.textContent = state.isLoggedIn
      ? (isSuperAdminName(state.username) ? "Супер-администратор • Облачное сохранение активно" : isAdminUser() ? "Администратор • Облачное сохранение активно" : "Игрок • Прогресс синхронизирован")
      : "Войдите в аккаунт для сохранения прогресса и мультиплеера.";
  }
  const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  setTxt("prof-owned", `${uniqueIds.length}/${ALL_CARDS.length}`);
  setTxt("prof-packs", String(invLen));
  setTxt("prof-squad-ovr", String(avgOvr));
  setTxt("prof-wins", String(state.wins || 0));

  const avImg = document.getElementById("profile-avatar-img");
  const avFallback = document.getElementById("profile-avatar-fallback");
  const avRemove = document.getElementById("profile-avatar-remove");
  if (avImg && avFallback) {
    if (state.avatarDataUrl) {
      avImg.src = state.avatarDataUrl;
      avImg.style.display = "block";
      avFallback.style.display = "none";
      if (avRemove) avRemove.style.display = "inline-block";
    } else {
      avImg.src = "";
      avImg.style.display = "none";
      avFallback.style.display = "block";
      if (avRemove) avRemove.style.display = "none";
    }
  }
  if (typeof updateProfileRenameUI === "function") updateProfileRenameUI();
}

function bindAvatarUpload() {
  const input = document.getElementById("profile-avatar-input");
  const removeBtn = document.getElementById("profile-avatar-remove");
  const MAX_BYTES = 4 * 1024 * 1024; // 4 MB

  input?.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast(t("avatarNotImage"));
      input.value = "";
      return;
    }
    if (file.size > MAX_BYTES) {
      toast(t("avatarTooBig"));
      input.value = "";
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        // Resize to max 256x256 JPEG/WebP so it fits cleanly in localStorage while accepting up to 4 MB source files
        const MAX_DIM = 160;
        let w = img.width;
        let h = img.height;
        if (w > MAX_DIM || h > MAX_DIM) {
          const ratio = Math.min(MAX_DIM / w, MAX_DIM / h);
          w = Math.round(w * ratio);
          h = Math.round(h * ratio);
        }
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, w, h);
        state.avatarDataUrl = canvas.toDataURL("image/jpeg", 0.78);
        saveState();
        sitePresenceHandle?.updateMeta?.({ userId: CURRENT_USER?.id || null, username: state.username, avatarUrl: state.avatarDataUrl }).catch(() => {});
        homeLbCache = null;
        renderProfileSection();
        renderHomeDashboard({ refreshLeaderboard: true });
        toast(t("avatarUpdated"));
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
    input.value = "";
  });

  removeBtn?.addEventListener("click", () => {
    state.avatarDataUrl = "";
    saveState();
    sitePresenceHandle?.updateMeta?.({ userId: CURRENT_USER?.id || null, username: state.username, avatarUrl: "" }).catch(() => {});
    homeLbCache = null;
    renderProfileSection();
    renderHomeDashboard({ refreshLeaderboard: true });
    toast(t("avatarRemoved"));
  });
}

function getDropSelectableCards() {
  state.squad = normalizeSquadArray(state.squad);
  const seen = new Set();
  const squadCards = state.squad
    .filter(id => id && !seen.has(id) && (seen.add(id), true))
    .map(id => getEffectiveCard(CARD_MAP.get(id)))
    .filter(Boolean)
    .sort((a, b) => b.ovr - a.ovr)
    .slice(0, 5);
  if (squadCards.length) return squadCards;
  const uniqueOwned = [...new Set(state.collection)]
    .map(id => getEffectiveCard(CARD_MAP.get(id)))
    .filter(Boolean)
    .sort((a, b) => b.ovr - a.ovr)
    .slice(0, 5);
  return uniqueOwned;
}

function renderDropSquadPicker() {
  const listEl = document.getElementById("drop-squad-list");
  const wrapEl = document.getElementById("drop-squad-picker");
  if (!listEl) return;

  if (wrapEl) {
    wrapEl.classList.toggle("is-picking", dropGame.phase === "break");
    wrapEl.classList.toggle("is-locked", dropGame.phase === "playing");
  }

  const pickCards = getDropSelectableCards();
  if (!pickCards.length) {
    listEl.innerHTML = `<div style="grid-column:1/-1;font-size:0.82rem;color:var(--muted)">${t("dropEmptySquad")}</div>`;
    return;
  }

  const maxOvr = Math.max(...pickCards.map(c => c.ovr));
  const usedList = Array.isArray(dropGame.usedCardIds) ? dropGame.usedCardIds : [];
  const frag = document.createDocumentFragment();
  pickCards.forEach(card => {
    const isTop = card.ovr === maxOvr;
    const isSel = dropGame.track && dropGame.track.id === card.id;
    const usedIdx = usedList.indexOf(card.id);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `drop-squad-chip ${isTop ? "is-top-ovr" : ""} ${isSel ? "selected" : ""} ${usedIdx !== -1 ? "is-used" : ""}`;
    btn.innerHTML = `
      ${isTop ? `<span class="drop-squad-top-badge">★ TOP OVR</span>` : ""}
      ${usedIdx !== -1 ? `<span class="drop-squad-used-badge">R${usedIdx + 1}</span>` : ""}
      <div class="drop-squad-ovr">${card.ovr}</div>
      <div class="drop-squad-meta">
        <div class="drop-squad-artist">${escapeHtml(card.artist)}</div>
        <div class="drop-squad-song">${escapeHtml(card.song)}</div>
      </div>
    `;
    btn.addEventListener("click", () => {
      if (dropGame.phase === "playing") {
        toast("Дождитесь 10-секундного перерыва, чтобы выбрать карту на следующий раунд.");
        return;
      }
      primeDropAudioInGesture?.();
      dropGame.track = card;
      const rInfo = DROP_ROUNDS[dropGame.roundIndex] || DROP_ROUNDS[0];
      const titleEl = document.getElementById("drop-track-title");
      if (titleEl) titleEl.textContent = `R${rInfo.num} (${rInfo.name}): ${card.artist} — ${card.song} (${card.ovr} OVR)`;
      if (dropGame.phase === "break") {
        activeRoom?.sendPick?.({
          round: rInfo.num,
          artist: card.artist,
          song: card.song,
          ovr: card.ovr,
          country: card.country
        });
        updateDropPhaseBanner();
      }
      renderDropSquadPicker();
      toast(`Карта выбрана на раунд ${rInfo.num}: ${card.artist} — ${card.song}`);
    });
    frag.appendChild(btn);
  });

  listEl.innerHTML = "";
  listEl.appendChild(frag);
}

// ---------------- UNITED PACKS STORE ----------------
function buyUdBundle(bundle) {
  if (!requireAuthenticated()) return;
  if (!bundle) return;
  const { finalUcCost } = getUdBundleEffectivePricing(bundle);
  if (state.coins < finalUcCost) {
    toast(t("notEnoughCoins")(`${finalUcCost} ${APP_CONFIG.CURRENCY_SYMBOL}`));
    return;
  }
  if (!purchase(state, bundle.ud, finalUcCost)) return;
  saveState();
  playCoin();
  renderUdBundles();
  toast(t("udBundleBoughtToast")(bundle.ud, finalUcCost));
}

function renderUdBundles() {
  const grid = document.getElementById("ud-bundles-grid");
  if (!grid) return;
  const frag = document.createDocumentFragment();

  UD_BUNDLES.forEach(bundle => {
    const pricing = getUdBundleEffectivePricing(bundle);
    const card = document.createElement("article");
    card.className = `ud-bundle-card ${bundle.featured ? "is-featured" : ""}`;
    const saved = bundle.normalUc - pricing.finalUcCost;
    const totalPct = Math.round((1 - pricing.finalUcCost / bundle.normalUc) * 100);
    const tagHtml = bundle.tagKey ? `<span class="ud-tag-pill">${escapeHtml(t(bundle.tagKey))}</span>` : "";
    const promoPill = pricing.promoDiscountPct > 0 ? `<span class="ud-discount-pill" style="background:#ef4444;border-color:#ef4444;color:#fff">АКЦИЯ -${pricing.promoDiscountPct}%</span>` : "";

    card.innerHTML = `
      <div class="ud-bundle-badges">
        <span class="ud-discount-pill">-${totalPct}%</span>
        ${promoPill}
        ${tagHtml}
      </div>
      <div class="ud-bundle-visual">
        <img src="./assets/bill-ud.svg" alt="UD" class="ud-bundle-bill" />
        <span class="ud-bundle-amount">+${bundle.ud} UD</span>
      </div>
      <div class="ud-bundle-price-row">
        <span class="ud-bundle-old-price">${bundle.normalUc.toLocaleString()} UC</span>
        <span class="ud-bundle-new-price">${pricing.finalUcCost.toLocaleString()} UC</span>
      </div>
      <div class="ud-bundle-save">${saved/100} UD · ${CURRENT_LANG==="ru"?"бонус только для паков и улучшений":"bonus for packs and upgrades only"}</div>
      <button class="btn ${bundle.featured ? "btn-gold" : "btn-success"} pack-buy-btn" type="button">
        ${escapeHtml(t("buyFor")(pricing.finalUcCost.toLocaleString(), APP_CONFIG.CURRENCY_SYMBOL))}
      </button>
    `;
    card.querySelector("button").addEventListener("click", () => buyUdBundle(bundle));
    frag.appendChild(card);
  });

  grid.innerHTML = "";
  grid.appendChild(frag);
}

function renderPacks() {
  renderShopPromoBanner();
  const grid = document.getElementById("packs-grid");
  const frag = document.createDocumentFragment();
  const freeLeft = getFreeDropsRemaining();

  PACKS.forEach(pack => {
    if (pack.eventOnly === "ny_2027" && !isNewYearEventActive()) return;
    const pricing = getPackEffectivePricing(pack);
    const hasSale = !pack.isFree && pricing.discountPct > 0;
    const box = document.createElement("div");
    box.className = `pack-box pack-${pack.id} ${hasSale ? "has-promo" : ""}`;
    const btnClass = pack.id === "ultra" ? "btn-obsidian" : pack.id === "elite" ? "btn-ultra" : pack.id === "legendary" ? "btn-gold" : pack.isFree ? "btn-success" : "btn-primary";
    const priceSym = pack.currency === "ud" ? "UD" : APP_CONFIG.CURRENCY_SYMBOL;

    const actionsHtml = pack.altPrice
      ? `
        <div class="pack-dual-buy">
          <button class="btn ${btnClass}" type="button" data-buy-cur="${pack.currency}">${hasSale ? `<span class="price-old">${pricing.origPrice}</span>${pricing.finalPrice} UD` : `${pack.price} UD`}</button>
          <button class="btn btn-gold" type="button" data-buy-cur="${pack.altCurrency}">${hasSale ? `<span class="price-old">${pricing.altOrigPrice.toLocaleString()}</span>${pricing.altFinalPrice.toLocaleString()} UC` : `${pack.altPrice.toLocaleString()} UC`}</button>
        </div>
      `
      : `
        <button class="btn ${btnClass} pack-buy-btn" type="button" ${pack.isFree && freeLeft <= 0 ? "disabled" : ""}>
          ${pack.isFree
            ? (freeLeft > 0 ? t("claimToMyPacks")(freeLeft, FREE_DROP_DAILY_LIMIT) : t("dailyLimitReached"))
            : hasSale
              ? `<span class="price-old">${pricing.origPrice.toLocaleString()}</span>${pricing.finalPrice.toLocaleString()} ${priceSym}`
              : t("buyFor")(pack.price, priceSym)}
        </button>
      `;

    box.innerHTML = `
      ${hasSale ? `<span class="pack-sale-badge">-${pricing.discountPct}%</span>` : ""}
      <div class="pack-foil">
        <img src="./assets/logo.png" alt="the united" class="pack-foil-logo" />
        <div class="pack-foil-tier">${t(pack.i18nKey)}</div>
        <div class="pack-foil-bar">${t("cardsInside")(pack.count)}</div>
      </div>
      <h3 class="pack-title">${t(pack.i18nKey) || pack.name}</h3>
      ${pack.isFree ? `<span class="free-limit-pill">${t("mskFreeBadge")(freeLeft, FREE_DROP_DAILY_LIMIT)}</span>` : `<span class="pack-meta-pill">${t("sealedCards")(pack.count)}</span>`}
      <div class="pack-odds">${pack.oddsLabel}</div>
      ${actionsHtml}
    `;

    if (pack.altPrice) {
      box.querySelectorAll("[data-buy-cur]").forEach(b => {
        b.addEventListener("click", () => buyPackToInventory(pack, { currencyOverride: b.dataset.buyCur }));
      });
    } else {
      box.querySelector("button").addEventListener("click", () => buyPackToInventory(pack));
    }
    frag.appendChild(box);
  });

  grid.innerHTML = "";
  grid.appendChild(frag);
  renderUdBundles();
}

function rollRarity(weights) {
  const r = Math.random() * 100;
  let acc = 0;
  for (const [rarity, w] of Object.entries(weights)) {
    acc += w;
    if (r <= acc) return rarity;
  }
  return Object.keys(weights)[0] || "common";
}

function openPack(pack, { free = false, labelOverride = null } = {}) {
  if (!requireAuthenticated()) return;
  ensureMskDailyFreshness();

  if (pack.isFree && !free) {
    if (getFreeDropsRemaining() <= 0) {
      toast("Лимит 50 бесплатных Паков на сегодня исчерпан! Сброс в 00:00 МСК.");
      renderPacks();
      return;
    }
    state.freeDropsUsed = (state.freeDropsUsed || 0) + 1;
    addDailyQuestProgress("freeDrops", 1);
  } else if (!free) {
    const pricing = getPackEffectivePricing(pack);
    if (pack.currency === "ud") {
      if ((state.ud || 0) < pricing.finalPrice) {
        toast(`Need ${pricing.finalPrice} UD! Swap UC to UD in the top bar.`);
        return;
      }
      if (!spend(state, pricing.finalPrice)) return;
    } else {
      if (state.coins < pricing.finalPrice) {
        toast(`Not enough ${APP_CONFIG.CURRENCY_NAME}!`);
        return;
      }
      state.coins -= pricing.finalPrice;
    }
    addDailyQuestProgress("paidDrops", 1);
  }

  lastOpenedPack = free ? null : pack;

  const pulled = [];
  const counts = new Map(Object.entries(getCollectionCounts()));
  for (let i = 0; i < pack.count; i++) {
    const targetRarity = rollRarity(pack.weights);
    let pool = targetRarity === "ultra"
      ? ALL_CARDS.filter(c => (c.baseRarity || c.rarity) === "legendary" || (c.baseRarity || c.rarity) === "ultra")
      : targetRarity === "ultra_legendary"
        ? ALL_CARDS.filter(c => (c.baseRarity || c.rarity) === "legendary" || (c.baseRarity || c.rarity) === "ultra_legendary")
        : ALL_CARDS.filter(c => (c.baseRarity || c.rarity) === targetRarity);
    if (!pool.length) pool = ALL_CARDS;
    const picked = drawCard(pool, counts);
    const prevCount = counts.get(picked.id) || 0;
    counts.set(picked.id, prevCount + 1);
    state.collection.push(picked.id);
    if (targetRarity === "ultra") {
      if (!state.cardUpgrades) state.cardUpgrades = {};
      const baseEff = getEffectiveCard(picked, { usePlayerUpgrade: false });
      state.cardUpgrades[picked.id] = baseEff.maxSteps;
    } else if (targetRarity === "ultra_legendary") {
      if (!state.cardUpgrades) state.cardUpgrades = {};
      const baseEff = getEffectiveCard(picked, { usePlayerUpgrade: false });
      const curStep = state.cardUpgrades[picked.id] || 0;
      const ulStep = Math.max(0, RARITY_ORDER.indexOf("ultra_legendary") - RARITY_ORDER.indexOf(baseEff.baseRarity));
      state.cardUpgrades[picked.id] = Math.max(curStep, Math.min(baseEff.maxSteps, ulStep));
    }
    pulled.push({ card: picked, pulledRarity: targetRarity, isDuplicate: prevCount > 0, newCount: prevCount + 1 });
  }

  if (pack.id === "new_year") {
    recordNewYearPackOpened(1);
  }
  if (typeof trackUnitedPassAction === "function") {
    trackUnitedPassAction("packsOpened", 1);
    trackUnitedPassAction("cardsPulled", pulled.length);
  }
  saveState();
  renderPacks();
  renderCollection();
  openFlipStage(pack, pulled, { free, labelOverride });
}

function playPackRipSequence(pack, onComplete) {
  const stage = document.getElementById("pack-stage");
  const title = document.getElementById("pack-stage-title");
  const subtitle = document.getElementById("pack-stage-sub");
  const row = document.getElementById("pack-flip-row");
  const revealAllBtn = document.getElementById("pack-reveal-all-btn");
  const doneBtn = document.getElementById("pack-done-btn");
  const againBtn = document.getElementById("pack-again-btn");

  title.textContent = t(pack.i18nKey) || pack.name;
  subtitle.textContent = t("ripPrompt");
  revealAllBtn.style.display = "none";
  againBtn.style.display = "none";
  doneBtn.style.display = "none";
  doneBtn.disabled = true;

  row.innerHTML = `
    <div style="display:flex;flex-direction:column;align-items:center;gap:14px">
      <div class="rip-stage pack-${pack.id}">
        <div class="rip-flash"></div>
        <div class="rip-pack" role="button" tabindex="0" aria-label="Открыть пак">
          <div class="rip-half rip-top">
            <div class="rip-crimp-top"></div>
            <img src="./assets/logo.png" alt="the united" class="pack-foil-logo" />
          </div>
          <div class="rip-seam"></div>
          <div class="rip-half rip-bottom">
            <div class="pack-foil-tier">${t(pack.i18nKey)}</div>
            <div class="pack-foil-bar">${t("cardsInside")(pack.count)}</div>
            <div class="rip-crimp-bottom"></div>
          </div>
        </div>
      </div>
      <div class="rip-tap-hint">${t("ripTapHint")}</div>
      <button type="button" class="btn btn-gold" id="rip-open-now-btn" style="padding:11px 28px;font-size:0.95rem">${t("ripOpenNowBtn")}</button>
    </div>
  `;

  stage.classList.add("open");
  const ripEl = row.querySelector(".rip-pack");
  const flashEl = row.querySelector(".rip-flash");
  const openNowBtn = row.querySelector("#rip-open-now-btn");
  let ripped = false;

  const doRip = () => {
    if (ripped) return;
    ripped = true;
    if (openNowBtn) openNowBtn.disabled = true;
    playFlip();
    ripEl.classList.add("ripping");
    flashEl.classList.add("active");
    setTimeout(() => {
      doneBtn.style.display = "inline-block";
      onComplete();
    }, 650);
  };

  ripEl.addEventListener("click", doRip);
  openNowBtn?.addEventListener("click", doRip);
  ripEl.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") doRip(); });
}

function openFlipStage(pack, pulledItems, { free = false, labelOverride = null } = {}) {
  playPackRipSequence(pack, () => renderFlipCards(pack, pulledItems, { free, labelOverride }));
}

function renderFlipCards(pack, pulledItems, { free = false, labelOverride = null } = {}) {
  const stage = document.getElementById("pack-stage");
  const title = document.getElementById("pack-stage-title");
  const subtitle = document.getElementById("pack-stage-sub");
  const row = document.getElementById("pack-flip-row");
  const revealAllBtn = document.getElementById("pack-reveal-all-btn");
  const doneBtn = document.getElementById("pack-done-btn");
  const againBtn = document.getElementById("pack-again-btn");

  title.textContent = labelOverride || t(pack.i18nKey) || pack.name;
  subtitle.textContent = pulledItems.length === 1
    ? t("packStageSingle")
    : t("packStageMulti");
  row.innerHTML = "";
  row.classList.toggle("is-large-pack", pulledItems.length > 5);
  doneBtn.disabled = true;
  revealAllBtn.style.display = pulledItems.length > 1 ? "inline-block" : "none";
  againBtn.style.display = "none";

  let flippedCount = 0;
  const wraps = [];

  const checkAllFlipped = () => {
    if (flippedCount >= pulledItems.length) {
      const dupesFound = pulledItems.filter(x => x.isDuplicate).length;
      subtitle.textContent = dupesFound > 0
        ? `Открыто! Повторок в этом паке: ${dupesFound} (собери 5 повторок для повышения редкости!)`
        : "Все карты открыты и добавлены в вашу коллекцию!";
      doneBtn.disabled = false;
      revealAllBtn.style.display = "none";

      if (!free && lastOpenedPack) {
        if (lastOpenedPack.isFree) {
          const left = getFreeDropsRemaining();
          if (left > 0) {
            againBtn.style.display = "inline-block";
            againBtn.textContent = `⭐ Ещё бесплатный (${left}/${FREE_DROP_DAILY_LIMIT})`;
          }
        } else {
          againBtn.style.display = "inline-block";
          againBtn.textContent = `Открыть ещё (${getPackEffectivePricing(pack).finalPrice} ${pack.currency === "ud" ? "UD" : APP_CONFIG.CURRENCY_SYMBOL})`;
        }
      }
    }
  };

  pulledItems.forEach(({ card, newCount }, index) => {
    const effCard = getEffectiveCard(card);
    const wrap = document.createElement("div");
    wrap.className = "flip-card-wrap";
    wrap.style.animationDelay = `${index * 110}ms`;

    const inner = document.createElement("div");
    inner.className = "flip-card-inner";

    const back = document.createElement("div");
    back.className = `flip-face flip-back hint-${effCard.rarity}`;
    back.innerHTML = `
      <img src="./assets/logo.png" alt="the united" class="flip-back-logo" />
      <div class="flip-back-tap">Нажмите, чтобы открыть</div>
    `;

    const front = document.createElement("div");
    front.className = "flip-face flip-front";
    front.appendChild(createCardElement(card, {
      count: newCount,
      onClick: (c, e) => {
        if (!wrap.classList.contains("flipped")) return;
        e.stopPropagation();
        openCardDetailModal(CARD_MAP.get(c.id) || card);
      }
    }));

    inner.appendChild(back);
    inner.appendChild(front);
    wrap.appendChild(inner);

    const flipThisCard = ({ skipWalkout = false } = {}) => {
      if (wrap.classList.contains("flipped")) return;
      wrap.classList.add("flipped");
      playFlip();
      flippedCount++;
      const frontCardEl = front.querySelector(".tusc-card");
      if (frontCardEl) {
        setTimeout(() => animateCardNumbers(frontCardEl, effCard, { duration: 720 }), 170);
      }
      if (!skipWalkout) {
        if (effCard.rarity === "ultra") {
          setTimeout(() => triggerUltraWalkout(effCard), 260);
        } else if (card.rarity === "legendary" || effCard.rarity === "ultra_legendary") {
          setTimeout(() => triggerWalkout(effCard, {
            title: effCard.rarity === "ultra_legendary" ? t("walkoutUltra") : t("walkoutLegendary"),
            ultra: effCard.rarity === "ultra_legendary"
          }), 300);
        }
      }
      checkAllFlipped();
    };

    wrap.addEventListener("click", () => flipThisCard());
    wrap.tabIndex = 0;
    wrap.setAttribute("role","button");
    wrap.setAttribute("aria-label",t("openPackBtn"));
    wrap.addEventListener("keydown", e => {
      if (e.target === wrap && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        flipThisCard();
      }
    });
    wrap.__flip = flipThisCard;
    wraps.push({ wrap, card, effCard });
    row.appendChild(wrap);
  });

  revealAllBtn.onclick = () => {
    let bestToShow = null;
    const rankOf = (r) => r === "ultra" ? 3 : r === "ultra_legendary" ? 2 : r === "legendary" ? 1 : 0;
    const stagger = wraps.length > 5 ? 95 : 140;
    wraps.forEach(({ wrap, card, effCard }, i) => {
      if (!wrap.classList.contains("flipped")) {
        const r = Math.max(rankOf(effCard.rarity), rankOf(card.rarity));
        if (r > 0 && (!bestToShow || r > rankOf(bestToShow.rarity))) bestToShow = effCard;
        setTimeout(() => wrap.__flip({ skipWalkout: true }), i * stagger);
      }
    });
    if (bestToShow) {
      setTimeout(() => {
        if (bestToShow.rarity === "ultra") {
          triggerUltraWalkout(bestToShow);
        } else {
          triggerWalkout(bestToShow, {
            title: bestToShow.rarity === "ultra_legendary" ? t("walkoutUltra") : t("walkoutLegendary"),
            ultra: bestToShow.rarity === "ultra_legendary"
          });
        }
      }, wraps.length * stagger + 220);
    }
  };

  doneBtn.onclick = () => stage.classList.remove("open");
  againBtn.onclick = () => {
    stage.classList.remove("open");
    if (lastOpenedPack) openPack(lastOpenedPack);
  };

  stage.classList.add("open");
}

function triggerWalkout(card, { title = "🌟 ЛЕГЕНДАРНАЯ КАРТА 🌟", ultra = false } = {}, onDone = null) {
  playGoldWalkout();
  const overlay = document.getElementById("walkout-overlay");
  const titleEl = document.getElementById("walkout-title");
  const slot = document.getElementById("walkout-card-slot");
  const sub = document.getElementById("walkout-sub");

  overlay.classList.toggle("ultra-mode", Boolean(ultra));
  titleEl.textContent = title;
  slot.innerHTML = "";
  const walkCardEl = createCardElement(card, { applyUpgrade: false, onClick: () => {} });
  slot.appendChild(walkCardEl);
  animateCardNumbers(walkCardEl, card, { duration: 920 });
  sub.textContent = `${card.country} • TUSC #${card.season} • ${card.artist} — ${card.song} (${card.ovr} OVR)`;
  overlay.classList.add("active");

  document.getElementById("walkout-continue").onclick = () => {
    overlay.classList.remove("active");
    if (onDone) onDone();
  };
}

let ultraWalkoutTimers = [];
function clearUltraWalkoutTimers() {
  ultraWalkoutTimers.forEach(id => clearTimeout(id));
  ultraWalkoutTimers = [];
}

function triggerUltraWalkout(card, { subtitlePrefix = "" } = {}, onDone = null) {
  const overlay = document.getElementById("ultra-walkout-overlay");
  if (!overlay || !card) {
    return triggerWalkout(card, { title: "ULTRA", ultra: true }, onDone);
  }
  clearUltraWalkoutTimers();
  playUltraWalkout();

  const flashEl = document.getElementById("ultra-wk-flash");
  const seasonEl = document.getElementById("ultra-wk-season");
  const flagEl = document.getElementById("ultra-wk-flag");
  const countryEl = document.getElementById("ultra-wk-country");
  const ovrEl = document.getElementById("ultra-wk-ovr");
  const melEl = document.getElementById("ultra-wk-mel");
  const lyrEl = document.getElementById("ultra-wk-lyr");
  const insEl = document.getElementById("ultra-wk-ins");
  const fullSlot = document.getElementById("ultra-wk-full-slot");
  const subEl = document.getElementById("ultra-wk-sub");
  const skipBtn = document.getElementById("ultra-wk-skip");
  const contBtn = document.getElementById("ultra-wk-continue");

  // Reset state
  overlay.classList.remove("phase-1", "phase-2", "phase-3", "phase-4", "phase-5");
  if (flashEl) flashEl.classList.remove("burst");
  if (seasonEl) seasonEl.textContent = card.isNationalFinal ? `NF • S${card.season}` : `S${card.season}`;
  if (flagEl) {
    flagEl.src = getFlagUrl(card.code);
    flagEl.alt = card.country || "";
    flagEl.onerror = () => window.__ubFlagFallback(flagEl, card.code);
  }
  if (countryEl) countryEl.textContent = card.country || "";
  if (ovrEl) ovrEl.textContent = "0";
  if (melEl) melEl.textContent = "0";
  if (lyrEl) lyrEl.textContent = "0";
  if (insEl) insEl.textContent = "0";
  if (fullSlot) fullSlot.innerHTML = "";

  const prefixTxt = subtitlePrefix ? `${subtitlePrefix} • ` : "";
  if (subEl) {
    subEl.textContent = `${prefixTxt}${card.country} • TUSC #${card.season} • ${card.artist} — ${card.song} (${card.ovr} OVR)`;
  }

  const showFinalCard = () => {
    clearUltraWalkoutTimers();
    overlay.classList.remove("phase-1", "phase-2", "phase-3", "phase-4");
    overlay.classList.add("phase-5");
    if (flashEl) {
      flashEl.classList.remove("burst");
      void flashEl.offsetWidth;
      flashEl.classList.add("burst");
    }
    if (fullSlot) {
      fullSlot.innerHTML = "";
      const fullCardEl = createCardElement(card, { applyUpgrade: false, onClick: () => {} });
      fullSlot.appendChild(fullCardEl);
      animateCardNumbers(fullCardEl, card, { duration: 780 });
    }
  };

  overlay.classList.add("active");
  // Phase 1: Giant ULTRA title
  requestAnimationFrame(() => overlay.classList.add("phase-1"));

  // Phase 2: Black & dark-gray Card Base appears
  ultraWalkoutTimers.push(setTimeout(() => {
    overlay.classList.remove("phase-1");
    overlay.classList.add("phase-2");
    playFlip();
  }, 1050));

  // Phase 3: Flag & Country Name reveal
  ultraWalkoutTimers.push(setTimeout(() => {
    overlay.classList.remove("phase-2");
    overlay.classList.add("phase-3");
    playFlip();
  }, 2050));

  // Phase 4: Category numbers roll up (115-125)
  ultraWalkoutTimers.push(setTimeout(() => {
    overlay.classList.remove("phase-3");
    overlay.classList.add("phase-4");
    animateNumberEl(ovrEl, card.ovr, { duration: 900, delay: 40 });
    animateNumberEl(melEl, card.mel, { duration: 800, delay: 140 });
    animateNumberEl(lyrEl, card.lyr, { duration: 800, delay: 280 });
    animateNumberEl(insEl, card.ins, { duration: 800, delay: 420 });
  }, 3050));

  // Phase 5: Flash + Full ULTRA card unlock
  ultraWalkoutTimers.push(setTimeout(() => {
    showFinalCard();
  }, 4450));

  if (skipBtn) skipBtn.onclick = () => showFinalCard();
  if (contBtn) {
    contBtn.onclick = () => {
      clearUltraWalkoutTimers();
      overlay.classList.remove("active", "phase-1", "phase-2", "phase-3", "phase-4", "phase-5");
      if (onDone) onDone();
    };
  }
}

// ---------------- QUESTS RENDERING & CLAIMING ----------------
function renderQuests() {
  ensureMskDailyFreshness();
  const { timeStr } = getMoscowNowParts();
  const infoEl = document.getElementById("quests-msk-info");
  if (infoEl) infoEl.textContent = `🕒 ${t("mskNow")(timeStr)} • ${t("mskReset")}`;

  // All Daily Quests Completion Bonus (+1 Epic Pack)
  const dailyDoneCount = DAILY_QUESTS.filter(q => (state.quests.dailyProgress[q.key] || 0) >= q.target).length;
  const dailyTotal = DAILY_QUESTS.length;
  const bonusClaimed = Boolean(state.quests.dailyAllBonusClaimed);
  const bonusReady = dailyDoneCount >= dailyTotal && !bonusClaimed;
  const bonusBox = document.getElementById("daily-all-bonus-box");
  const bonusSub = document.getElementById("daily-all-bonus-sub");
  const bonusBar = document.getElementById("daily-all-bonus-bar");
  const bonusBtn = document.getElementById("daily-all-bonus-btn");

  if (bonusBox) {
    bonusBox.classList.toggle("is-ready", bonusReady);
    bonusBox.classList.toggle("is-claimed", bonusClaimed);
  }
  if (bonusSub) {
    const fmt = t("dailyAllBonusProg");
    bonusSub.textContent = typeof fmt === "function" ? fmt(dailyDoneCount, dailyTotal) : `${dailyDoneCount} / ${dailyTotal}`;
  }
  if (bonusBar) {
    bonusBar.style.width = `${Math.round((dailyDoneCount / Math.max(1, dailyTotal)) * 100)}%`;
  }
  if (bonusBtn) {
    bonusBtn.disabled = !bonusReady;
    bonusBtn.textContent = bonusClaimed ? t("dailyAllBonusClaimed") : t("dailyAllBonusBtn");
    bonusBtn.onclick = () => {
      if (!requireAuthenticated() || !bonusReady) return;
      state.quests.dailyAllBonusClaimed = true;
      if (!Array.isArray(state.packInventory)) state.packInventory = [];
      state.packInventory.push("epic");
      saveState();
      playWin();
      renderQuests();
      toast(t("dailyAllBonusToast"));
    };
  }

  const renderList = (gridId, list, isDaily) => {
    const grid = document.getElementById(gridId);
    if (!grid) return;
    const frag = document.createDocumentFragment();

    list.forEach(q => {
      const qTitle = q.titleKey ? t(q.titleKey) : q.title;
      const qDesc = q.descKey ? t(q.descKey) : q.desc;
      const current = isDaily ? (state.quests.dailyProgress[q.key] || 0) : q.getVal();
      const clamped = Math.min(q.target, current);
      const claimed = isDaily
        ? state.quests.dailyClaimed.includes(q.id)
        : state.quests.milestoneClaimed.includes(q.id);
      const ready = !claimed && current >= q.target;
      const pct = Math.round((clamped / q.target) * 100);

      const el = document.createElement("div");
      el.className = `quest-card ${ready ? "ready" : ""} ${claimed ? "claimed" : ""}`;
      el.innerHTML = `
        <div class="quest-top">
          <div>
            <div class="quest-title">${escapeHtml(qTitle)}</div>
            <div class="quest-desc">${escapeHtml(qDesc)}</div>
          </div>
          <span class="quest-reward">+${q.reward} UC</span>
        </div>
        <div class="quest-bar-track"><div class="quest-bar-fill" style="width:${pct}%"></div></div>
        <div class="quest-footer">
          <span>${escapeHtml(t("questProgress"))}: <strong>${clamped} / ${q.target}</strong></span>
          ${claimed
            ? `<span style="color:#86efac;font-weight:800">✓ ${escapeHtml(t("questClaimed"))}</span>`
            : ready
              ? `<button class="btn btn-sm btn-success">${escapeHtml(t("questClaimBtn")(q.reward))}</button>`
              : `<span>${escapeHtml(t("questInProgress"))}</span>`}
        </div>
      `;

      el.querySelector("button")?.addEventListener("click", () => {
        if (!requireAuthenticated()) return;
        if (isDaily) state.quests.dailyClaimed.push(q.id);
        else state.quests.milestoneClaimed.push(q.id);
        state.coins += q.reward;
        saveState();
        playCoin();
        renderQuests();
        toast(t("questToast")(qTitle, q.reward));
      });

      frag.appendChild(el);
    });

    grid.innerHTML = "";
    grid.appendChild(frag);
  };

  renderList("daily-quests-grid", DAILY_QUESTS, true);
  renderList("milestone-quests-grid", MILESTONE_QUESTS, false);
}

// ---------------- DAILY GIFTS BY MOSCOW TIME ----------------
function updateMskClockUI() {
  const { timeStr, h, m, s } = getMoscowNowParts();
  const secsLeft = (24 * 3600) - (h * 3600 + m * 60 + s);
  const rh = String(Math.floor(secsLeft / 3600)).padStart(2, "0");
  const rm = String(Math.floor((secsLeft % 3600) / 60)).padStart(2, "0");
  const rs = String(secsLeft % 60).padStart(2, "0");

  const nowEl = document.getElementById("msk-clock-now");
  const cdEl = document.getElementById("msk-countdown");
  const homeCdEl = document.getElementById("home-msk-countdown");
  if (nowEl) nowEl.textContent = `🕒 ${t("mskNow")(timeStr)}`;
  if (cdEl) cdEl.textContent = t("mskCountdown")(`${rh}:${rm}:${rs}`);
  if (homeCdEl) homeCdEl.textContent = t("mskCountdown")(`${rh}:${rm}:${rs}`);
}

function renderDailyGiftsModal() {
  const grid = document.getElementById("daily-grid");
  const claimBtn = document.getElementById("claim-daily-btn");
  const { alreadyClaimed, currentDay } = getNextDailyGiftInfo();

  const frag = document.createDocumentFragment();
  DAILY_GIFTS.forEach(gift => {
    const isClaimed = alreadyClaimed ? gift.day <= currentDay : gift.day < currentDay;
    const isToday = !alreadyClaimed && gift.day === currentDay;

    const card = document.createElement("div");
    card.className = `daily-day-card ${gift.day === 7 ? "day-7" : ""} ${isClaimed ? "claimed" : ""} ${isToday ? "today" : ""}`;
    const statusText = isClaimed ? "✓ Получено" : isToday ? "Доступно сейчас!" : `День ${gift.day}`;

    const dTitle = gift.day === 7 ? t("dailyDay7Title") : gift.coins ? t("dailyCoinsTitle")(gift.coins) : t(PACKS.find(p => p.id === gift.packId)?.i18nKey || "packRare");
    const dDesc = gift.day === 7 ? t("dailyDay7Desc") : gift.packId ? t("dailyPackDesc")(3) : t("dailyCoinsDesc");
    const stText = isClaimed ? t("claimedLabel") : isToday ? t("availableNow") : t("dayN")(gift.day);
    card.innerHTML = `
      <span class="daily-day-num">${t("dayN")(gift.day)}</span>
      <div class="daily-day-title">${dTitle}</div>
      <div class="daily-day-desc">${dDesc}</div>
      <span class="daily-status-pill">${stText}</span>
    `;
    frag.appendChild(card);
  });

  grid.innerHTML = "";
  grid.appendChild(frag);
  updateMskClockUI();

  if (alreadyClaimed) {
    claimBtn.disabled = true;
    claimBtn.textContent = t("dailyClaimed");
  } else {
    const todayGift = DAILY_GIFTS[currentDay - 1];
    claimBtn.disabled = false;
    claimBtn.textContent = `${t("claimDaily")} (${t("dayN")(currentDay)})`;
  }
}

function claimDailyGift() {
  if (!requireAuthenticated()) return;
  const { dateKey } = getMoscowNowParts();
  const { alreadyClaimed, currentDay, nextStreak } = getNextDailyGiftInfo();
  if (alreadyClaimed) {
    toast("Вы уже забрали сегодняшний подарок по МСК! Новый откроется в 00:00 МСК.");
    return;
  }

  const gift = DAILY_GIFTS[currentDay - 1];
  state.lastDailyMsk = dateKey;
  state.dailyStreak = nextStreak;

  const rewardsLog = [];
  if (gift.coins) {
    state.coins += gift.coins;
    rewardsLog.push(`+${gift.coins} ${APP_CONFIG.CURRENCY_SYMBOL}`);
  }

  saveState();
  playCoin();
  renderDailyGiftsModal();

  if (gift.packId) {
    const packObj = PACKS.find(p => p.id === gift.packId);
    document.getElementById("daily-modal").classList.remove("open");
    stopMskClock();
    if (packObj) {
      openPack(packObj, { free: true, labelOverride: `🎁 Подарок дня #${currentDay}: ${packObj.name}` });
    }
    if (rewardsLog.length) toast(`🎁 Подарок дня #${currentDay}: ${rewardsLog.join(" + ")} и бесплатный Пак!`);
  } else {
    toast(`🎁 Подарок дня #${currentDay} получен: ${rewardsLog.join(" + ")}!`);
  }
}

function startMskClock() {
  stopMskClock();
  updateMskClockUI();
  mskTimerHandle = setInterval(updateMskClockUI, 1000);
}

function stopMskClock() {
  if (mskTimerHandle) {
    clearInterval(mskTimerHandle);
    mskTimerHandle = null;
  }
}

// ---------------- Collection (Batched DocumentFragment) ----------------
function renderRemix(counts) {
  const box = document.getElementById("remix");
  const ru = CURRENT_LANG === "ru";
  const sources = ALL_CARDS.filter(c => c.baseRarity === "common" && counts[c.id] >= 4);
  const targets = ALL_CARDS.filter(c => c.baseRarity === "rare" && !counts[c.id]);
  const used = state.quests.dailyProgress.remixes || 0;
  const list = cards => cards.map(c => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.song)} — ${escapeHtml(c.artist)} · S${c.season}</option>`).join("");
  box.innerHTML = `<summary>${ru?"Студия ремиксов":"Remix studio"} · ${used}/3</summary>
    <p>${ru?"Отдай три повтора одной обычной карты и 100 UC за редкую карту на выбор. Последняя копия останется у тебя. Три обмена в день до 00:00 МСК.":"Trade three duplicates of one common card and 100 UC for a missing rare. Keep your last copy. Three trades per Moscow day."}</p>
    ${!targets.length ? (ru?"Все редкие карты собраны!":"Rare set complete!") :
      !sources.length ? (ru?"Пока нет обычной карты с тремя повторами.":"No common card has three duplicates yet.") :
      `<div><label>${ru?"Отдать ×3":"Give ×3"}<select class="select">${list(sources)}</select></label>
      <label>${ru?"Получить":"Receive"}<select class="select">${list(targets)}</select></label>
      <button type="button" class="btn btn-gold" ${used>=3||state.coins<100?"disabled":""}>${ru?"Обменять":"Trade"} · 100 UC</button></div>`}`;
  box.querySelector("button")?.addEventListener("click", () => {
    if (!requireAuthenticated()) return;
    ensureMskDailyFreshness();
    const [from,to] = box.querySelectorAll("select");
    if (remix(state, ALL_CARDS, from.value, to.value)) {
      saveState();
      playCoin();
      toast("★ " + to.selectedOptions[0].textContent);
    }
    renderCollection();
  });
}

function renderCollection() {
  if (!document.getElementById("sec-inventory").classList.contains("active")) {
    updateCollectionNotifDot();
    if (document.getElementById("sec-collection").classList.contains("active")) renderCollectionBook();
    return;
  }
  const grid = document.getElementById("collection-grid");
  const search = (document.getElementById("filter-search").value || "").trim().toLowerCase();
  const rarity = document.getElementById("filter-rarity").value;
  const season = document.getElementById("filter-season").value;
  const country = document.getElementById("filter-country")?.value || "all";
  const source = document.getElementById("filter-source")?.value || "all";
  const onlyOwned = document.getElementById("filter-owned").checked;
  const favorites = document.getElementById("filter-favorites").checked;
  const ratings = state.quests.ratings || {};
  const onlyUpgradable = document.getElementById("filter-upgradable").checked;

  const counts = getCollectionCounts();

  renderRemix(counts);
  // Compute ready-to-upgrade count across entire collection
  let readyUpgradeCount = 0;
  const effectiveAll = ALL_CARDS.map(base => {
    const eff = getEffectiveCard(base);
    const cnt = counts[base.id] || 0;
    const canUp = cnt > 0 && !eff.isMaxed && (cnt - 1) >= DUPES_PER_UPGRADE;
    if (canUp) readyUpgradeCount++;
    return { base, eff, cnt, canUp };
  });

  const upAllBtn = document.getElementById("upgrade-all-btn");
  if (upAllBtn) {
    upAllBtn.style.display = readyUpgradeCount > 0 ? "inline-block" : "none";
    upAllBtn.textContent = `⬆️ Прокачать все готовые (${readyUpgradeCount})`;
  }

  const filtered = effectiveAll.filter(({ eff, cnt, canUp }) => {
    if (favorites && !(ratings[eff.id] >= 4)) return false;
    if (onlyOwned && !cnt) return false;
    if (onlyUpgradable && !canUp) return false;
    if (rarity !== "all" && eff.rarity !== rarity) return false;
    if (season !== "all" && String(eff.season) !== season) return false;
    if (country !== "all" && eff.country !== country) return false;
    if (source === "main" && eff.isNationalFinal) return false;
    if (source === "nf" && !eff.isNationalFinal) return false;
    if (search && !`${eff.artist} ${eff.song} ${eff.country} ${eff.nfName || ""}`.toLowerCase().includes(search)) return false;
    return true;
  }).sort((a, b) => (favorites && ratings[b.eff.id] - ratings[a.eff.id]) || b.eff.ovr - a.eff.ovr || a.eff.season - b.eff.season);

  const uniqueOwned = Object.keys(counts).length;
  document.getElementById("collection-counter").textContent =
    `Собрано: ${uniqueOwned} / ${ALL_CARDS.length} уникальных (${state.collection.length} всего) • Готовы к эволюции: ${readyUpgradeCount}`;

  if (!filtered.length) {
    grid.innerHTML = `<p style="color:var(--muted);grid-column:1/-1;text-align:center;padding:30px">Карточки не найдены.</p>`;
    return;
  }

  const filterKey = JSON.stringify([search,rarity,season,country,source,onlyOwned,onlyUpgradable,favorites]);
  if (filterKey !== grid.dataset.filterKey) {
    grid.dataset.filterKey = filterKey;
    grid.dataset.limit = "36";
  }
  const LIMIT = Number(grid.dataset.limit);
  const showAll = filtered.length <= LIMIT;
  const visible = showAll ? filtered : filtered.slice(0, LIMIT);
  const frag = document.createDocumentFragment();
  for (let i = 0; i < visible.length; i++) {
    const { eff, cnt } = visible[i];
    const el = createCardElement(eff, { count: cnt, autoFetch: false, applyUpgrade: false });
    if (!cnt) {
      el.classList.add("is-unowned");
      el.style.setProperty("--card-final-opacity", "0.42");
    }
    frag.appendChild(el);
  }
  grid.innerHTML = "";
  grid.appendChild(frag);
  if (!showAll && filtered.length > LIMIT) {
    const moreWrap = document.createElement("div");
    moreWrap.style.cssText = "grid-column:1/-1;text-align:center;margin-top:8px";
    const moreBtn = document.createElement("button");
    moreBtn.className = "btn btn-primary";
    moreBtn.textContent = `${CURRENT_LANG==="ru"?"Показать ещё":"Show more"} · ${LIMIT}/${filtered.length}`;
    moreBtn.addEventListener("click", () => {
      grid.dataset.limit = String(LIMIT + 36);
      renderCollection();
    });
    moreWrap.appendChild(moreBtn);
    grid.appendChild(moreWrap);
  }
  if (document.getElementById("sec-collection")?.classList.contains("active")) {
    renderCollectionBook();
  }
  updateCollectionNotifDot();
}

// ---------------- Squad Builder ----------------
function renderSquad() {
  state.squad = normalizeSquadArray(state.squad);
  const slotsWrap = document.getElementById("squad-slots");
  const frag = document.createDocumentFragment();
  const counts = getCollectionCounts();

  // Identify Top 5 highest OVR cards in the 15-card squad (used for 12 Points Drop!)
  const top5Ids = new Set(
    state.squad
      .map(id => id ? getEffectiveCard(CARD_MAP.get(id)) : null)
      .filter(Boolean)
      .sort((a, b) => b.ovr - a.ovr)
      .slice(0, 5)
      .map(c => c.id)
  );

  let totalOvr = 0;
  let filled = 0;
  const seasonsUsed = new Set();

  state.squad.forEach((cardId, idx) => {
    const slot = document.createElement("div");
    slot.className = "squad-slot";
    const base = cardId ? CARD_MAP.get(cardId) : null;
    const isDropTop5 = Boolean(base && top5Ids.has(base.id));

    const label = document.createElement("div");
    label.className = `slot-label ${isDropTop5 ? "is-top5" : ""}`;
    label.textContent = isDropTop5
      ? `${idx + 1}. ★ TOP 5 • DROP`
      : `${idx + 1}. ${SQUAD_ROLES[idx] || `Draft #${idx + 1}`}`;
    slot.appendChild(label);

    if (base) {
      const eff = getEffectiveCard(base);
      filled++;
      totalOvr += eff.ovr;
      seasonsUsed.add(eff.season);
      slot.appendChild(createCardElement(eff, { count: counts[base.id] || 1, applyUpgrade: false, onClick: () => openSquadPicker(idx) }));
    } else {
      const empty = document.createElement("div");
      empty.className = "empty-slot";
      empty.innerHTML = `<span style="font-size:2rem">＋</span><span>${escapeHtml(t("pickCard"))}</span>`;
      empty.addEventListener("click", () => openSquadPicker(idx));
      slot.appendChild(empty);
    }
    frag.appendChild(slot);
  });

  slotsWrap.innerHTML = "";
  slotsWrap.appendChild(frag);

  const avgOvr = filled ? Math.round(totalOvr / filled) : 0;
  const chemBonus = filled >= 15 ? 100 : Math.min(100, Math.round((filled / SQUAD_SIZE) * 100));
  document.getElementById("squad-ovr").textContent = avgOvr;
  document.getElementById("squad-chem").textContent = `${chemBonus}%`;
  document.getElementById("squad-filled").textContent = `${filled} / ${SQUAD_SIZE}`;
}

function openSquadPicker(slotIndex) {
  if (!requireAuthenticated()) return;
  const modal = document.getElementById("picker-modal");
  const grid = document.getElementById("picker-grid");
  const counts = getCollectionCounts();

  const uniqueOwnedIds = [...new Set(state.collection)];
  const alreadyInSquad = new Set(state.squad.filter((id, i) => id && i !== slotIndex));

  const available = uniqueOwnedIds
    .filter(id => !alreadyInSquad.has(id))
    .map(id => getEffectiveCard(CARD_MAP.get(id)))
    .filter(Boolean)
    .sort((a, b) => b.ovr - a.ovr);

  if (!available.length) {
    grid.innerHTML = `<p style="color:var(--muted)">Нет свободных карт в коллекции. Откройте Паки!</p>`;
  } else {
    const frag = document.createDocumentFragment();
    available.forEach(eff => {
      frag.appendChild(createCardElement(eff, {
        count: counts[eff.id] || 1,
        autoFetch: false,
        applyUpgrade: false,
        onClick: () => {
          state.squad[slotIndex] = eff.id;
          saveState();
          renderSquad();
          modal.classList.remove("open");
        }
      }));
    });
    grid.innerHTML = "";
    grid.appendChild(frag);
  }

  document.getElementById("picker-clear-btn").onclick = () => {
    state.squad[slotIndex] = null;
    saveState();
    renderSquad();
    modal.classList.remove("open");
  };

  modal.classList.add("open");
}

function autoFillSquad() {
  if (!requireAuthenticated()) return;
  const uniqueOwned = [...new Set(state.collection)]
    .map(id => getEffectiveCard(CARD_MAP.get(id)))
    .filter(Boolean)
    .sort((a, b) => b.ovr - a.ovr)
    .slice(0, SQUAD_SIZE);

  if (!uniqueOwned.length) {
    toast("Сначала откройте хотя бы один Пак!");
    return;
  }
  state.squad = Array.from({ length: SQUAD_SIZE }, (_, i) => uniqueOwned[i]?.id || null);
  saveState();
  renderSquad();
  toast(t("squadAutoToast"));
}

// ============================================================
// BATTLE MINI-GAMES (5-Round Tactical Arena + Blitz Duel)
// ============================================================
function renderDifficultySelector() {
  const grid = document.getElementById("battle-diff-grid");
  if (!grid) return;
  const frag = document.createDocumentFragment();
  Object.values(DIFFICULTIES).forEach(diff => {
    const el = document.createElement("div");
    el.className = `diff-card ${selectedDifficulty === diff.id ? "selected" : ""}`;
    const dName = diff.id === "semi" ? t("diffSemiName") : diff.id === "legends" ? t("diffLegendsName") : t("diffFinalName");
    const dDesc = diff.id === "semi" ? t("diffSemiDesc") : diff.id === "legends" ? t("diffLegendsDesc") : t("diffFinalDesc");
    el.innerHTML = `
      <h3>${dName}</h3>
      <p>${dDesc}</p>
      <span class="diff-reward">${t("diffWinBadge")(diff.rewardWin, diff.bonusCard)}</span>
    `;
    el.addEventListener("click", () => {
      selectedDifficulty = diff.id;
      renderDifficultySelector();
    });
    frag.appendChild(el);
  });
  grid.innerHTML = "";
  grid.appendChild(frag);
}

function startBattle() {
  if (!requireAuthenticated()) return;
  const playerCards = state.squad.map(id => getEffectiveCard(CARD_MAP.get(id))).filter(Boolean);
  if (playerCards.length < 5) {
    toast("Соберите полный состав из 5 карт во вкладке «Состав»!");
    return;
  }

  const diff = DIFFICULTIES[selectedDifficulty] || DIFFICULTIES.final;
  let aiPool = ALL_CARDS.filter(diff.filter);
  if (aiPool.length < 5) aiPool = [...ALL_CARDS];
  const aiCards = [...aiPool].sort(() => Math.random() - 0.5).slice(0, 5);

  const cats = ["mel", "lyr", "ins", "ovr"];
  const roundCategories = Array.from({ length: 5 }, (_, i) =>
    i === 4 ? "ovr" : cats[Math.floor(Math.random() * 3)]
  );

  battle = {
    diff,
    round: 0,
    playerPts: 0,
    aiPts: 0,
    playerCards,
    usedIndices: new Set(),
    selectedHandIdx: null,
    aiCards,
    roundCategories,
    history: [],
    reveal: false,
    finished: false,
    currentPlayerCard: null,
    currentAiCard: null
  };
  document.getElementById("battle-log").textContent = "Выберите карту из руки ниже и отправьте её на сцену!";
  renderBattleArena();
}

function renderBattleArena() {
  const activeBox = document.getElementById("battle-active");
  const idleBox = document.getElementById("battle-idle");
  if (!battle) {
    activeBox.style.display = "none";
    idleBox.style.display = "block";
    return;
  }
  idleBox.style.display = "none";
  activeBox.style.display = "block";

  const totalPts = Math.max(1, battle.playerPts + battle.aiPts);
  const pPct = battle.playerPts + battle.aiPts === 0 ? 50 : Math.round((battle.playerPts / totalPts) * 100);
  document.getElementById("esc-bar-player").style.width = `${pPct}%`;
  document.getElementById("esc-bar-ai").style.width = `${100 - pPct}%`;

  document.getElementById("battle-round-label").textContent =
    battle.finished ? `Матч завершён (${battle.diff.name})` : `Раунд ${battle.round + 1} / 5 • ${battle.diff.name}`;
  document.getElementById("battle-score").textContent =
    `Вы ${battle.playerPts} pts  :  ${battle.aiPts} pts Соперник`;

  const catKey = battle.roundCategories[Math.min(battle.round, 4)];
  document.getElementById("battle-cat-banner").textContent = battle.finished
    ? "🎤 Итоги голосования жюри и зрителей подведены!"
    : `Категория раунда: ${STAT_META[catKey].label} — выберите сильнейшую карту из вашей руки!`;

  const pSlot = document.getElementById("battle-player-card");
  const aSlot = document.getElementById("battle-ai-card");
  pSlot.innerHTML = "";
  aSlot.innerHTML = "";

  if (battle.currentPlayerCard) {
    pSlot.appendChild(createCardElement(battle.currentPlayerCard, { applyUpgrade: false, onClick: () => {} }));
  } else {
    pSlot.innerHTML = `<div class="empty-slot" style="cursor:default"><span style="font-size:2.2rem">🎤</span><span>Выберите карту ниже</span></div>`;
  }

  if (battle.reveal && battle.currentAiCard) {
    aSlot.appendChild(createCardElement(battle.currentAiCard, { applyUpgrade: false, onClick: () => {} }));
  } else {
    aSlot.innerHTML = `<div class="empty-slot" style="cursor:default"><span style="font-size:2.2rem">❓</span><span>Скрытая заявка соперника</span></div>`;
  }

  const histEl = document.getElementById("battle-history");
  histEl.innerHTML = "";
  battle.history.forEach((h, i) => {
    const chip = document.createElement("span");
    chip.className = `round-chip ${h.result}`;
    chip.textContent = `R${i + 1} (${STAT_META[h.cat].short}): ${h.pPts}:${h.aPts}`;
    histEl.appendChild(chip);
  });

  const handEl = document.getElementById("battle-hand");
  const handFrag = document.createDocumentFragment();
  battle.playerCards.forEach((card, idx) => {
    const used = battle.usedIndices.has(idx);
    const mini = document.createElement("div");
    mini.className = `mini-hand-card rarity-${card.rarity} ${used ? "used" : ""} ${battle.selectedHandIdx === idx ? "selected" : ""}`;
    mini.innerHTML = `
      <div class="mini-hand-top">
        <span class="mini-hand-ovr">${card.ovr}</span>
        <img class="card-flag" src="${getFlagUrl(card.code)}" onerror="window.__ubFlagFallback(this,'${card.code}')" alt="${card.country}" style="width:27px;height:18px" />
      </div>
      <div class="mini-hand-name" title="${card.artist}">${card.artist}</div>
      <div style="font-size:0.68rem;opacity:0.84;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${card.song}</div>
      <div class="mini-hand-stats">
        <span>М:${card.mel}</span>
        <span>Т:${card.lyr}</span>
        <span>И:${card.ins}</span>
      </div>
    `;
    if (!used && !battle.reveal && !battle.finished) {
      mini.addEventListener("click", () => playHandCard(idx));
    }
    handFrag.appendChild(mini);
  });
  handEl.innerHTML = "";
  handEl.appendChild(handFrag);
}

function playHandCard(handIdx) {
  if (!battle || battle.finished || battle.reveal || battle.usedIndices.has(handIdx)) return;

  const catKey = battle.roundCategories[battle.round];
  const pCard = battle.playerCards[handIdx];
  const aCard = battle.aiCards[battle.round];

  battle.usedIndices.add(handIdx);
  battle.selectedHandIdx = handIdx;
  battle.currentPlayerCard = pCard;
  battle.currentAiCard = aCard;
  battle.reveal = true;
  playFlip();

  const pVal = pCard[catKey];
  const aVal = aCard[catKey];
  const diffVal = Math.abs(pVal - aVal);
  const log = document.getElementById("battle-log");

  let pPts = 5, aPts = 5, result = "draw";
  if (pVal > aVal) {
    result = "win";
    pPts = diffVal >= 8 ? 12 : diffVal >= 4 ? 10 : 8;
    aPts = diffVal >= 8 ? 2 : diffVal >= 4 ? 4 : 6;
    playWin();
    log.textContent = `🔥 +${pPts} pts! ${STAT_META[catKey].short}: ${pVal} против ${aVal} (${aCard.country})`;
  } else if (pVal < aVal) {
    result = "lose";
    aPts = diffVal >= 8 ? 12 : diffVal >= 4 ? 10 : 8;
    pPts = diffVal >= 8 ? 2 : diffVal >= 4 ? 4 : 6;
    playLose();
    log.textContent = `Соперник взял раунд (+${aPts} pts). ${STAT_META[catKey].short}: ${pVal} против ${aVal}`;
  } else {
    log.textContent = `Ничья (+5 pts каждому)! ${STAT_META[catKey].short}: ${pVal} = ${aVal}`;
  }

  battle.playerPts += pPts;
  battle.aiPts += aPts;
  battle.history.push({ cat: catKey, pPts, aPts, result });
  renderBattleArena();

  setTimeout(() => {
    battle.reveal = false;
    battle.selectedHandIdx = null;
    battle.round++;
    if (battle.round >= 5) {
      battle.finished = true;
      addDailyQuestProgress("battlesPlayed", 1);
      if (battle.playerPts > battle.aiPts) {
        state.coins += battle.diff.rewardWin;
        state.wins++;
        addDailyQuestProgress("battlesWon", 1);
        playCoin();
        let bonusMsg = "";
        if (battle.diff.bonusCard) {
          const bonusRarity = rollRarity({ epic: 80, mythic: 18, legendary: 2 });
          const bonusPool = ALL_CARDS.filter(c => (c.baseRarity || c.rarity) === bonusRarity);
          const bonus = bonusPool[Math.floor(Math.random() * bonusPool.length)];
          if (bonus) {
            state.collection.push(bonus.id);
            bonusMsg = ` + БОНУС-КАРТА: ${bonus.artist} (${bonus.ovr})!`;
          }
        }
        log.textContent = `🏆 ПОБЕДА (${battle.playerPts}:${battle.aiPts})! Награда: +${battle.diff.rewardWin} UC${bonusMsg}`;
      } else if (battle.playerPts < battle.aiPts) {
        state.coins += battle.diff.rewardLose;
        state.losses++;
        log.textContent = `Поражение (${battle.playerPts}:${battle.aiPts}). Утешительный приз: +${battle.diff.rewardLose} UC`;
      } else {
        state.coins += battle.diff.rewardDraw;
        log.textContent = `Ничья (${battle.playerPts}:${battle.aiPts})! Награда: +${battle.diff.rewardDraw} UC`;
      }
      saveState();
      renderCollection();
    } else {
      battle.currentPlayerCard = null;
      battle.currentAiCard = null;
    }
    renderBattleArena();
  }, 1450);
}

// ---------------- BLITZ MINI-GAME ----------------
function nextBlitzRound() {
  if (ALL_CARDS.length < 2) return;
  const idx1 = Math.floor(Math.random() * ALL_CARDS.length);
  let idx2 = Math.floor(Math.random() * ALL_CARDS.length);
  while (idx2 === idx1) idx2 = Math.floor(Math.random() * ALL_CARDS.length);

  const cats = ["mel", "lyr", "ins", "ovr"];
  blitz.leftCard = ALL_CARDS[idx1];
  blitz.rightCard = ALL_CARDS[idx2];
  blitz.statKey = cats[Math.floor(Math.random() * cats.length)];
  blitz.locked = false;
  renderBlitz();
}

function renderBlitz(reveal = false) {
  document.getElementById("blitz-streak").textContent = `Серия: ${blitz.streak} 🔥 (Рекорд: ${blitz.bestStreak})`;
  const mult = Math.min(4, 1 + Math.floor(blitz.streak / 3));
  document.getElementById("blitz-mult").textContent = `Множитель: ×${mult} (+${Math.max(1, Math.round(1.5 * mult))} UC)`;
  document.getElementById("blitz-prompt").textContent =
    `У какой заявки выше базовый ${STAT_META[blitz.statKey].label}? Нажмите на карту!`;

  const leftWrap = document.getElementById("blitz-left");
  const rightWrap = document.getElementById("blitz-right");
  leftWrap.innerHTML = "";
  rightWrap.innerHTML = "";

  const leftEl = createCardElement(blitz.leftCard, { applyUpgrade: false, hideStats: !reveal, onClick: () => pickBlitz("left") });
  const rightEl = createCardElement(blitz.rightCard, { applyUpgrade: false, hideStats: !reveal, onClick: () => pickBlitz("right") });

  if (reveal) {
    const lv = blitz.leftCard[blitz.statKey];
    const rv = blitz.rightCard[blitz.statKey];
    if (lv >= rv) leftEl.classList.add("winner-glow"); else leftEl.classList.add("loser-dim");
    if (rv >= lv) rightEl.classList.add("winner-glow"); else rightEl.classList.add("loser-dim");
  }

  leftWrap.appendChild(leftEl);
  rightWrap.appendChild(rightEl);
}

function pickBlitz(side) {
  if (blitz.locked) return;
  blitz.locked = true;
  playFlip();

  const lv = blitz.leftCard[blitz.statKey];
  const rv = blitz.rightCard[blitz.statKey];
  const correct = (side === "left" && lv >= rv) || (side === "right" && rv >= lv);
  const log = document.getElementById("blitz-log");

  if (correct) {
    const mult = Math.min(4, 1 + Math.floor(blitz.streak / 3));
    const reward = Math.max(1, Math.round(1.5 * mult));
    blitz.streak++;
    if (blitz.streak > blitz.bestStreak) {
      blitz.bestStreak = blitz.streak;
      localStorage.setItem("ub_blitz_best", String(blitz.bestStreak));
    }
    state.coins += reward;
    addDailyQuestProgress("blitzCorrect", 1);
    addDailyQuestProgress("blitzBestToday", blitz.streak, { mode: "max" });
    saveState();
    playCoin();
    log.textContent = `✅ Верно! (${lv} vs ${rv}) Начислено +${reward} UC!`;
  } else {
    blitz.streak = 0;
    playLose();
    log.textContent = `❌ Мимо! (${lv} vs ${rv}) Серия сброшена.`;
  }

  renderBlitz(true);
  setTimeout(() => nextBlitzRound(), 1250);
}

// ---------------- Leaderboard ----------------
async function renderLeaderboard() {
  const tbody = document.getElementById("lb-tbody");
  tbody.innerHTML = `<tr><td colspan="4" style="color:var(--muted);text-align:center">Загрузка...</td></tr>`;
  let rows = await fetchLeaderboard();
  if (!rows.length) {
    const db = loadLocalUsersDB();
    rows = Object.values(db).sort((a, b) => (b.wins || 0) - (a.wins || 0) || (b.coins || 0) - (a.coins || 0));
  }
  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="4" style="color:var(--muted);text-align:center">Пока нет зарегистрированных игроков.</td></tr>`;
    return;
  }
  tbody.innerHTML = rows.map((r, i) => {
    const avUrl = r.avatar_url || r.quests_data?.avatarUrl || ((state.isLoggedIn && (r.username || "").toLowerCase() === (state.username || "").toLowerCase()) ? state.avatarDataUrl : "");
    return `
    <tr>
      <td><strong>#${i + 1}</strong></td>
      <td><span class="lb-player-cell">${renderPublicAvatarHtml(avUrl, r.username, "av-sm")}<span>${escapeHtml(r.username || "Player")}</span></span></td>
      <td>${r.wins || 0} / ${r.losses || 0}</td>
      <td><strong>${r.coins || 0} UC</strong></td>
    </tr>`;
  }).join("");
}

// ---------------- Card Detail, Upgrade & YouTube Modal ----------------
function renderRating(card) {
  const root = document.getElementById("rating-stars");
  const current = state.quests.ratings?.[card.id] || 0;
  root.innerHTML = `<b>${CURRENT_LANG==="ru"?"Моя оценка":"My rating"}</b><div>${[1,2,3,4,5].map(n =>
    `<button type="button" aria-label="${n}/5" aria-pressed="${n===current}" data-score="${n}" class="${n<=current?"lit":""}">★</button>`
  ).join("")}</div>`;
  root.onclick = event => {
    const score = Number(event.target.dataset.score);
    if (!score || !requireAuthenticated()) return;
    const ratings = state.quests.ratings ||= {};
    if (ratings[card.id] === score) delete ratings[card.id];
    else ratings[card.id] = score;
    saveState();
    renderRating(card);
    renderCollection();
  };
}

let detailRequest = 0;
async function openCardDetailModal(baseCard) {
  if (!requireAuthenticated()) return;
  const request = ++detailRequest;
  renderRating(baseCard);
  const modal = document.getElementById("detail-modal");
  const card = getEffectiveCard(baseCard);

  document.getElementById("detail-title").textContent = `${card.artist} — ${card.song}`;
  animateNumberEl(document.getElementById("detail-stat-ovr"), card.ovr, { duration: 760, delay: 40 });
  animateNumberEl(document.getElementById("detail-stat-mel"), card.mel, { duration: 640, delay: 110 });
  animateNumberEl(document.getElementById("detail-stat-lyr"), card.lyr, { duration: 640, delay: 180 });
  animateNumberEl(document.getElementById("detail-stat-ins"), card.ins, { duration: 640, delay: 250 });
  document.getElementById("detail-sub").textContent =
    `${card.country} • TUSC #${card.season} • ${card.status} • ${RARITY_META[card.rarity].icon} ${getRarityLabel(card.rarity)} (${card.ovr} OVR • М:${card.mel} Т:${card.lyr} И:${card.ins})`;

  const ownedCount = state.collection.filter(id => id === card.id).length;
  const dupes = Math.max(0, ownedCount - 1);

  // Evolution / Upgrade panel
  const evoPanel = document.getElementById("detail-upgrade-panel");
  const evoTitle = document.getElementById("detail-evo-title");
  const evoDesc = document.getElementById("detail-evo-desc");
  const evoBar = document.getElementById("detail-evo-bar");
  const upBtn = document.getElementById("detail-upgrade-btn");

  if (ownedCount === 0) {
    evoPanel.style.display = "none";
  } else {
    evoPanel.style.display = "flex";
    if (card.isMaxed) {
      evoTitle.textContent = `${RARITY_META[card.rarity].icon} Максимальная редкость достигнута (${getRarityLabel(card.rarity)})`;
      evoDesc.textContent = `Лимит для этой карты: ${getRarityLabel(card.maxRarity)}. Лишние повторки (${dupes}) можно продать за UC.`;
      evoBar.style.width = "100%";
      upBtn.style.display = "none";
    } else {
      const nextLabel = getRarityLabel(card.nextRarity);
      const boost = STEP_BOOST_INTO[card.nextRarity] || 5;
      const extraTag = card.nextRarity === "ultra" ? " (115–125!)" : card.nextRarity === "ultra_legendary" ? " (>100!)" : "";
      evoTitle.textContent = `${t("evolveTo")(nextLabel, boost)}${extraTag}`;
      evoDesc.textContent = t("evolveDesc")(dupes, getRarityLabel(card.maxRarity));
      evoBar.style.width = `${Math.min(100, Math.round((dupes / DUPES_PER_UPGRADE) * 100))}%`;
      upBtn.style.display = "inline-block";
      upBtn.disabled = dupes < DUPES_PER_UPGRADE;
      upBtn.className = `btn ${card.nextRarity === "ultra" ? "btn-obsidian" : card.nextRarity === "ultra_legendary" ? "btn-ultra" : "btn-success"}`;
      upBtn.textContent = dupes >= DUPES_PER_UPGRADE
        ? t("evolveBtn")(nextLabel)
        : t("needMoreDupes")(DUPES_PER_UPGRADE - dupes);
      upBtn.onclick = () => {
        if (upgradeCardRarity(card.id)) {
          openCardDetailModal(baseCard);
        }
      };
    }
  }

  // Sell duplicate button
  const sellBtn = document.getElementById("detail-sell-btn");
  const sellVal = RARITY_META[card.baseRarity]?.sell || 30;
  if (dupes > 0) {
    sellBtn.style.display = "inline-block";
    sellBtn.textContent = `Продать 1 повторку (+${sellVal} ${APP_CONFIG.CURRENCY_SYMBOL})`;
    sellBtn.onclick = () => {
      const idx = state.collection.indexOf(card.id);
      if (idx !== -1 && idx !== state.collection.lastIndexOf(card.id)) {
        state.collection.splice(idx, 1);
        state.coins += sellVal;
        saveState();
        playCoin();
        renderCollection();
        openCardDetailModal(baseCard);
        toast(`Повторка продана за +${sellVal} ${APP_CONFIG.CURRENCY_SYMBOL}`);
      }
    };
  } else {
    sellBtn.style.display = "none";
  }

  const editBtn = document.getElementById("detail-admin-edit-btn");
  if (isAdminUser()) {
    editBtn.style.display = "inline-block";
    editBtn.onclick = () => {
      modal.classList.remove("open");
      document.getElementById("detail-yt-wrap").replaceChildren();
      openAdminEditCard(baseCard);
    };
  } else {
    editBtn.style.display = "none";
  }

  const ytWrap = document.getElementById("detail-yt-wrap");
  const ytSearchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(card.youtubeQuery || (card.artist + " " + card.song))}`;
  const originParam = (window.location.origin && window.location.origin !== "null")
    ? `&origin=${encodeURIComponent(window.location.origin)}`
    : "";
  const mountDetailIframe = (vid) => {
    ytWrap.innerHTML = `<iframe src="https://www.youtube.com/embed/${vid}?autoplay=1&mute=0&playsinline=1&rel=0${originParam}" allow="autoplay; accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe>`;
  };
  const cachedVid = getCachedVideoId(baseCard);
  modal.classList.add("open");
  if (cachedVid) {
    // Mount synchronously inside the click gesture so sound starts immediately without waiting
    mountDetailIframe(cachedVid);
    return;
  }

  ytWrap.innerHTML = `<div style="display:grid;place-items:center;height:100%;color:var(--muted);padding:16px;text-align:center">Поиск клипа на YouTube...</div>`;
  const videoId = await resolveCardYouTubeId(baseCard);
  if (request !== detailRequest || !modal.classList.contains("open")) return;
  if (videoId) {
    document.querySelectorAll(`.tusc-card[data-card-id="${card.id}"] .card-thumb`).forEach(img => {
      img.src = getThumbnailUrl(videoId);
    });
    mountDetailIframe(videoId);
  } else {
    ytWrap.innerHTML = `
      <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;gap:10px;padding:18px;text-align:center">
        <p style="color:var(--muted);font-size:0.9rem">Клип не найден автоматически.</p>
        <a class="btn btn-primary" href="${ytSearchUrl}" target="_blank" rel="noopener noreferrer">▶ Найти клип на YouTube</a>
      </div>`;
  }
}

// ============================================================
// ADMIN PANEL (s1rok_k & Promoted Admins)
// ============================================================
function populateAdminCardSelect() {
  const sel = document.getElementById("adm-give-card-select");
  if (!sel) return;
  const frag = document.createDocumentFragment();
  const sorted = [...ALL_CARDS].sort((a, b) => b.ovr - a.ovr || a.season - b.season);
  sorted.forEach(c => {
    const opt = document.createElement("option");
    opt.value = c.id;
    opt.textContent = `${RARITY_META[c.rarity]?.icon || ""} [${c.ovr} • S${c.season}] ${c.artist} — ${c.song} (${c.country})`;
    frag.appendChild(opt);
  });
  sel.innerHTML = "";
  sel.appendChild(frag);
}

function getUserPackCountsFromRecord(u) {
  const counts = computePackCounts([]);
  if (u?.pack_counts && typeof u.pack_counts === "object") {
    let any = false;
    for (const k of PACK_KEYS) {
      const n = Math.max(0, parseInt(u.pack_counts[k], 10) || 0);
      counts[k] = n;
      if (n > 0) any = true;
    }
    if (any) return counts;
  }
  const inv = Array.isArray(u?.quests_data?.packInventory) ? u.quests_data.packInventory : [];
  return computePackCounts(inv);
}

function formatPackShortName(packId) {
  const map = {
    free: "Free",
    rare: "Rare",
    super_rare: "S.Rare",
    epic: "Epic",
    mythic: "Mythic",
    legendary: "Leg",
    elite: "Elite",
    ultra: "🖤 ULTRA",
    new_year: "🎄 NY"
  };
  return map[packId] || packId;
}

function renderAdminEconomySummary(users, pendingGrants) {
  const bar = document.getElementById("adm-economy-db-bar");
  if (!bar) return;

  let totalUc = 0;
  let totalUd = 0;
  let totalPacks = 0;
  const packTotals = computePackCounts([]);

  users.forEach((u) => {
    totalUc += Number(u.coins || 0);
    totalUd += Number(u.ud || 0);
    const pc = getUserPackCountsFromRecord(u);
    for (const k of PACK_KEYS) {
      packTotals[k] += pc[k];
      totalPacks += pc[k];
    }
  });

  let pendingUc = 0;
  let pendingUd = 0;
  let pendingPacks = 0;
  (pendingGrants || []).forEach((g) => {
    pendingUc += Number(g.coins_delta || 0);
    pendingUd += Number(g.ud_delta || 0);
    pendingPacks += Number(g.pack_qty || 0);
  });

  const packChips = PACK_KEYS
    .filter((k) => packTotals[k] > 0)
    .map((k) => `<span class="pack-db-pill pk-${k}">${formatPackShortName(k)}: ${packTotals[k]}</span>`)
    .join("");

  const pendingHtml = (pendingUc > 0 || pendingUd > 0 || pendingPacks > 0)
    ? `<span class="econ-stat-chip is-pending">⏳ В доставке: ${pendingUc > 0 ? `+${pendingUc.toLocaleString("ru-RU")} UC ` : ""}${pendingUd > 0 ? `+${pendingUd.toFixed(2)} UD ` : ""}${pendingPacks > 0 ? `🎁 ×${pendingPacks}` : ""}</span>`
    : "";

  bar.innerHTML = `
    <span class="econ-stat-chip is-uc">🪙 Всего UC в БД: <strong>${totalUc.toLocaleString("ru-RU")}</strong></span>
    <span class="econ-stat-chip is-ud">💵 Всего UD: <strong>${totalUd.toFixed(2)}</strong></span>
    <span class="econ-stat-chip">🎁 Всего паков: <strong>${totalPacks}</strong></span>
    ${packChips}
    ${pendingHtml}
  `;
}

function exportAdminEconomyCsv() {
  if (!isAdminUser()) return;
  const headers = [
    "username", "coins_uc", "ud", "cards_count", "total_packs",
    "free_packs", "rare_packs", "super_rare_packs", "epic_packs",
    "mythic_packs", "legendary_packs", "elite_packs", "ultra_packs", "new_year_packs",
    "pending_uc", "pending_packs", "wins", "losses", "last_ip"
  ];
  const pendingByUser = new Map();
  ADMIN_PENDING_GRANTS_CACHE.forEach((g) => {
    const key = g.target_user_id || g.target_username;
    const prev = pendingByUser.get(key) || { uc: 0, packs: 0 };
    prev.uc += Number(g.coins_delta || 0);
    prev.packs += Number(g.pack_qty || 0);
    pendingByUser.set(key, prev);
  });

  const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = [headers.join(",")];
  ADMIN_USERS_CACHE.forEach((u) => {
    const pc = getUserPackCountsFromRecord(u);
    const totalP = PACK_KEYS.reduce((s, k) => s + pc[k], 0);
    const pend = pendingByUser.get(u.id) || pendingByUser.get(u.username) || { uc: 0, packs: 0 };
    lines.push([
      u.username,
      u.coins ?? 0,
      Number(u.ud || 0).toFixed(2),
      Array.isArray(u.collection) ? u.collection.length : 0,
      totalP,
      pc.free, pc.rare, pc.super_rare, pc.epic, pc.mythic, pc.legendary, pc.elite, pc.ultra, pc.new_year,
      pend.uc, pend.packs,
      u.wins ?? 0,
      u.losses ?? 0,
      u.last_ip || ""
    ].map(csvCell).join(","));
  });

  const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `unitedbattle-economy-db-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  toast("📊 База коинов и паков (CSV) скачана!");
}

async function loadAdminUsersList() {
  if (!isAdminUser()) return;
  const tbody = document.getElementById("adm-users-tbody");
  const summary = document.getElementById("adm-users-summary");
  tbody.innerHTML = `<tr><td colspan="6" style="color:var(--muted);text-align:center">Загрузка пользователей...</td></tr>`;

  try {
    if (isSupabaseConfigured() && CURRENT_USER) {
      const [cloudUsers, pendingGrants] = await Promise.all([
        fetchAllProfilesAdmin(),
        fetchPendingGrantsAdmin()
      ]);
      ADMIN_USERS_CACHE = (cloudUsers || []).map(u => ({ ...u, _source: "cloud" }));
      ADMIN_PENDING_GRANTS_CACHE = pendingGrants || [];
    } else {
      const db = loadLocalUsersDB();
      ADMIN_USERS_CACHE = Object.values(db).map(u => ({ ...u, _source: "local" }));
      ADMIN_PENDING_GRANTS_CACHE = [];
    }

    const { matchesByUser } = computeAltMatches(ADMIN_USERS_CACHE);
    const adminsCount = ADMIN_USERS_CACHE.filter(u => u.is_admin || isSuperAdminName(u.username)).length;
    const altsCount = ADMIN_USERS_CACHE.filter(u => matchesByUser.get(u.username || u.id)?.isAlt).length;
    const bannedCount = ADMIN_USERS_CACHE.filter(u => Boolean(u.is_banned)).length;
    const modeTag = (isSupabaseConfigured() && CURRENT_USER) ? "Облако (Live)" : "Локально";

    summary.textContent =
      `${modeTag} • Аккаунтов: ${ADMIN_USERS_CACHE.length} • Админов: ${adminsCount} • Совпадений (твинки): ${altsCount} • Забанено: ${bannedCount}`;
    renderAdminEconomySummary(ADMIN_USERS_CACHE, ADMIN_PENDING_GRANTS_CACHE);
    renderAdminUsersTable();
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="6" style="color:#fca5a5;text-align:center">Ошибка загрузки списка пользователей: ${escapeHtml(err.message || err)}</td></tr>`;
  }
}

function renderAdminUsersTable() {
  const tbody = document.getElementById("adm-users-tbody");
  const q = (document.getElementById("adm-users-search")?.value || "").trim().toLowerCase();
  const altsOnly = Boolean(document.getElementById("adm-users-alts-only")?.checked);

  const { matchesByUser, sharedIps } = computeAltMatches(ADMIN_USERS_CACHE);

  const pendingByUserId = new Map();
  ADMIN_PENDING_GRANTS_CACHE.forEach((g) => {
    const key = g.target_user_id;
    if (!pendingByUserId.has(key)) pendingByUserId.set(key, []);
    pendingByUserId.get(key).push(g);
  });

  const rows = ADMIN_USERS_CACHE.filter(u => {
    const uname = u.username || u.id;
    const altInfo = matchesByUser.get(uname);
    if (altsOnly && !altInfo?.isAlt) return false;
    if (!q) return true;
    const hay = [
      u.username,
      u.last_ip,
      ...(Array.isArray(u.known_ips) ? u.known_ips : []),
      u.device_info,
      u.device_fp,
      u.device_id
    ].filter(Boolean).join(" ").toLowerCase();
    return hay.includes(q);
  });

  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="6" style="color:var(--muted);text-align:center">Пользователи не найдены.</td></tr>`;
    return;
  }

  const packOptionsHtml = PACKS.map(p => `<option value="${p.id}">${escapeHtml(t(p.i18nKey) || p.name)}</option>`).join("");
  const frag = document.createDocumentFragment();
  rows.forEach(u => {
    const uname = u.username || u.id;
    const isSuper = isSuperAdminName(u.username);
    const isAdm = Boolean(isSuper || u.is_admin);
    const isBanned = Boolean(u.is_banned) && !isSuper;
    const colLen = Array.isArray(u.collection) ? u.collection.length : 0;
    const packCounts = getUserPackCountsFromRecord(u);
    const totalPacks = PACK_KEYS.reduce((sum, k) => sum + packCounts[k], 0);
    const packPillsHtml = PACK_KEYS
      .filter((k) => packCounts[k] > 0)
      .map((k) => `<span class="pack-db-pill pk-${k}">${formatPackShortName(k)} ×${packCounts[k]}</span>`)
      .join("");

    const userPending = pendingByUserId.get(u.id) || [];
    let pendingHtml = "";
    if (userPending.length) {
      const pParts = [];
      const sumUc = userPending.reduce((s, g) => s + Number(g.coins_delta || 0), 0);
      const sumUd = userPending.reduce((s, g) => s + Number(g.ud_delta || 0), 0);
      if (sumUc) pParts.push(`${sumUc > 0 ? "+" : ""}${sumUc} UC`);
      if (sumUd) pParts.push(`${sumUd > 0 ? "+" : ""}${sumUd.toFixed(2)} UD`);
      const pendPackMap = {};
      userPending.forEach((g) => {
        if (g.pack_id && g.pack_qty > 0) {
          pendPackMap[g.pack_id] = (pendPackMap[g.pack_id] || 0) + Number(g.pack_qty);
        }
      });
      Object.entries(pendPackMap).forEach(([pid, qty]) => {
        pParts.push(`${formatPackShortName(pid)} ×${qty}`);
      });
      if (userPending.some((g) => g.grant_all_cards)) pParts.push("Все карты");
      if (userPending.some((g) => g.grant_pass_tier === "plus")) pParts.push("👑 Pass+");
      else if (userPending.some((g) => g.grant_pass_tier === "std")) pParts.push("🎖 Pass");
      pendingHtml = `<div class="pending-grant-badge" title="Игрок получит автоматически при входе или в реальном времени">⏳ В доставке: ${escapeHtml(pParts.join(", "))}</div>`;
    }

    const altInfo = matchesByUser.get(uname) || { isAlt: false, ipPeers: [], devPeers: [] };

    const allIps = [...new Set([u.last_ip, ...(Array.isArray(u.known_ips) ? u.known_ips : [])].filter(Boolean))];
    const mainIp = u.last_ip || allIps[0] || "";
    const ipShared = Boolean(mainIp && sharedIps.has(mainIp));
    const extraIpsCount = Math.max(0, allIps.length - 1);
    const extraIpsTitle = allIps.join(", ");

    const altReasons = [];
    if (altInfo.devPeers.length) altReasons.push(`Устр: ${altInfo.devPeers.join(", ")}`);
    if (altInfo.ipPeers.length) altReasons.push(`IP: ${altInfo.ipPeers.join(", ")}`);

    const shortFp = u.device_fp ? u.device_fp.slice(0, 11) : "";
    const shortDid = u.device_id ? u.device_id.slice(0, 11) : "";

    const tr = document.createElement("tr");
    if (isBanned) tr.className = "is-banned-row";
    else if (altInfo.isAlt) tr.className = "is-alt-row";

    const uPassTier = u.quests_data?.unitedPass?.tierOwned || "free";
    const passBadgeHtml = uPassTier === "plus"
      ? `<span class="pass-user-badge is-plus">👑 Pass+</span>`
      : uPassTier === "std"
        ? `<span class="pass-user-badge is-std">🎖 Pass</span>`
        : "";

    tr.innerHTML = `
      <td>
        <div class="lb-player-cell">
          ${renderPublicAvatarHtml(u.avatar_url || u.quests_data?.avatarUrl || "", u.username, "av-sm")}
          <strong>${escapeHtml(u.username)}</strong>
          ${passBadgeHtml}
          ${isBanned ? `<span class="ban-badge">🚫 БАН</span>` : ""}
        </div>
        ${altInfo.isAlt ? `<div class="alt-warn-badge" title="${escapeHtml(altReasons.join(" | "))}">⚠️ Твинк • ${escapeHtml(altReasons.join(" • "))}</div>` : ""}
      </td>
      <td>${isSuper ? `<span class="admin-badge super-badge">👑 СУПЕР-АДМИН</span>` : isAdm ? `<span class="admin-badge">🛡️ АДМИН</span>` : `<span style="color:var(--muted)">Игрок</span>`}</td>
      <td>
        <div class="admin-ip-cell">
          <div class="admin-ip-row">
            ${mainIp
              ? `<span class="admin-ip-pill ${ipShared ? "is-shared" : ""}" title="${escapeHtml(extraIpsTitle)}">${escapeHtml(mainIp)}</span>`
              : `<span style="color:var(--muted);font-size:0.75rem">IP не записан</span>`}
            ${extraIpsCount > 0 ? `<span class="admin-ip-more" title="Все IP: ${escapeHtml(extraIpsTitle)}">+${extraIpsCount} IP</span>` : ""}
          </div>
          <div class="admin-device-text">${escapeHtml(u.device_info || "Устройство не определено")}</div>
          ${(shortFp || shortDid) ? `<div class="admin-fp-tag" title="FP: ${escapeHtml(u.device_fp || "-")} | ID: ${escapeHtml(u.device_id || "-")}">${escapeHtml(shortFp || shortDid)}</div>` : ""}
        </div>
      </td>
      <td>
        <div><strong>${Number(u.coins ?? 0).toLocaleString("ru-RU")} UC</strong> • <span style="color:#86efac;font-weight:700">${Number(u.ud || 0).toFixed(2)} UD</span></div>
        <div style="font-size:0.74rem;color:var(--muted)">🃏 ${colLen} карт • 🎁 ${totalPacks} паков</div>
        ${packPillsHtml ? `<div class="user-pack-pills">${packPillsHtml}</div>` : ""}
        ${pendingHtml}
      </td>
      <td>${u.wins ?? 0}W / 🔥${u.daily_streak ?? 0}д</td>
      <td>
        <div class="user-actions">
          ${!isSuper ? `<button class="btn btn-sm ${isAdm ? "btn-danger" : "btn-primary"}" data-act="toggle-admin">${isAdm ? "Снять админа" : "🛡️ Админ"}</button>` : `<span style="font-size:0.74rem;color:var(--gold)">Защищён</span>`}
          ${!isSuper ? `<button class="btn btn-sm ${isBanned ? "btn-success" : "btn-danger"}" data-act="toggle-ban">${isBanned ? "✅ Разбан" : "🚫 Бан"}</button>` : ""}
          <button class="btn btn-sm btn-gold" data-act="grant-all-cards">🃏 Все карты</button>
        </div>
        <div class="user-coin-grant">
          <input class="input" type="number" step="any" value="5000" data-coin-qty aria-label="Сумма монет" />
          <select class="select" data-coin-cur aria-label="Валюта">
            <option value="uc">UC</option>
            <option value="ud">UD</option>
          </select>
          <button class="btn btn-sm btn-success" type="button" data-act="grant-coins">🪙 Выдать</button>
        </div>
        <div class="user-pack-grant">
          <select class="select" data-pack-select aria-label="Редкость пака">${packOptionsHtml}</select>
          <input class="input" type="number" min="1" max="100" value="1" data-pack-qty aria-label="Кол-во паков" />
          <button class="btn btn-sm btn-ultra" type="button" data-act="grant-packs">🎁 Выдать паки</button>
        </div>
        <div class="user-pass-grant">
          <button class="btn btn-sm btn-primary" type="button" data-act="grant-pass-std">🎖 +United Pass</button>
          <button class="btn btn-sm btn-gold" type="button" data-act="grant-pass-plus">👑 +United Pass+</button>
        </div>
      </td>
    `;

    tr.querySelector('[data-act="toggle-admin"]')?.addEventListener("click", () => adminModifyUser(u, "toggle-admin"));
    tr.querySelector('[data-act="toggle-ban"]')?.addEventListener("click", () => adminModifyUser(u, "toggle-ban"));
    tr.querySelector('[data-act="grant-coins"]')?.addEventListener("click", () => {
      const cur = tr.querySelector('[data-coin-cur]')?.value || "uc";
      const rawVal = parseFloat(tr.querySelector('[data-coin-qty]')?.value || "0");
      if (!Number.isFinite(rawVal) || rawVal === 0) return toast("Введите сумму (например, 5000).");
      adminModifyUser(u, "grant-coins", { amount: rawVal, currency: cur });
    });
    tr.querySelector('[data-act="grant-all-cards"]')?.addEventListener("click", () => adminModifyUser(u, "grant-all-cards"));
    tr.querySelector('[data-act="grant-packs"]')?.addEventListener("click", () => {
      const packId = tr.querySelector('[data-pack-select]')?.value || "epic";
      const qty = Math.max(1, Math.min(100, parseInt(tr.querySelector('[data-pack-qty]')?.value, 10) || 1));
      adminModifyUser(u, "grant-packs", { packId, qty });
    });
    tr.querySelector('[data-act="grant-pass-std"]')?.addEventListener("click", () => {
      adminModifyUser(u, "grant-pass", { tier: "std" });
    });
    tr.querySelector('[data-act="grant-pass-plus"]')?.addEventListener("click", () => {
      adminModifyUser(u, "grant-pass", { tier: "plus" });
    });

    frag.appendChild(tr);
  });

  tbody.innerHTML = "";
  tbody.appendChild(frag);
}

async function adminModifyUser(targetUser, action, opts = {}) {
  if (!isAdminUser()) return toast("Нет прав администратора.");
  if ((action === "toggle-admin" || action === "toggle-ban") && isSuperAdminName(targetUser.username)) {
    return toast("Нельзя изменить роль или забанить главного администратора s1rok_k.");
  }

  const isSelf = targetUser.username.toLowerCase() === state.username.toLowerCase();

  // Live delivery queue for coins / packs / all cards / United Pass in Cloud mode!
  const isGrantAction = action === "grant-coins" || action === "grant-packs" || action === "grant-all-cards" || action === "grant-pass";
  if (isGrantAction && targetUser._source === "cloud") {
    try {
      let coinsDelta = 0;
      let udDelta = 0;
      let packId = null;
      let packQty = 0;
      let grantAllCards = false;
      let grantPassTier = null;
      let msg = "";

      if (action === "grant-coins") {
        const cur = opts.currency === "ud" ? "ud" : "uc";
        if (cur === "ud") {
          udDelta = Number(Number(opts.amount || 0).toFixed(2));
          msg = `💵 Отправлено ${udDelta > 0 ? "+" : ""}${udDelta} UD игроку ${targetUser.username} (живая доставка)!`;
        } else {
          coinsDelta = Math.trunc(Number(opts.amount || 5000));
          msg = `🪙 Отправлено ${coinsDelta > 0 ? "+" : ""}${coinsDelta} UC игроку ${targetUser.username} (живая доставка)!`;
        }
      } else if (action === "grant-packs") {
        const packObj = PACKS.find(p => p.id === opts.packId);
        if (!packObj) return toast("Неизвестный тип пака.");
        packId = packObj.id;
        packQty = Math.max(1, Math.min(100, parseInt(opts.qty, 10) || 1));
        msg = `🎁 Отправлено: ${t(packObj.i18nKey) || packObj.name} ×${packQty} игроку ${targetUser.username} (живая доставка)!`;
      } else if (action === "grant-all-cards") {
        grantAllCards = true;
        msg = `🃏 Все ${ALL_CARDS.length} карт отправлены игроку ${targetUser.username} (живая доставка)!`;
      } else if (action === "grant-pass") {
        grantPassTier = opts.tier === "plus" ? "plus" : "std";
        const tierLabel = grantPassTier === "plus" ? "👑 United Pass+" : "🎖 United Pass";
        msg = `${tierLabel} отправлен игроку ${targetUser.username} (живая доставка)!`;
      }

      const res = await sendAdminGrant({
        targetUserId: targetUser.id,
        targetUsername: targetUser.username,
        grantedBy: state.username,
        coinsDelta,
        udDelta,
        packId,
        packQty,
        grantAllCards,
        grantPassTier
      });

      if (res.mode === "live_queue") {
        playCoin();
        toast(msg);
        if (isSelf) {
          await claimPendingAdminGrants({ silentEmpty: true });
        }
        await loadAdminUsersList();
        // Refresh again after 1.6s so if the target player was online and auto-claimed, we see updated DB totals immediately
        if (!isSelf) {
          setTimeout(() => {
            if (document.getElementById("sec-admin")?.classList.contains("active")) {
              loadAdminUsersList();
            }
          }, 1600);
        }
        return;
      }

      // If user hasn't run updated schema.sql yet, fall back to direct profile update + broadcast ping + warning
      if (res.mode === "schema_missing") {
        const patch = {};
        if (coinsDelta) patch.coins = Math.max(0, (targetUser.coins || 0) + coinsDelta);
        if (udDelta) patch.ud = Math.max(0, Number(((Number(targetUser.ud) || 0) + udDelta).toFixed(2)));
        if (packId && packQty > 0) {
          const baseQuests = (targetUser.quests_data && typeof targetUser.quests_data === "object")
            ? { ...targetUser.quests_data }
            : {};
          const existingPacks = Array.isArray(baseQuests.packInventory) ? [...baseQuests.packInventory] : [];
          for (let i = 0; i < packQty; i++) existingPacks.push(packId);
          baseQuests.packInventory = existingPacks;
          patch.quests_data = baseQuests;
          patch.pack_counts = computePackCounts(existingPacks);
          patch.total_packs = existingPacks.length;
        }
        if (grantAllCards) {
          const existing = Array.isArray(targetUser.collection) ? [...targetUser.collection] : [];
          const set = new Set(existing);
          ALL_CARDS.forEach(c => { if (!set.has(c.id)) existing.push(c.id); });
          patch.collection = existing;
        }
        if (grantPassTier) {
          const baseQuests = (patch.quests_data || (targetUser.quests_data && typeof targetUser.quests_data === "object" ? { ...targetUser.quests_data } : {}));
          const sched = getUnitedPassSchedule();
          const curUp = (baseQuests.unitedPass && typeof baseQuests.unitedPass === "object") ? { ...baseQuests.unitedPass } : { seasonKey: sched.seasonKey, xp: 0, claimedRewards: {} };
          if (!curUp.seasonKey) curUp.seasonKey = sched.seasonKey;
          if (grantPassTier === "plus" || curUp.tierOwned !== "plus") {
            curUp.tierOwned = grantPassTier;
          }
          baseQuests.unitedPass = curUp;
          patch.quests_data = baseQuests;
        }
        await updateProfileAdmin(targetUser.id, patch);
        pingUserInbox(targetUser.id, { forceReload: true }).catch(() => {});
        if (isSelf) {
          if (patch.coins !== undefined) state.coins = patch.coins;
          if (patch.ud !== undefined) state.ud = patch.ud;
          if (patch.collection !== undefined) state.collection = patch.collection;
          if (patch.quests_data?.packInventory) state.packInventory = [...patch.quests_data.packInventory];
          if (grantPassTier) {
            const up = ensureUnitedPassState();
            if (grantPassTier === "plus" || up.tierOwned !== "plus") up.tierOwned = grantPassTier;
          }
          saveState();
          renderCollection();
          renderMyPacks();
        }
        playCoin();
        toast("⚠️ Выдано напрямую, но выполните новый supabase/schema.sql в Supabase SQL Editor для полноценной живой доставки!");
        await loadAdminUsersList();
        return;
      }
    } catch (err) {
      toast(`Ошибка выдачи: ${err.message || err}`);
      return;
    }
  }

  let patch = {};
  let msg = "";

  if (action === "toggle-admin") {
    const nextAdmin = !Boolean(targetUser.is_admin);
    patch = { is_admin: nextAdmin };
    msg = nextAdmin
      ? `🛡️ Пользователь ${targetUser.username} назначен админом!`
      : `Права админа сняты с ${targetUser.username}.`;
  } else if (action === "toggle-ban") {
    const nextBanned = !Boolean(targetUser.is_banned);
    patch = { is_banned: nextBanned };
    msg = nextBanned
      ? `🚫 Пользователь ${targetUser.username} заблокирован!`
      : `✅ Пользователь ${targetUser.username} разблокирован!`;
  } else if (action === "grant-coins") {
    const cur = opts.currency === "ud" ? "ud" : "uc";
    if (cur === "ud") {
      const d = Number(Number(opts.amount || 0).toFixed(2));
      patch = { ud: Math.max(0, Number(((Number(targetUser.ud) || 0) + d).toFixed(2))) };
      msg = `💵 Выдано ${d > 0 ? "+" : ""}${d} UD пользователю ${targetUser.username}!`;
    } else {
      const d = Math.trunc(Number(opts.amount || 5000));
      patch = { coins: Math.max(0, (targetUser.coins || 0) + d) };
      msg = `🪙 Выдано ${d > 0 ? "+" : ""}${d} UC пользователю ${targetUser.username}!`;
    }
  } else if (action === "grant-all-cards") {
    const existing = Array.isArray(targetUser.collection) ? [...targetUser.collection] : [];
    const set = new Set(existing);
    ALL_CARDS.forEach(c => { if (!set.has(c.id)) existing.push(c.id); });
    patch = { collection: existing };
    msg = `🃏 Все ${ALL_CARDS.length} карт выданы пользователю ${targetUser.username}!`;
  } else if (action === "grant-packs") {
    const packObj = PACKS.find(p => p.id === opts.packId);
    if (!packObj) return toast("Неизвестный тип пака.");
    const qty = Math.max(1, Math.min(100, parseInt(opts.qty, 10) || 1));
    const baseQuests = (targetUser.quests_data && typeof targetUser.quests_data === "object")
      ? { ...targetUser.quests_data }
      : (isSelf && state.quests ? { ...state.quests } : {});
    const existingPacks = Array.isArray(baseQuests.packInventory)
      ? [...baseQuests.packInventory]
      : (isSelf && Array.isArray(state.packInventory) ? [...state.packInventory] : []);
    for (let i = 0; i < qty; i++) existingPacks.push(packObj.id);
    baseQuests.packInventory = existingPacks;
    patch = {
      quests_data: baseQuests,
      pack_counts: computePackCounts(existingPacks),
      total_packs: existingPacks.length
    };
    msg = `🎁 Выдано: ${t(packObj.i18nKey) || packObj.name} ×${qty} пользователю ${targetUser.username}!`;
  } else if (action === "grant-pass") {
    const grantTier = opts.tier === "plus" ? "plus" : "std";
    const baseQuests = (targetUser.quests_data && typeof targetUser.quests_data === "object")
      ? { ...targetUser.quests_data }
      : (isSelf && state.quests ? { ...state.quests } : {});
    const sched = getUnitedPassSchedule();
    const curUp = (baseQuests.unitedPass && typeof baseQuests.unitedPass === "object")
      ? { ...baseQuests.unitedPass }
      : { seasonKey: sched.seasonKey, xp: 0, claimedRewards: {} };
    if (!curUp.seasonKey) curUp.seasonKey = sched.seasonKey;
    if (grantTier === "plus" || curUp.tierOwned !== "plus") {
      curUp.tierOwned = grantTier;
    }
    baseQuests.unitedPass = curUp;
    patch = { quests_data: baseQuests };
    const tierLabel = grantTier === "plus" ? "👑 United Pass+" : "🎖 United Pass";
    msg = `${tierLabel} выдан пользователю ${targetUser.username}!`;
  }

  try {
    if (targetUser._source === "cloud") {
      await updateProfileAdmin(targetUser.id, patch);
    } else {
      const db = loadLocalUsersDB();
      const key = targetUser.username.toLowerCase();
      if (db[key]) {
        db[key] = { ...db[key], ...patch, updated_at: new Date().toISOString() };
        saveLocalUsersDB(db);
      }
    }

    if (isSelf) {
      if (patch.coins !== undefined) state.coins = patch.coins;
      if (patch.ud !== undefined) state.ud = patch.ud;
      if (patch.collection !== undefined) state.collection = patch.collection;
      if (patch.is_admin !== undefined) state.isAdmin = patch.is_admin;
      if (patch.quests_data !== undefined) {
        state.quests = patch.quests_data;
        if (Array.isArray(patch.quests_data.packInventory)) {
          state.packInventory = [...patch.quests_data.packInventory];
        }
      }
      saveState();
      renderCollection();
      renderMyPacks();
    }

    toast(msg);
    await loadAdminUsersList();
  } catch (err) {
    toast(`Ошибка обновления пользователя: ${err.message || err}`);
  }
}

// ============================================================
// LIVE DELIVERY RECEIVER FOR RECIPIENT PLAYER
// ============================================================
async function claimPendingAdminGrants({ silentEmpty = true, forceReloadProfile = false } = {}) {
  if (!CURRENT_USER || !isAuthenticatedPlayer()) return;
  if (liveGrantClaimInFlight) return;
  liveGrantClaimInFlight = true;

  try {
    const grants = await claimMyAdminGrants();
    if (!grants.length) {
      // Fallback: if schema.sql hasn't been deployed yet and admin sent forceReload broadcast
      if (forceReloadProfile && !getCloudDirty(CURRENT_USER.id)) {
        const fresh = await loadCloudProfile(CURRENT_USER.id);
        if (fresh) {
          let changed = false;
          if (typeof fresh.coins === "number" && fresh.coins !== state.coins) {
            state.coins = fresh.coins;
            changed = true;
          }
          if (fresh.ud !== undefined && Number(fresh.ud) !== Number(state.ud || 0)) {
            state.ud = Number(fresh.ud || 0);
            changed = true;
          }
          const cloudInv = Array.isArray(fresh.quests_data?.packInventory)
            ? fresh.quests_data.packInventory
            : expandPackCounts(fresh.pack_counts);
          if (cloudInv.length !== (state.packInventory || []).length) {
            state.packInventory = [...cloudInv];
            changed = true;
          }
          const cloudPassTier = fresh.quests_data?.unitedPass?.tierOwned;
          if (cloudPassTier === "std" || cloudPassTier === "plus") {
            const up = ensureUnitedPassState();
            if (cloudPassTier !== up.tierOwned && (cloudPassTier === "plus" || up.tierOwned === "free")) {
              up.tierOwned = cloudPassTier;
              changed = true;
            }
          }
          if (changed) {
            saveState();
            playCoin();
            toast("🎁 Получено обновление баланса / паков / пасса от администратора!");
          }
        }
      }
      return;
    }

    let totalCoins = 0;
    let totalUd = 0;
    const packsAdded = {};
    let grantedAllCards = false;
    let grantedPassTier = null;
    const senders = new Set();

    for (const g of grants) {
      if (g.granted_by) senders.add(g.granted_by);
      const dc = Math.trunc(Number(g.coins_delta || 0));
      const du = Number(Number(g.ud_delta || 0).toFixed(2));
      if (dc) {
        state.coins = Math.max(0, (state.coins || 0) + dc);
        totalCoins += dc;
      }
      if (du) {
        state.ud = Math.max(0, Number(((state.ud || 0) + du).toFixed(2)));
        totalUd = Number((totalUd + du).toFixed(2));
      }
      if (g.pack_id && Number(g.pack_qty) > 0) {
        const qty = Math.min(200, Math.max(0, parseInt(g.pack_qty, 10) || 0));
        if (!Array.isArray(state.packInventory)) state.packInventory = [];
        for (let i = 0; i < qty; i++) state.packInventory.push(g.pack_id);
        packsAdded[g.pack_id] = (packsAdded[g.pack_id] || 0) + qty;
      }
      if (g.grant_all_cards) {
        const owned = new Set(state.collection);
        ALL_CARDS.forEach(c => { if (!owned.has(c.id)) state.collection.push(c.id); });
        grantedAllCards = true;
      }
      if (g.grant_pass_tier === "std" || g.grant_pass_tier === "plus") {
        const up = ensureUnitedPassState();
        if (g.grant_pass_tier === "plus" || up.tierOwned !== "plus") {
          up.tierOwned = g.grant_pass_tier;
        }
        if (g.grant_pass_tier === "plus" || grantedPassTier !== "plus") {
          grantedPassTier = g.grant_pass_tier;
        }
      }
    }

    saveState();
    renderCollection();
    renderSquad();
    renderPacks();
    renderMyPacks();

    const parts = [];
    if (totalCoins) parts.push(`${totalCoins > 0 ? "+" : ""}${totalCoins.toLocaleString("ru-RU")} UC`);
    if (totalUd) parts.push(`${totalUd > 0 ? "+" : ""}${totalUd.toFixed(2)} UD`);
    Object.entries(packsAdded).forEach(([pid, qty]) => {
      const pObj = PACKS.find(p => p.id === pid);
      parts.push(`${pObj ? (t(pObj.i18nKey) || pObj.name) : pid} ×${qty}`);
    });
    if (grantedAllCards) parts.push(`Все ${ALL_CARDS.length} карт`);
    if (grantedPassTier === "plus") parts.push("👑 United Pass+");
    else if (grantedPassTier === "std") parts.push("🎖 United Pass");

    if (parts.length) {
      if (grantedPassTier === "plus") playGoldWalkout();
      else if (grantedPassTier === "std" || grantedAllCards || Object.keys(packsAdded).length > 0) playWin();
      else playCoin();
      const fromTxt = senders.size ? ` от ${[...senders].join(", ")}` : "";
      toast(`🎁 Живая доставка${fromTxt}: ${parts.join(", ")}!`);
    }
  } catch (err) {
    console.warn("claimPendingAdminGrants error:", err);
  } finally {
    liveGrantClaimInFlight = false;
  }
}

function stopLiveGrantListener() {
  if (liveGrantPollHandle) {
    clearInterval(liveGrantPollHandle);
    liveGrantPollHandle = null;
  }
  if (liveGrantUnsubscribe) {
    const unsub = liveGrantUnsubscribe;
    liveGrantUnsubscribe = null;
    try { unsub(); } catch {}
  }
}

async function startLiveGrantListener(userId) {
  stopLiveGrantListener();
  if (!userId || !isSupabaseConfigured()) return;

  liveGrantUnsubscribe = await subscribeToAdminGrants(userId, ({ payload }) => {
    claimPendingAdminGrants({
      silentEmpty: true,
      forceReloadProfile: Boolean(payload?.forceReload)
    });
  });

  // Fallback polling every 8 seconds in case Realtime WebSocket sleeps on mobile
  liveGrantPollHandle = setInterval(() => {
    if (!document.hidden && CURRENT_USER) {
      claimPendingAdminGrants({ silentEmpty: true });
    }
  }, 8000);
}

function openAdminEditCard(card) {
  document.querySelector('[data-tab="admin"]').click();
  document.getElementById("adm-id").value = card.id;
  document.getElementById("adm-season").value = card.season;
  document.getElementById("adm-country").value = card.country;
  document.getElementById("adm-artist").value = card.artist;
  document.getElementById("adm-song").value = card.song;
  document.getElementById("adm-mel").value = card.mel;
  document.getElementById("adm-lyr").value = card.lyr;
  document.getElementById("adm-ins").value = card.ins;
  document.getElementById("adm-rarity").value = card.baseRarity || card.rarity;
  document.getElementById("adm-yt").value = getCachedVideoId(card) || "";
  const nfNameEl = document.getElementById("adm-nf-name");
  const nfPlaceEl = document.getElementById("adm-nf-place");
  if (nfNameEl) nfNameEl.value = card.nfName || "";
  if (nfPlaceEl) nfPlaceEl.value = card.nfPlace || "";
  toast(`Карта ${card.id} загружена в редактор`);
}

function bindAdminPanel() {
  document.getElementById("adm-add-coins-btn").addEventListener("click", () => {
    if (!isAdminUser()) return;
    const val = parseInt(document.getElementById("adm-coins-input").value, 10) || 10000;
    state.coins += val;
    saveState();
    playCoin();
    toast(`👑 Начислено +${val} ${APP_CONFIG.CURRENCY_SYMBOL}`);
  });

  document.getElementById("adm-set-coins-btn").addEventListener("click", () => {
    if (!isAdminUser()) return;
    const val = Math.max(0, parseInt(document.getElementById("adm-coins-input").value, 10) || 0);
    state.coins = val;
    saveState();
    playCoin();
    toast(`👑 Баланс установлен: ${val} ${APP_CONFIG.CURRENCY_SYMBOL}`);
  });

  document.getElementById("adm-unlock-all-btn").addEventListener("click", () => {
    if (!isAdminUser()) return;
    const owned = new Set(state.collection);
    ALL_CARDS.forEach(c => { if (!owned.has(c.id)) state.collection.push(c.id); });
    saveState();
    renderCollection();
    toast(`👑 Все ${ALL_CARDS.length} карточек добавлены в коллекцию!`);
  });

  document.getElementById("adm-unlock-golds-btn").addEventListener("click", () => {
    if (!isAdminUser()) return;
    const legs = ALL_CARDS.filter(c => (c.baseRarity || c.rarity) === "legendary");
    legs.forEach(c => {
      for (let i = 0; i < 6; i++) state.collection.push(c.id);
    });
    saveState();
    renderCollection();
    playGoldWalkout();
    toast(`👑 Выданы все ${legs.length} Легендарок по ×6 (можно сразу эволюционировать в Сверхлегендарные >100)!`);
  });

  document.getElementById("adm-max-all-btn").addEventListener("click", () => {
    if (!isAdminUser()) return;
    if (!state.cardUpgrades) state.cardUpgrades = {};
    const ownedSet = new Set(state.collection);
    ALL_CARDS.forEach(c => {
      if (!ownedSet.has(c.id)) state.collection.push(c.id);
      const eff = getEffectiveCard(c, { usePlayerUpgrade: false });
      state.cardUpgrades[c.id] = eff.maxSteps;
    });
    saveState();
    renderCollection();
    renderSquad();
    playGoldWalkout();
    toast(`🌈 Все ${ALL_CARDS.length} карточек прокачаны до максимальной редкости (включая Сверхлегендарные >100)!`);
  });

  document.getElementById("adm-reset-daily-btn").addEventListener("click", () => {
    if (!isAdminUser()) return;
    state.lastDailyMsk = null;
    state.freeDropsUsed = 0;
    saveState();
    renderPacks();
    toast("👑 Таймер подарка МСК и лимит 50/50 бесплатных Паков сброшены!");
  });

  document.getElementById("adm-clear-col-btn").addEventListener("click", () => {
    if (!isAdminUser()) return;
    state.collection = [];
    state.cardUpgrades = {};
    state.squad = Array(SQUAD_SIZE).fill(null);
    saveState();
    renderCollection();
    renderSquad();
    toast("Коллекция, прокачки и состав очищены.");
  });

  document.getElementById("adm-add-wins-btn").addEventListener("click", () => {
    if (!isAdminUser()) return;
    state.wins += 10;
    saveState();
    toast("👑 +10 побед добавлено в профиль!");
  });

  document.querySelectorAll("[data-adm-free-pack]").forEach(btn => {
    btn.addEventListener("click", () => {
      if (!isAdminUser()) return;
      const pack = PACKS.find(p => p.id === btn.dataset.admFreePack);
      if (pack) openPack(pack, { free: true, labelOverride: `👑 Админ-пак: ${pack.name}` });
    });
  });

  document.getElementById("adm-give-card-btn").addEventListener("click", () => {
    if (!isAdminUser()) return;
    const cardId = document.getElementById("adm-give-card-select").value;
    const qty = Math.max(1, Math.min(50, parseInt(document.getElementById("adm-give-card-qty").value, 10) || 1));
    const card = CARD_MAP.get(cardId);
    if (!card) return;
    for (let i = 0; i < qty; i++) state.collection.push(card.id);
    saveState();
    renderCollection();
    playCoin();
    toast(`👑 Выдано: ${card.artist} — ${card.song} (×${qty})`);
  });

  document.getElementById("adm-test-walkout-btn").addEventListener("click", () => {
    if (!isAdminUser()) return;
    const legs = ALL_CARDS.filter(c => (c.baseRarity || c.rarity) === "legendary");
    const sample = legs[Math.floor(Math.random() * legs.length)] || ALL_CARDS[0];
    if (sample) {
      const eff = getEffectiveCard(sample);
      triggerWalkout(eff, {
        title: eff.rarity === "ultra_legendary" ? "🌈 СВЕРХЛЕГЕНДАРНАЯ! 🌈" : "🌟 ЛЕГЕНДАРНАЯ КАРТА 🌟",
        ultra: eff.rarity === "ultra_legendary"
      });
    }
  });

  document.getElementById("adm-test-ultra-walkout-btn")?.addEventListener("click", () => {
    if (!isAdminUser()) return;
    const legs = ALL_CARDS.filter(c => (c.baseRarity || c.rarity) === "legendary");
    const sample = legs[Math.floor(Math.random() * legs.length)] || ALL_CARDS[0];
    if (sample) {
      const mel = Math.max(115, Math.min(125, sample.mel + 26));
      const lyr = Math.max(115, Math.min(125, sample.lyr + 26));
      const ins = Math.max(115, Math.min(125, sample.ins + 26));
      const ovr = Math.round((mel + lyr + ins) / 3);
      triggerUltraWalkout({ ...sample, rarity: "ultra", mel, lyr, ins, ovr, isMaxed: true });
    }
  });

  document.getElementById("adm-users-refresh-btn").addEventListener("click", loadAdminUsersList);
  document.getElementById("adm-export-economy-csv-btn")?.addEventListener("click", exportAdminEconomyCsv);
  document.getElementById("adm-users-search").addEventListener("input", debounce(renderAdminUsersTable, 120));
  document.getElementById("adm-users-alts-only")?.addEventListener("change", renderAdminUsersTable);

  document.getElementById("adm-save-card-btn").addEventListener("click", () => {
    if (!isAdminUser()) return;
    const id = document.getElementById("adm-id").value.trim() || `custom-${Date.now()}`;
    const season = parseInt(document.getElementById("adm-season").value, 10) || 1;
    const country = document.getElementById("adm-country").value.trim() || "Lithuania";
    const code = COUNTRY_CODES[country.toLowerCase()] || "eu";
    const artist = document.getElementById("adm-artist").value.trim() || "Unknown";
    const song = document.getElementById("adm-song").value.trim() || "Untitled";
    const mel = Math.max(50, Math.min(120, parseInt(document.getElementById("adm-mel").value, 10) || 80));
    const lyr = Math.max(50, Math.min(120, parseInt(document.getElementById("adm-lyr").value, 10) || 80));
    const ins = Math.max(50, Math.min(120, parseInt(document.getElementById("adm-ins").value, 10) || 80));
    const ovr = Math.round((mel + lyr + ins) / 3);
    const rarity = document.getElementById("adm-rarity").value;
    const yt = document.getElementById("adm-yt").value.trim();
    const nfName = (document.getElementById("adm-nf-name")?.value || "").trim();
    const nfPlaceRaw = parseInt(document.getElementById("adm-nf-place")?.value || "", 10);
    const nfPlace = Number.isFinite(nfPlaceRaw) && nfPlaceRaw > 0 ? nfPlaceRaw : null;
    const isNationalFinal = Boolean(nfName);

    const existingIdx = ALL_CARDS.findIndex(c => c.id === id);
    const existing = existingIdx >= 0 ? ALL_CARDS[existingIdx] : null;
    const updated = {
      id, season, country, code, artist, song,
      youtubeQuery: `${artist} - ${song}`,
      place: isNationalFinal ? null : (existing?.place ?? null),
      points: existing?.points ?? 0,
      mel, lyr, ins, ovr, rarity, baseRarity: rarity,
      status: isNationalFinal ? `${nfName}${nfPlace ? ` • #${nfPlace}` : ""}` : (existing?.status || "Полуфинал (NQ)"),
      youtubeId: yt,
      needsSync: false,
      ...(isNationalFinal ? { isNationalFinal: true, nfName, nfPlace } : {})
    };

    if (yt) setCachedVideoId(id, yt);
    if (existingIdx >= 0) ALL_CARDS[existingIdx] = updated;
    else ALL_CARDS.push(updated);

    rebuildCardMap();
    populateAdminCardSelect();
    saveAdminCardsLocal();
    renderCollection();
    renderSquad();
    toast(`👑 Карта «${artist} — ${song}» сохранена!`);
  });

  document.getElementById("adm-yt-batch-btn").addEventListener("click", async () => {
    if (!isAdminUser()) return;
    const targets = ALL_CARDS.filter(c => !c.needsSync && !getCachedVideoId(c)).slice(0, 25);
    if (!targets.length) return toast("Все клипы уже найдены!");
    toast(`Поиск клипов для ${targets.length} карт...`);
    let found = 0;
    for (const card of targets) {
      const vid = await resolveCardYouTubeId(card, { force: true });
      if (vid) found++;
    }
    saveAdminCardsLocal();
    renderCollection();
    toast(`📺 Найдено клипов: ${found} из ${targets.length}`);
  });

  document.getElementById("adm-export-json-btn").addEventListener("click", () => {
    if (!isAdminUser()) return;
    const blob = new Blob([JSON.stringify(ALL_CARDS, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "cards.json";
    a.click();
    toast("Файл cards.json скачан — замените им data/cards.json на хостинге!");
  });
}

// ---------------- Auth (Username + Password ONLY) & Modals ----------------
function bindModals() {
  document.querySelectorAll("[data-close-modal]").forEach(btn => {
    btn.addEventListener("click", () => {
      const modal = btn.closest(".modal-backdrop");
      modal.classList.remove("open");
      if (modal.id === "detail-modal") document.getElementById("detail-yt-wrap").innerHTML = "";
      if (modal.id === "daily-modal") stopMskClock();
    });
  });

  document.getElementById("mute-btn").addEventListener("click", () => {
    toggleMute();
    updateTopbar();
  });

  document.getElementById("daily-btn").addEventListener("click", () => {
    renderDailyGiftsModal();
    document.getElementById("daily-modal").classList.add("open");
    startMskClock();
  });
  document.getElementById("claim-daily-btn").addEventListener("click", claimDailyGift);

  document.getElementById("user-btn").addEventListener("click", () => {
    document.getElementById("auth-modal").classList.add("open");
    renderAuthModalState();
  });

  const performLogin = async (username, pass, fromGate = false) => {
    const showErr = (m) => {
      if (fromGate) setAuthGateError(m);
      toast(m);
    };
    setAuthGateError("");
    if (!username || !pass) return showErr("Введите никнейм и пароль.");

    await refreshClientIdentity();

    if (isSupabaseConfigured()) {
      try {
        const user = await signInUsername(username, pass);
        const ok = await handleCloudUserSignedIn(user);
        if (!ok) {
          if (fromGate) setAuthGateError("🚫 Ваш аккаунт заблокирован администратором.");
          syncAuthGateUI({ checking: false });
          return;
        }
        document.getElementById("auth-modal").classList.remove("open");
        syncAuthGateUI({ checking: false });
        toast(`С возвращением, ${state.username}!`);
      } catch (err) {
        showErr(err.message || "Ошибка входа");
      }
      return;
    }

    const db = loadLocalUsersDB();
    const rec = db[username.toLowerCase()];
    if (!rec || rec.passHash !== simplePassHash(pass)) {
      return showErr("Неверный никнейм или пароль (или сначала нажмите «Регистрация»).");
    }
    if (rec.is_banned && !isSuperAdminName(rec.username)) {
      return showErr("🚫 Ваш аккаунт заблокирован администратором.");
    }
    applyLocalUserRecord(rec);
    document.getElementById("auth-modal").classList.remove("open");
    syncAuthGateUI({ checking: false });
    toast(isAdminUser() ? `👑 Добро пожаловать, админ ${state.username}!` : `С возвращением, ${state.username}!`);
  };

  const performRegister = async (username, pass, fromGate = false) => {
    const showErr = (m) => {
      if (fromGate) setAuthGateError(m);
      toast(m);
    };
    setAuthGateError("");
    if (username.length < 2) return showErr("Никнейм должен быть от 2 символов.");
    if (pass.length < 6) return showErr("Пароль должен быть минимум 6 символов.");

    const identity = await refreshClientIdentity();
    const isSuper = isSuperAdminName(username);

    // Client-side device lock check (extra layer against alt accounts on the same browser)
    const prevRegUser = localStorage.getItem(REGISTERED_DEVICE_USER_KEY);
    if (!isSuper && prevRegUser && prevRegUser.toLowerCase() !== username.toLowerCase()) {
      return showErr(`Защита от вторых аккаунтов: на этом устройстве уже создан аккаунт (${prevRegUser}). Войдите в него.`);
    }

    if (isSupabaseConfigured()) {
      try {
        const user = await signUpUsername(username, pass, identity);
        if (user) {
          localStorage.setItem(REGISTERED_DEVICE_USER_KEY, username);
          const ok = await handleCloudUserSignedIn(user);
          if (!ok) {
            syncAuthGateUI({ checking: false });
            return;
          }
        }
        document.getElementById("auth-modal").classList.remove("open");
        syncAuthGateUI({ checking: false });
        toast(`Аккаунт ${username} создан!`);
      } catch (err) {
        showErr(err.message || "Ошибка регистрации");
      }
      return;
    }

    const db = loadLocalUsersDB();
    const key = username.toLowerCase();
    if (db[key]) return showErr("Этот никнейм уже занят. Нажмите «Войти».");

    if (!isSuper) {
      const existingAlt = Object.values(db).find(u =>
        (identity.deviceId && u.device_id === identity.deviceId) ||
        (identity.deviceFp && u.device_fp === identity.deviceFp) ||
        (identity.ip && (u.last_ip === identity.ip || (Array.isArray(u.known_ips) && u.known_ips.includes(identity.ip))))
      );
      if (existingAlt) {
        return showErr(`Защита от вторых аккаунтов: с этого устройства/IP уже создан аккаунт (${existingAlt.username}).`);
      }
    }

    const nowIso = new Date().toISOString();
    const rec = {
      id: `local-${Date.now()}`,
      username,
      passHash: simplePassHash(pass),
      is_admin: isSuper,
      is_banned: false,
      coins: APP_CONFIG.STARTING_COINS,
      ud: 0,
      collection: [],
      card_upgrades: {},
      squad: Array(SQUAD_SIZE).fill(null),
      wins: 0,
      losses: 0,
      last_daily_msk: null,
      daily_streak: 0,
      free_drops_msk: null,
      free_drops_used: 0,
      quests_data: {},
      last_ip: identity.ip || null,
      known_ips: identity.ip ? [identity.ip] : [],
      device_id: identity.deviceId || null,
      device_fp: identity.deviceFp || null,
      device_info: identity.deviceInfo || null,
      last_seen_at: nowIso,
      created_at: nowIso
    };
    db[key] = rec;
    saveLocalUsersDB(db);
    localStorage.setItem(REGISTERED_DEVICE_USER_KEY, username);
    applyLocalUserRecord(rec);
    document.getElementById("auth-modal").classList.remove("open");
    syncAuthGateUI({ checking: false });
    toast(isAdminUser() ? `👑 Аккаунт супер-админа ${username} создан!` : `Аккаунт ${username} создан!`);
  };

  document.getElementById("auth-login-btn").addEventListener("click", () => {
    performLogin(
      document.getElementById("auth-username").value.trim(),
      document.getElementById("auth-pass").value,
      false
    );
  });

  document.getElementById("auth-register-btn").addEventListener("click", () => {
    performRegister(
      document.getElementById("auth-username").value.trim(),
      document.getElementById("auth-pass").value,
      false
    );
  });

  document.getElementById("gate-login-btn")?.addEventListener("click", () => {
    performLogin(
      document.getElementById("gate-username").value.trim(),
      document.getElementById("gate-pass").value,
      true
    );
  });

  document.getElementById("gate-register-btn")?.addEventListener("click", () => {
    performRegister(
      document.getElementById("gate-username").value.trim(),
      document.getElementById("gate-pass").value,
      true
    );
  });

  document.getElementById("gate-pass")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      performLogin(
        document.getElementById("gate-username").value.trim(),
        document.getElementById("gate-pass").value,
        true
      );
    }
  });

  document.getElementById("auth-pass")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      performLogin(
        document.getElementById("auth-username").value.trim(),
        document.getElementById("auth-pass").value,
        false
      );
    }
  });

  document.getElementById("auth-logout-btn").addEventListener("click", async () => {
    stopLiveGrantListener();
    try { await flushCloudSave(3500); } catch {}
    if (_cloudRetryTimer) { clearTimeout(_cloudRetryTimer); _cloudRetryTimer = null; }
    _cloudSaveQueued = null;
    await signOutUser();
    CURRENT_USER = null;
    state.username = t("profileGuest");
    state.isLoggedIn = false;
    state.isAdmin = false;
    state.isBanned = false;
    saveState();
    renderAuthModalState();
    document.getElementById("auth-modal").classList.remove("open");
    document.getElementById("settings-modal").classList.remove("open");
    if (document.getElementById("sec-admin").classList.contains("active")) {
      navigateToTab("mypacks", { push: true });
    }
    syncAuthGateUI({ checking: false });
    toast(t("signedOutToast"));
  });

  document.getElementById("settings-btn").addEventListener("click", () => {
    if (!isAdminUser()) return toast("Настройки API доступны только администратору.");
    const sb = getSupabaseConfig();
    document.getElementById("cfg-yt-key").value = getEffectiveYouTubeKey();
    document.getElementById("cfg-sb-url").value = sb.url;
    document.getElementById("cfg-sb-key").value = sb.key;
    document.getElementById("settings-modal").classList.add("open");
  });

  document.getElementById("save-settings-btn").addEventListener("click", () => {
    if (!isAdminUser()) return toast("Настройки API доступны только администратору.");
    setCustomYouTubeKey(document.getElementById("cfg-yt-key").value);
    setCustomSupabaseConfig(
      document.getElementById("cfg-sb-url").value,
      document.getElementById("cfg-sb-key").value
    );
    document.getElementById("settings-modal").classList.remove("open");
    renderCollection();
    renderSquad();
    toast("👑 Настройки API сохранены!");
  });
}

function applyLocalUserRecord(rec) {
  CURRENT_USER = null;
  state.username = rec.username;
  state.lastUsernameChangeAt = rec.last_username_change_at || rec.quests_data?.lastUsernameChangeAt || null;
  state.isLoggedIn = true;
  state.isAdmin = Boolean(rec.is_admin || isSuperAdminName(rec.username));
  state.isBanned = Boolean(rec.is_banned) && !isSuperAdminName(rec.username);
  state.coins = rec.coins ?? APP_CONFIG.STARTING_COINS;
  state.ud = Number(rec.ud || 0);
  state.collection = Array.isArray(rec.collection) ? rec.collection : [];
  state.cardUpgrades = rec.card_upgrades || {};
  state.squad = normalizeSquadArray(rec.squad);
  state.wins = rec.wins || 0;
  state.losses = rec.losses || 0;
  state.lastDailyMsk = rec.last_daily_msk || null;
  state.dailyStreak = rec.daily_streak || 0;
  state.freeDropsMsk = rec.free_drops_msk || null;
  state.freeDropsUsed = rec.free_drops_used || 0;
  state.quests = rec.quests_data || {};
  state.claimedCollectionSets = state.quests?.claimedCollectionSets || {};
  state.packInventory = Array.isArray(state.quests?.packInventory) ? [...state.quests.packInventory] : [];
  state.avatarDataUrl = rec.avatar_url || state.quests?.avatarUrl || "";
  state.lastIp = CLIENT_IDENTITY.ip || rec.last_ip || "";
  state.knownIps = mergeKnownIps(rec.known_ips, state.lastIp);
  state.deviceId = CLIENT_IDENTITY.deviceId || rec.device_id || "";
  state.deviceFp = CLIENT_IDENTITY.deviceFp || rec.device_fp || "";
  state.deviceInfo = CLIENT_IDENTITY.deviceInfo || rec.device_info || "";
  saveState();
  renderPacks();
  renderCollection();
  renderSquad();
}

function renderAuthModalState() {
  const loggedInBox = document.getElementById("auth-logged-in");
  const formBox = document.getElementById("auth-form-box");
  if (state.isLoggedIn) {
    loggedInBox.style.display = "block";
    formBox.style.display = "none";
    const roleTag = isSuperAdminName(state.username) ? " [СУПЕР-АДМИН]" : isAdminUser() ? " [АДМИН]" : "";
    document.getElementById("auth-user-info").textContent =
      `${state.username}${roleTag} • Баланс: ${state.coins} UC • Побед: ${state.wins} • Бесплатных паков: ${getFreeDropsRemaining()}/50`;
  } else {
    loggedInBox.style.display = "none";
    formBox.style.display = "block";
  }
}

async function handleCloudUserSignedIn(user) {
  await refreshClientIdentity();
  CURRENT_USER = user;
  const loadRes = await loadCloudProfileDetailed(user.id);

  // Protect cloud profile if Supabase had a transient network/server error
  if (loadRes.status === "error") {
    const fallbackName = user.user_metadata?.username || "";
    const localBelongsToUser =
      state._ownerId === user.id ||
      (fallbackName && state.username && state.username.toLowerCase() === fallbackName.toLowerCase());
    if (localBelongsToUser) {
      state.isLoggedIn = true;
      state._ownerId = user.id;
      saveState({ skipCloud: true });
      renderPacks();
      renderCollection();
      renderSquad();
      toast("⚠️ Нет связи с сервером — открыта локальная копия профиля. Данные защищены от сброса.");
      return true;
    }
    CURRENT_USER = null;
    toast("⚠️ Ошибка загрузки профиля из облака. Проверьте интернет и обновите страницу.");
    return false;
  }

  const profile = loadRes.profile;
  if (profile) {
    const uname = profile.username || user.user_metadata?.username || "Игрок";
    if (profile.is_banned && !isSuperAdminName(uname)) {
      await signOutUser();
      CURRENT_USER = null;
      state.username = "Гость";
      state.isLoggedIn = false;
      state.isAdmin = false;
      state.isBanned = false;
      saveState({ skipCloud: true });
      toast("🚫 Ваш аккаунт заблокирован администратором (нарушение правил / второй аккаунт).");
      return false;
    }

    // Check if this browser holds unsynced newer progress for THIS EXACT user (e.g. prior failed cloud upsert)
    const dirty = getCloudDirty(user.id);
    const localBelongsToUser =
      state._ownerId === user.id ||
      (state.isLoggedIn && state.username && state.username.toLowerCase() === uname.toLowerCase());
    const cloudUpdatedMs = Date.parse(profile.updated_at || "") || 0;
    const localUpdatedMs = Number(dirty?.ts || state._localUpdatedAt || 0);
    const preserveUnsyncedLocal = Boolean(dirty && localBelongsToUser && localUpdatedMs > cloudUpdatedMs + 1500);

    state.username = uname;
    state._ownerId = user.id;
    state.lastUsernameChangeAt = profile.last_username_change_at || profile.quests_data?.lastUsernameChangeAt || null;
    state.isLoggedIn = true;
    state.isAdmin = Boolean(profile.is_admin || isSuperAdminName(state.username));
    state.isBanned = false;

    if (!preserveUnsyncedLocal) {
      state.coins = profile.coins ?? APP_CONFIG.STARTING_COINS;
      state.ud = Number(profile.ud || 0);
      state.collection = Array.isArray(profile.collection) ? profile.collection : [];
      state.cardUpgrades = profile.card_upgrades || {};
      state.squad = normalizeSquadArray(profile.squad);
      state.wins = profile.wins || 0;
      state.losses = profile.losses || 0;
      state.lastDailyMsk = profile.last_daily_msk || null;
      state.dailyStreak = profile.daily_streak || 0;
      state.freeDropsMsk = profile.free_drops_msk || null;
      state.freeDropsUsed = profile.free_drops_used || 0;
      state.quests = profile.quests_data || {};
      state.claimedCollectionSets = state.quests?.claimedCollectionSets || {};
      state.avatarDataUrl = profile.avatar_url || state.quests?.avatarUrl || "";
      if (Array.isArray(state.quests?.packInventory) && state.quests.packInventory.length > 0) {
        state.packInventory = [...state.quests.packInventory];
      } else if (profile.pack_counts && typeof profile.pack_counts === "object") {
        state.packInventory = expandPackCounts(profile.pack_counts);
      } else {
        state.packInventory = Array.isArray(state.quests?.packInventory) ? [...state.quests.packInventory] : [];
      }
      clearCloudDirty(user.id);
    }

    state.lastIp = CLIENT_IDENTITY.ip || profile.last_ip || "";
    state.knownIps = mergeKnownIps(profile.known_ips, state.lastIp);
    state.deviceId = CLIENT_IDENTITY.deviceId || profile.device_id || "";
    state.deviceFp = CLIENT_IDENTITY.deviceFp || profile.device_fp || "";
    state.deviceInfo = CLIENT_IDENTITY.deviceInfo || profile.device_info || "";

    saveState();
    if (preserveUnsyncedLocal) {
      toast("🔄 Несинхронизированный прогресс сохранён и отправлен в облако!");
    }
  } else {
    // Genuinely new cloud account (profile row does not exist yet)
    if (state._ownerId !== user.id) {
      state.quests = {};
      state.avatarDataUrl = "";
      state.claimedCollectionSets = {};
      state.lastUsernameChangeAt = state.lastDailyMsk = state.freeDropsMsk = null;
      state.dailyStreak = state.freeDropsUsed = 0;
      state.coins = APP_CONFIG.STARTING_COINS;
      state.ud = 0;
      state.collection = [];
      state.cardUpgrades = {};
      state.packInventory = [];
      state.squad = Array(SQUAD_SIZE).fill(null);
      state.wins = 0;
      state.losses = 0;
    }
    state.username = user.user_metadata?.username || "Игрок";
    state._ownerId = user.id;
    state.isLoggedIn = true;
    state.isAdmin = isSuperAdminName(state.username);
    state.isBanned = false;
    state.lastIp = CLIENT_IDENTITY.ip || "";
    state.knownIps = mergeKnownIps([], state.lastIp);
    state.deviceId = CLIENT_IDENTITY.deviceId || "";
    state.deviceFp = CLIENT_IDENTITY.deviceFp || "";
    state.deviceInfo = CLIENT_IDENTITY.deviceInfo || "";
    saveState();
    await flushCloudSave(4000);
  }
  renderPacks();
  renderCollection();
  renderSquad();
  startLiveGrantListener(user.id).catch(() => {});
  sitePresenceHandle?.updateMeta?.({ userId: user.id, username: state.username, avatarUrl: state.avatarDataUrl || "" }).catch(() => {});
  claimPendingAdminGrants({ silentEmpty: true }).catch(() => {});
  return true;
}

// ============================================================
// CLEAN URL ROUTING (/MyPacksPage, /ShopPage, /CollectionPage, /InventoryPage, /MyProfilePage...)
// ============================================================
const TAB_TO_ROUTE = {
  home:       "/HomePage",
  pass:       "/UnitedPassPage",
  event:      "/NewYearEventPage",
  mypacks:    "/MyPacksPage",
  packs:      "/ShopPage",
  collection: "/CollectionPage",
  inventory:  "/InventoryPage",
  battle:     "/MiniGamesPage",
  nonstop:    "/NonStopHits",
  profile:    "/MyProfilePage",
  squad:      "/SquadPage",
  quests:     "/QuestsPage",
  admin:      "/AdminPage"
};

const ROUTE_TO_TAB = Object.fromEntries(
  Object.entries(TAB_TO_ROUTE).map(([tab, route]) => [route.toLowerCase(), tab])
);

const TAB_PAGE_TITLES = {
  home:       "Home",
  pass:       "United Pass",
  event:      "New Year Event",
  mypacks:    "My Packs",
  packs:      "Shop",
  collection: "Collection Book",
  inventory:  "Inventory",
  battle:     "Mini-Games",
  nonstop:    "Non Stop Hits 24/7",
  profile:    "My Profile",
  squad:      "Squad",
  quests:     "Quests",
  admin:      "Admin Panel"
};

function resolveTabFromLocation() {
  const isFile = window.location.protocol === "file:";
  let rawPath = isFile
    ? (window.location.hash || "").replace(/^#/, "")
    : window.location.pathname;
  rawPath = (rawPath.split("?")[0] || "/").replace(/\/+$/, "") || "/";
  const lower = rawPath.toLowerCase();
  if (ROUTE_TO_TAB[lower]) return ROUTE_TO_TAB[lower];
  if (lower === "/home") return "home";
  if (lower === "/pass" || lower === "/unitedpass" || lower === "/unitedpasspage") return "pass";
  if (lower === "/event" || lower === "/newyear" || lower === "/newyearevent") return "event";
  if (lower === "/shop") return "packs";
  if (lower === "/profile") return "profile";
  if (lower === "/collection") return "collection";
  if (lower === "/nationalfinalspage" || lower === "/nationalfinals" || lower === "/nf" || lower === "/selections" || lower === "/vidbir") {
    cbState.tab = "selections";
    return "collection";
  }
  if (lower === "/inventory") return "inventory";
  if (lower === "/mypacks") return "mypacks";
  if (lower === "/games" || lower === "/minigames") return "battle";
  return "home";
}

function navigateToTab(tab, { push = true, query = "" } = {}) {
  if (!TAB_TO_ROUTE[tab]) tab = "home";
  if (tab === "admin" && !isAdminUser()) tab = "home";
  if (tab === "event" && !isNewYearEventActive() && !isAdminUser()) tab = "home";

  document.querySelectorAll(".nav-btn").forEach(b => b.classList.remove("active"));
  document.querySelectorAll("#mobile-bottom-nav .mob-nav-btn").forEach(b => {
    b.classList.toggle("active", b.dataset.tab === tab);
  });
  document.getElementById("mobile-profile-btn")?.classList.toggle("is-active-tab", tab === "profile");
  document.querySelectorAll(".section").forEach(s => s.classList.remove("active"));

  document.querySelectorAll(`.nav-btn[data-tab="${tab}"]`).forEach(b => b.classList.add("active"));
  const secEl = document.getElementById(`sec-${tab}`);
  if (secEl) secEl.classList.add("active");

  if (tab !== "battle") {
    if (dropGame.running || dropGame.phase !== "idle" || mmSession) stopDropGame(false);
    if (typeof stopBlindStage === "function") stopBlindStage({ leaveOnline: true });
    if (typeof stopDraftOnline === "function") stopDraftOnline({ leaveOnline: true });
  }
  if (tab !== "nonstop" && typeof onLeaveNonStopHitsTab === "function") {
    onLeaveNonStopHitsTab();
  }
  document.getElementById("topbar-drawer")?.classList.remove("open");
  document.getElementById("drawer-toggle-btn")?.classList.remove("open");

  const route = TAB_TO_ROUTE[tab];
  document.title = `${TAB_PAGE_TITLES[tab] || "Battle"} — the united BATTLE`;

  if (push) {
    try {
      if (window.location.protocol === "file:") {
        window.location.hash = `${route}${query}`;
      } else {
        const targetUrl = `${route}${query}`;
        if (window.location.pathname + window.location.search !== targetUrl) {
          history.pushState({ tab }, "", targetUrl);
        }
      }
    } catch {}
  }

  if (tab === "home") renderHomeDashboard({ refreshLeaderboard: true });
  if (tab === "nonstop" && typeof onEnterNonStopHitsTab === "function") onEnterNonStopHitsTab();
  if (tab === "mypacks") renderMyPacks();
  if (tab === "profile") renderProfileSection();
  if (tab === "pass" && typeof renderUnitedPassPage === "function") renderUnitedPassPage();
  if (tab === "packs") { renderPacks(); if (typeof renderTimeUpgradeShop === "function") renderTimeUpgradeShop(); }
  if (tab === "collection") renderCollectionBook();
  if (tab === "inventory") renderCollection();
  if (tab === "battle") { renderDropSquadPicker(); renderDifficultySelector(); prewarmDropYtPlayer?.(); }
  if (tab === "quests") renderQuests();
  if (tab === "squad") renderSquad();
  if (tab === "event") { renderNewYearEventPage(); refreshGlobalEventFromCloud().catch(() => {}); }
  if (tab === "admin") { if (typeof renderAdminPromosList === "function") renderAdminPromosList(); loadAdminUsersList(); renderAdminNewYearCard(); if (typeof renderAdminUnitedPassCard === "function") renderAdminUnitedPassCard(); if (typeof syncAdminRocketOddsUI === "function") syncAdminRocketOddsUI(); if (typeof loadAdminGiftLinks === "function") loadAdminGiftLinks(); refreshGlobalEventFromCloud().catch(() => {}); }
  if (typeof triggerMotionWave === "function" && secEl) triggerMotionWave(secEl);
}

// ---------------- Navigation & Boot ----------------
function bindNavigation() {
  const drawerBtn = document.getElementById("drawer-toggle-btn");
  const drawerEl = document.getElementById("topbar-drawer");
  const topbarMain = document.querySelector(".topbar-main");
  const topbarQuick = document.querySelector(".topbar-quick");
  const mainNavTabs = document.getElementById("main-nav-tabs");
  const topbarCurrencies = document.getElementById("topbar-currencies");

  const closeTopbarDrawer = () => {
    drawerEl?.classList.remove("open");
    drawerBtn?.classList.remove("open");
    drawerBtn?.setAttribute("aria-expanded", "false");
  };

  if (drawerBtn && drawerEl) {
    drawerBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const isOpen = drawerEl.classList.toggle("open");
      drawerBtn.classList.toggle("open", isOpen);
      drawerBtn.setAttribute("aria-expanded", String(isOpen));
    });

    // Close drawer when tapping outside the header
    document.addEventListener("click", (e) => {
      if (!drawerEl.classList.contains("open")) return;
      if (!e.target.closest(".topbar")) closeTopbarDrawer();
    });

    // Close drawer when tapping utility modal buttons inside it
    ["theme-drawer-btn", "exchange-btn", "daily-btn", "user-btn", "settings-btn"].forEach((id) => {
      document.getElementById(id)?.addEventListener("click", closeTopbarDrawer);
    });
  }

  // Responsive header (v3.1.2):
  // - Desktop (>1024px): Logo + Main Nav + Currencies + Theme + Menu
  // - Phone/Tablet (<=1024px): Logo + Theme + Profile + Menu on top, UC/UD always visible right below,
  //   and fixed Bottom Tab Bar for instant 1-tap switching!
  const headerEl = document.querySelector("header.topbar");
  const themeBtnEl = document.getElementById("theme-btn");
  if (headerEl && topbarMain && topbarQuick && drawerEl && mainNavTabs && topbarCurrencies) {
    const compactMql = window.matchMedia("(max-width: 1024px)");
    const syncResponsiveHeader = () => {
      if (compactMql.matches) {
        if (topbarCurrencies.parentElement !== headerEl) {
          headerEl.insertBefore(topbarCurrencies, drawerEl);
        }
      } else {
        if (mainNavTabs.parentElement !== topbarMain) {
          topbarMain.insertBefore(mainNavTabs, topbarQuick);
        }
        if (topbarCurrencies.parentElement !== topbarQuick) {
          topbarQuick.insertBefore(topbarCurrencies, themeBtnEl || drawerBtn);
        }
      }
      syncDrawerNotifDot();
    };
    syncResponsiveHeader();
    if (compactMql.addEventListener) compactMql.addEventListener("change", syncResponsiveHeader);
    else if (compactMql.addListener) compactMql.addListener(syncResponsiveHeader);
  }

  document.querySelectorAll("#mobile-bottom-nav .mob-nav-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      navigateToTab(btn.dataset.tab, { push: true });
    });
  });

  document.querySelectorAll("[data-jump-tab]").forEach(btn => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.jumpTab;
      navigateToTab(target, { push: true });
    });
  });

  document.getElementById("nav-nf-btn")?.addEventListener("click", () => {
    cbState.tab = "selections";
    cbState.openSetKey = null;
    navigateToTab("collection", { push: true, query: "?tab=selections" });
  });

  document.getElementById("prof-auth-btn")?.addEventListener("click", () => {
    document.getElementById("auth-modal")?.classList.add("open");
    renderAuthModalState();
  });

  document.querySelectorAll(".nav-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      navigateToTab(btn.dataset.tab, { push: true });
    });
  });

  window.addEventListener("popstate", () => {
    const tab = resolveTabFromLocation();
    if (tab === "collection") {
      const sp = new URLSearchParams(window.location.search);
      const subTab = sp.get("tab");
      if (subTab === "countries" || subTab === "seasons" || subTab === "selections") cbState.tab = subTab;
      cbState.openSetKey = sp.get("set") || null;
    }
    navigateToTab(tab, { push: false });
  });

  document.querySelectorAll("[data-battle-mode]").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-battle-mode]").forEach(b => b.classList.remove("btn-primary"));
      btn.classList.add("btn-primary");
      const mode = btn.dataset.battleMode;
      if (mode !== "blind" && typeof stopBlindStage === "function") stopBlindStage({ leaveOnline: true });
      if (mode !== "draft" && typeof stopDraftOnline === "function") stopDraftOnline({ leaveOnline: true });
      if (mode !== "drop" && (dropGame.running || dropGame.phase !== "idle" || mmSession)) stopDropGame(false);
      ["drop", "blind", "draft", "rocket", "leaderboard"].forEach(m => {
        const el = document.getElementById(`mode-${m}`);
        if (el) el.style.display = mode === m ? "block" : "none";
      });
      if (mode === "drop") prewarmDropYtPlayer?.();
      if (mode === "blind") prewarmBlindYtPlayer?.();
      if (mode === "leaderboard") renderLeaderboard();
      if (mode === "rocket") setTimeout(() => drawRocketCanvas(0, "idle"), 40);
    });
  });

  document.getElementById("filter-search").addEventListener("input", debounce(renderCollection, 140));
  ["filter-rarity", "filter-season", "filter-country", "filter-source", "filter-owned", "filter-upgradable", "filter-favorites"].forEach(id => {
    document.getElementById(id).addEventListener("change", renderCollection);
  });

  document.getElementById("upgrade-all-btn").addEventListener("click", upgradeAllAvailableCards);
  document.getElementById("autofill-squad-btn").addEventListener("click", autoFillSquad);
  document.getElementById("start-battle-btn")?.addEventListener("click", startBattle);
  document.getElementById("restart-battle-btn")?.addEventListener("click", startBattle);
}

async function init() {
  loadLocalState();
  const cardsRes = await fetch("./data/cards.json");
  if (!cardsRes.ok) throw new Error("Card catalog unavailable");
  const baseCards = await cardsRes.json();
  if (!Array.isArray(baseCards) || !baseCards.length) throw new Error("Empty catalog");

  const mainSeasonsAvailable = new Set(
    baseCards.filter(c => !c.isNationalFinal && !c.hidden).map(c => c.season)
  );
  const isCardVisible = (c) => !c.hidden || mainSeasonsAvailable.has(c.season);

  const savedAdminCards = localStorage.getItem(CUSTOM_CARDS_KEY);
  if (savedAdminCards) {
    let cached;
    try { cached = JSON.parse(savedAdminCards); } catch {}
    if (!Array.isArray(cached)) cached = [];
    const freshById = new Map(baseCards.map(c => [c.id, c]));
    cached = cached.filter(c => c && typeof c.id === "string");
    const cachedIds = new Set(cached.map(c => c.id));
    cached.forEach(c => {
      const fresh = freshById.get(c.id);
      if (fresh) {
        if (!c.youtubeId && fresh.youtubeId) c.youtubeId = fresh.youtubeId;
        if (fresh.hidden) c.hidden = true;
        else delete c.hidden;
      }
    });
    // Merge any newly added official / National Final cards from data/cards.json
    baseCards.forEach(bc => {
      if (!cachedIds.has(bc.id)) cached.push(bc);
    });
    ALL_CARDS = cached.filter(isCardVisible);
  } else {
    ALL_CARDS = baseCards.filter(isCardVisible);
  }
  rebuildCardMap();
  populateAdminCardSelect();
  populateCountryFilter();


function applyLanguage(lang) {
  CURRENT_LANG = I18N[lang] ? lang : "en";
  localStorage.setItem(LANG_KEY, CURRENT_LANG);
  document.documentElement.lang = CURRENT_LANG;
  const meta = LANG_META.find(m => m.code === CURRENT_LANG) || LANG_META[0];
  document.documentElement.dir = meta.rtl ? "rtl" : "ltr";
  const flagEl = document.getElementById("lang-current-flag");
  const lblEl = document.getElementById("lang-current-label");
  if (flagEl) { flagEl.src = getLangFlagUrl(meta); flagEl.alt = meta.flag; }
  if (lblEl) lblEl.textContent = meta.label;

  document.querySelectorAll("[data-i18n]").forEach(el => {
    const k = el.dataset.i18n;
    if (typeof t(k) === "string") el.textContent = t(k);
  });
  document.getElementById("filter-search").placeholder = t("searchPlaceholder");
  const gateUserInp = document.getElementById("gate-username");
  const gatePassInp = document.getElementById("gate-pass");
  if (gateUserInp) gateUserInp.placeholder = t("authGateUsernamePh");
  if (gatePassInp) gatePassInp.placeholder = t("authGatePassPh");
  const gateLangSel = document.getElementById("gate-lang-select");
  if (gateLangSel) gateLangSel.value = CURRENT_LANG;
  document.querySelectorAll("#lang-menu .lang-option").forEach(opt => {
    opt.classList.toggle("active", opt.dataset.lang === CURRENT_LANG);
  });
  if (typeof renderThemePresets === "function") renderThemePresets();
  document.getElementById("auth-title").textContent = t("authTitle");
  document.getElementById("auth-sub").textContent = t("authSub");
  document.getElementById("lbl-username").textContent = t("username");
  document.getElementById("lbl-password").textContent = t("password");
  document.getElementById("auth-login-btn").textContent = t("signIn");
  document.getElementById("auth-register-btn").textContent = t("register");
  document.getElementById("settings-title").textContent = t("settingsTitle");
  document.getElementById("lbl-yt-key").textContent = t("ytKey");
  document.getElementById("lbl-db-url").textContent = t("dbUrl");
  document.getElementById("lbl-db-key").textContent = t("dbKey");
  document.getElementById("save-settings-btn").textContent = t("save");
  document.getElementById("daily-modal-title").textContent = t("dailyModalTitle");
  document.getElementById("daily-modal-sub").textContent = t("dailyModalSub");
  document.getElementById("pack-reveal-all-btn").textContent = t("revealAll");
  document.getElementById("pack-done-btn").textContent = t("claimCollection");
  document.getElementById("walkout-continue").textContent = t("continueBtn");
  document.getElementById("picker-clear-btn").textContent = t("clearSlot");
  document.querySelector("#picker-modal h2").textContent = t("selectCardForSlot");
  document.querySelector("#mode-leaderboard h3").textContent = t("tabLeaderboard");
  const lbThs = document.querySelectorAll("#mode-leaderboard th");
  if (lbThs.length === 4) {
    lbThs[0].textContent = t("lbRank");
    lbThs[1].textContent = t("lbPlayer");
    lbThs[2].textContent = t("lbWL");
    lbThs[3].textContent = t("lbBalance");
  }
  const rarSel = document.getElementById("filter-rarity");
  if (rarSel && rarSel.options.length >= 9) {
    rarSel.options[0].textContent = t("allRarities");
    rarSel.options[1].textContent = t("rarityUltraTier");
    rarSel.options[2].textContent = t("rarityUltra");
    rarSel.options[3].textContent = t("rarityLegendary");
    rarSel.options[4].textContent = t("rarityMythic");
    rarSel.options[5].textContent = t("rarityEpic");
    rarSel.options[6].textContent = t("raritySuper");
    rarSel.options[7].textContent = t("rarityRare");
    rarSel.options[8].textContent = t("rarityCommon");
  }
  const cntSel = document.getElementById("filter-country");
  if (cntSel && cntSel.options.length > 0) {
    cntSel.options[0].textContent = t("allCountries");
  }
  const srcSel = document.getElementById("filter-source");
  if (srcSel && srcSel.options.length >= 3) {
    srcSel.options[0].textContent = t("filterSourceAll");
    srcSel.options[1].textContent = t("filterSourceMain");
    srcSel.options[2].textContent = t("filterSourceNf");
  }
  const seaSel = document.getElementById("filter-season");
  if (seaSel && seaSel.options.length >= 9) {
    seaSel.options[0].textContent = t("allSeasons");
    for (let i = 1; i < seaSel.options.length; i++) {
      const sNum = Number(seaSel.options[i].value) || i;
      seaSel.options[i].textContent = t("seasonN")(sNum);
    }
  }
  const admSec = document.getElementById("sec-admin");
  if (admSec) {
    const h1 = admSec.querySelector(".section-header h1");
    const sub = admSec.querySelector(".section-header p");
    if (h1 && h1.firstChild) h1.firstChild.nodeValue = t("adminTitle") + " ";
    if (sub) sub.textContent = t("adminSub");
    document.getElementById("adm-export-json-btn").textContent = t("exportCards");
    const cards = admSec.querySelectorAll(".admin-panel-card h3");
    if (cards[0]) cards[0].textContent = t("grantResources");
    if (cards[1]) cards[1].textContent = t("cardEditor");
    if (cards[2]) cards[2].textContent = t("usersTitle");
    document.getElementById("adm-save-card-btn").textContent = t("saveCard");
    document.getElementById("adm-users-search").placeholder = t("usersSearch");
    document.getElementById("adm-users-refresh-btn").textContent = t("refreshBtn");
  }

  renderTour();
  renderMyPacks();
  renderProfileSection();
  if (document.querySelector("#sec-collection.active")) renderCollectionBook();
  renderDropSquadPicker();
  renderPacks();
  renderQuests();
  renderCollection();
  renderSquad();
  renderDifficultySelector();
  if (battle) renderBattleArena();
  updateTopbar();
  if (typeof renderTimeRewardUI === "function") renderTimeRewardUI();
  if (typeof renderTimeUpgradeShop === "function") renderTimeUpgradeShop();
  if (typeof syncUnitedPassUI === "function") syncUnitedPassUI();
  if (typeof refreshUpdateBannerLocale === "function") refreshUpdateBannerLocale();
  initAutoLocalizer(() => CURRENT_LANG);
  autoLocalizeDOM(CURRENT_LANG, document.body);
}

function bindLanguagePicker() {
  const toggle = document.getElementById("lang-toggle");
  const menu = document.getElementById("lang-menu");
  const gateSel = document.getElementById("gate-lang-select");

  if (menu) {
    menu.innerHTML = LANG_META.map(m => `
      <button class="lang-option ${m.code === CURRENT_LANG ? "active" : ""}" type="button" data-lang="${m.code}">
        <img class="lang-flag" src="${getLangFlagUrl(m)}" alt="${m.flag}" />
        <span>${m.label}</span>
      </button>
    `).join("");
  }

  if (gateSel) {
    gateSel.innerHTML = LANG_META.map(m => `<option value="${m.code}">${m.label}</option>`).join("");
    gateSel.value = CURRENT_LANG;
    gateSel.addEventListener("change", () => applyLanguage(gateSel.value));
  }

  if (!toggle || !menu) return;
  toggle.addEventListener("click", (e) => {
    e.stopPropagation();
    const open = menu.classList.toggle("open");
    toggle.setAttribute("aria-expanded", String(open));
  });
  menu.querySelectorAll(".lang-option").forEach(opt => {
    opt.addEventListener("click", () => {
      menu.classList.remove("open");
      toggle.setAttribute("aria-expanded", "false");
      applyLanguage(opt.dataset.lang);
    });
  });
  document.addEventListener("click", () => {
    menu.classList.remove("open");
    toggle.setAttribute("aria-expanded", "false");
  });
}

  bindLanguagePicker();
  bindNavigation();
  applyLanguage(CURRENT_LANG);
  bindModals();
  bindAdminPanel();
  updateHeroStats();
  updateDailyNotificationDot();
  updateQuestsNotificationDot();
  updateCollectionNotifDot();

  // Apply initial clean URL route (/ShopPage, /MyProfilePage, /CollectionPage, /InventoryPage, etc.)
  const initialSp = new URLSearchParams(window.location.search);
  if (initialSp.get("tab") === "seasons" || initialSp.get("tab") === "countries" || initialSp.get("tab") === "selections") {
    cbState.tab = initialSp.get("tab");
  }
  if (initialSp.get("set")) {
    cbState.openSetKey = initialSp.get("set");
  }
  const initialTab = resolveTabFromLocation();
  const initialQuery = window.location.search || "";
  navigateToTab(initialTab, {
    push: window.location.pathname === "/" || window.location.pathname === "/index.html",
    query: initialQuery
  });

  syncAuthGateUI({ checking: true });
  refreshClientIdentity().catch(() => {});

  if (isSupabaseConfigured()) {
    const user = await getCurrentUser().catch(() => null);
    if (user) {
      const ok = await handleCloudUserSignedIn(user);
      if (ok && resolveTabFromLocation() === "admin" && isAdminUser()) {
        navigateToTab("admin", { push: false });
      }
    } else {
      CURRENT_USER = null;
      state.isLoggedIn = false;
      state.isAdmin = false;
      state.isBanned = false;
      state.username = t("profileGuest");
      updateTopbar();
    }
  } else {
    // Local fallback mode: verify stored account exists & is not banned
    const db = loadLocalUsersDB();
    const rec = state.isLoggedIn ? db[(state.username || "").toLowerCase()] : null;
    if (!rec || (rec.is_banned && !isSuperAdminName(rec.username))) {
      state.isLoggedIn = false;
      state.isAdmin = false;
      state.username = t("profileGuest");
      updateTopbar();
    }
  }

  syncAuthGateUI({ checking: false });
  syncNewYearEventVisibility();
  renderAdminNewYearCard();
  renderHomeDashboard({ refreshLeaderboard: true });
  if (typeof populateAdminGiftCardSelect === "function") populateAdminGiftCardSelect();
  if (typeof checkPendingGiftLink === "function") checkPendingGiftLink();
}


// ============================================================
// CURRENCY EXCHANGE (1 UD = 100 UC — ANY AMOUNT)
// ============================================================
function bindCurrencyExchange() {
  const btn = document.getElementById("exchange-btn");
  const modal = document.getElementById("exchange-modal");
  if (!btn || !modal) return;

  const ucInput = document.getElementById("ex-uc-input");
  const udInput = document.getElementById("ex-ud-input");
  const ucPrev = document.getElementById("ex-uc-preview");
  const udPrev = document.getElementById("ex-ud-preview");

  const updatePreviews = () => {
    const ucVal = Math.max(0, parseInt(ucInput?.value || "0", 10) || 0);
    if (ucPrev) ucPrev.textContent = `= ${(ucVal / 100).toFixed(2)} UD`;
    const udVal = Math.max(0, parseFloat(udInput?.value || "0") || 0);
    if (udPrev) udPrev.textContent = `= ${cents(udVal)} UC`;
  };

  ucInput?.addEventListener("input", updatePreviews);
  udInput?.addEventListener("input", updatePreviews);

  btn.addEventListener("click", () => {
    updateTopbar();
    updatePreviews();
    modal.classList.add("open");
  });

  document.getElementById("ex-uc-to-ud-btn")?.addEventListener("click", () => {
    if (!requireAuthenticated()) return;
    const ucAmt = Math.floor(Number(ucInput?.value || 0));
    if (!Number.isSafeInteger(ucAmt) || ucAmt < 1) return toast("Enter at least 1 UC.");
    if (state.coins < ucAmt) return toast(`Not enough UC (you have ${state.coins} UC).`);
    const udGain = Number((ucAmt / 100).toFixed(2));
    state.coins -= ucAmt;
    state.ud = Number(((state.ud || 0) + udGain).toFixed(2));
    saveState();
    playCoin();
    toast(`Swapped ${ucAmt} UC -> +${udGain.toFixed(2)} UD`);
  });

  document.getElementById("ex-ud-to-uc-btn")?.addEventListener("click", () => {
    if (!requireAuthenticated()) return;
    const udAmt = Number(parseFloat(udInput?.value || "0").toFixed(2));
    if (udAmt < 0.01) return toast("Enter at least 0.01 UD.");
    const ucGain = cents(udAmt);
    if (!spend(state, udAmt, false)) return toast(t("notEnoughCoins")("UD"));
    state.coins += ucGain;
    saveState();
    playCoin();
    toast(`Swapped ${udAmt.toFixed(2)} UD -> +${ucGain} UC`);
  });
}

// ============================================================
// GAME 1: 12 POINTS DROP (ONLINE-ONLY • 30s MM • 10s PICK BREAK • 30s ROUNDS)
// ============================================================
const MM_TIMEOUT_MS = 30000;
const DROP_BREAK_SECONDS = 10;

const DROP_ROUNDS = [
  { num: 1, name: "Semi-Final",  duration: 30, speed: 150, spawnMs: 600, mult: 1.0,  botAcc: 0.78 },
  { num: 2, name: "Jury Show",   duration: 30, speed: 178, spawnMs: 520, mult: 1.25, botAcc: 0.82 },
  { num: 3, name: "Grand Final", duration: 30, speed: 208, spawnMs: 440, mult: 1.5,  botAcc: 0.86 }
];

// Official Eurovision Song Contest round grading: 0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 12 (3 rounds -> max 36 pts!)
function computeEurovisionRoundPoints(hits, totalNotes, maxCombo = 0) {
  const denom = Math.max(1, totalNotes);
  const acc = hits / denom;
  const comboBonus = Math.min(0.06, (maxCombo / Math.max(12, denom)) * 0.06);
  const perf = Math.min(1, acc + comboBonus);
  if (hits <= 0) return 0;
  if (perf >= 0.90) return 12;
  if (perf >= 0.81) return 10;
  if (perf >= 0.72) return 8;
  if (perf >= 0.63) return 7;
  if (perf >= 0.54) return 6;
  if (perf >= 0.45) return 5;
  if (perf >= 0.36) return 4;
  if (perf >= 0.27) return 3;
  if (perf >= 0.18) return 2;
  if (perf >= 0.08) return 1;
  return 0;
}

let dropGame = {
  phase: "idle", // "idle" | "searching" | "break" | "playing" | "syncing"
  running: false,
  notesActive: false,
  roundIndex: 0,
  totalScore: 0,       // Sum of completed Eurovision round points (0..36)
  roundScore: 0,       // Live Eurovision points in current round (0..12)
  roundHits: 0,
  roundMisses: 0,
  roundSpawned: 0,
  roundMaxCombo: 0,
  totalHits: 0,
  totalMisses: 0,
  combo: 0,
  hype: 50,
  timeLeft: 30,
  breakLeft: DROP_BREAK_SECONDS,
  notes: [],
  history: [],
  usedCardIds: [],
  timer: null,
  spawnTimer: null,
  breakTimer: null,
  botPickTimer: null,
  syncFinalTimer: null,
  track: null
};

let mmSession = null;
let activeRoom = null;
let botTimer = null;
let botActive = false;
let botCombo = 0;
let botRoundHits = 0;
let botRoundAttempts = 0;
let botRoundMaxCombo = 0;
let rivalScore = 0;
let rivalRoundScore = 0;
let rivalName = "";
let rivalPick = null;
let rivalFinalReceived = false;
let opponentDisconnected = false;
let isMatchMode = false;
let isBotMatch = false;

function autoPickDefaultCardForRound() {
  const selectable = getDropSelectableCards();
  const used = new Set(dropGame.usedCardIds || []);
  const unused = selectable.filter(c => !used.has(c.id));
  if (unused.length) {
    // Pick highest OVR unused card from squad/owned
    return [...unused].sort((a, b) => b.ovr - a.ovr)[0];
  }
  if (selectable.length) {
    return selectable[dropGame.roundIndex % selectable.length];
  }
  if (ALL_CARDS.length) {
    return ALL_CARDS[Math.floor(Math.random() * ALL_CARDS.length)];
  }
  return null;
}

let dropYtPlayer = null;
let dropYtReady = false;
let dropYtPriming = false;
let dropYtPrimeTimer = null;
let dropYtPending = null;
let dropYtLoadedId = "";

function buildYtEmbedUrl(videoId, { autoplay = 0, mute = 0, start = 0, controls = 0 } = {}) {
  const originParam = (window.location.origin && window.location.origin !== "null")
    ? `&origin=${encodeURIComponent(window.location.origin)}`
    : "";
  const startParam = start > 0 ? `&start=${Math.floor(start)}` : "";
  return `https://www.youtube.com/embed/${videoId}?enablejsapi=1&autoplay=${autoplay}&mute=${mute}&playsinline=1&controls=${controls}&disablekb=1&fs=0&rel=0&iv_load_policy=3&modestbranding=1${startParam}${originParam}`;
}

function getSeedVideoId() {
  const c = ALL_CARDS.find(x => Boolean(getCachedVideoId(x)));
  return c ? getCachedVideoId(c) : "NLG2X-f4Xqs";
}

function mountDropYtIframe(videoId, { autoplay = 0, start = 0 } = {}) {
  const slot = document.getElementById("drop-yt-slot");
  if (!slot) return null;
  dropYtReady = false;
  dropYtPlayer = null;
  dropYtLoadedId = videoId;
  const iframe = document.createElement("iframe");
  iframe.id = "drop-yt-iframe";
  iframe.setAttribute("allow", "autoplay; accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share");
  iframe.setAttribute("allowfullscreen", "");
  iframe.src = buildYtEmbedUrl(videoId, { autoplay, mute: 0, start, controls: 1 });
  slot.innerHTML = "";
  slot.appendChild(iframe);

  ensureBlindYtApi().then((ok) => {
    if (!ok || !document.getElementById("drop-yt-iframe")) return;
    try {
      dropYtPlayer = new window.YT.Player("drop-yt-iframe", {
        events: {
          onReady: (ev) => {
            dropYtReady = true;
            const req = dropYtPending;
            dropYtPending = null;
            if (dropGame.running && dropGame.phase === "playing" && req) {
              try {
                ev.target.unMute();
                ev.target.setVolume(100);
                if (req.videoId !== dropYtLoadedId) {
                  dropYtLoadedId = req.videoId;
                  ev.target.loadVideoById({ videoId: req.videoId, startSeconds: req.startSec });
                }
                ev.target.playVideo();
              } catch {}
            }
          },
          onStateChange: (ev) => {
            if (dropYtPriming && ev.data === 1 && !dropGame.running) {
              dropYtPriming = false;
              clearTimeout(dropYtPrimeTimer);
              try {
                ev.target.pauseVideo();
                ev.target.setVolume(100);
              } catch {}
            }
          }
        }
      });
    } catch {}
  });
  return iframe;
}

function prewarmDropYtPlayer() {
  const sec = document.getElementById("sec-battle");
  const modeEl = document.getElementById("mode-drop");
  if (!sec?.classList.contains("active") || modeEl?.style.display === "none") return;
  if (document.getElementById("drop-yt-iframe")) return;
  const seed = getSeedVideoId();
  if (seed) mountDropYtIframe(seed, { autoplay: 0, start: 0 });
}

function primeDropAudioInGesture() {
  if (dropYtPlayer && dropYtReady) {
    try {
      dropYtPriming = true;
      dropYtPlayer.setVolume(0);
      dropYtPlayer.unMute();
      dropYtPlayer.playVideo();
      clearTimeout(dropYtPrimeTimer);
      dropYtPrimeTimer = setTimeout(() => {
        dropYtPriming = false;
        if (!dropGame.running && dropYtPlayer && dropYtReady) {
          try {
            dropYtPlayer.pauseVideo();
            dropYtPlayer.setVolume(100);
          } catch {}
        }
      }, 220);
    } catch {
      dropYtPriming = false;
    }
  } else {
    prewarmDropYtPlayer();
  }
}

function playDropTrack(vid, startSec = 35) {
  const overlay = document.getElementById("drop-yt-overlay");
  if (overlay) overlay.style.display = "none";
  dropYtPriming = false;
  clearTimeout(dropYtPrimeTimer);

  if (dropYtPlayer && dropYtReady) {
    try {
      dropYtLoadedId = vid;
      dropYtPlayer.unMute();
      dropYtPlayer.setVolume(100);
      dropYtPlayer.loadVideoById({ videoId: vid, startSeconds: startSec });
      dropYtPlayer.playVideo();
      return;
    } catch {}
  }
  dropYtPending = { videoId: vid, startSec };
  mountDropYtIframe(vid, { autoplay: 1, start: startSec });
}

function stopDropVideo(customMsg = null) {
  dropYtPending = null;
  if (dropYtPlayer && dropYtReady && !dropYtPriming) {
    try { dropYtPlayer.pauseVideo(); } catch {}
  }
  const overlay = document.getElementById("drop-yt-overlay");
  if (overlay) {
    overlay.innerHTML = customMsg || escapeHtml(t("dropIdlePlaceholder"));
    overlay.style.display = "grid";
  }
}

function updateDropControlsUI() {
  const mmBtn = document.getElementById("drop-mm-btn");
  const cancelBtn = document.getElementById("drop-mm-cancel-btn");
  const leaveBtn = document.getElementById("drop-leave-btn");
  const inMatch = dropGame.phase === "break" || dropGame.phase === "playing" || dropGame.phase === "syncing";

  if (mmBtn) {
    mmBtn.disabled = dropGame.phase !== "idle";
    mmBtn.style.display = inMatch ? "none" : "inline-block";
  }
  if (cancelBtn) {
    cancelBtn.style.display = dropGame.phase === "searching" ? "inline-block" : "none";
  }
  if (leaveBtn) {
    leaveBtn.style.display = inMatch ? "inline-block" : "none";
  }
}

function updateDropPhaseBanner() {
  const banner = document.getElementById("drop-phase-banner");
  const mainEl = document.getElementById("drop-phase-main");
  const subEl = document.getElementById("drop-phase-sub");
  if (!banner || !mainEl || !subEl) return;

  const rInfo = DROP_ROUNDS[dropGame.roundIndex] || DROP_ROUNDS[0];

  if (dropGame.phase === "break") {
    banner.style.display = "flex";
    banner.className = "drop-phase-banner is-break";
    mainEl.textContent = `⏱ Перерыв ${dropGame.breakLeft}с — Выберите карту на Раунд ${rInfo.num} / ${DROP_ROUNDS.length} (${rInfo.name})`;
    const myCardTxt = dropGame.track
      ? `Ваша карта: ${dropGame.track.artist} — ${dropGame.track.song} (${dropGame.track.ovr} OVR)`
      : "Нажмите на карту ниже";
    const rivalPickTxt = rivalPick
      ? `${rivalName} выбрал: ${rivalPick.artist} — ${rivalPick.song}`
      : `${rivalName || "Соперник"}: выбирает карту...`;
    subEl.textContent = `${myCardTxt} • ${rivalPickTxt}`;
  } else if (dropGame.phase === "playing") {
    banner.style.display = "flex";
    banner.className = "drop-phase-banner is-live";
    const liveTotalMe = Math.min(36, dropGame.totalScore + dropGame.roundScore);
    const liveTotalRival = Math.min(36, rivalScore + rivalRoundScore);
    mainEl.textContent = `🎤 РАУНД ${rInfo.num} / ${DROP_ROUNDS.length} (${rInfo.name}) • Вы: ${liveTotalMe}/36 (${dropGame.roundScore} pts) vs ${rivalName}: ${liveTotalRival}/36`;
    subEl.textContent = dropGame.track
      ? `Играет ваша карта: ${dropGame.track.artist} — ${dropGame.track.song} (${dropGame.track.ovr} OVR)`
      : "";
  } else if (dropGame.phase === "syncing") {
    banner.style.display = "flex";
    banner.className = "drop-phase-banner is-live";
    mainEl.textContent = `⏳ Подведение итогов матча с ${rivalName}...`;
    subEl.textContent = `Вы: ${dropGame.totalScore} • ${rivalName}: ${rivalScore}`;
  } else {
    banner.style.display = "none";
  }
}

function renderDropRoundHistory(targetId = "drop-round-history") {
  const el = document.getElementById(targetId);
  if (!el) return;
  el.innerHTML = dropGame.history.map(h => {
    return `<span class="round-chip">R${h.round} (${h.name}): ${h.pts} vs ${h.rivalPts}</span>`;
  }).join("");
}

function stopBotRival() {
  botActive = false;
  clearTimeout(botTimer);
  botTimer = null;
  clearTimeout(dropGame.botPickTimer);
  dropGame.botPickTimer = null;
}

function clearAllDropTimers() {
  clearInterval(dropGame.spawnTimer);
  dropGame.spawnTimer = null;
  clearInterval(dropGame.breakTimer);
  dropGame.breakTimer = null;
  clearTimeout(dropGame.syncFinalTimer);
  dropGame.syncFinalTimer = null;
  cancelAnimationFrame(dropGame.timer);
  dropGame.timer = null;
  stopBotRival();
}

function finalizeDropResultsUI() {
  clearAllDropTimers();
  dropGame.running = false;
  dropGame.notesActive = false;
  dropGame.phase = "idle";
  dropGame.notes.forEach(n => n.el?.remove());
  dropGame.notes = [];
  stopDropVideo();
  updateDropPhaseBanner();
  updateDropControlsUI();
  renderDropSquadPicker();

  if (activeRoom) {
    activeRoom.leave?.().catch(() => {});
    activeRoom = null;
  }

  let rewardUc = Math.max(10, Math.round(dropGame.totalScore * 4.5));
  let badge = "MATCH COMPLETE";
  let title = isBotMatch ? "Итоги матча (vs Stage Bot)" : `Онлайн-матч vs ${rivalName}`;

  addDailyQuestProgress("dropPlayed", 1);
  if (opponentDisconnected) {
    rewardUc += 15;
    state.wins++;
    addDailyQuestProgress("dropWon", 1);
    recordNewYearEventWin(1);
    badge = "ТЕХНИЧЕСКАЯ ПОБЕДА (+15 UC)";
    playWin();
  } else if (dropGame.totalScore > rivalScore) {
    rewardUc += 15;
    state.wins++;
    addDailyQuestProgress("dropWon", 1);
    recordNewYearEventWin(1);
    badge = "ПОБЕДА (+15 UC БОНУС)";
    playWin();
  } else if (dropGame.totalScore < rivalScore) {
    state.losses++;
    badge = "ПОРАЖЕНИЕ";
    playLose();
  } else {
    rewardUc += 6;
    badge = "НИЧЬЯ (+6 UC)";
    playCoin();
  }

  state.coins += rewardUc;
  saveState();

  const card = document.getElementById("drop-results-card");
  if (card) {
    document.getElementById("drop-res-badge").textContent = badge;
    document.getElementById("drop-res-title").textContent = title;
    document.getElementById("drop-res-score").textContent = `${dropGame.totalScore} / 36`;
    document.getElementById("drop-res-hits").textContent = `${dropGame.totalHits} / ${dropGame.totalMisses}`;
    document.getElementById("drop-res-reward").textContent = `+${rewardUc} UC`;
    renderDropRoundHistory("drop-res-rounds");
    const rivalBox = document.getElementById("drop-res-rival-box");
    if (rivalBox) {
      rivalBox.style.display = "block";
      document.getElementById("drop-res-rival-lbl").textContent = rivalName || "Соперник";
      document.getElementById("drop-res-rival").textContent = `${rivalScore} / 36`;
    }
    card.style.display = "block";
  }

  const fb = document.getElementById("drop-feedback");
  if (fb) fb.textContent = `Матч завершён! Вы: ${dropGame.totalScore}/36 vs ${rivalName}: ${rivalScore}/36 → +${rewardUc} UC`;
}

function finishDropMatch() {
  dropGame.running = false;
  dropGame.notesActive = false;
  clearInterval(dropGame.spawnTimer);
  dropGame.spawnTimer = null;
  clearInterval(dropGame.breakTimer);
  dropGame.breakTimer = null;
  cancelAnimationFrame(dropGame.timer);
  stopBotRival();
  dropGame.notes.forEach(n => n.el?.remove());
  dropGame.notes = [];

  if (!isBotMatch && activeRoom && !opponentDisconnected) {
    activeRoom.sendFinalScore?.({
      totalScore: dropGame.totalScore,
      hits: dropGame.totalHits,
      misses: dropGame.totalMisses
    });
    if (!rivalFinalReceived) {
      dropGame.phase = "syncing";
      updateDropPhaseBanner();
      stopDropVideo(`Синхронизация финального счёта с ${escapeHtml(rivalName)}...`);
      dropGame.syncFinalTimer = setTimeout(() => {
        finalizeDropResultsUI();
      }, 1600);
      return;
    }
  }

  finalizeDropResultsUI();
}

function stopDropGame(showResults = false) {
  if (mmSession) {
    mmSession.cancel?.().catch(() => {});
    mmSession = null;
  }

  const wasInOnlineRoom = Boolean(activeRoom && !isBotMatch && !showResults);
  clearAllDropTimers();
  dropGame.running = false;
  dropGame.notesActive = false;
  dropGame.notes.forEach(n => n.el?.remove());
  dropGame.notes = [];

  if (wasInOnlineRoom && activeRoom) {
    activeRoom.sendLeave?.({ username: state.username });
  }

  if (showResults) {
    finalizeDropResultsUI();
    return;
  }

  if (activeRoom) {
    activeRoom.leave?.().catch(() => {});
    activeRoom = null;
  }

  dropGame.phase = "idle";
  isMatchMode = false;
  isBotMatch = false;
  rivalPick = null;
  opponentDisconnected = false;
  stopDropVideo();
  updateDropPhaseBanner();
  updateDropControlsUI();
  renderDropSquadPicker();
  const statusEl = document.getElementById("drop-mm-status");
  if (statusEl) statusEl.style.display = "none";
}

function startDropPickBreak(roundIdx) {
  clearInterval(dropGame.breakTimer);
  clearInterval(dropGame.spawnTimer);
  cancelAnimationFrame(dropGame.timer);
  clearTimeout(dropGame.botPickTimer);

  dropGame.phase = "break";
  dropGame.running = false;
  dropGame.notesActive = false;
  dropGame.roundIndex = roundIdx;
  dropGame.breakLeft = DROP_BREAK_SECONDS;
  rivalPick = null;

  // Auto-select default best unused card so the round always has a valid track even if player doesn't click
  dropGame.track = autoPickDefaultCardForRound();

  const rInfo = DROP_ROUNDS[roundIdx] || DROP_ROUNDS[0];
  const roundEl = document.getElementById("drop-round");
  if (roundEl) roundEl.textContent = `${rInfo.num} / ${DROP_ROUNDS.length}`;
  const timeEl = document.getElementById("drop-time");
  if (timeEl) timeEl.textContent = `${rInfo.duration}.0s`;
  const titleEl = document.getElementById("drop-track-title");
  if (titleEl && dropGame.track) {
    titleEl.textContent = `R${rInfo.num} (${rInfo.name}): ${dropGame.track.artist} — ${dropGame.track.song} (${dropGame.track.ovr} OVR)`;
  }

  if (dropGame.track && activeRoom) {
    activeRoom.sendPick?.({
      round: rInfo.num,
      artist: dropGame.track.artist,
      song: dropGame.track.song,
      ovr: dropGame.track.ovr,
      country: dropGame.track.country
    });
  }

  if (isBotMatch && ALL_CARDS.length) {
    const botCard = ALL_CARDS[Math.floor(Math.random() * ALL_CARDS.length)];
    dropGame.botPickTimer = setTimeout(() => {
      if (dropGame.phase !== "break") return;
      rivalPick = { artist: botCard.artist, song: botCard.song, ovr: botCard.ovr };
      updateDropPhaseBanner();
    }, 1800 + Math.floor(Math.random() * 2500));
  }

  const prevSummary = roundIdx > 0 && dropGame.history[roundIdx - 1]
    ? `Раунд ${roundIdx} завершён (${dropGame.history[roundIdx - 1].pts} vs ${dropGame.history[roundIdx - 1].rivalPts})!<br>`
    : "";

  const renderBreakCountdown = () => {
    stopDropVideo(
      `${prevSummary}<strong>⏱ Перерыв: ${dropGame.breakLeft}с</strong><br>Выберите карту на Раунд ${rInfo.num} (${rInfo.name}, ×${rInfo.mult}) в списке сверху!`
    );
    const fb = document.getElementById("drop-feedback");
    if (fb) fb.textContent = `⏱ Перерыв ${dropGame.breakLeft}с — выберите карту на Раунд ${rInfo.num}!`;
    updateDropPhaseBanner();
  };

  updateDropControlsUI();
  renderDropSquadPicker();
  renderBreakCountdown();

  dropGame.breakTimer = setInterval(() => {
    if (dropGame.phase !== "break") {
      clearInterval(dropGame.breakTimer);
      dropGame.breakTimer = null;
      return;
    }
    dropGame.breakLeft--;
    if (dropGame.breakLeft <= 0) {
      clearInterval(dropGame.breakTimer);
      dropGame.breakTimer = null;
      if (dropGame.track?.id && !dropGame.usedCardIds.includes(dropGame.track.id)) {
        dropGame.usedCardIds.push(dropGame.track.id);
      }
      startDropRound();
    } else {
      renderBreakCountdown();
    }
  }, 1000);
}

function finishDropRound() {
  dropGame.running = false;
  dropGame.notesActive = false;
  clearInterval(dropGame.spawnTimer);
  dropGame.spawnTimer = null;
  cancelAnimationFrame(dropGame.timer);
  clearTimeout(botTimer);
  dropGame.notes.forEach(n => n.el?.remove());
  dropGame.notes = [];

  const rInfo = DROP_ROUNDS[dropGame.roundIndex];
  const myRoundEscPts = computeEurovisionRoundPoints(dropGame.roundHits, Math.max(dropGame.roundSpawned, dropGame.roundHits + dropGame.roundMisses), dropGame.roundMaxCombo);
  dropGame.roundScore = myRoundEscPts;
  dropGame.totalScore = Math.min(36, dropGame.totalScore + myRoundEscPts);

  let rivalRoundEscPts = rivalRoundScore;
  if (isBotMatch) {
    rivalRoundEscPts = computeEurovisionRoundPoints(botRoundHits, Math.max(1, botRoundAttempts), botRoundMaxCombo);
    rivalRoundScore = rivalRoundEscPts;
    rivalScore = Math.min(36, rivalScore + rivalRoundEscPts);
  } else {
    rivalScore = Math.min(36, rivalScore + rivalRoundEscPts);
  }

  dropGame.history.push({
    round: rInfo.num,
    name: rInfo.name,
    pts: myRoundEscPts,
    rivalPts: rivalRoundEscPts
  });
  renderDropRoundHistory("drop-round-history");

  activeRoom?.sendRoundDone?.({
    round: rInfo.num,
    totalScore: dropGame.totalScore,
    roundScore: myRoundEscPts
  });

  if (dropGame.roundIndex + 1 >= DROP_ROUNDS.length) {
    finishDropMatch();
    return;
  }

  playCoin();
  startDropPickBreak(dropGame.roundIndex + 1);
}

async function startDropRound() {
  const rInfo = DROP_ROUNDS[dropGame.roundIndex] || DROP_ROUNDS[0];
  if (!dropGame.track) dropGame.track = autoPickDefaultCardForRound();

  dropGame.phase = "playing";
  dropGame.running = true;
  dropGame.notesActive = false;
  dropGame.roundScore = 0;
  dropGame.roundHits = 0;
  dropGame.roundMisses = 0;
  dropGame.roundSpawned = 0;
  dropGame.roundMaxCombo = 0;
  botRoundHits = 0;
  botRoundAttempts = 0;
  botRoundMaxCombo = 0;
  botCombo = 0;
  rivalRoundScore = 0;
  dropGame.timeLeft = rInfo.duration;
  dropGame.notes = [];

  const layer = document.getElementById("drop-notes-layer");
  if (layer) layer.innerHTML = "";
  const roundEl = document.getElementById("drop-round");
  if (roundEl) roundEl.textContent = `${rInfo.num} / ${DROP_ROUNDS.length}`;
  const titleEl = document.getElementById("drop-track-title");
  if (titleEl && dropGame.track) {
    titleEl.textContent = `R${rInfo.num} (${rInfo.name}): ${dropGame.track.artist} — ${dropGame.track.song} (${dropGame.track.ovr} OVR)`;
  }
  const fb = document.getElementById("drop-feedback");
  if (fb) fb.textContent = `Раунд ${rInfo.num}: ${rInfo.name} (×${rInfo.mult}) • Вы: ${dropGame.totalScore} | ${rivalName}: ${rivalScore}`;

  updateDropPhaseBanner();
  updateDropControlsUI();
  renderDropSquadPicker();

  // Auto-start clip for the chosen card on the persistent unlocked YouTube player
  if (dropGame.track) {
    const cachedVid = getCachedVideoId(dropGame.track);
    const vid = cachedVid || await resolveCardYouTubeId(dropGame.track);
    if (dropGame.running && dropGame.phase === "playing") {
      if (vid) {
        playDropTrack(vid, 35);
      } else {
        stopDropVideo(`${escapeHtml(dropGame.track.artist)} — ${escapeHtml(dropGame.track.song)} (ритм-режим)`);
      }
    }
  }

  if (!dropGame.running || dropGame.phase !== "playing") return;
  dropGame.notesActive = true;
  if (botActive) scheduleNextBotAction(1150);

  const cats = ["mel", "lyr", "ins"];
  const labels = { mel: "Melody", lyr: "Lyrics", ins: "Staging" };

  dropGame.spawnTimer = setInterval(() => {
    if (!dropGame.running) return;
    const cat = cats[Math.floor(Math.random() * cats.length)];
    const el = document.createElement("div");
    el.className = `drop-note is-single-lane cat-${cat}`;
    el.textContent = `★ ${labels[cat]}`;
    layer.appendChild(el);
    dropGame.roundSpawned++;
    dropGame.notes.push({ cat, y: -30, el, hit: false });
  }, rInfo.spawnMs);

  let last = performance.now();
  const tick = (now) => {
    if (!dropGame.running) return;
    const dt = (now - last) / 1000;
    last = now;
    dropGame.timeLeft = Math.max(0, dropGame.timeLeft - dt);

    for (let i = dropGame.notes.length - 1; i >= 0; i--) {
      const n = dropGame.notes[i];
      n.y += dt * rInfo.speed;
      n.el.style.transform = `translateY(${n.y}px)`;
      if (n.y > 215) {
        if (!n.hit) {
          dropGame.totalMisses++;
          dropGame.roundMisses++;
          dropGame.combo = 0;
          dropGame.hype = Math.max(0, dropGame.hype - 7);
          dropGame.roundScore = computeEurovisionRoundPoints(dropGame.roundHits, Math.max(1, dropGame.roundHits + dropGame.roundMisses), dropGame.roundMaxCombo);
        }
        n.el.remove();
        dropGame.notes.splice(i, 1);
      }
    }

    const liveTotal = Math.min(36, dropGame.totalScore + dropGame.roundScore);
    document.getElementById("drop-score").textContent = `${liveTotal} / 36`;
    document.getElementById("drop-combo").textContent = `${dropGame.roundScore} pts`;
    document.getElementById("drop-time").textContent = `${dropGame.timeLeft.toFixed(1)}s`;
    document.getElementById("drop-hype-bar").style.width = `${dropGame.hype}%`;

    if (dropGame.timeLeft <= 0) {
      finishDropRound();
    } else {
      dropGame.timer = requestAnimationFrame(tick);
    }
  };
  dropGame.timer = requestAnimationFrame(tick);
}

function startOnlineDropMatch({ opponentName, isBot = false }) {
  clearAllDropTimers();
  const resCard = document.getElementById("drop-results-card");
  if (resCard) resCard.style.display = "none";

  isMatchMode = true;
  isBotMatch = isBot;
  rivalName = opponentName || (isBot ? "Stage Bot" : "Соперник");
  rivalScore = 0;
  rivalRoundScore = 0;
  rivalPick = null;
  rivalFinalReceived = false;
  opponentDisconnected = false;
  botCombo = 0;

  dropGame.roundIndex = 0;
  dropGame.totalScore = 0;
  dropGame.roundScore = 0;
  dropGame.totalHits = 0;
  dropGame.totalMisses = 0;
  dropGame.combo = 0;
  dropGame.hype = 50;
  dropGame.history = [];
  dropGame.usedCardIds = [];
  renderDropRoundHistory("drop-round-history");

  document.getElementById("drop-score").textContent = "0 / 36";
  document.getElementById("drop-combo").textContent = "0 pts";
  document.getElementById("drop-hype-bar").style.width = "50%";

  if (isBot) {
    botActive = true;
  }

  // Always start with the 10-second break to pick the card for Round 1
  startDropPickBreak(0);
}

function flashDropTargetLine(isHit) {
  const line = document.querySelector(".drop-target-line");
  const btn = document.getElementById("drop-big-hit-btn");
  if (line) {
    line.classList.remove("is-flash-hit", "is-flash-miss");
    void line.offsetWidth;
    line.classList.add(isHit ? "is-flash-hit" : "is-flash-miss");
    setTimeout(() => line.classList.remove("is-flash-hit", "is-flash-miss"), 160);
  }
  if (btn) {
    btn.classList.add("is-pressed");
    setTimeout(() => btn.classList.remove("is-pressed"), 110);
  }
}

function handleDropHit() {
  if (!dropGame.running || dropGame.phase !== "playing") return;
  // Find the closest unhit note inside the target zone (y between 116 and 202)
  let bestIdx = -1;
  let bestDist = Infinity;
  for (let i = 0; i < dropGame.notes.length; i++) {
    const n = dropGame.notes[i];
    if (!n.hit && n.y >= 116 && n.y <= 202) {
      const dist = Math.abs(n.y - 160);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
  }
  const fb = document.getElementById("drop-feedback");
  const rInfo = DROP_ROUNDS[dropGame.roundIndex] || DROP_ROUNDS[0];

  if (bestIdx !== -1) {
    const n = dropGame.notes[bestIdx];
    n.hit = true;
    n.el.remove();
    dropGame.notes.splice(bestIdx, 1);
    dropGame.totalHits++;
    dropGame.roundHits++;
    dropGame.combo++;
    if (dropGame.combo > dropGame.roundMaxCombo) dropGame.roundMaxCombo = dropGame.combo;
    addDailyQuestProgress("dropHits", 1);

    dropGame.roundScore = computeEurovisionRoundPoints(
      dropGame.roundHits,
      Math.max(1, dropGame.roundHits + dropGame.roundMisses),
      dropGame.roundMaxCombo
    );
    dropGame.hype = Math.min(100, dropGame.hype + 6);
    flashDropTargetLine(true);
    playCoin();

    const liveTotalMe = Math.min(36, dropGame.totalScore + dropGame.roundScore);
    const liveTotalRival = Math.min(36, rivalScore + rivalRoundScore);
    activeRoom?.sendHit?.({
      round: rInfo.num,
      roundScore: dropGame.roundScore,
      totalScore: liveTotalMe,
      combo: dropGame.combo
    });
    updateDropPhaseBanner();
    fb.textContent = `⭐ ${dropGame.roundScore} pts (серия ×${dropGame.combo}) • Вы: ${liveTotalMe}/36 | ${rivalName}: ${liveTotalRival}/36`;
  } else {
    dropGame.totalMisses++;
    dropGame.roundMisses++;
    dropGame.combo = 0;
    dropGame.hype = Math.max(0, dropGame.hype - 5);
    dropGame.roundScore = computeEurovisionRoundPoints(
      dropGame.roundHits,
      Math.max(1, dropGame.roundHits + dropGame.roundMisses),
      dropGame.roundMaxCombo
    );
    flashDropTargetLine(false);
    playLose();
    const liveTotalMe = Math.min(36, dropGame.totalScore + dropGame.roundScore);
    const liveTotalRival = Math.min(36, rivalScore + rivalRoundScore);
    fb.textContent = `Мимо! • Вы: ${liveTotalMe}/36 | ${rivalName}: ${liveTotalRival}/36`;
  }
}

async function prefetchAllVideos() {
  const targets = ALL_CARDS.filter(c => !c.needsSync && !getCachedVideoId(c));
  if (!targets.length) return toast("All videos are already cached!");
  const btn = document.getElementById("adm-yt-all-btn");
  const wrap = document.getElementById("adm-yt-progress-wrap");
  const txt = document.getElementById("adm-yt-progress-text");
  const bar = document.getElementById("adm-yt-progress-bar");
  if (btn) btn.disabled = true;
  if (wrap) wrap.style.display = "block";

  let loaded = 0;
  let processed = 0;
  const CONCURRENCY = 4;
  for (let i = 0; i < targets.length; i += CONCURRENCY) {
    const chunk = targets.slice(i, i + CONCURRENCY);
    const res = await Promise.all(chunk.map(c => resolveCardYouTubeId(c)));
    loaded += res.filter(Boolean).length;
    processed += chunk.length;
    const pct = Math.round((processed / targets.length) * 100);
    if (txt) txt.textContent = `Loading clips: ${processed} / ${targets.length} (found: ${loaded})`;
    if (bar) bar.style.width = `${pct}%`;
  }

  if (btn) btn.disabled = false;
  saveAdminCardsLocal();
  renderCollection();
  toast(`Cached ${loaded} / ${targets.length} videos! Click "Export cards.json" to save for all players.`);
}

function scheduleNextBotAction(delayOverride = null) {
  clearTimeout(botTimer);
  if (!botActive) return;
  const rInfo = DROP_ROUNDS[dropGame.roundIndex] || DROP_ROUNDS[0];
  const delay = delayOverride !== null
    ? delayOverride
    : Math.round(rInfo.spawnMs * (0.94 + Math.random() * 0.18));

  botTimer = setTimeout(() => {
    if (!botActive) return;
    if (!dropGame.running || !dropGame.notesActive || dropGame.phase !== "playing") return;

    const curRound = DROP_ROUNDS[dropGame.roundIndex] || DROP_ROUNDS[0];
    let acc = curRound.botAcc || 0.84;
    if (dropGame.totalScore > rivalScore + 260) acc = Math.min(0.92, acc + 0.05);
    if (botCombo >= 20) acc = Math.max(0.70, acc - 0.12);

    botRoundAttempts++;
    if (Math.random() < acc) {
      botCombo++;
      botRoundHits++;
      if (botCombo > botRoundMaxCombo) botRoundMaxCombo = botCombo;
    } else {
      botCombo = 0;
    }
    rivalRoundScore = computeEurovisionRoundPoints(botRoundHits, botRoundAttempts, botRoundMaxCombo);
    updateDropPhaseBanner();

    scheduleNextBotAction();
  }, delay);
}

function startOnlineMatchmaking() {
  if (!requireAuthenticated()) return;
  if (mmSession || dropGame.phase !== "idle") return;

  const statusEl = document.getElementById("drop-mm-status");
  const resCard = document.getElementById("drop-results-card");
  if (resCard) resCard.style.display = "none";

  const userId = CURRENT_USER?.id || `u_${state.username}_${Math.floor(Math.random() * 1e5)}`;

  dropGame.phase = "searching";
  updateDropControlsUI();
  updateDropPhaseBanner();
  if (statusEl) {
    statusEl.style.display = "block";
    statusEl.textContent = "Поиск онлайн-соперника... 30с (бот подключится только через 30с)";
  }
  stopDropVideo("🔍 Поиск реального игрока онлайн... (30с)");

  mmSession = findMatchOrBot({
    userId,
    username: state.username,
    avatarUrl: state.avatarDataUrl || "",
    mode: "drop",
    timeoutMs: MM_TIMEOUT_MS,
    onTick: (sec) => {
      if (statusEl) statusEl.textContent = `Поиск онлайн-соперника... ${sec}с (бот подключится, если никого нет)`;
      stopDropVideo(`🔍 Поиск реального игрока онлайн... <strong>${sec}с</strong>`);
    },
    onMatched: async ({ roomId, opponentName, opponentAvatar, peerId }) => {
      mmSession = null;
      if (statusEl) {
        statusEl.style.display = "block";
        statusEl.innerHTML = `<span class="lb-player-cell">${renderPublicAvatarHtml(opponentAvatar, opponentName, "av-xs")}<span>⚡ Найден соперник: ${escapeHtml(opponentName)}! Подключение...</span></span>`;
      }
      activeRoom = await joinMatchRoom(roomId, {
        peerId,
        username: state.username,
        onPick: (p) => {
          if (!p) return;
          rivalPick = p;
          updateDropPhaseBanner();
        },
        onHit: (p) => {
          if (!p) return;
          if (typeof p.roundScore === "number" && p.round === (dropGame.roundIndex + 1)) {
            rivalRoundScore = Math.max(0, Math.min(12, p.roundScore));
          }
          updateDropPhaseBanner();
        },
        onRoundDone: (p) => {
          if (!p) return;
          if (typeof p.round === "number" && typeof p.roundScore === "number") {
            const rPts = Math.max(0, Math.min(12, p.roundScore));
            const histEntry = dropGame.history.find(h => h.round === p.round);
            if (histEntry) {
              histEntry.rivalPts = rPts;
              renderDropRoundHistory("drop-round-history");
              rivalScore = Math.min(36, dropGame.history.reduce((s, h) => s + (h.rivalPts || 0), 0));
            }
          }
          if (typeof p.totalScore === "number") {
            rivalScore = Math.max(rivalScore, Math.min(36, p.totalScore));
          }
        },
        onFinalScore: (p) => {
          if (!p) return;
          if (typeof p.totalScore === "number") rivalScore = Math.max(rivalScore, p.totalScore);
          rivalFinalReceived = true;
          if (dropGame.phase === "syncing") {
            finalizeDropResultsUI();
          }
        },
        onLeave: () => {
          if (dropGame.phase === "break" || dropGame.phase === "playing" || dropGame.phase === "syncing") {
            opponentDisconnected = true;
            toast(`${opponentName} покинул матч — вам засчитана победа!`);
            finalizeDropResultsUI();
          }
        }
      });

      if (statusEl) {
        statusEl.innerHTML = `<span class="lb-player-cell">${renderPublicAvatarHtml(opponentAvatar, opponentName, "av-xs")}<span>⚡ Онлайн-матч vs ${escapeHtml(opponentName)} • 3 раунда по 30с (перерыв 10с)</span></span>`;
      }
      startOnlineDropMatch({ opponentName, isBot: false });
    },
    onBotFallback: () => {
      mmSession = null;
      if (statusEl) {
        statusEl.style.display = "block";
        statusEl.textContent = "За 30с соперник не найден — подключён Stage Bot (3 раунда по 30с).";
      }
      startOnlineDropMatch({ opponentName: "Stage Bot", isBot: true });
    }
  });
}

function bindDropGame() {
  document.getElementById("adm-yt-all-btn")?.addEventListener("click", prefetchAllVideos);

  document.getElementById("drop-mm-btn")?.addEventListener("click", () => { primeDropAudioInGesture(); startOnlineMatchmaking(); });

  document.getElementById("drop-mm-cancel-btn")?.addEventListener("click", async () => {
    await mmSession?.cancel();
    mmSession = null;
    dropGame.phase = "idle";
    updateDropControlsUI();
    updateDropPhaseBanner();
    stopDropVideo();
    const statusEl = document.getElementById("drop-mm-status");
    if (statusEl) statusEl.textContent = "Поиск матча отменён.";
  });

  document.getElementById("drop-leave-btn")?.addEventListener("click", () => {
    stopDropGame(false);
    toast("Вы покинули матч.");
  });

  document.getElementById("drop-play-again-btn")?.addEventListener("click", () => {
    primeDropAudioInGesture();
    startOnlineMatchmaking();
  });

  const bigHitBtn = document.getElementById("drop-big-hit-btn");
  if (bigHitBtn) {
    bigHitBtn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      handleDropHit();
    });
  }

  document.addEventListener("keydown", (e) => {
    if (!dropGame.running || dropGame.phase !== "playing") return;
    const tag = (e.target?.tagName || "").toUpperCase();
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (e.code === "Space" || e.key === " ") {
      e.preventDefault();
      if (!e.repeat) handleDropHit();
    }
  });

  window.addEventListener("beforeunload", () => {
    if (activeRoom && !isBotMatch) {
      activeRoom.sendLeave?.({ username: state.username });
    }
  });
}

// ============================================================
// GAME 2: BLIND STAGE («СЛЕПОЙ ЭФИР» — AUDIO BROADCAST WITH BLURRED LIVE CLIP)
// ============================================================
const BLIND_TOTAL_ROUNDS = 5;
const BLIND_ROUND_SEC = 12;

let blindYtApiPromise = null;
let blindYtPlayer = null;
let blindYtReady = false;
let blindYtPending = null;
let blindYtLoadedId = "";
let blindYtPriming = false;
let blindYtPrimeTimer = null;

function ensureBlindYtApi() {
  if (window.YT && window.YT.Player) return Promise.resolve(true);
  if (blindYtApiPromise) return blindYtApiPromise;
  blindYtApiPromise = new Promise((resolve) => {
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(guard);
      resolve(ok);
    };
    const guard = setTimeout(() => finish(Boolean(window.YT && window.YT.Player)), 4500);
    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      try { prevReady?.(); } catch {}
      finish(true);
    };
    if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
      const s = document.createElement("script");
      s.src = "https://www.youtube.com/iframe_api";
      s.async = true;
      s.onerror = () => finish(false);
      document.head.appendChild(s);
    }
  });
  return blindYtApiPromise;
}

let blindGame = {
  active: false,
  online: false,
  isBot: false,
  isHost: false,
  searching: false,
  round: 0,
  playlist: [], // [{ cardId, optionIds, startSec }]
  correctCount: 0,
  points: 0,
  rivalPoints: 0,
  rivalName: "",
  rivalAnsweredRound: false,
  rivalCorrectRound: false,
  myAnsweredRound: false,
  myCorrectRound: false,
  firstCorrectBy: null, // "me" | "rival" | null
  opponentLeft: false,
  streak: 0,
  bestStreak: 0,
  ownerBonusHits: 0,
  usedIds: new Set(),
  currentCard: null,
  currentStartSec: 40,
  options: [],
  locked: false,
  clockStarted: false,
  roundTransitioned: false,
  errorRetries: 0,
  startedAt: 0,
  timeLeft: BLIND_ROUND_SEC,
  raf: null,
  flashTimeout: null,
  clockGraceTimeout: null,
  autoplayWatchTimeout: null,
  botBuzzTimeout: null,
  hostResendTimers: [],
  hintsUsed: { h50: false, flash: false, info: false }
};

let blindMmSession = null;
let blindRoom = null;

function clearBlindTimers() {
  cancelAnimationFrame(blindGame.raf);
  clearTimeout(blindGame.flashTimeout);
  clearTimeout(blindGame.clockGraceTimeout);
  clearTimeout(blindGame.autoplayWatchTimeout);
  clearTimeout(blindGame.botBuzzTimeout);
  blindGame.hostResendTimers.forEach(id => clearTimeout(id));
  blindGame.hostResendTimers = [];
}

function setBlindUnmuteVisible(visible) {
  const btn = document.getElementById("blind-unmute-btn");
  if (btn) btn.style.display = visible ? "inline-flex" : "none";
}

function unlockBlindPlayerAudio() {
  if (blindYtPlayer && blindYtReady) {
    try {
      blindYtPlayer.unMute();
      blindYtPlayer.setVolume(100);
      blindYtPlayer.playVideo();
      setBlindUnmuteVisible(false);
    } catch {}
  } else {
    setBlindUnmuteVisible(false);
  }
}

function stopBlindAudioPlayback() {
  blindYtPending = null;
  setBlindUnmuteVisible(false);
  if (blindYtPlayer && blindYtReady && !blindYtPriming) {
    try { blindYtPlayer.pauseVideo(); } catch {}
  }
}

function armBlindAutoplayWatchdog() {
  clearTimeout(blindGame.autoplayWatchTimeout);
  blindGame.autoplayWatchTimeout = setTimeout(() => {
    if (!blindGame.active || !blindYtPlayer || !blindYtReady) return;
    try {
      const st = blindYtPlayer.getPlayerState?.();
      const mutedNow = blindYtPlayer.isMuted?.();
      // Never nag while actively playing (1) unmuted or still buffering (3)
      if (st === 1 && !mutedNow) {
        setBlindUnmuteVisible(false);
        return;
      }
      if (st === 3 && !mutedNow) {
        // Still buffering — check once more in 1.4s
        blindGame.autoplayWatchTimeout = setTimeout(() => {
          if (!blindGame.active || !blindYtPlayer || !blindYtReady) return;
          try {
            const stB = blindYtPlayer.getPlayerState?.();
            const mB = blindYtPlayer.isMuted?.();
            if (stB !== 1 && stB !== 3) setBlindUnmuteVisible(true);
            else if (mB) {
              blindYtPlayer.unMute?.();
              blindYtPlayer.setVolume?.(100);
              if (blindYtPlayer.isMuted?.()) setBlindUnmuteVisible(true);
            }
          } catch {}
        }, 1400);
        return;
      }
      // Try one automatic unmute + play before ever showing the manual button
      blindYtPlayer.unMute?.();
      blindYtPlayer.setVolume?.(100);
      blindYtPlayer.playVideo?.();
      setTimeout(() => {
        if (!blindGame.active || !blindYtPlayer) return;
        try {
          const st2 = blindYtPlayer.getPlayerState?.();
          const muted2 = blindYtPlayer.isMuted?.();
          if ((st2 !== 1 && st2 !== 3) || muted2) {
            setBlindUnmuteVisible(true);
          }
        } catch {}
      }, 650);
    } catch {}
  }, 1900);
}

function mountBlindYtIframe(videoId, { autoplay = 0, startSec = 0 } = {}) {
  const ytSlot = document.getElementById("blind-yt-slot");
  if (!ytSlot || !videoId) return null;

  blindYtReady = false;
  blindYtPlayer = null;
  blindYtLoadedId = videoId;

  // Create iframe OURSELVES with allow="autoplay" BEFORE src loads (fixes Permissions Policy!)
  const iframe = document.createElement("iframe");
  iframe.id = "blind-yt-iframe";
  iframe.setAttribute("allow", "autoplay; accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share");
  iframe.src = buildYtEmbedUrl(videoId, { autoplay, mute: 0, start: startSec, controls: 0 });
  ytSlot.innerHTML = "";
  ytSlot.appendChild(iframe);

  ensureBlindYtApi().then((ok) => {
    if (!ok || !document.getElementById("blind-yt-iframe")) return;
    try {
      blindYtPlayer = new window.YT.Player("blind-yt-iframe", {
        events: {
          onReady: (ev) => {
            blindYtReady = true;
            if (!blindGame.active) {
              if (!blindYtPriming) {
                try { ev.target.pauseVideo(); } catch {}
              }
              return;
            }
            const req = blindYtPending;
            blindYtPending = null;
            try {
              ev.target.unMute();
              ev.target.setVolume(100);
              if (req && req.videoId !== blindYtLoadedId) {
                blindYtLoadedId = req.videoId;
                ev.target.loadVideoById({ videoId: req.videoId, startSeconds: req.startSec });
                ev.target.playVideo();
              } else {
                const st = ev.target.getPlayerState?.();
                if (st !== 1 && st !== 3) ev.target.playVideo();
              }
            } catch {}
            armBlindAutoplayWatchdog();
          },
          onStateChange: (ev) => {
            if (blindYtPriming && ev.data === 1 && !blindGame.active) {
              blindYtPriming = false;
              clearTimeout(blindYtPrimeTimer);
              try {
                ev.target.pauseVideo();
                ev.target.setVolume(100);
              } catch {}
              return;
            }
            if (!blindGame.active) return;
            if (ev.data === 1) {
              try {
                ev.target.unMute();
                ev.target.setVolume(100);
                setBlindUnmuteVisible(Boolean(ev.target.isMuted?.()));
              } catch {
                setBlindUnmuteVisible(false);
              }
              beginBlindRoundClock();
            } else if (ev.data === 0) {
              try {
                ev.target.seekTo(blindGame.currentStartSec || 35, true);
                ev.target.playVideo();
              } catch {}
            }
          },
          onAutoplayBlocked: () => {
            if (blindGame.active) setBlindUnmuteVisible(true);
          },
          onError: () => {
            if (blindGame.active && !blindGame.online && !blindGame.myAnsweredRound && blindGame.errorRetries < 3) {
              replaceBrokenBlindRoundCard();
            } else if (blindGame.active) {
              beginBlindRoundClock();
            }
          }
        }
      });
    } catch {
      blindYtPlayer = null;
      blindYtReady = false;
    }
  });

  return iframe;
}

function prewarmBlindYtPlayer() {
  const sec = document.getElementById("sec-battle");
  const modeEl = document.getElementById("mode-blind");
  if (!sec?.classList.contains("active") || modeEl?.style.display === "none") return;
  if (document.getElementById("blind-yt-iframe")) return;
  const seed = getSeedVideoId();
  if (seed) mountBlindYtIframe(seed, { autoplay: 0, startSec: 35 });
}

function primeBlindAudioInGesture() {
  if (blindYtPlayer && blindYtReady) {
    try {
      blindYtPriming = true;
      blindYtPlayer.setVolume(0);
      blindYtPlayer.unMute();
      blindYtPlayer.playVideo();
      clearTimeout(blindYtPrimeTimer);
      blindYtPrimeTimer = setTimeout(() => {
        blindYtPriming = false;
        if (!blindGame.active && blindYtPlayer && blindYtReady) {
          try {
            blindYtPlayer.pauseVideo();
            blindYtPlayer.setVolume(100);
          } catch {}
        }
      }, 220);
    } catch {
      blindYtPriming = false;
    }
  } else {
    prewarmBlindYtPlayer();
  }
}

function beginBlindRoundClock() {
  if (!blindGame.active || blindGame.clockStarted || blindGame.roundTransitioned) return;
  blindGame.clockStarted = true;
  clearTimeout(blindGame.clockGraceTimeout);
  blindGame.startedAt = performance.now();

  const timerFill = document.getElementById("blind-timer-fill");
  const tick = (now) => {
    if (!blindGame.active || blindGame.roundTransitioned) return;
    const elapsed = (now - blindGame.startedAt) / 1000;
    blindGame.timeLeft = Math.max(0, BLIND_ROUND_SEC - elapsed);
    const pct = Math.max(0, (blindGame.timeLeft / BLIND_ROUND_SEC) * 100);
    if (timerFill) timerFill.style.width = `${pct}%`;

    updateBlindHud();
    if (blindGame.timeLeft <= 0) {
      blindGame.roundTransitioned = true;
      cancelAnimationFrame(blindGame.raf);
      if (!blindGame.myAnsweredRound) {
        answerBlindRound(null, { fromTimeout: true });
      }
      blindGame.round++;
      nextBlindRound();
    } else {
      blindGame.raf = requestAnimationFrame(tick);
    }
  };
  blindGame.raf = requestAnimationFrame(tick);
}

function replaceBrokenBlindRoundCard() {
  if (!blindGame.active || blindGame.online || blindGame.myAnsweredRound) return;
  blindGame.errorRetries++;
  const pool = getBlindPool();
  const avail = pool.filter(c => !blindGame.usedIds.has(c.id));
  const src = avail.length ? avail : pool;
  const replacement = src[Math.floor(Math.random() * src.length)];
  if (!replacement) return;
  blindGame.usedIds.add(replacement.id);
  const opts = pickBlindDistractors(replacement, pool);
  blindGame.playlist[blindGame.round] = {
    cardId: replacement.id,
    optionIds: opts.map(o => o.id),
    startSec: 35 + Math.floor(Math.random() * 25)
  };
  nextBlindRound({ keepRetryCount: true });
}

function playBlindTrack(videoId, startSec) {
  clearTimeout(blindGame.autoplayWatchTimeout);
  clearTimeout(blindGame.clockGraceTimeout);
  clearTimeout(blindYtPrimeTimer);
  blindYtPriming = false;
  setBlindUnmuteVisible(false);

  // Safety grace timer so the round clock always starts even if video buffers slowly
  blindGame.clockGraceTimeout = setTimeout(() => {
    beginBlindRoundClock();
  }, 2400);

  if (!videoId) {
    beginBlindRoundClock();
    return;
  }

  // Fast synchronous path: pre-warmed player is already ready inside the user click gesture!
  if (blindYtPlayer && blindYtReady) {
    try {
      blindYtLoadedId = videoId;
      blindYtPlayer.unMute();
      blindYtPlayer.setVolume(100);
      blindYtPlayer.loadVideoById({ videoId, startSeconds: startSec });
      blindYtPlayer.playVideo();
      armBlindAutoplayWatchdog();
      return;
    } catch {}
  }

  // Synchronous iframe mount with allow="autoplay" + autoplay=1&mute=0 inside the user click gesture
  blindYtPending = { videoId, startSec };
  mountBlindYtIframe(videoId, { autoplay: 1, startSec });
}

function updateBlindOnlineUI() {
  const soloBtn = document.getElementById("blind-start-btn");
  const onlineBtn = document.getElementById("blind-online-btn");
  const cancelBtn = document.getElementById("blind-cancel-btn");
  const leaveBtn = document.getElementById("blind-leave-btn");
  const bar = document.getElementById("blind-online-bar");
  const scoreEl = document.getElementById("blind-online-score");

  const inOnlineMatch = blindGame.online && blindGame.active;
  if (soloBtn) soloBtn.disabled = blindGame.searching || inOnlineMatch;
  if (onlineBtn) {
    onlineBtn.disabled = blindGame.searching || inOnlineMatch;
    onlineBtn.style.display = inOnlineMatch ? "none" : "inline-flex";
  }
  if (cancelBtn) cancelBtn.style.display = blindGame.searching ? "inline-flex" : "none";
  if (leaveBtn) leaveBtn.style.display = inOnlineMatch ? "inline-flex" : "none";
  if (bar) bar.style.display = (blindGame.searching || inOnlineMatch) ? "flex" : "none";
  if (scoreEl && inOnlineMatch) {
    scoreEl.textContent = t("blindOnlineScoreFmt")(blindGame.points, blindGame.rivalPoints, blindGame.rivalName || "Rival");
  }
}

function stopBlindStage({ leaveOnline = false } = {}) {
  clearBlindTimers();
  if (leaveOnline && blindMmSession) {
    blindMmSession.cancel?.().catch(() => {});
    blindMmSession = null;
  }
  if (leaveOnline && blindRoom) {
    if (blindGame.online && blindGame.active && !blindGame.isBot) {
      blindRoom.sendLeave?.({ username: state.username });
    }
    blindRoom.leave?.().catch(() => {});
    blindRoom = null;
  }
  if (leaveOnline) {
    blindGame.online = false;
    blindGame.isBot = false;
    blindGame.searching = false;
  }
  blindGame.active = false;
  blindGame.locked = true;
  blindGame.clockStarted = false;
  blindGame.roundTransitioned = true;
  stopBlindAudioPlayback();

  const screen = document.getElementById("blind-monitor-screen");
  if (screen) screen.classList.remove("is-blurred", "is-flash");
  const shutter = document.getElementById("blind-shutter");
  if (shutter) shutter.classList.remove("is-open", "is-playing");
  const tally = document.getElementById("blind-tally");
  if (tally) tally.classList.remove("is-live");
  updateBlindOnlineUI();
}

function getBlindPool() {
  const poolType = document.getElementById("blind-pool-select")?.value || "all";
  let pool = ALL_CARDS.filter(c => Boolean(getCachedVideoId(c)));
  if (poolType === "main") pool = pool.filter(c => !c.isNationalFinal);
  else if (poolType === "nf") pool = pool.filter(c => Boolean(c.isNationalFinal));
  return pool.length >= 4 ? pool : ALL_CARDS;
}

function pickBlindDistractors(answerCard, pool) {
  const others = pool.filter(c => c.id !== answerCard.id);
  const picks = [];
  const usedIds = new Set([answerCard.id]);
  const usedSeasons = new Set([answerCard.season]);

  // Group distractors by season so every option in the round comes from a DIFFERENT season!
  const bySeason = new Map();
  others.forEach(c => {
    if (!bySeason.has(c.season)) bySeason.set(c.season, []);
    bySeason.get(c.season).push(c);
  });

  const diffSeasons = [...bySeason.keys()]
    .filter(s => s !== answerCard.season)
    .sort(() => Math.random() - 0.5);

  for (const s of diffSeasons) {
    if (picks.length >= 3) break;
    const candidates = bySeason.get(s).filter(c => !usedIds.has(c.id));
    if (!candidates.length) continue;
    // Slight preference for similar OVR for fair difficulty while strictly mixing seasons
    const scored = candidates
      .map(c => ({ card: c, score: (Math.abs(c.ovr - answerCard.ovr) <= 8 ? 1.5 : 0) + Math.random() * 4 }))
      .sort((a, b) => b.score - a.score);
    const chosen = scored[0].card;
    picks.push(chosen);
    usedIds.add(chosen.id);
    usedSeasons.add(chosen.season);
  }

  // Fallback if filtered pool has fewer than 4 distinct seasons
  if (picks.length < 3) {
    const rest = others
      .filter(c => !usedIds.has(c.id))
      .sort(() => Math.random() - 0.5);
    while (picks.length < 3 && rest.length) {
      const c = rest.shift();
      picks.push(c);
      usedIds.add(c.id);
    }
  }

  return [answerCard, ...picks].sort(() => Math.random() - 0.5);
}

function buildBlindPlaylist(count = BLIND_TOTAL_ROUNDS) {
  const pool = getBlindPool();
  const used = new Set();
  const usedAnswerSeasons = new Set();
  const list = [];
  for (let i = 0; i < count; i++) {
    const avail = pool.filter(c => !used.has(c.id));
    const diffSeasonAvail = avail.filter(c => !usedAnswerSeasons.has(c.season));
    const src = diffSeasonAvail.length ? diffSeasonAvail : (avail.length ? avail : pool);
    const ans = src[Math.floor(Math.random() * src.length)];
    used.add(ans.id);
    usedAnswerSeasons.add(ans.season);
    const opts = pickBlindDistractors(ans, pool);
    list.push({
      cardId: ans.id,
      optionIds: opts.map(o => o.id),
      startSec: 35 + Math.floor(Math.random() * 25)
    });
  }
  return list;
}

function updateBlindHud() {
  const rEl = document.getElementById("blind-round-pill");
  const pEl = document.getElementById("blind-pts-pill");
  const sEl = document.getElementById("blind-streak-pill");
  const tEl = document.getElementById("blind-time-pill");
  if (rEl) rEl.textContent = t("blindRoundFmt")(Math.min(BLIND_TOTAL_ROUNDS, blindGame.round + 1), BLIND_TOTAL_ROUNDS);
  if (pEl) pEl.textContent = String(blindGame.points);
  if (sEl) sEl.textContent = String(blindGame.streak);
  if (tEl) tEl.textContent = `${blindGame.timeLeft.toFixed(1)}s`;
  updateBlindOnlineUI();
}

function setBlindHintsEnabled(enabled) {
  const b50 = document.getElementById("blind-hint-50");
  const bFl = document.getElementById("blind-hint-flash");
  const bIn = document.getElementById("blind-hint-info");
  if (b50) b50.disabled = !enabled || blindGame.hintsUsed.h50;
  if (bFl) bFl.disabled = !enabled || blindGame.hintsUsed.flash;
  if (bIn) bIn.disabled = !enabled || blindGame.hintsUsed.info;
}

function startBlindBroadcast({ online = false, isBot = false, isHost = true, rivalName = "", playlist = null } = {}) {
  if (!requireAuthenticated()) return;
  stopBlindStage({ leaveOnline: !online });
  const pool = getBlindPool();
  if (pool.length < 4) return toast("Not enough cards loaded.");

  blindGame.active = true;
  blindGame.online = online;
  blindGame.isBot = isBot;
  blindGame.isHost = isHost;
  blindGame.searching = false;
  blindGame.rivalName = rivalName;
  blindGame.round = 0;
  blindGame.correctCount = 0;
  blindGame.points = 0;
  blindGame.rivalPoints = 0;
  blindGame.opponentLeft = false;
  blindGame.streak = 0;
  blindGame.bestStreak = 0;
  blindGame.ownerBonusHits = 0;
  blindGame.usedIds = new Set();
  blindGame.playlist = Array.isArray(playlist) && playlist.length ? playlist : buildBlindPlaylist(BLIND_TOTAL_ROUNDS);
  blindGame.playlist.forEach(item => { if (item?.cardId) blindGame.usedIds.add(item.cardId); });

  const resCard = document.getElementById("blind-results-card");
  if (resCard) resCard.style.display = "none";

  updateBlindOnlineUI();
  nextBlindRound();
}

function nextBlindRound({ keepRetryCount = false } = {}) {
  if (!blindGame.active) return;
  if (blindGame.round >= BLIND_TOTAL_ROUNDS) {
    finishBlindBroadcast();
    return;
  }

  clearBlindTimers();

  const item = blindGame.playlist[blindGame.round];
  const pool = getBlindPool();
  const answer = (item && CARD_MAP.get(item.cardId)) || pool[Math.floor(Math.random() * pool.length)];
  const options = item && Array.isArray(item.optionIds)
    ? item.optionIds.map(id => CARD_MAP.get(id)).filter(Boolean)
    : pickBlindDistractors(answer, pool);
  const startSec = item?.startSec || (35 + Math.floor(Math.random() * 25));

  blindGame.currentCard = answer;
  blindGame.currentStartSec = startSec;
  blindGame.options = options.length === 4 ? options : pickBlindDistractors(answer, pool);
  blindGame.locked = false;
  blindGame.clockStarted = false;
  blindGame.roundTransitioned = false;
  if (!keepRetryCount) blindGame.errorRetries = 0;
  blindGame.myAnsweredRound = false;
  blindGame.myCorrectRound = false;
  blindGame.rivalAnsweredRound = false;
  blindGame.rivalCorrectRound = false;
  blindGame.firstCorrectBy = null;
  blindGame.timeLeft = BLIND_ROUND_SEC;
  blindGame.startedAt = performance.now();
  blindGame.hintsUsed = { h50: false, flash: false, info: false };

  const infoChip = document.getElementById("blind-info-chip");
  if (infoChip) { infoChip.style.display = "none"; infoChip.textContent = ""; }
  const fb = document.getElementById("blind-feedback");
  if (fb) fb.textContent = "";
  const timerFill = document.getElementById("blind-timer-fill");
  if (timerFill) timerFill.style.width = "100%";
  const stEl = document.getElementById("blind-online-status");
  if (stEl && blindGame.online) {
    stEl.textContent = `${t("blindOnAir")} • ${t("blindRoundFmt")(blindGame.round + 1, BLIND_TOTAL_ROUNDS)} • vs ${blindGame.rivalName}`;
  }

  const tally = document.getElementById("blind-tally");
  if (tally) tally.classList.add("is-live");

  // Hide idle shutter & blur the live playing YouTube clip
  const shutter = document.getElementById("blind-shutter");
  if (shutter) {
    shutter.classList.add("is-open");
    shutter.classList.remove("is-playing");
  }
  const screen = document.getElementById("blind-monitor-screen");
  if (screen) {
    screen.classList.add("is-blurred");
    screen.classList.remove("is-flash");
  }

  const vid = getCachedVideoId(answer);
  playBlindTrack(vid, startSec);

  // Render 4 answer options
  const grid = document.getElementById("blind-options-grid");
  if (grid) {
    grid.innerHTML = "";
    blindGame.options.forEach((opt, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "blind-opt-btn";
      btn.dataset.cardId = opt.id;
      btn.innerHTML = `
        <span class="blind-opt-idx">${idx + 1}</span>
        <img class="blind-opt-flag" src="${getFlagUrl(opt.code)}" onerror="window.__ubFlagFallback(this,'${opt.code}')" alt="${escapeHtml(opt.country)}" />
        <div class="blind-opt-meta">
          <div class="blind-opt-artist">${escapeHtml(opt.artist)}</div>
          <div class="blind-opt-song">${escapeHtml(opt.song)}</div>
        </div>
        <span class="blind-opt-tag ${opt.isNationalFinal ? "is-nf" : ""}">${opt.isNationalFinal ? `NF • S${opt.season}` : `S${opt.season}`}</span>
      `;
      btn.addEventListener("click", () => answerBlindRound(opt.id));
      grid.appendChild(btn);
    });
  }

  setBlindHintsEnabled(true);
  updateBlindHud();

  // If Online fallback is Stage Bot, schedule bot buzz
  if (blindGame.online && blindGame.isBot) {
    const botDelay = 3600 + Math.floor(Math.random() * 5400);
    const botCorrect = Math.random() < 0.72;
    blindGame.botBuzzTimeout = setTimeout(() => {
      if (!blindGame.active || blindGame.rivalAnsweredRound) return;
      handleRivalBlindBuzz({ round: blindGame.round, correct: botCorrect });
    }, botDelay);
  }
}

function handleRivalBlindBuzz(payload) {
  if (!blindGame.active || !blindGame.online || !payload) return;
  if (typeof payload.round === "number" && payload.round !== blindGame.round) return;
  if (blindGame.rivalAnsweredRound) return;

  blindGame.rivalAnsweredRound = true;
  blindGame.rivalCorrectRound = Boolean(payload.correct);

  const stEl = document.getElementById("blind-online-status");
  if (payload.correct) {
    if (!blindGame.firstCorrectBy) {
      blindGame.firstCorrectBy = "rival";
      blindGame.rivalPoints += 12;
      if (!blindGame.myAnsweredRound && stEl) {
        stEl.textContent = t("blindRivalAnsweredFirst");
      }
    } else {
      blindGame.rivalPoints += 6;
    }
  } else {
    blindGame.rivalPoints = Math.max(0, blindGame.rivalPoints - 4);
  }
  updateBlindHud();
}

function answerBlindRound(chosenId, { fromTimeout = false } = {}) {
  if (!blindGame.active || blindGame.myAnsweredRound) return;
  blindGame.locked = true;
  blindGame.myAnsweredRound = true;
  clearTimeout(blindGame.flashTimeout);
  setBlindHintsEnabled(false);

  // Immediately remove blur on answer so the player sees the live clip!
  const screen = document.getElementById("blind-monitor-screen");
  if (screen) screen.classList.remove("is-blurred", "is-flash");

  // Make sure the round countdown is running so next round starts cleanly when timer hits 0
  if (!fromTimeout && !blindGame.clockStarted) {
    beginBlindRoundClock();
  }

  const ans = blindGame.currentCard;
  const elapsedSec = Math.min(BLIND_ROUND_SEC, Math.max(0.1, (performance.now() - blindGame.startedAt) / 1000));
  const isCorrect = Boolean(chosenId && ans && chosenId === ans.id);
  blindGame.myCorrectRound = isCorrect;

  document.querySelectorAll("#blind-options-grid .blind-opt-btn").forEach(btn => {
    btn.disabled = true;
    if (ans && btn.dataset.cardId === ans.id) btn.classList.add("is-correct");
    else if (chosenId && btn.dataset.cardId === chosenId) btn.classList.add("is-wrong");
  });

  const fb = document.getElementById("blind-feedback");

  if (blindGame.online) {
    if (isCorrect) {
      const ownsCard = state.collection.includes(ans.id);
      blindGame.correctCount++;
      blindGame.streak++;
      if (blindGame.streak > blindGame.bestStreak) blindGame.bestStreak = blindGame.streak;
      if (ownsCard) blindGame.ownerBonusHits++;
      if (!blindGame.firstCorrectBy) {
        blindGame.firstCorrectBy = "me";
        blindGame.points += 12;
        if (fb) fb.textContent = `${t("blindYouBuzzedFirst")} • ${t("blindNextAutoHint")}`;
      } else {
        blindGame.points += 6;
        if (fb) fb.textContent = `${t("blindYouBuzzedSecond")} • ${t("blindNextAutoHint")}`;
      }
      playCoin();
    } else if (chosenId !== null) {
      blindGame.streak = 0;
      blindGame.points = Math.max(0, blindGame.points - 4);
      playLose();
      if (fb) fb.textContent = `${t("blindBuzzWrong")} (${ans.artist} — ${ans.song})`;
    } else {
      blindGame.streak = 0;
      playLose();
      if (fb) fb.textContent = t("blindTimeoutLog")(ans.artist, ans.song);
      toast(t("blindTimeoutLog")(ans.artist, ans.song));
    }

    if (blindRoom && !blindGame.isBot) {
      blindRoom.sendBuzz?.({ round: blindGame.round, correct: isCorrect, chosenId, elapsedSec });
    }
    updateBlindHud();
    return;
  }

  // SOLO MODE — reveal clip immediately & keep timer running until 0.0s, then auto-start next round!
  if (isCorrect) {
    const pts = elapsedSec <= 4 ? 12 : elapsedSec <= 7 ? 10 : elapsedSec <= 10 ? 8 : 6;
    const ownsCard = state.collection.includes(ans.id);
    blindGame.correctCount++;
    blindGame.points += pts;
    blindGame.streak++;
    if (blindGame.streak > blindGame.bestStreak) blindGame.bestStreak = blindGame.streak;
    if (ownsCard) blindGame.ownerBonusHits++;
    playCoin();
    if (fb) fb.textContent = `${t("blindCorrectLog")(pts, elapsedSec.toFixed(1), ownsCard)} • ${t("blindNextAutoHint")}`;
  } else {
    blindGame.streak = 0;
    playLose();
    const msg = chosenId === null
      ? t("blindTimeoutLog")(ans.artist, ans.song)
      : t("blindWrongLog")(ans.artist, ans.song);
    if (fb) fb.textContent = fromTimeout ? msg : `${msg} • ${t("blindNextAutoHint")}`;
    if (fromTimeout) toast(msg);
  }

  updateBlindHud();
}

function finishBlindBroadcast() {
  const wasOnline = blindGame.online;
  const rivalName = blindGame.rivalName;
  const rivalPts = blindGame.rivalPoints;
  const oppLeft = blindGame.opponentLeft;

  stopBlindStage({ leaveOnline: true });

  let isWin = false;
  let isDraw = false;
  if (wasOnline) {
    isWin = oppLeft || blindGame.points > rivalPts;
    isDraw = !oppLeft && blindGame.points === rivalPts;
  } else {
    isWin = blindGame.correctCount >= 3;
  }

  const baseUc = blindGame.points * 3;
  const ownerMult = 1 + (blindGame.ownerBonusHits * 0.05);
  const streakMult = blindGame.bestStreak >= 5 ? 2.0 : 1.0;
  const onlineWinBonus = (wasOnline && isWin) ? 60 : (wasOnline && isDraw) ? 20 : 0;
  const rewardUc = Math.max(10, Math.round(baseUc * ownerMult * streakMult) + onlineWinBonus);

  state.coins += rewardUc;
  addDailyQuestProgress("blindPlayed", 1);
  if (isWin) {
    state.wins++;
    addDailyQuestProgress("blindWon", 1);
    state.quests.blindWinsTotal = (state.quests.blindWinsTotal || 0) + 1;
    recordNewYearEventWin(1);
    playWin();
  } else if (isDraw) {
    playCoin();
  } else {
    state.losses++;
    playLose();
  }
  saveState();

  const resCard = document.getElementById("blind-results-card");
  if (resCard) {
    let badgeTxt = isWin ? t("blindWinBadge") : t("blindLoseBadge");
    if (wasOnline) {
      badgeTxt = isWin ? t("blindOnlineWinBadge") : isDraw ? t("blindOnlineDrawBadge") : t("blindOnlineLoseBadge");
    }
    document.getElementById("blind-res-badge").textContent = badgeTxt;
    document.getElementById("blind-res-correct").textContent = `${blindGame.correctCount} / ${BLIND_TOTAL_ROUNDS}`;
    document.getElementById("blind-res-pts").textContent = String(blindGame.points);
    document.getElementById("blind-res-streak").textContent = String(blindGame.bestStreak);
    document.getElementById("blind-res-reward").textContent = `+${rewardUc} UC`;

    const rBox = document.getElementById("blind-res-rival-box");
    if (rBox) {
      rBox.style.display = wasOnline ? "block" : "none";
      if (wasOnline) {
        document.getElementById("blind-res-rival-lbl").textContent = rivalName || "Rival";
        document.getElementById("blind-res-rival").textContent = String(rivalPts);
      }
    }
    resCard.style.display = "block";
  }
}

function startBlindOnlineMatchmaking() {
  if (!requireAuthenticated()) return;
  if (blindMmSession || blindGame.searching) return;
  ensureBlindYtApi().catch(() => {});
  stopBlindStage({ leaveOnline: true });
  primeBlindAudioInGesture();

  blindGame.searching = true;
  blindGame.online = true;
  updateBlindOnlineUI();

  const stEl = document.getElementById("blind-online-status");
  const scEl = document.getElementById("blind-online-score");
  const resCard = document.getElementById("blind-results-card");
  if (resCard) resCard.style.display = "none";
  if (stEl) stEl.textContent = t("blindSearching");
  if (scEl) scEl.textContent = "30s";

  const userId = CURRENT_USER?.id || `u_${state.username}_${Math.floor(Math.random() * 1e5)}`;

  blindMmSession = findMatchOrBot({
    userId,
    username: state.username,
    avatarUrl: state.avatarDataUrl || "",
    mode: "blind",
    timeoutMs: MM_TIMEOUT_MS,
    onTick: (sec) => {
      if (stEl) stEl.textContent = t("blindOnlineSearchingTick")(sec);
      if (scEl) scEl.textContent = `${sec}s`;
    },
    onMatched: async ({ roomId, opponentName, peerId, isHost }) => {
      blindMmSession = null;
      if (stEl) stEl.textContent = t("blindWaitingHost");

      let started = false;
      const hostPlaylist = isHost ? buildBlindPlaylist(BLIND_TOTAL_ROUNDS) : null;

      blindRoom = await joinMatchRoom(roomId, {
        peerId,
        username: state.username,
        onRoundSetup: (payload) => {
          if (started || !payload || !Array.isArray(payload.playlist)) return;
          started = true;
          startBlindBroadcast({
            online: true,
            isBot: false,
            isHost: false,
            rivalName: opponentName,
            playlist: payload.playlist
          });
        },
        onBuzz: (payload) => handleRivalBlindBuzz(payload),
        onLeave: () => {
          if (blindGame.active && blindGame.online) {
            blindGame.opponentLeft = true;
            toast(t("draftTechWin"));
            finishBlindBroadcast();
          }
        }
      });

      if (isHost) {
        started = true;
        const sendSetup = () => blindRoom?.sendRoundSetup?.({ playlist: hostPlaylist });
        sendSetup();
        blindGame.hostResendTimers.push(setTimeout(sendSetup, 450));
        blindGame.hostResendTimers.push(setTimeout(sendSetup, 1200));
        startBlindBroadcast({
          online: true,
          isBot: false,
          isHost: true,
          rivalName: opponentName,
          playlist: hostPlaylist
        });
      }
    },
    onBotFallback: () => {
      blindMmSession = null;
      startBlindBroadcast({
        online: true,
        isBot: true,
        isHost: true,
        rivalName: "Stage Bot"
      });
    }
  });
}

function bindBlindStageGame() {
  // Preload YouTube IFrame API early so first click starts unmuted audio immediately
  ensureBlindYtApi().catch(() => {});

  document.getElementById("blind-start-btn")?.addEventListener("click", () => startBlindBroadcast({ online: false }));
  document.getElementById("blind-online-btn")?.addEventListener("click", startBlindOnlineMatchmaking);
  document.getElementById("blind-cancel-btn")?.addEventListener("click", () => {
    stopBlindStage({ leaveOnline: true });
    toast(t("blindCancelBtn"));
  });
  document.getElementById("blind-leave-btn")?.addEventListener("click", () => {
    stopBlindStage({ leaveOnline: true });
    toast(t("blindLeaveBtn"));
  });
  document.getElementById("blind-play-again-btn")?.addEventListener("click", () => startBlindBroadcast({ online: false }));
  document.getElementById("blind-unmute-btn")?.addEventListener("click", unlockBlindPlayerAudio);
  document.getElementById("blind-blur-shield")?.addEventListener("click", () => {
    if (document.getElementById("blind-unmute-btn")?.style.display !== "none") {
      unlockBlindPlayerAudio();
    }
  });

  // Hint 1: 50/50 (60 UC)
  document.getElementById("blind-hint-50")?.addEventListener("click", () => {
    if (!blindGame.active || blindGame.locked || blindGame.hintsUsed.h50) return;
    if (state.coins < 60) return toast(t("notEnoughCoins")("60 UC"));
    state.coins -= 60;
    blindGame.hintsUsed.h50 = true;
    saveState();
    const wrongs = [...document.querySelectorAll("#blind-options-grid .blind-opt-btn")]
      .filter(b => b.dataset.cardId !== blindGame.currentCard.id);
    wrongs.sort(() => Math.random() - 0.5).slice(0, 2).forEach(b => {
      b.classList.add("is-eliminated");
      b.disabled = true;
    });
    setBlindHintsEnabled(true);
    playFlip();
  });

  // Hint 2: Frame Flash (100 UC) — briefly lifts heavy blur for 1.6s
  document.getElementById("blind-hint-flash")?.addEventListener("click", () => {
    if (!blindGame.active || blindGame.locked || blindGame.hintsUsed.flash) return;
    if (state.coins < 100) return toast(t("notEnoughCoins")("100 UC"));
    state.coins -= 100;
    blindGame.hintsUsed.flash = true;
    saveState();
    const screen = document.getElementById("blind-monitor-screen");
    if (screen && screen.classList.contains("is-blurred")) {
      screen.classList.add("is-flash");
      blindGame.flashTimeout = setTimeout(() => {
        if (blindGame.active && !blindGame.myAnsweredRound) {
          screen.classList.remove("is-flash");
        }
      }, 1600);
    }
    setBlindHintsEnabled(true);
    playFlip();
  });

  // PC Keyboard Controls 1, 2, 3, 4 for Blind Stage options (v3.3)
  document.addEventListener("keydown", (e) => {
    const tag = (e.target?.tagName || "").toUpperCase();
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (!document.getElementById("sec-battle")?.classList.contains("active")) return;
    if (document.getElementById("mode-blind")?.style.display === "none") return;
    if (!blindGame.active || blindGame.locked || blindGame.myAnsweredRound) return;

    const keyMap = { "1": 0, "2": 1, "3": 2, "4": 3, "Digit1": 0, "Digit2": 1, "Digit3": 2, "Digit4": 3, "Numpad1": 0, "Numpad2": 1, "Numpad3": 2, "Numpad4": 3 };
    const idx = keyMap[e.code] ?? keyMap[e.key];
    if (idx === undefined) return;
    const btns = document.querySelectorAll("#blind-options-grid .blind-opt-btn");
    const targetBtn = btns[idx];
    if (targetBtn && !targetBtn.disabled && targetBtn.dataset.cardId) {
      e.preventDefault();
      answerBlindRound(targetBtn.dataset.cardId);
    }
  });

  // Hint 3: Season & Status (40 UC)
  document.getElementById("blind-hint-info")?.addEventListener("click", () => {
    if (!blindGame.active || blindGame.locked || blindGame.hintsUsed.info) return;
    if (state.coins < 40) return toast(t("notEnoughCoins")("40 UC"));
    state.coins -= 40;
    blindGame.hintsUsed.info = true;
    saveState();
    const c = blindGame.currentCard;
    const chip = document.getElementById("blind-info-chip");
    if (chip && c) {
      chip.textContent = `${c.isNationalFinal ? "NF • " : ""}${c.country} • S${c.season} • ${c.status}`;
      chip.style.display = "inline-block";
    }
    setBlindHintsEnabled(true);
    playFlip();
  });
}

// ============================================================
// GAME 3: STAGE DRAFT («ДРАФТ ФИНАЛА» — SOLO + ONLINE 1v1 + -50% PACK UPGRADE)
// ============================================================
const DRAFT_UPGRADE_ROLLS = [
  { id: "super_rare", weight: 40 },
  { id: "epic",       weight: 32 },
  { id: "mythic",     weight: 20 },
  { id: "legendary",  weight: 8 }
];

let draftState = null;
let draftMmSession = null;
let draftRoom = null;
let draftSearching = false;
let draftHostTimers = [];

function updateDraftOnlineUI() {
  const soloBtn = document.getElementById("draft-start-btn");
  const onlineBtn = document.getElementById("draft-online-btn");
  const cancelBtn = document.getElementById("draft-cancel-btn");
  const leaveBtn = document.getElementById("draft-leave-btn");
  const bar = document.getElementById("draft-online-bar");
  const scoreEl = document.getElementById("draft-online-score");

  const inOnline = Boolean(draftState && draftState.online && draftState.phase !== "reward");
  if (soloBtn) soloBtn.disabled = draftSearching || inOnline;
  if (onlineBtn) {
    onlineBtn.disabled = draftSearching || inOnline;
    onlineBtn.style.display = inOnline ? "none" : "inline-flex";
  }
  if (cancelBtn) cancelBtn.style.display = draftSearching ? "inline-flex" : "none";
  if (leaveBtn) leaveBtn.style.display = inOnline ? "inline-flex" : "none";
  if (bar) bar.style.display = (draftSearching || inOnline) ? "flex" : "none";
  if (scoreEl && inOnline) {
    scoreEl.textContent = t("draftOnlineScoreFmt")(draftState.playerPts, draftState.aiPts, draftState.rivalName || "Rival");
  }
}

function stopDraftOnline({ leaveOnline = false } = {}) {
  draftHostTimers.forEach(id => clearTimeout(id));
  draftHostTimers = [];
  if (leaveOnline && draftMmSession) {
    draftMmSession.cancel?.().catch(() => {});
    draftMmSession = null;
  }
  if (leaveOnline && draftRoom) {
    if (draftState?.online && !draftState.isBot && draftState.phase !== "reward") {
      draftRoom.sendLeave?.({ username: state.username });
    }
    draftRoom.leave?.().catch(() => {});
    draftRoom = null;
  }
  if (leaveOnline) {
    draftSearching = false;
    if (draftState?.online && draftState.phase !== "reward") {
      draftState = null;
      renderStageDraft();
    }
  }
  updateDraftOnlineUI();
}

function rollDraftUpgradePack() {
  const r = Math.random() * 100;
  let acc = 0;
  let pickedId = "epic";
  for (const item of DRAFT_UPGRADE_ROLLS) {
    acc += item.weight;
    if (r <= acc) { pickedId = item.id; break; }
  }
  const pack = PACKS.find(p => p.id === pickedId) || PACKS.find(p => p.id === "epic");
  const upgradeCost = Math.round(pack.price * 0.5); // Exact -50% of shop price!
  return { pack, upgradeCost };
}

function getDraftSquadPool() {
  state.squad = normalizeSquadArray(state.squad);
  const seen = new Set();
  return state.squad
    .filter(id => id && !seen.has(id) && (seen.add(id), true))
    .map(id => getEffectiveCard(CARD_MAP.get(id)))
    .filter(Boolean);
}

function rollThreeDraftChoices(usedSet, squadPool = null) {
  const basePool = Array.isArray(squadPool) && squadPool.length ? squadPool : getDraftSquadPool();
  // Filter out cards already picked into the 5-card draft hand
  const unpicked = basePool.filter(c => !usedSet.has(c.id));
  const shuffled = [...unpicked].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, Math.min(3, shuffled.length));
}

function generateDraftCategories() {
  const cats = ["mel", "lyr", "ins"];
  return Array.from({ length: 5 }, (_, i) => (i === 4 ? "ovr" : cats[Math.floor(Math.random() * cats.length)]));
}

function startNewStageDraft({ online = false, isBot = true, rivalName = "Rival", roundCategories = null } = {}) {
  if (!requireAuthenticated()) return;
  const squadPool = getDraftSquadPool();
  if (squadPool.length < 5) {
    if (online) stopDraftOnline({ leaveOnline: true });
    return toast(t("draftNeedSquad5"));
  }
  if (!online) stopDraftOnline({ leaveOnline: true });

  // Track already-picked cards in usedPoolIds (if squad has 15 cards, every pick shows 3 fresh squad cards!)
  const usedSet = new Set();
  const choices = rollThreeDraftChoices(usedSet, squadPool);
  if (squadPool.length >= 15) {
    choices.forEach(c => usedSet.add(c.id));
  }

  draftState = {
    online,
    isBot,
    rivalName,
    phase: "pick", // "pick" | "waiting_rival" | "match" | "reward"
    squadPool,
    pickedCards: [],
    usedPoolIds: usedSet,
    currentChoices: choices,
    aiCards: [],
    mySquadReady: false,
    rivalSquadReady: !online || isBot,
    pendingRivalPlays: {}, // round -> card
    myRoundCard: null,
    rivalRoundCard: null,
    opponentLeft: false,
    round: 0,
    playerPts: 0,
    aiPts: 0,
    usedHandIdx: new Set(),
    roundCategories: Array.isArray(roundCategories) && roundCategories.length === 5 ? roundCategories : generateDraftCategories(),
    history: [],
    reveal: false,
    curP: null,
    curA: null,
    rewardClaimed: false,
    upgradeOffer: null
  };

  renderStageDraft();
  updateDraftOnlineUI();
}

function enterDraftMatchPhase() {
  if (!draftState) return;
  if (!draftState.online || draftState.isBot) {
    const avgOvr = draftState.pickedCards.reduce((s, c) => s + c.ovr, 0) / 5;
    const candidates = ALL_CARDS.filter(c => Math.abs(c.ovr - avgOvr) <= 10);
    const src = candidates.length >= 5 ? candidates : ALL_CARDS;
    draftState.aiCards = [...src].sort(() => Math.random() - 0.5).slice(0, 5);
  }
  draftState.phase = "match";
  const logEl = document.getElementById("draft-log");
  if (logEl) logEl.textContent = t("battleSelectPrompt");
  const stEl = document.getElementById("draft-online-status");
  if (stEl && draftState.online) {
    stEl.textContent = `${t("tabDraft")} • vs ${draftState.rivalName}`;
  }
  renderStageDraft();
  updateDraftOnlineUI();
}

function pickDraftCard(card) {
  if (!draftState || draftState.phase !== "pick") return;
  playFlip();
  draftState.pickedCards.push(card);

  if (draftState.pickedCards.length >= 5) {
    draftState.mySquadReady = true;
    if (draftState.online && !draftState.isBot) {
      draftRoom?.sendDraftReady?.({ count: 5 });
      if (draftState.rivalSquadReady) {
        enterDraftMatchPhase();
      } else {
        draftState.phase = "waiting_rival";
        const stEl = document.getElementById("draft-online-status");
        if (stEl) stEl.textContent = t("draftWaitingRivalSquad");
        renderStageDraft();
      }
      return;
    }
    enterDraftMatchPhase();
    return;
  }

  draftState.usedPoolIds.add(card.id);
  const nextChoices = rollThreeDraftChoices(draftState.usedPoolIds, draftState.squadPool);
  if ((draftState.squadPool?.length || 0) >= 15) {
    nextChoices.forEach(c => draftState.usedPoolIds.add(c.id));
  }
  draftState.currentChoices = nextChoices;
  renderStageDraft();
}

function resolveDraftRoundDuel(pCard, aCard) {
  if (!draftState || draftState.phase !== "match") return;
  const catKey = draftState.roundCategories[draftState.round];
  draftState.curP = pCard;
  draftState.curA = aCard;
  draftState.reveal = true;
  playFlip();

  const pVal = pCard[catKey];
  const aVal = aCard[catKey];
  const diffVal = Math.abs(pVal - aVal);
  const log = document.getElementById("draft-log");

  let pPts = 5, aPts = 5, res = "draw";
  if (pVal > aVal) {
    res = "win";
    pPts = diffVal >= 8 ? 12 : diffVal >= 4 ? 10 : 8;
    aPts = diffVal >= 8 ? 2 : diffVal >= 4 ? 4 : 6;
    playWin();
    log.textContent = t("roundWinLog")(pPts, STAT_META[catKey].short, pVal, aVal, aCard.country);
  } else if (pVal < aVal) {
    res = "lose";
    aPts = diffVal >= 8 ? 12 : diffVal >= 4 ? 10 : 8;
    pPts = diffVal >= 8 ? 2 : diffVal >= 4 ? 4 : 6;
    playLose();
    log.textContent = t("roundLoseLog")(aPts, STAT_META[catKey].short, pVal, aVal);
  } else {
    log.textContent = t("roundDrawLog")(STAT_META[catKey].short, pVal);
  }

  draftState.playerPts += pPts;
  draftState.aiPts += aPts;
  draftState.history.push({ cat: catKey, pPts, aPts, res });
  renderStageDraft();
  updateDraftOnlineUI();

  setTimeout(() => {
    if (!draftState || draftState.phase !== "match") return;
    draftState.reveal = false;
    draftState.myRoundCard = null;
    draftState.rivalRoundCard = null;
    draftState.round++;
    if (draftState.round >= 5) {
      finishStageDraftMatch();
    } else {
      draftState.curP = null;
      draftState.curA = null;
      renderStageDraft();
    }
  }, 1350);
}

function playDraftRoundCard(handIdx) {
  if (!draftState || draftState.phase !== "match" || draftState.reveal || draftState.myRoundCard || draftState.usedHandIdx.has(handIdx)) return;

  const pCard = draftState.pickedCards[handIdx];
  draftState.usedHandIdx.add(handIdx);
  draftState.myRoundCard = pCard;
  draftState.curP = pCard;

  if (draftState.online && !draftState.isBot) {
    draftRoom?.sendDraftPlay?.({ round: draftState.round, cardId: pCard.id });
    const queuedRival = draftState.pendingRivalPlays[draftState.round];
    if (queuedRival) {
      delete draftState.pendingRivalPlays[draftState.round];
      resolveDraftRoundDuel(pCard, queuedRival);
    } else {
      const log = document.getElementById("draft-log");
      if (log) log.textContent = t("draftWaitingRivalCard");
      renderStageDraft();
    }
    return;
  }

  const aCard = draftState.aiCards[draftState.round];
  resolveDraftRoundDuel(pCard, aCard);
}

function finishStageDraftMatch() {
  if (!draftState) return;
  draftState.phase = "reward";
  const won = draftState.opponentLeft || draftState.playerPts > draftState.aiPts;
  const draw = !draftState.opponentLeft && draftState.playerPts === draftState.aiPts;

  if (draftRoom) {
    draftRoom.leave?.().catch(() => {});
    draftRoom = null;
  }

  addDailyQuestProgress("draftPlayed", 1);
  if (won) {
    state.wins++;
    addDailyQuestProgress("draftWon", 1);
    state.quests.draftWinsTotal = (state.quests.draftWinsTotal || 0) + 1;
    recordNewYearEventWin(1);
    draftState.upgradeOffer = rollDraftUpgradePack();
    saveState();
    playWin();
  } else {
    const consolation = draw ? 35 : 15;
    if (!draw) state.losses++;
    state.coins += consolation;
    saveState();
    playLose();
  }
  renderStageDraft();
  updateDraftOnlineUI();
}

function startStageDraftOnlineMatchmaking() {
  if (!requireAuthenticated()) return;
  if (getDraftSquadPool().length < 5) return toast(t("draftNeedSquad5"));
  if (draftMmSession || draftSearching) return;
  stopDraftOnline({ leaveOnline: true });

  draftSearching = true;
  draftState = null;
  renderStageDraft();
  updateDraftOnlineUI();

  const stEl = document.getElementById("draft-online-status");
  const scEl = document.getElementById("draft-online-score");
  if (stEl) stEl.textContent = t("draftOnlineSearchingTick")(30);
  if (scEl) scEl.textContent = "30s";

  const userId = CURRENT_USER?.id || `u_${state.username}_${Math.floor(Math.random() * 1e5)}`;

  draftMmSession = findMatchOrBot({
    userId,
    username: state.username,
    avatarUrl: state.avatarDataUrl || "",
    mode: "draft",
    timeoutMs: MM_TIMEOUT_MS,
    onTick: (sec) => {
      if (stEl) stEl.textContent = t("draftOnlineSearchingTick")(sec);
      if (scEl) scEl.textContent = `${sec}s`;
    },
    onMatched: async ({ roomId, opponentName, peerId, isHost }) => {
      draftMmSession = null;
      draftSearching = false;
      const hostCats = isHost ? generateDraftCategories() : null;
      let started = false;

      draftRoom = await joinMatchRoom(roomId, {
        peerId,
        username: state.username,
        onRoundSetup: (payload) => {
          if (started || !payload || !Array.isArray(payload.categories)) return;
          started = true;
          startNewStageDraft({ online: true, isBot: false, rivalName: opponentName, roundCategories: payload.categories });
        },
        onDraftReady: () => {
          if (!draftState) return;
          draftState.rivalSquadReady = true;
          const s = document.getElementById("draft-online-status");
          if (s && draftState.phase === "pick") s.textContent = `${t("draftRivalReadyNote")} (${opponentName})`;
          if (draftState.phase === "waiting_rival" && draftState.mySquadReady) {
            enterDraftMatchPhase();
          }
        },
        onDraftPlay: (payload) => {
          if (!draftState || !payload || !payload.cardId) return;
          const rivalCard = CARD_MAP.get(payload.cardId);
          if (!rivalCard) return;
          if (payload.round === draftState.round && draftState.myRoundCard && !draftState.reveal) {
            resolveDraftRoundDuel(draftState.myRoundCard, rivalCard);
          } else {
            draftState.pendingRivalPlays[payload.round] = rivalCard;
          }
        },
        onLeave: () => {
          if (draftState && draftState.online && draftState.phase !== "reward") {
            draftState.opponentLeft = true;
            toast(t("draftTechWin"));
            finishStageDraftMatch();
          }
        }
      });

      if (isHost) {
        started = true;
        const sendCats = () => draftRoom?.sendRoundSetup?.({ categories: hostCats });
        sendCats();
        draftHostTimers.push(setTimeout(sendCats, 450));
        draftHostTimers.push(setTimeout(sendCats, 1200));
        startNewStageDraft({ online: true, isBot: false, rivalName: opponentName, roundCategories: hostCats });
      }
    },
    onBotFallback: () => {
      draftMmSession = null;
      draftSearching = false;
      startNewStageDraft({ online: true, isBot: true, rivalName: "Stage Bot" });
    }
  });
}

function renderStageDraft() {
  const pickEl = document.getElementById("draft-pick-phase");
  const matchEl = document.getElementById("draft-match-phase");
  const rewardEl = document.getElementById("draft-reward-phase");
  if (!pickEl || !matchEl || !rewardEl) return;

  if (!draftState) {
    pickEl.style.display = "none";
    matchEl.style.display = "none";
    rewardEl.style.display = "none";
    return;
  }

  pickEl.style.display = (draftState.phase === "pick" || draftState.phase === "waiting_rival") ? "block" : "none";
  matchEl.style.display = draftState.phase === "match" ? "block" : "none";
  rewardEl.style.display = draftState.phase === "reward" ? "block" : "none";

  if (draftState.phase === "pick" || draftState.phase === "waiting_rival") {
    const stepLbl = document.getElementById("draft-step-label");
    if (stepLbl) {
      stepLbl.textContent = draftState.phase === "waiting_rival"
        ? t("draftWaitingRivalSquad")
        : t("draftPickStepFmt")(draftState.pickedCards.length + 1);
    }

    const row = document.getElementById("draft-choices-row");
    row.innerHTML = "";
    if (draftState.phase === "pick") {
      draftState.currentChoices.forEach(card => {
        const col = document.createElement("div");
        col.className = "draft-pick-col";
        col.appendChild(createCardElement(card, { applyUpgrade: false, onClick: () => pickDraftCard(card) }));
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "btn btn-sm btn-primary";
        btn.style.width = "100%";
        btn.textContent = t("pickCard");
        btn.addEventListener("click", () => pickDraftCard(card));
        col.appendChild(btn);
        row.appendChild(col);
      });
    } else {
      row.innerHTML = `<p style="color:var(--accent-2);font-weight:700;padding:18px">${escapeHtml(t("draftWaitingRivalSquad"))}</p>`;
    }

    const strip = document.getElementById("draft-lineup-strip");
    strip.innerHTML = "";
    for (let i = 0; i < 5; i++) {
      const c = draftState.pickedCards[i];
      const cell = document.createElement("div");
      if (c) {
        cell.className = `home-squad-mini rarity-${c.rarity}`;
        cell.innerHTML = `
          <div class="home-squad-mini-ovr">${c.ovr}</div>
          <img class="home-squad-mini-flag" src="${getFlagUrl(c.code)}" onerror="window.__ubFlagFallback(this,'${c.code}')" alt="${escapeHtml(c.country)}" />
          <div class="home-squad-mini-name">${escapeHtml(c.artist)}</div>
        `;
      } else {
        cell.className = "home-squad-mini is-empty";
        cell.textContent = String(i + 1);
      }
      strip.appendChild(cell);
    }
    const avg = draftState.pickedCards.length
      ? Math.round(draftState.pickedCards.reduce((s, c) => s + c.ovr, 0) / draftState.pickedCards.length)
      : 0;
    const ovrEl = document.getElementById("draft-lineup-ovr");
    if (ovrEl) ovrEl.textContent = `OVR ${avg}`;
    return;
  }

  if (draftState.phase === "match") {
    const totalPts = Math.max(1, draftState.playerPts + draftState.aiPts);
    const pPct = draftState.playerPts + draftState.aiPts === 0 ? 50 : Math.round((draftState.playerPts / totalPts) * 100);
    document.getElementById("draft-bar-player").style.width = `${pPct}%`;
    document.getElementById("draft-bar-ai").style.width = `${100 - pPct}%`;
    document.getElementById("draft-round-label").textContent = t("battleRoundLabel")(Math.min(5, draftState.round + 1), t("tabDraft"));
    document.getElementById("draft-score-label").textContent = t("draftOnlineScoreFmt")(draftState.playerPts, draftState.aiPts, draftState.rivalName || "Rival");

    const catKey = draftState.roundCategories[Math.min(draftState.round, 4)];
    document.getElementById("draft-cat-banner").textContent = t("battleCatBanner")(STAT_META[catKey].label);

    const pSlot = document.getElementById("draft-player-slot");
    const aSlot = document.getElementById("draft-ai-slot");
    pSlot.innerHTML = "";
    aSlot.innerHTML = "";
    if (draftState.curP) pSlot.appendChild(createCardElement(draftState.curP, { applyUpgrade: false, onClick: () => {} }));
    else pSlot.innerHTML = `<div class="empty-slot" style="cursor:default"><span>${escapeHtml(t("pickCard"))}</span></div>`;

    if (draftState.reveal && draftState.curA) aSlot.appendChild(createCardElement(draftState.curA, { applyUpgrade: false, onClick: () => {} }));
    else aSlot.innerHTML = `<div class="empty-slot" style="cursor:default"><span>?</span><span>${escapeHtml(t("hiddenEntry"))}</span></div>`;

    const histEl = document.getElementById("draft-history");
    histEl.innerHTML = draftState.history.map((h, i) => `<span class="round-chip">R${i + 1} (${STAT_META[h.cat].short}): ${h.pPts}:${h.aPts}</span>`).join("");

    const handEl = document.getElementById("draft-hand");
    handEl.innerHTML = "";
    draftState.pickedCards.forEach((card, idx) => {
      const used = draftState.usedHandIdx.has(idx);
      const mini = document.createElement("div");
      mini.className = `mini-hand-card rarity-${card.rarity} ${used ? "used" : ""}`;
      mini.innerHTML = `
        <div class="mini-hand-top">
          <span class="mini-hand-ovr">${card.ovr}</span>
          <img class="card-flag" src="${getFlagUrl(card.code)}" onerror="window.__ubFlagFallback(this,'${card.code}')" alt="${escapeHtml(card.country)}" style="width:27px;height:18px" />
        </div>
        <div class="mini-hand-name" title="${escapeHtml(card.artist)}">${escapeHtml(card.artist)}</div>
        <div style="font-size:0.68rem;opacity:0.84;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(card.song)}</div>
        <div class="mini-hand-stats"><span>M:${card.mel}</span><span>L:${card.lyr}</span><span>S:${card.ins}</span></div>
      `;
      if (!used && !draftState.reveal && !draftState.myRoundCard) {
        mini.addEventListener("click", () => playDraftRoundCard(idx));
      }
      handEl.appendChild(mini);
    });
    return;
  }

  if (draftState.phase === "reward") {
    const won = draftState.opponentLeft || draftState.playerPts > draftState.aiPts;
    const draw = !draftState.opponentLeft && draftState.playerPts === draftState.aiPts;
    const choicesBox = document.getElementById("draft-reward-choices");
    const consBox = document.getElementById("draft-consolation-box");
    const badge = document.getElementById("draft-res-badge");
    const head = document.getElementById("draft-reward-heading");
    const sub = document.getElementById("draft-reward-sub");

    if (won && draftState.upgradeOffer) {
      const { pack, upgradeCost } = draftState.upgradeOffer;
      const packName = t(pack.i18nKey) || pack.name;
      badge.textContent = t("draftWinBadge");
      head.textContent = t("draftRewardTitle");
      sub.textContent = draftState.opponentLeft
        ? t("draftTechWin")
        : t("draftOnlineScoreFmt")(draftState.playerPts, draftState.aiPts, draftState.rivalName || "Rival");
      choicesBox.style.display = "grid";
      consBox.style.display = "none";

      const prevWrap = document.getElementById("draft-upgrade-pack-preview");
      if (prevWrap) prevWrap.className = `pack-box pack-${pack.id} draft-mini-pack-wrap`;
      document.getElementById("draft-upgrade-foil-tier").textContent = packName;
      document.getElementById("draft-upgrade-foil-bar").textContent = `-50% • ${upgradeCost} UC`;
      document.getElementById("draft-upgrade-title").textContent = packName;
      document.getElementById("draft-upgrade-desc").textContent = t("draftUpgradeSubFmt")(packName, pack.price, upgradeCost);

      const rareBtn = document.getElementById("draft-claim-rare-btn");
      const upBtn = document.getElementById("draft-upgrade-btn");
      rareBtn.disabled = draftState.rewardClaimed;
      upBtn.disabled = draftState.rewardClaimed;
      upBtn.textContent = t("draftUpgradeBtnFmt")(packName, upgradeCost);
    } else {
      const consolation = draw ? 35 : 15;
      badge.textContent = draw ? "DRAW" : "DEFEAT";
      head.textContent = t("draftOnlineScoreFmt")(draftState.playerPts, draftState.aiPts, draftState.rivalName || "Rival");
      sub.textContent = "";
      choicesBox.style.display = "none";
      consBox.style.display = "block";
      document.getElementById("draft-consolation-txt").textContent = draw
        ? t("matchDrawLog")(draftState.playerPts, draftState.aiPts, consolation)
        : t("matchLoseLog")(draftState.playerPts, draftState.aiPts, consolation);
    }
  }
}

function bindStageDraftGame() {
  document.getElementById("draft-start-btn")?.addEventListener("click", () => startNewStageDraft({ online: false }));
  document.getElementById("draft-online-btn")?.addEventListener("click", startStageDraftOnlineMatchmaking);
  document.getElementById("draft-cancel-btn")?.addEventListener("click", () => {
    stopDraftOnline({ leaveOnline: true });
    toast(t("draftCancelBtn"));
  });
  document.getElementById("draft-leave-btn")?.addEventListener("click", () => {
    stopDraftOnline({ leaveOnline: true });
    toast(t("draftLeaveBtn"));
  });
  document.getElementById("draft-play-again-btn")?.addEventListener("click", () => startNewStageDraft({ online: false }));

  document.getElementById("draft-claim-rare-btn")?.addEventListener("click", () => {
    if (!draftState || draftState.rewardClaimed) return;
    draftState.rewardClaimed = true;
    if (!Array.isArray(state.packInventory)) state.packInventory = [];
    state.packInventory.push("rare");
    saveState();
    playCoin();
    renderStageDraft();
    toast(t("draftClaimedRareToast")());
  });

  document.getElementById("draft-upgrade-btn")?.addEventListener("click", () => {
    if (!draftState || draftState.rewardClaimed || !draftState.upgradeOffer) return;
    const { pack, upgradeCost } = draftState.upgradeOffer;
    if (state.coins < upgradeCost) {
      return toast(t("notEnoughCoins")(`${upgradeCost} UC`));
    }
    state.coins -= upgradeCost;
    draftState.rewardClaimed = true;
    if (!Array.isArray(state.packInventory)) state.packInventory = [];
    state.packInventory.push(pack.id);
    saveState();
    playGoldWalkout();
    renderStageDraft();
    toast(t("draftUpgradedToast")(t(pack.i18nKey) || pack.name, upgradeCost));
  });
}

// ============================================================
// GAME 4: ROCKET MULTIPLIER — TELEMETRY REDESIGN + ADMIN ODDS
// (NOTE: Rocket wins NEVER count toward the New Year Global Event!)
// ============================================================
const ROCKET_CFG_LOCAL_KEY = "ub_rocket_cfg_v31";
const DEFAULT_ROCKET_CFG = {
  instantCrashPct: 6,   // % chance of immediate crash (<1.10x)
  returnFactor: 0.96,   // formula: returnFactor / (1 - r)
  maxMult: 25,          // maximum crash cap
  speedMult: 1.0        // flight speed multiplier
};

let rocketConfig = { ...DEFAULT_ROCKET_CFG };
let rocket = { flying: false, mult: 1, crashAt: 2, bet: 0, cur: "uc", raf: null, history: [1.42, 2.85, 1.12, 5.40, 1.88] };

function normalizeRocketConfig(raw) {
  const c = raw || {};
  return {
    instantCrashPct: Math.max(0, Math.min(50, Number(c.instantCrashPct ?? DEFAULT_ROCKET_CFG.instantCrashPct))),
    returnFactor: Math.max(0.5, Math.min(1.2, Number(c.returnFactor ?? DEFAULT_ROCKET_CFG.returnFactor))),
    maxMult: Math.max(2, Math.min(100, Number(c.maxMult ?? DEFAULT_ROCKET_CFG.maxMult))),
    speedMult: Math.max(0.4, Math.min(2.5, Number(c.speedMult ?? DEFAULT_ROCKET_CFG.speedMult)))
  };
}

function applyRocketConfig(cfg, { persistLocal = true } = {}) {
  rocketConfig = normalizeRocketConfig(cfg);
  if (persistLocal) {
    try { localStorage.setItem(ROCKET_CFG_LOCAL_KEY, JSON.stringify(rocketConfig)); } catch {}
  }
  const tag = document.getElementById("rocket-odds-tag");
  if (tag) {
    const effRtp = Math.round((1 - rocketConfig.instantCrashPct / 100) * rocketConfig.returnFactor * 100);
    tag.textContent = `RTP ~${Math.min(99, effRtp)}% • MAX ${rocketConfig.maxMult}×`;
  }
  syncAdminRocketOddsUI();
}

function syncAdminRocketOddsUI() {
  const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = String(v); };
  setVal("adm-rk-instant", rocketConfig.instantCrashPct);
  setVal("adm-rk-return", rocketConfig.returnFactor.toFixed(2));
  setVal("adm-rk-max", rocketConfig.maxMult);
  setVal("adm-rk-speed", rocketConfig.speedMult.toFixed(1));
  renderAdminRocketOddsPreview();
}

function renderAdminRocketOddsPreview() {
  const box = document.getElementById("adm-rocket-preview-pills");
  if (!box) return;
  const inst = Math.max(0, Math.min(50, parseFloat(document.getElementById("adm-rk-instant")?.value) || 0)) / 100;
  const ret = Math.max(0.5, Math.min(1.2, parseFloat(document.getElementById("adm-rk-return")?.value) || 0.96));
  const maxM = Math.max(2, Math.min(100, parseFloat(document.getElementById("adm-rk-max")?.value) || 25));

  const probReach = (x) => {
    if (x > maxM) return 0;
    return Math.max(0, Math.min(100, Math.round((1 - inst) * Math.min(1, ret / x) * 100)));
  };
  box.innerHTML = `
    <span class="econ-stat-chip">≥1.5×: <strong>${probReach(1.5)}%</strong></span>
    <span class="econ-stat-chip is-uc">≥2.0×: <strong>${probReach(2.0)}%</strong></span>
    <span class="econ-stat-chip is-ud">≥5.0×: <strong>${probReach(5.0)}%</strong></span>
    <span class="econ-stat-chip">≥10×: <strong>${probReach(10.0)}%</strong></span>
  `;
}

function rollCrashPoint() {
  const instProb = rocketConfig.instantCrashPct / 100;
  if (Math.random() < instProb) return Number((1.01 + Math.random() * 0.08).toFixed(2));
  const r = Math.random();
  const raw = rocketConfig.returnFactor / Math.max(0.001, 1 - r);
  return Math.max(1.10, Math.min(rocketConfig.maxMult, Number(raw.toFixed(2))));
}

function drawRocketCanvas(progress, mode = "idle") {
  const canvas = document.getElementById("rocket-canvas");
  if (!canvas) return null;
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  if (canvas.width !== Math.round(rect.width) || canvas.height !== Math.round(rect.height)) {
    canvas.width = Math.round(rect.width);
    canvas.height = Math.round(rect.height);
  }
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const padL = 44;
  const padR = 24;
  const padT = 26;
  const padB = 28;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  // Clean technical telemetry grid & horizontal multiplier marks
  ctx.strokeStyle = "rgba(255, 255, 255, 0.07)";
  ctx.lineWidth = 1;
  ctx.font = "600 10px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillStyle = "rgba(255, 255, 255, 0.36)";
  const yTicks = [1, 2, 3, 4];
  yTicks.forEach((step, idx) => {
    const gy = padT + (plotH * idx) / 4;
    ctx.beginPath(); ctx.moveTo(padL, gy); ctx.lineTo(w - padR, gy); ctx.stroke();
    const labelMult = (1 + (4 - idx) * 1.0).toFixed(1) + "×";
    ctx.fillText(labelMult, 6, gy + 3);
  });

  // Baseline axes
  ctx.strokeStyle = "rgba(255, 255, 255, 0.2)";
  ctx.beginPath();
  ctx.moveTo(padL, padT);
  ctx.lineTo(padL, h - padB);
  ctx.lineTo(w - padR, h - padB);
  ctx.stroke();

  if (progress <= 0) return { x: padL, y: h - padB };

  const endX = padL + progress * plotW;
  const endY = (h - padB) - Math.pow(progress, 1.32) * plotH;

  const accentHex = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#ff4d2e";
  const strokeColor = mode === "crashed" ? "#ef4444" : mode === "cashed" ? "#22c55e" : accentHex;
  const fillAlpha = mode === "crashed" ? "rgba(239, 68, 68, 0.14)" : mode === "cashed" ? "rgba(34, 197, 94, 0.14)" : "rgba(255, 255, 255, 0.08)";

  // Flat architectural area fill (zero neon glow)
  ctx.beginPath();
  ctx.moveTo(padL, h - padB);
  ctx.quadraticCurveTo(padL + (endX - padL) * 0.58, h - padB, endX, endY);
  ctx.lineTo(endX, h - padB);
  ctx.closePath();
  ctx.fillStyle = fillAlpha;
  ctx.fill();

  // Sharp crisp trajectory vector
  ctx.beginPath();
  ctx.moveTo(padL, h - padB);
  ctx.quadraticCurveTo(padL + (endX - padL) * 0.58, h - padB, endX, endY);
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // Crosshair dashed guides to active tip
  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.18)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padL, endY);
  ctx.lineTo(endX, endY);
  ctx.lineTo(endX, h - padB);
  ctx.stroke();
  ctx.restore();

  // Solid telemetry tip dot
  ctx.fillStyle = strokeColor;
  ctx.beginPath();
  ctx.arc(endX, endY, 4.5, 0, Math.PI * 2);
  ctx.fill();

  return { x: endX, y: endY };
}

function bindRocketGame() {
  const actionBtn = document.getElementById("rocket-action-btn");
  if (!actionBtn) return;

  // Load local + cloud Rocket config
  try {
    const raw = localStorage.getItem(ROCKET_CFG_LOCAL_KEY);
    if (raw) applyRocketConfig(JSON.parse(raw), { persistLocal: false });
    else applyRocketConfig(DEFAULT_ROCKET_CFG, { persistLocal: false });
  } catch {
    applyRocketConfig(DEFAULT_ROCKET_CFG, { persistLocal: false });
  }

  if (isSupabaseConfigured()) {
    fetchRocketConfigCloud().then(cfg => {
      if (cfg) applyRocketConfig(cfg);
    }).catch(() => {});
    subscribeToRocketConfig((cfg) => {
      if (cfg) applyRocketConfig(cfg);
    }).catch(() => {});
  }

  // Admin Rocket Odds bindings
  ["adm-rk-instant", "adm-rk-return", "adm-rk-max", "adm-rk-speed"].forEach(id => {
    document.getElementById(id)?.addEventListener("input", renderAdminRocketOddsPreview);
  });

  document.getElementById("adm-rk-save-btn")?.addEventListener("click", async () => {
    if (!isAdminUser()) return toast(t("adminOnlyApi"));
    const nextCfg = normalizeRocketConfig({
      instantCrashPct: parseFloat(document.getElementById("adm-rk-instant")?.value),
      returnFactor: parseFloat(document.getElementById("adm-rk-return")?.value),
      maxMult: parseFloat(document.getElementById("adm-rk-max")?.value),
      speedMult: parseFloat(document.getElementById("adm-rk-speed")?.value)
    });
    applyRocketConfig(nextCfg);
    if (isSupabaseConfigured() && CURRENT_USER) {
      try {
        await saveRocketConfigCloud(nextCfg);
      } catch (err) {
        toast(`Saved locally (cloud error: ${err.message || err})`);
        return;
      }
    }
    playCoin();
    toast(t("admRocketSavedToast"));
  });

  document.getElementById("adm-rk-reset-btn")?.addEventListener("click", async () => {
    if (!isAdminUser()) return toast(t("adminOnlyApi"));
    applyRocketConfig({ ...DEFAULT_ROCKET_CFG });
    if (isSupabaseConfigured() && CURRENT_USER) {
      try { await saveRocketConfigCloud({ ...DEFAULT_ROCKET_CFG }); } catch {}
    }
    toast(t("admRocketSavedToast"));
  });

  // Segmented currency selector
  document.querySelectorAll("[data-rocket-cur]").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-rocket-cur]").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      const sel = document.getElementById("rocket-currency");
      if (sel) sel.value = btn.dataset.rocketCur;
    });
  });

  renderRocketHistory();
  setTimeout(() => drawRocketCanvas(0, "idle"), 80);

  document.querySelectorAll("[data-quick-bet]").forEach(b => {
    b.addEventListener("click", () => {
      document.getElementById("rocket-bet").value = b.dataset.quickBet;
    });
  });

  document.getElementById("rocket-half-btn")?.addEventListener("click", () => {
    const inp = document.getElementById("rocket-bet");
    inp.value = Math.max(1, Math.floor((parseInt(inp.value, 10) || 10) / 2));
  });
  document.getElementById("rocket-double-btn")?.addEventListener("click", () => {
    const inp = document.getElementById("rocket-bet");
    inp.value = Math.max(1, (parseInt(inp.value, 10) || 10) * 2);
  });
  document.getElementById("rocket-max-btn")?.addEventListener("click", () => {
    const cur = document.getElementById("rocket-currency")?.value || "uc";
    const bal = cur === "ud" ? Math.floor(state.ud || 0) : Math.floor(state.coins || 0);
    document.getElementById("rocket-bet").value = Math.max(1, bal);
  });

  const performCashOut = () => {
    const screen = document.getElementById("rocket-screen");
    const statusEl = document.getElementById("rocket-status");
    const log = document.getElementById("rocket-log");
    const payoutPill = document.getElementById("rocket-payout-pill");

    rocket.flying = false;
    cancelAnimationFrame(rocket.raf);
    const payout = rocket.cur === "ud" ? Number((rocket.bet * rocket.mult).toFixed(2)) : Math.floor(rocket.bet * rocket.mult);
    if (rocket.cur === "ud") state.ud = Number(((state.ud || 0) + payout).toFixed(2));
    else state.coins += payout;
    if (payout > rocket.bet) {
      addDailyQuestProgress("rocketWon", 1);
      // Rocket intentionally does NOT count toward the New Year Global Event!
    }
    saveState();
    playWin();

    const prog = Math.min(1, (rocket.mult - 1) / 4.2);
    drawRocketCanvas(prog, "cashed");
    screen.classList.remove("flying");
    screen.classList.add("cashed");
    statusEl.textContent = `Cashed out @ ${rocket.mult.toFixed(2)}×`;
    if (payoutPill) {
      payoutPill.style.display = "inline-block";
      payoutPill.textContent = `+${payout} ${rocket.cur.toUpperCase()}`;
    }
    log.textContent = `+${payout} ${rocket.cur.toUpperCase()}`;
    actionBtn.classList.remove("is-cashout");
    actionBtn.textContent = t("rocketLaunchBtn");
    rocket.history.unshift(rocket.mult);
    renderRocketHistory();
  };

  actionBtn.addEventListener("click", () => {
    const screen = document.getElementById("rocket-screen");
    const multEl = document.getElementById("rocket-mult");
    const statusEl = document.getElementById("rocket-status");
    const craft = document.getElementById("rocket-craft");
    const log = document.getElementById("rocket-log");
    const payoutPill = document.getElementById("rocket-payout-pill");

    if (rocket.flying) {
      performCashOut();
      return;
    }

    if (!requireAuthenticated()) return;
    const cur = document.getElementById("rocket-currency").value;
    const bet = Math.max(1, parseInt(document.getElementById("rocket-bet").value, 10) || 1);
    const autoCash = parseFloat(document.getElementById("rocket-autocash")?.value || "0") || 0;
    const bal = cur === "ud" ? available(state)/100 : state.coins;
    if (bal < bet) return toast(t("notEnoughCoins")(cur.toUpperCase()));

    if (cur === "ud") { if (!spend(state, bet, false)) return; }
    else state.coins -= bet;
    saveState();

    rocket.flying = true;
    rocket.mult = 1.0;
    rocket.bet = bet;
    rocket.cur = cur;
    rocket.crashAt = rollCrashPoint();
    screen.classList.remove("crashed", "cashed");
    screen.classList.add("flying");
    statusEl.textContent = autoCash >= 1.1 ? `AUTO @ ${autoCash.toFixed(2)}×` : "IN FLIGHT";
    if (payoutPill) payoutPill.style.display = "inline-block";
    log.textContent = "";
    actionBtn.classList.add("is-cashout");
    playFlip();

    let last = performance.now();
    const step = (now) => {
      if (!rocket.flying) return;
      const dt = (now - last) / 1000;
      last = now;
      rocket.mult += dt * (0.42 + rocket.mult * 0.22) * rocketConfig.speedMult;

      if (autoCash >= 1.1 && rocket.mult >= autoCash && rocket.mult < rocket.crashAt) {
        rocket.mult = autoCash;
        multEl.textContent = `${rocket.mult.toFixed(2)}×`;
        performCashOut();
        return;
      }

      multEl.textContent = `${rocket.mult.toFixed(2)}×`;
      const liveWin = rocket.cur === "ud" ? (rocket.bet * rocket.mult).toFixed(2) : Math.floor(rocket.bet * rocket.mult);
      if (payoutPill) payoutPill.textContent = `+${liveWin} ${rocket.cur.toUpperCase()}`;
      actionBtn.textContent = `CASH OUT (+${liveWin} ${rocket.cur.toUpperCase()})`;

      const prog = Math.min(1, (rocket.mult - 1) / 4.2);
      const pt = drawRocketCanvas(prog, "flying");
      if (pt && craft) {
        craft.style.left = `${pt.x - 17}px`;
        craft.style.bottom = `${(screen.clientHeight || 320) - pt.y - 17}px`;
        craft.style.transform = `rotate(${Math.min(16, prog * 12)}deg)`;
      }

      if (rocket.mult >= rocket.crashAt) {
        rocket.flying = false;
        drawRocketCanvas(prog, "crashed");
        screen.classList.remove("flying");
        screen.classList.add("crashed");
        multEl.textContent = `${rocket.crashAt.toFixed(2)}×`;
        statusEl.textContent = "CRASHED";
        if (payoutPill) payoutPill.style.display = "none";
        log.textContent = `-${rocket.bet} ${rocket.cur.toUpperCase()}`;
        actionBtn.classList.remove("is-cashout");
        actionBtn.textContent = t("rocketLaunchBtn");
        playLose();
        rocket.history.unshift(rocket.crashAt);
        renderRocketHistory();
        return;
      }
      rocket.raf = requestAnimationFrame(step);
    };
    rocket.raf = requestAnimationFrame(step);
  });
}

function renderRocketHistory() {
  const el = document.getElementById("rocket-history");
  if (!el) return;
  el.innerHTML = rocket.history.slice(0, 12).map(v => {
    const tier = v >= 5 ? "tier-mega" : v >= 2 ? "tier-high" : v >= 1.5 ? "tier-mid" : "tier-low";
    return `<span class="rocket-chip ${tier}">${v.toFixed(2)}×</span>`;
  }).join("");
}


// ============================================================
// COLLECTION BOOK (COUNTRIES & SEASONS WITH SET REWARDS)
// ============================================================
const SEASONS_META = [
  { num: 1, numStr: "01", country: "Switzerland", city: "Bern",          code: "ch", grad: "season-grad-1" },
  { num: 2, numStr: "02", country: "Lithuania",   city: "Vilnius",       code: "lt", grad: "season-grad-2" },
  { num: 3, numStr: "03", country: "Moldova",     city: "Tiraspol",      code: "md", grad: "season-grad-3" },
  { num: 4, numStr: "04", country: "Latvia",      city: "Riga",          code: "lv", grad: "season-grad-4" },
  { num: 5, numStr: "05", country: "Finland",     city: "Helsinki",      code: "fi", grad: "season-grad-5" },
  { num: 6, numStr: "06", country: "Russia",      city: "Yekaterinburg", code: "ru", grad: "season-grad-6" },
  { num: 7, numStr: "07", country: "Germany",     city: "Köln",          code: "de", grad: "season-grad-7" },
  { num: 8, numStr: "08", country: "Lithuania",   city: "Vilnius",       code: "lt", grad: "season-grad-8" },
  { num: 67, numStr: "67", country: "San Marino", city: "San Marino",    code: "sm", grad: "season-grad-67" }
];

const SET_REWARD_GOLD = 600; // -50% of Epic Pack price (1200 UC)
let cbState = {
  tab: "countries", // "countries" | "seasons"
  openSetKey: null, // e.g. "country:Portugal" or "season:1"
  pendingRewardSet: null
};

function getCollectionSets(tab = cbState.tab) {
  const ownedSet = new Set(state.collection);
  const claimedMap = state.claimedCollectionSets || {};

  if (tab === "seasons") {
    return SEASONS_META.map((sm) => {
      const cards = ALL_CARDS
        .filter((c) => !c.isNationalFinal && c.season === sm.num)
        .sort((a, b) => (a.place || 999) - (b.place || 999) || b.ovr - a.ovr);
      const ownedCount = cards.filter((c) => ownedSet.has(c.id)).length;
      const total = cards.length;
      const key = `season:${sm.num}`;
      const claimed = claimedMap[key] || null;
      const complete = total > 0 && ownedCount >= total;
      const ready = complete && !claimed;
      return {
        key,
        type: "season",
        id: sm.num,
        numStr: sm.numStr,
        name: `${sm.numStr} ${sm.city}`,
        fullTitle: `${sm.numStr} • ${sm.country}, ${sm.city}`,
        city: sm.city,
        country: sm.country,
        code: sm.code,
        grad: sm.grad,
        cards,
        ownedCount,
        total,
        pct: total ? Math.round((ownedCount / total) * 100) : 0,
        complete,
        claimed,
        ready
      };
    });
  }

  if (tab === "selections") {
    const byCountry = new Map();
    ALL_CARDS.forEach((c) => {
      if (!c.isNationalFinal || !c.country) return;
      if (!byCountry.has(c.country)) byCountry.set(c.country, []);
      byCountry.get(c.country).push(c);
    });

    return [...byCountry.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([country, list]) => {
        const cards = [...list].sort(
          (a, b) => (a.season - b.season) || ((a.nfPlace || 99) - (b.nfPlace || 99)) || a.artist.localeCompare(b.artist)
        );
        const ownedCount = cards.filter((c) => ownedSet.has(c.id)).length;
        const total = cards.length;
        const key = `nf:${country}`;
        const claimed = claimedMap[key] || null;
        const complete = total > 0 && ownedCount >= total;
        const ready = complete && !claimed;
        const selectionsList = [];
        cards.forEach((c) => {
          const n = c.nfName || `S${c.season}`;
          if (!selectionsList.includes(n)) selectionsList.push(n);
        });
        return {
          key,
          type: "selection",
          id: country,
          name: country,
          fullTitle: `${country} (${t("cbTabSelections")})`,
          country,
          code: cards[0]?.code || "eu",
          selectionsList,
          cards,
          ownedCount,
          total,
          pct: total ? Math.round((ownedCount / total) * 100) : 0,
          complete,
          claimed,
          ready
        };
      });
  }

  // Countries tab (main contest entries only — winners are here!)
  const byCountry = new Map();
  ALL_CARDS.forEach((c) => {
    if (c.isNationalFinal || !c.country) return;
    if (!byCountry.has(c.country)) byCountry.set(c.country, []);
    byCountry.get(c.country).push(c);
  });

  return [...byCountry.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([country, list]) => {
      const cards = [...list].sort((a, b) => a.season - b.season);
      const ownedCount = cards.filter((c) => ownedSet.has(c.id)).length;
      const total = cards.length;
      const key = `country:${country}`;
      const claimed = claimedMap[key] || null;
      const complete = total > 0 && ownedCount >= total;
      const ready = complete && !claimed;
      const bestCard = [...cards].filter((c) => c.place).sort((a, b) => a.place - b.place)[0] || null;
      return {
        key,
        type: "country",
        id: country,
        name: country,
        fullTitle: country,
        country,
        code: cards[0]?.code || "eu",
        bestCard,
        cards,
        ownedCount,
        total,
        pct: total ? Math.round((ownedCount / total) * 100) : 0,
        complete,
        claimed,
        ready
      };
    });
}

function updateCollectionNotifDot() {
  const dot = document.getElementById("collection-notif");
  if (!dot || !ALL_CARDS.length) return;
  const anyReady =
    getCollectionSets("countries").some((s) => s.ready) ||
    getCollectionSets("seasons").some((s) => s.ready) ||
    getCollectionSets("selections").some((s) => s.ready);
  dot.classList.toggle("visible", anyReady);
  document.getElementById("mob-collection-dot")?.classList.toggle("visible", anyReady);
  syncDrawerNotifDot();
}

function createCollectionFlagHtml(code, country, large = false) {
  return `
    <div class="cb-rect-flag ${large ? "is-lg" : ""}">
      <img class="cb-rect-flag-img" src="${getFlagUrl(code)}" onerror="window.__ubFlagFallback(this,'${code}')" alt="${country}" loading="lazy" decoding="async" />
    </div>
  `;
}

function openSetRewardChoiceModal(setObj) {
  if (!setObj || !setObj.ready) return;
  cbState.pendingRewardSet = setObj;
  const modal = document.getElementById("cb-reward-modal");
  const titleEl = document.getElementById("cb-rew-modal-title");
  const subEl = document.getElementById("cb-rew-modal-sub");
  if (titleEl) titleEl.textContent = `${setObj.fullTitle} — ${t("cbChooseTitle")}`;
  if (subEl) subEl.textContent = t("cbChooseSub");
  modal?.classList.add("open");
}

function claimCollectionSetReward(setObj, choice) {
  if (!requireAuthenticated()) return;
  if (!setObj) return;
  if (!setObj.complete) {
    toast(t("cbNeedComplete"));
    return;
  }
  if (!state.claimedCollectionSets) state.claimedCollectionSets = {};
  if (state.claimedCollectionSets[setObj.key]) {
    toast(t("cbClaimedBadge"));
    return;
  }

  state.claimedCollectionSets[setObj.key] = choice;
  if (choice === "epic_pack") {
    if (!Array.isArray(state.packInventory)) state.packInventory = [];
    state.packInventory.push("epic");
    playWin();
    toast(t("cbToastEpic")(setObj.fullTitle));
  } else {
    state.coins += SET_REWARD_GOLD;
    playCoin();
    toast(t("cbToastGold")(setObj.fullTitle));
  }

  saveState();
  document.getElementById("cb-reward-modal")?.classList.remove("open");
  cbState.pendingRewardSet = null;
  renderCollectionBook();
}

function claimCollectionGrandPrize(tab) {
  if (!requireAuthenticated()) return;
  const sets = getCollectionSets(tab);
  const allComplete = sets.length > 0 && sets.every((s) => s.complete);
  const grandKey = `grand:${tab}`;
  if (!allComplete) return;
  if (!state.claimedCollectionSets) state.claimedCollectionSets = {};
  if (state.claimedCollectionSets[grandKey]) return;

  state.claimedCollectionSets[grandKey] = "claimed";
  if (!Array.isArray(state.packInventory)) state.packInventory = [];
  state.packInventory.push("epic", "epic", "epic");
  state.coins += 3000;
  saveState();
  playGoldWalkout();
  toast(t("cbToastGrand"));
  renderCollectionBook();
}

function renderCollectionBook() {
  const overviewEl = document.getElementById("cb-overview");
  const spreadEl = document.getElementById("cb-spread");
  if (!overviewEl || !spreadEl || !ALL_CARDS.length) return;

  document.querySelectorAll("[data-cb-tab]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.cbTab === cbState.tab);
  });

  const sets = getCollectionSets(cbState.tab);

  if (cbState.openSetKey) {
    const idx = sets.findIndex((s) => s.key === cbState.openSetKey);
    if (idx !== -1) {
      overviewEl.style.display = "none";
      spreadEl.style.display = "grid";
      renderCollectionSpread(sets, idx);
      return;
    }
    cbState.openSetKey = null;
  }

  overviewEl.style.display = "block";
  spreadEl.style.display = "none";

  const ownedSet = new Set(state.collection);
  const tabPool = cbState.tab === "selections"
    ? ALL_CARDS.filter((c) => c.isNationalFinal)
    : ALL_CARDS.filter((c) => !c.isNationalFinal);
  const ownedUnique = tabPool.filter((c) => ownedSet.has(c.id)).length;
  const totalCards = tabPool.length;
  const overallPct = totalCards ? Math.round((ownedUnique / totalCards) * 100) : 0;
  const completedCount = sets.filter((s) => s.complete).length;
  const readyCount = sets.filter((s) => s.ready).length;

  const ringFg = document.getElementById("cb-ring-fg");
  const ringPct = document.getElementById("cb-ring-pct");
  if (ringFg) {
    const circ = 213.63;
    ringFg.style.strokeDashoffset = String(circ - (circ * overallPct) / 100);
  }
  if (ringPct) ringPct.textContent = `${overallPct}%`;

  const mainTitle = document.getElementById("cb-main-title");
  if (mainTitle) {
    mainTitle.textContent =
      cbState.tab === "seasons" ? t("cbTabSeasons")
      : cbState.tab === "selections" ? t("cbTabSelections")
      : t("cbTabCountries");
  }

  const songsEl = document.getElementById("cb-stat-songs");
  const songsLbl = document.getElementById("cb-stat-songs-lbl");
  const setsEl = document.getElementById("cb-stat-sets");
  const setsLbl = document.getElementById("cb-stat-sets-lbl");
  const readyEl = document.getElementById("cb-stat-ready");
  if (songsEl) songsEl.textContent = `${ownedUnique}/${totalCards}`;
  if (songsLbl) songsLbl.textContent = cbState.tab === "selections" ? t("cbNfSongsCollected") : t("cbSongsCollected");
  if (setsEl) setsEl.textContent = `${completedCount}/${sets.length}`;
  if (setsLbl) {
    setsLbl.textContent =
      cbState.tab === "seasons" ? t("cbSeasonsComplete")
      : cbState.tab === "selections" ? t("cbSelectionsComplete")
      : t("cbCountriesComplete");
  }
  if (readyEl) readyEl.textContent = String(readyCount);

  const grandSub = document.getElementById("cb-grand-sub");
  const grandCount = document.getElementById("cb-grand-count");
  const grandBtn = document.getElementById("cb-grand-claim-btn");
  if (grandSub) {
    grandSub.textContent =
      cbState.tab === "seasons" ? t("cbGrandSubSeasons")
      : cbState.tab === "selections" ? t("cbGrandSubSelections")
      : t("cbGrandSubCountries");
  }
  if (grandCount) grandCount.textContent = `${completedCount}/${sets.length}`;
  const grandKey = `grand:${cbState.tab}`;
  const grandClaimed = Boolean(state.claimedCollectionSets?.[grandKey]);
  if (grandBtn) {
    if (completedCount === sets.length && sets.length > 0 && !grandClaimed) {
      grandBtn.style.display = "block";
      grandBtn.disabled = false;
      grandBtn.textContent = t("cbClaimGrandBtn");
      grandBtn.onclick = () => claimCollectionGrandPrize(cbState.tab);
    } else if (grandClaimed) {
      grandBtn.style.display = "block";
      grandBtn.disabled = true;
      grandBtn.textContent = t("cbClaimedBadge");
    } else {
      grandBtn.style.display = "none";
    }
  }

  const hideCompleted = document.getElementById("cb-hide-completed")?.checked || false;
  const sortMode = document.getElementById("cb-sort-select")?.value || "ready";

  let visible = sets.filter((s) => !(hideCompleted && s.complete));
  visible.sort((a, b) => {
    if (sortMode === "ready") {
      if (a.ready !== b.ready) return a.ready ? -1 : 1;
      if (b.pct !== a.pct) return b.pct - a.pct;
    } else if (sortMode === "progress") {
      if (b.pct !== a.pct) return b.pct - a.pct;
      if (b.ownedCount !== a.ownedCount) return b.ownedCount - a.ownedCount;
    }
    if (a.type === "season") return a.id - b.id;
    return a.name.localeCompare(b.name);
  });

  const grid = document.getElementById("cb-sets-grid");
  const frag = document.createDocumentFragment();

  visible.forEach((s) => {
    const card = document.createElement("div");
    card.className = `cb-set-card ${s.ready ? "is-ready" : ""} ${s.claimed ? "is-claimed" : ""}`;

    const badgeHtml = s.ready
      ? `<span class="cb-set-badge badge-ready">${t("cbReadyBadge")}</span>`
      : s.claimed
        ? `<span class="cb-set-badge badge-claimed">${t("cbClaimedBadge")}</span>`
        : "";

    let artHtml = "";
    if (s.type === "country") {
      artHtml = `<div class="cb-set-art">${badgeHtml}${createCollectionFlagHtml(s.code, s.country, false)}</div>`;
    } else if (s.type === "selection") {
      const selCountTxt = typeof t("cbNfCountBadge") === "function"
        ? t("cbNfCountBadge")(s.selectionsList.length)
        : `${s.selectionsList.length} NF`;
      artHtml = `
        <div class="cb-set-art">
          ${badgeHtml}
          ${createCollectionFlagHtml(s.code, s.country, false)}
          <span class="cb-nf-pill">🎤 ${escapeHtml(selCountTxt)}</span>
        </div>`;
    } else {
      artHtml = `<div class="cb-set-art cb-season-art ${s.grad}">
           ${badgeHtml}
           <div class="cb-season-num">${s.numStr}</div>
           <div class="cb-season-city">${s.city}</div>
           <div class="cb-season-country">${s.country}</div>
           <div class="cb-season-flag">
             <img src="${getFlagUrl(s.code)}" onerror="window.__ubFlagFallback(this,'${s.code}')" alt="${s.country}" loading="lazy" decoding="async" />
           </div>
         </div>`;
    }

    const footerRight = s.ready
      ? `<button type="button" class="cb-claim-mini" data-cb-claim="${s.key}">${t("cbClaimBtn")}</button>`
      : s.claimed
        ? `<span class="cb-claimed-tag">${s.claimed === "epic_pack" ? "🟣 Epic" : "🪙 600 UC"}</span>`
        : `<span style="color:var(--muted);font-size:0.66rem">${s.pct}%</span>`;

    card.innerHTML = `
      ${artHtml}
      <div class="cb-set-info">
        <span class="cb-set-name" title="${s.fullTitle}">${s.name}</span>
        <span class="cb-set-frac">${s.ownedCount}/${s.total}</span>
      </div>
      <div class="cb-bar-track"><div class="cb-bar-fill" style="width:${s.pct}%"></div></div>
      <div class="cb-set-footer">
        <span>🟣 ${t("cbRewEpic")} / 600 UC</span>
        ${footerRight}
      </div>
    `;

    card.querySelector("[data-cb-claim]")?.addEventListener("click", (e) => {
      e.stopPropagation();
      openSetRewardChoiceModal(s);
    });

    card.addEventListener("click", () => {
      cbState.openSetKey = s.key;
      if (window.location.protocol !== "file:") {
        try {
          history.pushState({ tab: "collection" }, "", `/CollectionPage?tab=${cbState.tab}&set=${encodeURIComponent(s.key)}`);
        } catch {}
      }
      renderCollectionBook();
    });

    frag.appendChild(card);
  });

  grid.innerHTML = "";
  grid.appendChild(frag);
}

function createSpreadSlotElement(baseCard, cnt, { captionText, mysteryCode, mysterySub }) {
  const slotWrap = document.createElement("div");
  slotWrap.className = "cb-slot-wrap";
  if (cnt > 0) {
    const eff = getEffectiveCard(baseCard);
    slotWrap.appendChild(createCardElement(eff, { count: cnt, autoFetch: false, applyUpgrade: false }));
  } else {
    const mystery = document.createElement("div");
    mystery.className = "cb-mystery-slot";
    mystery.innerHTML = `
      <div class="cb-mystery-q">???</div>
      <div class="cb-mystery-code">${escapeHtml(mysteryCode)}</div>
      <div style="font-size:0.7rem;opacity:0.7">${escapeHtml(mysterySub)}</div>
    `;
    slotWrap.appendChild(mystery);
  }
  const cap = document.createElement("div");
  cap.className = "cb-slot-caption";
  cap.textContent = captionText;
  slotWrap.appendChild(cap);
  return slotWrap;
}

function renderCollectionSpread(sets, idx) {
  const s = sets[idx];
  const counts = getCollectionCounts();

  const emblemEl = document.getElementById("cb-spread-emblem");
  const titleEl = document.getElementById("cb-spread-title");
  const metaEl = document.getElementById("cb-spread-meta");
  const countEl = document.getElementById("cb-spread-count");
  const barEl = document.getElementById("cb-spread-bar");
  const claimArea = document.getElementById("cb-spread-claim-area");
  const pageNum = document.getElementById("cb-spread-page-num");
  const prevBtn = document.getElementById("cb-prev-set-btn");
  const nextBtn = document.getElementById("cb-next-set-btn");
  const cardsWrap = document.getElementById("cb-spread-cards");

  if (emblemEl) {
    emblemEl.innerHTML = (s.type === "country" || s.type === "selection")
      ? createCollectionFlagHtml(s.code, s.country, true)
      : `<div class="cb-spread-season-pill ${s.grad}">${s.numStr}</div>`;
  }
  if (titleEl) {
    titleEl.textContent = (s.type === "country" || s.type === "selection")
      ? s.country
      : `${s.numStr} • ${s.city}`;
  }
  if (metaEl) {
    if (s.type === "country") {
      const bestTxt = s.bestCard ? ` • best: #${s.bestCard.place} (S${s.bestCard.season})` : "";
      metaEl.textContent = `${s.total} entries${bestTxt}`;
    } else if (s.type === "selection") {
      metaEl.textContent = `${s.total} entries • ${s.selectionsList.join(", ")}`;
    } else {
      metaEl.textContent = `${s.country}, ${s.city} • ${s.total} entries`;
    }
  }
  if (countEl) countEl.textContent = `${s.ownedCount}/${s.total}`;
  if (barEl) barEl.style.width = `${s.pct}%`;
  if (pageNum) pageNum.textContent = `page ${idx + 1} / ${sets.length}`;

  if (claimArea) {
    if (s.claimed) {
      claimArea.innerHTML = `<div class="cb-claimed-tag" style="font-size:0.84rem;text-align:center;padding:6px">${s.claimed === "epic_pack" ? t("cbClaimedEpicTxt") : t("cbClaimedGoldTxt")}</div>`;
    } else if (s.ready) {
      claimArea.innerHTML = `
        <button id="cb-spread-claim-epic" class="btn btn-ultra" type="button" style="width:100%">🟣 ${t("cbClaimEpicBtn")}</button>
        <button id="cb-spread-claim-gold" class="btn btn-gold" type="button" style="width:100%">🪙 ${t("cbClaimGoldBtn")}</button>
      `;
      claimArea.querySelector("#cb-spread-claim-epic")?.addEventListener("click", () => claimCollectionSetReward(s, "epic_pack"));
      claimArea.querySelector("#cb-spread-claim-gold")?.addEventListener("click", () => claimCollectionSetReward(s, "600_uc"));
    } else {
      claimArea.innerHTML = `<p style="font-size:0.76rem;color:var(--muted);line-height:1.35">${t("cbNeedComplete")}</p>`;
    }
  }

  const showNav = sets.length > 1;
  const prevSet = sets[(idx - 1 + sets.length) % sets.length];
  const nextSet = sets[(idx + 1) % sets.length];
  if (prevBtn) {
    prevBtn.style.visibility = showNav ? "visible" : "hidden";
    prevBtn.textContent = `← ${prevSet.name}`;
    prevBtn.onclick = () => {
      cbState.openSetKey = prevSet.key;
      if (window.location.protocol !== "file:") {
        try { history.replaceState({ tab: "collection" }, "", `/CollectionPage?tab=${cbState.tab}&set=${encodeURIComponent(prevSet.key)}`); } catch {}
      }
      renderCollectionBook();
    };
  }
  if (nextBtn) {
    nextBtn.style.visibility = showNav ? "visible" : "hidden";
    nextBtn.textContent = `${nextSet.name} →`;
    nextBtn.onclick = () => {
      cbState.openSetKey = nextSet.key;
      if (window.location.protocol !== "file:") {
        try { history.replaceState({ tab: "collection" }, "", `/CollectionPage?tab=${cbState.tab}&set=${encodeURIComponent(nextSet.key)}`); } catch {}
      }
      renderCollectionBook();
    };
  }

  cardsWrap.innerHTML = "";

  if (s.type === "selection") {
    cardsWrap.classList.add("is-grouped");
    const groupsMap = new Map();
    s.cards.forEach((c) => {
      const gKey = `${c.season}__${c.nfName || `S${c.season}`}`;
      if (!groupsMap.has(gKey)) {
        groupsMap.set(gKey, {
          season: c.season,
          nfName: c.nfName || `S${c.season}`,
          cards: []
        });
      }
      groupsMap.get(gKey).cards.push(c);
    });

    const frag = document.createDocumentFragment();
    groupsMap.forEach((grp) => {
      const groupEl = document.createElement("div");
      groupEl.className = "cb-nf-group";

      const grpOwned = grp.cards.filter((c) => (counts[c.id] || 0) > 0).length;
      const mainWinner = ALL_CARDS.find(
        (c) => !c.isNationalFinal && c.country === s.country && c.season === grp.season
      );

      const headEl = document.createElement("div");
      headEl.className = "cb-nf-group-head";
      headEl.innerHTML = `
        <div class="cb-nf-group-title-wrap">
          <span class="cb-nf-group-title">🎤 ${escapeHtml(grp.nfName)}</span>
          <span class="cb-nf-season-chip">S${grp.season}</span>
          <span class="cb-nf-frac-chip">${grpOwned}/${grp.cards.length}</span>
        </div>
        ${mainWinner ? `<button type="button" class="cb-nf-winner-chip" title="${escapeHtml(t("cbNfWinnerLabel"))}">🏆 ${escapeHtml(mainWinner.artist)} — ${escapeHtml(mainWinner.song)} (${getRarityLabel(mainWinner.baseRarity || mainWinner.rarity)})</button>` : ""}
      `;

      if (mainWinner) {
        headEl.querySelector(".cb-nf-winner-chip")?.addEventListener("click", () => {
          openCardDetailModal(mainWinner);
        });
      }

      const gridEl = document.createElement("div");
      gridEl.className = "cb-nf-group-grid";
      grp.cards.forEach((baseCard) => {
        const cnt = counts[baseCard.id] || 0;
        const pTag = baseCard.nfPlace ? `#${baseCard.nfPlace}` : "NQ";
        gridEl.appendChild(createSpreadSlotElement(baseCard, cnt, {
          captionText: `${grp.nfName} • ${pTag}`,
          mysteryCode: `${grp.nfName} ${pTag}`,
          mysterySub: `${getRarityLabel(baseCard.baseRarity || baseCard.rarity)} • S${baseCard.season}`
        }));
      });

      groupEl.appendChild(headEl);
      groupEl.appendChild(gridEl);
      frag.appendChild(groupEl);
    });

    cardsWrap.appendChild(frag);
    return;
  }

  cardsWrap.classList.remove("is-grouped");
  const frag = document.createDocumentFragment();
  s.cards.forEach((baseCard, slotIdx) => {
    const cnt = counts[baseCard.id] || 0;
    const placeTag = baseCard.place ? `#${baseCard.place}` : "NQ";
    const captionText = s.type === "country"
      ? `S${baseCard.season} • ${placeTag}`
      : `${baseCard.country} • ${placeTag}`;
    frag.appendChild(createSpreadSlotElement(baseCard, cnt, {
      captionText,
      mysteryCode: s.type === "country" ? `${baseCard.code.toUpperCase()} ${String(slotIdx + 1).padStart(2, "0")}` : baseCard.country,
      mysterySub: `S${baseCard.season} • ${placeTag}`
    }));
  });

  cardsWrap.appendChild(frag);
}

function bindCollectionBook() {
  document.querySelectorAll("[data-cb-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      cbState.tab = btn.dataset.cbTab;
      cbState.openSetKey = null;
      if (window.location.protocol !== "file:") {
        try { history.pushState({ tab: "collection" }, "", `/CollectionPage?tab=${cbState.tab}`); } catch {}
      }
      renderCollectionBook();
    });
  });

  document.getElementById("cb-back-btn")?.addEventListener("click", () => {
    cbState.openSetKey = null;
    if (window.location.protocol !== "file:") {
      try { history.pushState({ tab: "collection" }, "", `/CollectionPage?tab=${cbState.tab}`); } catch {}
    }
    renderCollectionBook();
  });

  document.getElementById("cb-hide-completed")?.addEventListener("change", renderCollectionBook);
  document.getElementById("cb-sort-select")?.addEventListener("change", renderCollectionBook);

  document.getElementById("cb-choose-pack-btn")?.addEventListener("click", () => {
    if (cbState.pendingRewardSet) claimCollectionSetReward(cbState.pendingRewardSet, "epic_pack");
  });
  document.getElementById("cb-choose-gold-btn")?.addEventListener("click", () => {
    if (cbState.pendingRewardSet) claimCollectionSetReward(cbState.pendingRewardSet, "600_uc");
  });
}


// ============================================================
// HOME DASHBOARD (DAILY, SQUAD, COLLECTION, GAMES, LEADERS, SHOP)
// ============================================================
let homeLbCache = null;
let homeLbLastFetch = 0;

function renderHomeLeaderboardRows(rows) {
  const listEl = document.getElementById("home-lb-list");
  if (!listEl) return;
  if (!rows || !rows.length) {
    listEl.innerHTML = `<div class="home-lb-empty">${escapeHtml(t("lbEmpty"))}</div>`;
    return;
  }
  const top5 = rows.slice(0, 5);
  const myName = (state.username || "").toLowerCase();
  listEl.innerHTML = top5.map((r, i) => {
    const isMe = state.isLoggedIn && (r.username || "").toLowerCase() === myName;
    const rankCls = i === 0 ? "r-1" : i === 1 ? "r-2" : i === 2 ? "r-3" : "";
    const avUrl = r.avatar_url || r.quests_data?.avatarUrl || (isMe ? state.avatarDataUrl : "");
    return `
      <div class="home-lb-row ${isMe ? "is-me" : ""}">
        <div class="home-lb-left">
          <span class="home-lb-rank ${rankCls}">${i + 1}</span>
          ${renderPublicAvatarHtml(avUrl, r.username, "av-xs")}
          <span class="home-lb-name">${escapeHtml(r.username || "Player")}</span>
        </div>
        <span class="home-lb-meta">${r.wins || 0}W • ${r.coins || 0} UC</span>
      </div>
    `;
  }).join("");
}

async function loadHomeLeaderboard(force = false) {
  const now = Date.now();
  if (!force && homeLbCache && (now - homeLbLastFetch) < 25000) {
    renderHomeLeaderboardRows(homeLbCache);
    return;
  }
  let rows = [];
  try {
    rows = await fetchLeaderboard();
  } catch {}
  if (!rows.length) {
    const db = loadLocalUsersDB();
    rows = Object.values(db).sort((a, b) => (b.wins || 0) - (a.wins || 0) || (b.coins || 0) - (a.coins || 0));
  }
  homeLbCache = rows;
  homeLbLastFetch = Date.now();
  renderHomeLeaderboardRows(rows);
}

function renderHomeDashboard({ refreshLeaderboard = false } = {}) {
  renderTour();
  if (!document.getElementById("sec-home")) return;

  // Welcome hero
  const welcomeEl = document.getElementById("home-welcome-title");
  if (welcomeEl) welcomeEl.textContent = t("homeWelcome")(state.username || t("profileGuest"));
  const avImg = document.getElementById("home-avatar-img");
  const avFb = document.getElementById("home-avatar-fallback");
  if (avImg && avFb) {
    if (state.avatarDataUrl) {
      avImg.src = state.avatarDataUrl;
      avImg.style.display = "block";
      avFb.style.display = "none";
    } else {
      avImg.style.display = "none";
      avFb.style.display = "block";
    }
  }
  const packsPill = document.getElementById("home-packs-pill");
  if (packsPill) packsPill.textContent = String(Array.isArray(state.packInventory) ? state.packInventory.length : 0);

  // 1. Daily Gifts
  const { alreadyClaimed, currentDay } = getNextDailyGiftInfo();
  const gift = DAILY_GIFTS[currentDay - 1] || DAILY_GIFTS[0];
  const dTitle = gift.day === 7
    ? t("dailyDay7Title")
    : gift.coins
      ? t("dailyCoinsTitle")(gift.coins)
      : t(PACKS.find(p => p.id === gift.packId)?.i18nKey || "packRare");
  const statusEl = document.getElementById("home-daily-status");
  if (statusEl) {
    statusEl.textContent = alreadyClaimed ? t("claimedLabel") : t("availableNow");
    statusEl.className = `home-pill ${alreadyClaimed ? "" : "is-ready"}`;
  }
  const dayEl = document.getElementById("home-daily-day");
  const rewEl = document.getElementById("home-daily-reward");
  if (dayEl) dayEl.textContent = t("homeDayOf7")(currentDay);
  if (rewEl) rewEl.textContent = dTitle;

  const dotsEl = document.getElementById("home-daily-dots");
  if (dotsEl) {
    dotsEl.innerHTML = DAILY_GIFTS.map(g => {
      const done = alreadyClaimed ? g.day <= currentDay : g.day < currentDay;
      const isToday = !alreadyClaimed && g.day === currentDay;
      return `<div class="home-day-dot ${done ? "is-done" : ""} ${isToday ? "is-today" : ""}">${done ? "✓" : g.day}</div>`;
    }).join("");
  }
  const dailyBtn = document.getElementById("home-daily-action-btn");
  if (dailyBtn) {
    dailyBtn.textContent = alreadyClaimed ? t("homeOpenDailyBtn") : t("homeClaimNowBtn");
    dailyBtn.className = `btn btn-sm ${alreadyClaimed ? "" : "btn-gold"}`;
  }
  updateMskClockUI();

  // 2. Squad (15 cards total, Top 5 previewed on Home)
  state.squad = normalizeSquadArray(state.squad);
  const squadStrip = document.getElementById("home-squad-strip");
  const allSquadEff = state.squad.map(id => id ? getEffectiveCard(CARD_MAP.get(id)) : null).filter(Boolean);
  const filled = allSquadEff.length;
  const totalOvr = allSquadEff.reduce((s, c) => s + c.ovr, 0);
  const top5Preview = [...allSquadEff].sort((a, b) => b.ovr - a.ovr).slice(0, 5);
  if (squadStrip) {
    const frag = document.createDocumentFragment();
    for (let i = 0; i < 5; i++) {
      const eff = top5Preview[i] || null;
      const cell = document.createElement("div");
      if (eff) {
        cell.className = `home-squad-mini rarity-${eff.rarity}`;
        cell.title = `${eff.artist} — ${eff.song} (${eff.ovr} OVR)`;
        cell.innerHTML = `
          <div class="home-squad-mini-ovr">${eff.ovr}</div>
          <img class="home-squad-mini-flag" src="${getFlagUrl(eff.code)}" onerror="window.__ubFlagFallback(this,'${eff.code}')" alt="${eff.country}" loading="lazy" />
          <div class="home-squad-mini-name">${escapeHtml(eff.artist)}</div>
        `;
      } else {
        cell.className = "home-squad-mini is-empty";
        cell.textContent = "+";
      }
      cell.addEventListener("click", () => navigateToTab("squad", { push: true }));
      frag.appendChild(cell);
    }
    squadStrip.innerHTML = "";
    squadStrip.appendChild(frag);
  }
  const avgOvr = filled ? Math.round(totalOvr / filled) : 0;
  const chem = filled >= SQUAD_SIZE ? 100 : Math.min(100, Math.round((filled / SQUAD_SIZE) * 100));
  const squadOvrEl = document.getElementById("home-squad-ovr");
  const squadSubEl = document.getElementById("home-squad-sub");
  if (squadOvrEl) squadOvrEl.textContent = String(avgOvr);
  if (squadSubEl) squadSubEl.textContent = t("homeSlotsFmt")(filled, chem);

  // 3. Collection
  if (ALL_CARDS.length) {
    const ownedUnique = new Set(state.collection).size;
    const totalCards = ALL_CARDS.length;
    const pct = totalCards ? Math.round((ownedUnique / totalCards) * 100) : 0;
    const cSets = getCollectionSets("countries");
    const sSets = getCollectionSets("seasons");
    const cDone = cSets.filter(s => s.complete).length;
    const sDone = sSets.filter(s => s.complete).length;
    const nfSets = getCollectionSets("selections");
    const readyTotal = cSets.filter(s => s.ready).length + sSets.filter(s => s.ready).length + nfSets.filter(s => s.ready).length;

    const elSongs = document.getElementById("home-col-songs");
    const elCountries = document.getElementById("home-col-countries");
    const elSeasons = document.getElementById("home-col-seasons");
    const elPctSub = document.getElementById("home-col-pct-sub");
    const elBar = document.getElementById("home-col-bar");
    const elReady = document.getElementById("home-col-ready-pill");
    if (elSongs) elSongs.textContent = `${ownedUnique}/${totalCards}`;
    if (elCountries) elCountries.textContent = `${cDone}/${cSets.length}`;
    if (elSeasons) elSeasons.textContent = `${sDone}/${sSets.length}`;
    if (elPctSub) elPctSub.textContent = t("homeColPctFmt")(pct);
    if (elBar) elBar.style.width = `${pct}%`;
    if (elReady) {
      elReady.style.display = readyTotal > 0 ? "inline-block" : "none";
      elReady.textContent = t("homeReadySetsFmt")(readyTotal);
    }
  }

  // 4. Mini-games W/L
  const wlEl = document.getElementById("home-games-wl");
  if (wlEl) wlEl.textContent = t("homeGamesWlFmt")(state.wins || 0, state.losses || 0);

  // 5. Leaderboard
  if (refreshLeaderboard || !homeLbCache) {
    loadHomeLeaderboard(refreshLeaderboard).catch(() => {});
  } else {
    renderHomeLeaderboardRows(homeLbCache);
  }

  // 6. Shop
  const freeLeft = getFreeDropsRemaining();
  const epicPackObj = PACKS.find(p => p.id === "epic");
  const elitePackObj = PACKS.find(p => p.id === "elite");
  const epicSpan = document.querySelector(".home-pack-chip.is-epic span");
  const eliteSpan = document.querySelector(".home-pack-chip.is-elite span");
  if (epicPackObj && epicSpan) {
    const ep = getPackEffectivePricing(epicPackObj);
    epicSpan.textContent = ep.discountPct > 0 ? `${ep.finalPrice} UC (-${ep.discountPct}%)` : `${ep.origPrice} UC`;
  }
  if (elitePackObj && eliteSpan) {
    const elp = getPackEffectivePricing(elitePackObj);
    eliteSpan.textContent = elp.discountPct > 0 ? `${elp.finalPrice} UD (-${elp.discountPct}%)` : `${elp.origPrice} UD`;
  }
  const freeSub = document.getElementById("home-shop-free-sub");
  const freeCnt = document.getElementById("home-shop-free-cnt");
  const balPill = document.getElementById("home-shop-bal-pill");
  const claimFreeBtn = document.getElementById("home-claim-free-btn");
  if (freeSub) freeSub.textContent = t("homeShopFreeFmt")(freeLeft, FREE_DROP_DAILY_LIMIT);
  if (freeCnt) freeCnt.textContent = `${freeLeft}/${FREE_DROP_DAILY_LIMIT}`;
  if (balPill) balPill.textContent = `${state.coins} UC`;
  if (claimFreeBtn) claimFreeBtn.disabled = freeLeft <= 0;
}

function bindHomeDashboard() {
  const brandBtn = document.getElementById("brand-home-btn");
  brandBtn?.addEventListener("click", () => navigateToTab("home", { push: true }));
  brandBtn?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") navigateToTab("home", { push: true });
  });

  document.getElementById("home-daily-action-btn")?.addEventListener("click", () => {
    renderDailyGiftsModal();
    document.getElementById("daily-modal")?.classList.add("open");
    startMskClock();
  });

  document.querySelectorAll("[data-home-game]").forEach(btn => {
    btn.addEventListener("click", () => {
      const targetMode = btn.dataset.homeGame;
      navigateToTab("battle", { push: true });
      const modeBtn = document.querySelector(`[data-battle-mode="${targetMode}"]`);
      modeBtn?.click();
    });
  });

  document.getElementById("home-lb-refresh")?.addEventListener("click", () => {
    loadHomeLeaderboard(true);
  });

  document.getElementById("home-claim-free-btn")?.addEventListener("click", () => {
    const freePack = PACKS.find(p => p.isFree);
    if (freePack) buyPackToInventory(freePack);
  });

  // Keep MSK countdown on Home live every second when Home is open
  setInterval(() => {
    if (document.getElementById("sec-home")?.classList.contains("active")) {
      updateMskClockUI();
    }
  }, 1000);
}

// ============================================================
// LIVE UPDATE CHECKER (data/version.json <-> .beta-watermark)
// ============================================================
let currentAppVersion = null;
let pendingUpdateVersion = null;
let updatePromptShown = false;
let lastVersionCheckAt = 0;

function normalizeVersionTag(raw) {
  return String(raw || "").trim().replace(/^v/i, "");
}

function formatWatermarkLabel(version, customLabel = "") {
  if (customLabel && String(customLabel).trim()) return String(customLabel).trim();
  const clean = normalizeVersionTag(version);
  return clean ? `The United Battle beta v${clean}` : "The United Battle beta";
}

function setWatermarkIdle(version, customLabel = "") {
  const wm = document.getElementById("beta-watermark");
  if (!wm || updatePromptShown) return;
  wm.classList.remove("has-update");
  wm.removeAttribute("role");
  wm.removeAttribute("tabindex");
  wm.removeAttribute("title");
  wm.textContent = formatWatermarkLabel(version, customLabel);
}

async function fetchLatestVersionInfo() {
  try {
    const res = await fetch(`./data/version.json?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) return null;
    const data = await res.json();
    const version = data?.version ? String(data.version).trim() : "";
    if (!version) return null;
    return {
      version,
      label: data?.label ? String(data.label).trim() : ""
    };
  } catch {
    return null;
  }
}

async function performAppUpdateReload(newVersion) {
  const btn = document.getElementById("update-reload-btn");
  if (btn) btn.disabled = true;
  try {
    if (typeof flushCloudSave === "function") {
      await flushCloudSave(4000);
    }
  } catch {}
  try {
    if ("caches" in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
    if ("serviceWorker" in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
  } catch {}
  const url = new URL(window.location.href);
  url.searchParams.set("v", normalizeVersionTag(newVersion) || String(Date.now()));
  window.location.replace(url.toString());
}

function refreshUpdateBannerLocale() {
  if (!updatePromptShown || !pendingUpdateVersion) return;
  const cleanVer = normalizeVersionTag(pendingUpdateVersion);
  const bannerTxt = document.getElementById("update-banner-text");
  if (bannerTxt) {
    const fmt = t("updateBannerVersion");
    bannerTxt.textContent = typeof fmt === "function" ? fmt(cleanVer) : t("updateBannerText");
  }
  const wm = document.getElementById("beta-watermark");
  if (wm) {
    const wmFmt = t("watermarkUpdateText");
    const wmLabel = typeof wmFmt === "function" ? wmFmt(cleanVer) : `v${cleanVer}`;
    wm.innerHTML = `<span class="update-banner-dot" aria-hidden="true"></span><span>${escapeHtml(wmLabel)}</span>`;
  }
}

function showUpdateBanner(newVersion) {
  if (updatePromptShown) return;
  updatePromptShown = true;
  pendingUpdateVersion = newVersion;

  const banner = document.getElementById("update-banner");
  const btn = document.getElementById("update-reload-btn");
  const wm = document.getElementById("beta-watermark");

  refreshUpdateBannerLocale();

  if (banner && btn) {
    banner.hidden = false;
    btn.onclick = () => performAppUpdateReload(newVersion);
  }

  if (wm) {
    wm.classList.add("has-update");
    wm.setAttribute("role", "button");
    wm.setAttribute("tabindex", "0");
    wm.setAttribute("title", t("updateReloadBtn"));
    wm.onclick = () => performAppUpdateReload(newVersion);
    wm.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        performAppUpdateReload(newVersion);
      }
    };
  }
}

async function initUpdateChecker() {
  // Strip temporary ?v=... cache-buster param after reload to keep URLs clean
  try {
    if (window.location.protocol !== "file:") {
      const curUrl = new URL(window.location.href);
      if (curUrl.searchParams.has("v")) {
        curUrl.searchParams.delete("v");
        const cleanSearch = curUrl.searchParams.toString();
        history.replaceState(history.state, "", curUrl.pathname + (cleanSearch ? `?${cleanSearch}` : "") + curUrl.hash);
      }
    }
  } catch {}

  const initial = await fetchLatestVersionInfo();
  lastVersionCheckAt = Date.now();
  if (!initial) return;

  currentAppVersion = initial.version;
  setWatermarkIdle(initial.version, initial.label);

  const checkForUpdate = async () => {
    if (updatePromptShown || document.hidden) return;
    const now = Date.now();
    if (now - lastVersionCheckAt < 15000) return;
    lastVersionCheckAt = now;
    const latest = await fetchLatestVersionInfo();
    if (latest && latest.version !== currentAppVersion) {
      showUpdateBanner(latest.version);
    }
  };

  setInterval(checkForUpdate, 60000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      checkForUpdate();
      if (CURRENT_USER) claimPendingAdminGrants({ silentEmpty: true });
    }
  });
  window.addEventListener("focus", () => {
    checkForUpdate();
    if (CURRENT_USER) claimPendingAdminGrants({ silentEmpty: true });
  });
}


// ============================================================
// GLOBAL NEW YEAR COMMUNITY EVENT (01.01 00:00 -> 08.01 00:00 MSK)
// ============================================================
const NY_EVENT_ID = "ny_2027";
const NY_EVENT_LOCAL_KEY = "ub_ny_event_local_v1";
const NY_EVENT_DEFAULT_START = "2027-01-01T00:00:00+03:00";
const NY_EVENT_DEFAULT_END = "2027-01-08T00:00:00+03:00";

const NY_EVENT_MILESTONES = [
  {
    id: "ny_100",
    target: 100,
    type: "packs",
    packId: "rare",
    qty: 3,
    icon: "🟢",
    title: "3 Редких пака",
    desc: "Отправятся прямо в раздел «Мои паки»."
  },
  {
    id: "ny_250",
    target: 250,
    type: "coins",
    coins: 750,
    icon: "🪙",
    title: "+750 UC",
    desc: "Мгновенное пополнение баланса United Coins."
  },
  {
    id: "ny_500",
    target: 500,
    type: "random_epic",
    icon: "🟣",
    title: "Рандомная Эпик карта",
    desc: "Случайная карта базовой редкости Epic в коллекцию."
  },
  {
    id: "ny_750",
    target: 750,
    type: "choice_750",
    icon: "🔴",
    title: "Мифик пак ИЛИ 1 500 UC",
    desc: "Выберите сами: Мифический пак или 1 500 коинов."
  },
  {
    id: "ny_1000",
    target: 1000,
    type: "ultra_pack",
    packId: "ultra",
    qty: 1,
    icon: "🖤",
    titleKey: "nyGrandUltraTitle",
    descKey: "nyGrandUltraDesc",
    title: "Ультра пак (10 карт!)",
    desc: "Главный новогодний приз за 1 000 побед всего сайта — 10 карт от Эпической до УЛЬТРА!",
    isGrand: true
  }
];

let nyEvent = {
  id: NY_EVENT_ID,
  title: "Новогодний ивент",
  mode: "auto", // "auto" | "force_on" | "force_off"
  starts_at: NY_EVENT_DEFAULT_START,
  ends_at: NY_EVENT_DEFAULT_END,
  target_wins: 1000,
  total_wins: 0,
  ny_packs_opened: 0,
  updated_at: null
};

let nyEventUnsubscribe = null;
let nyEventLastActive = null;

function loadLocalNyEvent() {
  try {
    const raw = localStorage.getItem(NY_EVENT_LOCAL_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      nyEvent = { ...nyEvent, ...parsed };
    }
  } catch {}
}

function saveLocalNyEvent() {
  try {
    localStorage.setItem(NY_EVENT_LOCAL_KEY, JSON.stringify(nyEvent));
  } catch {}
}

function getNyEventTimeBounds() {
  const startMs = Date.parse(nyEvent.starts_at || NY_EVENT_DEFAULT_START) || Date.parse(NY_EVENT_DEFAULT_START);
  const endMs = Date.parse(nyEvent.ends_at || NY_EVENT_DEFAULT_END) || Date.parse(NY_EVENT_DEFAULT_END);
  return { startMs, endMs };
}

function isNewYearEventActive(nowMs = Date.now()) {
  if (nyEvent.mode === "force_on") return true;
  if (nyEvent.mode === "force_off") return false;
  const { startMs, endMs } = getNyEventTimeBounds();
  return nowMs >= startMs && nowMs < endMs;
}

function formatCountdownDuration(ms) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const hh = String(h).padStart(2, "0");
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return d > 0 ? `${d}д ${hh}:${mm}:${ss}` : `${hh}:${mm}:${ss}`;
}

function getNyClaimedMap() {
  ensureMskDailyFreshness();
  if (!state.quests.ny2027Claimed || typeof state.quests.ny2027Claimed !== "object") {
    state.quests.ny2027Claimed = {};
  }
  return state.quests.ny2027Claimed;
}

function getNyReadyToClaimCount() {
  if (!isNewYearEventActive() && !isAdminUser()) return 0;
  const claimed = getNyClaimedMap();
  const wins = Number(nyEvent.total_wins || 0);
  return NY_EVENT_MILESTONES.filter(m => wins >= m.target && !claimed[m.id]).length;
}

function updateNyEventCountdownUI() {
  const now = Date.now();
  const { startMs, endMs } = getNyEventTimeBounds();
  const active = isNewYearEventActive(now);

  const labelEl = document.getElementById("ny-timer-label");
  const clockEl = document.getElementById("ny-countdown-clock");
  const homeCdEl = document.getElementById("home-ny-countdown");

  let labelTxt = "До конца ивента (МСК)";
  let clockTxt = "--:--:--";

  if (nyEvent.mode === "force_off") {
    labelTxt = "Статус ивента";
    clockTxt = "Выключен админом";
  } else if (now < startMs) {
    labelTxt = active ? "Включён досрочно • старт по расп. через" : "До старта (01.01 00:00 МСК)";
    clockTxt = formatCountdownDuration(startMs - now);
  } else if (now < endMs) {
    labelTxt = "До конца (08.01 00:00 МСК)";
    clockTxt = formatCountdownDuration(endMs - now);
  } else {
    labelTxt = active ? "Продлён администратором" : "Ивент завершён (08.01 МСК)";
    clockTxt = active ? "Активен вручную" : "00:00:00";
  }

  if (labelEl) labelEl.textContent = labelTxt;
  if (clockEl) clockEl.textContent = clockTxt;
  if (homeCdEl) homeCdEl.textContent = active ? `⏱ ${labelTxt}: ${clockTxt}` : "";
}

function syncNewYearEventVisibility() {
  const active = isNewYearEventActive();
  const navBtn = document.getElementById("nav-event-btn");
  const homeBanner = document.getElementById("home-ny-banner");
  const eventNotif = document.getElementById("event-notif");

  if (navBtn) {
    navBtn.style.display = active ? "inline-flex" : "none";
  }
  const drawerEvBtn = document.getElementById("drawer-event-btn");
  if (drawerEvBtn) {
    drawerEvBtn.style.display = active ? "inline-flex" : "none";
  }
  if (homeBanner) {
    homeBanner.style.display = active ? "flex" : "none";
    if (active) {
      const target = Math.max(1, Number(nyEvent.target_wins || 1000));
      const wins = Number(nyEvent.total_wins || 0);
      const pct = Math.min(100, (wins / target) * 100);
      const fill = document.getElementById("home-ny-bar-fill");
      const txt = document.getElementById("home-ny-progress-txt");
      if (fill) fill.style.width = `${pct.toFixed(1)}%`;
      if (txt) txt.textContent = `${wins.toLocaleString("ru-RU")} / ${target.toLocaleString("ru-RU")} побед`;
    }
  }

  if (eventNotif) {
    eventNotif.classList.toggle("visible", active && getNyReadyToClaimCount() > 0);
  }
  syncDrawerNotifDot();
  updateNyEventCountdownUI();

  if (nyEventLastActive !== null && nyEventLastActive !== active) {
    renderPacks();
    if (active) {
      toast("🎄 Новогодний общий ивент начался! Открыта страница ивента и Новогодний пак!");
    } else {
      if (document.getElementById("sec-event")?.classList.contains("active") && !isAdminUser()) {
        navigateToTab("home", { push: true });
      }
      toast("❄️ Новогодний общий ивент завершён!");
    }
  }
  nyEventLastActive = active;
}

function renderAdminNewYearCard() {
  const statusEl = document.getElementById("adm-ny-status-text");
  const countsEl = document.getElementById("adm-ny-counts-pill");
  if (!statusEl || !countsEl) return;

  const active = isNewYearEventActive();
  const modeLabels = {
    auto: active ? "🟢 АКТИВЕН (Авто-расписание 01.01–08.01 МСК)" : "⏳ ВЫКЛЮЧЕН (Авто: включится ровно 01.01 в 00:00 МСК)",
    force_on: "🟢 ВКЛЮЧЁН ВРУЧНУЮ (виден всем игрокам сейчас)",
    force_off: "🔴 ВЫКЛЮЧЕН ВРУЧНУЮ (скрыт у всех игроков)"
  };
  statusEl.textContent = modeLabels[nyEvent.mode] || modeLabels.auto;
  countsEl.textContent = `🏆 Побед: ${Number(nyEvent.total_wins || 0).toLocaleString("ru-RU")} / ${Number(nyEvent.target_wins || 1000).toLocaleString("ru-RU")} • 🎁 Паков: ${Number(nyEvent.ny_packs_opened || 0).toLocaleString("ru-RU")}`;

  document.getElementById("adm-ny-force-on-btn")?.classList.toggle("is-active-mode", nyEvent.mode === "force_on");
  document.getElementById("adm-ny-auto-btn")?.classList.toggle("is-active-mode", nyEvent.mode === "auto");
  document.getElementById("adm-ny-force-off-btn")?.classList.toggle("is-active-mode", nyEvent.mode === "force_off");
}

function renderNewYearEventPage() {
  const active = isNewYearEventActive();
  const target = Math.max(1, Number(nyEvent.target_wins || 1000));
  const wins = Number(nyEvent.total_wins || 0);
  const packsOpened = Number(nyEvent.ny_packs_opened || 0);
  const pct = Math.min(100, Math.round((wins / target) * 1000) / 10);
  const myWins = Number(state.quests?.ny2027MyWins || 0);

  const statusPill = document.getElementById("ny-status-pill");
  if (statusPill) {
    if (active) {
      statusPill.textContent = nyEvent.mode === "force_on" ? "● LIVE • ВКЛЮЧЁН АДМИНОМ" : "● LIVE • ОБЩИЙ ИВЕНТ";
      statusPill.classList.remove("is-off");
    } else {
      statusPill.textContent = isAdminUser() ? "👁 ПРЕДПРОСМОТР АДМИНА (ВЫКЛ)" : "❄️ ИВЕНТ НЕ АКТИВЕН";
      statusPill.classList.add("is-off");
    }
  }

  const bigWins = document.getElementById("ny-total-wins-big");
  const myWinsEl = document.getElementById("ny-my-wins");
  const packsBig = document.getElementById("ny-packs-opened-big");
  const pctEl = document.getElementById("ny-progress-pct");
  const fillEl = document.getElementById("ny-track-fill");

  if (bigWins) bigWins.textContent = `${wins.toLocaleString("ru-RU")} / ${target.toLocaleString("ru-RU")}`;
  if (myWinsEl) myWinsEl.textContent = `${myWins} побед`;
  if (packsBig) packsBig.textContent = packsOpened.toLocaleString("ru-RU");
  if (pctEl) pctEl.textContent = `${pct}%`;
  if (fillEl) fillEl.style.width = `${Math.min(100, (wins / target) * 100)}%`;

  updateNyEventCountdownUI();

  // Markers along the bar
  const markersWrap = document.getElementById("ny-track-markers");
  if (markersWrap) {
    markersWrap.innerHTML = NY_EVENT_MILESTONES.map((m, idx) => {
      const leftPct = Math.min(100, (m.target / target) * 100);
      const reached = wins >= m.target;
      const isLast = idx === NY_EVENT_MILESTONES.length - 1;
      return `
        <div class="ny-marker ${reached ? "is-reached" : ""} ${isLast ? "is-last" : ""}" style="left:${leftPct}%">
          <div class="ny-marker-dot"></div>
          <span>${m.target}</span>
        </div>
      `;
    }).join("");
  }

  // Milestone reward cards
  const grid = document.getElementById("ny-milestones-grid");
  if (grid) {
    const claimedMap = getNyClaimedMap();
    const frag = document.createDocumentFragment();

    NY_EVENT_MILESTONES.forEach((m) => {
      const unlocked = wins >= m.target;
      const claimedVal = claimedMap[m.id] || null;
      const ready = unlocked && !claimedVal && (active || isAdminUser());

      const card = document.createElement("article");
      card.className = `ny-milestone-card ${m.isGrand ? "is-grand" : ""} ${ready ? "is-ready" : ""} ${claimedVal ? "is-claimed" : ""}`;

      let actionHtml = "";
      if (claimedVal) {
        const label = claimedVal === "mythic_pack"
          ? "✓ Получено: Мифик пак"
          : claimedVal === "1500_uc"
            ? "✓ Получено: +1 500 UC"
            : "✓ Награда получена";
        actionHtml = `<div class="cb-claimed-tag" style="text-align:center;font-size:0.82rem;padding:6px">${label}</div>`;
      } else if (ready) {
        if (m.type === "choice_750") {
          actionHtml = `
            <button class="btn btn-ultra btn-sm" type="button" data-ny-claim="${m.id}" data-ny-choice="mythic_pack">🔴 Забрать Мифик пак</button>
            <button class="btn btn-gold btn-sm" type="button" data-ny-claim="${m.id}" data-ny-choice="1500_uc">🪙 Забрать +1 500 UC</button>
          `;
        } else {
          actionHtml = `<button class="btn ${m.isGrand ? "btn-gold" : "btn-success"} btn-sm" type="button" data-ny-claim="${m.id}">🎁 Забрать награду</button>`;
        }
      } else {
        const left = Math.max(0, m.target - wins);
        actionHtml = `<button class="btn btn-sm" type="button" disabled>Осталось ${left.toLocaleString("ru-RU")} побед</button>`;
      }

      card.innerHTML = `
        <div class="ny-ms-head">
          <span class="ny-ms-goal">🏆 ${m.target} побед</span>
          <span class="ny-ms-icon">${m.icon}</span>
        </div>
        <div class="ny-ms-title">${escapeHtml(m.titleKey ? t(m.titleKey) : m.title)}</div>
        <div class="ny-ms-desc">${escapeHtml(m.descKey ? t(m.descKey) : m.desc)}</div>
        <div class="ny-ms-actions">${actionHtml}</div>
      `;

      card.querySelectorAll("[data-ny-claim]").forEach((btn) => {
        btn.addEventListener("click", () => {
          claimNewYearMilestone(btn.dataset.nyClaim, btn.dataset.nyChoice || null);
        });
      });

      frag.appendChild(card);
    });

    grid.innerHTML = "";
    grid.appendChild(frag);
  }

  // Buy New Year Pack button state
  const buyBtn = document.getElementById("ny-buy-pack-btn");
  if (buyBtn) {
    buyBtn.disabled = !active && !isAdminUser();
  }
}

function claimNewYearMilestone(milestoneId, choice = null) {
  if (!requireAuthenticated()) return;
  if (!isNewYearEventActive() && !isAdminUser()) {
    return toast("Ивент сейчас не активен.");
  }
  const m = NY_EVENT_MILESTONES.find(x => x.id === milestoneId);
  if (!m) return;
  if (Number(nyEvent.total_wins || 0) < m.target) {
    return toast(`Нужно ${m.target} побед всем сайтом!`);
  }
  const claimedMap = getNyClaimedMap();
  if (claimedMap[m.id]) {
    return toast("Вы уже забрали эту награду!");
  }

  if (!Array.isArray(state.packInventory)) state.packInventory = [];

  if (m.type === "packs") {
    for (let i = 0; i < m.qty; i++) state.packInventory.push(m.packId);
    claimedMap[m.id] = "claimed";
    saveState();
    playWin();
    toast("🎄 Награда за 100 побед получена: 3 Редких пака добавлены в «Мои паки»!");
  } else if (m.type === "coins") {
    state.coins += m.coins;
    claimedMap[m.id] = "claimed";
    saveState();
    playCoin();
    toast("🎄 Награда за 250 побед получена: +750 UC!");
  } else if (m.type === "random_epic") {
    let epicPool = ALL_CARDS.filter(c => (c.baseRarity || c.rarity) === "epic");
    if (!epicPool.length) epicPool = ALL_CARDS;
    const picked = epicPool[Math.floor(Math.random() * epicPool.length)];
    if (!picked) return toast("Карты не загружены.");
    state.collection.push(picked.id);
    claimedMap[m.id] = "claimed";
    saveState();
    renderCollection();
    const eff = getEffectiveCard(picked);
    triggerWalkout(eff, { title: "🎄 НОВОГОДНЯЯ ЭПИК КАРТА (500 ПОБЕД)! 🟣", ultra: false });
    toast(`🎄 Награда за 500 побед: ${picked.artist} — ${picked.song} (Epic)!`);
  } else if (m.type === "choice_750") {
    if (choice === "mythic_pack") {
      state.packInventory.push("mythic");
      claimedMap[m.id] = "mythic_pack";
      saveState();
      playWin();
      toast("🎄 Награда за 750 побед: Мифический пак добавлен в «Мои паки»!");
    } else if (choice === "1500_uc") {
      state.coins += 1500;
      claimedMap[m.id] = "1500_uc";
      saveState();
      playCoin();
      toast("🎄 Награда за 750 побед: +1 500 UC начислены на баланс!");
    } else {
      return;
    }
  } else if (m.type === "ultra_pack") {
    for (let i = 0; i < (m.qty || 1); i++) state.packInventory.push(m.packId || "ultra");
    claimedMap[m.id] = "claimed";
    saveState();
    playUltraWalkout();
    toast(t("nyGrandUltraToast"));
  } else if (m.type === "elite_ud") {
    for (let i = 0; i < (m.qty || 1); i++) state.packInventory.push(m.packId);
    state.ud = Number(((state.ud || 0) + (m.ud || 10)).toFixed(2));
    claimedMap[m.id] = "claimed";
    saveState();
    playGoldWalkout();
    toast("🎄 ГЛАВНЫЙ ПРИЗ ЗА 1 000 ПОБЕД: Элитный пак (в «Моих паках») + 10 UD!");
  }

  renderNewYearEventPage();
  syncNewYearEventVisibility();
}

function applyGlobalEventRow(row) {
  if (!row || typeof row !== "object") return;
  nyEvent = {
    ...nyEvent,
    ...row,
    total_wins: Math.max(0, Number(row.total_wins ?? nyEvent.total_wins ?? 0)),
    ny_packs_opened: Math.max(0, Number(row.ny_packs_opened ?? nyEvent.ny_packs_opened ?? 0)),
    target_wins: Math.max(1, Number(row.target_wins ?? nyEvent.target_wins ?? 1000))
  };
  saveLocalNyEvent();
  syncNewYearEventVisibility();
  renderAdminNewYearCard();
  if (document.getElementById("sec-event")?.classList.contains("active")) {
    renderNewYearEventPage();
  }
}

async function refreshGlobalEventFromCloud() {
  if (!isSupabaseConfigured()) return;
  const row = await fetchGlobalEvent(NY_EVENT_ID);
  if (row) applyGlobalEventRow(row);
}

async function recordNewYearEventWin(delta = 1) {
  if (!isNewYearEventActive()) return;
  ensureMskDailyFreshness();
  state.quests.ny2027MyWins = Number(state.quests.ny2027MyWins || 0) + delta;

  if (isSupabaseConfigured() && CURRENT_USER) {
    const updated = await incrementGlobalEventProgress(NY_EVENT_ID, { winsDelta: delta, packsDelta: 0 });
    if (updated) {
      applyGlobalEventRow(updated);
      return;
    }
  }
  nyEvent.total_wins = Number(nyEvent.total_wins || 0) + delta;
  saveLocalNyEvent();
  syncNewYearEventVisibility();
  renderAdminNewYearCard();
  if (document.getElementById("sec-event")?.classList.contains("active")) {
    renderNewYearEventPage();
  }
}

async function recordNewYearPackOpened(delta = 1) {
  if (!isNewYearEventActive()) return;
  if (isSupabaseConfigured() && CURRENT_USER) {
    const updated = await incrementGlobalEventProgress(NY_EVENT_ID, { winsDelta: 0, packsDelta: delta });
    if (updated) {
      applyGlobalEventRow(updated);
      return;
    }
  }
  nyEvent.ny_packs_opened = Number(nyEvent.ny_packs_opened || 0) + delta;
  saveLocalNyEvent();
  renderAdminNewYearCard();
  if (document.getElementById("sec-event")?.classList.contains("active")) {
    renderNewYearEventPage();
  }
}

async function adminChangeNewYearEvent({ mode = null, addWins = 0, reset = false } = {}) {
  if (!isAdminUser()) return toast("Нет прав администратора.");
  try {
    if (isSupabaseConfigured() && CURRENT_USER) {
      if (addWins) {
        const updated = await incrementGlobalEventProgress(NY_EVENT_ID, { winsDelta: addWins, packsDelta: 0 });
        if (updated) {
          applyGlobalEventRow(updated);
          toast(`🎄 Добавлено +${addWins} побед (всего: ${updated.total_wins})`);
          return;
        }
      }
      const nextTotal = reset ? 0 : null;
      const nextPacks = reset ? 0 : null;
      const updated = await adminSetGlobalEvent(NY_EVENT_ID, {
        mode,
        totalWins: nextTotal,
        nyPacksOpened: nextPacks
      });
      if (updated) {
        applyGlobalEventRow(updated);
        if (reset) toast("↺ Счётчик Новогоднего ивента сброшен на 0.");
        else if (mode === "force_on") toast("🟢 Новогодний ивент ВКЛЮЧЁН для всех игроков!");
        else if (mode === "force_off") toast("🔴 Новогодний ивент ВЫКЛЮЧЕН для всех игроков!");
        else if (mode === "auto") toast("🕒 Включён авто-режим (01.01 00:00 — 08.01 00:00 МСК).");
        return;
      }
    }
  } catch (err) {
    toast(`⚠️ Выполните новый supabase/schema.sql в Supabase! (${err.message || err})`);
  }

  // Local fallback
  if (mode) nyEvent.mode = mode;
  if (addWins) nyEvent.total_wins = Math.max(0, Number(nyEvent.total_wins || 0) + addWins);
  if (reset) {
    nyEvent.total_wins = 0;
    nyEvent.ny_packs_opened = 0;
  }
  saveLocalNyEvent();
  syncNewYearEventVisibility();
  renderAdminNewYearCard();
  if (document.getElementById("sec-event")?.classList.contains("active")) {
    renderNewYearEventPage();
  }
  toast("🎄 Настройки ивента обновлены локально.");
}

function bindNewYearEvent() {
  loadLocalNyEvent();
  syncNewYearEventVisibility();

  document.getElementById("ny-refresh-btn")?.addEventListener("click", async () => {
    await refreshGlobalEventFromCloud();
    renderNewYearEventPage();
    toast("Шкала ивента обновлена!");
  });

  document.getElementById("ny-buy-pack-btn")?.addEventListener("click", () => {
    const nyPack = PACKS.find(p => p.id === "new_year");
    if (nyPack) buyPackToInventory(nyPack);
  });

  document.getElementById("adm-ny-force-on-btn")?.addEventListener("click", () => adminChangeNewYearEvent({ mode: "force_on" }));
  document.getElementById("adm-ny-auto-btn")?.addEventListener("click", () => adminChangeNewYearEvent({ mode: "auto" }));
  document.getElementById("adm-ny-force-off-btn")?.addEventListener("click", () => adminChangeNewYearEvent({ mode: "force_off" }));
  document.getElementById("adm-ny-open-page-btn")?.addEventListener("click", () => navigateToTab("event", { push: true }));
  document.getElementById("adm-ny-add-10-btn")?.addEventListener("click", () => adminChangeNewYearEvent({ addWins: 10 }));
  document.getElementById("adm-ny-add-100-btn")?.addEventListener("click", () => adminChangeNewYearEvent({ addWins: 100 }));
  document.getElementById("adm-ny-reset-btn")?.addEventListener("click", () => {
    if (confirm("Сбросить общий счётчик побед и открытых новогодних паков на 0?")) {
      adminChangeNewYearEvent({ reset: true });
    }
  });

  // 1-second automatic schedule checker (auto-starts at 00:00 MSK Jan 1, auto-stops at 00:00 MSK Jan 8)
  setInterval(() => {
    syncNewYearEventVisibility();
  }, 1000);

  // Realtime subscription + 10s fallback polling
  if (isSupabaseConfigured()) {
    refreshGlobalEventFromCloud().catch(() => {});
    subscribeToGlobalEvent(NY_EVENT_ID, ({ row }) => {
      if (row) applyGlobalEventRow(row);
      else refreshGlobalEventFromCloud().catch(() => {});
    }).then((unsub) => {
      nyEventUnsubscribe = unsub;
    }).catch(() => {});

    setInterval(() => {
      if (document.hidden) return;
      const evOpen = document.getElementById("sec-event")?.classList.contains("active");
      const admOpen = document.getElementById("sec-admin")?.classList.contains("active");
      const homeOpen = document.getElementById("sec-home")?.classList.contains("active");
      if (evOpen || admOpen || (homeOpen && isNewYearEventActive())) {
        refreshGlobalEventFromCloud().catch(() => {});
      }
    }, 10000);
  }
}


// ============================================================
// SITE COLOR & THEME CUSTOMIZER (v3.0 — Keeps Inerta Font)
// ============================================================
const THEME_STORAGE_KEY = "ub_theme_colors_v38";

const THEME_PRESETS = [
  {id:"pulse", i18nKey:"presetPulse", bg:"#110d2c", surface:"#251c50", accent:"#60eaff", accent2:"#ffce31", text:"#fcfaff"},
  {
    id: "monochrome",
    i18nKey: "presetMono",
    bg: "#08080a",
    surface: "#121215",
    accent: "#ffffff",
    accent2: "#a1a1aa",
    text: "#fafafa"
  },
  {
    id: "carbon",
    i18nKey: "presetCarbon",
    bg: "#0d0f12",
    surface: "#15181e",
    accent: "#ff4d2e",
    accent2: "#e5b842",
    text: "#f3f4f6"
  },
  {
    id: "cobalt",
    i18nKey: "presetCobalt",
    bg: "#0b111b",
    surface: "#121b2b",
    accent: "#38bdf8",
    accent2: "#f59e0b",
    text: "#f1f5f9"
  },
  {
    id: "emerald",
    i18nKey: "presetEmerald",
    bg: "#0b120f",
    surface: "#121d18",
    accent: "#10b981",
    accent2: "#eab308",
    text: "#ecfdf5"
  },
  {
    id: "bordeaux",
    i18nKey: "presetBordeaux",
    bg: "#140c10",
    surface: "#201319",
    accent: "#e11d48",
    accent2: "#f59e0b",
    text: "#fdf2f8"
  },
  {
    id: "cyber_violet",
    i18nKey: "presetCyberViolet",
    bg: "#0b0717",
    surface: "#161029",
    accent: "#a855f7",
    accent2: "#38bdf8",
    text: "#f5f3ff"
  },
  {
    id: "sunset_coral",
    i18nKey: "presetSunsetCoral",
    bg: "#160b12",
    surface: "#24121d",
    accent: "#fb7185",
    accent2: "#fbbf24",
    text: "#fff1f2"
  },
  {
    id: "arctic_cyan",
    i18nKey: "presetArcticCyan",
    bg: "#06131a",
    surface: "#0d202b",
    accent: "#06b6d4",
    accent2: "#67e8f9",
    text: "#ecfeff"
  },
  {
    id: "solar_amber",
    i18nKey: "presetSolarAmber",
    bg: "#120e07",
    surface: "#1f180c",
    accent: "#f59e0b",
    accent2: "#fde047",
    text: "#fffbeb"
  },
  {
    id: "sakura_rose",
    i18nKey: "presetSakuraRose",
    bg: "#170a14",
    surface: "#261121",
    accent: "#ec4899",
    accent2: "#f9a8d4",
    text: "#fdf2f8"
  },
  {
    id: "toxic_lime",
    i18nKey: "presetToxicLime",
    bg: "#090f0a",
    surface: "#121d14",
    accent: "#84cc16",
    accent2: "#22d3ee",
    text: "#f7fee7"
  },
  {
    id: "ocean_teal",
    i18nKey: "presetOceanTeal",
    bg: "#051416",
    surface: "#0c2226",
    accent: "#14b8a6",
    accent2: "#38bdf8",
    text: "#f0fdfa"
  },
  {
    id: "royal_crimson",
    i18nKey: "presetRoyalCrimson",
    bg: "#15070a",
    surface: "#230e13",
    accent: "#ef4444",
    accent2: "#facc15",
    text: "#fef2f2"
  },
  {
    id: "indigo_pulse",
    i18nKey: "presetIndigoPulse",
    bg: "#080b1a",
    surface: "#121630",
    accent: "#6366f1",
    accent2: "#f472b6",
    text: "#eef2ff"
  },
  {
    id: "paper",
    i18nKey: "presetPaper",
    bg: "#f2f0ea",
    surface: "#ffffff",
    accent: "#14161a",
    accent2: "#71717a",
    text: "#14161a"
  },
  {
    id: "lavender_light",
    i18nKey: "presetLavenderLight",
    bg: "#f3f0ff",
    surface: "#ffffff",
    accent: "#7c3aed",
    accent2: "#db2777",
    text: "#1e1b4b"
  }
];

let currentTheme = {
  ...THEME_PRESETS[0],
  radius: 10,
  glassEnabled: true,
  glassAlpha: 62,
  motionFx: true
};

function hexToRgb(hex) {
  const clean = String(hex || "").replace("#", "").trim();
  const full = clean.length === 3 ? clean.split("").map(c => c + c).join("") : clean.padEnd(6, "0").slice(0, 6);
  const n = parseInt(full, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function rgbToHex({ r, g, b }) {
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
  return "#" + [clamp(r), clamp(g), clamp(b)].map(v => v.toString(16).padStart(2, "0")).join("");
}

function mixHex(hexA, hexB, weightB = 0.5) {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const w = Math.max(0, Math.min(1, weightB));
  return rgbToHex({
    r: a.r * (1 - w) + b.r * w,
    g: a.g * (1 - w) + b.g * w,
    b: a.b * (1 - w) + b.b * w
  });
}

function relativeLuminance(hex) {
  const { r, g, b } = hexToRgb(hex);
  const lin = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function applyThemeColors(theme, { persist = true } = {}) {
  const rawRadius = theme.radius !== undefined ? Number(theme.radius) : (currentTheme?.radius ?? 10);
  const safeRadius = Number.isFinite(rawRadius) ? Math.max(0, Math.min(24, Math.round(rawRadius))) : 10;
  const rawGlassAlpha = theme.glassAlpha !== undefined ? Number(theme.glassAlpha) : (currentTheme?.glassAlpha ?? 62);
  const safeGlassAlpha = Number.isFinite(rawGlassAlpha) ? Math.max(15, Math.min(95, Math.round(rawGlassAlpha))) : 62;
  const glassEnabled = theme.glassEnabled !== undefined ? Boolean(theme.glassEnabled) : (currentTheme?.glassEnabled ?? true);
  const motionFx = theme.motionFx !== undefined ? Boolean(theme.motionFx) : (currentTheme?.motionFx ?? true);

  const merged = {
    id: theme.id || "custom",
    bg: theme.bg || THEME_PRESETS[0].bg,
    surface: theme.surface || THEME_PRESETS[0].surface,
    accent: theme.accent || THEME_PRESETS[0].accent,
    accent2: theme.accent2 || THEME_PRESETS[0].accent2,
    text: theme.text || THEME_PRESETS[0].text,
    radius: safeRadius,
    glassEnabled,
    glassAlpha: safeGlassAlpha,
    motionFx
  };
  currentTheme = merged;

  const isLight = relativeLuminance(merged.bg) > 0.42;
  const root = document.documentElement;
  root.setAttribute("data-theme-mode", isLight ? "light" : "dark");
  if (document.body) {
    document.body.dataset.liquidGlass = glassEnabled ? "1" : "0";
    document.body.dataset.motionFx = motionFx ? "1" : "0";
  }

  const surface2 = isLight ? mixHex(merged.surface, "#000000", 0.055) : mixHex(merged.surface, "#ffffff", 0.06);
  const surfaceSolid = isLight ? merged.surface : mixHex(merged.bg, merged.surface, 0.55);
  const inputBg = isLight ? mixHex(merged.surface, "#000000", 0.04) : mixHex(merged.bg, "#000000", 0.22);
  const surfRgb = hexToRgb(merged.surface);
  const surf2Rgb = hexToRgb(surface2);
  const accRgb = hexToRgb(merged.accent);
  const acc2Rgb = hexToRgb(merged.accent2);
  const muted = mixHex(merged.text, merged.bg, isLight ? 0.48 : 0.38);
  const accentContrast = relativeLuminance(merged.accent) > 0.48 ? "#08080a" : "#ffffff";

  const alphaFloat = Number((safeGlassAlpha / 100).toFixed(2));
  const alpha2Float = Number(Math.max(0.12, alphaFloat - 0.14).toFixed(2));
  const blurPx = Math.round(12 + ((100 - safeGlassAlpha) / 85) * 16);

  root.style.setProperty("--bg", merged.bg);
  root.style.setProperty("--surface", merged.surface);
  root.style.setProperty("--surface-2", surface2);
  root.style.setProperty("--surface-solid", surfaceSolid);
  root.style.setProperty("--surface-rgb", `${surfRgb.r}, ${surfRgb.g}, ${surfRgb.b}`);
  root.style.setProperty("--surface2-rgb", `${surf2Rgb.r}, ${surf2Rgb.g}, ${surf2Rgb.b}`);
  root.style.setProperty("--accent-rgb", `${accRgb.r}, ${accRgb.g}, ${accRgb.b}`);
  root.style.setProperty("--accent2-rgb", `${acc2Rgb.r}, ${acc2Rgb.g}, ${acc2Rgb.b}`);
  root.style.setProperty("--glass-alpha", String(alphaFloat));
  root.style.setProperty("--glass-alpha-2", String(alpha2Float));
  root.style.setProperty("--glass-blur", `${blurPx}px`);
  root.style.setProperty("--nav-bg", `rgba(${surfRgb.r}, ${surfRgb.g}, ${surfRgb.b}, ${glassEnabled ? Math.min(0.95, alphaFloat + 0.14) : 0.94})`);
  root.style.setProperty("--input-bg", inputBg);
  root.style.setProperty("--text", merged.text);
  root.style.setProperty("--muted", muted);
  root.style.setProperty("--accent", merged.accent);
  root.style.setProperty("--accent-contrast", accentContrast);
  root.style.setProperty("--accent-soft", `rgba(${accRgb.r}, ${accRgb.g}, ${accRgb.b}, 0.14)`);
  root.style.setProperty("--accent-2", merged.accent2);
  root.style.setProperty("--border", isLight ? "rgba(15, 23, 42, 0.13)" : "rgba(255, 255, 255, 0.12)");
  root.style.setProperty("--border-strong", isLight ? "rgba(15, 23, 42, 0.26)" : "rgba(255, 255, 255, 0.26)");
  root.style.setProperty("--radius-sm", `${Math.round(safeRadius * 0.6)}px`);
  root.style.setProperty("--radius-md", `${safeRadius}px`);
  root.style.setProperty("--radius-lg", `${Math.round(safeRadius * 1.4)}px`);
  root.style.setProperty("--radius-card", `${safeRadius}px`);

  if (persist) {
    try { localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(merged)); } catch {}
  }
  syncThemeModalInputs();
}

function syncThemeModalInputs() {
  const fields = [
    ["thm-bg", "thm-bg-hex", currentTheme.bg],
    ["thm-surface", "thm-surface-hex", currentTheme.surface],
    ["thm-accent", "thm-accent-hex", currentTheme.accent],
    ["thm-accent2", "thm-accent2-hex", currentTheme.accent2],
    ["thm-text", "thm-text-hex", currentTheme.text]
  ];
  fields.forEach(([inpId, hexId, val]) => {
    const inp = document.getElementById(inpId);
    const hexEl = document.getElementById(hexId);
    if (inp && val) inp.value = val;
    if (hexEl && val) hexEl.textContent = String(val).toUpperCase();
  });
  const rInp = document.getElementById("thm-radius");
  const rVal = document.getElementById("thm-radius-val");
  const rNum = currentTheme?.radius ?? 10;
  if (rInp) rInp.value = String(rNum);
  if (rVal) rVal.textContent = `${rNum}px`;

  const gChk = document.getElementById("thm-glass-enabled");
  const gInp = document.getElementById("thm-glass-alpha");
  const gVal = document.getElementById("thm-glass-val");
  const gAlpha = currentTheme?.glassAlpha ?? 62;
  if (gChk) gChk.checked = Boolean(currentTheme?.glassEnabled);
  if (gInp) {
    gInp.value = String(gAlpha);
    gInp.disabled = !currentTheme?.glassEnabled;
  }
  if (gVal) gVal.textContent = `${gAlpha}%`;

  const mChk = document.getElementById("thm-motion-enabled");
  if (mChk) mChk.checked = Boolean(currentTheme?.motionFx);

  document.querySelectorAll("#theme-presets-grid .theme-preset-btn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.presetId === currentTheme.id);
  });
}

function renderThemePresets() {
  const grid = document.getElementById("theme-presets-grid");
  if (!grid) return;
  grid.innerHTML = THEME_PRESETS.map(p => `
    <button class="theme-preset-btn ${currentTheme.id === p.id ? "active" : ""}" type="button" data-preset-id="${p.id}">
      <div class="theme-swatches">
        <span class="theme-swatch" style="background:${p.bg}"></span>
        <span class="theme-swatch" style="background:${p.surface}"></span>
        <span class="theme-swatch" style="background:${p.accent}"></span>
        <span class="theme-swatch" style="background:${p.accent2}"></span>
      </div>
      <span>${escapeHtml(t(p.i18nKey))}</span>
    </button>
  `).join("");

  grid.querySelectorAll(".theme-preset-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const preset = THEME_PRESETS.find(p => p.id === btn.dataset.presetId);
      if (preset) {
        applyThemeColors({
          ...preset,
          radius: currentTheme?.radius ?? 10,
          glassEnabled: currentTheme?.glassEnabled ?? true,
          glassAlpha: currentTheme?.glassAlpha ?? 62,
          motionFx: currentTheme?.motionFx ?? true
        });
      }
    });
  });
}

function loadSavedTheme() {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.bg) {
        applyThemeColors(parsed, { persist: false });
        return;
      }
    }
  } catch {}
  applyThemeColors({ ...THEME_PRESETS[0], radius: 18, glassEnabled: true, glassAlpha: 62, motionFx: true }, { persist: false });
}

function bindThemeCustomizer() {
  loadSavedTheme();
  renderThemePresets();

  const modal = document.getElementById("theme-modal");
  const openModal = () => {
    renderThemePresets();
    syncThemeModalInputs();
    modal?.classList.add("open");
  };

  document.getElementById("theme-btn")?.addEventListener("click", openModal);
  document.getElementById("theme-drawer-btn")?.addEventListener("click", openModal);

  const wirePicker = (inpId, key) => {
    document.getElementById(inpId)?.addEventListener("input", (e) => {
      applyThemeColors({ ...currentTheme, id: "custom", [key]: e.target.value });
    });
  };
  wirePicker("thm-bg", "bg");
  wirePicker("thm-surface", "surface");
  wirePicker("thm-accent", "accent");
  wirePicker("thm-accent2", "accent2");
  wirePicker("thm-text", "text");

  document.getElementById("thm-radius")?.addEventListener("input", (e) => {
    applyThemeColors({ ...currentTheme, radius: Number(e.target.value) });
  });

  document.getElementById("thm-glass-enabled")?.addEventListener("change", (e) => {
    applyThemeColors({ ...currentTheme, glassEnabled: Boolean(e.target.checked) });
  });

  document.getElementById("thm-glass-alpha")?.addEventListener("input", (e) => {
    applyThemeColors({ ...currentTheme, glassAlpha: Number(e.target.value) });
  });

  document.getElementById("thm-motion-enabled")?.addEventListener("change", (e) => {
    applyThemeColors({ ...currentTheme, motionFx: Boolean(e.target.checked) });
  });

  document.getElementById("theme-reset-btn")?.addEventListener("click", () => {
    applyThemeColors({ ...THEME_PRESETS[0], radius: 18, glassEnabled: true, glassAlpha: 62, motionFx: true });
    toast(t("themeResetToast"));
  });
}

// ============================================================
// CHANGE NICKNAME (ONCE EVERY 7 DAYS — CLOUD + LOCAL)
// ============================================================
const NICK_CHANGE_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

function getRenameCooldownInfo() {
  const iso = state.lastUsernameChangeAt || state.quests?.lastUsernameChangeAt || null;
  if (!iso) return { canChange: true, remainingMs: 0, nextDate: null };
  const lastMs = Date.parse(iso);
  if (!Number.isFinite(lastMs)) return { canChange: true, remainingMs: 0, nextDate: null };
  const nextMs = lastMs + NICK_CHANGE_COOLDOWN_MS;
  const remainingMs = Math.max(0, nextMs - Date.now());
  return {
    canChange: remainingMs <= 0,
    remainingMs,
    nextDate: new Date(nextMs)
  };
}

function formatRenameRemaining(ms) {
  const totalMin = Math.max(1, Math.ceil(ms / 60000));
  const days = Math.floor(totalMin / (60 * 24));
  const hours = Math.floor((totalMin % (60 * 24)) / 60);
  const mins = totalMin % 60;
  const parts = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0 || days > 0) parts.push(`${hours}h`);
  if (days === 0) parts.push(`${mins}m`);
  return parts.join(" ");
}

function updateProfileRenameUI() {
  const hintEl = document.getElementById("prof-rename-hint");
  const profBtn = document.getElementById("prof-change-nick-btn");
  const authBtn = document.getElementById("auth-change-nick-btn");
  const loggedIn = isAuthenticatedPlayer();
  if (profBtn) profBtn.style.display = loggedIn ? "inline-flex" : "none";
  if (authBtn) authBtn.style.display = loggedIn ? "inline-flex" : "none";
  if (!hintEl) return;
  if (!loggedIn) {
    hintEl.textContent = "";
    return;
  }
  const info = getRenameCooldownInfo();
  if (info.canChange) {
    hintEl.textContent = t("renameReadyStatus");
  } else {
    const dateStr = info.nextDate.toLocaleDateString(undefined, { day: "2-digit", month: "2-digit", year: "numeric" });
    hintEl.textContent = t("renameCooldownFmt")(formatRenameRemaining(info.remainingMs), dateStr);
  }
}

function setRenameError(msg = "") {
  const el = document.getElementById("rename-error");
  if (!el) return;
  if (msg) {
    el.textContent = msg;
    el.style.display = "block";
  } else {
    el.textContent = "";
    el.style.display = "none";
  }
}

function openRenameModal() {
  if (!requireAuthenticated()) return;
  const modal = document.getElementById("rename-modal");
  const curEl = document.getElementById("rename-current-val");
  const cdBox = document.getElementById("rename-cooldown-box");
  const inp = document.getElementById("rename-input");
  const saveBtn = document.getElementById("rename-confirm-btn");
  if (!modal) return;

  setRenameError("");
  if (curEl) curEl.textContent = state.username || "";
  if (inp) {
    inp.value = "";
    inp.placeholder = t("renameNewPh");
  }

  const info = getRenameCooldownInfo();
  if (info.canChange) {
    if (cdBox) {
      cdBox.className = "rename-cooldown-box is-ready";
      cdBox.textContent = t("renameReadyStatus");
    }
    if (inp) inp.disabled = false;
    if (saveBtn) saveBtn.disabled = false;
  } else {
    const dateStr = info.nextDate.toLocaleString(undefined, { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
    if (cdBox) {
      cdBox.className = "rename-cooldown-box is-locked";
      cdBox.textContent = t("renameCooldownFmt")(formatRenameRemaining(info.remainingMs), dateStr);
    }
    if (inp) inp.disabled = true;
    if (saveBtn) saveBtn.disabled = true;
  }

  document.getElementById("auth-modal")?.classList.remove("open");
  modal.classList.add("open");
  if (info.canChange) setTimeout(() => inp?.focus(), 60);
}

async function submitUsernameChange() {
  if (!requireAuthenticated()) return;
  setRenameError("");

  const inp = document.getElementById("rename-input");
  const saveBtn = document.getElementById("rename-confirm-btn");
  const newName = String(inp?.value || "").trim().replace(/\s+/g, " ");

  if (newName.length < 2 || newName.length > 24) {
    return setRenameError(t("renameInvalidErr"));
  }
  if (newName === state.username) {
    return setRenameError(t("renameSameErr"));
  }

  const cd = getRenameCooldownInfo();
  if (!cd.canChange) {
    const dateStr = cd.nextDate.toLocaleDateString();
    return setRenameError(t("renameCooldownFmt")(formatRenameRemaining(cd.remainingMs), dateStr));
  }

  if (saveBtn) saveBtn.disabled = true;
  try {
    if (isSupabaseConfigured() && CURRENT_USER) {
      const res = await changeCloudUsername(CURRENT_USER.id, newName, state.lastUsernameChangeAt);
      if (!res?.ok) {
        if (res?.error === "username_taken") setRenameError(t("renameTakenErr"));
        else if (res?.error === "same_username") setRenameError(t("renameSameErr"));
        else if (res?.error === "invalid_length") setRenameError(t("renameInvalidErr"));
        else if (res?.error === "cooldown") {
          const nextD = res.next_allowed_at ? new Date(res.next_allowed_at) : new Date(Date.now() + NICK_CHANGE_COOLDOWN_MS);
          const rem = Math.max(0, nextD.getTime() - Date.now());
          state.lastUsernameChangeAt = new Date(nextD.getTime() - NICK_CHANGE_COOLDOWN_MS).toISOString();
          saveState();
          setRenameError(t("renameCooldownFmt")(formatRenameRemaining(rem), nextD.toLocaleDateString()));
        } else {
          setRenameError(String(res?.error || "Error"));
        }
        return;
      }

      state.username = res.username || newName;
      state.lastUsernameChangeAt = res.last_username_change_at || new Date().toISOString();
      try { localStorage.setItem(REGISTERED_DEVICE_USER_KEY, state.username); } catch {}
      saveState();
      renderAuthModalState();
      document.getElementById("rename-modal")?.classList.remove("open");
      playCoin();
      toast(t("renameSuccessToast")(state.username));
      return;
    }

    // Local DB fallback mode
    const db = loadLocalUsersDB();
    const oldKey = (state.username || "").toLowerCase();
    const newKey = newName.toLowerCase();
    if (newKey !== oldKey && db[newKey]) {
      return setRenameError(t("renameTakenErr"));
    }
    const nowIso = new Date().toISOString();
    const rec = db[oldKey] || { id: `local-${Date.now()}` };
    if (newKey !== oldKey) delete db[oldKey];
    db[newKey] = {
      ...rec,
      username: newName,
      last_username_change_at: nowIso,
      updated_at: nowIso
    };
    saveLocalUsersDB(db);
    state.username = newName;
    state.lastUsernameChangeAt = nowIso;
    try { localStorage.setItem(REGISTERED_DEVICE_USER_KEY, state.username); } catch {}
    saveState();
    renderAuthModalState();
    document.getElementById("rename-modal")?.classList.remove("open");
    playCoin();
    toast(t("renameSuccessToast")(state.username));
  } catch (err) {
    setRenameError(err?.message || "Failed to change nickname.");
  } finally {
    if (saveBtn) saveBtn.disabled = !getRenameCooldownInfo().canChange;
  }
}

function bindRenameNickname() {
  document.getElementById("prof-change-nick-btn")?.addEventListener("click", openRenameModal);
  document.getElementById("auth-change-nick-btn")?.addEventListener("click", openRenameModal);
  document.getElementById("rename-confirm-btn")?.addEventListener("click", submitUsernameChange);
  document.getElementById("rename-input")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") submitUsernameChange();
  });
}

bindThemeCustomizer();
bindHomeDashboard();
bindNewYearEvent();
bindCollectionBook();
bindAvatarUpload();
bindRenameNickname();
bindCurrencyExchange();
bindDropGame();
bindBlindStageGame();
bindStageDraftGame();
// ============================================================
// LIVE SITE ONLINE COUNTER (v3.5 — Supabase Realtime Presence)
// ============================================================
let sitePresenceHandle = null;
let siteOnlineCount = 1;
let siteOnlineUsers = [];

function renderPublicAvatarHtml(avatarUrl, username = "Player", sizeClass = "av-sm") {
  const cleanUrl = typeof avatarUrl === "string" && (avatarUrl.startsWith("data:image/") || avatarUrl.startsWith("https://")) ? avatarUrl : "";
  if (cleanUrl) {
    return `<img class="pub-avatar ${sizeClass}" src="${cleanUrl}" alt="${escapeHtml(username || "")}" loading="lazy" />`;
  }
  const initChar = escapeHtml((String(username || "?").trim()[0] || "?").toUpperCase());
  return `<span class="pub-avatar pub-avatar-init ${sizeClass}" aria-hidden="true">${initChar}</span>`;
}

function renderOnlineUsersModal() {
  const listEl = document.getElementById("online-users-list");
  if (!listEl) return;
  const users = siteOnlineUsers.length
    ? siteOnlineUsers
    : [{ username: state.username || "Guest", avatarUrl: state.avatarDataUrl || "" }];
  listEl.innerHTML = users.map((u) => {
    const isMe = (u.username || "").toLowerCase() === (state.username || "").toLowerCase();
    const av = u.avatarUrl || (isMe ? state.avatarDataUrl : "");
    return `
      <div class="online-user-row">
        ${renderPublicAvatarHtml(av, u.username, "av-md")}
        <span>${escapeHtml(u.username || "Player")}${isMe ? " (вы)" : ""}</span>
        <span class="online-dot" aria-hidden="true"></span>
      </div>
    `;
  }).join("");
}

function renderOnlineCount(count) {
  siteOnlineCount = Math.max(1, Number(count) || 1);
  document.querySelectorAll("[data-online-count]").forEach(el => {
    el.textContent = String(siteOnlineCount);
  });
}

async function initLiveOnlineCounter() {
  renderOnlineCount(1);
  const pill = document.getElementById("online-counter-pill");
  const openOnline = () => {
    renderOnlineUsersModal();
    document.getElementById("online-modal")?.classList.add("open");
  };
  pill?.addEventListener("click", openOnline);
  pill?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openOnline(); }
  });

  const tabKey = `ub_tab_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
  try {
    sitePresenceHandle = await joinSitePresence({
      key: tabKey,
      userId: CURRENT_USER?.id || null,
      username: state.username || "Guest",
      avatarUrl: state.avatarDataUrl || "",
      onCountChange: (cnt) => renderOnlineCount(cnt),
      onUsersChange: (list) => {
        siteOnlineUsers = Array.isArray(list) ? list : [];
        if (document.getElementById("online-modal")?.classList.contains("open")) {
          renderOnlineUsersModal();
        }
      }
    });
  } catch {
    renderOnlineCount(1);
  }
  window.addEventListener("beforeunload", () => {
    sitePresenceHandle?.leave?.();
  });
}

bindRocketGame();
const renderTour = installTour({
  profile: () => state, catalog: () => ALL_CARDS, effective: c => getEffectiveCard(c),
  refreshDay: ensureMskDailyFreshness, save: saveState, authenticated: isAuthenticatedPlayer,
  language: () => CURRENT_LANG, esc: escapeHtml
});
init().catch(err => {
  console.error(err);
  document.getElementById("auth-gate-loading").innerHTML = '<button type="button" class="pulse-btn">Повторить / Retry</button>';
  document.querySelector("#auth-gate-loading button").onclick = () => location.reload();
});
initUpdateChecker();
initLiveOnlineCounter();


// ============================================================
// v3.7 ENGINE 1: ACTIVE TIME-ON-SITE INCOME (AFK MAX 3 MIN + UD UPGRADES)
// Progression: 10 -> 25 -> 40 -> 50 -> 67 -> 85 -> 100 UC/min
// ============================================================
const AFK_LIMIT_MS = 3 * 60 * 1000; // 3 minutes max AFK
const TIME_REWARD_TIERS = [
  { level: 0, rate: 10,  udCost: 0 },
  { level: 1, rate: 25,  udCost: 15 },
  { level: 2, rate: 40,  udCost: 35 },
  { level: 3, rate: 50,  udCost: 60 },
  { level: 4, rate: 67,  udCost: 100 },
  { level: 5, rate: 85,  udCost: 160 },
  { level: 6, rate: 100, udCost: 250 }
];

let timeRewLastActivityAt = Date.now();
let timeRewSecAccum = 0;
let timeRewIsAfk = false;

function getTimeRewardLevel() {
  ensureMskDailyFreshness();
  const lvl = parseInt(state.quests?.timeRewardLevel ?? 0, 10) || 0;
  return Math.max(0, Math.min(TIME_REWARD_TIERS.length - 1, lvl));
}

function getCurrentTimeRewardTier() {
  return TIME_REWARD_TIERS[getTimeRewardLevel()] || TIME_REWARD_TIERS[0];
}

function buyNextTimeRewardUpgrade() {
  if (!requireAuthenticated()) return;
  const curLvl = getTimeRewardLevel();
  const nextTier = TIME_REWARD_TIERS[curLvl + 1];
  if (!nextTier) return toast(t("timeRewMaxed"));
  if ((state.ud || 0) + 0.0001 < nextTier.udCost) {
    return toast(t("notEnoughCoins")(`${nextTier.udCost} UD`));
  }
  if (!spend(state, nextTier.udCost)) return;
  state.quests.timeRewardLevel = nextTier.level;
  saveState();
  playWin();
  renderTimeRewardUI();
  renderTimeUpgradeShop();
  toast(t("timeRewUpgradedToast")(nextTier.rate, nextTier.udCost));
}

function renderTimeRewardUI() {
  const tier = getCurrentTimeRewardTier();
  const nextTier = TIME_REWARD_TIERS[tier.level + 1] || null;
  const rateEl = document.getElementById("home-time-rate");
  const statusEl = document.getElementById("home-time-status-pill");
  const nextEl = document.getElementById("home-time-next");
  const barEl = document.getElementById("home-time-bar");
  const earnedEl = document.getElementById("home-time-earned");
  const upBtn = document.getElementById("home-time-upgrade-btn");

  const today = state.quests.dailyProgress.timeUC || 0;
  const capped = today >= TIME_LIMIT;
  if (rateEl) rateEl.textContent = String(capped ? 0 : tier.rate);
  if (statusEl) {
    statusEl.textContent = timeRewIsAfk ? t("timeRewAfk") : t("timeRewActive");
    statusEl.className = `home-pill ${timeRewIsAfk ? "is-afk" : "is-ready"}`;
  }
  const secsLeft = Math.max(1, 60 - timeRewSecAccum);
  if (nextEl) nextEl.textContent = (capped ? "00:00 MSK" : timeRewIsAfk ? t("timeRewAfk") : t("timeRewNextIn")(secsLeft)) + " · " + today + "/" + TIME_LIMIT + " UC";
  if (barEl) barEl.style.width = `${Math.min(100, Math.round((timeRewSecAccum / 60) * 100))}%`;
  const totalUc = Number(state.quests?.timeRewardTotalUc || 0);
  const totalMin = Number(state.quests?.timeRewardMinutes || 0);
  if (earnedEl) earnedEl.textContent = t("timeRewEarned")(totalUc.toLocaleString(), totalMin);

  if (upBtn) {
    if (nextTier) {
      upBtn.disabled = false;
      upBtn.className = "btn btn-gold btn-sm";
      upBtn.textContent = t("timeRewUpgradeBtn")(nextTier.rate, nextTier.udCost);
    } else {
      upBtn.disabled = true;
      upBtn.className = "btn btn-success btn-sm";
      upBtn.textContent = t("timeRewMaxed");
    }
  }
}

function renderTimeUpgradeShop() {
  const wrap = document.getElementById("time-upgrade-shop");
  if (!wrap) return;
  const curLvl = getTimeRewardLevel();
  const curTier = TIME_REWARD_TIERS[curLvl];
  const nextTier = TIME_REWARD_TIERS[curLvl + 1] || null;

  const tilesHtml = TIME_REWARD_TIERS.map((tr) => {
    const isDone = tr.level <= curLvl;
    const isCur = tr.level === curLvl;
    const isNext = tr.level === curLvl + 1;
    const costTxt = tr.level === 0 ? "Старт" : isDone ? "✓ Открыто" : `${tr.udCost} UD`;
    return `
      <div class="time-step-tile ${isDone ? "is-done" : ""} ${isCur ? "is-current" : ""} ${isNext ? "is-next" : ""}">
        <span style="font-size:0.62rem;color:var(--muted);font-weight:700">LVL ${tr.level + 1}</span>
        <strong class="time-step-rate">${tr.rate} UC</strong>
        <span class="time-step-cost">${costTxt}</span>
      </div>
    `;
  }).join("");

  wrap.innerHTML = `
    <div class="time-steps-row">${tilesHtml}</div>
    <p>${CURRENT_LANG==="ru"?"Улучшения ускоряют заработок. Общий лимит за активность":"Upgrades increase earning speed. Total daily activity limit"} · ${TIME_LIMIT} UC / 00:00 MSK</p>
    <div class="time-shop-footer">
      <div style="font-size:0.84rem;color:var(--muted)">
        <strong style="color:var(--text)">${curTier.rate} ${escapeHtml(t("timeRewPerMin"))}</strong> •
        ${escapeHtml(t("timeRewEarned")(Number(state.quests?.timeRewardTotalUc || 0).toLocaleString(), Number(state.quests?.timeRewardMinutes || 0)))}
      </div>
      ${nextTier
        ? `<button id="shop-time-up-btn" class="btn btn-gold" type="button">${escapeHtml(t("timeRewUpgradeBtn")(nextTier.rate, nextTier.udCost))}</button>`
        : `<span class="home-pill is-ready">${escapeHtml(t("timeRewMaxed"))}</span>`}
    </div>
  `;

  wrap.querySelector("#shop-time-up-btn")?.addEventListener("click", buyNextTimeRewardUpgrade);
}

function initActiveTimeRewards() {
  const markActive = () => {
    timeRewLastActivityAt = Date.now();
    if (timeRewIsAfk) {
      timeRewIsAfk = false;
      renderTimeRewardUI();
    }
  };
  let lastMoveMark = 0;
  window.addEventListener("pointermove", () => {
    const now = Date.now();
    if (now - lastMoveMark > 1500) {
      lastMoveMark = now;
      markActive();
    }
  }, { passive: true });
  ["pointerdown", "keydown", "touchstart", "scroll", "wheel", "click"].forEach(ev => {
    window.addEventListener(ev, markActive, { passive: true });
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) markActive();
  });

  document.getElementById("home-time-upgrade-btn")?.addEventListener("click", buyNextTimeRewardUpgrade);

  setInterval(() => {
    if (!isAuthenticatedPlayer()) return;
    const idleMs = Date.now() - timeRewLastActivityAt;
    const isAfkNow = document.hidden || idleMs >= AFK_LIMIT_MS;
    if (document.hidden) return;
    const previousDate = state.quests.dailyDateMsk;
    ensureMskDailyFreshness();
    if (previousDate !== state.quests.dailyDateMsk) {
      renderTour();
      renderPacks();
      renderQuests();
      renderCollection();
    }
    timeRewIsAfk = isAfkNow;

    if (!isAfkNow) {
      timeRewSecAccum++;
      if (timeRewSecAccum >= 60) {
        timeRewSecAccum = 0;
        const tier = getCurrentTimeRewardTier();
        const paid = grantLimited(state.quests.dailyProgress, "timeUC", tier.rate, TIME_LIMIT);
        state.coins += paid;
        state.quests.timeRewardMinutes = Number(state.quests.timeRewardMinutes || 0) + 1;
        state.quests.timeRewardTotalUc = Number(state.quests.timeRewardTotalUc || 0) + paid;
        if (typeof trackUnitedPassAction === "function") {
          trackUnitedPassAction("activeMinutes", 1);
        }
        saveState();
        if (paid) { playCoin(); toast(t("timeRewToast")(paid)); }
      }
    }
    renderTimeRewardUI();
  }, 1000);

  renderTimeRewardUI();
  renderTimeUpgradeShop();
}

// ============================================================
// v3.7 ENGINE 2: UNITED PASS (BRAWL PASS ANALOG — 40 TIERS, 14 DAYS)
// Free / United Pass (4000 UC) / United Pass+ (6000 UC, or 2000 UC upgrade)
// Season 1: Jan 1 00:00 MSK -> Jan 14 23:59:59 MSK
// XP per tier: 1-10 = 250 XP, 11-30 = 450 XP, 31-40 = 600 XP (Total: 17,500 XP)
// Quests: Easy 150 XP / Medium 250 XP / Hard 350 XP
// XP Doubler: 1000 UC -> +1000 doubled XP
// ============================================================
const PASS_S1_START_MS = Date.parse("2027-01-01T00:00:00+03:00");
const PASS_SEASON_DAYS = 14;
const PASS_SEASON_MS = PASS_SEASON_DAYS * 24 * 60 * 60 * 1000;
const PASS_PRICE_STD = 4000;
const PASS_PRICE_PLUS = 6000;
const PASS_PRICE_UPGRADE = 2000;
const PASS_DOUBLER_COST_UC = 1000;
const PASS_DOUBLER_GRANT_XP = 1000;
const PASS_MODE_LOCAL_KEY = "ub_pass_admin_mode_v1";

let passAdminMode = localStorage.getItem(PASS_MODE_LOCAL_KEY) || "auto"; // "auto" | "force_on"
let passActiveSubTab = "track";

function getPassXpForLevel(lvl) {
  if (lvl <= 10) return 250;
  if (lvl <= 30) return 450;
  return 600;
}

const PASS_TOTAL_XP_40 = Array.from({ length: 40 }, (_, i) => getPassXpForLevel(i + 1)).reduce((a, b) => a + b, 0);

function computePassLevelInfo(totalXpRaw) {
  const totalXp = Math.max(0, Math.floor(Number(totalXpRaw) || 0));
  let level = 0;
  let rem = totalXp;
  for (let lv = 1; lv <= 40; lv++) {
    const need = getPassXpForLevel(lv);
    if (rem >= need) {
      rem -= need;
      level = lv;
    } else {
      return {
        level,
        xpInLevel: rem,
        xpNeeded: need,
        pct: Math.round((rem / need) * 100),
        totalXp,
        isMax: false
      };
    }
  }
  return {
    level: 40,
    xpInLevel: 600,
    xpNeeded: 600,
    pct: 100,
    totalXp,
    isMax: true
  };
}

function getUnitedPassSchedule(nowMs = Date.now()) {
  if (passAdminMode === "force_on") {
    const seasonNum = nowMs >= PASS_S1_START_MS
      ? Math.floor((nowMs - PASS_S1_START_MS) / PASS_SEASON_MS) + 1
      : 1;
    const endMs = nowMs >= PASS_S1_START_MS
      ? PASS_S1_START_MS + seasonNum * PASS_SEASON_MS
      : PASS_S1_START_MS + PASS_SEASON_MS;
    return {
      active: true,
      upcoming: false,
      seasonNum,
      seasonKey: `s${seasonNum}`,
      msRemaining: Math.max(0, endMs - nowMs),
      forced: true
    };
  }
  if (nowMs < PASS_S1_START_MS) {
    return {
      active: false,
      upcoming: true,
      seasonNum: 1,
      seasonKey: "s1",
      msRemaining: PASS_S1_START_MS - nowMs,
      forced: false
    };
  }
  const idx = Math.floor((nowMs - PASS_S1_START_MS) / PASS_SEASON_MS);
  const seasonNum = idx + 1;
  const endMs = PASS_S1_START_MS + seasonNum * PASS_SEASON_MS;
  return {
    active: true,
    upcoming: false,
    seasonNum,
    seasonKey: `s${seasonNum}`,
    msRemaining: Math.max(0, endMs - nowMs),
    forced: false
  };
}

function buildUnitedPassRewards() {
  const tiers = [];
  for (let lv = 1; lv <= 40; lv++) {
    // --- FREE TRACK ---
    let free;
    if (lv === 40) free = { type: "pack", packId: "legendary", icon: "🌟", label: "Легендарный пак" };
    else if (lv === 35) free = { type: "pack", packId: "mythic", icon: "🔴", label: "Мифический пак" };
    else if (lv === 30) free = { type: "random_card", rarity: "mythic", icon: "🃏", label: "Рандом Мифик карта" };
    else if (lv === 25) free = { type: "pack", packId: "epic", icon: "🟣", label: "Эпический пак" };
    else if (lv === 20) free = { type: "ud", amount: 5, icon: "💵", label: "+5 UD" };
    else if (lv === 15) free = { type: "random_card", rarity: "epic", icon: "🃏", label: "Рандом Эпик карта" };
    else if (lv === 10) free = { type: "pack", packId: "super_rare", icon: "🔵", label: "Сверхредкий пак" };
    else if (lv % 5 === 0) free = { type: "pack", packId: "rare", icon: "🟢", label: "Редкий пак" };
    else if (lv % 4 === 0) free = { type: "ud", amount: lv >= 24 ? 3 : 2, icon: "💵", label: `+${lv >= 24 ? 3 : 2} UD` };
    else if (lv % 3 === 0) {
      const rar = lv >= 27 ? "epic" : lv >= 12 ? "super_rare" : "rare";
      const lbl = rar === "epic" ? "Эпик карта" : rar === "super_rare" ? "Сверхред. карта" : "Редкая карта";
      free = { type: "random_card", rarity: rar, icon: "🃏", label: lbl };
    } else {
      const amt = 100 + Math.floor(lv / 5) * 50;
      free = { type: "uc", amount: amt, icon: "🪙", label: `+${amt} UC` };
    }

    // --- UNITED PASS TRACK (4,000 UC) ---
    let std;
    if (lv === 40) std = { type: "pack", packId: "elite", icon: "💎", label: "Элитный пак" };
    else if (lv === 35) std = { type: "pack", packId: "legendary", icon: "🌟", label: "Легендарный пак" };
    else if (lv === 30) std = { type: "random_card", rarity: "legendary", icon: "🌟", label: "Рандом Легендарка" };
    else if (lv === 25) std = { type: "pack", packId: "mythic", icon: "🔴", label: "Мифический пак" };
    else if (lv === 20) std = { type: "ud", amount: 15, icon: "💵", label: "+15 UD" };
    else if (lv === 15) std = { type: "pack", packId: "epic", icon: "🟣", label: "Эпический пак" };
    else if (lv === 10) std = { type: "random_card", rarity: "mythic", icon: "🃏", label: "Рандом Мифик карта" };
    else if (lv % 5 === 0) std = { type: "pack", packId: "epic", icon: "🟣", label: "Эпический пак" };
    else if (lv % 4 === 0) {
      const u = 4 + Math.floor(lv / 8) * 2;
      std = { type: "ud", amount: u, icon: "💵", label: `+${u} UD` };
    } else if (lv % 3 === 0) {
      const rar = lv >= 28 ? "mythic" : lv >= 15 ? "epic" : "super_rare";
      const lbl = rar === "mythic" ? "Мифик карта" : rar === "epic" ? "Эпик карта" : "Сверхред. карта";
      std = { type: "random_card", rarity: rar, icon: "🃏", label: lbl };
    } else if (lv % 2 === 0) {
      const pId = lv >= 22 ? "epic" : "super_rare";
      std = { type: "pack", packId: pId, icon: pId === "epic" ? "🟣" : "🔵", label: pId === "epic" ? "Эпический пак" : "Сверхредкий пак" };
    } else {
      const amt = 250 + Math.floor(lv / 5) * 75;
      std = { type: "uc", amount: amt, icon: "🪙", label: `+${amt} UC` };
    }

    // --- UNITED PASS+ TRACK (6,000 UC — EXTRA REWARDS!) ---
    let plus;
    if (lv === 40) plus = { type: "pack", packId: "ultra", icon: "🖤", label: "Ультра пак (10 карт)" };
    else if (lv === 35) plus = { type: "pack", packId: "elite", icon: "💎", label: "Элитный пак" };
    else if (lv === 30) plus = { type: "pack", packId: "legendary", icon: "🌟", label: "Легендарный пак" };
    else if (lv === 25) plus = { type: "ud", amount: 25, icon: "💵", label: "+25 UD" };
    else if (lv === 20) plus = { type: "random_card", rarity: "legendary", icon: "🌟", label: "Рандом Легендарка" };
    else if (lv === 15) plus = { type: "pack", packId: "mythic", icon: "🔴", label: "Мифический пак" };
    else if (lv === 10) plus = { type: "ud", amount: 15, icon: "💵", label: "+15 UD" };
    else if (lv % 5 === 0) plus = { type: "pack", packId: "mythic", icon: "🔴", label: "Мифический пак" };
    else if (lv % 4 === 0) {
      const u = 6 + Math.floor(lv / 8) * 3;
      plus = { type: "ud", amount: u, icon: "💵", label: `+${u} UD` };
    } else if (lv % 3 === 0) {
      const rar = lv >= 24 ? "legendary" : lv >= 12 ? "mythic" : "epic";
      const lbl = rar === "legendary" ? "Легендарка" : rar === "mythic" ? "Мифик карта" : "Эпик карта";
      plus = { type: "random_card", rarity: rar, icon: "🃏", label: lbl };
    } else if (lv % 2 === 0) {
      const pId = lv >= 26 ? "mythic" : "epic";
      plus = { type: "pack", packId: pId, icon: pId === "mythic" ? "🔴" : "🟣", label: pId === "mythic" ? "Мифический пак" : "Эпический пак" };
    } else {
      const amt = 400 + Math.floor(lv / 5) * 100;
      plus = { type: "uc", amount: amt, icon: "🪙", label: `+${amt} UC` };
    }

    tiers.push({ level: lv, xpCost: getPassXpForLevel(lv), free, std, plus });
  }
  return tiers;
}

const UNITED_PASS_TIERS = buildUnitedPassRewards();

// Pass Quests: Easy = 150 XP, Medium = 250 XP, Hard = 350 XP
// Divided into Free, United Pass (std), and United Pass+ (plus)
const UNITED_PASS_QUESTS = [
  // --- FREE DAILY QUESTS (reset 00:00 MSK) ---
  { id: "up_df_packs3",    tier: "free", scope: "daily",  diff: "easy", xp: 150, key: "packsOpened",   target: 3,   title: "Открытие паков",     desc: "Открой 3 любых пака сегодня" },
  { id: "up_df_min5",      tier: "free", scope: "daily",  diff: "easy", xp: 150, key: "activeMinutes", target: 5,   title: "Активность на сайте", desc: "Проведи 5 активных минут на сайте сегодня" },
  { id: "up_df_games2",    tier: "free", scope: "daily",  diff: "med",  xp: 250, key: "anyGamePlayed", target: 2,   title: "Сценическая практика", desc: "Сыграй 2 матча в любой мини-игре сегодня" },
  { id: "up_df_hits25",    tier: "free", scope: "daily",  diff: "med",  xp: 250, key: "dropHits",      target: 25,  title: "Ритм-серия",         desc: "Попади 25 раз по нотам в 12 Points Drop" },
  { id: "up_df_wins2",     tier: "free", scope: "daily",  diff: "hard", xp: 350, key: "anyGameWon",    target: 2,   title: "Двойная победа",     desc: "Выиграй 2 раза в мини-играх (Drop / Эфир / Драфт)" },
  // --- FREE SEASON QUESTS (14 days) ---
  { id: "up_sf_packs15",   tier: "free", scope: "season", diff: "easy", xp: 150, key: "packsOpened",   target: 15,  title: "Коллекционер сезона", desc: "Открой 15 паков за сезон United Pass" },
  { id: "up_sf_evo2",      tier: "free", scope: "season", diff: "med",  xp: 250, key: "upgradesToday", target: 2,   title: "Эволюция сезона",    desc: "Выполни 2 эволюции карточек за сезон" },
  { id: "up_sf_wins10",    tier: "free", scope: "season", diff: "hard", xp: 350, key: "anyGameWon",    target: 10,  title: "Звезда 14 дней",     desc: "Одержи 10 побед в мини-играх за сезон" },
  { id: "up_sf_min60",     tier: "free", scope: "season", diff: "hard", xp: 350, key: "activeMinutes", target: 60,  title: "Час активности",     desc: "Проведи 60 активных минут на сайте за сезон" },

  // --- UNITED PASS EXTRA QUESTS (4,000 UC & Pass+) ---
  { id: "up_dp_free10",    tier: "std",  scope: "daily",  diff: "easy", xp: 150, key: "freeDrops",     target: 10,  title: "[Pass] Бесплатный бум", desc: "Забери 10 бесплатных паков сегодня" },
  { id: "up_dp_blind1",    tier: "std",  scope: "daily",  diff: "med",  xp: 250, key: "blindPlayed",   target: 1,   title: "[Pass] Слепой эфир",   desc: "Сыграй 1 эфир в «Слепом эфире» сегодня" },
  { id: "up_dp_draftwin1", tier: "std",  scope: "daily",  diff: "hard", xp: 350, key: "draftWon",      target: 1,   title: "[Pass] Кубок драфта",  desc: "Выиграй 1 кубок в «Драфте финала» сегодня" },
  { id: "up_sp_paid5",     tier: "std",  scope: "season", diff: "med",  xp: 250, key: "paidDrops",     target: 5,   title: "[Pass] Премиум-сезон", desc: "Купи 5 платных паков в магазине за сезон" },
  { id: "up_sp_cards25",   tier: "std",  scope: "season", diff: "hard", xp: 350, key: "cardsPulled",   target: 25,  title: "[Pass] Охотник за картами", desc: "Получи 25 карточек из паков за сезон" },

  // --- UNITED PASS+ EXCLUSIVE QUESTS (6,000 UC) ---
  { id: "up_dpl_min15",    tier: "plus", scope: "daily",  diff: "med",  xp: 250, key: "activeMinutes", target: 15,  title: "[Pass+] Марафонец",   desc: "Проведи 15 активных минут на сайте сегодня" },
  { id: "up_dpl_wins3",    tier: "plus", scope: "daily",  diff: "hard", xp: 350, key: "anyGameWon",    target: 3,   title: "[Pass+] Хет-трик",    desc: "Одержи 3 победы в мини-играх сегодня" },
  { id: "up_spl_hits150",  tier: "plus", scope: "season", diff: "hard", xp: 350, key: "dropHits",      target: 150, title: "[Pass+] Ритм-машина", desc: "Попади 150 нот в 12 Points Drop за сезон" },
  { id: "up_spl_evo5",     tier: "plus", scope: "season", diff: "hard", xp: 350, key: "upgradesToday", target: 5,   title: "[Pass+] Алхимик",     desc: "Выполни 5 эволюций карточек за сезон" }
];

function ensureUnitedPassState() {
  ensureMskDailyFreshness();
  const sched = getUnitedPassSchedule();
  const { dateKey } = getMoscowNowParts();

  if (!state.quests.unitedPass || typeof state.quests.unitedPass !== "object") {
    state.quests.unitedPass = {};
  }
  const p = state.quests.unitedPass;
  if (p.seasonKey !== sched.seasonKey) {
    p.seasonKey = sched.seasonKey;
    p.xp = 0;
    p.tierOwned = "free"; // "free" | "std" | "plus"
    p.claimedRewards = {}; // e.g. "free_1": true
    p.seasonProgress = {};
    p.seasonClaimed = [];
    p.dailyDateMsk = dateKey;
    p.dailyProgress = {};
    p.dailyClaimed = [];
  }
  if (p.dailyDateMsk !== dateKey) {
    p.dailyDateMsk = dateKey;
    p.dailyProgress = {};
    p.dailyClaimed = [];
  }
  if (typeof p.xpDoubler !== "number") p.xpDoubler = 0;
  if (!p.claimedRewards) p.claimedRewards = {};
  if (!p.seasonProgress) p.seasonProgress = {};
  if (!Array.isArray(p.seasonClaimed)) p.seasonClaimed = [];
  if (!p.dailyProgress) p.dailyProgress = {};
  if (!Array.isArray(p.dailyClaimed)) p.dailyClaimed = [];
  if (!p.tierOwned) p.tierOwned = "free";
  return p;
}

function hasPassTierAccess(requiredTier, ownedTier) {
  if (requiredTier === "free") return true;
  if (requiredTier === "std") return ownedTier === "std" || ownedTier === "plus";
  if (requiredTier === "plus") return ownedTier === "plus";
  return false;
}

function trackUnitedPassAction(key, amount = 1) {
  const sched = getUnitedPassSchedule();
  if (!sched.active) return;
  const p = ensureUnitedPassState();
  const inc = (k, v) => {
    p.dailyProgress[k] = (p.dailyProgress[k] || 0) + v;
    p.seasonProgress[k] = (p.seasonProgress[k] || 0) + v;
  };
  inc(key, amount);
  if (key === "dropPlayed" || key === "blindPlayed" || key === "draftPlayed") {
    inc("anyGamePlayed", amount);
  }
  if (key === "dropWon" || key === "blindWon" || key === "draftWon") {
    inc("anyGameWon", amount);
  }
  updateUnitedPassNotifDot();
}

function grantUnitedPassXp(baseXp) {
  const p = ensureUnitedPassState();
  const doublerPool = Math.max(0, Math.floor(p.xpDoubler || 0));
  const bonus = Math.min(baseXp, doublerPool);
  p.xpDoubler = Math.max(0, doublerPool - bonus);
  p.xp = Math.min(PASS_TOTAL_XP_40, (p.xp || 0) + baseXp + bonus);
  return { base: baseXp, bonus };
}

function countUnitedPassClaimable() {
  const sched = getUnitedPassSchedule();
  if (!sched.active) return { rewards: 0, quests: 0 };
  const p = ensureUnitedPassState();
  const info = computePassLevelInfo(p.xp);
  let rewards = 0;
  for (let lv = 1; lv <= info.level; lv++) {
    ["free", "std", "plus"].forEach(tr => {
      if (hasPassTierAccess(tr, p.tierOwned) && !p.claimedRewards[`${tr}_${lv}`]) rewards++;
    });
  }
  let quests = 0;
  UNITED_PASS_QUESTS.forEach(q => {
    if (!hasPassTierAccess(q.tier, p.tierOwned)) return;
    const claimed = q.scope === "daily" ? p.dailyClaimed.includes(q.id) : p.seasonClaimed.includes(q.id);
    const val = q.scope === "daily" ? (p.dailyProgress[q.key] || 0) : (p.seasonProgress[q.key] || 0);
    if (!claimed && val >= q.target) quests++;
  });
  return { rewards, quests };
}

function updateUnitedPassNotifDot() {
  const dot = document.getElementById("pass-notif");
  const { rewards, quests } = countUnitedPassClaimable();
  const hasAny = (rewards + quests) > 0;
  if (dot) dot.classList.toggle("visible", hasAny);
  document.getElementById("mob-pass-dot")?.classList.toggle("visible", hasAny);
  syncDrawerNotifDot();
}

function grantPassRewardPayload(rew, { silent = false } = {}) {
  if (!rew) return;
  if (rew.type === "uc") {
    state.coins += rew.amount;
  } else if (rew.type === "ud") {
    state.ud = Number(((state.ud || 0) + rew.amount).toFixed(2));
  } else if (rew.type === "pack") {
    if (!Array.isArray(state.packInventory)) state.packInventory = [];
    state.packInventory.push(rew.packId);
  } else if (rew.type === "random_card") {
    let pool = ALL_CARDS.filter(c => (c.baseRarity || c.rarity) === rew.rarity);
    if (!pool.length) pool = ALL_CARDS;
    const picked = pool[Math.floor(Math.random() * pool.length)];
    if (picked) {
      state.collection.push(picked.id);
      if (!silent) {
        const eff = getEffectiveCard(picked);
        if (rew.rarity === "legendary") {
          triggerWalkout(eff, { title: "🎖 UNITED PASS • ЛЕГЕНДАРКА! 🌟", ultra: false });
        }
        toast(`🃏 United Pass: получена карта ${picked.artist} — ${picked.song} (${getRarityLabel(rew.rarity)})!`);
      }
    }
  }
}

function claimSinglePassReward(track, lv) {
  if (!requireAuthenticated()) return;
  const sched = getUnitedPassSchedule();
  if (!sched.active) return toast(t("passNotStartedToast"));
  const p = ensureUnitedPassState();
  const info = computePassLevelInfo(p.xp);
  if (lv > info.level) return;
  if (!hasPassTierAccess(track, p.tierOwned)) {
    return toast(track === "plus" ? t("passLockedPlus") : t("passLockedTier"));
  }
  const key = `${track}_${lv}`;
  if (p.claimedRewards[key]) return;
  const tierObj = UNITED_PASS_TIERS[lv - 1];
  const rew = tierObj?.[track];
  if (!rew) return;

  p.claimedRewards[key] = true;
  grantPassRewardPayload(rew, { silent: false });
  saveState();
  if (rew.type === "pack" && (rew.packId === "ultra" || rew.packId === "elite" || rew.packId === "legendary")) {
    playGoldWalkout();
  } else {
    playCoin();
  }
  if (rew.type !== "random_card") {
    toast(t("passClaimedRewardToast")(rew.label));
  }
  renderUnitedPassPage();
}

function claimAllPassRewards() {
  if (!requireAuthenticated()) return;
  const sched = getUnitedPassSchedule();
  if (!sched.active) return toast(t("passNotStartedToast"));
  const p = ensureUnitedPassState();
  const info = computePassLevelInfo(p.xp);
  let count = 0;
  for (let lv = 1; lv <= info.level; lv++) {
    const tierObj = UNITED_PASS_TIERS[lv - 1];
    ["free", "std", "plus"].forEach(tr => {
      const key = `${tr}_${lv}`;
      if (hasPassTierAccess(tr, p.tierOwned) && !p.claimedRewards[key]) {
        p.claimedRewards[key] = true;
        grantPassRewardPayload(tierObj[tr], { silent: true });
        count++;
      }
    });
  }
  if (!count) return;
  saveState();
  playWin();
  renderCollection();
  renderUnitedPassPage();
  toast(`🎁 Получено наград United Pass: ${count}!`);
}

function buyUnitedPassTier(targetTier) {
  if (!requireAuthenticated()) return;
  const sched = getUnitedPassSchedule();
  if (!sched.active) return toast(t("passNotStartedToast"));
  const p = ensureUnitedPassState();

  const passPrices = getPassEffectivePrices();
  if (targetTier === "std") {
    if (p.tierOwned === "std" || p.tierOwned === "plus") return;
    if (state.coins < passPrices.std) return toast(t("notEnoughCoins")(`${passPrices.std} UC`));
    state.coins -= passPrices.std;
    p.tierOwned = "std";
    saveState();
    playWin();
    renderUnitedPassPage();
    toast(t("passBoughtStdToast"));
  } else if (targetTier === "plus") {
    if (p.tierOwned === "plus") return;
    const cost = p.tierOwned === "std" ? passPrices.upgrade : passPrices.plus;
    if (state.coins < cost) return toast(t("notEnoughCoins")(`${cost} UC`));
    state.coins -= cost;
    p.tierOwned = "plus";
    saveState();
    playGoldWalkout();
    renderUnitedPassPage();
    toast(t("passBoughtPlusToast"));
  }
}

function buyUnitedPassDoubler() {
  if (!requireAuthenticated()) return;
  const p = ensureUnitedPassState();
  if (state.coins < PASS_DOUBLER_COST_UC) {
    return toast(t("notEnoughCoins")(`${PASS_DOUBLER_COST_UC} UC`));
  }
  state.coins -= PASS_DOUBLER_COST_UC;
  p.xpDoubler = (p.xpDoubler || 0) + PASS_DOUBLER_GRANT_XP;
  saveState();
  playCoin();
  renderUnitedPassPage();
  toast(t("passDoublerToast"));
}

function updateUnitedPassCountdowns() {
  const sched = getUnitedPassSchedule();
  const cdStr = formatCountdownDuration(sched.msRemaining);
  const p = ensureUnitedPassState();
  const info = computePassLevelInfo(p.xp);

  // Home Page United Pass Banner
  const hStatus = document.getElementById("home-pass-status-pill");
  const hSeason = document.getElementById("home-pass-season-pill");
  const hTimerLbl = document.getElementById("home-pass-timer-lbl");
  const hCd = document.getElementById("home-pass-countdown");
  const hProgWrap = document.getElementById("home-pass-prog-wrap");
  const hBarFill = document.getElementById("home-pass-bar-fill");
  const hProgTxt = document.getElementById("home-pass-prog-txt");
  const hTierBadge = document.getElementById("home-pass-tier-badge");

  if (hStatus) {
    hStatus.textContent = sched.active ? t("passActiveTag") : t("passUpcomingTag");
    hStatus.className = `pass-pill ${sched.active ? "is-active" : "is-upcoming"}`;
  }
  if (hSeason) hSeason.textContent = t("passSeasonFmt")(sched.seasonNum);
  if (hTimerLbl) hTimerLbl.textContent = sched.active ? t("passEndsIn") : t("passStartsIn");
  if (hCd) hCd.textContent = cdStr;
  if (hTierBadge) {
    hTierBadge.textContent = p.tierOwned === "plus" ? "United Pass+" : p.tierOwned === "std" ? "United Pass" : "Free / Pass / Pass+";
  }
  if (hProgWrap) {
    hProgWrap.style.display = sched.active ? "flex" : "none";
    if (hBarFill) hBarFill.style.width = `${Math.round((info.level / 40) * 100)}%`;
    if (hProgTxt) hProgTxt.textContent = `${t("passLvlLbl")} ${info.level} / 40 (${info.xpInLevel}/${info.xpNeeded} XP)`;
  }

  // Pass Page Hero Clock
  const pStatus = document.getElementById("pass-status-pill");
  const pSeason = document.getElementById("pass-season-pill");
  const pTimerLbl = document.getElementById("pass-timer-lbl");
  const pCd = document.getElementById("pass-countdown-clock");
  if (pStatus) {
    pStatus.textContent = sched.active ? t("passActiveTag") : t("passUpcomingTag");
    pStatus.className = `pass-pill ${sched.active ? "is-active" : "is-upcoming"}`;
  }
  if (pSeason) pSeason.textContent = t("passSeasonFmt")(sched.seasonNum);
  if (pTimerLbl) pTimerLbl.textContent = sched.active ? t("passEndsIn") : t("passStartsIn");
  if (pCd) pCd.textContent = cdStr;
}

function syncUnitedPassUI() {
  updateUnitedPassCountdowns();
  updateUnitedPassNotifDot();
  if (document.getElementById("sec-pass")?.classList.contains("active")) {
    renderUnitedPassPage();
  }
  if (document.getElementById("sec-admin")?.classList.contains("active")) {
    renderAdminUnitedPassCard();
  }
}

function renderAdminUnitedPassCard() {
  const stEl = document.getElementById("adm-pass-status-text");
  const pill = document.getElementById("adm-pass-info-pill");
  if (!stEl || !pill) return;
  const sched = getUnitedPassSchedule();
  const p = ensureUnitedPassState();
  const info = computePassLevelInfo(p.xp);
  stEl.textContent = passAdminMode === "force_on"
    ? "🟢 ВКЛЮЧЁН ВРУЧНУЮ (режим теста, активен сейчас)"
    : sched.active
      ? "🟢 АКТИВЕН по расписанию (14 дней)"
      : "⏳ ОЖИДАНИЕ СТАРТА (авто-запуск 1 января в 00:00 МСК)";
  pill.textContent = `Ур. ${info.level} / 40 • ${info.totalXp} XP • Удвоитель: ${p.xpDoubler || 0}`;
  document.getElementById("adm-pass-force-on-btn")?.classList.toggle("is-active-mode", passAdminMode === "force_on");
  document.getElementById("adm-pass-auto-btn")?.classList.toggle("is-active-mode", passAdminMode === "auto");
}

function renderUnitedPassPage() {
  const sched = getUnitedPassSchedule();
  const p = ensureUnitedPassState();
  const info = computePassLevelInfo(p.xp);

  updateUnitedPassCountdowns();

  const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  setTxt("pass-cur-lvl", `${info.level} / 40`);
  setTxt("pass-cur-xp", info.isMax ? "MAX" : `${info.xpInLevel} / ${info.xpNeeded}`);
  setTxt("pass-doubler-stat", `${(p.xpDoubler || 0).toLocaleString()} XP`);
  setTxt("pass-total-xp-lbl", `${info.totalXp.toLocaleString()} / ${PASS_TOTAL_XP_40.toLocaleString()} XP`);
  setTxt("pass-doubler-left", t("passDoublerLeft")((p.xpDoubler || 0).toLocaleString()));
  const fill = document.getElementById("pass-xp-fill");
  if (fill) fill.style.width = `${info.pct}%`;

  // Tier Buy Buttons
  const stdBadge = document.getElementById("pass-std-badge");
  const stdBtn = document.getElementById("pass-buy-std-btn");
  const plusBadge = document.getElementById("pass-plus-badge");
  const plusBtn = document.getElementById("pass-buy-plus-btn");

  const hasStd = p.tierOwned === "std" || p.tierOwned === "plus";
  const hasPlus = p.tierOwned === "plus";

  const passPrices = getPassEffectivePrices();
  const hasPassSale = passPrices.discountPct > 0;
  if (stdBadge) {
    stdBadge.textContent = hasStd ? t("passOwnedBadge") : (hasPassSale ? `${passPrices.std.toLocaleString()} UC (-${passPrices.discountPct}%)` : "4 000 UC");
    stdBadge.className = `pass-tier-badge ${hasStd ? "is-active" : ""}`;
  }
  if (stdBtn) {
    stdBtn.disabled = hasStd || !sched.active;
    stdBtn.textContent = hasStd ? t("passOwnedBadge") : (hasPassSale ? `United Pass — ${passPrices.std.toLocaleString()} UC (-${passPrices.discountPct}%)` : t("passBuyStdBtn"));
  }
  if (plusBadge) {
    const plusCostNow = hasStd ? passPrices.upgrade : passPrices.plus;
    plusBadge.textContent = hasPlus ? t("passOwnedBadge") : (hasPassSale ? `${plusCostNow.toLocaleString()} UC (-${passPrices.discountPct}%)` : (hasStd ? "2 000 UC" : "6 000 UC"));
    plusBadge.className = `pass-tier-badge ${hasPlus ? "is-active" : "is-gold"}`;
  }
  if (plusBtn) {
    const plusCostNow = hasStd ? passPrices.upgrade : passPrices.plus;
    plusBtn.disabled = hasPlus || !sched.active;
    plusBtn.textContent = hasPlus
      ? t("passOwnedBadge")
      : (hasPassSale
          ? `United Pass+ — ${plusCostNow.toLocaleString()} UC (-${passPrices.discountPct}%)`
          : (hasStd ? t("passUpgradePlusBtn") : t("passBuyPlusBtn")));
  }

  // Claim All button
  const { rewards } = countUnitedPassClaimable();
  const claimAllBtn = document.getElementById("pass-claim-all-btn");
  if (claimAllBtn) {
    claimAllBtn.style.display = rewards > 0 ? "inline-flex" : "none";
    claimAllBtn.textContent = `${t("passClaimAllBtn")} (${rewards})`;
  }

  // Sub-tab visibility
  const trackView = document.getElementById("pass-view-track");
  const questsView = document.getElementById("pass-view-quests");
  if (trackView) trackView.style.display = passActiveSubTab === "track" ? "block" : "none";
  if (questsView) questsView.style.display = passActiveSubTab === "quests" ? "block" : "none";

  // Render 40-Tier Matrix (Header Row + Pass+ Row + United Pass Row + Free Row)
  const grid = document.getElementById("pass-track-grid");
  if (grid && passActiveSubTab === "track") {
    const frag = document.createDocumentFragment();

    // Row 0: Tier headers
    const corner = document.createElement("div");
    corner.className = "pass-row-lbl";
    corner.innerHTML = `<span>${escapeHtml(t("passLvlLbl"))}</span><span style="font-size:0.62rem;color:var(--muted)">1–40</span>`;
    frag.appendChild(corner);

    UNITED_PASS_TIERS.forEach(tr => {
      const h = document.createElement("div");
      h.className = `pass-tier-head-cell ${tr.level <= info.level ? "is-reached" : ""} ${tr.level === 40 ? "is-final" : ""}`;
      h.innerHTML = `<strong>${tr.level}</strong><span>${tr.xpCost} XP</span>`;
      frag.appendChild(h);
    });

    const addTrackRow = (trackKey, rowTitle, rowClass) => {
      const lbl = document.createElement("div");
      lbl.className = `pass-row-lbl ${rowClass}`;
      lbl.textContent = rowTitle;
      frag.appendChild(lbl);

      UNITED_PASS_TIERS.forEach(tr => {
        const rew = tr[trackKey];
        const unlockedLvl = sched.active && tr.level <= info.level;
        const hasAccess = hasPassTierAccess(trackKey, p.tierOwned);
        const claimed = Boolean(p.claimedRewards[`${trackKey}_${tr.level}`]);
        const ready = unlockedLvl && hasAccess && !claimed;

        const cell = document.createElement("div");
        cell.className = `pass-rew-cell ${!hasAccess ? "is-locked-pass" : ""} ${ready ? "is-ready" : ""} ${claimed ? "is-claimed" : ""} ${tr.level === 40 ? "is-final-tier" : ""}`;
        const stateTxt = claimed
          ? "✓ Получено"
          : ready
            ? "ЗАБРАТЬ"
            : !hasAccess
              ? (trackKey === "plus" ? "🔒 Pass+" : "🔒 Pass")
              : `Ур. ${tr.level}`;
        cell.innerHTML = `
          <div class="pass-rew-icon">${rew.icon}</div>
          <div class="pass-rew-label">${escapeHtml(rew.label)}</div>
          <span class="pass-rew-state">${stateTxt}</span>
        `;
        if (ready) {
          cell.addEventListener("click", () => claimSinglePassReward(trackKey, tr.level));
        }
        frag.appendChild(cell);
      });
    };

    addTrackRow("plus", t("passPlusName"), "is-plus");
    addTrackRow("std", t("passStdName"), "is-std");
    addTrackRow("free", t("passFreeName"), "is-free");

    grid.innerHTML = "";
    grid.appendChild(frag);
  }

  // Render United Pass Quests
  const qWrap = document.getElementById("pass-quests-container");
  if (qWrap && passActiveSubTab === "quests") {
    const groups = [
      { key: "free", title: `🟢 ${t("passFreeName")} — Квесты (150 / 250 / 350 XP)` },
      { key: "std",  title: `🔵 ${t("passStdName")} — Доп. квесты (нужен United Pass)` },
      { key: "plus", title: `👑 ${t("passPlusName")} — Эксклюзивные квесты (нужен United Pass+)` }
    ];

    const frag = document.createDocumentFragment();
    groups.forEach(grp => {
      const hasAccess = hasPassTierAccess(grp.key, p.tierOwned);
      const sec = document.createElement("div");
      sec.className = "pass-quest-group";
      sec.innerHTML = `
        <div class="pass-quest-group-head">
          <h3 class="quests-group-title" style="margin:0">${escapeHtml(grp.title)}</h3>
          ${!hasAccess ? `<span class="home-pill">${escapeHtml(grp.key === "plus" ? t("passLockedPlus") : t("passLockedTier"))}</span>` : ""}
        </div>
        <div class="quests-grid"></div>
      `;
      const qGrid = sec.querySelector(".quests-grid");

      UNITED_PASS_QUESTS.filter(q => q.tier === grp.key).forEach(q => {
        const cur = q.scope === "daily" ? (p.dailyProgress[q.key] || 0) : (p.seasonProgress[q.key] || 0);
        const clamped = Math.min(q.target, cur);
        const claimed = q.scope === "daily" ? p.dailyClaimed.includes(q.id) : p.seasonClaimed.includes(q.id);
        const ready = sched.active && hasAccess && !claimed && cur >= q.target;
        const pct = Math.round((clamped / q.target) * 100);
        const diffCls = q.diff === "easy" ? "is-easy" : q.diff === "med" ? "is-med" : "is-hard";
        const diffLbl = q.diff === "easy" ? t("passQuestEasy") : q.diff === "med" ? t("passQuestMed") : t("passQuestHard");
        const scopeTag = q.scope === "daily" ? "МСК день" : "Сезон 14д";

        const card = document.createElement("div");
        card.className = `quest-card ${ready ? "ready" : ""} ${claimed ? "claimed" : ""} ${!hasAccess ? "is-pass-locked" : ""}`;
        card.innerHTML = `
          <div class="quest-top">
            <div>
              <span class="pass-quest-diff ${diffCls}">${escapeHtml(diffLbl)} • ${scopeTag}</span>
              <div class="quest-title">${escapeHtml(q.title)}</div>
              <div class="quest-desc">${escapeHtml(q.desc)}</div>
            </div>
            <span class="quest-reward">+${q.xp} XP</span>
          </div>
          <div class="quest-bar-track"><div class="quest-bar-fill" style="width:${pct}%"></div></div>
          <div class="quest-footer">
            <span>${escapeHtml(t("questProgress"))}: <strong>${clamped} / ${q.target}</strong></span>
            ${claimed
              ? `<span style="color:#86efac;font-weight:800">✓ ${escapeHtml(t("questClaimed"))}</span>`
              : !sched.active
                ? `<span>⏳ 01.01</span>`
                : !hasAccess
                  ? `<span>🔒 ${escapeHtml(grp.key === "plus" ? "Pass+" : "Pass")}</span>`
                  : ready
                    ? `<button class="btn btn-sm btn-success" type="button">+${q.xp} XP</button>`
                    : `<span>${escapeHtml(t("questInProgress"))}</span>`}
          </div>
        `;

        card.querySelector("button")?.addEventListener("click", () => {
          if (!requireAuthenticated()) return;
          if (q.scope === "daily") p.dailyClaimed.push(q.id);
          else p.seasonClaimed.push(q.id);
          const { base, bonus } = grantUnitedPassXp(q.xp);
          saveState();
          playCoin();
          renderUnitedPassPage();
          toast(t("passXpGainedToast")(base, bonus));
        });

        qGrid.appendChild(card);
      });

      frag.appendChild(sec);
    });

    qWrap.innerHTML = "";
    qWrap.appendChild(frag);
  }
}

function bindUnitedPass() {
  document.getElementById("pass-buy-std-btn")?.addEventListener("click", () => buyUnitedPassTier("std"));
  document.getElementById("pass-buy-plus-btn")?.addEventListener("click", () => buyUnitedPassTier("plus"));
  document.getElementById("pass-buy-doubler-btn")?.addEventListener("click", buyUnitedPassDoubler);
  document.getElementById("pass-claim-all-btn")?.addEventListener("click", claimAllPassRewards);

  document.querySelectorAll("[data-pass-subtab]").forEach(btn => {
    btn.addEventListener("click", () => {
      passActiveSubTab = btn.dataset.passSubtab;
      document.querySelectorAll("[data-pass-subtab]").forEach(b => {
        b.classList.toggle("btn-primary", b.dataset.passSubtab === passActiveSubTab);
      });
      renderUnitedPassPage();
    });
  });

  // Admin Pass Controls
  document.getElementById("adm-pass-force-on-btn")?.addEventListener("click", () => {
    if (!isAdminUser()) return;
    passAdminMode = "force_on";
    localStorage.setItem(PASS_MODE_LOCAL_KEY, passAdminMode);
    syncUnitedPassUI();
    renderAdminUnitedPassCard();
    toast("🟢 United Pass включён вручную для теста!");
  });
  document.getElementById("adm-pass-auto-btn")?.addEventListener("click", () => {
    if (!isAdminUser()) return;
    passAdminMode = "auto";
    localStorage.setItem(PASS_MODE_LOCAL_KEY, passAdminMode);
    syncUnitedPassUI();
    renderAdminUnitedPassCard();
    toast("🕒 United Pass переведён в авто-режим (старт 01.01 00:00 МСК).");
  });
  document.getElementById("adm-pass-grant-std-self")?.addEventListener("click", () => {
    if (!isAdminUser()) return;
    const p = ensureUnitedPassState();
    p.tierOwned = "std";
    saveState();
    playWin();
    renderAdminUnitedPassCard();
    toast("🎖 Себе выдан United Pass!");
  });
  document.getElementById("adm-pass-grant-plus-self")?.addEventListener("click", () => {
    if (!isAdminUser()) return;
    const p = ensureUnitedPassState();
    p.tierOwned = "plus";
    saveState();
    playGoldWalkout();
    renderAdminUnitedPassCard();
    toast("👑 Себе выдан United Pass+!");
  });
  document.getElementById("adm-pass-add-xp-btn")?.addEventListener("click", () => {
    if (!isAdminUser()) return;
    const { base, bonus } = grantUnitedPassXp(1000);
    saveState();
    renderAdminUnitedPassCard();
    toast(t("passXpGainedToast")(base, bonus));
  });
  document.getElementById("adm-pass-reset-btn")?.addEventListener("click", () => {
    if (!isAdminUser()) return;
    state.quests.unitedPass = null;
    ensureUnitedPassState();
    saveState();
    renderAdminUnitedPassCard();
    toast("↺ Прогресс United Pass сброшен.");
  });

  setInterval(() => {
    updateUnitedPassCountdowns();
  }, 1000);

  syncUnitedPassUI();
}

initActiveTimeRewards();
bindUnitedPass();


// ============================================================
// v3.8 ENGINE 1: ULTRA-FLUID MOTION ANIMATIONS ENGINE
// 3D Tilt + Dynamic Liquid Glare + Click Shockwave Ripples + Staggered Wave
// ============================================================
function triggerMotionWave(rootEl) {
  if (!rootEl || document.body.dataset.motionFx !== "1") return;
  const targets = rootEl.querySelectorAll(
    ".home-card, .pack-box, .ud-bundle-card, .pass-tier-card, .quest-card, .ny-milestone-card, .cb-set-card, .tusc-card, .admin-panel-card"
  );
  targets.forEach((el, idx) => {
    if (idx > 24) return;
    el.style.setProperty("--stagger-i", String(idx));
    el.classList.remove("motion-wave");
    void el.offsetWidth;
    el.classList.add("motion-wave");
    el.addEventListener("animationend", () => el.classList.remove("motion-wave"), { once: true });
  });
}

function initMotionEngine() {
  const TILT_SEL = ".tusc-card, .pack-box, .home-card, .pass-tier-card, .ud-bundle-card";
  let activeTiltEl = null;

  document.addEventListener("pointermove", (e) => {
    if (document.body.dataset.motionFx !== "1") return;
    if (e.pointerType === "touch") return;
    const target = e.target.closest?.(TILT_SEL);

    if (activeTiltEl && activeTiltEl !== target) {
      activeTiltEl.classList.remove("fx-tilt-active");
      activeTiltEl.style.removeProperty("--tilt-x");
      activeTiltEl.style.removeProperty("--tilt-y");
      activeTiltEl = null;
    }
    if (!target) return;

    const rect = target.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    const maxDeg = target.classList.contains("tusc-card") ? 11 : 5.5;
    const rx = ((0.5 - py) * maxDeg).toFixed(2);
    const ry = ((px - 0.5) * maxDeg).toFixed(2);

    target.classList.add("fx-tilt-active");
    target.style.setProperty("--tilt-x", `${rx}deg`);
    target.style.setProperty("--tilt-y", `${ry}deg`);
    target.style.setProperty("--glare-x", `${(px * 100).toFixed(1)}%`);
    target.style.setProperty("--glare-y", `${(py * 100).toFixed(1)}%`);
    activeTiltEl = target;
  }, { passive: true });

  document.addEventListener("pointerleave", () => {
    if (activeTiltEl) {
      activeTiltEl.classList.remove("fx-tilt-active");
      activeTiltEl = null;
    }
  }, true);

  // Tactile click shockwave ripple on buttons & nav tabs
  document.addEventListener("pointerdown", (e) => {
    if (document.body.dataset.motionFx !== "1") return;
    const btn = e.target.closest?.(".btn:not(:disabled), .nav-btn, .mob-nav-btn");
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const rip = document.createElement("span");
    rip.className = "fx-ripple";
    rip.style.left = `${e.clientX - rect.left}px`;
    rip.style.top = `${e.clientY - rect.top}px`;
    btn.appendChild(rip);
    setTimeout(() => rip.remove(), 600);
  }, { passive: true });
}

// ============================================================
// v3.8 ENGINE 2: GIFT ACTIVATION LINKS & QR CODE GENERATOR + PLAYER CLAIM
// ============================================================
const GIFT_LINKS_LOCAL_KEY = "ub_gift_links_local_v1";
const GIFT_PENDING_SESSION_KEY = "ub_pending_gift_token_v1";

let currentAdminGiftLink = null;
let currentClaimCandidate = null;
let adminGiftLinksCache = [];

function loadLocalGiftLinksDB() {
  try {
    const arr = JSON.parse(localStorage.getItem(GIFT_LINKS_LOCAL_KEY) || "[]");
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function saveLocalGiftLinksDB(list) {
  try {
    localStorage.setItem(GIFT_LINKS_LOCAL_KEY, JSON.stringify(list.slice(0, 60)));
  } catch {}
}

function generateGiftCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "UB-";
  for (let i = 0; i < 8; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function encodeFallbackGiftPayload(linkObj) {
  try {
    const compact = {
      c: linkObj.code,
      l: linkObj.label || "",
      k: linkObj.prize_kind,
      t: linkObj.prize_type,
      a: Number(linkObj.prize_amount || 1),
      m: Number(linkObj.max_claims || 1),
      e: Date.parse(linkObj.expires_at)
    };
    const json = JSON.stringify(compact);
    const bytes = new TextEncoder().encode(json);
    let bin = "";
    bytes.forEach(b => { bin += String.fromCharCode(b); });
    return "TK1_" + btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  } catch {
    return linkObj.code;
  }
}

function decodeFallbackGiftPayload(token) {
  try {
    const s = String(token || "").trim();
    if (!s.startsWith("TK1_")) return null;
    const b64 = s.slice(4).replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const obj = JSON.parse(new TextDecoder().decode(bytes));
    if (!obj || !obj.c || !obj.k || !obj.t) return null;
    return {
      code: obj.c,
      label: obj.l || "",
      prize_kind: obj.k,
      prize_type: obj.t,
      prize_amount: Number(obj.a || 1),
      max_claims: Number(obj.m || 1),
      claimed_count: 0,
      expires_at: new Date(Number(obj.e || 0)).toISOString(),
      is_active: true,
      _isTokenFallback: true
    };
  } catch {
    return null;
  }
}

function buildGiftShareUrl(linkObj, { useFallbackToken = false } = {}) {
  const origin = (window.location.origin && window.location.origin !== "null")
    ? window.location.origin
    : "https://theunitedbattle.vercel.app";
  const param = useFallbackToken ? encodeFallbackGiftPayload(linkObj) : linkObj.code;
  return `${origin}/?gift=${encodeURIComponent(param)}`;
}

function describeGiftPrize(linkObj) {
  if (!linkObj) return { icon: "🎁", title: "Приз" };
  const kind = linkObj.prize_kind;
  const pType = linkObj.prize_type;
  const amt = Number(linkObj.prize_amount || 1);

  if (kind === "pack") {
    const pack = PACKS.find(p => p.id === pType);
    const pName = pack ? (t(pack.i18nKey) || pack.name) : pType;
    return { icon: pack?.starIcon || "🎁", title: `${pName}${amt > 1 ? ` ×${amt}` : ""}` };
  }
  if (kind === "currency") {
    const sym = String(pType || "uc").toUpperCase();
    const fmt = sym === "UD" ? Number(amt.toFixed(2)) : Math.floor(amt).toLocaleString();
    return { icon: sym === "UD" ? "💵" : "🪙", title: `+${fmt} ${sym}` };
  }
  if (kind === "card") {
    if (String(pType).startsWith("random:")) {
      const rar = String(pType).slice(7);
      return { icon: "🃏", title: `Рандомная карта (${getRarityLabel(rar)})` };
    }
    const card = CARD_MAP.get(pType);
    if (card) {
      return { icon: "🃏", title: `${card.artist} — ${card.song} (${card.country})` };
    }
    return { icon: "🃏", title: `Карточка #${pType}` };
  }
  return { icon: "🎁", title: "Подарок" };
}

function formatGiftTimeLeft(expiresIso) {
  const ms = Date.parse(expiresIso || "") - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return "Истекла";
  const mins = Math.ceil(ms / 60000);
  if (mins < 60) return `${mins} мин`;
  const hrs = Math.floor(mins / 60);
  const remM = mins % 60;
  if (hrs < 48) return remM ? `${hrs}ч ${remM}м` : `${hrs}ч`;
  const days = Math.floor(hrs / 24);
  return `${days}д ${hrs % 24}ч`;
}

function populateAdminGiftCardSelect() {
  const sel = document.getElementById("adm-gl-card-type");
  if (!sel) return;
  const frag = document.createDocumentFragment();

  const randGroup = document.createElement("optgroup");
  randGroup.label = "🎲 Случайная карта по редкости";
  [
    ["random:ultra", "🖤 Рандом ULTRA (115–125)"],
    ["random:ultra_legendary", "🌈 Рандом Сверхлегендарная (>100)"],
    ["random:legendary", "🌟 Рандом Легендарная"],
    ["random:mythic", "🔴 Рандом Мифическая"],
    ["random:epic", "🟣 Рандом Эпическая"],
    ["random:super_rare", "🔵 Рандом Сверхредкая"],
    ["random:rare", "🟢 Рандом Редкая"],
    ["random:common", "⚪ Рандом Обычная"]
  ].forEach(([val, lbl]) => {
    const o = document.createElement("option");
    o.value = val;
    o.textContent = lbl;
    randGroup.appendChild(o);
  });
  frag.appendChild(randGroup);

  const specGroup = document.createElement("optgroup");
  specGroup.label = "🃏 Конкретная карточка";
  const sorted = [...ALL_CARDS].sort((a, b) => b.ovr - a.ovr || a.season - b.season);
  sorted.forEach(c => {
    const o = document.createElement("option");
    o.value = c.id;
    o.textContent = `[${c.ovr} • S${c.season}] ${c.artist} — ${c.song} (${c.country})`;
    specGroup.appendChild(o);
  });
  frag.appendChild(specGroup);

  sel.innerHTML = "";
  sel.appendChild(frag);
}

// -------- TELEGRAM GIFT AUTO-POST SETTINGS & BOT API CLIENT (v3.9) --------
const TG_BOT_CFG_KEY = "ub_tg_gift_bot_cfg_v1";
let tgServerEnvStatus = { envBotConfigured: false, envChannelConfigured: false, envChannelPreview: "" };

function loadTgBotConfig() {
  try {
    const raw = JSON.parse(localStorage.getItem(TG_BOT_CFG_KEY) || "{}");
    return {
      autoPost: Boolean(raw.autoPost),
      channelId: String(raw.channelId || "").trim(),
      botToken: String(raw.botToken || "").trim(),
      withPhoto: raw.withPhoto !== false,
      withButton: raw.withButton !== false,
      silent: Boolean(raw.silent)
    };
  } catch {
    return { autoPost: false, channelId: "", botToken: "", withPhoto: true, withButton: true, silent: false };
  }
}

function saveTgBotConfig(cfg) {
  try {
    localStorage.setItem(TG_BOT_CFG_KEY, JSON.stringify(cfg));
  } catch {}
  syncTgBotSettingsUI();
}

function syncTgBotSettingsUI() {
  const cfg = loadTgBotConfig();
  const autoChk = document.getElementById("adm-gl-tg-auto");
  const chInp = document.getElementById("adm-gl-tg-channel");
  const tokInp = document.getElementById("adm-gl-tg-token");
  const phChk = document.getElementById("adm-gl-tg-photo");
  const btnChk = document.getElementById("adm-gl-tg-inline-btn");
  const silChk = document.getElementById("adm-gl-tg-silent");
  const pill = document.getElementById("adm-gl-tg-status-pill");

  if (autoChk) autoChk.checked = cfg.autoPost;
  if (chInp && document.activeElement !== chInp) chInp.value = cfg.channelId;
  if (tokInp && document.activeElement !== tokInp) tokInp.value = cfg.botToken;
  if (phChk) phChk.checked = cfg.withPhoto;
  if (btnChk) btnChk.checked = cfg.withButton;
  if (silChk) silChk.checked = cfg.silent;

  if (pill) {
    const hasToken = Boolean(cfg.botToken || tgServerEnvStatus.envBotConfigured);
    const hasChannel = Boolean(cfg.channelId || tgServerEnvStatus.envChannelConfigured);
    if (hasToken && hasChannel) {
      const chLabel = cfg.channelId || tgServerEnvStatus.envChannelPreview || "Канал";
      pill.textContent = `🤖 ТГ-бот готов (${chLabel})`;
      pill.classList.add("is-ud");
    } else {
      pill.textContent = "🤖 ТГ-бот: настройте токен/канал";
      pill.classList.remove("is-ud");
    }
  }
}

async function fetchTgBotEnvStatus() {
  try {
    const res = await fetch("./api/telegram-post", { method: "GET", cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    if (data?.ok) {
      tgServerEnvStatus = {
        envBotConfigured: Boolean(data.envBotConfigured),
        envChannelConfigured: Boolean(data.envChannelConfigured),
        envChannelPreview: String(data.envChannelPreview || "")
      };
      syncTgBotSettingsUI();
    }
  } catch {}
}

function getGiftLinkClaimers(linkObj) {
  if (!linkObj) return [];
  const raw = Array.isArray(linkObj.gift_link_claims) && linkObj.gift_link_claims.length
    ? linkObj.gift_link_claims
    : (Array.isArray(linkObj.claimed_by) ? linkObj.claimed_by : []);
  const seen = new Set();
  const out = [];
  raw.forEach((item) => {
    const username = typeof item === "string" ? item : item?.username;
    if (!username || seen.has(username)) return;
    seen.add(username);
    out.push({ username, claimed_at: typeof item === "object" ? (item?.claimed_at || null) : null });
  });
  return out;
}

function formatGiftClaimersText(linkObj, { html = false } = {}) {
  const claimers = getGiftLinkClaimers(linkObj);
  if (!claimers.length) return "";
  const shown = claimers.slice(0, 12).map(c => html ? escapeHtml(c.username) : c.username).join(", ");
  const extra = claimers.length > 12 ? ` и ещё ${claimers.length - 12}` : "";
  return html ? `🏅 <b>Забрали:</b> ${shown}${extra}` : `🏅 Забрали: ${shown}${extra}`;
}

function buildGiftTelegramHtmlCaption(linkObj, url, { closedReason = "" } = {}) {
  const prize = describeGiftPrize(linkObj);
  const claimersHtml = formatGiftClaimersText(linkObj, { html: true });
  if (closedReason) {
    return [
      `🔒 <b>РАЗДАЧА ЗАВЕРШЕНА • THE UNITED BATTLE</b>`,
      linkObj.label ? `📌 <i>${escapeHtml(linkObj.label)}</i>` : "",
      ``,
      `🏆 <b>Приз:</b> ${escapeHtml(prize.title)}`,
      `👥 <b>Активаций:</b> ${linkObj.claimed_count || 0} / ${linkObj.max_claims}`,
      claimersHtml,
      `📌 <b>Статус:</b> ${escapeHtml(closedReason)}`,
      `🔑 <b>Код:</b> <code>${escapeHtml(linkObj.code)}</code>`
    ].filter(Boolean).join("\n");
  }
  return [
    `🎁 <b>РАЗДАЧА ПРИЗОВ • THE UNITED BATTLE</b>`,
    linkObj.label ? `📌 <i>${escapeHtml(linkObj.label)}</i>` : "",
    ``,
    `🏆 <b>Приз:</b> ${escapeHtml(prize.title)}`,
    `👥 <b>Количество мест:</b> ${linkObj.max_claims}`,
    claimersHtml,
    `⏱ <b>Действует:</b> ${escapeHtml(formatGiftTimeLeft(linkObj.expires_at))}`,
    `🔑 <b>Код:</b> <code>${escapeHtml(linkObj.code)}</code>`,
    ``,
    `👉 Нажми кнопку ниже, отсканируй QR-код или перейди по ссылке:`,
    `<a href="${escapeHtml(url)}">${escapeHtml(url)}</a>`
  ].filter(Boolean).join("\n");
}

async function callTelegramBotApi(payload) {
  const token = await getAccessToken();
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch("./api/telegram-post", {
    method: "POST",
    headers,
    body: JSON.stringify(payload)
  });
  const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `Ошибка сервера Telegram API (${res.status})`);
  }
  return data;
}

async function publishGiftLinkToTelegram(linkObj, { silentToast = false } = {}) {
  if (!isAdminUser() || !linkObj) return false;
  const expired = Date.parse(linkObj.expires_at) <= Date.now();
  const maxed = Number(linkObj.claimed_count || 0) >= Number(linkObj.max_claims || 1);
  if (!linkObj.is_active || expired || maxed) {
    toast("⚠️ Нельзя опубликовать неактуальный подарок (ссылка истекла или отключена).");
    return false;
  }

  const cfg = loadTgBotConfig();
  const url = buildGiftShareUrl(linkObj, { useFallbackToken: Boolean(linkObj._localOnly || linkObj._useFallbackToken) });
  const prize = describeGiftPrize(linkObj);
  const caption = buildGiftTelegramHtmlCaption(linkObj, url);

  let photoBase64 = "";
  if (cfg.withPhoto) {
    const meta = `Мест: ${linkObj.max_claims} • Действует: ${formatGiftTimeLeft(linkObj.expires_at)}`;
    photoBase64 = renderShareableQrCardDataUrl(url, {
      title: "THE UNITED BATTLE • MONOCHROME DROP",
      prizeLabel: prize.title,
      metaLine: meta,
      code: linkObj.code
    });
  }

  try {
    const res = await callTelegramBotApi({
      action: "publish",
      channelId: cfg.channelId || undefined,
      botToken: cfg.botToken || undefined,
      caption,
      photoBase64: photoBase64 || undefined,
      includeButton: cfg.withButton,
      buttonText: `🎁 Забрать: ${prize.title}`.slice(0, 42),
      buttonUrl: url,
      silent: cfg.silent
    });

    linkObj.telegram_posted = true;
    linkObj.telegram_message_id = res.messageId || null;
    linkObj.telegram_channel_id = String(res.chatId || cfg.channelId || "");

    // Persist in Supabase & local storage
    if (linkObj.id && !linkObj._localOnly && isSupabaseConfigured() && CURRENT_USER) {
      await markGiftLinkTelegramPostedCloud(linkObj.id, {
        messageId: res.messageId,
        channelId: res.chatId
      });
    }
    const localDb = loadLocalGiftLinksDB();
    const hit = localDb.find(x => x.code === linkObj.code);
    if (hit) {
      hit.telegram_posted = true;
      hit.telegram_message_id = linkObj.telegram_message_id;
      hit.telegram_channel_id = linkObj.telegram_channel_id;
      saveLocalGiftLinksDB(localDb);
    }

    renderAdminGiftLinksList();
    if (currentAdminGiftLink?.code === linkObj.code) {
      showAdminGiftPreview(linkObj, { useFallbackToken: Boolean(linkObj._localOnly || linkObj._useFallbackToken) });
    }
    if (!silentToast) {
      playWin();
      toast(`✈️ Подарок ${linkObj.code} опубликован в Telegram (${res.chatTitle || "канал"})!`);
    }
    return true;
  } catch (err) {
    toast(`❌ Telegram: ${err.message || err}`);
    return false;
  }
}

async function closeGiftTelegramPostIfNeeded(linkObj, reason = "Отключена администратором") {
  if (!linkObj?.telegram_posted || !linkObj?.telegram_message_id) return;
  const cfg = loadTgBotConfig();
  try {
    const caption = buildGiftTelegramHtmlCaption(linkObj, "", { closedReason: reason });
    await callTelegramBotApi({
      action: "update_status",
      channelId: linkObj.telegram_channel_id || cfg.channelId || undefined,
      botToken: cfg.botToken || undefined,
      messageId: linkObj.telegram_message_id,
      caption,
      hasPhoto: true
    });
    if (linkObj.id && !linkObj._localOnly && isSupabaseConfigured() && CURRENT_USER) {
      await markGiftLinkTelegramClosedCloud(linkObj.id);
    }
  } catch {}
}

function showAdminGiftPreview(linkObj, { useFallbackToken = false } = {}) {
  currentAdminGiftLink = { ...linkObj, _useFallbackToken: useFallbackToken };
  const url = buildGiftShareUrl(linkObj, { useFallbackToken });
  const prize = describeGiftPrize(linkObj);
  const leftStr = formatGiftTimeLeft(linkObj.expires_at);

  const qrCanvas = document.getElementById("adm-gl-qr-canvas");
  const qrEmpty = document.getElementById("adm-gl-qr-empty");
  const metaEl = document.getElementById("adm-gl-result-meta");
  const urlInp = document.getElementById("adm-gl-url-output");
  const copyBtn = document.getElementById("adm-gl-copy-btn");
  const dlBtn = document.getElementById("adm-gl-dl-qr-btn");
  const tgBtn = document.getElementById("adm-gl-tg-btn");
  const tgPubBtn = document.getElementById("adm-gl-tg-publish-btn");

  if (qrCanvas) renderQrToCanvas(qrCanvas, url, { size: 220, quiet: 4, fg: "#08080a", bg: "#ffffff" });
  if (qrEmpty) qrEmpty.style.display = "none";
  if (metaEl) {
    metaEl.textContent = `${prize.icon} ${prize.title} • 👥 ${linkObj.claimed_count || 0}/${linkObj.max_claims} • ⏱ ${leftStr}`;
  }
  if (urlInp) urlInp.value = url;
  if (copyBtn) copyBtn.disabled = false;
  if (dlBtn) dlBtn.disabled = false;
  if (tgBtn) tgBtn.disabled = false;
  if (tgPubBtn) {
    const expired = Date.parse(linkObj.expires_at) <= Date.now();
    const maxed = Number(linkObj.claimed_count || 0) >= Number(linkObj.max_claims || 1);
    const dead = !linkObj.is_active || expired || maxed;
    tgPubBtn.disabled = dead;
    tgPubBtn.textContent = linkObj.telegram_posted
      ? "✅ Опубликовано в ТГ (отправить ещё раз)"
      : "✈️ Опубликовать в Telegram-канал";
  }
}

function renderAdminGiftLinksList() {
  const listEl = document.getElementById("adm-gl-list");
  if (!listEl) return;
  if (!adminGiftLinksCache.length) {
    listEl.innerHTML = `<div style="font-size:0.8rem;color:var(--muted);padding:10px 0">Пока не создано ни одной подарочной ссылки.</div>`;
    return;
  }

  const frag = document.createDocumentFragment();
  adminGiftLinksCache.forEach((lnk) => {
    const prize = describeGiftPrize(lnk);
    const expired = Date.parse(lnk.expires_at) <= Date.now();
    const maxed = Number(lnk.claimed_count || 0) >= Number(lnk.max_claims || 1);
    const dead = !lnk.is_active || expired || maxed;
    const statusTxt = !lnk.is_active ? "Отключена" : expired ? "Истекла" : maxed ? "Лимит исчерпан" : `⏱ ${formatGiftTimeLeft(lnk.expires_at)}`;
    const tgBadge = lnk.telegram_posted ? `<span class="gl-tg-posted-badge">✈️ В ТГ</span>` : "";

    const claimers = getGiftLinkClaimers(lnk);
    const claimersHtml = claimers.length
      ? `<div class="gl-claimers-line"><span>🏅 Забрали:</span>${claimers.map(c => {
          const tStr = c.claimed_at ? new Date(c.claimed_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
          return `<span class="gl-claimer-chip">👤 ${escapeHtml(c.username)}${tStr ? ` · ${tStr}` : ""}</span>`;
        }).join("")}</div>`
      : `<div class="gl-claimers-line"><span>🏅 Пока никто не забрал</span></div>`;

    const row = document.createElement("div");
    row.className = `gl-item-row ${dead ? "is-dead" : ""}`;
    row.innerHTML = `
      <div class="gl-item-info">
        <div class="gl-item-code">${escapeHtml(lnk.code)} — ${prize.icon} ${escapeHtml(prize.title)}${tgBadge}</div>
        <div class="gl-item-sub">${lnk.label ? `${escapeHtml(lnk.label)} • ` : ""}👥 ${lnk.claimed_count || 0} / ${lnk.max_claims} • ${statusTxt}</div>
        ${claimersHtml}
      </div>
      <div class="gl-item-btns">
        <button class="btn btn-sm" type="button" data-gl-act="qr">QR</button>
        <button class="btn btn-sm btn-primary" type="button" data-gl-act="copy">📋</button>
        ${!dead ? `<button class="btn btn-sm btn-success" type="button" data-gl-act="tg" title="Опубликовать в Telegram">✈️ ТГ</button>` : ""}
        ${lnk.telegram_posted && lnk.telegram_message_id ? `<button class="btn btn-sm" type="button" data-gl-act="tg-sync" title="Обновить список забравших в Telegram">🔄 ТГ</button>` : ""}
        ${lnk.is_active ? `<button class="btn btn-sm btn-danger" type="button" data-gl-act="revoke">✕</button>` : ""}
      </div>
    `;

    row.querySelector('[data-gl-act="qr"]')?.addEventListener("click", () => {
      showAdminGiftPreview(lnk, { useFallbackToken: Boolean(lnk._localOnly) });
    });
    row.querySelector('[data-gl-act="copy"]')?.addEventListener("click", async () => {
      const u = buildGiftShareUrl(lnk, { useFallbackToken: Boolean(lnk._localOnly) });
      try { await navigator.clipboard.writeText(u); toast("📋 Ссылка скопирована!"); } catch { toast(u); }
    });
    row.querySelector('[data-gl-act="tg"]')?.addEventListener("click", async (ev) => {
      const b = ev.currentTarget;
      b.disabled = true;
      await publishGiftLinkToTelegram(lnk);
      b.disabled = false;
    });
    row.querySelector('[data-gl-act="tg-sync"]')?.addEventListener("click", async (ev) => {
      const b = ev.currentTarget;
      b.disabled = true;
      const reason = !lnk.is_active ? "Отключена администратором" : expired ? "Время действия истекло" : maxed ? "Все призы разобрали!" : "";
      const u = buildGiftShareUrl(lnk, { useFallbackToken: Boolean(lnk._localOnly) });
      const cfg = loadTgBotConfig();
      try {
        await callTelegramBotApi({
          action: "update_status",
          channelId: lnk.telegram_channel_id || cfg.channelId || undefined,
          botToken: cfg.botToken || undefined,
          messageId: lnk.telegram_message_id,
          caption: buildGiftTelegramHtmlCaption(lnk, u, { closedReason: reason }),
          hasPhoto: true
        });
        toast(`🔄 Пост ${lnk.code} в Telegram обновлён!`);
      } catch (err) {
        toast(`❌ ${err.message || err}`);
      }
      b.disabled = false;
    });
    row.querySelector('[data-gl-act="revoke"]')?.addEventListener("click", async () => {
      if (lnk.id && !lnk._localOnly && isSupabaseConfigured() && CURRENT_USER) {
        await revokeGiftLinkCloud(lnk.id);
      }
      lnk.is_active = false;
      const localDb = loadLocalGiftLinksDB();
      const hit = localDb.find(x => x.code === lnk.code);
      if (hit) { hit.is_active = false; saveLocalGiftLinksDB(localDb); }
      closeGiftTelegramPostIfNeeded(lnk, "Отключена администратором").catch(() => {});
      renderAdminGiftLinksList();
      toast(`Ссылка ${lnk.code} отключена.`);
    });

    frag.appendChild(row);
  });

  listEl.innerHTML = "";
  listEl.appendChild(frag);
}

async function loadAdminGiftLinks() {
  if (!isAdminUser()) return;
  fetchTgBotEnvStatus().catch(() => {});
  syncTgBotSettingsUI();

  let cloudList = null;
  if (isSupabaseConfigured() && CURRENT_USER) {
    cloudList = await listGiftLinksCloud();
  }
  const localList = loadLocalGiftLinksDB();
  if (Array.isArray(cloudList)) {
    const cloudCodes = new Set(cloudList.map(x => x.code));
    adminGiftLinksCache = [...cloudList, ...localList.filter(x => !cloudCodes.has(x.code))];
  } else {
    adminGiftLinksCache = localList;
  }
  renderAdminGiftLinksList();
}

async function generateAdminGiftLink() {
  if (!isAdminUser()) return toast(t("adminOnlyApi"));
  const mins = Math.max(1, Math.min(525600, parseInt(document.getElementById("adm-gl-minutes")?.value, 10) || 60));
  const maxClaims = Math.max(1, Math.min(100000, parseInt(document.getElementById("adm-gl-max-claims")?.value, 10) || 10));
  const prizeKind = document.getElementById("adm-gl-prize-kind")?.value || "pack";
  const label = (document.getElementById("adm-gl-label")?.value || "").trim();

  let prizeType = "epic";
  let prizeAmount = 1;
  if (prizeKind === "pack") {
    prizeType = document.getElementById("adm-gl-pack-type")?.value || "epic";
    prizeAmount = Math.max(1, Math.min(50, parseInt(document.getElementById("adm-gl-pack-qty")?.value, 10) || 1));
  } else if (prizeKind === "currency") {
    prizeType = document.getElementById("adm-gl-currency-type")?.value || "uc";
    prizeAmount = Math.max(0.01, parseFloat(document.getElementById("adm-gl-currency-amount")?.value) || 500);
  } else if (prizeKind === "card") {
    prizeType = document.getElementById("adm-gl-card-type")?.value || "random:epic";
    prizeAmount = 1;
  }

  const code = generateGiftCode();
  const expiresIso = new Date(Date.now() + mins * 60 * 1000).toISOString();

  let created = {
    id: `local-${Date.now()}`,
    code,
    created_by: state.username,
    label,
    prize_kind: prizeKind,
    prize_type: prizeType,
    prize_amount: prizeAmount,
    max_claims: maxClaims,
    claimed_count: 0,
    expires_at: expiresIso,
    is_active: true,
    telegram_posted: false,
    _localOnly: true
  };

  let useFallbackToken = true;
  if (isSupabaseConfigured() && CURRENT_USER) {
    try {
      const res = await createGiftLinkCloud({
        code, label, prizeKind, prizeType, prizeAmount, maxClaims, durationMinutes: mins
      });
      if (res.mode === "cloud" && res.link) {
        created = { ...res.link, _localOnly: false };
        useFallbackToken = false;
      } else if (res.mode === "schema_missing") {
        toast("⚠️ Создано в автономном режиме (выполните блок v3.8–v3.9 в supabase/schema.sql для серверного учёта).");
      }
    } catch (err) {
      toast(`Ошибка создания ссылки: ${err.message || err}`);
      return;
    }
  }

  const localDb = loadLocalGiftLinksDB();
  localDb.unshift(created);
  saveLocalGiftLinksDB(localDb);

  showAdminGiftPreview(created, { useFallbackToken });
  await loadAdminGiftLinks();
  playCoin();

  const tgCfg = loadTgBotConfig();
  if (tgCfg.autoPost) {
    const ok = await publishGiftLinkToTelegram(created, { silentToast: true });
    if (ok) {
      toast(`🎁 Подарок ${created.code} создан и автоматически опубликован в Telegram-канал!`);
      return;
    }
  }
  toast(`🎁 Подарочная ссылка и QR-код (${created.code}) созданы!`);
}

// -------- PLAYER GIFT LINK / CODE REDEMPTION --------
function extractGiftTokenFromText(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  try {
    if (s.includes("gift=")) {
      const u = new URL(s.startsWith("http") ? s : `https://x.local/${s.replace(/^\/+/, "")}`);
      return (u.searchParams.get("gift") || "").trim();
    }
  } catch {}
  return s;
}

function awardGiftPrizeToPlayer(linkObj) {
  const kind = linkObj.prize_kind;
  const pType = linkObj.prize_type;
  const amt = Number(linkObj.prize_amount || 1);
  const prize = describeGiftPrize(linkObj);

  if (kind === "pack") {
    if (!Array.isArray(state.packInventory)) state.packInventory = [];
    const qty = Math.max(1, Math.min(50, Math.floor(amt)));
    for (let i = 0; i < qty; i++) state.packInventory.push(pType);
    saveState();
    playWin();
    toast(t("giftClaimSuccessToast")(prize.title));
  } else if (kind === "currency") {
    if (String(pType).toLowerCase() === "ud") {
      state.ud = Number(((state.ud || 0) + amt).toFixed(2));
    } else {
      state.coins += Math.floor(amt);
    }
    saveState();
    playCoin();
    toast(t("giftClaimSuccessToast")(prize.title));
  } else if (kind === "card") {
    let picked = null;
    let targetRar = null;
    if (String(pType).startsWith("random:")) {
      targetRar = String(pType).slice(7);
      let pool = (targetRar === "ultra" || targetRar === "ultra_legendary")
        ? ALL_CARDS.filter(c => (c.baseRarity || c.rarity) === "legendary")
        : ALL_CARDS.filter(c => (c.baseRarity || c.rarity) === targetRar);
      if (!pool.length) pool = ALL_CARDS;
      picked = pool[Math.floor(Math.random() * pool.length)];
    } else {
      picked = CARD_MAP.get(pType) || ALL_CARDS[0];
    }

    if (picked) {
      state.collection.push(picked.id);
      if (targetRar === "ultra") {
        if (!state.cardUpgrades) state.cardUpgrades = {};
        const baseEff = getEffectiveCard(picked, { usePlayerUpgrade: false });
        state.cardUpgrades[picked.id] = baseEff.maxSteps;
      } else if (targetRar === "ultra_legendary") {
        if (!state.cardUpgrades) state.cardUpgrades = {};
        const baseEff = getEffectiveCard(picked, { usePlayerUpgrade: false });
        const ulStep = Math.max(0, RARITY_ORDER.indexOf("ultra_legendary") - RARITY_ORDER.indexOf(baseEff.baseRarity));
        state.cardUpgrades[picked.id] = Math.max(state.cardUpgrades[picked.id] || 0, Math.min(baseEff.maxSteps, ulStep));
      }
      saveState();
      renderCollection();
      const eff = getEffectiveCard(picked);
      if (eff.rarity === "ultra") {
        triggerUltraWalkout(eff, { subtitlePrefix: "🎁 GIFT" });
      } else if (eff.rarity === "ultra_legendary" || eff.rarity === "legendary") {
        triggerWalkout(eff, { title: "🎁 ПОДАРОЧНАЯ КАРТА!", ultra: eff.rarity === "ultra_legendary" });
      } else {
        playWin();
      }
      toast(t("giftClaimSuccessToast")(`${picked.artist} — ${picked.song}`));
    }
  }
}

async function inspectGiftCodeInModal(rawInput) {
  const token = extractGiftTokenFromText(rawInput);
  const cardBox = document.getElementById("gift-claim-card");
  const iconEl = document.getElementById("gift-claim-icon");
  const lblEl = document.getElementById("gift-claim-label");
  const prizeEl = document.getElementById("gift-claim-prize");
  const metaEl = document.getElementById("gift-claim-meta");
  const errEl = document.getElementById("gift-claim-err");
  const confirmBtn = document.getElementById("gift-claim-confirm-btn");

  if (!token) return;
  if (cardBox) cardBox.style.display = "block";
  if (errEl) errEl.style.display = "none";
  if (confirmBtn) confirmBtn.disabled = true;

  let linkObj = decodeFallbackGiftPayload(token);
  if (!linkObj && isSupabaseConfigured()) {
    linkObj = await getGiftLinkCloud(token);
  }
  if (!linkObj) {
    const localDb = loadLocalGiftLinksDB();
    linkObj = localDb.find(x => (x.code || "").toUpperCase() === token.toUpperCase()) || null;
  }

  if (!linkObj) {
    currentClaimCandidate = null;
    if (iconEl) iconEl.textContent = "❓";
    if (lblEl) lblEl.textContent = token;
    if (prizeEl) prizeEl.textContent = t("giftClaimErrNotFound");
    if (metaEl) metaEl.textContent = "";
    return;
  }

  currentClaimCandidate = linkObj;
  const prize = describeGiftPrize(linkObj);
  const expired = Date.parse(linkObj.expires_at) <= Date.now();
  const maxed = !linkObj._isTokenFallback && Number(linkObj.claimed_count || 0) >= Number(linkObj.max_claims || 1);
  const claimedLocal = Boolean(state.quests?.claimedGiftCodes?.[linkObj.code]);

  if (iconEl) iconEl.textContent = prize.icon;
  if (lblEl) lblEl.textContent = linkObj.label || linkObj.code;
  if (prizeEl) prizeEl.textContent = prize.title;

  const spotsLeft = Math.max(0, Number(linkObj.max_claims || 1) - Number(linkObj.claimed_count || 0));
  if (metaEl) {
    metaEl.textContent = `👥 Мест: ${spotsLeft} / ${linkObj.max_claims} • ⏱ ${formatGiftTimeLeft(linkObj.expires_at)}`;
  }
  const claimersBox = document.getElementById("gift-claim-claimers");
  if (claimersBox) {
    const claimers = getGiftLinkClaimers(linkObj);
    if (claimers.length) {
      const names = claimers.slice(0, 10).map(c => escapeHtml(c.username)).join(", ");
      const extra = claimers.length > 10 ? ` +${claimers.length - 10}` : "";
      claimersBox.innerHTML = `🏅 <strong>Забрали:</strong> ${names}${extra}`;
      claimersBox.style.display = "block";
    } else {
      claimersBox.style.display = "none";
      claimersBox.textContent = "";
    }
  }

  let errMsg = "";
  if (!linkObj.is_active) errMsg = t("giftClaimErrRevoked");
  else if (expired) errMsg = t("giftClaimErrExpired");
  else if (claimedLocal) errMsg = t("giftClaimErrAlready");
  else if (maxed) errMsg = t("giftClaimErrLimit");

  if (errMsg) {
    if (errEl) { errEl.textContent = errMsg; errEl.style.display = "block"; }
    if (confirmBtn) confirmBtn.disabled = true;
  } else {
    if (confirmBtn) confirmBtn.disabled = false;
  }
}

async function confirmGiftClaim() {
  if (!requireAuthenticated() || !currentClaimCandidate) return;
  const errEl = document.getElementById("gift-claim-err");
  const confirmBtn = document.getElementById("gift-claim-confirm-btn");
  if (confirmBtn) confirmBtn.disabled = true;

  const lnk = currentClaimCandidate;
  let finalLink = lnk;

  if (!lnk._isTokenFallback && !lnk._localOnly && isSupabaseConfigured() && CURRENT_USER) {
    try {
      const res = await claimGiftLinkCloud(lnk.code);
      if (!res?.ok) {
        const errMap = {
          not_found: t("giftClaimErrNotFound"),
          expired: t("giftClaimErrExpired"),
          limit_reached: t("giftClaimErrLimit"),
          already_claimed: t("giftClaimErrAlready"),
          revoked: t("giftClaimErrRevoked")
        };
        if (errEl) {
          errEl.textContent = errMap[res?.error] || String(res?.error || "Ошибка");
          errEl.style.display = "block";
        }
        return;
      }
      if (res.link) finalLink = res.link;
    } catch (err) {
      if (errEl) { errEl.textContent = err.message || "Error"; errEl.style.display = "block"; }
      return;
    }
  } else {
    // Local / fallback token validation
    if (Date.parse(lnk.expires_at) <= Date.now()) {
      if (errEl) { errEl.textContent = t("giftClaimErrExpired"); errEl.style.display = "block"; }
      return;
    }
    if (state.quests?.claimedGiftCodes?.[lnk.code]) {
      if (errEl) { errEl.textContent = t("giftClaimErrAlready"); errEl.style.display = "block"; }
      return;
    }
    const localDb = loadLocalGiftLinksDB();
    const rec = localDb.find(x => x.code === lnk.code);
    if (rec) {
      if (!rec.is_active) {
        if (errEl) { errEl.textContent = t("giftClaimErrRevoked"); errEl.style.display = "block"; }
        return;
      }
      if ((rec.claimed_count || 0) >= (rec.max_claims || 1)) {
        if (errEl) { errEl.textContent = t("giftClaimErrLimit"); errEl.style.display = "block"; }
        return;
      }
      rec.claimed_count = (rec.claimed_count || 0) + 1;
      if (!Array.isArray(rec.claimed_by)) rec.claimed_by = [];
      if (!rec.claimed_by.some(x => (typeof x === "string" ? x : x?.username) === state.username)) {
        rec.claimed_by.push({ username: state.username || "Player", claimed_at: new Date().toISOString() });
      }
      saveLocalGiftLinksDB(localDb);
    }
  }

  ensureMskDailyFreshness();
  if (!state.quests.claimedGiftCodes || typeof state.quests.claimedGiftCodes !== "object") {
    state.quests.claimedGiftCodes = {};
  }
  state.quests.claimedGiftCodes[finalLink.code] = Date.now();
  awardGiftPrizeToPlayer(finalLink);
  document.getElementById("gift-claim-modal")?.classList.remove("open");
  currentClaimCandidate = null;

  // Real-time update of the Telegram channel post showing who already claimed!
  (async () => {
    try {
      const cfg = typeof loadTgBotConfig === "function" ? loadTgBotConfig() : {};
      const origin = (window.location.origin && window.location.origin !== "null")
        ? window.location.origin
        : "https://theunitedbattle.vercel.app";
      await callTelegramBotApi({
        action: "sync_gift_claim",
        code: finalLink.code,
        siteUrl: origin,
        channelId: finalLink.telegram_channel_id || cfg.channelId || undefined,
        botToken: cfg.botToken || undefined
      });
    } catch {}
  })();
}

function openGiftClaimModal(prefillToken = "") {
  const modal = document.getElementById("gift-claim-modal");
  const inp = document.getElementById("gift-code-input");
  const cardBox = document.getElementById("gift-claim-card");
  if (!modal) return;
  if (inp) {
    inp.placeholder = t("giftClaimInputPh");
    inp.value = prefillToken || "";
  }
  if (cardBox && !prefillToken) cardBox.style.display = "none";
  modal.classList.add("open");
  if (prefillToken) inspectGiftCodeInModal(prefillToken);
}

function checkPendingGiftLink() {
  try {
    const sp = new URLSearchParams(window.location.search);
    const urlGift = sp.get("gift") || sp.get("claim");
    if (urlGift) {
      sessionStorage.setItem(GIFT_PENDING_SESSION_KEY, urlGift);
      if (window.location.protocol !== "file:") {
        sp.delete("gift");
        sp.delete("claim");
        const clean = sp.toString();
        history.replaceState(history.state, "", window.location.pathname + (clean ? `?${clean}` : ""));
      }
    }
    const pending = sessionStorage.getItem(GIFT_PENDING_SESSION_KEY);
    if (pending && isAuthenticatedPlayer()) {
      sessionStorage.removeItem(GIFT_PENDING_SESSION_KEY);
      openGiftClaimModal(pending);
    }
  } catch {}
}

function bindGiftLinksEngine() {
  const kindSel = document.getElementById("adm-gl-prize-kind");
  const syncKindUI = () => {
    const k = kindSel?.value || "pack";
    const pW = document.getElementById("adm-gl-pack-wrap");
    const cW = document.getElementById("adm-gl-currency-wrap");
    const kW = document.getElementById("adm-gl-card-wrap");
    if (pW) pW.style.display = k === "pack" ? "block" : "none";
    if (cW) cW.style.display = k === "currency" ? "block" : "none";
    if (kW) kW.style.display = k === "card" ? "block" : "none";
  };
  kindSel?.addEventListener("change", syncKindUI);
  syncKindUI();

  document.querySelectorAll("[data-set-mins]").forEach(b => {
    b.addEventListener("click", () => {
      const inp = document.getElementById("adm-gl-minutes");
      if (inp) inp.value = b.dataset.setMins;
    });
  });
  document.querySelectorAll("[data-set-claims]").forEach(b => {
    b.addEventListener("click", () => {
      const inp = document.getElementById("adm-gl-max-claims");
      if (inp) inp.value = b.dataset.setClaims;
    });
  });

  // Telegram Bot Auto-Post settings bindings (v3.9)
  syncTgBotSettingsUI();
  document.getElementById("adm-gl-tg-settings-toggle")?.addEventListener("click", () => {
    const box = document.getElementById("adm-gl-tg-settings");
    if (box) {
      box.style.display = box.style.display === "none" ? "block" : "none";
      fetchTgBotEnvStatus().catch(() => {});
    }
  });
  document.getElementById("adm-gl-tg-auto")?.addEventListener("change", (e) => {
    const cfg = loadTgBotConfig();
    cfg.autoPost = Boolean(e.target.checked);
    saveTgBotConfig(cfg);
    if (cfg.autoPost && !cfg.botToken && !tgServerEnvStatus.envBotConfigured) {
      const box = document.getElementById("adm-gl-tg-settings");
      if (box) box.style.display = "block";
      toast("⚙️ Укажите канал и токен бота (или задайте TELEGRAM_BOT_TOKEN в Vercel).");
    }
  });

  const readTgSettingsForm = () => ({
    autoPost: Boolean(document.getElementById("adm-gl-tg-auto")?.checked),
    channelId: String(document.getElementById("adm-gl-tg-channel")?.value || "").trim(),
    botToken: String(document.getElementById("adm-gl-tg-token")?.value || "").trim(),
    withPhoto: Boolean(document.getElementById("adm-gl-tg-photo")?.checked),
    withButton: Boolean(document.getElementById("adm-gl-tg-inline-btn")?.checked),
    silent: Boolean(document.getElementById("adm-gl-tg-silent")?.checked)
  });

  document.getElementById("adm-gl-tg-save-btn")?.addEventListener("click", () => {
    saveTgBotConfig(readTgSettingsForm());
    toast("💾 Настройки Telegram-бота сохранены!");
  });

  document.getElementById("adm-gl-tg-test-btn")?.addEventListener("click", async (ev) => {
    const btn = ev.currentTarget;
    const cfg = readTgSettingsForm();
    saveTgBotConfig(cfg);
    btn.disabled = true;
    try {
      const res = await callTelegramBotApi({
        action: "test",
        channelId: cfg.channelId || undefined,
        botToken: cfg.botToken || undefined
      });
      playCoin();
      toast(`✅ Бот @${res.botUsername} подключён к каналу «${res.chatTitle}»!`);
    } catch (err) {
      toast(`❌ ${err.message || err}`);
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById("adm-gl-tg-publish-btn")?.addEventListener("click", async (ev) => {
    if (!currentAdminGiftLink) return;
    const btn = ev.currentTarget;
    btn.disabled = true;
    await publishGiftLinkToTelegram(currentAdminGiftLink);
    btn.disabled = false;
  });

  document.getElementById("adm-gl-generate-btn")?.addEventListener("click", generateAdminGiftLink);
  document.getElementById("adm-gl-refresh-btn")?.addEventListener("click", loadAdminGiftLinks);

  document.getElementById("adm-gl-copy-btn")?.addEventListener("click", async () => {
    const url = document.getElementById("adm-gl-url-output")?.value;
    if (!url) return;
    try { await navigator.clipboard.writeText(url); toast("📋 Ссылка скопирована!"); } catch { toast(url); }
  });

  document.getElementById("adm-gl-dl-qr-btn")?.addEventListener("click", () => {
    if (!currentAdminGiftLink) return;
    const url = document.getElementById("adm-gl-url-output")?.value || "";
    const prize = describeGiftPrize(currentAdminGiftLink);
    const meta = `Мест: ${currentAdminGiftLink.max_claims} • Действует: ${formatGiftTimeLeft(currentAdminGiftLink.expires_at)}`;
    const dataUrl = renderShareableQrCardDataUrl(url, {
      title: "THE UNITED BATTLE • MONOCHROME DROP",
      prizeLabel: prize.title,
      metaLine: meta,
      code: currentAdminGiftLink.code
    });
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = `UB-QR-${currentAdminGiftLink.code}.png`;
    a.click();
    toast("⬇️ QR-карточка PNG скачана (готова для Telegram)!");
  });

  document.getElementById("adm-gl-tg-btn")?.addEventListener("click", async () => {
    if (!currentAdminGiftLink) return;
    const url = document.getElementById("adm-gl-url-output")?.value || "";
    const prize = describeGiftPrize(currentAdminGiftLink);
    const post = [
      `🎁 РАЗДАЧА ПРИЗОВ • THE UNITED BATTLE`,
      currentAdminGiftLink.label ? `📌 ${currentAdminGiftLink.label}` : "",
      ``,
      `🏆 Приз: ${prize.title}`,
      `👥 Количество мест: ${currentAdminGiftLink.max_claims}`,
      `⏱ Действует: ${formatGiftTimeLeft(currentAdminGiftLink.expires_at)}`,
      `🔑 Код: ${currentAdminGiftLink.code}`,
      ``,
      `👉 Активировать по ссылке: ${url}`
    ].filter(Boolean).join("\n");
    try {
      await navigator.clipboard.writeText(post);
      toast("📝 Текст поста для Telegram скопирован!");
    } catch {
      toast(post);
    }
  });

  // Player modal bindings
  document.getElementById("redeem-code-btn")?.addEventListener("click", () => {
    document.getElementById("topbar-drawer")?.classList.remove("open");
    document.getElementById("drawer-toggle-btn")?.classList.remove("open");
    openGiftClaimModal("");
  });
  document.getElementById("prof-redeem-btn")?.addEventListener("click", () => openGiftClaimModal(""));
  document.getElementById("gift-code-check-btn")?.addEventListener("click", () => {
    inspectGiftCodeInModal(document.getElementById("gift-code-input")?.value || "");
  });
  document.getElementById("gift-code-input")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") inspectGiftCodeInModal(e.target.value);
  });
  document.getElementById("gift-claim-confirm-btn")?.addEventListener("click", confirmGiftClaim);
}

initMotionEngine();
bindGiftLinksEngine();


// ============================================================
// v3.10 ENGINE: GLOBAL PROMOTIONS & DISCOUNTS EDITOR (РЕДАКТОР АКЦИЙ)
// ============================================================
const PROMOS_LOCAL_KEY = "ub_promos_config_v1";
let promotionsList = [];

const PROMO_SCOPE_LABELS = {
  all_packs: "Все платные паки",
  selected_packs: "Выбранные паки",
  ud_bundles: "Наборы UD",
  pass: "United Pass и Pass+",
  all_shop: "Весь магазин (Паки + UD + Pass)"
};

function normalizePromotions(raw) {
  const arr = Array.isArray(raw) ? raw : (Array.isArray(raw?.promotions) ? raw.promotions : []);
  return arr
    .filter(p => p && typeof p === "object")
    .map(p => ({
      id: String(p.id || `promo_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`),
      title: String(p.title || "Акция").trim().slice(0, 60),
      discountPct: Math.max(1, Math.min(90, Math.round(Number(p.discountPct) || 10))),
      scope: PROMO_SCOPE_LABELS[p.scope] ? p.scope : "all_packs",
      packIds: Array.isArray(p.packIds) ? p.packIds.map(String) : [],
      enabled: p.enabled !== false,
      expiresAt: p.expiresAt || null,
      createdAt: p.createdAt || new Date().toISOString()
    }));
}

function loadLocalPromotions() {
  try {
    const raw = JSON.parse(localStorage.getItem(PROMOS_LOCAL_KEY) || "[]");
    promotionsList = normalizePromotions(raw);
  } catch {
    promotionsList = [];
  }
}

function applyPromotionsList(nextList, { persistLocal = true } = {}) {
  promotionsList = normalizePromotions(nextList);
  if (persistLocal) {
    try { localStorage.setItem(PROMOS_LOCAL_KEY, JSON.stringify(promotionsList)); } catch {}
  }
  renderShopPromoBanner();
  renderPacks();
  renderHomeDashboard({ refreshLeaderboard: false });
  if (typeof renderUnitedPassPage === "function" && document.getElementById("sec-pass")?.classList.contains("active")) {
    renderUnitedPassPage();
  }
  renderAdminPromosList();
}

function getActivePromotions(nowMs = Date.now()) {
  return promotionsList.filter(p => {
    if (!p.enabled) return false;
    if (p.expiresAt) {
      const exp = Date.parse(p.expiresAt);
      if (Number.isFinite(exp) && exp <= nowMs) return false;
    }
    return true;
  });
}

function getPackEffectivePricing(pack) {
  const origPrice = Number(pack?.price || 0);
  const altOrigPrice = Number(pack?.altPrice || 0);
  if (!pack || pack.isFree) {
    return { discountPct: 0, promoTitle: "", origPrice, finalPrice: origPrice, altOrigPrice, altFinalPrice: altOrigPrice };
  }
  const active = getActivePromotions();
  let bestPct = 0;
  let bestTitle = "";
  for (const pr of active) {
    const matches =
      pr.scope === "all_packs" ||
      pr.scope === "all_shop" ||
      (pr.scope === "selected_packs" && pr.packIds.includes(pack.id));
    if (matches && pr.discountPct > bestPct) {
      bestPct = pr.discountPct;
      bestTitle = pr.title;
    }
  }
  if (!bestPct) {
    return { discountPct: 0, promoTitle: "", origPrice, finalPrice: origPrice, altOrigPrice, altFinalPrice: altOrigPrice };
  }
  const factor = (100 - bestPct) / 100;
  const calc = (v, isUd) => isUd ? Math.max(0.01, Number((v * factor).toFixed(2))) : Math.max(1, Math.round(v * factor));
  return {
    discountPct: bestPct,
    promoTitle: bestTitle,
    origPrice,
    finalPrice: calc(origPrice, pack.currency === "ud"),
    altOrigPrice,
    altFinalPrice: altOrigPrice ? calc(altOrigPrice, pack.altCurrency === "ud") : 0
  };
}

function getUdBundleEffectivePricing(bundle) {
  const active = getActivePromotions();
  let bestPct = 0;
  for (const pr of active) {
    if ((pr.scope === "ud_bundles" || pr.scope === "all_shop") && pr.discountPct > bestPct) {
      bestPct = pr.discountPct;
    }
  }
  const finalUcCost = bestPct > 0
    ? Math.max(1, Math.round(bundle.ucCost * (100 - bestPct) / 100))
    : bundle.ucCost;
  return { promoDiscountPct: bestPct, finalUcCost };
}

function getPassEffectivePrices() {
  const active = getActivePromotions();
  let bestPct = 0;
  for (const pr of active) {
    if ((pr.scope === "pass" || pr.scope === "all_shop") && pr.discountPct > bestPct) {
      bestPct = pr.discountPct;
    }
  }
  const factor = (100 - bestPct) / 100;
  return {
    discountPct: bestPct,
    std: bestPct ? Math.max(1, Math.round(PASS_PRICE_STD * factor)) : PASS_PRICE_STD,
    plus: bestPct ? Math.max(1, Math.round(PASS_PRICE_PLUS * factor)) : PASS_PRICE_PLUS,
    upgrade: bestPct ? Math.max(1, Math.round(PASS_PRICE_UPGRADE * factor)) : PASS_PRICE_UPGRADE
  };
}

function renderShopPromoBanner() {
  const banner = document.getElementById("shop-promo-banner");
  if (!banner) return;
  const active = getActivePromotions();
  if (!active.length) {
    banner.style.display = "none";
    banner.innerHTML = "";
    return;
  }
  const top = [...active].sort((a, b) => b.discountPct - a.discountPct)[0];
  const scopeDesc = top.scope === "selected_packs"
    ? `Паки: ${top.packIds.map(id => formatPackShortName(id)).join(", ")}`
    : (PROMO_SCOPE_LABELS[top.scope] || top.scope);
  const timerTxt = top.expiresAt ? `⏱ Осталось: ${formatGiftTimeLeft(top.expiresAt)}` : "🔥 Акция активна";
  const extraTxt = active.length > 1 ? ` • и ещё ${active.length - 1} акц.` : "";

  banner.style.display = "flex";
  banner.innerHTML = `
    <div class="shop-promo-left">
      <span class="shop-promo-pct">−${top.discountPct}%</span>
      <div>
        <div class="shop-promo-title">🏷️ ${escapeHtml(top.title)}</div>
        <div class="shop-promo-sub">${escapeHtml(scopeDesc)}${extraTxt}</div>
      </div>
    </div>
    <span class="shop-promo-timer">${escapeHtml(timerTxt)}</span>
  `;
}

async function persistPromotionsGlobal(nextList) {
  applyPromotionsList(nextList);
  if (isSupabaseConfigured() && CURRENT_USER) {
    try {
      await savePromotionsCloud({ promotions: promotionsList });
    } catch (err) {
      toast(`Сохранено локально (ошибка облака: ${err.message || err})`);
    }
  }
}

function renderAdminPromosList() {
  const listEl = document.getElementById("adm-promos-list");
  const pill = document.getElementById("adm-promos-count-pill");
  const activeCount = getActivePromotions().length;
  if (pill) {
    pill.textContent = `Активных акций: ${activeCount}`;
    pill.classList.toggle("is-ud", activeCount > 0);
  }
  if (!listEl) return;
  if (!promotionsList.length) {
    listEl.innerHTML = `<div style="font-size:0.8rem;color:var(--muted);padding:8px 0">Активных акций пока нет. Создайте скидку выше — например −10% на все паки!</div>`;
    return;
  }

  const nowMs = Date.now();
  const frag = document.createDocumentFragment();
  promotionsList.forEach(pr => {
    const expired = Boolean(pr.expiresAt && Date.parse(pr.expiresAt) <= nowMs);
    const live = pr.enabled && !expired;
    const statusTxt = expired ? "⏱ Истекла" : live ? (pr.expiresAt ? `🟢 Активна • ⏱ ${formatGiftTimeLeft(pr.expiresAt)}` : "🟢 Активна (бессрочно)") : "⏸ На паузе";
    const scopeTxt = pr.scope === "selected_packs"
      ? `Паки: ${pr.packIds.map(id => formatPackShortName(id)).join(", ") || "не выбраны"}`
      : (PROMO_SCOPE_LABELS[pr.scope] || pr.scope);

    const row = document.createElement("div");
    row.className = `adm-promo-row ${live ? "is-live" : "is-paused"}`;
    row.innerHTML = `
      <div style="flex:1;min-width:190px">
        <div style="font-weight:800"><span class="adm-promo-pct-pill">−${pr.discountPct}%</span>${escapeHtml(pr.title)}</div>
        <div style="font-size:0.74rem;color:var(--muted);margin-top:2px">${escapeHtml(scopeTxt)} • ${statusTxt}</div>
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        ${!expired ? `<button class="btn btn-sm ${pr.enabled ? "" : "btn-success"}" type="button" data-promo-act="toggle">${pr.enabled ? "⏸ Пауза" : "▶ Вкл"}</button>` : ""}
        <button class="btn btn-sm btn-danger" type="button" data-promo-act="delete">✕</button>
      </div>
    `;

    row.querySelector('[data-promo-act="toggle"]')?.addEventListener("click", async () => {
      if (!isAdminUser()) return;
      const next = promotionsList.map(x => x.id === pr.id ? { ...x, enabled: !x.enabled } : x);
      await persistPromotionsGlobal(next);
      toast(pr.enabled ? `⏸ Акция «${pr.title}» поставлена на паузу.` : `🟢 Акция «${pr.title}» включена!`);
    });
    row.querySelector('[data-promo-act="delete"]')?.addEventListener("click", async () => {
      if (!isAdminUser()) return;
      const next = promotionsList.filter(x => x.id !== pr.id);
      await persistPromotionsGlobal(next);
      toast(`🗑 Акция «${pr.title}» удалена.`);
    });

    frag.appendChild(row);
  });

  listEl.innerHTML = "";
  listEl.appendChild(frag);
}

function bindPromotionsEngine() {
  loadLocalPromotions();

  const scopeSel = document.getElementById("adm-promo-scope");
  const packsWrap = document.getElementById("adm-promo-packs-wrap");
  const syncScope = () => {
    if (packsWrap) packsWrap.style.display = scopeSel?.value === "selected_packs" ? "flex" : "none";
  };
  scopeSel?.addEventListener("change", syncScope);
  syncScope();

  document.querySelectorAll("[data-set-promo-pct]").forEach(b => {
    b.addEventListener("click", () => {
      const inp = document.getElementById("adm-promo-pct");
      if (inp) inp.value = b.dataset.setPromoPct;
    });
  });
  document.querySelectorAll("[data-set-promo-mins]").forEach(b => {
    b.addEventListener("click", () => {
      const inp = document.getElementById("adm-promo-mins");
      if (inp) inp.value = b.dataset.setPromoMins;
    });
  });

  document.getElementById("adm-promo-create-btn")?.addEventListener("click", async () => {
    if (!isAdminUser()) return toast(t("adminOnlyApi"));
    const title = (document.getElementById("adm-promo-title")?.value || "").trim() || "Скидка на паки";
    const discountPct = Math.max(1, Math.min(90, parseInt(document.getElementById("adm-promo-pct")?.value, 10) || 10));
    const mins = Math.max(0, Math.min(525600, parseInt(document.getElementById("adm-promo-mins")?.value, 10) || 0));
    const scope = document.getElementById("adm-promo-scope")?.value || "all_packs";
    const packIds = [...document.querySelectorAll('#adm-promo-packs-wrap input[type="checkbox"]:checked')].map(el => el.value);

    if (scope === "selected_packs" && !packIds.length) {
      return toast("Выберите хотя бы один пак для акции.");
    }

    const promo = {
      id: `promo_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      title,
      discountPct,
      scope,
      packIds,
      enabled: true,
      expiresAt: mins > 0 ? new Date(Date.now() + mins * 60 * 1000).toISOString() : null,
      createdAt: new Date().toISOString()
    };

    await persistPromotionsGlobal([promo, ...promotionsList]);
    playCoin();
    toast(`🏷️ Акция «${title}» (−${discountPct}%) запущена для всех игроков!`);
  });

  if (isSupabaseConfigured()) {
    fetchPromotionsCloud().then(payload => {
      if (payload) applyPromotionsList(payload);
    }).catch(() => {});
    subscribeToPromotions(payload => {
      if (payload) applyPromotionsList(payload);
    }).catch(() => {});
  }

  renderShopPromoBanner();
  renderAdminPromosList();
}

bindPromotionsEngine();


// ============================================================
// v3.12 ENGINE: THE UNITED NON STOP HITS (ZERO-DRIFT 24/7 SYNC)
// - Server UTC Clock Sync (/api/time + HTTP Date header fallback)
// - Supabase Realtime Room (ub_nonstop_live) with automatic Sync Beacon election
// - Continuous Drift Correction (keeps all viewers within <= 2s of each other)
// - Global Admin-Only Settings (__nonstop_config__) — completely hidden from regular users
// - Preserves exact v3.11.1 fullscreen overlay positioning & fixed windowed scale
// ============================================================
const NSH_PREFS_LOCAL_KEY = "ub_nonstop_local_prefs_v2";
const NSH_SLOT_FALLBACK_SEC = 195;

// Global broadcast configuration (controlled ONLY by Admins, synced to all viewers)
const nshDefaultGlobalConfig = {
  pillMode: "always",  // "always" | "intro" | "hidden"
  cropYt: false,
  autoHideHud: true,
  includeNq: true,
  seasons: [1, 2, 3, 4, 5, 6, 7, 8, 67],
  configVersion: 1
};

// Viewer-local audio/video preferences only (no broadcast settings for regular users)
const nshDefaultLocalPrefs = {
  volume: 80,
  audioMuted: false,
  videoMuted: false,
  bgPlay: false // Admin-only local convenience
};

let nshGlobalConfig = { ...nshDefaultGlobalConfig };
let nshLocalPrefs = { ...nshDefaultLocalPrefs };

const nshClientId = `nsh_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
let nshServerClockOffsetMs = 0;
let nshClockSynced = false;

let nshRoom = null;
let nshViewersCount = 1;
let nshLeaderId = nshClientId;
let nshIsBeacon = true;

// Authoritative Live Broadcast State (shared across all connected viewers)
let nshLiveState = {
  dayKey: "",
  index: 0,
  cardId: "",
  startedAtServerMs: 0,
  seq: 0,
  configVersion: 1
};

let nshYtPlayer = null;
let nshYtReady = false;
let nshActive = false;
let nshCurrentCard = null;
let nshCurrentOrder = [];
let nshPendingSeekSec = 0;
let nshAwaitingPeerSync = false;
let nshPeerSyncResolve = null;

let nshCurtainTimer = null;
let nshPillHideTimer = null;
let nshHudHideTimer = null;
let nshStallWatchTimer = null;
let nshDriftCheckInterval = null;
let nshBeaconHeartbeatInterval = null;
let nshEndGuardInterval = null;
let nshEndedGraceTimer = null;
let nshEndTransitioning = false;
let nshConsecutiveErrors = 0;
let nshResizeObs = null;
let nshWindowedScale = 0.6667;

function getNshServerNowMs() {
  return Date.now() + nshServerClockOffsetMs;
}

async function syncNshServerClock() {
  // 1) Try /api/time (Vercel serverless function or Node server.mjs)
  try {
    const t0 = Date.now();
    const res = await fetch(`./api/time?t=${t0}`, { cache: "no-store" });
    const t1 = Date.now();
    if (res.ok) {
      const data = await res.json();
      if (data && Number.isFinite(Number(data.nowMs))) {
        const rtt = Math.max(0, t1 - t0);
        nshServerClockOffsetMs = Math.round(Number(data.nowMs) + rtt / 2 - t1);
        nshClockSynced = true;
        return;
      }
    }
  } catch {}

  // 2) Fallback: HTTP Date header from ./data/version.json
  try {
    const t0 = Date.now();
    const res = await fetch(`./data/version.json?t=${t0}`, { method: "HEAD", cache: "no-store" });
    const t1 = Date.now();
    const dateHdr = res.headers.get("date");
    if (dateHdr) {
      const srvMs = Date.parse(dateHdr);
      if (Number.isFinite(srvMs)) {
        const rtt = Math.max(0, t1 - t0);
        nshServerClockOffsetMs = Math.round(srvMs + rtt / 2 - t1);
        nshClockSynced = true;
        return;
      }
    }
  } catch {}
}

function loadNshLocalPrefs() {
  try {
    const raw = JSON.parse(localStorage.getItem(NSH_PREFS_LOCAL_KEY) || "{}");
    nshLocalPrefs = {
      volume: Number.isFinite(Number(raw.volume)) ? Math.max(0, Math.min(100, Number(raw.volume))) : 80,
      audioMuted: Boolean(raw.audioMuted),
      videoMuted: Boolean(raw.videoMuted),
      bgPlay: Boolean(raw.bgPlay)
    };
  } catch {
    nshLocalPrefs = { ...nshDefaultLocalPrefs };
  }
}

function saveNshLocalPrefs() {
  try {
    localStorage.setItem(NSH_PREFS_LOCAL_KEY, JSON.stringify(nshLocalPrefs));
  } catch {}
}

function normalizeNshGlobalConfig(raw) {
  if (!raw || typeof raw !== "object") return { ...nshDefaultGlobalConfig };
  const pillMode = ["always", "intro", "hidden"].includes(raw.pillMode) ? raw.pillMode : "always";
  const seasons = Array.isArray(raw.seasons) && raw.seasons.length
    ? [...new Set(raw.seasons.map(Number).filter(n => Number.isFinite(n) && n > 0))].sort((a, b) => a - b)
    : [...nshDefaultGlobalConfig.seasons];
  return {
    pillMode,
    cropYt: false,
    autoHideHud: raw.autoHideHud !== false,
    includeNq: raw.includeNq !== false,
    seasons,
    configVersion: Number(raw.configVersion) || 1
  };
}

function formatNshOrdinalPlace(card) {
  if (!card) return "NQ";
  const st = String(card.status || "").toUpperCase();
  const rawPlace = card.place;
  if (rawPlace == null || rawPlace === "" || Number.isNaN(Number(rawPlace)) || st.includes("NQ")) {
    return "NQ";
  }
  const n = Math.floor(Number(rawPlace));
  if (n <= 0) return "NQ";
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  const mod10 = n % 10;
  if (mod10 === 1) return `${n}st`;
  if (mod10 === 2) return `${n}nd`;
  if (mod10 === 3) return `${n}rd`;
  return `${n}th`;
}

function isNshWinnerCard(card) {
  return formatNshOrdinalPlace(card) === "1st";
}

function nshMulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function nshHashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function getNshUtcDayKey(nowMs = getNshServerNowMs()) {
  const d = new Date(nowMs);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

function getNshMainContestPool() {
  const base = (ALL_CARDS || []).filter(c => !c.isNationalFinal && c.youtubeId);
  const seasonSet = new Set((nshGlobalConfig.seasons || []).map(Number));
  const filtered = base.filter(c => {
    if (seasonSet.size && !seasonSet.has(Number(c.season))) return false;
    if (!nshGlobalConfig.includeNq && formatNshOrdinalPlace(c) === "NQ") return false;
    return true;
  });
  return filtered.length ? filtered : base;
}

function buildNshDailyOrder(dayKey) {
  const pool = getNshMainContestPool();
  const arr = [...pool].sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const seedSig = `theunited-nonstophits-247-${dayKey}-v${nshGlobalConfig.configVersion}`;
  const rng = nshMulberry32(nshHashString(seedSig));
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function computeNshDeterministicLiveState(nowMs = getNshServerNowMs()) {
  const dayKey = getNshUtcDayKey(nowMs);
  const order = buildNshDailyOrder(dayKey);
  if (!order.length) {
    return { order: [], state: { dayKey, index: 0, cardId: "", startedAtServerMs: nowMs, seq: 1, configVersion: nshGlobalConfig.configVersion } };
  }
  const msInDay = ((nowMs % 86400000) + 86400000) % 86400000;
  const secOfDay = Math.floor(msInDay / 1000);
  const slotTotal = Math.floor(secOfDay / NSH_SLOT_FALLBACK_SEC);
  const index = slotTotal % order.length;
  const elapsedSec = secOfDay % NSH_SLOT_FALLBACK_SEC;
  const startedAtServerMs = nowMs - elapsedSec * 1000;
  return {
    order,
    state: {
      dayKey,
      index,
      cardId: order[index].id,
      startedAtServerMs,
      seq: slotTotal + 1,
      configVersion: nshGlobalConfig.configVersion
    }
  };
}

function setNshSyncStatusUI(synced, label = null) {
  const badge = document.getElementById("nsh-sync-badge");
  if (!badge) return;
  badge.classList.toggle("is-syncing", !synced);
  badge.textContent = label || (synced ? "✓ СИНХР." : "⟳ СИНХР...");
}

function updateNshResponsiveScale() {
  const stage = document.getElementById("nsh-stage");
  if (!stage) return;
  const isFs = Boolean(document.fullscreenElement === stage || document.webkitFullscreenElement === stage);
  stage.classList.toggle("is-fullscreen", isFs);
  const rect = stage.getBoundingClientRect();
  const w = rect.width || window.innerWidth || 1280;
  let scale;
  if (!isFs) {
    scale = Math.min(1, Math.max(0.36, w / 1920));
    if (rect.width > 120) nshWindowedScale = scale;
  } else {
    // Do NOT enlarge scale in fullscreen — preserve the exact windowed scale
    scale = nshWindowedScale;
  }
  stage.style.setProperty("--nsh-scale", scale.toFixed(4));
}

function showNshCurtain(ms = 1450, { instant = false } = {}) {
  const curtain = document.getElementById("nsh-curtain");
  if (!curtain) return;
  clearTimeout(nshCurtainTimer);
  if (instant) {
    curtain.classList.add("is-instant");
  } else {
    curtain.classList.remove("is-instant");
  }
  curtain.classList.add("is-visible");
  if (ms > 0) {
    nshCurtainTimer = setTimeout(() => {
      curtain.classList.remove("is-instant");
      curtain.classList.remove("is-visible");
    }, ms);
  }
}

function hideNshCurtain() {
  clearTimeout(nshCurtainTimer);
  const curtain = document.getElementById("nsh-curtain");
  if (!curtain) return;
  curtain.classList.remove("is-instant");
  curtain.classList.remove("is-visible");
}

function updateNshOverlayForCard(card) {
  if (!card) return;
  const placeStr = formatNshOrdinalPlace(card);
  const isWinner = isNshWinnerCard(card);
  const pill = document.getElementById("nsh-info-pill");
  const pillText = document.getElementById("nsh-pill-text");
  if (pillText) {
    pillText.innerHTML = `${escapeHtml(card.country)} S${escapeHtml(String(card.season))}<span class="nsh-pill-sep">|</span>${escapeHtml(card.artist)} - ${escapeHtml(card.song)}<span class="nsh-pill-sep">|</span><span class="nsh-pill-place">${escapeHtml(placeStr)}</span>`;
  }
  clearTimeout(nshPillHideTimer);
  if (pill) {
    pill.classList.toggle("is-winner", isWinner);
    if (nshGlobalConfig.pillMode === "hidden") {
      pill.classList.add("is-hidden");
    } else {
      pill.classList.remove("is-hidden");
      if (nshGlobalConfig.pillMode === "intro") {
        nshPillHideTimer = setTimeout(() => pill.classList.add("is-hidden"), 15000);
      }
    }
  }

  const nowCard = document.querySelector(".nsh-now-card");
  if (nowCard) nowCard.classList.toggle("is-winner", isWinner);
  const nowTitle = document.getElementById("nsh-now-title");
  const nowMeta = document.getElementById("nsh-now-meta");
  if (nowTitle) nowTitle.textContent = `${isWinner ? "🏆 " : ""}${card.artist} — ${card.song}`;
  if (nowMeta) {
    nowMeta.textContent = `${card.country} • Сезон ${card.season} • Результат: ${isWinner ? "1st (Победитель)" : placeStr} • Единый синхронный эфир 24/7`;
  }

  const upEl = document.getElementById("nsh-upnext-list");
  if (upEl && nshCurrentOrder.length) {
    const curIdx = Number(nshLiveState.index) || 0;
    const items = [];
    for (let k = 1; k <= 3; k++) {
      const nextCard = nshCurrentOrder[(curIdx + k) % nshCurrentOrder.length];
      if (!nextCard) continue;
      const pStr = formatNshOrdinalPlace(nextCard);
      const nextWin = isNshWinnerCard(nextCard);
      items.push(`
        <div class="nsh-upnext-row">
          <span><strong>${escapeHtml(nextCard.country)} S${nextCard.season}</strong> • ${escapeHtml(nextCard.artist)} — ${escapeHtml(nextCard.song)}</span>
          <span class="nsh-upnext-place ${nextWin ? "is-winner" : ""}">${nextWin ? "🏆 " : ""}${escapeHtml(pStr)}</span>
        </div>
      `);
    }
    upEl.innerHTML = items.join("");
  }
}

function syncNshControlsUI() {
  const isAdm = isAdminUser();
  const stage = document.getElementById("nsh-stage");
  if (stage) {
    stage.classList.remove("is-crop-on");
    stage.classList.toggle("is-video-muted", Boolean(nshLocalPrefs.videoMuted));
    if (!nshGlobalConfig.autoHideHud) stage.classList.remove("is-hud-hidden");
  }

  // Strictly hide Settings & Skip controls for regular users!
  const settingsBtn = document.getElementById("nsh-settings-btn");
  const settingsPanel = document.getElementById("nsh-settings-panel");
  const adminSkipBtn = document.getElementById("nsh-admin-skip-btn");
  if (settingsBtn) settingsBtn.style.display = isAdm ? "inline-flex" : "none";
  if (adminSkipBtn) adminSkipBtn.style.display = isAdm ? "inline-flex" : "none";
  if (!isAdm && settingsPanel) settingsPanel.style.display = "none";

  const viewersChip = document.getElementById("nsh-viewers-chip");
  if (viewersChip) viewersChip.textContent = `👁 ${Math.max(1, nshViewersCount)} в эфире`;

  const poolChip = document.getElementById("nsh-pool-count-chip");
  if (poolChip) {
    const cnt = getNshMainContestPool().length;
    poolChip.textContent = `${cnt} хитов основного конкурса`;
  }

  const muteAudioBtn = document.getElementById("nsh-mute-audio-btn");
  if (muteAudioBtn) {
    muteAudioBtn.textContent = nshLocalPrefs.audioMuted ? "🔇 Без звука" : "🔊 Звук";
    muteAudioBtn.classList.toggle("is-active", Boolean(nshLocalPrefs.audioMuted));
  }
  const volSlider = document.getElementById("nsh-vol-slider");
  if (volSlider) volSlider.value = String(nshLocalPrefs.volume);

  const muteVideoBtn = document.getElementById("nsh-mute-video-btn");
  if (muteVideoBtn) {
    muteVideoBtn.textContent = nshLocalPrefs.videoMuted ? "🙈 Видео выкл" : "🎬 Видео";
    muteVideoBtn.classList.toggle("is-active", Boolean(nshLocalPrefs.videoMuted));
  }

  const isFs = Boolean(stage && (document.fullscreenElement === stage || document.webkitFullscreenElement === stage));
  const fsLabel = isFs ? "🗗 Изначальный" : "⛶ Полный экран";
  const fsBtn = document.getElementById("nsh-fs-btn");
  const headFsBtn = document.getElementById("nsh-head-fs-btn");
  if (fsBtn) fsBtn.textContent = fsLabel;
  if (headFsBtn) headFsBtn.textContent = fsLabel;

  // Populate Admin settings panel controls
  if (isAdm) {
    const setPill = document.getElementById("nsh-set-pill-mode");
    if (setPill) setPill.value = nshGlobalConfig.pillMode;
    const setCrop = document.getElementById("nsh-set-crop");
    if (setCrop) setCrop.checked = Boolean(nshGlobalConfig.cropYt);
    const setAuto = document.getElementById("nsh-set-autohide");
    if (setAuto) setAuto.checked = Boolean(nshGlobalConfig.autoHideHud);
    const setNq = document.getElementById("nsh-set-nq");
    if (setNq) setNq.checked = Boolean(nshGlobalConfig.includeNq);
    const setBg = document.getElementById("nsh-set-bgplay");
    if (setBg) setBg.checked = Boolean(nshLocalPrefs.bgPlay);
    document.querySelectorAll('#nsh-seasons-checks input[type="checkbox"]').forEach(cb => {
      cb.checked = (nshGlobalConfig.seasons || []).includes(Number(cb.value));
    });
  }

  if (nshCurrentCard) updateNshOverlayForCard(nshCurrentCard);
}

function applyNshAudioState() {
  if (!nshYtPlayer || !nshYtReady) return;
  try {
    nshYtPlayer.setVolume(Math.max(0, Math.min(100, Number(nshLocalPrefs.volume) || 80)));
    if (nshLocalPrefs.audioMuted) nshYtPlayer.mute();
    else nshYtPlayer.unMute();
  } catch {}
}

function wakeNshHud() {
  const stage = document.getElementById("nsh-stage");
  if (!stage) return;
  stage.classList.remove("is-hud-hidden");
  clearTimeout(nshHudHideTimer);
  if (!nshGlobalConfig.autoHideHud) return;
  const settingsOpen = isAdminUser() && document.getElementById("nsh-settings-panel")?.style.display === "block";
  if (settingsOpen) return;
  nshHudHideTimer = setTimeout(() => {
    const panelOpen = isAdminUser() && document.getElementById("nsh-settings-panel")?.style.display === "block";
    if (!panelOpen && nshGlobalConfig.autoHideHud) {
      stage.classList.add("is-hud-hidden");
    }
  }, 3000);
}

function broadcastNshCurrentState({ force = false } = {}) {
  if (!nshRoom || !nshLiveState.cardId) return;
  if (!force && !nshIsBeacon && !isAdminUser()) return;
  nshRoom.sendSync({
    ...nshLiveState,
    config: nshGlobalConfig,
    senderId: nshClientId,
    senderIsAdmin: isAdminUser(),
    sentAtServerMs: getNshServerNowMs()
  });
}

function applyIncomingNshSync(payload, { forceReload = false } = {}) {
  if (!payload || !payload.cardId || !Number.isFinite(Number(payload.startedAtServerMs))) return;

  // Apply global config if newer
  if (payload.config && typeof payload.config === "object") {
    const incomingCfg = normalizeNshGlobalConfig(payload.config);
    if (incomingCfg.configVersion >= nshGlobalConfig.configVersion || payload.senderIsAdmin) {
      nshGlobalConfig = incomingCfg;
    }
  }

  const incomingSeq = Number(payload.seq) || 0;
  const currentSeq = Number(nshLiveState.seq) || 0;
  const sameTrack = payload.cardId === nshLiveState.cardId && Math.abs(Number(payload.startedAtServerMs) - Number(nshLiveState.startedAtServerMs)) < 1500;

  // Resolve initial join wait immediately when a peer replies
  if (nshAwaitingPeerSync && nshPeerSyncResolve) {
    nshAwaitingPeerSync = false;
    const fn = nshPeerSyncResolve;
    nshPeerSyncResolve = null;
    fn(payload);
  }

  // Ignore stale lower-sequence packets unless sent by an admin or day changed
  if (!forceReload && !payload.senderIsAdmin && payload.dayKey === nshLiveState.dayKey && incomingSeq < currentSeq) {
    return;
  }

  const targetDay = payload.dayKey || getNshUtcDayKey();
  if (!nshCurrentOrder.length || nshLiveState.dayKey !== targetDay || nshLiveState.configVersion !== nshGlobalConfig.configVersion) {
    nshCurrentOrder = buildNshDailyOrder(targetDay);
  }

  let idx = nshCurrentOrder.findIndex(c => c.id === payload.cardId);
  if (idx === -1) {
    idx = Number.isFinite(Number(payload.index)) ? (Number(payload.index) % Math.max(1, nshCurrentOrder.length)) : 0;
  }
  const card = nshCurrentOrder[idx] || (ALL_CARDS || []).find(c => c.id === payload.cardId);
  if (!card) return;

  nshLiveState = {
    dayKey: targetDay,
    index: idx,
    cardId: card.id,
    startedAtServerMs: Number(payload.startedAtServerMs),
    seq: Math.max(incomingSeq, currentSeq),
    configVersion: nshGlobalConfig.configVersion
  };

  syncNshControlsUI();

  const expectedSec = Math.max(0, (getNshServerNowMs() - nshLiveState.startedAtServerMs) / 1000);
  if (sameTrack && nshCurrentCard?.id === card.id && nshYtPlayer && nshYtReady && !forceReload) {
    // Same track: gently check drift only
    checkNshPlaybackDrift();
    return;
  }

  playNshCardSynced(card, expectedSec);
}

function advanceNshBroadcastTrack({ forceBroadcast = false } = {}) {
  if (!nshActive) return;
  clearTimeout(nshEndedGraceTimer);
  const todayKey = getNshUtcDayKey();
  if (!nshCurrentOrder.length || nshLiveState.dayKey !== todayKey) {
    nshCurrentOrder = buildNshDailyOrder(todayKey);
  }
  if (!nshCurrentOrder.length) return;

  const nextIdx = ((Number(nshLiveState.index) || 0) + 1) % nshCurrentOrder.length;
  const nextCard = nshCurrentOrder[nextIdx];
  const nowMs = getNshServerNowMs();

  nshLiveState = {
    dayKey: todayKey,
    index: nextIdx,
    cardId: nextCard.id,
    startedAtServerMs: nowMs,
    seq: (Number(nshLiveState.seq) || 0) + 1,
    configVersion: nshGlobalConfig.configVersion
  };

  if (forceBroadcast || nshIsBeacon || isAdminUser()) {
    broadcastNshCurrentState({ force: true });
  }
  playNshCardSynced(nextCard, 0);
}

// Fast 300ms guard that raises the broadcast curtain & switches tracks BEFORE YouTube's
// end-screen recommendations ("More Videos" / End Screen cards) can appear!
function checkNshEndScreenGuard() {
  if (!nshActive || !nshYtPlayer || !nshYtReady || nshEndTransitioning) return;
  try {
    const st = typeof nshYtPlayer.getPlayerState === "function" ? nshYtPlayer.getPlayerState() : -1;
    if (st !== 1) return; // only while PLAYING
    const dur = Number(nshYtPlayer.getDuration?.() || 0);
    if (!(dur > 15)) return;
    const cur = Number(nshYtPlayer.getCurrentTime?.() || 0);
    const remaining = dur - cur;

    // 2.6s before video ends: smoothly raise broadcast curtain so YouTube end-recommendations never show
    if (remaining <= 2.6 && remaining > 0) {
      showNshCurtain(0);
    }
    // 1.3s before video ends: advance seamlessly to the next track before YT reaches ENDED screen
    if (remaining <= 1.3) {
      nshEndTransitioning = true;
      showNshCurtain(0);
      if (nshIsBeacon || isAdminUser() || nshViewersCount <= 1) {
        advanceNshBroadcastTrack({ forceBroadcast: true });
      } else {
        clearTimeout(nshEndedGraceTimer);
        nshEndedGraceTimer = setTimeout(() => {
          if (nshActive) advanceNshBroadcastTrack({ forceBroadcast: false });
        }, 2000);
      }
    }
  } catch {}
}

function checkNshPlaybackDrift() {
  if (!nshActive || !nshYtPlayer || !nshYtReady || !nshLiveState.startedAtServerMs) return;
  try {
    const st = typeof nshYtPlayer.getPlayerState === "function" ? nshYtPlayer.getPlayerState() : -1;
    const expectedSec = Math.max(0, (getNshServerNowMs() - nshLiveState.startedAtServerMs) / 1000);
    const dur = Number(nshYtPlayer.getDuration?.() || 0);

    // If current video duration is known and expected live time passed the pre-end threshold -> advance cleanly
    if (dur > 12 && expectedSec >= dur - 1.5 && !nshEndTransitioning) {
      nshEndTransitioning = true;
      showNshCurtain(0);
      if (nshIsBeacon || isAdminUser() || nshViewersCount <= 1) {
        advanceNshBroadcastTrack({ forceBroadcast: true });
      }
      return;
    }

    if (st === 1) { // PLAYING
      const curSec = Number(nshYtPlayer.getCurrentTime?.() || 0);
      const drift = Math.abs(curSec - expectedSec);
      if (drift > 2.2 && (!dur || expectedSec < dur - 2.8)) {
        setNshSyncStatusUI(false, "⟳ ПОДСТРОЙКА...");
        nshYtPlayer.seekTo(expectedSec, true);
        setTimeout(() => setNshSyncStatusUI(true), 1200);
      } else {
        setNshSyncStatusUI(true);
      }
    } else if (st === 2) {
      // Cover YouTube's pause "More Videos" shelf instantly and resume live playback
      showNshCurtain(1100, { instant: true });
      nshYtPlayer.seekTo(expectedSec, true);
      nshYtPlayer.playVideo();
    }
  } catch {}
}

async function ensureNshYtPlayer(videoId, startSec = 0) {
  const apiOk = await ensureBlindYtApi();
  if (!apiOk || !window.YT || !window.YT.Player) {
    toast("Не удалось загрузить YouTube плеер. Проверьте подключение.");
    return false;
  }
  const safeStart = Math.max(0, Math.floor(startSec || 0));
  if (nshYtPlayer && nshYtReady) {
    try {
      nshYtPlayer.loadVideoById({ videoId, startSeconds: safeStart });
      applyNshAudioState();
      return true;
    } catch {}
  }

  const mount = document.getElementById("nsh-yt-mount");
  if (!mount) return false;
  mount.innerHTML = '<div id="nsh-yt-iframe"></div>';

  return new Promise((resolve) => {
    nshYtReady = false;
    try {
      nshYtPlayer = new window.YT.Player("nsh-yt-iframe", {
        width: "100%",
        height: "100%",
        videoId,
        playerVars: {
          autoplay: 1,
          controls: 0,
          disablekb: 1,
          fs: 0,
          iv_load_policy: 3,
          cc_load_policy: 0,
          modestbranding: 1,
          rel: 0,
          playsinline: 1,
          start: safeStart,
          origin: window.location.origin && window.location.origin.startsWith("http") ? window.location.origin : undefined
        },
        events: {
          onReady: (ev) => {
            nshYtReady = true;
            try {
              ev.target.setVolume(Math.max(0, Math.min(100, Number(nshLocalPrefs.volume) || 80)));
              if (nshLocalPrefs.audioMuted) ev.target.mute();
              else ev.target.unMute();
              ev.target.playVideo();
              setTimeout(() => {
                if (!nshActive || !nshYtPlayer) return;
                const st = typeof nshYtPlayer.getPlayerState === "function" ? nshYtPlayer.getPlayerState() : -1;
                if (st !== 1 && st !== 3) {
                  try {
                    nshYtPlayer.mute();
                    nshYtPlayer.playVideo();
                    const btn = document.getElementById("nsh-autoplay-unmute");
                    if (btn && !nshLocalPrefs.audioMuted) btn.style.display = "inline-flex";
                  } catch {}
                }
              }, 1400);
            } catch {}
            resolve(true);
          },
          onStateChange: (ev) => {
            if (!nshActive) return;
            const YTState = window.YT?.PlayerState || {};
            if (ev.data === YTState.PLAYING) {
              nshConsecutiveErrors = 0;
              clearTimeout(nshStallWatchTimer);
              clearTimeout(nshEndedGraceTimer);
              try {
                const dur = Number(ev.target.getDuration?.() || 0);
                const expectedSec = Math.max(0, (getNshServerNowMs() - nshLiveState.startedAtServerMs) / 1000);
                if (dur > 10 && expectedSec >= dur - 2.0) {
                  if (nshIsBeacon || isAdminUser() || nshViewersCount <= 1) {
                    advanceNshBroadcastTrack({ forceBroadcast: true });
                  }
                  return;
                }
                const cur = Number(ev.target.getCurrentTime?.() || 0);
                if (Math.abs(cur - expectedSec) > 2.2) {
                  ev.target.seekTo(expectedSec, true);
                }
              } catch {}
              setNshSyncStatusUI(true);
              showNshCurtain(950);
            } else if (ev.data === YTState.PAUSED) {
              // Instantly cover YouTube's pause recommendations shelf and resume live stream
              showNshCurtain(0, { instant: true });
              setTimeout(() => {
                if (!nshActive || !nshYtPlayer || nshEndTransitioning) return;
                try { nshYtPlayer.playVideo(); } catch {}
              }, 150);
            } else if (ev.data === YTState.ENDED) {
              // Instant curtain blocks YouTube's end-of-video recommendations screen completely
              showNshCurtain(0, { instant: true });
              if (!nshEndTransitioning) {
                nshEndTransitioning = true;
                if (nshIsBeacon || isAdminUser() || nshViewersCount <= 1) {
                  advanceNshBroadcastTrack({ forceBroadcast: true });
                } else {
                  clearTimeout(nshEndedGraceTimer);
                  nshEndedGraceTimer = setTimeout(() => {
                    if (nshActive) advanceNshBroadcastTrack({ forceBroadcast: false });
                  }, 2000);
                }
              }
            }
          },
          onError: () => {
            if (!nshActive) return;
            nshConsecutiveErrors++;
            clearTimeout(nshStallWatchTimer);
            if (nshConsecutiveErrors >= 12) {
              hideNshCurtain();
              toast("Несколько видео подряд недоступны для встраивания. Попробуйте позже.");
              return;
            }
            showNshCurtain(1800);
            setTimeout(() => advanceNshBroadcastTrack({ forceBroadcast: nshIsBeacon || isAdminUser() }), 450);
          }
        }
      });
    } catch {
      resolve(false);
    }
  });
}

async function playNshCardSynced(card, startSec = 0) {
  if (!card || !card.youtubeId) return;
  nshEndTransitioning = false;
  nshCurrentCard = card;
  nshPendingSeekSec = Math.max(0, Number(startSec) || 0);
  showNshCurtain(0);
  updateNshOverlayForCard(card);

  clearTimeout(nshStallWatchTimer);
  nshStallWatchTimer = setTimeout(() => {
    if (!nshActive || !nshYtPlayer) return;
    const st = typeof nshYtPlayer.getPlayerState === "function" ? nshYtPlayer.getPlayerState() : -1;
    if (st === -1 || st === 5) {
      if (nshIsBeacon || isAdminUser() || nshViewersCount <= 1) {
        advanceNshBroadcastTrack({ forceBroadcast: true });
      }
    }
  }, 9000);

  await ensureNshYtPlayer(card.youtubeId, nshPendingSeekSec);
}

function startNshSyncLoops() {
  clearInterval(nshDriftCheckInterval);
  clearInterval(nshBeaconHeartbeatInterval);
  clearInterval(nshEndGuardInterval);
  nshEndGuardInterval = setInterval(checkNshEndScreenGuard, 300);
  nshDriftCheckInterval = setInterval(checkNshPlaybackDrift, 3500);
  nshBeaconHeartbeatInterval = setInterval(() => {
    if (!nshActive) return;
    if (nshIsBeacon && nshLiveState.cardId) {
      broadcastNshCurrentState({ force: false });
    }
  }, 8000);
}

function stopNshSyncLoops() {
  clearInterval(nshDriftCheckInterval);
  clearInterval(nshBeaconHeartbeatInterval);
  clearInterval(nshEndGuardInterval);
  clearTimeout(nshStallWatchTimer);
  clearTimeout(nshEndedGraceTimer);
  nshDriftCheckInterval = null;
  nshBeaconHeartbeatInterval = null;
  nshEndGuardInterval = null;
}

async function connectAndSyncNshBroadcast({ forceResync = false } = {}) {
  setNshSyncStatusUI(false, "⟳ СИНХР...");
  if (!nshClockSynced || forceResync) {
    await syncNshServerClock();
  }

  // Load global admin config from Supabase if available
  if (isSupabaseConfigured()) {
    try {
      const cloudCfg = await fetchNonStopConfigCloud();
      if (cloudCfg) {
        nshGlobalConfig = normalizeNshGlobalConfig(cloudCfg);
        syncNshControlsUI();
      }
    } catch {}
  }

  // Join Realtime broadcast room (if Supabase configured & not joined yet)
  if (isSupabaseConfigured() && !nshRoom) {
    try {
      nshRoom = await joinNonStopBroadcastRoom({
        clientId: nshClientId,
        isAdmin: isAdminUser(),
        username: state.username || "Guest",
        onSyncState: (payload) => {
          if (!nshActive) return;
          applyIncomingNshSync(payload);
        },
        onConfigUpdate: (cfgPayload) => {
          nshGlobalConfig = normalizeNshGlobalConfig(cfgPayload);
          syncNshControlsUI();
          if (nshActive) {
            const det = computeNshDeterministicLiveState();
            nshCurrentOrder = det.order;
            if (nshCurrentCard) updateNshOverlayForCard(nshCurrentCard);
          }
        },
        onWhoRequest: () => {
          if (nshActive && nshLiveState.cardId && (nshIsBeacon || isAdminUser())) {
            broadcastNshCurrentState({ force: true });
          }
        },
        onViewersChange: (count, leaderId) => {
          nshViewersCount = Math.max(1, Number(count) || 1);
          nshLeaderId = leaderId || nshClientId;
          nshIsBeacon = (nshLeaderId === nshClientId);
          syncNshControlsUI();
        }
      });
    } catch {}
  }

  // Ask existing viewers/beacon for exact current broadcast state (wait up to 900ms)
  let peerPayload = null;
  if (nshRoom && nshViewersCount > 1) {
    peerPayload = await new Promise((resolve) => {
      nshAwaitingPeerSync = true;
      let settled = false;
      const done = (val) => {
        if (settled) return;
        settled = true;
        nshAwaitingPeerSync = false;
        nshPeerSyncResolve = null;
        clearTimeout(t);
        resolve(val);
      };
      nshPeerSyncResolve = done;
      const t = setTimeout(() => done(null), 950);
      nshRoom.sendWho();
    });
  } else if (nshRoom) {
    // Still ping once briefly in case presence hasn't propagated yet
    peerPayload = await new Promise((resolve) => {
      nshAwaitingPeerSync = true;
      let settled = false;
      const done = (val) => {
        if (settled) return;
        settled = true;
        nshAwaitingPeerSync = false;
        nshPeerSyncResolve = null;
        clearTimeout(t);
        resolve(val);
      };
      nshPeerSyncResolve = done;
      const t = setTimeout(() => done(null), 600);
      nshRoom.sendWho();
    });
  }

  if (!nshActive) return;

  if (peerPayload) {
    applyIncomingNshSync(peerPayload, { forceReload: forceResync });
  } else {
    // First viewer or offline fallback: lock strictly to server-clock deterministic 24/7 schedule
    const det = computeNshDeterministicLiveState(getNshServerNowMs());
    nshCurrentOrder = det.order;
    nshLiveState = det.state;
    const card = nshCurrentOrder[nshLiveState.index];
    if (card) {
      const startSec = Math.max(0, (getNshServerNowMs() - nshLiveState.startedAtServerMs) / 1000);
      if (nshRoom) broadcastNshCurrentState({ force: true });
      await playNshCardSynced(card, startSec);
    }
  }

  startNshSyncLoops();
}

function toggleNshFullscreen() {
  const stage = document.getElementById("nsh-stage");
  if (!stage) return;
  const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
  if (fsEl === stage) {
    if (document.exitFullscreen) document.exitFullscreen().catch(() => {});
    else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
  } else {
    if (stage.requestFullscreen) stage.requestFullscreen().catch(() => {});
    else if (stage.webkitRequestFullscreen) stage.webkitRequestFullscreen();
  }
}

function onEnterNonStopHitsTab() {
  nshActive = true;
  updateNshResponsiveScale();
  syncNshControlsUI();
  wakeNshHud();
  connectAndSyncNshBroadcast({ forceResync: false });
}

function onLeaveNonStopHitsTab() {
  if (isAdminUser() && nshLocalPrefs.bgPlay) return;
  nshActive = false;
  stopNshSyncLoops();
  clearTimeout(nshCurtainTimer);
  try { nshYtPlayer?.pauseVideo?.(); } catch {}
  if (nshRoom) {
    const r = nshRoom;
    nshRoom = null;
    r.leave().catch(() => {});
  }
}

function bindNonStopHits() {
  loadNshLocalPrefs();

  const seasonsWrap = document.getElementById("nsh-seasons-checks");
  if (seasonsWrap) {
    const availSeasons = [...new Set((ALL_CARDS || []).filter(c => !c.isNationalFinal && c.youtubeId).map(c => Number(c.season)))].sort((a, b) => a - b);
    const list = availSeasons.length ? availSeasons : [1, 2, 3, 4, 5, 6, 7, 8];
    seasonsWrap.innerHTML = list.map(s => `
      <label class="nsh-season-chip">
        <input type="checkbox" value="${s}" ${nshGlobalConfig.seasons.includes(s) ? "checked" : ""} />
        <span>S${s}</span>
      </label>
    `).join("");
  }

  const stage = document.getElementById("nsh-stage");
  if (stage) {
    stage.addEventListener("mousemove", wakeNshHud);
    stage.addEventListener("touchstart", wakeNshHud, { passive: true });
    if (typeof ResizeObserver !== "undefined") {
      nshResizeObs = new ResizeObserver(() => updateNshResponsiveScale());
      nshResizeObs.observe(stage);
    }
  }
  window.addEventListener("resize", updateNshResponsiveScale);
  document.addEventListener("fullscreenchange", () => {
    updateNshResponsiveScale();
    syncNshControlsUI();
    wakeNshHud();
  });
  document.addEventListener("webkitfullscreenchange", () => {
    updateNshResponsiveScale();
    syncNshControlsUI();
    wakeNshHud();
  });

  document.getElementById("nsh-shield")?.addEventListener("dblclick", toggleNshFullscreen);
  document.getElementById("nsh-shield")?.addEventListener("click", () => {
    const panel = document.getElementById("nsh-settings-panel");
    if (panel && panel.style.display === "block") panel.style.display = "none";
    wakeNshHud();
  });

  document.getElementById("nsh-fs-btn")?.addEventListener("click", toggleNshFullscreen);
  document.getElementById("nsh-head-fs-btn")?.addEventListener("click", toggleNshFullscreen);

  document.getElementById("nsh-autoplay-unmute")?.addEventListener("click", () => {
    nshLocalPrefs.audioMuted = false;
    saveNshLocalPrefs();
    applyNshAudioState();
    try { nshYtPlayer?.playVideo?.(); } catch {}
    const btn = document.getElementById("nsh-autoplay-unmute");
    if (btn) btn.style.display = "none";
    syncNshControlsUI();
  });

  document.getElementById("nsh-mute-audio-btn")?.addEventListener("click", () => {
    nshLocalPrefs.audioMuted = !nshLocalPrefs.audioMuted;
    saveNshLocalPrefs();
    applyNshAudioState();
    const unmutePrompt = document.getElementById("nsh-autoplay-unmute");
    if (unmutePrompt && !nshLocalPrefs.audioMuted) unmutePrompt.style.display = "none";
    syncNshControlsUI();
    wakeNshHud();
  });

  document.getElementById("nsh-vol-slider")?.addEventListener("input", (e) => {
    const v = Math.max(0, Math.min(100, parseInt(e.target.value, 10) || 0));
    nshLocalPrefs.volume = v;
    if (v === 0) nshLocalPrefs.audioMuted = true;
    else if (nshLocalPrefs.audioMuted) nshLocalPrefs.audioMuted = false;
    saveNshLocalPrefs();
    applyNshAudioState();
    syncNshControlsUI();
  });

  document.getElementById("nsh-mute-video-btn")?.addEventListener("click", () => {
    nshLocalPrefs.videoMuted = !nshLocalPrefs.videoMuted;
    saveNshLocalPrefs();
    syncNshControlsUI();
    wakeNshHud();
  });

  document.getElementById("nsh-sync-btn")?.addEventListener("click", async () => {
    await connectAndSyncNshBroadcast({ forceResync: true });
    toast("📡 Эфир синхронизирован с сервером 24/7!");
    wakeNshHud();
  });

  // === ADMIN-ONLY CONTROLS (strictly gated by isAdminUser()) ===
  const panel = document.getElementById("nsh-settings-panel");
  document.getElementById("nsh-settings-btn")?.addEventListener("click", () => {
    if (!isAdminUser()) return;
    if (!panel) return;
    panel.style.display = panel.style.display === "block" ? "none" : "block";
    syncNshControlsUI();
    wakeNshHud();
  });
  document.getElementById("nsh-settings-close")?.addEventListener("click", () => {
    if (panel) panel.style.display = "none";
    wakeNshHud();
  });

  const handleAdminSkip = () => {
    if (!isAdminUser()) return;
    advanceNshBroadcastTrack({ forceBroadcast: true });
    toast("⏭ Переключено на следующий хит для всех зрителей!");
    wakeNshHud();
  };
  document.getElementById("nsh-admin-skip-btn")?.addEventListener("click", handleAdminSkip);
  document.getElementById("nsh-admin-skip-panel")?.addEventListener("click", handleAdminSkip);

  document.getElementById("nsh-set-bgplay")?.addEventListener("change", (e) => {
    if (!isAdminUser()) return;
    nshLocalPrefs.bgPlay = Boolean(e.target.checked);
    saveNshLocalPrefs();
  });

  document.getElementById("nsh-admin-save-cfg")?.addEventListener("click", async () => {
    if (!isAdminUser()) return;
    const pickedSeasons = [...document.querySelectorAll('#nsh-seasons-checks input[type="checkbox"]:checked')].map(el => Number(el.value));
    if (!pickedSeasons.length) {
      return toast("Выберите хотя бы один сезон для ротации эфира.");
    }

    const nextCfg = normalizeNshGlobalConfig({
      pillMode: document.getElementById("nsh-set-pill-mode")?.value || "always",
      cropYt: false,
      autoHideHud: Boolean(document.getElementById("nsh-set-autohide")?.checked),
      includeNq: Boolean(document.getElementById("nsh-set-nq")?.checked),
      seasons: pickedSeasons,
      configVersion: (Number(nshGlobalConfig.configVersion) || 1) + 1
    });

    nshGlobalConfig = nextCfg;
    syncNshControlsUI();

    if (isSupabaseConfigured()) {
      try {
        await saveNonStopConfigCloud(nextCfg);
      } catch (err) {
        toast(`Локально применено (ошибка облака: ${err.message || err})`);
      }
    }
    if (nshRoom) {
      await nshRoom.sendConfig(nextCfg);
    }
    // Rebuild playlist order with updated filters & broadcast current live track to all
    const det = computeNshDeterministicLiveState(getNshServerNowMs());
    nshCurrentOrder = det.order;
    if (nshCurrentCard && !nshCurrentOrder.some(c => c.id === nshCurrentCard.id)) {
      nshLiveState = det.state;
      broadcastNshCurrentState({ force: true });
      await playNshCardSynced(nshCurrentOrder[nshLiveState.index], 0);
    } else {
      broadcastNshCurrentState({ force: true });
      if (nshCurrentCard) updateNshOverlayForCard(nshCurrentCard);
    }
    toast("💾 Настройки эфира применены для всех зрителей!");
  });

  syncNshControlsUI();
  updateNshResponsiveScale();

  if (document.getElementById("sec-nonstop")?.classList.contains("active")) {
    onEnterNonStopHitsTab();
  }
}

bindNonStopHits();
