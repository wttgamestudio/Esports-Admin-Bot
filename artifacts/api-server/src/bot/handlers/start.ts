import { Telegraf } from "telegraf";
import type { BotContext } from "../types.js";
import { getOrCreateUser, getAdminLevel, escapeHtml } from "../services/user.js";
import { mainMenuKeyboard } from "../keyboards/main.js";
import { ADMIN_LEVELS, CREATOR_ID } from "../constants.js";
import { db, adminLinksTable, adminsTable, usersTable } from "@workspace/db";
import { eq, and } from "drizzle-orm";
import { logAction } from "../services/logger.js";

export function registerStartHandlers(bot: Telegraf<BotContext>): void {
  // /start [payload]
  bot.start(async (ctx) => {
    if (!ctx.from) return;
    const user = await getOrCreateUser(ctx.from);
    const adminLevel = await getAdminLevel(ctx.from.id);

    // Check for admin link payload
    const payload = ctx.startPayload;
    if (payload?.startsWith("admin_")) {
      const code = payload.replace("admin_", "");
      await handleAdminLink(ctx, code, user.id);
      return;
    }

    const name = escapeHtml([ctx.from.first_name, ctx.from.last_name].filter(Boolean).join(" "));
    const adminBadge = adminLevel > 0 ? `\n👮 <b>Уровень администрации:</b> ${ADMIN_LEVELS[adminLevel]}` : "";
    const creatorBadge = ctx.from.id === CREATOR_ID ? "\n👑 <b>Статус:</b> Creator" : "";

    await ctx.replyWithHTML(
      `🎮 <b>Добро пожаловать в LYX Esports Bot!</b>\n\n` +
      `Привет, ${name}!${creatorBadge}${adminBadge}\n\n` +
      `🏆 Турниры • 🎮 Мини-игры • 🛒 Магазин\n` +
      `📋 Задания • 🏅 Достижения • 📊 Статистика\n\n` +
      `Используй меню ниже или /help для списка команд.`,
      mainMenuKeyboard
    );
  });

  // Handle new chat members
  bot.on("chat_member", async (ctx) => {
    const update = ctx.update.chat_member;
    if (!update) return;
    if (update.new_chat_member.status !== "member") return;

    const newMember = update.new_chat_member.user;
    if (newMember.is_bot) return;

    await getOrCreateUser(newMember);

    const name = escapeHtml([newMember.first_name, newMember.last_name].filter(Boolean).join(" "));
    await ctx.replyWithHTML(
      `👋 <b>Приветствуем ${name} в LYX Esports!</b>\n\n` +
      `🎮 Здесь ты найдёшь:\n` +
      `• 🏆 Турниры по разным играм\n` +
      `• 🎲 Мини-игры и награды\n` +
      `• 🛒 Магазин с уникальными предметами\n` +
      `• 📊 Рейтинг и достижения\n\n` +
      `Начни с /start или /help. Удачи! 💪`
    );

    await logAction({
      actorId: newMember.id,
      chatId: ctx.chat?.id,
      action: "join",
      details: { username: newMember.username ?? null },
    });
  });

  // Keyboard button routing
  bot.hears("👤 Профиль", async (ctx) => ctx.reply("/profile"));
  bot.hears("🪙 Баланс", async (ctx) => {
    if (!ctx.from) return;
    const user = await getOrCreateUser(ctx.from);
    await ctx.replyWithHTML(
      `💰 <b>Ваш баланс:</b>\n\n` +
      `🪙 L-Coins: <b>${user.coins.toLocaleString()}</b>\n` +
      `💎 Gems: <b>${user.gems}</b>\n` +
      `⭐ XP: <b>${user.xp.toLocaleString()}</b>\n` +
      `📈 Уровень: <b>${user.level}</b>`
    );
  });
  bot.hears("📊 Топ", (ctx) => ctx.reply("/top"));
  bot.hears("🎮 Мини-игры", (ctx) =>
    ctx.replyWithHTML(
      `🎮 <b>Мини-игры:</b>\n\n` +
      `/dice — 🎲 Кубики\n` +
      `/coinflip — 🪙 Орёл-решка\n` +
      `/rps — ✂️ Камень-ножницы-бумага\n` +
      `/slots — 🎰 Слоты\n` +
      `/wheel — 🎡 Колесо фортуны\n` +
      `/quiz — ❓ Викторина\n` +
      `/math — 🔢 Математика\n` +
      `/guess — 🔮 Угадай число\n` +
      `/treasure — 💎 Сокровища\n` +
      `/maze — 🌀 Лабиринт`
    )
  );
  bot.hears("🏆 Турниры", (ctx) => ctx.reply("/tournament"));
  bot.hears("🛒 Магазин", (ctx) => ctx.reply("/shop"));
  bot.hears("📋 Задания", (ctx) => ctx.reply("/missions"));
  bot.hears("📅 Daily", (ctx) => ctx.reply("/daily"));
  bot.hears("🎒 Инвентарь", (ctx) => ctx.reply("/inventory"));
  bot.hears("❓ Помощь", (ctx) => ctx.reply("/help"));
  bot.hears("📜 Правила", (ctx) => ctx.reply("/rules"));
}

