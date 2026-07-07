import { Telegraf } from "telegraf";
import type { BotContext } from "../types.js";
import { getOrCreateUser, getUserById, escapeHtml, formatUser, getAdminLevel } from "../services/user.js";
import { giveCoins, giveXp, giveGems, checkAndAwardAchievements, updateMissionProgress } from "../services/economy.js";
import { DAILY_STREAK_BONUS_COINS, DAILY_STREAK_BONUS_XP, COOLDOWN_DAILY, PERMISSIONS } from "../constants.js";
import { db, usersTable, dailyMissionsTable, userDailyMissionsTable } from "@workspace/db";
import { eq, and, sql } from "drizzle-orm";
import { logAction } from "../services/logger.js";

export function registerEconomyHandlers(bot: Telegraf<BotContext>): void {
  // /daily — daily reward with streak
  bot.command("daily", async (ctx) => {
    if (!ctx.from) return;
    const user = await getOrCreateUser(ctx.from);

    const today = new Date().toISOString().split("T")[0]!;
    const lastStreak = user.lastStreakDate;
    const yesterday = new Date(Date.now() - 86400000).toISOString().split("T")[0]!;
    const hasClaimedToday = lastStreak === today;

    if (hasClaimedToday) {
      const nextReset = new Date();
      nextReset.setHours(0, 0, 0, 0);
      nextReset.setDate(nextReset.getDate() + 1);
      const hoursLeft = Math.ceil((nextReset.getTime() - Date.now()) / 3600000);
      await ctx.replyWithHTML(
        `⏰ <b>Ежедневная награда уже получена!</b>\n\nСледующая через <b>${hoursLeft}</b> часов.`
      );
      return; // CRITICAL: stop here — do not grant rewards again
    }

    // Calculate streak
    let newStreak = 1;
    if (lastStreak === yesterday) {
      newStreak = user.streak + 1;
    }

    // Streak multiplier
    let mult = 1;
    if (newStreak >= 30) mult = 3;
    else if (newStreak >= 7) mult = 2;
    else if (newStreak >= 3) mult = 1.5;

    const coins = Math.floor((DAILY_STREAK_BONUS_COINS + newStreak * 5) * mult);
    const xp = Math.floor((DAILY_STREAK_BONUS_XP + newStreak * 2) * mult);
    const gems = newStreak % 7 === 0 ? 1 : 0; // gem every 7 days

    await db.update(usersTable).set({
      streak: newStreak,
      lastStreakDate: today,
      updatedAt: new Date(),
    }).where(eq(usersTable.id, ctx.from.id));

    const result = await giveXp(ctx.from.id, xp, "Ежедневная награда");
    await giveCoins(ctx.from.id, coins, "Ежедневная награда", "daily");
    if (gems > 0) await giveGems(ctx.from.id, gems, "Еженедельная награда");

    await updateMissionProgress(ctx.from.id, "daily_login");
    const newAchs = await checkAndAwardAchievements(ctx.from.id);

    let text =
      `📅 <b>Ежедневная награда!</b>\n\n` +
      `🔥 Серия: <b>${newStreak}</b> дней${mult > 1 ? ` (×${mult} бонус!)` : ""}\n\n` +
      `🪙 +${coins} L-Coins\n` +
      `⭐ +${xp} XP\n` +
      (gems > 0 ? `💎 +${gems} Gem (7-дневная награда!)\n` : "") +
      (result.leveledUp ? `\n🎉 <b>Уровень повышен до ${result.newLevel}!</b>\n` : "");

    if (newAchs.length) {
      text += `\n🏅 Новые достижения:\n`;
      for (const a of newAchs) text += `  ${a.emoji} ${a.name}\n`;
    }

    if (newStreak < 7) {
      text += `\n📊 До 7-дневного бонуса: ${7 - newStreak} дней`;
    }

    await ctx.replyWithHTML(text);
    await logAction({ actorId: ctx.from.id, action: "daily_claim", details: { streak: newStreak, coins, xp } });
  });

  // /missions — daily missions
  bot.command("missions", async (ctx) => {
    if (!ctx.from) return;
    await getOrCreateUser(ctx.from);

    const today = new Date().toISOString().split("T")[0]!;
    const missions = await db.select().from(dailyMissionsTable).where(eq(dailyMissionsTable.isActive, true));

    const userMissions = await db
      .select()
      .from(userDailyMissionsTable)
      .where(and(eq(userDailyMissionsTable.userId, ctx.from.id), eq(userDailyMissionsTable.date, today)));

    const progressMap = new Map(userMissions.map((m) => [m.missionId, m]));

    let text = "📋 <b>Ежедневные задания:</b>\n\n";
    let completedCount = 0;

    for (const mission of missions) {
      const prog = progressMap.get(mission.id);
      const progress = prog?.progress ?? 0;
      const completed = prog?.isCompleted ?? false;
      if (completed) completedCount++;

      const bar = completed ? "✅" : `${progress}/${mission.requirement}`;
      text +=
        `${mission.emoji} <b>${mission.name}</b>\n` +
        `   ${mission.description}\n` +
        `   ${bar} | 🪙${mission.rewardCoins} ⭐${mission.rewardXp}${mission.rewardGems > 0 ? ` 💎${mission.rewardGems}` : ""}\n\n`;
    }

    text += `\n✅ Выполнено: ${completedCount}/${missions.length}`;

    await ctx.replyWithHTML(text);
  });

  // /balance
  bot.command("balance", async (ctx) => {
    if (!ctx.from) return;
    const user = await getOrCreateUser(ctx.from);

    await ctx.replyWithHTML(
      `💰 <b>Ваш баланс:</b>\n\n` +
      `🪙 L-Coins: <b>${user.coins.toLocaleString()}</b>\n` +
      `💎 Gems: <b>${user.gems}</b>\n` +
      `⭐ XP: <b>${user.xp.toLocaleString()}</b>\n` +
      `📈 Уровень: <b>${user.level}</b>\n` +
      `🔥 Серия: <b>${user.streak}</b> дней`
    );
  });

  // /give @user amount [coins/xp/gems] — admin only
  bot.command("give", async (ctx) => {
    if (!ctx.from) return;
    const actorLevel = await getAdminLevel(ctx.from.id);
    if (actorLevel < PERMISSIONS.ECONOMY_GIVE!) { await ctx.reply("❌ Недостаточно прав для выполнения команды."); return; }

    const args = (ctx.message as any).text.split(" ").slice(1);
    if (args.length < 2) {
      await ctx.reply("Использование: /give @username сумма [coins|xp|gems]\nПример: /give @user 500 coins"); return;
    }

    const targetUsername = args[0].replace("@", "");
    const amount = parseInt(args[1]);
    const currency = args[2] ?? "coins";

    if (isNaN(amount) || amount <= 0) { await ctx.reply("❌ Неверная сумма."); return; }

    const [targetUser] = await db.select().from(usersTable).where(eq(usersTable.username, targetUsername)).limit(1);
    if (!targetUser) { await ctx.reply("❌ Пользователь не найден."); return; }

    switch (currency) {
      case "coins": await giveCoins(targetUser.id, amount, `Выдано администратором`, "admin"); break;
      case "xp": await giveXp(targetUser.id, amount, "Выдано администратором"); break;
      case "gems": await giveGems(targetUser.id, amount, "Выдано администратором"); break;
      default: { await ctx.reply("❌ Валюта должна быть: coins, xp или gems"); return; }
    }

    const name = escapeHtml(formatUser(targetUser));
    await ctx.replyWithHTML(`✅ Выдано: <b>+${amount} ${currency}</b> для ${name}`);
    await logAction({ actorId: ctx.from.id, targetId: targetUser.id, action: "economy_give", details: { amount, currency } });
  });

  // /take @user amount — admin only
  bot.command("take", async (ctx) => {
    if (!ctx.from) return;
    const actorLevel = await getAdminLevel(ctx.from.id);
    if (actorLevel < PERMISSIONS.ECONOMY_ADMIN!) { await ctx.reply("❌ Недостаточно прав для выполнения команды."); return; }

    const args = (ctx.message as any).text.split(" ").slice(1);
    if (args.length < 2) { await ctx.reply("Использование: /take @username сумма"); return; }

    const targetUsername = args[0].replace("@", "");
    const amount = parseInt(args[1]);

    if (isNaN(amount) || amount <= 0) { await ctx.reply("❌ Неверная сумма."); return; }

    const [targetUser] = await db.select().from(usersTable).where(eq(usersTable.username, targetUsername)).limit(1);
    if (!targetUser) { await ctx.reply("❌ Пользователь не найден."); return; }

    await db.update(usersTable).set({
      coins: sql`GREATEST(${usersTable.coins} - ${amount}, 0)`,
      updatedAt: new Date(),
    }).where(eq(usersTable.id, targetUser.id));

    const name = escapeHtml(formatUser(targetUser));
    await ctx.replyWithHTML(`✅ Снято: <b>-${amount} coins</b> с ${name}`);
    await logAction({ actorId: ctx.from.id, targetId: targetUser.id, action: "economy_take", details: { amount } });
  });
}
