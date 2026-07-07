export const CREATOR_ID = 1302073426;

export const ADMIN_LEVELS: Record<number, string> = {
  10: "👑 Creator",
  9: "🔱 Co-Owner",
  8: "⚡ Head Admin",
  7: "🌟 Senior Admin",
  6: "🏆 Tournament Manager",
  5: "🎉 Event Manager",
  4: "🛡️ Moderator",
  3: "🤝 Helper",
  2: "🔰 Trial Moderator",
  1: "📋 Junior Moderator",
};

export const ADMIN_LEVEL_NAMES: Record<number, string> = {
  10: "Creator",
  9: "Co-Owner",
  8: "Head Admin",
  7: "Senior Admin",
  6: "Tournament Manager",
  5: "Event Manager",
  4: "Moderator",
  3: "Helper",
  2: "Trial Moderator",
  1: "Junior Moderator",
};

// Permissions by admin level — level N includes all perms of levels below it
export const PERMISSIONS: Record<string, number> = {
  // Level 1 — Junior Moderator
  HELP_USERS: 1,
  VIEW_RULES: 1,

  // Level 2 — Trial Moderator
  WARN_USER: 2,
  VIEW_HISTORY: 2,

  // Level 3 — Helper
  MUTE_USER: 3,
  UNMUTE_USER: 3,
  CLEAR_MESSAGES: 3,

  // Level 4 — Moderator
  BAN_USER: 4,
  UNBAN_USER: 4,
  KICK_USER: 4,
  PURGE_MESSAGES: 4,
  MANAGE_REPORTS: 4,
  ANNOUNCE: 4,

  // Level 5 — Event Manager
  MANAGE_POLLS: 5,
  CREATE_EVENT: 5,
  ECONOMY_GIVE: 5,

  // Level 6 — Tournament Manager
  CREATE_TOURNAMENT: 6,
  EDIT_TOURNAMENT: 6,
  DELETE_TOURNAMENT: 6,
  SET_TOURNAMENT_WINNERS: 6,
  MANAGE_SHOP: 6,

  // Level 7 — Senior Admin
  MANAGE_ADMINS_L1_L3: 7,
  VIEW_ALL_LOGS: 7,
  ECONOMY_ADMIN: 7,

  // Level 8 — Head Admin
  MANAGE_ADMINS_L1_L6: 8,
  MANAGE_BOT_SETTINGS: 8,
  GENERATE_ADMIN_LINKS: 8,

  // Level 9 — Co-Owner
  MANAGE_ADMINS_L1_L8: 9,
  MANAGE_PERMISSIONS: 9,

  // Level 10 — Creator (all permissions)
  FULL_ACCESS: 10,
};

export const XP_PER_MESSAGE = 5;
export const COINS_PER_MESSAGE = 1;
export const XP_PER_LEVEL_BASE = 100;
export const LEVEL_XP_MULTIPLIER = 1.5;

export const DAILY_STREAK_BONUS_COINS = 50;
export const DAILY_STREAK_BONUS_XP = 25;

export const SPAM_THRESHOLD = 5; // messages per 5 seconds
export const FLOOD_THRESHOLD = 10; // same message count
export const COOLDOWN_GAMES = 30; // seconds
export const COOLDOWN_DAILY = 20 * 60 * 60 * 1000; // 20 hours in ms

// Russian profanity patterns (regex)
export const PROFANITY_PATTERNS = [
  /\bхуй\b/i,
  /\bпизд/i,
  /\bеба/i,
  /\bёба/i,
  /\bблядь/i,
  /\bблять/i,
  /\bсука\b/i,
  /\bпидор/i,
  /\bпидар/i,
  /\bзалупа/i,
  /\bмудак/i,
  /\bшлюха/i,
  /\bнахуй/i,
  /\bпохуй/i,
  /\bахуе/i,
  /\bохуе/i,
  /\bохуи/i,
  /\bблин\b/i, // mild, skip
  /fuck/i,
  /shit(?!ake)/i,
  /\basshole/i,
  /\bbitch\b/i,
  /nigger/i,
  /faggot/i,
];

// URL pattern
export const URL_PATTERN = /(?:https?:\/\/|www\.)\S+/gi;

// Telegram invite link pattern (allowed)
export const TG_INVITE_PATTERN = /t\.me\/(?:joinchat|[+]|(?![A-Z]))\S+/gi;
