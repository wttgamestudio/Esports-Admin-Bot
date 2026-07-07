import { Telegraf } from "telegraf";
import type { BotContext } from "../types.js";
import { getOrCreateUser, getAdminLevel, getUserById, escapeHtml, formatUser } from "../services/user.js";
import { registerForTournament, generateBracket, setTournamentWinners } from "../services/tournament.js";
import { tournamentListKeyboard, tournamentDetailKeyboard } from "../keyboards/tournament.js";
import { PERMISSIONS, CREATOR_ID } from "../constants.js";
import { db, tournamentsTable, tournamentParticipantsTable, usersTable } from "@workspace/db";
import { eq, and, desc, ne } from "drizzle-orm";
import { logAction } from "../services/logger.js";

export function registerTournamentHandlers(bot: Telegraf<BotContext>): void {
  // /tournament — list tournaments
  bot.command("tournament", async (ctx) => {
    if (!ctx.from) return;
    await getOrCreateUser(ctx.from);

    const args = (ctx.message as any).text.split(" ").slice(1);
    const subCmd = args[0]?.toLowerCase();

    if (!subCmd || subCmd === "list") {
      return showTournamentList(ctx);
    }

    if (subCmd === "create") {
      return startTournamentCreation(ctx);
    }

    if (subCmd === "register") {
      const id = parseInt(args[1]);
      if (isNaN(id)) { await ctx.reply("Использование: /tournament register <ID>"); return; }
      const result = await registerForTournament(id, ctx.from.id);
      await ctx.reply(result.success ? "✅ Регистрация прошла успешно!" : `❌ ${result.reason}`);
      return;
    }

    if (subCmd === "open") {
      const actorLevel = await getAdminLevel(ctx.from.id);
      if (actorLevel < PERMISSIONS.EDIT_TOURNAMENT!) { await ctx.reply("❌ Недостаточно прав."); return; }
      const id = parseInt(args[1]);
      if (isNaN(id)) { await ctx.reply("Использование: /tournament open <ID>"); return; }
      const [t] = await db.select().from(tournamentsTable).where(eq(tournamentsTable.id, id)).limit(1);
      if (!t) { await ctx.reply("❌ Турнир не найден."); return; }
      await db.update(tournamentsTable).set({ status: "open", updatedAt: new Date() }).where(eq(tournamentsTable.id, id));
      await ctx.replyWithHTML(`✅ <b>${t.title}</b> — регистрация открыта! Участники могут регистрироваться через /tournament register ${id}`);
      return;
    }

    if (subCmd === "close") {
      const actorLevel = await getAdminLevel(ctx.from.id);
      if (actorLevel < PERMISSIONS.EDIT_TOURNAMENT!) { await ctx.reply("❌ Недостаточно прав."); return; }
      const id = parseInt(args[1]);
      if (isNaN(id)) { await ctx.reply("Использование: /tournament close <ID>"); return; }
      await db.update(tournamentsTable).set({ status: "cancelled", updatedAt: new Date() }).where(eq(tournamentsTable.id, id));
      await ctx.reply("✅ Регистрация закрыта.");
      return;
    }

    if (subCmd === "bracket") {
      const id = parseInt(args[1]);
      if (isNaN(id)) { await ctx.reply("Использование: /tournament bracket <ID>"); return; }
      await showBracket(ctx, id);
      return;
    }

    if (subCmd === "winners") {
      const actorLevel = await getAdminLevel(ctx.from.id);
      if (actorLevel < PERMISSIONS.SET_TOURNAMENT_WINNERS!) { await ctx.reply("❌ Недостаточно прав."); return; }
      const id = parseInt(args[1]);
      if (isNaN(id)) { await ctx.reply("Использование: /tournament winners <ID> @1place @2place @3place"); return; }
      await handleSetWinners(ctx, id, args.slice(2));
      return;
    }

    if (subCmd === "delete") {
      const actorLevel = await getAdminLevel(ctx.from.id);
      if (actorLevel < PERMISSIONS.DELETE_TOURNAMENT!) { await ctx.reply("❌ Недостаточно прав."); return; }
      const id = parseInt(args[1]);
      if (isNaN(id)) { await ctx.reply("Использование: /tournament delete <ID>"); return; }
      await db.update(tournamentsTable).set({ status: "cancelled", updatedAt: new Date() }).where(eq(tournamentsTable.id, id));
      await ctx.reply("✅ Турнир удалён.");
      return;
    }

    await showTournamentList(ctx);
  });

  // Start tournament creation via conversational flow
  async function startTournamentCreation(ctx: BotContext): Promise<void> {
    if (!ctx.from) return;
    const actorLevel = await getAdminLevel(ctx.from.id);
    if (actorLevel < PERMISSIONS.CREATE_TOURNAMENT!) {
      await ctx.reply("❌ Недостаточно прав для создания турниров.");
      return;
    }

    ctx.session.awaitingInput = "tournament_title";
    ctx.session.pendingTournament = {};

    await ctx.replyWithHTML(
      `🏆 <b>Создание турнира</b>\n\nШаг 1/5: Введите название турнира:\n\n(Или /cancel для отмены)`
    );
  }

  // View all tournaments inline
  bot.action("tournament_list", async (ctx) => {
    await showTournamentListEdit(ctx);
    await ctx.answerCbQuery();
  });

  bot.action(/tourn_page_(\d+)/, async (ctx) => {
    await showTournamentListEdit(ctx);
    await ctx.answerCbQuery();
  });

  // View single tournament
  bot.action(/tournament_view_(\d+)/, async (ctx) => {
    if (!ctx.from) return;
    const tournId = parseInt(ctx.match[1]!);
    await showTournamentDetail(ctx, tournId, true);
    await ctx.answerCbQuery();
  });

  // Register for tournament
  bot.action(/tournament_register_(\d+)/, async (ctx) => {
    if (!ctx.from) return;
    const tournId = parseInt(ctx.match[1]!);
    const result = await registerForTournament(tournId, ctx.from.id);

    if (result.success) {
      await ctx.answerCbQuery("✅ Вы зарегистрированы!", { show_alert: true });
      await showTournamentDetail(ctx, tournId, true);
    } else {
      await ctx.answerCbQuery(`❌ ${result.reason}`, { show_alert: true });
    }
  });

  // Open tournament registration
  bot.action(/tournament_open_(\d+)/, async (ctx) => {
    if (!ctx.from) return;
    const actorLevel = await getAdminLevel(ctx.from.id);
    if (actorLevel < PERMISSIONS.EDIT_TOURNAMENT!) { await ctx.answerCbQuery("❌ Нет доступа"); return; }

    const tournId = parseInt(ctx.match[1]!);
    await db.update(tournamentsTable).set({ status: "open", updatedAt: new Date() }).where(eq(tournamentsTable.id, tournId));
    await ctx.answerCbQuery("✅ Регистрация открыта!");
    await showTournamentDetail(ctx, tournId, true);
  });

  // Start tournament (close reg, generate bracket)
  bot.action(/tournament_start_(\d+)/, async (ctx) => {
    if (!ctx.from) return;
    const actorLevel = await getAdminLevel(ctx.from.id);
    if (actorLevel < PERMISSIONS.EDIT_TOURNAMENT!) { await ctx.answerCbQuery("❌ Нет доступа"); return; }

    const tournId = parseInt(ctx.match[1]!);
    const participants = await db
      .select()
      .from(tournamentParticipantsTable)
      .where(eq(tournamentParticipantsTable.tournamentId, tournId));

    if (participants.length < 2) {
      { await ctx.answerCbQuery("❌ Нужно минимум 2 участника", { show_alert: true }); return; }
    }

    const playerIds = participants.map((p) => p.userId);
    const bracket = generateBracket(playerIds);

    await db.update(tournamentsTable).set({
      status: "in_progress",
      bracket,
      updatedAt: new Date(),
    }).where(eq(tournamentsTable.id, tournId));

    await ctx.answerCbQuery("⚔️ Турнир начат!");
    await showTournamentDetail(ctx, tournId, true);

    // Notify participants
    const [t] = await db.select().from(tournamentsTable).where(eq(tournamentsTable.id, tournId)).limit(1);
    for (const p of participants) {
      try {
        await ctx.telegram.sendMessage(
          p.userId,
          `⚔️ <b>Турнир "${escapeHtml(t?.title ?? "")}" начался!</b>\nГотовьтесь к бою! Используйте /tournament bracket ${tournId}`,
          { parse_mode: "HTML" }
        );
      } catch { /* OK */ }
    }
  });

  // Delete tournament
  bot.action(/tournament_delete_(\d+)/, async (ctx) => {
    if (!ctx.from) return;
    const actorLevel = await getAdminLevel(ctx.from.id);
    if (actorLevel < PERMISSIONS.DELETE_TOURNAMENT!) { await ctx.answerCbQuery("❌ Нет доступа"); return; }

    const tournId = parseInt(ctx.match[1]!);
    await db.update(tournamentsTable).set({ status: "cancelled", updatedAt: new Date() }).where(eq(tournamentsTable.id, tournId));
    await ctx.answerCbQuery("✅ Турнир отменён");
    await showTournamentListEdit(ctx);
  });

  // Show bracket
  bot.action(/tournament_bracket_(\d+)/, async (ctx) => {
    const tournId = parseInt(ctx.match[1]!);
    await ctx.answerCbQuery();
    await showBracket(ctx, tournId);
  });

  bot.action("tournament_close", async (ctx) => {
    await ctx.deleteMessage().catch(() => {});
    await ctx.answerCbQuery();
  });

  // Text input handler for tournament creation
  bot.on("text", async (ctx, next) => {
    if (!ctx.from || !ctx.session.awaitingInput?.startsWith("tournament_")) return next();

    const text = ctx.message.text.trim();
    if (text === "/cancel") {
      ctx.session.awaitingInput = undefined;
      ctx.session.pendingTournament = undefined;
      { await ctx.reply("❌ Создание турнира отменено."); return; }
    }

    const state = ctx.session.awaitingInput;

    if (state === "tournament_title") {
      ctx.session.pendingTournament = { title: text };
      ctx.session.awaitingInput = "tournament_game";
      { await ctx.reply("Шаг 2/5: Введите название игры (например: CS2, Valorant, Dota 2):"); return; }
    }

    if (state === "tournament_game") {
      ctx.session.pendingTournament!.game = text;
      ctx.session.awaitingInput = "tournament_format";
      { await ctx.reply("Шаг 3/5: Формат (например: 1v1, 2v2, 5v5):"); return; }
    }

    if (state === "tournament_format") {
      ctx.session.pendingTournament!.format = text;
      ctx.session.awaitingInput = "tournament_participants";
      { await ctx.reply("Шаг 4/5: Максимум участников (например: 8, 16, 32):"); return; }
    }

    if (state === "tournament_participants") {
      const max = parseInt(text);
      if (isNaN(max) || max < 2) { await ctx.reply("❌ Введите число от 2 до 256."); return; }
      ctx.session.pendingTournament!.maxParticipants = max;
      ctx.session.awaitingInput = "tournament_prize";
      { await ctx.reply("Шаг 5/5: Призовой фонд в L-Coins (0 для бесплатного):"); return; }
    }

    if (state === "tournament_prize") {
      const prize = parseInt(text);
      if (isNaN(prize) || prize < 0) { await ctx.reply("❌ Введите корректное число."); return; }
      ctx.session.pendingTournament!.prizePool = prize;
      ctx.session.awaitingInput = "tournament_startdate";
      { await ctx.reply("Введите дату начала (ДД.ММ.ГГГГ ЧЧ:ММ) или 'сейчас':"); return; }
    }

    if (state === "tournament_startdate") {
      let startAt: Date;
      if (text.toLowerCase() === "сейчас") {
        startAt = new Date();
      } else {
        const [datePart, timePart] = text.split(" ");
        const [day, month, year] = (datePart ?? "").split(".").map(Number);
        const [hours, minutes] = (timePart ?? "00:00").split(":").map(Number);
        startAt = new Date((year ?? 2024), (month ?? 1) - 1, (day ?? 1), (hours ?? 0), (minutes ?? 0));
      }

      const p = ctx.session.pendingTournament!;

      const [newTournament] = await db.insert(tournamentsTable).values({
        title: p.title!,
        game: p.game ?? "",
        format: p.format ?? "1v1",
        maxParticipants: p.maxParticipants ?? 16,
        prizePool: p.prizePool ?? 0,
        status: "upcoming",
        startAt,
        createdBy: ctx.from.id,
        chatId: ctx.chat?.id ?? null,
      }).returning();

      ctx.session.awaitingInput = undefined;
      ctx.session.pendingTournament = undefined;

      await ctx.replyWithHTML(
        `✅ <b>Турнир создан!</b>\n\n` +
        `🏆 ${escapeHtml(p.title!)}\n` +
        `🎮 ${escapeHtml(p.game ?? "")}\n` +
        `⚔️ ${p.format}\n` +
        `👥 Мест: ${p.maxParticipants}\n` +
        `🪙 Приз: ${p.prizePool}\n` +
        `📅 Начало: ${startAt.toLocaleString("ru-RU")}\n\n` +
        `ID: ${newTournament?.id}\nОткрыть рег.: /tournament open ${newTournament?.id}`
      );

      await logAction({ actorId: ctx.from.id, action: "tournament_create", details: { tournamentId: newTournament?.id, title: p.title } });
      return;
    }

    return next();
  });
}

