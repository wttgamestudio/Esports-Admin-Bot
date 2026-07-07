import { pgTable, serial, bigint, text, integer, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const economyTransactionsTable = pgTable("economy_transactions", {
  id: serial("id").primaryKey(),
  userId: bigint("user_id", { mode: "number" }).notNull(),
  type: text("type").notNull(), // earn | spend | gift | admin | game_win | game_loss | tournament | mission | achievement | shop | daily
  amount: integer("amount").notNull(),
  currency: text("currency").notNull().default("coins"), // coins | gems | xp
  reason: text("reason").notNull(),
  relatedUserId: bigint("related_user_id", { mode: "number" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertEconomyTransactionSchema = createInsertSchema(economyTransactionsTable).omit({ id: true, createdAt: true });
export type InsertEconomyTransaction = z.infer<typeof insertEconomyTransactionSchema>;
export type EconomyTransaction = typeof economyTransactionsTable.$inferSelect;
