import { db, usersTable, adminsTable } from "@workspace/db";
import { eq, and } from "drizzle-orm";
import { CREATOR_ID } from "../constants.js";
import type { User as TelegrafUser } from "telegraf/types";

export async function getOrCreateUser(tgUser: TelegrafUser): Promise<typeof usersTable.$inferSelect> {
  const existing = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, tgUser.id))
    .limit(1);

  if (existing[0]) {
    // Update name/username if changed
    if (
      existing[0].username !== (tgUser.username ?? null) ||
      existing[0].firstName !== tgUser.first_name
    ) {
      const [updated] = await db
        .update(usersTable)
        .set({
          username: tgUser.username ?? null,
          firstName: tgUser.first_name,
          lastName: tgUser.last_name ?? null,
          updatedAt: new Date(),
        })
        .where(eq(usersTable.id, tgUser.id))
        .returning();
      return updated!;
    }
    return existing[0];
  }

  const [newUser] = await db
    .insert(usersTable)
    .values({
      id: tgUser.id,
      username: tgUser.username ?? null,
      firstName: tgUser.first_name,
      lastName: tgUser.last_name ?? null,
      languageCode: tgUser.language_code ?? null,
      isBot: tgUser.is_bot,
    })
    .returning();

  // Auto-assign Creator if this is the owner
  if (tgUser.id === CREATOR_ID) {
    const existingAdmin = await db
      .select()
      .from(adminsTable)
      .where(and(eq(adminsTable.userId, CREATOR_ID), eq(adminsTable.isActive, true)))
      .limit(1);

    if (!existingAdmin[0]) {
      await db.insert(adminsTable).values({
        userId: CREATOR_ID,
        level: 10,
        grantedBy: CREATOR_ID,
        isActive: true,
        note: "Auto-assigned Creator",
      });
    }
  }

  return newUser!;
}

export async function getUserById(userId: number): Promise<typeof usersTable.$inferSelect | undefined> {
  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, userId)).limit(1);
  return user;
}

export async function getAdminLevel(userId: number): Promise<number> {
  if (userId === CREATOR_ID) return 10;

  const [admin] = await db
    .select()
    .from(adminsTable)
    .where(and(eq(adminsTable.userId, userId), eq(adminsTable.isActive, true)))
    .limit(1);

  return admin?.level ?? 0;
}

export async function hasPermission(userId: number, requiredLevel: number): Promise<boolean> {
  const level = await getAdminLevel(userId);
  return level >= requiredLevel;
}

export function formatUser(user: typeof usersTable.$inferSelect): string {
  const name = [user.firstName, user.lastName].filter(Boolean).join(" ");
  if (user.username) return `@${user.username} (${name})`;
  return `${name} [${user.id}]`;
}

export function formatUserMention(user: typeof usersTable.$inferSelect): string {
  const name = [user.firstName, user.lastName].filter(Boolean).join(" ") || "Пользователь";
  return `<a href="tg://user?id=${user.id}">${escapeHtml(name)}</a>`;
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
