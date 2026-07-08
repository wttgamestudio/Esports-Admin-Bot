import { Telegraf, session } from "telegraf";
import type { BotContext, SessionData } from "./types.js";
import { logger } from "../lib/logger.js";
import { seedDatabase } from "./seed.js";

import { registerStartHandlers } from "./handlers/start.js";
import { registerAdminHandlers } from "./handlers/admin.js";
import { registerModerationHandlers } from "./handlers/moderation.js";
import { registerTournamentHandlers } from "./handlers/tournament.js";
import { registerEconomyHandlers } from "./handlers/economy.js";
import { registerGameHandlers } from "./handlers/games.js";
import { registerShopHandlers } from "./handlers/shop.js";
import { registerProfileHandlers } from "./handlers/profile.js";
import { registerHelpHandlers } from "./handlers/help.js";
import { registerAIHandlers } from "./handlers/ai.js";
import { registerCasesHandlers } from "./handlers/cases.js";

import { spamMiddleware } from "./middleware/spam.js";
import { xpTrackerMiddleware } from "./middleware/tracker.js";
import { getOrCreateUser } from "./services/user.js";

export async function startBot(): Promise<void> {
  const token = process.env["TELEGRAM_BOT_TOKEN"];
  if (!token) {
    logger.error("TELEGRAM_BOT_TOKEN is not set. Bot will not start.");
    return;
  }

  const bot = new Telegraf<BotContext>(token);

  // Session middleware (in-memory — for production, use telegraf-session or redis)
  bot.use(session({
    defaultSession: (): SessionData => ({}),
  }));

  // User registration middleware — run for every update
  bot.use(async (ctx, next) => {
    if (ctx.from && !ctx.from.is_bot) {
      try {
        await getOrCreateUser(ctx.from);
      } catch (err) {
        logger.error({ err }, "Failed to get/create user");
      }
    }
    return next();
  });

  // Anti-spam middleware (only for group messages)
  bot.use(async (ctx, next) => {
    if (ctx.chat?.type !== "private") {
      return spamMiddleware(ctx, next);
    }
    return next();
  });

  // XP/Coins tracker (only for group text messages)
  bot.use(async (ctx, next) => {
    if (ctx.chat?.type !== "private" && ctx.message && "text" in ctx.message) {
      await xpTrackerMiddleware(ctx, next);
    } else {
      return next();
    }
  });

  // Register all handlers
  registerStartHandlers(bot);
  registerHelpHandlers(bot);
  registerAdminHandlers(bot);
  registerModerationHandlers(bot);
  registerTournamentHandlers(bot);
  registerEconomyHandlers(bot);
  registerGameHandlers(bot);
  registerShopHandlers(bot);
  registerCasesHandlers(bot);
  registerProfileHandlers(bot);
  registerAIHandlers(bot);

  // Global error handler
  bot.catch((err, ctx) => {
    logger.error({ err, updateType: ctx.updateType }, "Bot error");
    if (ctx.chat) {
      ctx.reply("⚠️ Произошла ошибка. Попробуйте снова.").catch(() => {});
    }
  });

  // Graceful shutdown
  const shutdown = async () => {
    logger.info("Stopping bot...");
    bot.stop("SIGTERM");
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);

  // Set bot commands menu
  try {
    await bot.telegram.setMyCommands([
      { command: "start", description: "Начать работу с ботом" },
      { command: "help", description: "Список команд" },
      { command: "profile", description: "Мой профиль" },
      { command: "balance", description: "Мой баланс" },
      { command: "daily", description: "Ежедневная награда" },
      { command: "missions", description: "Ежедневные задания" },
      { command: "top", description: "Топ игроков" },
      { command: "shop", description: "Магазин" },
      { command: "inventory", description: "Инвентарь" },
      { command: "cases", description: "Кейсы — открывай и выигрывай" },
      { command: "mycases", description: "Мои кейсы" },
      { command: "tournament", description: "Турниры" },
      { command: "dice", description: "Игра: Кубики" },
      { command: "coinflip", description: "Игра: Монетка" },
      { command: "slots", description: "Игра: Слоты" },
      { command: "quiz", description: "Игра: Викторина" },
      { command: "rules", description: "Правила сервера" },
      { command: "report", description: "Пожаловаться" },
      { command: "ai", description: "AI-помощник" },
    ]);
  } catch (err) {
    logger.error({ err }, "Failed to set bot commands");
  }

  // Seed the database with initial data
  await seedDatabase().catch((err) => logger.error({ err }, "Seeding failed"));

  // Launch bot with long polling
  await bot.launch({
    dropPendingUpdates: true,
    allowedUpdates: ["message", "callback_query", "chat_member", "inline_query"],
  });

  logger.info("Bot started successfully (long polling)");
}
