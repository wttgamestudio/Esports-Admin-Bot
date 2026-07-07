import { Context, Scenes } from "telegraf";
import type { User } from "@workspace/db";

export interface SessionData {
  adminState?: string;
  tournamentState?: string;
  shopState?: string;
  awaitingInput?: string;
  pendingTournament?: Partial<{
    title: string;
    description: string;
    game: string;
    format: string;
    maxParticipants: number;
    prizePool: number;
    startAt: string;
  }>;
}

export interface BotContext extends Context {
  session: SessionData;
  dbUser?: User;
  adminLevel?: number;
}

export type { User };
