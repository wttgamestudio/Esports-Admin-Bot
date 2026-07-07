import { Telegraf, Markup } from "telegraf";
import type { BotContext } from "../types.js";
import { getOrCreateUser } from "../services/user.js";
import { giveCoins, giveXp, updateMissionProgress, checkAndAwardAchievements } from "../services/economy.js";
import { db, usersTable } from "@workspace/db";
import { eq, sql } from "drizzle-orm";

const cooldowns = new Map<string, number | string>();

function checkCooldown(userId: number, game: string, seconds: number = 30): boolean {
  const key = `${userId}:${game}`;
  const last = Number(cooldowns.get(key) ?? 0);
  const now = Date.now();
  if (now - last < seconds * 1000) return false;
  cooldowns.set(key, now);
  return true;
}

function getCooldownRemaining(userId: number, game: string, seconds: number = 30): number {
  const key = `${userId}:${game}`;
  const last = Number(cooldowns.get(key) ?? 0);
  return Math.max(0, Math.ceil(seconds - (Date.now() - last) / 1000));
}

async function recordGame(userId: number, won: boolean): Promise<void> {
  await db.update(usersTable).set({
    gamesPlayed: sql`${usersTable.gamesPlayed} + 1`,
    gamesWon: won ? sql`${usersTable.gamesWon} + 1` : usersTable.gamesWon,
    updatedAt: new Date(),
  }).where(eq(usersTable.id, userId));
}

