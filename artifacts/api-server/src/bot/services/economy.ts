import { db, usersTable, economyTransactionsTable, achievementsTable, userAchievementsTable, dailyMissionsTable, userDailyMissionsTable } from "@workspace/db";
import { eq, and, sql } from "drizzle-orm";
import { XP_PER_LEVEL_BASE, LEVEL_XP_MULTIPLIER } from "../constants.js";
import { logAction } from "./logger.js";

export function xpForLevel(level: number): number {
  return Math.floor(XP_PER_LEVEL_BASE * Math.pow(LEVEL_XP_MULTIPLIER, level - 1));
}

export function totalXpForLevel(level: number): number {
  let total = 0;
  for (let i = 1; i < level; i++) total += xpForLevel(i);
  return total;
}

export function levelFromXp(xp: number): number {
  let level = 1;
  let needed = 0;
  while (needed + xpForLevel(level) <= xp) {
    needed += xpForLevel(level);
    level++;
  }
  return level;
}

interface GiveResult {
  newCoins: number;
  newXp: number;
  newLevel: number;
  leveledUp: boolean;
  prevLevel: number;
}

export async function giveCoins(
  userId: number,
  amount: number,
  reason: string,
  type: string = "earn",
  relatedUserId?: number
): Promise<void> {
  await db
    .update(usersTable)
    .set({ coins: sql`${usersTable.coins} + ${amount}`, updatedAt: new Date() })
    .where(eq(usersTable.id, userId));

  await db.insert(economyTransactionsTable).values({
    userId,
    type,
    amount,
    currency: "coins",
    reason,
    relatedUserId: relatedUserId ?? null,
  });
}

export async function spendCoins(userId: number, amount: number, reason: string): Promise<boolean> {
  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, userId)).limit(1);
  if (!user || user.coins < amount) return false;

  await db
    .update(usersTable)
    .set({ coins: sql`${usersTable.coins} - ${amount}`, updatedAt: new Date() })
    .where(eq(usersTable.id, userId));

  await db.insert(economyTransactionsTable).values({
    userId,
    type: "spend",
    amount: -amount,
    currency: "coins",
    reason,
  });

  return true;
}

export async function giveXp(userId: number, amount: number, reason: string): Promise<GiveResult> {
  // Atomic: SELECT FOR UPDATE → compute → UPDATE in a single transaction
  return db.transaction(async (tx) => {
    const [before] = await tx
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, userId))
      .limit(1)
      .for("update");
    if (!before) throw new Error("User not found");

    const newXp = before.xp + amount;
    const newLevel = levelFromXp(newXp);
    const leveledUp = newLevel > before.level;

    // Bonus coins for leveling up
    const levelUpBonus = leveledUp ? newLevel * 25 : 0;
    const newCoins = before.coins + levelUpBonus;

    await tx
      .update(usersTable)
      .set({
        xp: newXp,
        level: newLevel,
        coins: newCoins,
        updatedAt: new Date(),
      })
      .where(eq(usersTable.id, userId));

    await tx.insert(economyTransactionsTable).values({
      userId,
      type: "earn",
      amount,
      currency: "xp",
      reason,
    });

    if (levelUpBonus > 0) {
      await tx.insert(economyTransactionsTable).values({
        userId,
        type: "earn",
        amount: levelUpBonus,
        currency: "coins",
        reason: `Level up bonus (Level ${newLevel})`,
      });
    }

    if (leveledUp) {
      await logAction({
        actorId: userId,
        targetId: userId,
        action: "level_up",
        details: { prevLevel: before.level, newLevel, bonusCoins: levelUpBonus },
      });
    }

    return {
      newCoins,
      newXp,
      newLevel,
      leveledUp,
      prevLevel: before.level,
    };
  });
}

