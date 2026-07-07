import { pgTable, serial, bigint, text, integer, boolean, timestamp, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const tournamentsTable = pgTable("tournaments", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  game: text("game").notNull().default(""),
  format: text("format").notNull().default("1v1"), // 1v1, 2v2, 5v5, etc.
  maxParticipants: integer("max_participants").notNull().default(16),
  prizePool: integer("prize_pool").notNull().default(0), // in L-Coins
  entryFee: integer("entry_fee").notNull().default(0),
  status: text("status").notNull().default("upcoming"), // upcoming | open | in_progress | completed | cancelled
  startAt: timestamp("start_at").notNull(),
  registrationDeadline: timestamp("registration_deadline"),
  createdBy: bigint("created_by", { mode: "number" }).notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  bracket: jsonb("bracket"), // bracket data as JSON
  winnersJson: jsonb("winners_json"), // top 3 placements
  chatId: bigint("chat_id", { mode: "number" }),
  reminderSent: boolean("reminder_sent").notNull().default(false),
});

export const tournamentParticipantsTable = pgTable("tournament_participants", {
  id: serial("id").primaryKey(),
  tournamentId: integer("tournament_id").notNull(),
  userId: bigint("user_id", { mode: "number" }).notNull(),
  registeredAt: timestamp("registered_at").notNull().defaultNow(),
  status: text("status").notNull().default("registered"), // registered | checked_in | eliminated | winner | top3
  placement: integer("placement"), // 1st, 2nd, 3rd...
  seed: integer("seed"),
});

export const insertTournamentSchema = createInsertSchema(tournamentsTable).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertTournament = z.infer<typeof insertTournamentSchema>;
export type Tournament = typeof tournamentsTable.$inferSelect;

export const insertParticipantSchema = createInsertSchema(tournamentParticipantsTable).omit({ id: true, registeredAt: true });
export type InsertParticipant = z.infer<typeof insertParticipantSchema>;
export type TournamentParticipant = typeof tournamentParticipantsTable.$inferSelect;
