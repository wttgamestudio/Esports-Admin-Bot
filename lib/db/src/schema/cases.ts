import { pgTable, serial, integer, text, timestamp } from "drizzle-orm/pg-core";

export const caseOpeningsTable = pgTable("case_openings", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull(),
  caseName: text("case_name").notNull(),
  caseType: text("case_type").notNull(),       // "common" | "rare" | "legendary"
  isFree: integer("is_free").notNull().default(0), // 1 = free daily claim
  rewardType: text("reward_type").notNull(),
  rewardAmount: integer("reward_amount").notNull().default(0),
  rewardLabel: text("reward_label").notNull(),
  rarity: text("rarity").notNull(),            // "common" | "uncommon" | "rare" | "epic" | "legendary"
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
