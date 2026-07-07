import { db, shopItemsTable, achievementsTable, dailyMissionsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { logger } from "../lib/logger.js";

export async function seedDatabase(): Promise<void> {
  logger.info("Seeding database...");
  await seedShopItems();
  await seedAchievements();
  await seedDailyMissions();
  logger.info("Database seeding complete.");
}

async function seedShopItems(): Promise<void> {
  const existing = await db.select().from(shopItemsTable).limit(1);
  if (existing.length > 0) return;

  const items = [
    // Gems
    { name: "10 Gems", description: "Универсальная премиум-валюта", emoji: "💎", type: "gems", priceCoin: 500, sortOrder: 1, metadata: { amount: 10 } },
    { name: "50 Gems", description: "Набор Gems со скидкой", emoji: "💎", type: "gems", priceCoin: 2000, sortOrder: 2, metadata: { amount: 50 } },
    { name: "100 Gems", description: "Большой запас Gems", emoji: "💎", type: "gems", priceCoin: 3500, sortOrder: 3, metadata: { amount: 100 } },

    // Battle Pass
    { name: "Battle Pass", description: "Сезонный Battle Pass: эксклюзивные задания, награды и косметика", emoji: "⭐", type: "battle_pass", priceCoin: 3000, durationDays: 30, sortOrder: 10 },

    // Boosts
    { name: "XP Boost 7d", description: "×2 опыта за все действия на 7 дней", emoji: "⚡", type: "xp_boost", priceCoin: 800, durationDays: 7, sortOrder: 20 },
    { name: "XP Boost 30d", description: "×2 опыта на 30 дней", emoji: "⚡", type: "xp_boost", priceCoin: 2500, durationDays: 30, sortOrder: 21 },
    { name: "Coin Boost 7d", description: "×2 монет за активность на 7 дней", emoji: "🔥", type: "coin_boost", priceCoin: 800, durationDays: 7, sortOrder: 30 },
    { name: "Coin Boost 30d", description: "×2 монет на 30 дней", emoji: "🔥", type: "coin_boost", priceCoin: 2500, durationDays: 30, sortOrder: 31 },

    // VIP
    { name: "VIP 30 дней", description: "VIP статус: особый значок, приоритет в поддержке, эксклюзивные каналы", emoji: "👑", type: "vip", priceCoin: 5000, durationDays: 30, sortOrder: 40 },
    { name: "VIP 90 дней", description: "VIP на 3 месяца — лучшая цена!", emoji: "👑", type: "vip", priceCoin: 12000, durationDays: 90, sortOrder: 41 },

    // Tournament Ticket
    { name: "Турнирный Билет", description: "Бесплатный вход на любой платный турнир", emoji: "🎟️", type: "tournament_ticket", priceCoin: 1500, sortOrder: 50 },

    // Cases
    { name: "Кейс: Обычный", description: "Содержит случайную награду: монеты, XP или бустеры", emoji: "🎁", type: "case", priceCoin: 300, sortOrder: 60 },
    { name: "Кейс: Редкий", description: "Повышенные шансы на редкие предметы", emoji: "🎁", type: "case", priceCoin: 800, sortOrder: 61 },
    { name: "Кейс: Легендарный", description: "Самые ценные награды и эксклюзивные предметы", emoji: "🎁", type: "case", priceCoin: 2000, sortOrder: 62 },

    // Custom Role
    { name: "Уникальная Роль", description: "Эксклюзивный титул в чате — покажи свой стиль!", emoji: "🎨", type: "custom_role", priceCoin: 2500, sortOrder: 70 },

    // Colored Nick
    { name: "Цветной Ник", description: "Выделяйся среди других с уникальным оформлением ника", emoji: "🛡️", type: "colored_nick", priceCoin: 1200, durationDays: 30, sortOrder: 80 },
  ];

  for (const item of items) {
    await db.insert(shopItemsTable).values({
      name: item.name,
      description: item.description,
      emoji: item.emoji,
      type: item.type,
      priceCoin: item.priceCoin,
      durationDays: item.durationDays ?? null,
      isActive: true,
      sortOrder: item.sortOrder,
      metadata: (item as any).metadata ?? null,
    });
  }

  logger.info("Shop items seeded.");
}

async function seedAchievements(): Promise<void> {
  const existing = await db.select().from(achievementsTable).limit(1);
  if (existing.length > 0) return;

  const achievements = [
    // Messages
    { key: "msg_10", name: "Новичок", description: "Отправить 10 сообщений", emoji: "💬", type: "messages", requirement: 10, rewardCoins: 50, rewardXp: 25, sortOrder: 1 },
    { key: "msg_100", name: "Болтун", description: "Отправить 100 сообщений", emoji: "💬", type: "messages", requirement: 100, rewardCoins: 200, rewardXp: 100, sortOrder: 2 },
    { key: "msg_1000", name: "Ветеран чата", description: "Отправить 1000 сообщений", emoji: "🗣️", type: "messages", requirement: 1000, rewardCoins: 1000, rewardXp: 500, rewardGems: 1, sortOrder: 3 },
    { key: "msg_10000", name: "Мастер слова", description: "Отправить 10000 сообщений", emoji: "📢", type: "messages", requirement: 10000, rewardCoins: 5000, rewardXp: 2000, rewardGems: 5, sortOrder: 4 },

    // Coins
    { key: "coins_500", name: "Первые монеты", description: "Накопить 500 L-Coins", emoji: "🪙", type: "coins", requirement: 500, rewardCoins: 0, rewardXp: 50, sortOrder: 10 },
    { key: "coins_1000", name: "Богач", description: "Накопить 1000 L-Coins", emoji: "💰", type: "coins", requirement: 1000, rewardCoins: 0, rewardXp: 150, sortOrder: 11 },
    { key: "coins_10000", name: "Миллионер", description: "Накопить 10000 L-Coins", emoji: "💎", type: "coins", requirement: 10000, rewardCoins: 500, rewardXp: 500, rewardGems: 2, sortOrder: 12 },
    { key: "coins_100000", name: "Магнат", description: "Накопить 100000 L-Coins", emoji: "🏦", type: "coins", requirement: 100000, rewardCoins: 2000, rewardXp: 2000, rewardGems: 10, sortOrder: 13 },

    // Games
    { key: "games_1", name: "Первая игра", description: "Сыграть первую мини-игру", emoji: "🎮", type: "games", requirement: 1, rewardCoins: 25, rewardXp: 25, sortOrder: 20 },
    { key: "games_10", name: "Геймер", description: "Сыграть 10 мини-игр", emoji: "🎮", type: "games", requirement: 10, rewardCoins: 100, rewardXp: 75, sortOrder: 21 },
    { key: "games_50", name: "Любитель игр", description: "Сыграть 50 мини-игр", emoji: "🕹️", type: "games", requirement: 50, rewardCoins: 400, rewardXp: 200, sortOrder: 22 },
    { key: "games_100", name: "Про-геймер", description: "Сыграть 100 мини-игр", emoji: "🏅", type: "games", requirement: 100, rewardCoins: 1000, rewardXp: 500, rewardGems: 1, sortOrder: 23 },
    { key: "games_won_10", name: "Удачливый", description: "Выиграть 10 мини-игр", emoji: "🍀", type: "games", requirement: 10, rewardCoins: 300, rewardXp: 150, sortOrder: 24 },

    // Tournaments
    { key: "tourn_1", name: "Турнирный игрок", description: "Участвовать в 1 турнире", emoji: "🏆", type: "tournaments", requirement: 1, rewardCoins: 100, rewardXp: 50, sortOrder: 30 },
    { key: "tourn_5", name: "Ветеран", description: "Участвовать в 5 турнирах", emoji: "🏆", type: "tournaments", requirement: 5, rewardCoins: 500, rewardXp: 250, sortOrder: 31 },
    { key: "tourn_10", name: "Легенда арены", description: "Участвовать в 10 турнирах", emoji: "🏆", type: "tournaments", requirement: 10, rewardCoins: 1500, rewardXp: 750, rewardGems: 2, sortOrder: 32 },

    // Tournament Wins
    { key: "wins_1", name: "Первая победа", description: "Победить в турнире", emoji: "🥇", type: "wins", requirement: 1, rewardCoins: 500, rewardXp: 300, sortOrder: 40 },
    { key: "wins_5", name: "Чемпион", description: "Победить в 5 турнирах", emoji: "🏅", type: "wins", requirement: 5, rewardCoins: 2000, rewardXp: 1000, rewardGems: 3, sortOrder: 41 },
    { key: "wins_10", name: "Непобедимый", description: "Победить в 10 турнирах", emoji: "👑", type: "wins", requirement: 10, rewardCoins: 5000, rewardXp: 2500, rewardGems: 10, sortOrder: 42 },
    { key: "wins_50", name: "Бог PvP", description: "Победить в 50 турнирах", emoji: "⚡", type: "wins", requirement: 50, rewardCoins: 20000, rewardXp: 10000, rewardGems: 50, sortOrder: 43 },

    // Level
    { key: "level_5", name: "Ученик", description: "Достичь 5 уровня", emoji: "⭐", type: "level", requirement: 5, rewardCoins: 250, rewardXp: 0, sortOrder: 50 },
    { key: "level_10", name: "Опытный", description: "Достичь 10 уровня", emoji: "🌟", type: "level", requirement: 10, rewardCoins: 750, rewardXp: 0, rewardGems: 1, sortOrder: 51 },
    { key: "level_25", name: "Мастер", description: "Достичь 25 уровня", emoji: "💫", type: "level", requirement: 25, rewardCoins: 2500, rewardXp: 0, rewardGems: 5, sortOrder: 52 },
    { key: "level_50", name: "Элита", description: "Достичь 50 уровня", emoji: "🔮", type: "level", requirement: 50, rewardCoins: 10000, rewardXp: 0, rewardGems: 15, sortOrder: 53 },
    { key: "level_100", name: "Легенда", description: "Достичь 100 уровня", emoji: "👑", type: "level", requirement: 100, rewardCoins: 50000, rewardXp: 0, rewardGems: 50, sortOrder: 54 },

    // Streak
    { key: "streak_3", name: "Постоянный", description: "3 дня подряд", emoji: "🔥", type: "streak", requirement: 3, rewardCoins: 100, rewardXp: 50, sortOrder: 60 },
    { key: "streak_7", name: "Недельный воин", description: "7 дней подряд", emoji: "🔥", type: "streak", requirement: 7, rewardCoins: 300, rewardXp: 150, rewardGems: 1, sortOrder: 61 },
    { key: "streak_30", name: "Месячный марафон", description: "30 дней подряд", emoji: "🔥", type: "streak", requirement: 30, rewardCoins: 2000, rewardXp: 1000, rewardGems: 5, sortOrder: 62 },
  ];

  for (const ach of achievements) {
    await db.insert(achievementsTable).values({
      key: ach.key,
      name: ach.name,
      description: ach.description,
      emoji: ach.emoji,
      type: ach.type,
      requirement: ach.requirement,
      rewardCoins: ach.rewardCoins,
      rewardXp: ach.rewardXp,
      rewardGems: (ach as any).rewardGems ?? 0,
      isHidden: false,
      sortOrder: ach.sortOrder,
    });
  }

  logger.info("Achievements seeded.");
}

async function seedDailyMissions(): Promise<void> {
  const existing = await db.select().from(dailyMissionsTable).limit(1);
  if (existing.length > 0) return;

  const missions = [
    { key: "daily_login", name: "Ежедневный вход", description: "Использовать /daily", emoji: "📅", type: "daily_login", requirement: 1, rewardCoins: 30, rewardXp: 15 },
    { key: "send_5_messages", name: "Активный участник", description: "Отправить 5 сообщений", emoji: "💬", type: "messages", requirement: 5, rewardCoins: 50, rewardXp: 25 },
    { key: "send_20_messages", name: "Болтун дня", description: "Отправить 20 сообщений", emoji: "🗣️", type: "messages", requirement: 20, rewardCoins: 150, rewardXp: 75 },
    { key: "play_1_game", name: "Первая игра", description: "Сыграть в 1 мини-игру", emoji: "🎮", type: "games", requirement: 1, rewardCoins: 75, rewardXp: 40 },
    { key: "play_3_games", name: "Игровой день", description: "Сыграть в 3 мини-игры", emoji: "🕹️", type: "games", requirement: 3, rewardCoins: 200, rewardXp: 100 },
    { key: "tournament_join", name: "Турнирный боец", description: "Зарегистрироваться на турнир", emoji: "🏆", type: "tournament", requirement: 1, rewardCoins: 100, rewardXp: 50, rewardGems: 0 },
    { key: "invite_friend", name: "Приведи друга", description: "Пригласить нового игрока", emoji: "👥", type: "invite", requirement: 1, rewardCoins: 200, rewardXp: 100, rewardGems: 1 },
  ];

  for (const mission of missions) {
    await db.insert(dailyMissionsTable).values({
      key: mission.key,
      name: mission.name,
      description: mission.description,
      emoji: mission.emoji,
      type: mission.type,
      requirement: mission.requirement,
      rewardCoins: mission.rewardCoins,
      rewardXp: mission.rewardXp,
      rewardGems: (mission as any).rewardGems ?? 0,
      isActive: true,
    });
  }

  logger.info("Daily missions seeded.");
}
