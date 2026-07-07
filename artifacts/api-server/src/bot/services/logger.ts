import { db } from "@workspace/db";
import { actionLogsTable } from "@workspace/db";
import { logger as pinoLogger } from "../../lib/logger.js";

interface LogEntry {
  actorId?: number;
  targetId?: number;
  chatId?: number;
  action: string;
  details?: Record<string, unknown>;
}

export async function logAction(entry: LogEntry): Promise<void> {
  try {
    await db.insert(actionLogsTable).values({
      actorId: entry.actorId ?? null,
      targetId: entry.targetId ?? null,
      chatId: entry.chatId ?? null,
      action: entry.action,
      details: entry.details ?? null,
    });
  } catch (err) {
    pinoLogger.error({ err }, "Failed to log action");
  }
}
