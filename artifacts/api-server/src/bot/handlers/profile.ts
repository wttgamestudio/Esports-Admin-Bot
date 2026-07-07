import { Telegraf } from "telegraf";
import type { BotContext } from "../types.js";
import { getOrCreateUser, getUserById, escapeHtml, formatUser } from "../services/user.js";
import { getAdminLevel } from "../services/user.js";
import { xpForLevel, totalXpForLevel } from "../services/economy.js";
import { ADMIN_LEVELS } from "../constants.js";
import { db, usersTable, userAchievementsTable, achievementsTable, inventoryItemsTable, shopItemsTable } from "@workspace/db";
import { eq, and, desc, count, sql } from "drizzle-orm";

export function registerProfileHandlers(bot: Telegraf<BotContext>): void {
  bot.command("profile", async (ctx) => {
    if (!ctx.from) return;
    const msg = ctx.message as any;

    // Allow /profile @username
    let targetUser = await getOrCreateUser(ctx.from);
    const args = msg.text.split(" ").slice(1);
    if (args[0]) {
      const username = args[0].replace("@", "");
      const [u] = await db.select().from(usersTable).where(eq(usersTable.username, username)).limit(1);
      if (u) targetUser = u;
    }

    const adminLevel = await getAdminLevel(targetUser.id);
    const adminBadge = adminLevel > 0 ? `\n👮 ${ADMIN_LEVELS[adminLevel]}` : "";
    const vipBadge = targetUser.vipUntil && new Date() < targetUser.vipUntil ? "\n👑 VIP" : "";
    const bpBadge = targetUser.battlePass ? "\n⭐ Battle Pass" : "";

    // XP progress
    const currentLevelXp = xpForLevel(targetUser.level);
    const progressXp = targetUser.xp - totalXpForLevel(targetUser.level);
    const progressPercent = Math.min(Math.floor((progressXp / currentLevelXp) * 20), 20);
    const bar = "█".repeat(progressPercent) + "░".repeat(20 - progressPercent);

    // Rank in XP leaderboard
    const rankResult = await db
      .select({ count: count() })
      .from(usersTable)
      .where(sql`${usersTable.xp} > ${targetUser.xp}`);
    const rank = (rankResult[0]?.count ?? 0) + 1;

    // Achievement count
    const [achCount] = await db
      .select({ count: count() })
      .from(userAchievementsTable)
      .where(eq(userAchievementsTable.userId, targetUser.id));

    const name = escapeHtml([targetUser.firstName, targetUser.lastName].filter(Boolean).join(" ") || "Игрок");
    const username = targetUser.username ? `@${targetUser.username}` : `ID: ${targetUser.id}`;

    const text =
      `🎮 <b>Профиль: ${name}</b> (${username})` +
      adminBadge + vipBadge + bpBadge + `\n\n` +
      `📈 <b>Прогресс:</b>\n` +
      `  ⭐ Уровень: <b>${targetUser.level}</b>\n` +
      `  🔮 XP: <b>${targetUser.xp.toLocaleString()}</b> / ${(totalXpForLevel(targetUser.level) + currentLevelXp).toLocaleString()}\n` +
      `  [${bar}] ${progressPercent * 5}%\n\n` +
      `💰 <b>Экономика:</b>\n` +
      `  🪙 L-Coins: <b>${targetUser.coins.toLocaleString()}</b>\n` +
      `  💎 Gems: <b>${targetUser.gems}</b>\n\n` +
      `📊 <b>Статистика:</b>\n` +
      `  🏆 Турниров сыграно: <b>${targetUser.tournamentsPlayed}</b>\n` +
      `  🥇 Побед в турнирах: <b>${targetUser.tournamentWins}</b>\n` +
      `  🎮 Игр сыграно: <b>${targetUser.gamesPlayed}</b>\n` +
      `  🎯 Побед в играх: <b>${targetUser.gamesWon}</b>\n` +
      `  💬 Сообщений: <b>${targetUser.messageCount.toLocaleString()}</b>\n` +
      `  🔥 Серия: <b>${targetUser.streak}</b> дней\n\n` +
      `🏅 Достижений: <b>${achCount?.count ?? 0}</b>\n` +
      `🏆 Место в топе: <b>#${rank}</b>`;

    await ctx.replyWithHTML(text);
  });

  // /top — overall top by level/xp
  bot.command("top", async (ctx) => {
    await showTopByXp(ctx);
  });

  bot.command("topxp", async (ctx) => {
    await showTopByXp(ctx);
  });

  bot.command("topcoins", async (ctx) => {
    if (!ctx.from) return;
    await getOrCreateUser(ctx.from);

    const topUsers = await db
      .select()
      .from(usersTable)
      .orderBy(desc(usersTable.coins))
      .limit(10);

    let text = "🪙 <b>Топ по L-Coins:</b>\n\n";
    const medals = ["🥇", "🥈", "🥉"];
    topUsers.forEach((u, i) => {
      const medal = medals[i] ?? `${i + 1}.`;
      const name = escapeHtml([u.firstName, u.lastName].filter(Boolean).join(" ") || "Игрок");
      text += `${medal} ${name} — <b>${u.coins.toLocaleString()}🪙</b>\n`;
    });

    await ctx.replyWithHTML(text);
  });

  bot.command("toptournaments", async (ctx) => {
    if (!ctx.from) return;
    await getOrCreateUser(ctx.from);

    const topUsers = await db
      .select()
      .from(usersTable)
      .orderBy(desc(usersTable.tournamentWins))
      .limit(10);

    let text = "🏆 <b>Топ по победам в турнирах:</b>\n\n";
    const medals = ["🥇", "🥈", "🥉"];
    topUsers.forEach((u, i) => {
      const medal = medals[i] ?? `${i + 1}.`;
      const name = escapeHtml([u.firstName, u.lastName].filter(Boolean).join(" ") || "Игрок");
      text += `${medal} ${name} — <b>${u.tournamentWins} побед</b> (${u.tournamentsPlayed} турниров)\n`;
    });

    await ctx.replyWithHTML(text);
  });
}

async function showTopByXp(ctx: BotContext): Promise<void> {
  if (!ctx.from) return;
  await getOrCreateUser(ctx.from);

  const topUsers = await db
    .select()
    .from(usersTable)
    .orderBy(desc(usersTable.xp))
    .limit(10);

  let text = "🏆 <b>Топ игроков LYX Esports:</b>\n\n";
  const medals = ["🥇", "🥈", "🥉"];
  topUsers.forEach((u, i) => {
    const medal = medals[i] ?? `${i + 1}.`;
    const name = escapeHtml([u.firstName, u.lastName].filter(Boolean).join(" ") || "Игрок");
    text += `${medal} ${name}\n  Ур. ${u.level} | ${u.xp.toLocaleString()} XP | ${u.coins.toLocaleString()}🪙\n\n`;
  });

  await ctx.replyWithHTML(text);
}
