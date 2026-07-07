---
name: LYX Esports Moderator Bot
description: Production Telegram bot built with Telegraf v4 + Drizzle ORM in artifacts/api-server. Key decisions, fixes, and known quirks.
---

## Stack
- Telegraf v4.16.3 (TypeScript-native, long polling)
- Drizzle ORM → PostgreSQL (lib/db workspace package)
- Rule-based keyword AI (no external LLM API key required)
- In-memory telegraf session for wizard flows

## Creator ID
1302073426 — hardcoded in `bot/constants.ts` as `CREATOR_ID`. Auto-assigned level 10 on first `/start`.

## Critical fixes applied during build
1. **Daily /daily exploit** — added `return;` after "already claimed today" reply; without it rewards were granted twice.
2. **Admin privilege escalation** — `/setadmin` and `/removeadmin` now require actorLevel ≥ 7 (before: any user could call them, `targetLevel >= actorLevel` guard was insufficient for level-0 users).
3. **giveXp atomicity** — now runs inside `db.transaction(async tx => { tx.select().for("update") ... })` to prevent lost XP/level-ups under concurrent rewards.
4. **/tournament open command** — added after code review found the creation wizard advertised it but it was missing.

## TypeScript gotchas (telegraf 4.x)
- Handler callbacks must not `return ctx.reply(...)` — use `await ctx.reply(...); return;` because telegraf types expect `Promise<void>`, not `Promise<Message>`.
- `banChatMember(chatId, userId, untilDate?)` — third arg is `number` (unix timestamp), NOT an object.
- `reply_to_message_id` is removed in modern telegraf; use `reply_parameters: { message_id: ... }`.
- `session` imported from `telegraf` directly; `defaultSession: () => ({})` works fine.

## Log behaviour
- Bot logs "Bot started successfully (long polling)" after `bot.launch()` resolves.
- Long-polling bot produces NO stdout after launch until it receives an update — silence is normal.
- Seeding logs appear briefly on startup even when data already exists (INSERT OR IGNORE).

## Admin level gate rule
- Minimum actorLevel 7 to manage admin roles (`/setadmin`, `/removeadmin`).
- Creator (level 10) bypasses all level checks.
- Rule: `targetLevel >= actorLevel` blocks self-promotion; the explicit level-7 gate prevents lower admins from attempting it at all.

**Why:** Reviewer flagged that without the explicit gate, level-1 admins could call `/setadmin` and receive a confusing "Нельзя назначить уровень равный или выше вашего" error rather than a clean "no permission" response. Also documents the intended tier separation.
