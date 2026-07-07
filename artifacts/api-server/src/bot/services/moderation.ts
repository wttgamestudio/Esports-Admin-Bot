import { db, warningsTable, mutesTable, bansTable, usersTable } from "@workspace/db";
import { eq, and, gt } from "drizzle-orm";
import { logAction } from "./logger.js";
import type { BotContext } from "../types.js";

export async function getActiveWarnings(userId: number, chatId: number): Promise<number> {
  const warns = await db
    .select()
    .from(warningsTable)
    .where(
      and(
        eq(warningsTable.userId, userId),
        eq(warningsTable.chatId, chatId),
        eq(warningsTable.isActive, true)
      )
    );
  return warns.length;
}

export async function warnUser(
  ctx: BotContext,
  targetId: number,
  chatId: number,
  issuedBy: number,
  reason: string
): Promise<{ warnCount: number; action: string }> {
  await db.insert(warningsTable).values({
    userId: targetId,
    chatId,
    reason,
    issuedBy,
    isActive: true,
  });

  const warnCount = await getActiveWarnings(targetId, chatId);

  await logAction({
    actorId: issuedBy,
    targetId,
    chatId,
    action: "warn",
    details: { reason, warnCount },
  });

  let action = "warned";

  if (warnCount === 2) {
    // Auto-mute 30 minutes
    await muteUser(ctx, targetId, chatId, issuedBy, 30, "Автомодерация: 2 предупреждения");
    action = "warned+muted";
  } else if (warnCount === 3) {
    // Auto-mute 24 hours
    await muteUser(ctx, targetId, chatId, issuedBy, 1440, "Автомодерация: 3 предупреждения");
    action = "warned+muted_24h";
  } else if (warnCount >= 4) {
    // Auto-ban
    await banUser(ctx, targetId, chatId, issuedBy, "Автомодерация: 4+ предупреждения");
    action = "warned+banned";
  }

  return { warnCount, action };
}

export async function muteUser(
  ctx: BotContext,
  targetId: number,
  chatId: number,
  issuedBy: number,
  durationMinutes: number,
  reason: string
): Promise<boolean> {
  const muteUntil = new Date(Date.now() + durationMinutes * 60 * 1000);

  try {
    await ctx.telegram.restrictChatMember(chatId, targetId, {
      permissions: {
        can_send_messages: false,
        can_send_audios: false,
        can_send_documents: false,
        can_send_photos: false,
        can_send_videos: false,
        can_send_video_notes: false,
        can_send_voice_notes: false,
        can_send_polls: false,
        can_send_other_messages: false,
        can_add_web_page_previews: false,
      },
      until_date: Math.floor(muteUntil.getTime() / 1000),
    });
  } catch {
    // Fallback to internal mute tracking
  }

  // Deactivate old mutes
  await db
    .update(mutesTable)
    .set({ isActive: false })
    .where(and(eq(mutesTable.userId, targetId), eq(mutesTable.chatId, chatId), eq(mutesTable.isActive, true)));

  await db.insert(mutesTable).values({
    userId: targetId,
    chatId,
    reason,
    durationMinutes,
    muteUntil,
    issuedBy,
    isActive: true,
  });

  await db
    .update(usersTable)
    .set({ isMuted: true, muteUntil, updatedAt: new Date() })
    .where(eq(usersTable.id, targetId));

  await logAction({
    actorId: issuedBy,
    targetId,
    chatId,
    action: "mute",
    details: { reason, durationMinutes, muteUntil: muteUntil.toISOString() },
  });

  return true;
}

export async function unmuteUser(
  ctx: BotContext,
  targetId: number,
  chatId: number,
  unmutedBy: number
): Promise<boolean> {
  try {
    await ctx.telegram.restrictChatMember(chatId, targetId, {
      permissions: {
        can_send_messages: true,
        can_send_audios: true,
        can_send_documents: true,
        can_send_photos: true,
        can_send_videos: true,
        can_send_video_notes: true,
        can_send_voice_notes: true,
        can_send_polls: true,
        can_send_other_messages: true,
        can_add_web_page_previews: true,
      },
    });
  } catch {
    // OK
  }

  await db
    .update(mutesTable)
    .set({ isActive: false, unmutedBy, unmutedAt: new Date() })
    .where(and(eq(mutesTable.userId, targetId), eq(mutesTable.chatId, chatId), eq(mutesTable.isActive, true)));

  await db
    .update(usersTable)
    .set({ isMuted: false, muteUntil: null, updatedAt: new Date() })
    .where(eq(usersTable.id, targetId));

  await logAction({ actorId: unmutedBy, targetId, chatId, action: "unmute" });
  return true;
}

export async function banUser(
  ctx: BotContext,
  targetId: number,
  chatId: number,
  issuedBy: number,
  reason: string,
  expiresAt?: Date
): Promise<boolean> {
  try {
    await ctx.telegram.banChatMember(
      chatId,
      targetId,
      expiresAt ? Math.floor(expiresAt.getTime() / 1000) : undefined
    );
  } catch {
    // OK - log internally
  }

  await db
    .update(bansTable)
    .set({ isActive: false })
    .where(and(eq(bansTable.userId, targetId), eq(bansTable.chatId, chatId), eq(bansTable.isActive, true)));

  await db.insert(bansTable).values({
    userId: targetId,
    chatId,
    reason,
    issuedBy,
    expiresAt: expiresAt ?? null,
    isActive: true,
  });

  await db
    .update(usersTable)
    .set({ isBanned: true, updatedAt: new Date() })
    .where(eq(usersTable.id, targetId));

  await logAction({
    actorId: issuedBy,
    targetId,
    chatId,
    action: "ban",
    details: { reason, expiresAt: expiresAt?.toISOString() ?? "permanent" },
  });

  return true;
}

export async function unbanUser(
  ctx: BotContext,
  targetId: number,
  chatId: number,
  unbannedBy: number
): Promise<boolean> {
  try {
    await ctx.telegram.unbanChatMember(chatId, targetId);
  } catch {
    // OK
  }

  await db
    .update(bansTable)
    .set({ isActive: false, unbannedBy, unbannedAt: new Date() })
    .where(and(eq(bansTable.userId, targetId), eq(bansTable.chatId, chatId), eq(bansTable.isActive, true)));

  await db
    .update(usersTable)
    .set({ isBanned: false, updatedAt: new Date() })
    .where(eq(usersTable.id, targetId));

  await logAction({ actorId: unbannedBy, targetId, chatId, action: "unban" });
  return true;
}

export function parseDuration(str: string): number {
  const match = str.match(/^(\d+)(m|h|d|w)?$/i);
  if (!match) return 60; // default 1 hour

  const num = parseInt(match[1]!);
  const unit = (match[2] ?? "m").toLowerCase();

  switch (unit) {
    case "m": return num;
    case "h": return num * 60;
    case "d": return num * 60 * 24;
    case "w": return num * 60 * 24 * 7;
    default: return num;
  }
}
