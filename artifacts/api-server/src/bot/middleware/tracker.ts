import type { BotContext } from "../types.js";
import { getOrCreateUser, getAdminLevel } from "../services/user.js";
import { giveCoins, giveXp, checkAndAwardAchievements, updateMissionProgress } from "../services/economy.js";
import { XP_PER_MESSAGE, COINS_PER_MESSAGE } from "../constants.js";
import { db, usersTable } from "@workspace/db";
import { eq, sql } from "drizzle-orm";

// Track last XP earn time per user to prevent spam-farming
const lastXpTime = new Map<number, number>();
const XP_COOLDOWN = 10000; // 10 seconds between XP gains from messages

export async function xpTrackerMiddleware(ctx: BotContext, next: () => Promise<void>): Promise<void> {
  if (!ctx.message || !ctx.from) return next();
  const msg = ctx.message as any;
  if (!msg.text || msg.text.startsWith("/")) return next();

  const userId = ctx.from.id;
  const now = Date.now();
  const lastTime = lastXpTime.get(userId) ?? 0;

  // Ensure user exists
  const user = await getOrCreateUser(ctx.from);

  // Update message count
  await db.update(usersTable).set({
    messageCount: sql`${usersTable.messageCount} + 1`,
    lastMessageAt: new Date(),
    updatedAt: new Date(),
  }).where(eq(usersTable.id, userId));

  // XP/Coins with cooldown to prevent farming
  if (now - lastTime >= XP_COOLDOWN) {
    lastXpTime.set(userId, now);

    // Apply boosts
    const xpBoostActive = user.xpBoostUntil && new Date() < new Date(user.xpBoostUntil);
    const coinBoostActive = user.coinBoostUntil && new Date() < new Date(user.coinBoostUntil);

    const xpGain = xpBoostActive ? XP_PER_MESSAGE * 2 : XP_PER_MESSAGE;
    const coinGain = coinBoostActive ? COINS_PER_MESSAGE * 2 : COINS_PER_MESSAGE;

    const result = await giveXp(userId, xpGain, "Активность в чате");
    await giveCoins(userId, coinGain, "Активность в чате", "earn");

    // Track missions
    await updateMissionProgress(userId, "messages");

    // Check achievements
    await checkAndAwardAchievements(userId);

    // Announce level up in chat
    if (result.leveledUp) {
      const name = escapeHtml([ctx.from.first_name, ctx.from.last_name].filter(Boolean).join(" ") || "Игрок");
      await ctx.replyWithHTML(
        `🎉 <a href="tg://user?id=${userId}">${name}</a> достиг <b>${result.newLevel} уровня</b>! 🏆\n` +
        `+${result.newLevel * 25}🪙 бонус за повышение!`
      );
    }
  }

  return next();
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