async function showTournamentList(ctx: BotContext): Promise<void> {
  const tournaments = await db
    .select()
    .from(tournamentsTable)
    .where(ne(tournamentsTable.status, "cancelled"))
    .orderBy(desc(tournamentsTable.createdAt))
    .limit(20);

  if (!tournaments.length) {
    { await ctx.replyWithHTML("🏆 <b>Турниры</b>\n\nАктивных турниров нет.\nПроверьте позже!"); return; }
  }

  await ctx.replyWithHTML(
    "🏆 <b>Турниры LYX Esports:</b>\n\nВыберите турнир:",
    { reply_markup: tournamentListKeyboard(tournaments, 1).reply_markup }
  );
}

async function showTournamentListEdit(ctx: BotContext): Promise<void> {
  const tournaments = await db
    .select()
    .from(tournamentsTable)
    .where(ne(tournamentsTable.status, "cancelled"))
    .orderBy(desc(tournamentsTable.createdAt))
    .limit(20);

  if (!tournaments.length) {
    await ctx.editMessageText("🏆 Турниров нет.", { parse_mode: "HTML" });
    return;
  }

  await ctx.editMessageText(
    "🏆 <b>Турниры LYX Esports:</b>",
    { parse_mode: "HTML", reply_markup: tournamentListKeyboard(tournaments, 1).reply_markup }
  );
}

