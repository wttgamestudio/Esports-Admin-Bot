import { pgTable, serial, bigint, text, integer, boolean, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const warningsTable = pgTable("warnings", {
  id: serial("id").primaryKey(),
  userId: bigint("user_id", { mode: "number" }).notNull(),
  chatId: bigint("chat_id", { mode: "number" }).notNull(),
  reason: text("reason").notNull().default("Нарушение правил"),
  issuedBy: bigint("issued_by", { mode: "number" }).notNull(),
  issuedAt: timestamp("issued_at").notNull().defaultNow(),
  isActive: boolean("is_active").notNull().default(true),
  messageId: integer("message_id"),
});

export const mutesTable = pgTable("mutes", {
  id: serial("id").primaryKey(),
  userId: bigint("user_id", { mode: "number" }).notNull(),
  chatId: bigint("chat_id", { mode: "number" }).notNull(),
  reason: text("reason").notNull().default("Нарушение правил"),
  durationMinutes: integer("duration_minutes").notNull(),
  muteUntil: timestamp("mute_until").notNull(),
  issuedBy: bigint("issued_by", { mode: "number" }).notNull(),
  issuedAt: timestamp("issued_at").notNull().defaultNow(),
  isActive: boolean("is_active").notNull().default(true),
  unmutedBy: bigint("unmuted_by", { mode: "number" }),
  unmutedAt: timestamp("unmuted_at"),
});

export const bansTable = pgTable("bans", {
  id: serial("id").primaryKey(),
  userId: bigint("user_id", { mode: "number" }).notNull(),
  chatId: bigint("chat_id", { mode: "number" }).notNull(),
  reason: text("reason").notNull().default("Нарушение правил"),
  issuedBy: bigint("issued_by", { mode: "number" }).notNull(),
  issuedAt: timestamp("issued_at").notNull().defaultNow(),
  expiresAt: timestamp("expires_at"),
  isActive: boolean("is_active").notNull().default(true),
  unbannedBy: bigint("unbanned_by", { mode: "number" }),
  unbannedAt: timestamp("unbanned_at"),
});

export const reportsTable = pgTable("reports", {
  id: serial("id").primaryKey(),
  reporterId: bigint("reporter_id", { mode: "number" }).notNull(),
  targetId: bigint("target_id", { mode: "number" }).notNull(),
  chatId: bigint("chat_id", { mode: "number" }).notNull(),
  reason: text("reason").notNull(),
  messageId: integer("message_id"),
  status: text("status").notNull().default("pending"), // pending | reviewed | dismissed
  reviewedBy: bigint("reviewed_by", { mode: "number" }),
  reviewedAt: timestamp("reviewed_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertWarningSchema = createInsertSchema(warningsTable).omit({ id: true, issuedAt: true });
export type InsertWarning = z.infer<typeof insertWarningSchema>;
export type Warning = typeof warningsTable.$inferSelect;

export const insertMuteSchema = createInsertSchema(mutesTable).omit({ id: true, issuedAt: true });
export type InsertMute = z.infer<typeof insertMuteSchema>;
export type Mute = typeof mutesTable.$inferSelect;

export const insertBanSchema = createInsertSchema(bansTable).omit({ id: true, issuedAt: true });
export type InsertBan = z.infer<typeof insertBanSchema>;
export type Ban = typeof bansTable.$inferSelect;
