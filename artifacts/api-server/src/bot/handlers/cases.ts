import { Telegraf } from "telegraf";
import type { BotContext } from "../types.js";
import { getOrCreateUser } from "../services/user.js";
import {
  openCase, openMultipleCases, claimFreeCase, craftCase,
  getCaseHistory, getGlobalTopDrops, getUserCases,
  countUserOpenings, getCaseType, CASE_LOOT, RARITY_DISPLAY,
} from "../services/cases.js";
import {
  caseListKeyboard, caseInfoMenuKeyboard, myCasesKeyboard, openNowKeyboard,
} from "../keyboards/cases.js";
import { db, shopItemsTable, usersTable } from "@workspace/db";
import { eq, and } from "drizzle-orm";
import { escapeHtml } from "../services/user.js";
import { Markup } from "telegraf";

// ─── Animation helper ─────────────────────────────────────────────────────────

function sleep(ms: number) {
  return new Promise<void>(r => setTimeout(r, ms));
}

function buildSpinFrame(caseType: "common" | "rare" | "legendary", highlight?: string): string {
  const table = CASE_LOOT[caseType];
  // Pick 5 random entries to show as "rolling" items
  const picks = Array.from({ length: 5 }, () => table[Math.floor(Math.random() * table.length)]!);
  const lines = picks.map(e => `  ${e.emoji} ${e.label}`).join("\n");
  return `🎰 <b>Прокрутка...</b>\n\n${lines}\n\n⬆️ Остановить`;
}

async function playOpeningAnimation(
  chatId: number,
  msgId: number,
  caseType: "common" | "rare" | "legendary",
  telegram: any
): Promise<void> {
  const frames = 4;
  for (let i = 0; i < frames; i++) {
    await sleep(350);
    const delay = i < frames - 1;
    if (delay) {
      try {
        await telegram.editMessageText(chatId, msgId, undefined, buildSpinFrame(caseType), { parse_mode: "HTML" });
      } catch { /* ignore rate limit */ }
    }
  }
}

// ─── Format helpers ───────────────────────────────────────────────────────────

function rarityBar(rarity: string): string {
  const map: Record<string, string> = {
    common: "▓░░░░",
    uncommon: "▓▓░░░",
    rare: "▓▓▓░░",
    epic: "▓▓▓▓░",
    legendary: "▓▓▓▓▓",
  };
  return map[rarity] ?? "░░░░░";
}

function formatOpenResult(caseName: string, entry: any, amount: number): string {
  const r = RARITY_DISPLAY[entry.rarity as keyof typeof RARITY_DISPLAY] ?? { color: "⚪", name: "Обычный" };
  const amountStr = entry.type === "coins" ? ` (+${amount}🪙)` :
                    entry.type === "xp"    ? ` (+${amount} XP)` :
                    entry.type === "gems"  ? ` (+${amount}💎)` : "";
  return (
    `🎁 <b>${escapeHtml(caseName)}</b>\n\n` +
    `${r.color} <b>${r.name}</b> [${rarityBar(entry.rarity)}]\n\n` +
    `${entry.emoji} <b>${entry.label}</b>${amountStr}\n\n`
  );
}

// ─── Handler registration ─────────────────────────────────────────────────────