async function showTournamentDetail(ctx: BotContext, tournId: number, edit: boolean): Promise<void> {
  const [t] = await db.select().from(tournamentsTable).where(eq(tournamentsTable.id, tournId)).limit(1);
  if (!t) {
    if (edit) await ctx.editMessageText("❌ Турнир не найден.");
    else await ctx.reply("❌ Турнир не найден.");
    return;
  }

  const participants = await db
    .select()
    .from(tournamentParticipantsTable)
    .where(eq(tournamentParticipantsTable.tournamentId, tournId));

  const userId = ctx.from?.id ?? 0;
  const isRegistered = participants.some((p) => p.userId === userId);
  const actorLevel = userId ? await getAdminLevel(userId) : 0;
  const canManage = actorLevel >= PERMISSIONS.CREATE_TOURNAMENT!;

  const statusEmoji: Record<string, string> = {
    upcoming: "🕐 Скоро",
    open: "✅ Открыта регистрация",
    in_progress: "⚔️ Идёт",
    completed: "🏁 Завершён",
    cancelled: "❌ Отменён",
  };

  const text =
    `🏆 <b>${escapeHtml(t.title)}</b>\n\n` +
    `📊 Статус: ${statusEmoji[t.status] ?? t.status}\n` +
    `🎮 Игра: ${escapeHtml(t.game)}\n` +
    `⚔️ Формат: ${t.format}\n` +
    `👥 Участники: ${participants.length}/${t.maxParticipants}\n` +
    `🪙 Приз: ${t.prizePool.toLocaleString()} L-Coins\n` +
    (t.entryFee > 0 ? `💰 Взнос: ${t.entryFee} L-Coins\n` : "") +
    `📅 Начало: ${t.startAt.toLocaleString("ru-RU")}\n\n` +
    (t.description ? `📝 ${escapeHtml(t.description)}\n\n` : "");

  const keyboard = tournamentDetailKeyboard(tournId, isRegistered, canManage, t.status);

  if (edit) {
    await ctx.editMessageText(text, { parse_mode: "HTML", reply_markup: keyboard.reply_markup });
  } else {
    await ctx.replyWithHTML(text, { reply_markup: keyboard.reply_markup });
  }
}

