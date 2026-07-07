import { db, shopItemsTable, inventoryItemsTable, usersTable, purchasesTable } from "@workspace/db";
import { eq, and, sql } from "drizzle-orm";
import { giveCoins } from "./economy.js";
import { logAction } from "./logger.js";

export async function getShopItems() {
  return db
    .select()
    .from(shopItemsTable)
    .where(eq(shopItemsTable.isActive, true))
    .orderBy(shopItemsTable.sortOrder);
}

export async function purchaseItem(
  userId: number,
  itemId: number
): Promise<{ success: boolean; reason?: string; item?: typeof shopItemsTable.$inferSelect }> {
  const [item] = await db
    .select()
    .from(shopItemsTable)
    .where(and(eq(shopItemsTable.id, itemId), eq(shopItemsTable.isActive, true)))
    .limit(1);

  if (!item) return { success: false, reason: "Товар не найден." };

  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, userId)).limit(1);
  if (!user) return { success: false, reason: "Пользователь не найден." };

  if (user.coins < item.priceCoin) {
    return { success: false, reason: `Недостаточно L-Coins. Нужно ${item.priceCoin} 🪙, у вас ${user.coins} 🪙` };
  }

  // Deduct coins
  await db
    .update(usersTable)
    .set({ coins: sql`${usersTable.coins} - ${item.priceCoin}`, updatedAt: new Date() })
    .where(eq(usersTable.id, userId));

  // Calculate expiry
  let expiresAt: Date | null = null;
  if (item.durationDays) {
    expiresAt = new Date(Date.now() + item.durationDays * 24 * 60 * 60 * 1000);
  }

  // Apply item effects
  switch (item.type) {
    case "vip":
      await db
        .update(usersTable)
        .set({ vipUntil: expiresAt, updatedAt: new Date() })
        .where(eq(usersTable.id, userId));
      break;
    case "xp_boost":
      await db
        .update(usersTable)
        .set({ xpBoostUntil: expiresAt, updatedAt: new Date() })
        .where(eq(usersTable.id, userId));
      break;
    case "coin_boost":
      await db
        .update(usersTable)
        .set({ coinBoostUntil: expiresAt, updatedAt: new Date() })
        .where(eq(usersTable.id, userId));
      break;
    case "battle_pass":
      await db
        .update(usersTable)
        .set({ battlePass: true, updatedAt: new Date() })
        .where(eq(usersTable.id, userId));
      break;
    case "gems":
      const meta = item.metadata as { amount?: number } | null;
      const gemAmount = meta?.amount ?? 10;
      await db
        .update(usersTable)
        .set({ gems: sql`${usersTable.gems} + ${gemAmount}`, updatedAt: new Date() })
        .where(eq(usersTable.id, userId));
      break;
  }

  // Add to inventory
  await db.insert(inventoryItemsTable).values({
    userId,
    itemId,
    quantity: 1,
    expiresAt,
    isActive: true,
  });

  // Record purchase
  await db.insert(purchasesTable).values({
    userId,
    itemId,
    pricePaid: item.priceCoin,
    currency: "coins",
  });

  await logAction({
    actorId: userId,
    action: "shop_purchase",
    details: { itemId, itemName: item.name, pricePaid: item.priceCoin },
  });

  return { success: true, item };
}

export async function getUserInventory(userId: number) {
  const items = await db
    .select({
      inv: inventoryItemsTable,
      item: shopItemsTable,
    })
    .from(inventoryItemsTable)
    .innerJoin(shopItemsTable, eq(inventoryItemsTable.itemId, shopItemsTable.id))
    .where(and(eq(inventoryItemsTable.userId, userId), eq(inventoryItemsTable.isActive, true)));

  return items;
}

export async function sellItem(
  userId: number,
  inventoryItemId: number
): Promise<{ success: boolean; reason?: string; refund?: number }> {
  const [invItem] = await db
    .select({
      inv: inventoryItemsTable,
      item: shopItemsTable,
    })
    .from(inventoryItemsTable)
    .innerJoin(shopItemsTable, eq(inventoryItemsTable.itemId, shopItemsTable.id))
    .where(and(eq(inventoryItemsTable.id, inventoryItemId), eq(inventoryItemsTable.userId, userId)))
    .limit(1);

  if (!invItem) return { success: false, reason: "Предмет не найден в инвентаре." };

  const refund = Math.floor(invItem.item.priceCoin * 0.5);

  await db
    .update(inventoryItemsTable)
    .set({ isActive: false })
    .where(eq(inventoryItemsTable.id, inventoryItemId));

  await giveCoins(userId, refund, `Продажа: ${invItem.item.name}`, "earn");

  return { success: true, refund };
}
