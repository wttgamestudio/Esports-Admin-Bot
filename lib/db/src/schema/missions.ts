import { pgTable, serial, bigint, text, integer, boolean, timestamp, date } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const dailyMissionsTable = pgTable("daily_missions", {
  id: serial("id").primaryKey(),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  description: text("description").notNull(),
  emoji: text("emoji").notNull().default("📋"),
  type: text("type").notNull(), // messages | games | tournament | daily_login | invite | shop | wins
  requirement: integer("requirement").notNull(),
  rewardCoins: integer("reward_coins").notNull().default(0),
  rewardXp: integer("reward_xp").notNull().default(0),
  rewardGems: integer("reward_gems").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
});

export const userDailyMissionsTable = pgTable("user_daily_missions", {
  id: serial("id").primaryKey(),
  userId: bigint("user_id", { mode: "number" }).notNull(),
  missionId: integer("mission_id").notNull(),
  date: date("date").notNull(),
  progress: integer("progress").notNull().default(0),
  isCompleted: boolean("is_completed").notNull().default(false),
  completedAt: timestamp("completed_at"),
});

export const insertDailyMissionSchema = createInsertSchema(dailyMissionsTable).omit({ id: true });
export type InsertDailyMission = z.infer<typeof insertDailyMissionSchema>;
export type DailyMission = typeof dailyMissionsTable.$inferSelect;

export const insertUserDailyMissionSchema = createInsertSchema(userDailyMissionsTable).omit({ id: true });
export type InsertUserDailyMission = z.infer<typeof insertUserDailyMissionSchema>;
export type UserDailyMission = typeof userDailyMissionsTable.$inferSelect;