async function showBracket(ctx: BotContext, tournId: number): Promise<void> {
  const [t] = await db.select().from(tournamentsTable).where(eq(tournamentsTable.id, tournId)).limit(1);
  if (!t) { await ctx.reply("❌ Турнир не найден."); return; }

  const participants = await db
    .select()
    .from(tournamentParticipantsTable)
    .where(eq(tournamentParticipantsTable.tournamentId, tournId))
    .orderBy(tournamentParticipantsTable.seed);

  if (!participants.length) {
    await ctx.reply("👥 Участников пока нет.");
    return;
  }

  let text = `🔗 <b>Список участников: ${escapeHtml(t.title)}</b>\n\n`;

  for (let i = 0; i < participants.length; i++) {
    const p = participants[i]!;
    const user = await getUserById(p.userId);
    const name = user ? escapeHtml(formatUser(user)) : `ID ${p.userId}`;
    const badge = p.status === "winner" ? "🥇" : p.status === "top3" ? `#${p.placement}` : "⚔️";
    text += `${badge} ${i + 1}. ${name}\n`;
  }

  if (t.winnersJson) {
    const winners = t.winnersJson as Array<{ userId: number; placement: number }>;
    text += `\n🏆 <b>Результаты:</b>\n`;
    for (const w of winners) {
      const user = await getUserById(w.userId);
      const name = user ? escapeHtml(formatUser(user)) : `ID ${w.userId}`;
      const medal = w.placement === 1 ? "🥇" : w.placement === 2 ? "🥈" : "🥉";
      text += `${medal} ${name}\n`;
    }
  }

  await ctx.replyWithHTML(text);
}

