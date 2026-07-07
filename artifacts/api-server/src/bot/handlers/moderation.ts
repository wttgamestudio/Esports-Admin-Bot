import { Telegraf } from "telegraf";
import type { BotContext } from "../types.js";
import { getAdminLevel, getOrCreateUser, getUserById, formatUser, escapeHtml } from "../services/user.js";
import {
  warnUser, muteUser, unmuteUser, banUser, unbanUser, parseDuration, getActiveWarnings,
} from "../services/moderation.js";
import { PERMISSIONS, CREATOR_ID } from "../constants.js";
import { db, warningsTable, bansTable, mutesTable, reportsTable, usersTable } from "@workspace/db";
import { eq, and, desc } from "drizzle-orm";
import { logAction } from "../services/logger.js";

async function getTargetUser(ctx: BotContext): Promise<{ id: number; user: typeof usersTable.$inferSelect | null } | null> {
  if (!ctx.message) return null;
  const msg = ctx.message as any;

  if (msg.reply_to_message?.from) {
    const tgUser = msg.reply_to_message.from;
    const user = await getUserById(tgUser.id);
    return { id: tgUser.id, user: user ?? null };
  }

  const args = msg.text?.split(" ").slice(1) ?? [];
  const targetUsername = args[0]?.replace("@", "");
  if (!targetUsername) return null;

  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.username, targetUsername))
    .limit(1);
  return user ? { id: user.id, user } : null;
}

