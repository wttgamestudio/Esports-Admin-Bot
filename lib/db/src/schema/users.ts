import { pgTable, bigint, text, integer, boolean, timestamp, date } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const usersTable = pgTable("users", {
  id: bigint("id", { mode: "number" }).primaryKey(), // Telegram user ID
  username: text("username"),
  firstName: text("first_name").notNull().default(""),
  lastName: text("last_name"),
  languageCode: text("language_code"),
  isBot: boolean("is_bot").notNull().default(false),

  // Economy
  coins: integer("coins").notNull().default(0),
  gems: integer("gems").notNull().default(0),
  xp: integer("xp").notNull().default(0),
  level: integer("level").notNull().default(1),

  // Streak
  streak: integer("streak").notNull().default(0),
  lastStreakDate: date("last_streak_date"),

  // Boosts
  vipUntil: timestamp("vip_until"),
  xpBoostUntil: timestamp("xp_boost_until"),
  coinBoostUntil: timestamp("coin_boost_until"),
  battlePass: boolean("battle_pass").notNull().default(false),

  // Moderation state
  isBanned: boolean("is_banned").notNull().default(false),
  isMuted: boolean("is_muted").notNull().default(false),
  muteUntil: timestamp("mute_until"),

  // Stats
  messageCount: integer("message_count").notNull().default(0),
  tournamentWins: integer("tournament_wins").notNull().default(0),
  tournamentsPlayed: integer("tournaments_played").notNull().default(0),
  gamesPlayed: integer("games_played").notNull().default(0),
  gamesWon: integer("games_won").notNull().default(0),

  // Misc
  referredBy: bigint("referred_by", { mode: "number" }),
  lastMessageAt: timestamp("last_message_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertUserSchema = createInsertSchema(usersTable).omit({ createdAt: true, updatedAt: true });
export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof usersTable.$inferSelect;
