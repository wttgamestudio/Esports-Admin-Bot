import { pgTable, serial, bigint, text, timestamp, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const actionLogsTable = pgTable("action_logs", {
  id: serial("id").primaryKey(),
  actorId: bigint("actor_id", { mode: "number" }),
  targetId: bigint("target_id", { mode: "number" }),
  chatId: bigint("chat_id", { mode: "number" }),
  action: text("action").notNull(),
  // e.g. "warn" | "mute" | "unmute" | "ban" | "unban" | "kick"
  //      "admin_grant" | "admin_revoke" | "link_create" | "link_use"
  //      "tournament_create" | "tournament_delete" | "tournament_register"
  //      "shop_purchase" | "economy_adjust" | "achievement_unlock"
  //      "level_up" | "daily_claim" | "game_play"
  details: jsonb("details"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertActionLogSchema = createInsertSchema(actionLogsTable).omit({ id: true, createdAt: true });
export type InsertActionLog = z.infer<typeof insertActionLogSchema>;
export type ActionLog = typeof actionLogsTable.$inferSelect;