export function registerCasesHandlers(bot: Telegraf<BotContext>): void {

  // /cases — main command
  bot.command("cases", async (ctx) => {
    if (!ctx.from) return;
    await getOrCreateUser(ctx.from);
    const args = (ctx.message as any).text.split(" ").slice(1);
    const sub = args[0]?.toLowerCase();

    if (!sub || sub === "list") {
      await handleCasesList(ctx);
    } else if (sub === "open") {
      const invId = parseInt(args[1]);
      if (isNaN(invId)) { await ctx.reply("Использование: /cases open [ID из инвентаря]"); return; }
      await handleOpenCase(ctx, invId);
    } else if (sub === "free") {
      await handleFreeCase(ctx);
    } else if (sub === "info") {
      const type = args[1] as "common" | "rare" | "legendary";
      if (!["common", "rare", "legendary"].includes(type)) {
        await ctx.replyWithHTML(
          "Использование: /cases info [common|rare|legendary]",
          { reply_markup: caseInfoMenuKeyboard().reply_markup }
        );
        return;
      }
      await ctx.replyWithHTML(buildLootTableText(type));
    } else if (sub === "history") {
      await handleHistory(ctx);
    } else if (sub === "top") {
      await handleTopDrops(ctx);
    } else if (sub === "craft") {
      const ids = args.slice(1).map(Number).filter(n => !isNaN(n));
      if (ids.length === 0) {
        await ctx.replyWithHTML(
          `🔧 <b>Крафт кейсов</b>\n\n` +
          `Объедините 3 одинаковых кейса в кейс выше:\n` +
          `• 3x Обычный → 1x Редкий\n` +
          `• 3x Редкий → 1x Легендарный\n\n` +
          `<i>Использование: /cases craft [ID1] [ID2] [ID3]</i>\n` +
          `Посмотрите ID кейсов через /cases my`
        );
        return;
      }
      await handleCraft(ctx, ids);
    } else if (sub === "multi") {
      const ids = args.slice(1).map(Number).filter(n => !isNaN(n));
      if (ids.length < 2) {
        await ctx.reply("Использование: /cases multi [ID1] [ID2] ... (до 10 кейсов)"); return;
      }
      await handleMultiOpen(ctx, ids);
    } else if (sub === "my") {
      await handleMyCases(ctx);
    } else {
      await handleCasesList(ctx);
    }
  });

  // /mycases shortcut
  bot.command("mycases", async (ctx) => {
    if (!ctx.from) return;
    await getOrCreateUser(ctx.from);
    await handleMyCases(ctx);
  });

  // ─── Inline callbacks ───────────────────────────────────────────────────────

  // Open a case by inv item ID
  bot.action(/case_open_(\d+)/, async (ctx) => {
    if (!ctx.from || !ctx.chat) { await ctx.answerCbQuery(); return; }
    await ctx.answerCbQuery("🎰 Открываем кейс...");
    const invId = parseInt(ctx.match[1]!);
    const chatId = ctx.chat.id;

    // Peek at case type BEFORE consuming (for animation), but don't trust it for reward
    const cases = await getUserCases(ctx.from.id);
    const found = cases.find(c => c.inv.id === invId);
    if (!found) {
      await ctx.reply("❌ Кейс не найден в инвентаре.");
      return;
    }
    const caseType = getCaseType(found.item.name);
    if (!caseType) {
      await ctx.reply("❌ Неизвестный тип кейса.");
      return;
    }

    // Send animation seed message
    const msg = await ctx.reply("🎁 Открываем кейс...");

    // Play animation (atomic consume happens after)
    await playOpeningAnimation(chatId, msg.message_id, caseType, ctx.telegram);

    // Atomic open
    const result = await openCase(ctx.from.id, invId);
    if (!result.success) {
      await ctx.telegram.editMessageText(chatId, msg.message_id, undefined, `❌ ${result.reason}`);
      return;
    }

    const finalText = formatOpenResult(result.caseName!, result.entry!, result.amount!);
    const [user] = await db.select().from(usersTable).where(eq(usersTable.id, ctx.from.id)).limit(1);
    const balanceLine = user ? `💰 Баланс: <b>${user.coins.toLocaleString()}🪙</b>  |  💎 ${user.gems}` : "";

    await ctx.telegram.editMessageText(chatId, msg.message_id, undefined, finalText + balanceLine, { parse_mode: "HTML" });
  });

  // Main cases menu
  bot.action("cases_back_main", async (ctx) => {
    if (!ctx.from) return;
    await ctx.answerCbQuery();
    const cases = (await db.select().from(shopItemsTable).where(and(eq(shopItemsTable.type, "case"), eq(shopItemsTable.isActive, true)))).sort((a,b) => a.sortOrder - b.sortOrder);
    const total = await countUserOpenings(ctx.from.id);
    await ctx.editMessageText(
      buildCasesMainText(total),
      { parse_mode: "HTML", reply_markup: caseListKeyboard(cases).reply_markup }
    );
  });

  // My cases from inline
  bot.action("cases_my", async (ctx) => {
    if (!ctx.from) return;
    await ctx.answerCbQuery();
    const userCases = await getUserCases(ctx.from.id);
    if (!userCases.length) {
      await ctx.editMessageText(
        "🎒 <b>У вас нет кейсов</b>\n\nКупите кейсы в магазине!",
        { parse_mode: "HTML", reply_markup: myCasesKeyboard([]).reply_markup }
      );
      return;
    }
    const list = userCases.map(c => ({ id: c.inv.id, name: c.item.name }));
    await ctx.editMessageText(
      `🎒 <b>Ваши кейсы (${list.length})</b>\n\nНажмите кнопку чтобы открыть:`,
      { parse_mode: "HTML", reply_markup: myCasesKeyboard(list).reply_markup }
    );
  });

  // Loot info menu
  bot.action("cases_info_menu", async (ctx) => {
    await ctx.answerCbQuery();
    await ctx.editMessageText(
      "📋 <b>Дроп-таблицы кейсов</b>\n\nВыберите тип кейса:",
      { parse_mode: "HTML", reply_markup: caseInfoMenuKeyboard().reply_markup }
    );
  });

  for (const type of ["common", "rare", "legendary"] as const) {
    bot.action(`cases_info_${type}`, async (ctx) => {
      await ctx.answerCbQuery();
      await ctx.editMessageText(
        buildLootTableText(type),
        { parse_mode: "HTML", reply_markup: caseInfoMenuKeyboard().reply_markup }
      );
    });
  }

  // Free case from inline
  bot.action("cases_free", async (ctx) => {
    if (!ctx.from) return;
    await ctx.answerCbQuery();
    const claim = await claimFreeCase(ctx.from.id);
    if (!claim.success) {
      await ctx.answerCbQuery(`⏰ ${claim.reason}`, { show_alert: true });
      return;
    }
    const r = claim.result!;
    const rd = RARITY_DISPLAY[r.entry!.rarity as keyof typeof RARITY_DISPLAY] ?? { color: "⚪", name: "Обычный" };
    await ctx.editMessageText(
      `🎁 <b>Бесплатный кейс открыт!</b>\n\n` +
      `${rd.color} <b>${rd.name}</b>\n` +
      `${r.entry!.emoji} <b>${r.entry!.label}</b>\n\n` +
      `<i>Следующий бесплатный кейс через 24 часа</i>`,
      { parse_mode: "HTML" }
    );
  });

  // Case history from inline
  bot.action("cases_history", async (ctx) => {
    if (!ctx.from) return;
    await ctx.answerCbQuery();
    const history = await getCaseHistory(ctx.from.id, 10);
    if (!history.length) {
      await ctx.editMessageText(
        "📜 <b>История пуста</b>\n\nОткройте свой первый кейс!",
        { parse_mode: "HTML", reply_markup: Markup.inlineKeyboard([[Markup.button.callback("🔙 Назад", "cases_back_main")]]).reply_markup }
      );
      return;
    }
    let text = "📜 <b>Ваши последние открытия:</b>\n\n";
    for (const h of history) {
      const r = RARITY_DISPLAY[h.rarity as keyof typeof RARITY_DISPLAY] ?? { color: "⚪" };
      const date = new Date(h.createdAt).toLocaleDateString("ru-RU");
      text += `${r.color} ${h.rewardLabel} <i>(${h.caseName}, ${date})</i>\n`;
    }
    await ctx.editMessageText(
      text,
      { parse_mode: "HTML", reply_markup: Markup.inlineKeyboard([[Markup.button.callback("🔙 Назад", "cases_back_main")]]).reply_markup }
    );
  });

  // Global top drops from inline
  bot.action("cases_top", async (ctx) => {
    await ctx.answerCbQuery();
    const tops = await getGlobalTopDrops(10);
    if (!tops.length) {
      await ctx.editMessageText(
        "🏆 <b>Топ дропов пуст</b>",
        { parse_mode: "HTML", reply_markup: Markup.inlineKeyboard([[Markup.button.callback("🔙 Назад", "cases_back_main")]]).reply_markup }
      );
      return;
    }
    let text = "🏆 <b>Топ редких дропов (глобально):</b>\n\n";
    for (let i = 0; i < tops.length; i++) {
      const h = tops[i]!;
      const r = RARITY_DISPLAY[h.rarity as keyof typeof RARITY_DISPLAY] ?? { color: "⚪" };
      const date = new Date(h.createdAt).toLocaleDateString("ru-RU");
      text += `${i + 1}. ${r.color} <b>${escapeHtml(h.rewardLabel)}</b> из ${escapeHtml(h.caseName)} <i>(${date})</i>\n`;
    }
    await ctx.editMessageText(
      text,
      { parse_mode: "HTML", reply_markup: Markup.inlineKeyboard([[Markup.button.callback("🔙 Назад", "cases_back_main")]]).reply_markup }
    );
  });

  // Craft info button
  bot.action("cases_craft_info", async (ctx) => {
    await ctx.answerCbQuery();
    await ctx.editMessageText(
      `🔧 <b>Крафт кейсов</b>\n\n` +
      `Объедините 3 одинаковых кейса:\n` +
      `• 3× 🎁 Обычный → 1× 🎁 Редкий\n` +
      `• 3× 🎁 Редкий → 1× 🎁 Легендарный\n\n` +
      `<i>Команда: /cases craft [ID1] [ID2] [ID3]</i>\n` +
      `ID кейсов смотрите через /mycases`,
      { parse_mode: "HTML", reply_markup: Markup.inlineKeyboard([[Markup.button.callback("🔙 Назад", "cases_my")]]).reply_markup }
    );
  });

  // Close button
  bot.action("cases_close", async (ctx) => {
    await ctx.deleteMessage().catch(() => {});
    await ctx.answerCbQuery();
  });
}

