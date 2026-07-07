import { pgTable, serial, bigint, text, integer, boolean, timestamp, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const shopItemsTable = pgTable("shop_items", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  emoji: text("emoji").notNull().default("🎁"),
  type: text("type").notNull(), // gems | battle_pass | xp_boost | coin_boost | vip | tournament_ticket | case | custom_role | colored_nick
  priceCoin: integer("price_coin").notNull().default(0),
  priceGem: integer("price_gem"),
  durationDays: integer("duration_days"), // null = permanent
  isActive: boolean("is_active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  metadata: jsonb("metadata"), // extra data (boost multiplier, etc.)
});

export const inventoryItemsTable = pgTable("inventory_items", {
  id: serial("id").primaryKey(),
  userId: bigint("user_id", { mode: "number" }).notNull(),
  itemId: integer("item_id").notNull(),
  quantity: integer("quantity").notNull().default(1),
  acquiredAt: timestamp("acquired_at").notNull().defaultNow(),
  usedAt: timestamp("used_at"),
  expiresAt: timestamp("expires_at"),
  metadata: jsonb("metadata"), // custom role name, etc.
  isActive: boolean("is_active").notNull().default(true),
});

export const purchasesTable = pgTable("purchases", {
  id: serial("id").primaryKey(),
  userId: bigint("user_id", { mode: "number" }).notNull(),
  itemId: integer("item_id").notNull(),
  pricePaid: integer("price_paid").notNull(),
  currency: text("currency").notNull().default("coins"), // coins | gems
  purchasedAt: timestamp("purchased_at").notNull().defaultNow(),
});

export const insertShopItemSchema = createInsertSchema(shopItemsTable).omit({ id: true });
export type InsertShopItem = z.infer<typeof insertShopItemSchema>;
export type ShopItem = typeof shopItemsTable.$inferSelect;

export const insertInventoryItemSchema = createInsertSchema(inventoryItemsTable).omit({ id: true, acquiredAt: true });
export type InsertInventoryItem = z.infer<typeof insertInventoryItemSchema>;
export type InventoryItem = typeof inventoryItemsTable.$inferSelect;
