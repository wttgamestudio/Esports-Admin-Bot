import { db, tournamentsTable, tournamentParticipantsTable, usersTable } from "@workspace/db";
import { eq, and, sql } from "drizzle-orm";
import { giveCoins, giveXp } from "./economy.js";
import { logAction } from "./logger.js";

export async function registerForTournament(
  tournamentId: number,
  userId: number
): Promise<{ success: boolean; reason?: string }> {
  const [tournament] = await db
    .select()
    .from(tournamentsTable)
    .where(eq(tournamentsTable.id, tournamentId))
    .limit(1);

  if (!tournament) return { success: false, reason: "Турнир не найден." };
  if (tournament.status !== "open") return { success: false, reason: "Регистрация закрыта." };

  const existingParticipants = await db
    .select()
    .from(tournamentParticipantsTable)
    .where(eq(tournamentParticipantsTable.tournamentId, tournamentId));

  if (existingParticipants.length >= tournament.maxParticipants) {
    return { success: false, reason: "Достигнут лимит участников." };
  }

  const alreadyRegistered = existingParticipants.some((p) => p.userId === userId);
  if (alreadyRegistered) return { success: false, reason: "Вы уже зарегистрированы." };

  // Check entry fee
  if (tournament.entryFee > 0) {
    const [user] = await db.select().from(usersTable).where(eq(usersTable.id, userId)).limit(1);
    if (!user || user.coins < tournament.entryFee) {
      return { success: false, reason: `Недостаточно L-Coins. Нужно ${tournament.entryFee} 🪙` };
    }
    await db
      .update(usersTable)
      .set({ coins: sql`${usersTable.coins} - ${tournament.entryFee}`, updatedAt: new Date() })
      .where(eq(usersTable.id, userId));
  }

  await db.insert(tournamentParticipantsTable).values({
    tournamentId,
    userId,
    status: "registered",
  });

  await db
    .update(usersTable)
    .set({ tournamentsPlayed: sql`${usersTable.tournamentsPlayed} + 1`, updatedAt: new Date() })
    .where(eq(usersTable.id, userId));

  await logAction({
    actorId: userId,
    action: "tournament_register",
    details: { tournamentId, tournamentTitle: tournament.title },
  });

  return { success: true };
}

export function generateBracket(participants: number[]): BracketMatch[] {
  const shuffled = [...participants].sort(() => Math.random() - 0.5);
  const matches: BracketMatch[] = [];
  let matchId = 1;

  for (let i = 0; i < shuffled.length - 1; i += 2) {
    matches.push({
      id: matchId++,
      round: 1,
      player1: shuffled[i]!,
      player2: shuffled[i + 1] ?? null,
      winner: shuffled[i + 1] === undefined ? shuffled[i]! : null,
    });
  }

  return matches;
}

export async function setTournamentWinners(
  tournamentId: number,
  winners: { userId: number; placement: number }[],
  prize: number
): Promise<void> {
  const [tournament] = await db
    .select()
    .from(tournamentsTable)
    .where(eq(tournamentsTable.id, tournamentId))
    .limit(1);

  if (!tournament) return;

  const rewards = {
    1: Math.floor(prize * 0.5),
    2: Math.floor(prize * 0.3),
    3: Math.floor(prize * 0.2),
  };

  for (const { userId, placement } of winners) {
    const reward = rewards[placement as 1 | 2 | 3] ?? 0;

    await db
      .update(tournamentParticipantsTable)
      .set({ status: placement === 1 ? "winner" : "top3", placement })
      .where(
        and(
          eq(tournamentParticipantsTable.tournamentId, tournamentId),
          eq(tournamentParticipantsTable.userId, userId)
        )
      );

    if (placement === 1) {
      await db
        .update(usersTable)
        .set({ tournamentWins: sql`${usersTable.tournamentWins} + 1`, updatedAt: new Date() })
        .where(eq(usersTable.id, userId));
    }

    if (reward > 0) {
      await giveCoins(userId, reward, `Турнир: ${tournament.title} — ${placement} место`, "tournament");
    }

    await giveXp(userId, placement === 1 ? 200 : placement === 2 ? 100 : 50, `Турнир ${tournament.title} — место ${placement}`);
  }

  await db
    .update(tournamentsTable)
    .set({
      status: "completed",
      winnersJson: winners,
      updatedAt: new Date(),
    })
    .where(eq(tournamentsTable.id, tournamentId));

  await logAction({
    action: "tournament_complete",
    details: { tournamentId, winners },
  });
}

export interface BracketMatch {
  id: number;
  round: number;
  player1: number;
  player2: number | null;
  winner: number | null;
}