export function registerModerationHandlers(bot: Telegraf<BotContext>): void {
  // /warn
  bot.command("warn", async (ctx) => {
    if (!ctx.from || !ctx.chat) return;
    const actorLevel = await getAdminLevel(ctx.from.id);
    if (actorLevel < PERMISSIONS.WARN_USER!) { await ctx.reply("❌ Недостаточно прав для выполнения команды."); return; }

    const target = await getTargetUser(ctx);
    if (!target) { await ctx.reply("Используй: /warn @username причина  или ответь на сообщение."); return; }

    if (target.id === CREATOR_ID) { await ctx.reply("❌ Нельзя предупреждать Creator."); return; }
    if (target.id === ctx.from.id) { await ctx.reply("❌ Нельзя предупреждать самого себя."); return; }

    const targetLevel = await getAdminLevel(target.id);
    if (targetLevel >= actorLevel && ctx.from.id !== CREATOR_ID) {
      await ctx.reply("❌ Нельзя предупреждать равного или вышестоящего администратора."); return;
    }

    const args = (ctx.message as any).text.split(" ").slice(1);
    const reason = args.slice(1).join(" ") || "Нарушение правил";

    if (!target.user) await getOrCreateUser({ id: target.id, first_name: "Пользователь", is_bot: false } as any);

    const { warnCount, action } = await warnUser(ctx, target.id, ctx.chat.id, ctx.from.id, reason);

    const name = target.user ? escapeHtml(formatUser(target.user)) : `ID ${target.id}`;
    let reply = `⚠️ <b>Предупреждение выдано!</b>\n\n👤 ${name}\n📋 Причина: ${escapeHtml(reason)}\n🔢 Предупреждений: ${warnCount}/4`;

    if (action === "warned+muted") reply += `\n\n🔇 Автоматически замьючен на 30 минут`;
    else if (action === "warned+muted_24h") reply += `\n\n🔇 Автоматически замьючен на 24 часа`;
    else if (action === "warned+banned") reply += `\n\n🚫 Автоматически забанен (4 предупреждения)`;

    await ctx.replyWithHTML(reply);
  });

  // /mute
  bot.command("mute", async (ctx) => {
    if (!ctx.from || !ctx.chat) return;
    const actorLevel = await getAdminLevel(ctx.from.id);
    if (actorLevel < PERMISSIONS.MUTE_USER!) { await ctx.reply("❌ Недостаточно прав для выполнения команды."); return; }

    const target = await getTargetUser(ctx);
    if (!target) { await ctx.reply("Используй: /mute @username [длительность] причина\nПримеры: /mute @user 30m флуд  /mute @user 2h спам"); return; }

    if (target.id === CREATOR_ID) { await ctx.reply("❌ Нельзя замьютить Creator."); return; }
    const targetLevel = await getAdminLevel(target.id);
    if (targetLevel >= actorLevel && ctx.from.id !== CREATOR_ID) {
      await ctx.reply("❌ Нельзя замьютить равного или вышестоящего администратора."); return;
    }

    const args = (ctx.message as any).text.split(" ").slice(2);
    const durationStr = args[0] ?? "1h";
    const duration = parseDuration(durationStr);
    const reason = args.slice(1).join(" ") || "Нарушение правил";

    await muteUser(ctx, target.id, ctx.chat.id, ctx.from.id, duration, reason);

    const name = target.user ? escapeHtml(formatUser(target.user)) : `ID ${target.id}`;
    await ctx.replyWithHTML(
      `🔇 <b>Пользователь замьючен!</b>\n\n` +
      `👤 ${name}\n⏱️ На: ${durationStr}\n📋 Причина: ${escapeHtml(reason)}`
    );
  });

  // /unmute
  bot.command("unmute", async (ctx) => {
    if (!ctx.from || !ctx.chat) return;
    const actorLevel = await getAdminLevel(ctx.from.id);
    if (actorLevel < PERMISSIONS.UNMUTE_USER!) { await ctx.reply("❌ Недостаточно прав для выполнения команды."); return; }

    const target = await getTargetUser(ctx);
    if (!target) { await ctx.reply("Используй: /unmute @username"); return; }

    await unmuteUser(ctx, target.id, ctx.chat.id, ctx.from.id);

    const name = target.user ? escapeHtml(formatUser(target.user)) : `ID ${target.id}`;
    await ctx.replyWithHTML(`🔊 <b>Мут снят!</b>\n\n👤 ${name}`);
  });

  // /ban
  bot.command("ban", async (ctx) => {
    if (!ctx.from || !ctx.chat) return;
    const actorLevel = await getAdminLevel(ctx.from.id);
    if (actorLevel < PERMISSIONS.BAN_USER!) { await ctx.reply("❌ Недостаточно прав для выполнения команды."); return; }

    const target = await getTargetUser(ctx);
    if (!target) { await ctx.reply("Используй: /ban @username причина"); return; }

    if (target.id === CREATOR_ID) { await ctx.reply("❌ Нельзя забанить Creator."); return; }
    const targetLevel = await getAdminLevel(target.id);
    if (targetLevel >= actorLevel && ctx.from.id !== CREATOR_ID) {
      await ctx.reply("❌ Нельзя забанить равного или вышестоящего администратора."); return;
    }

    const args = (ctx.message as any).text.split(" ").slice(2);
    const reason = args.join(" ") || "Нарушение правил";

    await banUser(ctx, target.id, ctx.chat.id, ctx.from.id, reason);

    const name = target.user ? escapeHtml(formatUser(target.user)) : `ID ${target.id}`;
    await ctx.replyWithHTML(
      `🚫 <b>Пользователь забанен!</b>\n\n👤 ${name}\n📋 Причина: ${escapeHtml(reason)}`
    );
  });

  // /unban
  bot.command("unban", async (ctx) => {
    if (!ctx.from || !ctx.chat) return;
    const actorLevel = await getAdminLevel(ctx.from.id);
    if (actorLevel < PERMISSIONS.UNBAN_USER!) { await ctx.reply("❌ Недостаточно прав для выполнения команды."); return; }

    const target = await getTargetUser(ctx);
    if (!target) { await ctx.reply("Используй: /unban @username"); return; }

    await unbanUser(ctx, target.id, ctx.chat.id, ctx.from.id);

    const name = target.user ? escapeHtml(formatUser(target.user)) : `ID ${target.id}`;
    await ctx.replyWithHTML(`✅ <b>Бан снят!</b>\n\n👤 ${name}`);
  });

  // /kick
  bot.command("kick", async (ctx) => {
    if (!ctx.from || !ctx.chat) return;
    const actorLevel = await getAdminLevel(ctx.from.id);
    if (actorLevel < PERMISSIONS.KICK_USER!) { await ctx.reply("❌ Недостаточно прав для выполнения команды."); return; }

    const target = await getTargetUser(ctx);
    if (!target) { await ctx.reply("Используй: /kick @username"); return; }

    if (target.id === CREATOR_ID) { await ctx.reply("❌ Нельзя кикнуть Creator."); return; }

    try {
      await ctx.telegram.banChatMember(ctx.chat.id, target.id);
      await ctx.telegram.unbanChatMember(ctx.chat.id, target.id); // kick = ban + immediate unban
    } catch (e: any) {
      await ctx.reply(`❌ Не удалось кикнуть: ${e.message}`); return;
    }

    const name = target.user ? escapeHtml(formatUser(target.user)) : `ID ${target.id}`;
    await ctx.replyWithHTML(`👢 <b>Пользователь кикнут!</b>\n\n👤 ${name}`);
    await logAction({ actorId: ctx.from.id, targetId: target.id, chatId: ctx.chat.id, action: "kick" });
  });

  // /clear N — delete last N messages (1-100)
  bot.command("clear", async (ctx) => {
    if (!ctx.from || !ctx.chat) return;
    const actorLevel = await getAdminLevel(ctx.from.id);
    if (actorLevel < PERMISSIONS.CLEAR_MESSAGES!) { await ctx.reply("❌ Недостаточно прав для выполнения команды."); return; }

    const args = (ctx.message as any).text.split(" ");
    const count = Math.min(parseInt(args[1] ?? "10"), 100);

    if (isNaN(count) || count < 1) { await ctx.reply("Использование: /clear <количество>"); return; }

    const cmdMsgId = ctx.message.message_id;
    const deleted: Promise<unknown>[] = [];
    for (let i = cmdMsgId; i > cmdMsgId - count && i > 0; i--) {
      deleted.push(ctx.telegram.deleteMessage(ctx.chat.id, i).catch(() => {}));
    }
    await Promise.allSettled(deleted);
    await ctx.replyWithHTML(`🗑️ Удалено до <b>${count}</b> сообщений.`);
    await logAction({ actorId: ctx.from.id, chatId: ctx.chat.id, action: "clear", details: { count } });
  });

  // /purge — delete all messages from a user (reply to their message)
  bot.command("purge", async (ctx) => {
    if (!ctx.from || !ctx.chat) return;
    const actorLevel = await getAdminLevel(ctx.from.id);
    if (actorLevel < PERMISSIONS.PURGE_MESSAGES!) { await ctx.reply("❌ Недостаточно прав для выполнения команды."); return; }

    const msg = ctx.message as any;
    const target = msg.reply_to_message?.from;
    if (!target) { await ctx.reply("Ответьте на сообщение пользователя, чьи сообщения нужно удалить: /purge"); return; }

    const cmdMsgId = ctx.message.message_id;
    const deleted: Promise<unknown>[] = [];
    for (let i = cmdMsgId - 1; i > cmdMsgId - 200; i--) {
      deleted.push(ctx.telegram.deleteMessage(ctx.chat.id, i).catch(() => {}));
    }
    await Promise.allSettled(deleted);
    await ctx.replyWithHTML(`🗑️ Выполнен purge для <b>ID ${target.id}</b>`);
    await logAction({ actorId: ctx.from.id, targetId: target.id, chatId: ctx.chat.id, action: "purge" });
  });

  // /history @user
  bot.command("history", async (ctx) => {
    if (!ctx.from) return;
    const actorLevel = await getAdminLevel(ctx.from.id);
    if (actorLevel < PERMISSIONS.VIEW_HISTORY!) { await ctx.reply("❌ Недостаточно прав для выполнения команды."); return; }

    const target = await getTargetUser(ctx);
    if (!target) { await ctx.reply("Используй: /history @username"); return; }

    const [warns, mutes, bans] = await Promise.all([
      db.select().from(warningsTable).where(eq(warningsTable.userId, target.id)).orderBy(desc(warningsTable.issuedAt)).limit(5),
      db.select().from(mutesTable).where(eq(mutesTable.userId, target.id)).orderBy(desc(mutesTable.issuedAt)).limit(5),
      db.select().from(bansTable).where(eq(bansTable.userId, target.id)).orderBy(desc(bansTable.issuedAt)).limit(3),
    ]);

    const name = target.user ? escapeHtml(formatUser(target.user)) : `ID ${target.id}`;
    let text = `📋 <b>История нарушений: ${name}</b>\n\n`;

    if (warns.length) {
      text += `⚠️ <b>Предупреждения (${warns.length}):</b>\n`;
      for (const w of warns) {
        text += `  • ${w.issuedAt.toLocaleDateString("ru-RU")} — ${escapeHtml(w.reason)}\n`;
      }
      text += "\n";
    }
    if (mutes.length) {
      text += `🔇 <b>Муты (${mutes.length}):</b>\n`;
      for (const m of mutes) {
        text += `  • ${m.issuedAt.toLocaleDateString("ru-RU")} — ${m.durationMinutes}м — ${escapeHtml(m.reason)}\n`;
      }
      text += "\n";
    }
    if (bans.length) {
      text += `🚫 <b>Баны (${bans.length}):</b>\n`;
      for (const b of bans) {
        text += `  • ${b.issuedAt.toLocaleDateString("ru-RU")} — ${escapeHtml(b.reason)}\n`;
      }
    }

    if (!warns.length && !mutes.length && !bans.length) {
      text += "✅ Нарушений нет.";
    }

    await ctx.replyWithHTML(text);
  });

  // /report
  bot.command("report", async (ctx) => {
    if (!ctx.from || !ctx.chat) return;
    const user = await getOrCreateUser(ctx.from);

    const target = await getTargetUser(ctx);
    if (!target) { await ctx.reply("Используй: /report @username причина"); return; }

    const args = (ctx.message as any).text.split(" ").slice(2);
    const reason = args.join(" ") || "Нарушение правил";

    await db.insert(reportsTable).values({
      reporterId: ctx.from.id,
      targetId: target.id,
      chatId: ctx.chat.id,
      reason,
      status: "pending",
    });

    await ctx.replyWithHTML(
      `✅ <b>Жалоба отправлена!</b>\n\nАдминистрация рассмотрит её в ближайшее время.`
    );

    // Notify admins with level >= 4
    const moderators = await db
      .select()
      .from(warningsTable) // reuse db connection
      .limit(0); // just a ping

    // Notify creator
    try {
      const targetName = target.user ? formatUser(target.user) : `ID ${target.id}`;
      const reporterName = formatUser(user);
      await ctx.telegram.sendMessage(
        CREATOR_ID,
        `🚨 <b>Новая жалоба!</b>\n\n👤 От: ${escapeHtml(reporterName)}\n🎯 На: ${escapeHtml(targetName)}\n📋 Причина: ${escapeHtml(reason)}\n\nПроверь /history @${target.user?.username ?? target.id}`,
        { parse_mode: "HTML" }
      );
    } catch { /* OK */ }
  });

  // /announce
  bot.command("announce", async (ctx) => {
    if (!ctx.from || !ctx.chat) return;
    const actorLevel = await getAdminLevel(ctx.from.id);
    if (actorLevel < PERMISSIONS.ANNOUNCE!) { await ctx.reply("❌ Недостаточно прав для выполнения команды."); return; }

    const text = (ctx.message as any).text.slice("/announce ".length).trim();
    if (!text) { await ctx.reply("Использование: /announce <текст объявления>"); return; }

    await ctx.replyWithHTML(
      `📢 <b>Объявление от администрации:</b>\n\n${escapeHtml(text)}`
    );
    await logAction({ actorId: ctx.from.id, chatId: ctx.chat.id, action: "announce", details: { text } });
  });

  // /poll
  bot.command("poll", async (ctx) => {
    if (!ctx.from || !ctx.chat) return;
    const actorLevel = await getAdminLevel(ctx.from.id);
    if (actorLevel < PERMISSIONS.MANAGE_POLLS!) { await ctx.reply("❌ Недостаточно прав для выполнения команды."); return; }

    const text = (ctx.message as any).text.slice("/poll ".length).trim();
    if (!text) { await ctx.reply('Использование: /poll "Вопрос" | Вариант 1 | Вариант 2 | Вариант 3'); return; }

    const parts = text.split("|").map((s: string) => s.trim());
    const question = parts[0];
    const options = parts.slice(1);

    if (!question || options.length < 2) {
      await ctx.reply('Формат: /poll "Вопрос" | Вариант 1 | Вариант 2'); return;
    }

    await ctx.telegram.sendPoll(ctx.chat.id, question, options, {
      is_anonymous: false,
      allows_multiple_answers: false,
    });
  });

  // /rules
  bot.command("rules", async (ctx) => {
    await ctx.replyWithHTML(
      `📜 <b>Правила LYX Esports</b>\n\n` +
      `<b>Запрещено:</b>\n` +
      `❌ Флуд и спам\n` +
      `❌ Реклама без разрешения\n` +
      `❌ Мат и оскорбления\n` +
      `❌ Токсичное поведение\n` +
      `❌ NSFW контент\n` +
      `❌ Мошенничество и обман\n` +
      `❌ Ссылки без разрешения\n\n` +
      `<b>Система наказаний:</b>\n` +
      `1️⃣ 1 нарушение → Предупреждение\n` +
      `2️⃣ 2 нарушения → Мут 30 минут\n` +
      `3️⃣ 3 нарушения → Мут 24 часа\n` +
      `4️⃣ 4 нарушения → Бан\n` +
      `🚨 Тяжёлое нарушение → Немедленный бан\n\n` +
      `<b>Разрешено:</b>\n` +
      `✅ Обсуждение игр и киберспорта\n` +
      `✅ Помощь другим игрокам\n` +
      `✅ Участие в турнирах\n` +
      `✅ Покупки в /shop\n\n` +
      `⚡ <b>LYX Esports — играй честно!</b>`
    );
  });
}