// ─── Sub-handlers ─────────────────────────────────────────────────────────────

async function handleCasesList(ctx: BotContext) {
  const cases = (await db.select().from(shopItemsTable).where(and(eq(shopItemsTable.type, "case"), eq(shopItemsTable.isActive, true)))).sort((a, b) => a.sortOrder - b.sortOrder);
  const total = ctx.from ? await countUserOpenings(ctx.from.id) : 0;
  await ctx.replyWithHTML(buildCasesMainText(total), { reply_markup: caseListKeyboard(cases).reply_markup });
}

async function handleOpenCase(ctx: BotContext, invId: number) {
  if (!ctx.from) return;

  const cases = await getUserCases(ctx.from.id);
  const found = cases.find(c => c.inv.id === invId);
  if (!found) { await ctx.reply("❌ Кейс не найден в инвентаре."); return; }

  const { getCaseType } = await import("../services/cases.js");
  const caseType = getCaseType(found.item.name);
  if (!caseType) { await ctx.reply("❌ Неизвестный тип кейса."); return; }

  const msg = await ctx.replyWithHTML(`🎁 Открываем <b>${escapeHtml(found.item.name)}</b>...`);

  await playOpeningAnimation(ctx.chat!.id, msg.message_id, caseType, ctx.telegram);

  const result = await openCase(ctx.from.id, invId);
  if (!result.success) {
    await ctx.telegram.editMessageText(ctx.chat!.id, msg.message_id, undefined, `❌ ${result.reason}`);
    return;
  }

  const finalText = formatOpenResult(result.caseName!, result.entry!, result.amount!);
  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, ctx.from.id)).limit(1);
  const balanceLine = user ? `💰 Баланс: <b>${user.coins.toLocaleString()}🪙</b>  |  💎 ${user.gems}` : "";

  await ctx.telegram.editMessageText(
    ctx.chat!.id, msg.message_id, undefined,
    finalText + balanceLine,
    { parse_mode: "HTML" }
  );
}