export async function giveGems(userId: number, amount: number, reason: string): Promise<void> {
  await db
    .update(usersTable)
    .set({ gems: sql`${usersTable.gems} + ${amount}`, updatedAt: new Date() })
    .where(eq(usersTable.id, userId));

  await db.insert(economyTransactionsTable).values({
    userId,
    type: "earn",
    amount,
    currency: "gems",
    reason,
  });
}

export async function checkAndAwardAchievements(userId: number, bot?: import("telegraf").Telegraf): Promise<Achievement[]> {
  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, userId)).limit(1);
  if (!user) return [];

  const allAchievements = await db.select().from(achievementsTable);
  const userAchievs = await db
    .select()
    .from(userAchievementsTable)
    .where(eq(userAchievementsTable.userId, userId));
  const unlockedIds = new Set(userAchievs.map((a) => a.achievementId));

  const newlyUnlocked: typeof achievementsTable.$inferSelect[] = [];

  for (const ach of allAchievements) {
    if (unlockedIds.has(ach.id)) continue;

    let progress = 0;
    switch (ach.type) {
      case "messages": progress = user.messageCount; break;
      case "coins": progress = user.coins; break;
      case "wins": progress = user.tournamentWins; break;
      case "tournaments": progress = user.tournamentsPlayed; break;
      case "games": progress = user.gamesWon; break;
      case "level": progress = user.level; break;
      case "streak": progress = user.streak; break;
    }

    if (progress >= ach.requirement) {
      await db.insert(userAchievementsTable).values({
        userId,
        achievementId: ach.id,
      });

      if (ach.rewardCoins > 0) await giveCoins(userId, ach.rewardCoins, `Achievement: ${ach.name}`, "achievement");
      if (ach.rewardXp > 0) await giveXp(userId, ach.rewardXp, `Achievement: ${ach.name}`);
      if (ach.rewardGems > 0) await giveGems(userId, ach.rewardGems, `Achievement: ${ach.name}`);

      newlyUnlocked.push(ach);

      await logAction({
        actorId: userId,
        action: "achievement_unlock",
        details: { achievementId: ach.id, achievementName: ach.name },
      });
    }
  }

  return newlyUnlocked;
}

type Achievement = typeof achievementsTable.$inferSelect;

export async function updateMissionProgress(
  userId: number,
  missionType: string,
  increment: number = 1
): Promise<void> {
  const today = new Date().toISOString().split("T")[0]!;

  const missions = await db
    .select()
    .from(dailyMissionsTable)
    .where(and(eq(dailyMissionsTable.type, missionType), eq(dailyMissionsTable.isActive, true)));

  for (const mission of missions) {
    const [existing] = await db
      .select()
      .from(userDailyMissionsTable)
      .where(
        and(
          eq(userDailyMissionsTable.userId, userId),
          eq(userDailyMissionsTable.missionId, mission.id),
          eq(userDailyMissionsTable.date, today)
        )
      )
      .limit(1);

    if (existing?.isCompleted) continue;

    const newProgress = (existing?.progress ?? 0) + increment;
    const isNowComplete = newProgress >= mission.requirement;

    if (existing) {
      await db
        .update(userDailyMissionsTable)
        .set({
          progress: newProgress,
          isCompleted: isNowComplete,
          completedAt: isNowComplete ? new Date() : null,
        })
        .where(eq(userDailyMissionsTable.id, existing.id));
    } else {
      await db.insert(userDailyMissionsTable).values({
        userId,
        missionId: mission.id,
        date: today,
        progress: newProgress,
        isCompleted: isNowComplete,
        completedAt: isNowComplete ? new Date() : null,
      });
    }

    if (isNowComplete && !existing?.isCompleted) {
      if (mission.rewardCoins > 0) await giveCoins(userId, mission.rewardCoins, `Mission: ${mission.name}`, "mission");
      if (mission.rewardXp > 0) await giveXp(userId, mission.rewardXp, `Mission: ${mission.name}`);
      if (mission.rewardGems > 0) await giveGems(userId, mission.rewardGems, `Mission: ${mission.name}`);
    }
  }
}
