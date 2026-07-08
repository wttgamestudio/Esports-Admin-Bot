import { Telegraf } from "telegraf";
import type { BotContext } from "../types.js";
import { getAdminLevel, getOrCreateUser } from "../services/user.js";
import { mainMenuKeyboard } from "../keyboards/main.js";
import { ADMIN_LEVELS } from "../constants.js";

export function registerHelpHandlers(bot: Telegraf<BotContext>): void {
  bot.command("help", async (ctx) => {
    if (!ctx.from) return;
    const user = await getOrCreateUser(ctx.from);
    const level = await getAdminLevel(ctx.from.id);

    let text =
      `📖 <b>Справка LYX Esports Bot</b>\n\n` +
      `👤 <b>Профиль:</b>\n` +
      `/profile — ваш профиль и статистика\n` +
      `/balance — текущий баланс\n` +
      `/top — топ по XP\n` +
      `/topcoins — топ по L-Coins\n` +
      `/topxp — топ по опыту\n` +
      `/toptournaments — топ по турнирам\n\n` +

      `📅 <b>Ежедневное:</b>\n` +
      `/daily — ежедневная награда\n` +
      `/missions — ежедневные задания\n\n` +

      `🎮 <b>Мини-игры:</b>\n` +
      `/dice [ставка] — 🎲 кубики (ставки 10–500)\n` +
      `/coinflip [heads/tails] [ставка] — 🪙 монетка\n` +
      `/rps — ✂️ камень-ножницы-бумага\n` +
      `/slots [ставка] — 🎰 слоты (ставки 20–200)\n` +
      `/wheel [ставка] — 🎡 колесо фортуны\n` +
      `/quiz — ❓ викторина\n` +
      `/math — 🔢 математическая задача\n` +
      `/guess — 🔮 угадай число 1–100\n` +
      `/treasure — 💎 охота за кладом\n` +
      `/maze — 🌀 лабиринт\n\n` +

      `🏆 <b>Турниры:</b>\n` +
      `/tournament — список турниров\n` +
      `/tournament register [ID] — регистрация\n\n` +

      `🛒 <b>Магазин:</b>\n` +
      `/shop — открыть магазин\n` +
      `/inventory — инвентарь\n` +
      `/use [ID] — использовать предмет\n` +
      `/gift [ID] @user — подарить\n` +
      `/sell [ID] — продать (50% цены)\n\n` +

      `🎁 <b>Кейсы:</b>\n` +
      `/cases — каталог кейсов\n` +
      `/cases free — бесплатный кейс (24ч)\n` +
      `/mycases — мои кейсы\n` +
      `/cases open [ID] — открыть кейс с анимацией\n` +
      `/cases multi [ID1] [ID2]... — открыть несколько\n` +
      `/cases craft [ID1] [ID2] [ID3] — скрафтить кейс\n` +
      `/cases info [common|rare|legendary] — дроп-таблица\n` +
      `/cases history — история открытий\n` +
      `/cases top — топ редких дропов\n\n` +

      `📜 /rules — правила сервера\n` +
      `/report @user причина — пожаловаться\n\n` +

      `🤖 <b>AI-помощник:</b>\n` +
      `Напишите <code>!ai ваш вопрос</code> или начните с "как", "что", "помоги"\n\n`;

    if (level >= 2) {
      text +=
        `👮 <b>Модерация (уровень ${level}):</b>\n` +
        (level >= 2 ? `/warn @user причина — предупреждение\n` : "") +
        (level >= 2 ? `/history @user — история нарушений\n` : "") +
        (level >= 3 ? `/mute @user [длит.] причина — мут\n/unmute @user — снять мут\n` : "") +
        (level >= 4 ? `/ban @user причина — бан\n/unban @user — разбан\n/kick @user — кик\n` : "") +
        (level >= 3 ? `/clear N — удалить N сообщений\n` : "") +
        (level >= 4 ? `/purge — удалить все сообщения юзера\n/announce текст — объявление\n` : "") +
        (level >= 5 ? `/poll "Вопрос" | Вариант1 | Вариант2 — опрос\n` : "") +
        (level >= 5 ? `/give @user сумма [coins|xp|gems] — выдать\n` : "") +
        (level >= 6 ? `/tournament create — создать турнир\n/tournament winners [ID] @1 @2 @3\n` : "") +
        (level >= 7 ? `/take @user сумма — забрать монеты\n` : "") +
        "\n";
    }

    if (level >= 7) {
      text +=
        `⚙️ <b>Администрация:</b>\n` +
        `/admins — список администрации\n` +
        `/setadmin @user уровень — назначить\n` +
        `/removeadmin @user — снять\n` +
        `/admininfo @user — информация\n` +
        (level >= 8 ? `/genadminlink уровень [макс] [часов] — ссылка\n/links — мои ссылки\n/revokelink код — отозвать\n/linkinfo код — инфо о ссылке\n` : "") +
        `/admin — панель администратора\n\n`;
    }

    await ctx.replyWithHTML(text, mainMenuKeyboard);
  });
}