async function handleFreeCase(ctx: BotContext) {
  if (!ctx.from) return;
  const claim = await claimFreeCase(ctx.from.id);
  if (!claim.success) {
    await ctx.reply(`⏰ ${claim.reason}`);
    return;
  }
  const r = claim.result!;
  const rd = RARITY_DISPLAY[r.entry!.rarity as keyof typeof RARITY_DISPLAY] ?? { color: "⚪", name: "Обычный" };
  await ctx.replyWithHTML(
    `🎁 <b>Бесплатный кейс открыт!</b>\n\n` +
    `${rd.color} <b>${rd.name}</b>\n` +
    `${r.entry!.emoji} <b>${r.entry!.label}</b>\n\n` +
    `<i>Следующий бесплатный кейс через 24 часа</i>`
  );
}

async function handleHistory(ctx: BotContext) {
  if (!ctx.from) return;
  const history = await getCaseHistory(ctx.from.id, 10);
  if (!history.length) {
    await ctx.reply("📜 История открытий пуста.");
    return;
  }
  let text = "📜 <b>Ваши последние открытия:</b>\n\n";
  for (const h of history) {
    const r = RARITY_DISPLAY[h.rarity as keyof typeof RARITY_DISPLAY] ?? { color: "⚪" };
    const date = new Date(h.createdAt).toLocaleDateString("ru-RU");
    text += `${r.color} ${escapeHtml(h.rewardLabel)} <i>(${escapeHtml(h.caseName)}, ${date})</i>\n`;
  }
  await ctx.replyWithHTML(text);
}

