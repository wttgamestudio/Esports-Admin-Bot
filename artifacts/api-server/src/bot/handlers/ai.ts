import { Telegraf } from "telegraf";
import type { BotContext } from "../types.js";
import { getOrCreateUser } from "../services/user.js";
import { getAIResponse } from "../services/ai.js";
import { updateMissionProgress } from "../services/economy.js";

// Trigger phrases that activate the AI assistant
const AI_TRIGGERS = [
  /^!ai\s+/i,
  /^как\s+/i,
  /^что\s+(такое|делает|значит)/i,
  /^помоги/i,
  /^расскажи/i,
  /^объясни/i,
  /^где\s+/i,
  /^зачем\s+/i,
  /^почему\s+/i,
];

export function registerAIHandlers(bot: Telegraf<BotContext>): void {
  // Direct AI command
  bot.command("ai", async (ctx) => {
    if (!ctx.from) return;
    await getOrCreateUser(ctx.from);

    const text = (ctx.message as any).text.slice(4).trim();
    if (!text) {
      await ctx.replyWithHTML(
        `🤖 <b>AI-помощник LYX Esports</b>\n\n` +
        `Я отвечаю на вопросы о боте, турнирах, командах и правилах.\n\n` +
        `<b>Примеры:</b>\n` +
        `• /ai как заработать монеты\n` +
        `• /ai команды бота\n` +
        `• /ai как зарегистрироваться на турнир\n\n` +
        `Или просто напишите !ai вопрос`
      );
    }

    await handleAIQuery(ctx, text);
  });

  // Inline AI triggers in messages
  bot.on("text", async (ctx, next) => {
    if (!ctx.from) return next();
    const text = (ctx.message as any).text as string;

    if (text.startsWith("/")) return next();

    const isAITrigger = AI_TRIGGERS.some((t) => t.test(text));
    if (!isAITrigger) return next();

    // Remove trigger phrase for cleaner processing
    const query = text.replace(/^!ai\s+/i, "").trim();

    await handleAIQuery(ctx, query);
  });
}

async function handleAIQuery(ctx: BotContext, query: string): Promise<void> {
  if (!ctx.from) return;

  const response = getAIResponse(query);

  await ctx.replyWithHTML(
    `🤖 <b>AI-помощник:</b>\n\n${response.text}`,
    ctx.message ? { reply_parameters: { message_id: ctx.message.message_id } } : {}
  );

  await updateMissionProgress(ctx.from.id, "games").catch(() => {}); // small XP for engagement
}