export function registerGameHandlers(bot: Telegraf<BotContext>): void {
  // /dice [bet]
  bot.command("dice", async (ctx) => {
    if (!ctx.from) return;
    const user = await getOrCreateUser(ctx.from);

    if (!checkCooldown(ctx.from.id, "dice")) {
      const rem = getCooldownRemaining(ctx.from.id, "dice");
      await ctx.reply(`⏳ Кулдаун: ${rem}с`); return;
    }

    const args = (ctx.message as any).text.split(" ");
    const bet = Math.min(Math.max(parseInt(args[1] ?? "10"), 10), 500);

    if (user.coins < bet) {
      await ctx.reply(`❌ Недостаточно монет. Ставка: ${bet}🪙, у вас: ${user.coins}🪙`); return;
    }

    const playerRoll = Math.floor(Math.random() * 6) + 1;
    const botRoll = Math.floor(Math.random() * 6) + 1;

    const won = playerRoll > botRoll;
    const draw = playerRoll === botRoll;

    await recordGame(ctx.from.id, won);

    if (won) {
      await giveCoins(ctx.from.id, bet, "Победа в dice", "game_win");
      await giveXp(ctx.from.id, 25, "Победа в dice");
    } else if (!draw) {
      await db.update(usersTable).set({ coins: sql`${usersTable.coins} - ${bet}`, updatedAt: new Date() }).where(eq(usersTable.id, ctx.from.id));
    }

    await updateMissionProgress(ctx.from.id, "games");
    await checkAndAwardAchievements(ctx.from.id);

    const result = won
      ? `🎉 Победа! +${bet}🪙`
      : draw
      ? `🤝 Ничья! Ставка возвращена.`
      : `😔 Проигрыш! -${bet}🪙`;

    await ctx.replyWithHTML(
      `🎲 <b>Кубики!</b>\n\n` +
      `🎮 Вы: <b>${playerRoll}</b>\n` +
      `🤖 Бот: <b>${botRoll}</b>\n\n` +
      result
    );
  });

  // /coinflip [heads/tails] [bet]
  bot.command("coinflip", async (ctx) => {
    if (!ctx.from) return;
    const user = await getOrCreateUser(ctx.from);

    if (!checkCooldown(ctx.from.id, "coinflip")) {
      await ctx.reply(`⏳ Кулдаун: ${getCooldownRemaining(ctx.from.id, "coinflip")}с`); return;
    }

    const args = (ctx.message as any).text.split(" ").slice(1);
    const choice = args[0]?.toLowerCase();
    const bet = Math.min(Math.max(parseInt(args[1] ?? args[0] ?? "10"), 10), 500);

    const isHeads = choice === "heads" || choice === "орёл" || choice === "орел" || Math.random() < 0.5;
    const result = Math.random() < 0.5 ? "heads" : "tails";
    const resultRu = result === "heads" ? "🦅 Орёл" : "💿 Решка";
    const won = (isHeads && result === "heads") || (!isHeads && result === "tails");

    if (user.coins < bet) { await ctx.reply(`❌ Недостаточно монет.`); return; }

    await recordGame(ctx.from.id, won);

    if (won) {
      await giveCoins(ctx.from.id, bet, "Победа в coinflip", "game_win");
      await giveXp(ctx.from.id, 15, "Победа в coinflip");
    } else {
      await db.update(usersTable).set({ coins: sql`${usersTable.coins} - ${bet}`, updatedAt: new Date() }).where(eq(usersTable.id, ctx.from.id));
    }

    await updateMissionProgress(ctx.from.id, "games");
    await checkAndAwardAchievements(ctx.from.id);

    await ctx.replyWithHTML(
      `🪙 <b>Орёл или Решка!</b>\n\n` +
      `Выпало: <b>${resultRu}</b>\n\n` +
      (won ? `🎉 Победа! +${bet}🪙` : `😔 Проигрыш! -${bet}🪙`)
    );
  });

  // /rps
  bot.command("rps", async (ctx) => {
    if (!ctx.from) return;
    await getOrCreateUser(ctx.from);

    if (!checkCooldown(ctx.from.id, "rps")) {
      await ctx.reply(`⏳ Кулдаун: ${getCooldownRemaining(ctx.from.id, "rps")}с`); return;
    }

    await ctx.reply(
      "✂️ <b>Камень-ножницы-бумага!</b>\nВыбери свой ход:",
      {
        parse_mode: "HTML",
        reply_markup: Markup.inlineKeyboard([
          [
            { text: "🪨 Камень", callback_data: `rps_rock_${ctx.from.id}` },
            { text: "📄 Бумага", callback_data: `rps_paper_${ctx.from.id}` },
            { text: "✂️ Ножницы", callback_data: `rps_scissors_${ctx.from.id}` },
          ],
        ]).reply_markup,
      }
    );
  });

  bot.action(/rps_(rock|paper|scissors)_(\d+)/, async (ctx) => {
    if (!ctx.from) return;
    const match = ctx.match;
    const playerChoice = match[1] as "rock" | "paper" | "scissors";
    const playerId = parseInt(match[2]!);
    if (ctx.from.id !== playerId) { await ctx.answerCbQuery("Это не ваша игра!"); return; }

    const choices: Array<"rock" | "paper" | "scissors"> = ["rock", "paper", "scissors"];
    const botChoice = choices[Math.floor(Math.random() * 3)]!;

    const names = { rock: "🪨 Камень", paper: "📄 Бумага", scissors: "✂️ Ножницы" };

    let result: "win" | "lose" | "draw";
    if (playerChoice === botChoice) result = "draw";
    else if (
      (playerChoice === "rock" && botChoice === "scissors") ||
      (playerChoice === "paper" && botChoice === "rock") ||
      (playerChoice === "scissors" && botChoice === "paper")
    ) result = "win";
    else result = "lose";

    await recordGame(ctx.from.id, result === "win");

    if (result === "win") {
      await giveCoins(ctx.from.id, 30, "Победа в RPS", "game_win");
      await giveXp(ctx.from.id, 20, "Победа в RPS");
    }

    await updateMissionProgress(ctx.from.id, "games");
    await checkAndAwardAchievements(ctx.from.id);

    const resultText = result === "win" ? "🎉 Вы победили! +30🪙" : result === "draw" ? "🤝 Ничья!" : "😔 Вы проиграли!";

    await ctx.editMessageText(
      `✂️ <b>Камень-ножницы-бумага!</b>\n\n🎮 Вы: ${names[playerChoice]}\n🤖 Бот: ${names[botChoice]}\n\n${resultText}`,
      { parse_mode: "HTML" }
    );
    await ctx.answerCbQuery();
  });

  // /slots [bet]
  bot.command("slots", async (ctx) => {
    if (!ctx.from) return;
    const user = await getOrCreateUser(ctx.from);

    if (!checkCooldown(ctx.from.id, "slots")) {
      await ctx.reply(`⏳ Кулдаун: ${getCooldownRemaining(ctx.from.id, "slots")}с`); return;
    }

    const args = (ctx.message as any).text.split(" ");
    const bet = Math.min(Math.max(parseInt(args[1] ?? "20"), 20), 200);

    if (user.coins < bet) { await ctx.reply(`❌ Недостаточно монет. Нужно ${bet}🪙`); return; }

    const symbols = ["🍒", "🍋", "🍊", "🍇", "⭐", "💎", "7️⃣"];
    const roll = [
      symbols[Math.floor(Math.random() * symbols.length)]!,
      symbols[Math.floor(Math.random() * symbols.length)]!,
      symbols[Math.floor(Math.random() * symbols.length)]!,
    ];

    let multiplier = 0;
    let resultText = "😔 Проигрыш!";

    if (roll[0] === roll[1] && roll[1] === roll[2]) {
      if (roll[0] === "💎") { multiplier = 10; resultText = "💎 ДЖЕКПОТ! ×10!"; }
      else if (roll[0] === "7️⃣") { multiplier = 7; resultText = "7️⃣ СЕМЁРКИ! ×7!"; }
      else if (roll[0] === "⭐") { multiplier = 5; resultText = "⭐ ТРИ ЗВЕЗДЫ! ×5!"; }
      else { multiplier = 3; resultText = `🎰 ТРИ В РЯД! ×3!`; }
    } else if (roll[0] === roll[1] || roll[1] === roll[2] || roll[0] === roll[2]) {
      multiplier = 1.5;
      resultText = "🎯 Два одинаковых! ×1.5!";
    }

    await recordGame(ctx.from.id, multiplier > 0);

    if (multiplier > 0) {
      const winnings = Math.floor(bet * multiplier);
      await giveCoins(ctx.from.id, winnings - bet, `Выигрыш в слотах ×${multiplier}`, "game_win");
      await giveXp(ctx.from.id, 30, "Выигрыш в слотах");
      resultText += `\n+${winnings - bet}🪙`;
    } else {
      await db.update(usersTable).set({ coins: sql`${usersTable.coins} - ${bet}`, updatedAt: new Date() }).where(eq(usersTable.id, ctx.from.id));
      resultText += `\n-${bet}🪙`;
    }

    await updateMissionProgress(ctx.from.id, "games");
    await checkAndAwardAchievements(ctx.from.id);

    await ctx.replyWithHTML(
      `🎰 <b>Слоты!</b>\n\n` +
      `[ ${roll[0]} | ${roll[1]} | ${roll[2]} ]\n\n` +
      resultText
    );
  });

  // /wheel [bet]
  bot.command("wheel", async (ctx) => {
    if (!ctx.from) return;
    const user = await getOrCreateUser(ctx.from);

    if (!checkCooldown(ctx.from.id, "wheel")) {
      await ctx.reply(`⏳ Кулдаун: ${getCooldownRemaining(ctx.from.id, "wheel")}с`); return;
    }

    const args = (ctx.message as any).text.split(" ");
    const bet = Math.min(Math.max(parseInt(args[1] ?? "50"), 50), 500);

    if (user.coins < bet) { await ctx.reply(`❌ Недостаточно монет.`); return; }

    const segments = [
      { label: "💀 Пусто", mult: 0 },
      { label: "💀 Пусто", mult: 0 },
      { label: "🎯 ×1.5", mult: 1.5 },
      { label: "🎯 ×1.5", mult: 1.5 },
      { label: "⭐ ×2", mult: 2 },
      { label: "⭐ ×2", mult: 2 },
      { label: "🔥 ×3", mult: 3 },
      { label: "💎 ×5", mult: 5 },
    ];

    const seg = segments[Math.floor(Math.random() * segments.length)]!;
    await recordGame(ctx.from.id, seg.mult > 0);

    if (seg.mult > 0) {
      const win = Math.floor(bet * seg.mult) - bet;
      await giveCoins(ctx.from.id, win, `Колесо ×${seg.mult}`, "game_win");
      await giveXp(ctx.from.id, 20, "Колесо фортуны");
    } else {
      await db.update(usersTable).set({ coins: sql`${usersTable.coins} - ${bet}`, updatedAt: new Date() }).where(eq(usersTable.id, ctx.from.id));
    }

    await updateMissionProgress(ctx.from.id, "games");
    await checkAndAwardAchievements(ctx.from.id);

    await ctx.replyWithHTML(
      `🎡 <b>Колесо фортуны!</b>\n\n🎯 Выпало: <b>${seg.label}</b>\n\n` +
      (seg.mult > 0
        ? `🎉 Выигрыш! +${Math.floor(bet * seg.mult) - bet}🪙`
        : `😔 Ничего не выпало! -${bet}🪙`)
    );
  });

  // /guess
  bot.command("guess", async (ctx) => {
    if (!ctx.from) return;

    if (!checkCooldown(ctx.from.id, "guess", 60)) {
      await ctx.reply(`⏳ Кулдаун: ${getCooldownRemaining(ctx.from.id, "guess", 60)}с`); return;
    }

    const number = Math.floor(Math.random() * 100) + 1;
    // Store in cooldowns map as a simple cheat — in prod use sessions
    cooldowns.set(`guess_${ctx.from.id}`, number);
    cooldowns.set(`guess_attempts_${ctx.from.id}`, 7);

    await ctx.replyWithHTML(
      `🔮 <b>Угадай число!</b>\n\n` +
      `Я загадал число от 1 до 100.\n` +
      `У тебя <b>7 попыток</b>.\n` +
      `Напиши число в чат!`
    );
  });

  // /quiz
  const quizQuestions = [
    { q: "Сколько игроков в команде CS2?", a: "5", hint: "5 vs 5" },
    { q: "Какой год основания Valve?", a: "1996", hint: "середина 90-х" },
    { q: "Сколько карт в стандартном пуле CS2?", a: "7", hint: "активная дюжина" },
    { q: "В какой игре есть герои Pudge и Invoker?", a: "dota 2", hint: "MOBA от Valve" },
    { q: "Как называется основная лига Valorant?", a: "vct", hint: "Valorant Champions Tour" },
    { q: "Сколько раундов в матче CS2?", a: "30", hint: "MR15" },
    { q: "В каком году вышел Fortnite?", a: "2017", hint: "Battle Royale бум" },
    { q: "Какой герой League of Legends называется 'Телепортом'?", a: "shen", hint: "ниндзя" },
    { q: "Сколько игроков в команде Valorant?", a: "5", hint: "5 vs 5" },
    { q: "Как называется турнир по CS — главное событие года?", a: "major", hint: "Valve Major" },
  ];

  bot.command("quiz", async (ctx) => {
    if (!ctx.from) return;

    if (!checkCooldown(ctx.from.id, "quiz", 45)) {
      await ctx.reply(`⏳ Кулдаун: ${getCooldownRemaining(ctx.from.id, "quiz", 45)}с`); return;
    }

    const q = quizQuestions[Math.floor(Math.random() * quizQuestions.length)]!;
    cooldowns.set(`quiz_answer_${ctx.from.id}`, q.a.toLowerCase());
    cooldowns.set(`quiz_hint_${ctx.from.id}`, q.hint);

    await ctx.replyWithHTML(
      `❓ <b>Викторина!</b>\n\n` +
      `${q.q}\n\n` +
      `💡 Подсказка: ${q.hint}\n` +
      `🏆 Награда: 75🪙 + 30⭐ XP\n\n` +
      `Напишите ответ в чат!`
    );
  });

  // /math
  bot.command("math", async (ctx) => {
    if (!ctx.from) return;

    if (!checkCooldown(ctx.from.id, "math", 30)) {
      await ctx.reply(`⏳ Кулдаун: ${getCooldownRemaining(ctx.from.id, "math", 30)}с`); return;
    }

    const a = Math.floor(Math.random() * 50) + 1;
    const b = Math.floor(Math.random() * 50) + 1;
    const ops = ["+", "-", "*"];
    const op = ops[Math.floor(Math.random() * (Math.random() < 0.5 ? 2 : 3))]!;

    let answer: number;
    let display: string;
    switch (op) {
      case "+": answer = a + b; display = `${a} + ${b}`; break;
      case "-": answer = Math.max(a, b) - Math.min(a, b); display = `${Math.max(a, b)} - ${Math.min(a, b)}`; break;
      default: answer = a * b; display = `${a} × ${b}`; break;
    }

    cooldowns.set(`math_answer_${ctx.from.id}`, answer.toString());

    await ctx.replyWithHTML(
      `🔢 <b>Математика!</b>\n\n` +
      `Сколько будет: <b>${display} = ?</b>\n\n` +
      `🏆 Награда: 50🪙 + 20⭐ XP\n` +
      `⏱️ 30 секунд!`
    );

    // Auto-expire
    setTimeout(() => cooldowns.delete(`math_answer_${ctx.from!.id}`), 30000);
  });

  // /treasure
  bot.command("treasure", async (ctx) => {
    if (!ctx.from) return;
    await getOrCreateUser(ctx.from);

    if (!checkCooldown(ctx.from.id, "treasure", 120)) {
      await ctx.reply(`⏳ Кулдаун: ${getCooldownRemaining(ctx.from.id, "treasure", 120)}с`); return;
    }

    await ctx.replyWithHTML(
      `💎 <b>Охота за сокровищем!</b>\n\nВыбери сундук:`,
      {
        reply_markup: Markup.inlineKeyboard([
          [
            { text: "📦 Сундук 1", callback_data: `treasure_1_${ctx.from.id}` },
            { text: "📦 Сундук 2", callback_data: `treasure_2_${ctx.from.id}` },
            { text: "📦 Сундук 3", callback_data: `treasure_3_${ctx.from.id}` },
          ],
        ]).reply_markup,
      }
    );
  });

  bot.action(/treasure_(\d+)_(\d+)/, async (ctx) => {
    if (!ctx.from) return;
    const playerId = parseInt(ctx.match[2]!);
    if (ctx.from.id !== playerId) { await ctx.answerCbQuery("Это не ваша игра!"); return; }

    const prizes = [0, 0, 25, 50, 100, 150, 200, 300];
    const prize = prizes[Math.floor(Math.random() * prizes.length)]!;

    await recordGame(ctx.from.id, prize > 0);

    if (prize > 0) {
      await giveCoins(ctx.from.id, prize, "Клад найден!", "game_win");
      await giveXp(ctx.from.id, prize / 5, "Клад найден!");
    }

    await updateMissionProgress(ctx.from.id, "games");

    await ctx.editMessageText(
      prize > 0
        ? `💎 <b>Сокровище найдено!</b>\n\nВ сундуке: +${prize}🪙`
        : `📦 <b>Пусто!</b>\n\nВ сундуке ничего не оказалось.`,
      { parse_mode: "HTML" }
    );
    await ctx.answerCbQuery();
  });

  // /maze
  bot.command("maze", async (ctx) => {
    if (!ctx.from) return;

    if (!checkCooldown(ctx.from.id, "maze", 60)) {
      await ctx.reply(`⏳ Кулдаун: ${getCooldownRemaining(ctx.from.id, "maze", 60)}с`); return;
    }

    // Simple text-based maze choice game
    const paths = ["🌲 Налево", "🏔️ Направо", "🌊 Прямо"];
    const correct = Math.floor(Math.random() * 3);
    cooldowns.set(`maze_correct_${ctx.from.id}`, correct.toString());

    await ctx.replyWithHTML(
      `🌀 <b>Лабиринт!</b>\n\nВы стоите на развилке. Где-то здесь выход!\nКуда пойдёте?`,
      {
        reply_markup: Markup.inlineKeyboard([
          paths.map((p, i) => ({ text: p, callback_data: `maze_${i}_${ctx.from!.id}` })),
        ]).reply_markup,
      }
    );
  });

  bot.action(/maze_(\d+)_(\d+)/, async (ctx) => {
    if (!ctx.from) return;
    const playerId = parseInt(ctx.match[2]!);
    if (ctx.from.id !== playerId) { await ctx.answerCbQuery("Это не ваша игра!"); return; }

    const choice = parseInt(ctx.match[1]!);
    const correct = parseInt(String(cooldowns.get(`maze_correct_${ctx.from.id}`) ?? "0"));

    const won = choice === correct;
    await recordGame(ctx.from.id, won);

    if (won) {
      await giveCoins(ctx.from.id, 80, "Лабиринт пройден!", "game_win");
      await giveXp(ctx.from.id, 35, "Лабиринт пройден!");
    }

    await updateMissionProgress(ctx.from.id, "games");

    await ctx.editMessageText(
      won
        ? `🎉 <b>Выход найден!</b>\n\nВы успешно вышли из лабиринта!\n+80🪙 +35⭐`
        : `💥 <b>Тупик!</b>\n\nВы зашли в тупик. Попробуйте ещё раз!`,
      { parse_mode: "HTML" }
    );
    await ctx.answerCbQuery();
  });

  // Handle game text answers (quiz, math, guess)
  bot.on("text", async (ctx, next) => {
    if (!ctx.from) return next();
    const text = ctx.message.text.trim().toLowerCase();
    if (text.startsWith("/")) return next();

    const userId = ctx.from.id;

    // Check quiz answer
    const quizAnswer = cooldowns.get(`quiz_answer_${userId}`) as string | undefined;
    if (quizAnswer && text === quizAnswer) {
      cooldowns.delete(`quiz_answer_${userId}`);
      cooldowns.delete(`quiz_hint_${userId}`);
      await giveCoins(userId, 75, "Правильный ответ в викторине", "game_win");
      await giveXp(userId, 30, "Правильный ответ в викторине");
      await recordGame(userId, true);
      await updateMissionProgress(userId, "games");
      await ctx.replyWithHTML(`✅ <b>Правильно!</b> +75🪙 +30⭐`);
      return;
    }

    // Check math answer
    const mathAnswer = cooldowns.get(`math_answer_${userId}`) as string | undefined;
    if (mathAnswer && text === mathAnswer) {
      cooldowns.delete(`math_answer_${userId}`);
      await giveCoins(userId, 50, "Правильный ответ в математике", "game_win");
      await giveXp(userId, 20, "Правильный ответ в математике");
      await recordGame(userId, true);
      await updateMissionProgress(userId, "games");
      await ctx.replyWithHTML(`✅ <b>Правильно!</b> +50🪙 +20⭐`);
      return;
    }

    // Check guess answer
    const guessNumber = cooldowns.get(`guess_${userId}`) as number | undefined;
    const guessAttemptsRaw = cooldowns.get(`guess_attempts_${userId}`) as number | undefined;
    if (guessNumber !== undefined) {
      const guess = parseInt(text);
      if (!isNaN(guess)) {
        const attempts = (guessAttemptsRaw ?? 7) - 1;
        if (guess === guessNumber) {
          cooldowns.delete(`guess_${userId}`);
          cooldowns.delete(`guess_attempts_${userId}`);
          const bonus = attempts * 15;
          await giveCoins(userId, 50 + bonus, "Угадал число!", "game_win");
          await giveXp(userId, 40, "Угадал число!");
          await recordGame(userId, true);
          await updateMissionProgress(userId, "games");
          await ctx.replyWithHTML(`🎯 <b>Угадал! Число было ${guessNumber}!</b>\n+${50 + bonus}🪙 +40⭐`);
          return;
        }

        if (attempts <= 0) {
          cooldowns.delete(`guess_${userId}`);
          cooldowns.delete(`guess_attempts_${userId}`);
          await recordGame(userId, false);
          await ctx.replyWithHTML(`😔 Попытки закончились! Число было <b>${guessNumber}</b>`);
          return;
        }

        cooldowns.set(`guess_attempts_${userId}`, attempts);
        const hint = guess < guessNumber ? "⬆️ Больше!" : "⬇️ Меньше!";
        await ctx.reply(`${hint} Осталось попыток: ${attempts}`);
        return;
      }
    }

    return next();
  });
}