async function handleTopDrops(ctx: BotContext) {
  const tops = await getGlobalTopDrops(10);
  if (!tops.length) {
    await ctx.reply("🏆 Топ дропов пуст — будьте первым!");
    return;
  }
  let text = "🏆 <b>Топ редких дропов (глобально):</b>\n\n";
  for (let i = 0; i < tops.length; i++) {
    const h = tops[i]!;
    const r = RARITY_DISPLAY[h.rarity as keyof typeof RARITY_DISPLAY] ?? { color: "⚪" };
    const date = new Date(h.createdAt).toLocaleDateString("ru-RU");
    text += `${i + 1}. ${r.color} <b>${escapeHtml(h.rewardLabel)}</b> из ${escapeHtml(h.caseName)} <i>(${date})</i>\n`;
  }
  await ctx.replyWithHTML(text);
}

async function handleCraft(ctx: BotContext, ids: number[]) {
  if (!ctx.from) return;
  const result = await craftCase(ctx.from.id, ids);
  if (!result.success) {
    await ctx.reply(`❌ ${result.reason}`);
    return;
  }
  await ctx.replyWithHTML(
    `✅ <b>Крафт успешен!</b>\n\n` +
    `3 кейса объединены в: 🎁 <b>${escapeHtml(result.resultName!)}</b>\n` +
    `ID нового кейса: <code>${result.resultInvId}</code>\n\n` +
    `Откройте: /cases open ${result.resultInvId}`,
    { reply_markup: openNowKeyboard(result.resultInvId!).reply_markup }
  );
}

