import { db, shopItemsTable, inventoryItemsTable, usersTable } from "@workspace/db";
import { caseOpeningsTable } from "@workspace/db";
import { eq, and, desc, gte, sql } from "drizzle-orm";
import { giveCoins, giveXp, giveGems } from "./economy.js";
import { logAction } from "./logger.js";

// ─── Loot tables ────────────────────────────────────────────────────────────

export type Rarity = "common" | "uncommon" | "rare" | "epic" | "legendary";

export type LootEntry = {
  weight: number;
  rarity: Rarity;
  type: "coins" | "xp" | "xp_boost" | "coin_boost" | "gems" | "vip" | "battle_pass";
  minAmount?: number;
  maxAmount?: number;
  amount?: number;
  durationDays?: number;
  label: string;
  emoji: string;
};

export const RARITY_DISPLAY: Record<Rarity, { color: string; name: string }> = {
  common:    { color: "⚪", name: "Обычный" },
  uncommon:  { color: "🟢", name: "Необычный" },
  rare:      { color: "🔵", name: "Редкий" },
  epic:      { color: "🟣", name: "Эпический" },
  legendary: { color: "🟡", name: "Легендарный" },
};

export const CASE_LOOT: Record<"common" | "rare" | "legendary", LootEntry[]> = {
  common: [
    { weight: 40, rarity: "common",    type: "coins",      minAmount: 100, maxAmount: 250, label: "100–250 монет",      emoji: "💰" },
    { weight: 25, rarity: "common",    type: "xp",         amount: 75,                     label: "75 XP",              emoji: "⚡" },
    { weight: 18, rarity: "uncommon",  type: "coins",      minAmount: 251, maxAmount: 500, label: "251–500 монет",      emoji: "💰" },
    { weight: 10, rarity: "rare",      type: "xp_boost",   durationDays: 1,               label: "XP Буст на 1 день",  emoji: "⚡" },
    { weight: 5,  rarity: "epic",      type: "coin_boost", durationDays: 1,               label: "Coin Буст на 1 день",emoji: "🔥" },
    { weight: 2,  rarity: "legendary", type: "gems",       amount: 10,                     label: "10 Gems",            emoji: "💎" },
  ],
  rare: [
    { weight: 30, rarity: "common",    type: "coins",      minAmount: 300, maxAmount: 700,  label: "300–700 монет",      emoji: "💰" },
    { weight: 25, rarity: "uncommon",  type: "xp",         amount: 200,                    label: "200 XP",             emoji: "⚡" },
    { weight: 20, rarity: "rare",      type: "xp_boost",   durationDays: 3,               label: "XP Буст на 3 дня",   emoji: "⚡" },
    { weight: 13, rarity: "rare",      type: "coin_boost", durationDays: 3,               label: "Coin Буст на 3 дня", emoji: "🔥" },
    { weight: 8,  rarity: "epic",      type: "gems",       amount: 25,                     label: "25 Gems",            emoji: "💎" },
    { weight: 4,  rarity: "legendary", type: "vip",        durationDays: 7,               label: "VIP на 7 дней",      emoji: "👑" },
  ],
  legendary: [
    { weight: 20, rarity: "uncommon",  type: "coins",      minAmount: 500, maxAmount: 1500, label: "500–1500 монет",     emoji: "💰" },
    { weight: 15, rarity: "uncommon",  type: "xp",         amount: 500,                    label: "500 XP",             emoji: "⚡" },
    { weight: 20, rarity: "rare",      type: "xp_boost",   durationDays: 7,               label: "XP Буст на 7 дней",  emoji: "⚡" },
    { weight: 15, rarity: "rare",      type: "coin_boost", durationDays: 7,               label: "Coin Буст на 7 дней",emoji: "🔥" },
    { weight: 15, rarity: "epic",      type: "gems",       amount: 50,                     label: "50 Gems",            emoji: "💎" },
    { weight: 10, rarity: "epic",      type: "vip",        durationDays: 30,              label: "VIP на 30 дней",     emoji: "👑" },
    { weight: 5,  rarity: "legendary", type: "battle_pass",                                label: "Battle Pass",        emoji: "⭐" },
  ],
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

export function getCaseType(name: string): "common" | "rare" | "legendary" | null {
  if (name.includes("Обычный") || name.includes("common")) return "common";
  if (name.includes("Редкий")  || name.includes("rare"))   return "rare";
  if (name.includes("Легендарный") || name.includes("legendary")) return "legendary";
  return null;
}

export function rollLoot(caseType: "common" | "rare" | "legendary"): LootEntry {
  const table = CASE_LOOT[caseType];
  const total = table.reduce((s, e) => s + e.weight, 0);
  let rand = Math.random() * total;
  for (const entry of table) {
    rand -= entry.weight;
    if (rand <= 0) return entry;
  }
  return table[table.length - 1]!;
}

function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

async function applyReward(userId: number, entry: LootEntry): Promise<number> {
  switch (entry.type) {
    case "coins": {
      const amount = entry.amount ?? randomInt(entry.minAmount!, entry.maxAmount!);
      await giveCoins(userId, amount, "Открытие кейса", "earn");
      return amount;
    }
    case "xp": {
      const amount = entry.amount ?? 0;
      await giveXp(userId, amount);
      return amount;
    }
    case "gems": {
      const amount = entry.amount ?? 0;
      await giveGems(userId, amount);
      return amount;
    }
    case "xp_boost": {
      const until = new Date(Date.now() + (entry.durationDays ?? 1) * 86400000);
      await db.update(usersTable).set({ xpBoostUntil: until }).where(eq(usersTable.id, userId));
      return entry.durationDays ?? 1;
    }
    case "coin_boost": {
      const until = new Date(Date.now() + (entry.durationDays ?? 1) * 86400000);
      await db.update(usersTable).set({ coinBoostUntil: until }).where(eq(usersTable.id, userId));
      return entry.durationDays ?? 1;
    }
    case "vip": {
      const until = new Date(Date.now() + (entry.durationDays ?? 7) * 86400000);
      await db.update(usersTable).set({ vipUntil: until }).where(eq(usersTable.id, userId));
      return entry.durationDays ?? 7;
    }
    case "battle_pass": {
      await db.update(usersTable).set({ battlePass: true }).where(eq(usersTable.id, userId));
      return 1;
    }
  }
}

// ─── Core opening logic ───────────────────────────────────────────────────────

export type OpenResult = {
  success: boolean;
  reason?: string;
  entry?: LootEntry;
  amount?: number;
  caseName?: string;
  caseType?: "common" | "rare" | "legendary";
};

/** Open a case from the user's inventory by inv item ID.
 *  Atomically consumes the inventory row first (UPDATE … WHERE isActive=true
 *  RETURNING) to prevent double-opening under concurrent requests. */
export async function openCase(userId: number, invItemId: number): Promise<OpenResult> {
  // 1. Atomic consume — only one concurrent caller will get rows back
  const consumed = await db
    .update(inventoryItemsTable)
    .set({ isActive: false })
    .where(and(
      eq(inventoryItemsTable.id, invItemId),
      eq(inventoryItemsTable.userId, userId),
      eq(inventoryItemsTable.isActive, true),
    ))
    .returning();

  if (!consumed.length) return { success: false, reason: "Кейс не найден или уже был открыт." };

  // 2. Fetch item metadata
  const [item] = await db
    .select()
    .from(shopItemsTable)
    .where(eq(shopItemsTable.id, consumed[0]!.itemId))
    .limit(1);

  if (!item || item.type !== "case") return { success: false, reason: "Этот предмет не является кейсом." };

  const caseType = getCaseType(item.name);
  if (!caseType) return { success: false, reason: "Неизвестный тип кейса." };

  // 3. Roll & apply reward
  const entry = rollLoot(caseType);
  const amount = await applyReward(userId, entry);

  // 4. Record opening
  await db.insert(caseOpeningsTable).values({
    userId,
    caseName: item.name,
    caseType,
    isFree: 0,
    rewardType: entry.type,
    rewardAmount: amount ?? 0,
    rewardLabel: entry.label,
    rarity: entry.rarity,
  });

  await logAction({ actorId: userId, action: "case_open", details: { caseType, reward: entry.label, rarity: entry.rarity } });

  return { success: true, entry, amount, caseName: item.name, caseType };
}

/** Open multiple cases at once (by inv IDs). Max 10. */
export async function openMultipleCases(userId: number, invItemIds: number[]): Promise<OpenResult[]> {
  const results: OpenResult[] = [];
  for (const id of invItemIds.slice(0, 10)) {
    results.push(await openCase(userId, id));
  }
  return results;
}

/** Claim & immediately open a free daily case (common tier).
 *  Opens inline — no intermediate inventory item — so isFree=1 is written
 *  to caseOpeningsTable at claim time, making the daily gate reliable. */
export async function claimFreeCase(userId: number): Promise<{ success: boolean; reason?: string; result?: OpenResult }> {
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  const [existing] = await db
    .select()
    .from(caseOpeningsTable)
    .where(and(
      eq(caseOpeningsTable.userId, userId),
      eq(caseOpeningsTable.isFree, 1),
      gte(caseOpeningsTable.createdAt, todayStart),
    ))
    .limit(1);

  if (existing) {
    const tomorrow = new Date(todayStart.getTime() + 86400000);
    const hoursLeft = Math.ceil((tomorrow.getTime() - Date.now()) / 3600000);
    return { success: false, reason: `Уже забирали сегодня. Следующий кейс через ~${hoursLeft}ч.` };
  }

  const caseName = "Кейс: Обычный (бесплатный)";
  const entry = rollLoot("common");
  const amount = await applyReward(userId, entry);

  // Write the opening record with isFree=1 — this is what gates the next claim
  await db.insert(caseOpeningsTable).values({
    userId,
    caseName,
    caseType: "common",
    isFree: 1,
    rewardType: entry.type,
    rewardAmount: amount ?? 0,
    rewardLabel: entry.label,
    rarity: entry.rarity,
  });

  await logAction({ actorId: userId, action: "free_case", details: { reward: entry.label, rarity: entry.rarity } });

  return { success: true, result: { success: true, entry, amount, caseName, caseType: "common" } };
}

/** Craft: 3x common → rare, or 3x rare → legendary */
export async function craftCase(userId: number, invItemIds: number[]): Promise<{ success: boolean; reason?: string; resultInvId?: number; resultName?: string }> {
  if (invItemIds.length !== 3) return { success: false, reason: "Нужно ровно 3 кейса для крафта." };

  // Verify all items belong to user, are active cases
  const rows = await db
    .select({ inv: inventoryItemsTable, item: shopItemsTable })
    .from(inventoryItemsTable)
    .innerJoin(shopItemsTable, eq(inventoryItemsTable.itemId, shopItemsTable.id))
    .where(eq(inventoryItemsTable.userId, userId));

  const owned = rows.filter(r => invItemIds.includes(r.inv.id) && r.inv.isActive && r.item.type === "case");
  if (owned.length !== 3) return { success: false, reason: "Не все кейсы найдены в инвентаре." };

  const types = owned.map(r => getCaseType(r.item.name));
  if (types.some(t => t !== types[0])) return { success: false, reason: "Все 3 кейса должны быть одного типа." };

  const inputType = types[0]!;
  const upgradeMap: Record<string, "rare" | "legendary" | null> = {
    common: "rare",
    rare: "legendary",
    legendary: null,
  };
  const resultType = upgradeMap[inputType];
  if (!resultType) return { success: false, reason: "Легендарные кейсы нельзя улучшить." };

  const resultNameMap: Record<string, string> = { rare: "Редкий", legendary: "Легендарный" };
  const resultItemName = `Кейс: ${resultNameMap[resultType]}`;

  const [resultItem] = await db
    .select()
    .from(shopItemsTable)
    .where(and(eq(shopItemsTable.type, "case"), eq(shopItemsTable.isActive, true)))
    .orderBy(shopItemsTable.sortOrder);

  // Find correct result case item
  const allCases = await db.select().from(shopItemsTable).where(eq(shopItemsTable.type, "case"));
  const targetItem = allCases.find(i => i.name.includes(resultItemName));
  if (!targetItem) return { success: false, reason: "Целевой кейс не найден в БД." };

  // Consume input cases
  for (const id of invItemIds) {
    await db.update(inventoryItemsTable).set({ isActive: false }).where(eq(inventoryItemsTable.id, id));
  }

  // Give result case
  const [newInv] = await db
    .insert(inventoryItemsTable)
    .values({ userId, itemId: targetItem.id, quantity: 1, isActive: true })
    .returning();

  await logAction({ actorId: userId, action: "case_craft", details: { from: inputType, to: resultType } });

  return { success: true, resultInvId: newInv!.id, resultName: targetItem.name };
}

/** Get user's case opening history */
export async function getCaseHistory(userId: number, limit = 10) {
  return db
    .select()
    .from(caseOpeningsTable)
    .where(eq(caseOpeningsTable.userId, userId))
    .orderBy(desc(caseOpeningsTable.createdAt))
    .limit(limit);
}

/** Get global top drops (epic + legendary only) */
export async function getGlobalTopDrops(limit = 10) {
  return db
    .select()
    .from(caseOpeningsTable)
    .where(sql`${caseOpeningsTable.rarity} IN ('epic', 'legendary')`)
    .orderBy(desc(caseOpeningsTable.createdAt))
    .limit(limit);
}

/** Get user's case inventory (only type=case items) */
export async function getUserCases(userId: number) {
  return db
    .select({ inv: inventoryItemsTable, item: shopItemsTable })
    .from(inventoryItemsTable)
    .innerJoin(shopItemsTable, eq(inventoryItemsTable.itemId, shopItemsTable.id))
    .where(and(
      eq(inventoryItemsTable.userId, userId),
      eq(inventoryItemsTable.isActive, true),
      eq(shopItemsTable.type, "case"),
    ));
}

/** Count how many openings a user has total */
export async function countUserOpenings(userId: number): Promise<number> {
  const [row] = await db
    .select({ cnt: sql<number>`count(*)::int` })
    .from(caseOpeningsTable)
    .where(eq(caseOpeningsTable.userId, userId));
  return row?.cnt ?? 0;
}
