import { Telegraf, Markup } from "telegraf";
import type { BotContext } from "../types.js";
import { getAdminLevel, getOrCreateUser, getUserById, formatUser, escapeHtml } from "../services/user.js";
import { ADMIN_LEVELS, CREATOR_ID, PERMISSIONS } from "../constants.js";
import { db, adminsTable, adminLinksTable, usersTable, actionLogsTable } from "@workspace/db";
import { eq, and, desc, gte } from "drizzle-orm";
import { logAction } from "../services/logger.js";
import crypto from "crypto";

export function registerAdminHandlers(bot: Telegraf<BotContext>): void {
  // /admin — admin panel
  bot.command("admin", async (ctx) => {
    if (!ctx.from) return;
    const level = await getAdminLevel(ctx.from.id);
    if (level < 1) { await ctx.reply("❌ Недостаточно прав для выполнения команды."); return; }
    await getOrCreateUser(ctx.from);

    const levelName = ADMIN_LEVELS[level] ?? `Level ${level}`;
    await ctx.replyWithHTML(
      `👮 <b>Панель администрации</b>\n\n` +
      `Ваш уровень: ${levelName}\n\n` +
      `Доступные разрешения:\n` +
      getPermissionsText(level),
      {
        reply_markup: {
          inline_keyboard: [
            ...(level >= 8 ? [[{ text: "🔗 Создать ссылку", callback_data: "admin_genlink" }]] : []),
            ...(level >= 7 ? [[{ text: "📜 Мои ссылки", callback_data: "admin_mylinks" }]] : []),
            [{ text: "👮 Список админов", callback_data: "admin_list" }],
            ...(level >= 7 ? [[{ text: "📊 Логи действий", callback_data: "admin_logs_0" }]] : []),
          ],
        },
      }
    );
  });

  // /admins — list all admins
  bot.command("admins", async (ctx) => {
    if (!ctx.from) return;
    const level = await getAdminLevel(ctx.from.id);
    if (level < 1) { await ctx.reply("❌ Недостаточно прав для выполнения команды."); return; }

    const admins = await db
      .select()
      .from(adminsTable)
      .where(eq(adminsTable.isActive, true))
      .orderBy(desc(adminsTable.level));

    if (!admins.length) {
      await ctx.reply("Администраторы не назначены.");
      return;
    }

    let text = "👮 <b>Список администрации LYX Esports:</b>\n\n";
    for (const admin of admins) {
      const user = await getUserById(admin.userId);
      const name = user ? escapeHtml(formatUser(user)) : `ID ${admin.userId}`;
      text += `${ADMIN_LEVELS[admin.level] ?? `L${admin.level}`} — ${name}\n`;
    }

    await ctx.replyWithHTML(text);
  });

  // /setadmin @user level
  bot.command("setadmin", async (ctx) => {
    if (!ctx.from) return;
    const actorLevel = await getAdminLevel(ctx.from.id);
    // Minimum level 7 required to manage any admin roles
    if (actorLevel < 7 && ctx.from.id !== CREATOR_ID) {
      await ctx.reply("❌ Недостаточно прав для управления администрацией (требуется уровень ≥ 7).");
      return;
    }

    const args = ctx.message.text.split(" ").slice(1);
    if (args.length < 2) {
      await ctx.reply("Использование: /setadmin @username уровень (1-9)\nПример: /setadmin @user 4"); return;
    }

    const targetLevel = parseInt(args[1]!);
    if (isNaN(targetLevel) || targetLevel < 1 || targetLevel > 9) {
      await ctx.reply("❌ Уровень должен быть от 1 до 9."); return;
    }

    // Can only grant levels below your own
    if (targetLevel >= actorLevel && ctx.from.id !== CREATOR_ID) {
      await ctx.reply("❌ Нельзя назначить уровень равный или выше вашего."); return;
    }

    // Find the target user
    const targetUsername = args[0]!.replace("@", "");
    const [targetUser] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.username, targetUsername))
      .limit(1);

    if (!targetUser) {
      await ctx.reply(`❌ Пользователь @${targetUsername} не найден. Он должен написать боту хотя бы раз.`); return;
    }

    if (targetUser.id === CREATOR_ID) {
      await ctx.reply("❌ Нельзя изменять роль Creator."); return;
    }

    // Deactivate existing role
    await db
      .update(adminsTable)
      .set({ isActive: false, revokedBy: ctx.from.id, revokedAt: new Date() })
      .where(and(eq(adminsTable.userId, targetUser.id), eq(adminsTable.isActive, true)));

    await db.insert(adminsTable).values({
      userId: targetUser.id,
      level: targetLevel,
      grantedBy: ctx.from.id,
      isActive: true,
    });

    const name = escapeHtml(formatUser(targetUser));
    await ctx.replyWithHTML(
      `✅ <b>Роль назначена!</b>\n\n` +
      `👤 ${name}\n` +
      `👮 Новый уровень: ${ADMIN_LEVELS[targetLevel]}\n` +
      `🕐 Дата: ${new Date().toLocaleString("ru-RU")}`
    );

    await logAction({
      actorId: ctx.from.id,
      targetId: targetUser.id,
      action: "admin_grant",
      details: { level: targetLevel, levelName: ADMIN_LEVELS[targetLevel] },
    });

    // Notify the user
    try {
      await ctx.telegram.sendMessage(
        targetUser.id,
        `🎉 Вам назначена роль <b>${ADMIN_LEVELS[targetLevel]}</b> в LYX Esports!`,
        { parse_mode: "HTML" }
      );
    } catch { /* user may not have DM */ }
  });

  // /removeadmin @user
  bot.command("removeadmin", async (ctx) => {
    if (!ctx.from) return;
    const actorLevel = await getAdminLevel(ctx.from.id);
    // Same gate as setadmin: level 7+ only
    if (actorLevel < 7 && ctx.from.id !== CREATOR_ID) { await ctx.reply("❌ Недостаточно прав для управления администрацией (требуется уровень ≥ 7)."); return; }

    const args = ctx.message.text.split(" ").slice(1);
    if (!args[0]) { await ctx.reply("Использование: /removeadmin @username"); return; }

    const targetUsername = args[0].replace("@", "");
    const [targetUser] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.username, targetUsername))
      .limit(1);

    if (!targetUser) { await ctx.reply(`❌ Пользователь @${targetUsername} не найден.`); return; }
    if (targetUser.id === CREATOR_ID) { await ctx.reply("❌ Нельзя снять Creator."); return; }

    const targetLevel = await getAdminLevel(targetUser.id);
    if (targetLevel >= actorLevel && ctx.from.id !== CREATOR_ID) {
      await ctx.reply("❌ Нельзя снять роль у равного или вышестоящего администратора."); return;
    }

    await db
      .update(adminsTable)
      .set({ isActive: false, revokedBy: ctx.from.id, revokedAt: new Date() })
      .where(and(eq(adminsTable.userId, targetUser.id), eq(adminsTable.isActive, true)));

    await ctx.replyWithHTML(
      `✅ Роль администратора снята с ${escapeHtml(formatUser(targetUser))}`
    );

    await logAction({
      actorId: ctx.from.id,
      targetId: targetUser.id,
      action: "admin_revoke",
      details: { prevLevel: targetLevel },
    });
  });

  // /admininfo @user
  bot.command("admininfo", async (ctx) => {
    if (!ctx.from) return;
    const actorLevel = await getAdminLevel(ctx.from.id);
    if (actorLevel < 1) { await ctx.reply("❌ Недостаточно прав для выполнения команды."); return; }

    const args = ctx.message.text.split(" ").slice(1);
    const targetUsername = args[0]?.replace("@", "");

    let targetId: number;
    if (!targetUsername) {
      targetId = ctx.from.id;
    } else {
      const [u] = await db.select().from(usersTable).where(eq(usersTable.username, targetUsername)).limit(1);
      if (!u) { await ctx.reply("❌ Пользователь не найден."); return; }
      targetId = u.id;
    }

    const [adminRecord] = await db
      .select()
      .from(adminsTable)
      .where(and(eq(adminsTable.userId, targetId), eq(adminsTable.isActive, true)))
      .limit(1);

    const user = await getUserById(targetId);
    if (!user) { await ctx.reply("❌ Пользователь не найден."); return; }

    const level = targetId === CREATOR_ID ? 10 : (adminRecord?.level ?? 0);
    const levelName = level > 0 ? (ADMIN_LEVELS[level] ?? `Level ${level}`) : "Нет роли";
    const since = adminRecord?.grantedAt?.toLocaleString("ru-RU") ?? "—";

    await ctx.replyWithHTML(
      `📋 <b>Информация об администраторе:</b>\n\n` +
      `👤 ${escapeHtml(formatUser(user))}\n` +
      `👮 Уровень: ${levelName}\n` +
      `📅 Назначен: ${since}\n\n` +
      (level > 0 ? `<b>Разрешения:</b>\n${getPermissionsText(level)}` : "")
    );
  });

  // /genadminlink level [maxUses] [hours]
  bot.command("genadminlink", async (ctx) => {
    if (!ctx.from) return;
    const actorLevel = await getAdminLevel(ctx.from.id);
    if (actorLevel < 8) { await ctx.reply("❌ Недостаточно прав для выполнения команды."); return; }

    const args = ctx.message.text.split(" ").slice(1);
    const targetLevel = parseInt(args[0] ?? "1");
    const maxUses = args[1] ? parseInt(args[1]) : null;
    const hours = args[2] ? parseInt(args[2]) : null;

    if (isNaN(targetLevel) || targetLevel < 1 || targetLevel > 9) {
      await ctx.reply("Использование: /genadminlink <уровень 1-9> [макс_использований] [часов]\nПример: /genadminlink 4 1 24"); return;
    }

    if (targetLevel >= actorLevel && ctx.from.id !== CREATOR_ID) {
      await ctx.reply("❌ Нельзя создать ссылку для уровня равного или выше вашего."); return;
    }

    const code = crypto.randomBytes(12).toString("hex");
    const expiresAt = hours ? new Date(Date.now() + hours * 3600 * 1000) : null;

    await db.insert(adminLinksTable).values({
      code,
      level: targetLevel,
      createdBy: ctx.from.id,
      maxUses: maxUses ?? null,
      expiresAt,
      isRevoked: false,
    });

    const botInfo = await ctx.telegram.getMe();
    const link = `https://t.me/${botInfo.username}?start=admin_${code}`;

    await ctx.replyWithHTML(
      `🔗 <b>Ссылка администратора создана!</b>\n\n` +
      `👮 Уровень: ${ADMIN_LEVELS[targetLevel]}\n` +
      `🔑 Код: <code>${code}</code>\n` +
      `🔢 Использований: ${maxUses ?? "∞"}\n` +
      `⏰ Истекает: ${expiresAt ? expiresAt.toLocaleString("ru-RU") : "Не ограничено"}\n\n` +
      `<b>Ссылка:</b>\n${link}`
    );

    await logAction({
      actorId: ctx.from.id,
      action: "admin_link_create",
      details: { code, level: targetLevel, maxUses, hours },
    });
  });

  // /links — view your created links
  bot.command("links", async (ctx) => {
    if (!ctx.from) return;
    const actorLevel = await getAdminLevel(ctx.from.id);
    if (actorLevel < 8) { await ctx.reply("❌ Недостаточно прав для выполнения команды."); return; }

    const links = await db
      .select()
      .from(adminLinksTable)
      .where(eq(adminLinksTable.createdBy, ctx.from.id))
      .orderBy(desc(adminLinksTable.createdAt));

    if (!links.length) {
      await ctx.reply("У вас нет созданных ссылок."); return;
    }

    let text = "🔗 <b>Ваши ссылки:</b>\n\n";
    for (const link of links.slice(0, 10)) {
      const status = link.isRevoked
        ? "❌ Отозвана"
        : link.expiresAt && new Date() > link.expiresAt
        ? "⏰ Истекла"
        : link.maxUses !== null && link.uses >= link.maxUses
        ? "🔒 Исчерпана"
        : "✅ Активна";

      text +=
        `<code>${link.code}</code>\n` +
        `  ${ADMIN_LEVELS[link.level] ?? `L${link.level}`} | ${status} | ${link.uses}/${link.maxUses ?? "∞"} исп.\n\n`;
    }

    await ctx.replyWithHTML(text);
  });

  // /revokelink code
  bot.command("revokelink", async (ctx) => {
    if (!ctx.from) return;
    const actorLevel = await getAdminLevel(ctx.from.id);
    if (actorLevel < 8) { await ctx.reply("❌ Недостаточно прав для выполнения команды."); return; }

    const code = ctx.message.text.split(" ")[1];
    if (!code) { await ctx.reply("Использование: /revokelink <код>"); return; }

    const [link] = await db
      .select()
      .from(adminLinksTable)
      .where(eq(adminLinksTable.code, code))
      .limit(1);

    if (!link) { await ctx.reply("❌ Ссылка не найдена."); return; }
    if (link.createdBy !== ctx.from.id && ctx.from.id !== CREATOR_ID) {
      await ctx.reply("❌ Это не ваша ссылка."); return;
    }

    await db
      .update(adminLinksTable)
      .set({ isRevoked: true })
      .where(eq(adminLinksTable.id, link.id));

    await ctx.reply(`✅ Ссылка <code>${code}</code> отозвана.`, { parse_mode: "HTML" });
    await logAction({ actorId: ctx.from.id, action: "admin_link_revoke", details: { code } });
  });

  // /linkinfo code
  bot.command("linkinfo", async (ctx) => {
    if (!ctx.from) return;
    const actorLevel = await getAdminLevel(ctx.from.id);
    if (actorLevel < 8) { await ctx.reply("❌ Недостаточно прав для выполнения команды."); return; }

    const code = ctx.message.text.split(" ")[1];
    if (!code) { await ctx.reply("Использование: /linkinfo <код>"); return; }

    const [link] = await db
      .select()
      .from(adminLinksTable)
      .where(eq(adminLinksTable.code, code))
      .limit(1);

    if (!link) { await ctx.reply("❌ Ссылка не найдена."); return; }

    const creator = await getUserById(link.createdBy);
    const creatorName = creator ? escapeHtml(formatUser(creator)) : `ID ${link.createdBy}`;

    await ctx.replyWithHTML(
      `📋 <b>Информация о ссылке:</b>\n\n` +
      `🔑 Код: <code>${link.code}</code>\n` +
      `👮 Уровень: ${ADMIN_LEVELS[link.level]}\n` +
      `👤 Создана: ${creatorName}\n` +
      `📅 Дата: ${link.createdAt.toLocaleString("ru-RU")}\n` +
      `⏰ Истекает: ${link.expiresAt?.toLocaleString("ru-RU") ?? "∞"}\n` +
      `🔢 Использований: ${link.uses}/${link.maxUses ?? "∞"}\n` +
      `📊 Статус: ${link.isRevoked ? "❌ Отозвана" : "✅ Активна"}`
    );
  });

  // Callback for admin_list
  bot.action("admin_list", async (ctx) => {
    if (!ctx.from) return;
    const level = await getAdminLevel(ctx.from.id);
    if (level < 1) { await ctx.answerCbQuery("❌ Нет доступа"); return; }

    const admins = await db
      .select()
      .from(adminsTable)
      .where(eq(adminsTable.isActive, true))
      .orderBy(desc(adminsTable.level));

    let text = "👮 <b>Команда LYX Esports:</b>\n\n";
    for (const admin of admins) {
      const user = await getUserById(admin.userId);
      const name = user ? escapeHtml(formatUser(user)) : `ID ${admin.userId}`;
      text += `${ADMIN_LEVELS[admin.level] ?? `L${admin.level}`} — ${name}\n`;
    }

    await ctx.editMessageText(text, {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [[{ text: "🔙 Назад", callback_data: "admin_back" }]] },
    });
    await ctx.answerCbQuery();
  });

  bot.action("admin_logs_0", async (ctx) => {
    if (!ctx.from) return;
    const level = await getAdminLevel(ctx.from.id);
    if (level < 7) { await ctx.answerCbQuery("❌ Нет доступа"); return; }

    const logs = await db
      .select()
      .from(actionLogsTable)
      .orderBy(desc(actionLogsTable.createdAt))
      .limit(10);

    let text = "📊 <b>Последние действия:</b>\n\n";
    for (const log of logs) {
      const actor = log.actorId ? await getUserById(log.actorId) : null;
      const actorName = actor ? escapeHtml(formatUser(actor)) : `ID ${log.actorId ?? "System"}`;
      text += `• <b>${log.action}</b> | ${actorName}\n  ${log.createdAt.toLocaleString("ru-RU")}\n\n`;
    }

    await ctx.editMessageText(text, {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [[{ text: "🔙 Назад", callback_data: "admin_back" }]] },
    });
    await ctx.answerCbQuery();
  });

  bot.action("admin_genlink", async (ctx) => {
    await ctx.answerCbQuery();
    await ctx.reply("Используйте: /genadminlink <уровень> [макс_исп.] [часов]\nПример: /genadminlink 4 1 24");
  });

  bot.action("admin_mylinks", async (ctx) => {
    await ctx.answerCbQuery();
    await ctx.reply("Используйте /links для просмотра ваших ссылок.");
  });

  bot.action("admin_back", async (ctx) => {
    await ctx.deleteMessage().catch(() => {});
    await ctx.answerCbQuery();
  });

  bot.action("admin_close", async (ctx) => {
    await ctx.deleteMessage().catch(() => {});
    await ctx.answerCbQuery();
  });
}

function getPermissionsText(level: number): string {
  const perms: string[] = [];
  if (level >= 2) perms.push("⚠️ Выдача предупреждений");
  if (level >= 3) perms.push("🔇 Мут/Анмут");
  if (level >= 4) perms.push("🚫 Бан/Разбан, Кик");
  if (level >= 4) perms.push("📢 Объявления");
  if (level >= 5) perms.push("💰 Управление экономикой");
  if (level >= 6) perms.push("🏆 Управление турнирами");
  if (level >= 7) perms.push("👮 Назначение L1-L3");
  if (level >= 8) perms.push("🔗 Создание ссылок, настройки");
  if (level >= 9) perms.push("👑 Управление L1-L8");
  if (level >= 10) perms.push("🌐 Абсолютный доступ");
  return perms.map((p) => `  • ${p}`).join("\n");
}