async function handleMultiOpen(ctx: BotContext, ids: number[]) {
  if (!ctx.from) return;
  if (ids.length > 10) { await ctx.reply("❌ Максимум 10 кейсов за раз."); return; }

  const results = await openMultipleCases(ctx.from.id, ids);
  const success = results.filter(r => r.success);
  const failed = results.filter(r => !r.success);

  if (!success.length) {
    await ctx.reply("❌ Ни один кейс не открыт: " + (failed[0]?.reason ?? "неизвестная ошибка."));
    return;
  }

  let text = `🎁 <b>Открыто ${success.length} кейсов:</b>\n\n`;
  for (const r of success) {
    const entry = r.entry!;
    const rd = RARITY_DISPLAY[entry.rarity as keyof typeof RARITY_DISPLAY] ?? { color: "⚪", name: "" };
    const amountStr = r.amount ? ` (+${r.amount})` : "";
    text += `${rd.color} ${entry.emoji} ${escapeHtml(entry.label)}${amountStr}\n`;
  }
  if (failed.length) text += `\n⚠️ Не открыто: ${failed.length} (не найдены в инвентаре)`;

  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, ctx.from.id)).limit(1);
  if (user) text += `\n\n💰 Баланс: <b>${user.coins.toLocaleString()}🪙</b>  |  💎 ${user.gems}`;

  await ctx.replyWithHTML(text);
}

async function handleMyCases(ctx: BotContext) {
  if (!ctx.from) return;
  const userCases = await getUserCases(ctx.from.id);
  if (!userCases.length) {
    await ctx.replyWithHTML(
      "🎒 <b>У вас нет кейсов</b>\n\nКупите кейсы в /shop или получите бесплатный: /cases free"
    );
    return;
  }
  let text = `🎒 <b>Ваши кейсы (${userCases.length}):</b>\n\n`;
  for (const c of userCases) {
    text += `• ${c.item.emoji} ${escapeHtml(c.item.name)} — ID: <code>${c.inv.id}</code>\n`;
  }
  text += `\n<i>Открыть: /cases open [ID]\nОткрыть все типа: /cases multi [ID1] [ID2] ...\nКрафт: /cases craft [ID1] [ID2] [ID3]</i>`;
  const list = userCases.map(c => ({ id: c.inv.id, name: c.item.name }));
  await ctx.replyWithHTML(text, { reply_markup: myCasesKeyboard(list).reply_markup });
}

// ─── Text builders ────────────────────────────────────────────────────────────

function buildCasesMainText(totalOpened: number): string {
  return (
    `🎁 <b>Кейсы LYX Esports</b>\n\n` +
    `Открыто кейсов вами: <b>${totalOpened}</b>\n\n` +
    `<b>Доступные кейсы:</b>\n` +
    `• ⚪ <b>Обычный</b> — монеты, XP, бусты (2% шанс Gems!)\n` +
    `• 🔵 <b>Редкий</b> — крутые бусты, Gems, VIP на 7д\n` +
    `• 🟡 <b>Легендарный</b> — VIP 30д, Battle Pass, 50 Gems\n\n` +
    `🆓 Бесплатный обычный кейс каждые 24 часа!\n` +
    `🔧 Крафт: 3× один тип → следующий уровень`
  );
}

function buildLootTableText(caseType: "common" | "rare" | "legendary"): string {
  const names: Record<string, string> = { common: "⚪ Обычный", rare: "🔵 Редкий", legendary: "🟡 Легендарный" };
  const table = CASE_LOOT[caseType];
  const total = table.reduce((s, e) => s + e.weight, 0);

  let text = `📋 <b>Дроп-таблица: ${names[caseType]} кейс</b>\n\n`;
  for (const e of table) {
    const pct = ((e.weight / total) * 100).toFixed(1);
    const r = RARITY_DISPLAY[e.rarity] ?? { color: "⚪", name: e.rarity };
    text += `${r.color} ${e.emoji} <b>${e.label}</b> — ${pct}%\n`;
  }
  return text;
}

// ─── Re-exports for shop integration ─────────────────────────────────────────

export { openNowKeyboard };