async function handleAdminLink(ctx: BotContext, code: string, userId: number): Promise<void> {
  const [link] = await db
    .select()
    .from(adminLinksTable)
    .where(eq(adminLinksTable.code, code))
    .limit(1);

  if (!link) {
    await ctx.reply("❌ Ссылка не найдена или недействительна.");
    return;
  }

  if (link.isRevoked) {
    await ctx.reply("❌ Эта ссылка была отозвана.");
    return;
  }

  if (link.expiresAt && new Date() > link.expiresAt) {
    await ctx.reply("❌ Срок действия ссылки истёк.");
    return;
  }

  if (link.maxUses !== null && link.uses >= link.maxUses) {
    await ctx.reply("❌ Ссылка исчерпала лимит использований.");
    return;
  }

  // Check if user already has this level or higher
  const currentLevel = await getAdminLevel(userId);
  if (currentLevel >= link.level && userId !== CREATOR_ID) {
    await ctx.reply(`⚠️ У вас уже есть уровень ${currentLevel}, который не ниже указанного.`);
    return;
  }

  // Deactivate existing admin record
  await db
    .update(adminsTable)
    .set({ isActive: false })
    .where(and(eq(adminsTable.userId, userId), eq(adminsTable.isActive, true)));

  // Assign new level
  await db.insert(adminsTable).values({
    userId,
    level: link.level,
    grantedBy: link.createdBy,
    isActive: true,
    note: `Via link: ${code}`,
  });

  // Increment uses
  await db
    .update(adminLinksTable)
    .set({ uses: link.uses + 1 })
    .where(eq(adminLinksTable.id, link.id));

  const levelName = ADMIN_LEVELS[link.level] ?? `Level ${link.level}`;

  await ctx.replyWithHTML(
    `✅ <b>Роль успешно получена!</b>\n\n` +
    `👮 <b>Ваш новый уровень:</b> ${levelName}\n\n` +
    `Используйте /help для списка доступных команд.`
  );

  await logAction({
    actorId: userId,
    action: "admin_link_use",
    details: { code, level: link.level, createdBy: link.createdBy },
  });

  // Notify creator
  try {
    const [user] = await db.select().from(usersTable).where(eq(usersTable.id, userId)).limit(1);
    const name = user ? escapeHtml([user.firstName, user.lastName].filter(Boolean).join(" ")) : `ID ${userId}`;
    await ctx.telegram.sendMessage(
      CREATOR_ID,
      `🔔 <b>Новый администратор!</b>\n\n👤 ${name} использовал ссылку и получил: ${levelName}`,
      { parse_mode: "HTML" }
    );
  } catch {
    // Creator may not have started the bot
  }
}