async function handleSetWinners(ctx: BotContext, tournId: number, usernames: string[]): Promise<void> {
  if (!ctx.from) return;
  const [t] = await db.select().from(tournamentsTable).where(eq(tournamentsTable.id, tournId)).limit(1);
  if (!t) { await ctx.reply("❌ Турнир не найден."); return; }

  const winners: { userId: number; placement: number }[] = [];

  for (let i = 0; i < Math.min(usernames.length, 3); i++) {
    const username = usernames[i]!.replace("@", "");
    const [user] = await db.select().from(usersTable).where(eq(usersTable.username, username)).limit(1);
    if (user) winners.push({ userId: user.id, placement: i + 1 });
  }

  if (!winners.length) { await ctx.reply("❌ Победители не найдены."); return; }

  await setTournamentWinners(tournId, winners, t.prizePool);

  let text = `🏆 <b>Результаты турнира ${escapeHtml(t.title)}!</b>\n\n`;
  for (const w of winners) {
    const user = await getUserById(w.userId);
    const medal = w.placement === 1 ? "🥇" : w.placement === 2 ? "🥈" : "🥉";
    text += `${medal} ${user ? escapeHtml(formatUser(user)) : `ID ${w.userId}`}\n`;
  }

  await ctx.replyWithHTML(text);
  await logAction({ actorId: ctx.from.id, action: "tournament_set_winners", details: { tournId, winners } });
}
