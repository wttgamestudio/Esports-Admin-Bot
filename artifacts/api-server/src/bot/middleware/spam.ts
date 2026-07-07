import type { BotContext } from "../types.js";
import { PROFANITY_PATTERNS, URL_PATTERN, SPAM_THRESHOLD, FLOOD_THRESHOLD } from "../constants.js";
import { warnUser } from "../services/moderation.js";
import { getAdminLevel } from "../services/user.js";

interface MessageRecord {
  count: number;
  firstAt: number;
  lastMessage: string;
  sameCount: number;
}

const userMessages = new Map<string, MessageRecord>();

export async function spamMiddleware(ctx: BotContext, next: () => Promise<void>): Promise<void> {
  if (!ctx.message || !ctx.from || !ctx.chat) return next();
  const msg = ctx.message as any;
  if (!msg.text) return next();

  const text = msg.text as string;
  if (text.startsWith("/")) return next();

  const userId = ctx.from.id;
  const chatId = ctx.chat.id;

  // Admins bypass auto-moderation
  const adminLevel = await getAdminLevel(userId);
  if (adminLevel >= 4) return next();

  const key = `${chatId}:${userId}`;
  const now = Date.now();
  const record = userMessages.get(key);

  // Update record
  const newRecord: MessageRecord = {
    count: record && now - record.firstAt < 5000 ? record.count + 1 : 1,
    firstAt: record && now - record.firstAt < 5000 ? record.firstAt : now,
    lastMessage: text,
    sameCount: record && record.lastMessage === text ? record.sameCount + 1 : 1,
  };
  userMessages.set(key, newRecord);

  // Clean up old records periodically
  if (Math.random() < 0.01) {
    for (const [k, v] of userMessages.entries()) {
      if (now - v.firstAt > 60000) userMessages.delete(k);
    }
  }

  let violation: string | null = null;

  // Flood detection: >5 messages in 5 seconds
  if (newRecord.count >= SPAM_THRESHOLD) {
    violation = "Флуд";
  }

  // Same message repeated
  if (newRecord.sameCount >= 3) {
    violation = "Спам (одинаковые сообщения)";
  }

  // Unsolicited URLs
  if (URL_PATTERN.test(text)) {
    const isTgLink = /t\.me\//i.test(text);
    const isAdminLink = adminLevel >= 4;
    if (!isTgLink && !isAdminLink) {
      violation = "Неразрешённые ссылки";
    }
  }
  URL_PATTERN.lastIndex = 0;

  // Profanity check
  if (!violation) {
    for (const pattern of PROFANITY_PATTERNS) {
      if (pattern.test(text)) {
        violation = "Нецензурная лексика";
        break;
      }
    }
  }

  if (violation) {
    userMessages.delete(key);

    try {
      await ctx.deleteMessage();
    } catch { /* May fail if bot has no delete rights */ }

    const { warnCount, action } = await warnUser(ctx, userId, chatId, 0 /* system */, violation);

    let reply = `⚠️ <a href="tg://user?id=${userId}">${escapeHtml(ctx.from.first_name)}</a>, нарушение: <b>${violation}</b> (${warnCount}/4)`;

    if (action === "warned+muted") reply += `\n🔇 Мут на 30 минут`;
    else if (action === "warned+muted_24h") reply += `\n🔇 Мут на 24 часа`;
    else if (action === "warned+banned") reply += `\n🚫 Бан за систематические нарушения`;

    await ctx.replyWithHTML(reply);
    return; // Don't process further
  }

  return next();
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
