import { pgTable, serial, bigint, integer, boolean, timestamp, text } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// Admin role assignments (internal bot permission system)
export const adminsTable = pgTable("admins", {
  id: serial("id").primaryKey(),
  userId: bigint("user_id", { mode: "number" }).notNull(),
  level: integer("level").notNull(), // 1–10
  grantedBy: bigint("granted_by", { mode: "number" }),
  grantedAt: timestamp("granted_at").notNull().defaultNow(),
  revokedAt: timestamp("revoked_at"),
  revokedBy: bigint("revoked_by", { mode: "number" }),
  isActive: boolean("is_active").notNull().default(true),
  note: text("note"),
});

// One-time admin invitation links
export const adminLinksTable = pgTable("admin_links", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(),
  level: integer("level").notNull(),
  createdBy: bigint("created_by", { mode: "number" }).notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  expiresAt: timestamp("expires_at"),
  maxUses: integer("max_uses"),
  uses: integer("uses").notNull().default(0),
  isRevoked: boolean("is_revoked").notNull().default(false),
  note: text("note"),
});

export const insertAdminSchema = createInsertSchema(adminsTable).omit({ id: true, grantedAt: true });
export type InsertAdmin = z.infer<typeof insertAdminSchema>;
export type Admin = typeof adminsTable.$inferSelect;

export const insertAdminLinkSchema = createInsertSchema(adminLinksTable).omit({ id: true, createdAt: true, uses: true });
export type InsertAdminLink = z.infer<typeof insertAdminLinkSchema>;
export type AdminLink = typeof adminLinksTable.$inferSelect;
