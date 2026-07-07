# LYX Esports Moderator Bot

## Overview
A fully production-ready Telegram group moderation and engagement bot for the LYX Esports community. Built with TypeScript, Telegraf v4, and PostgreSQL via Drizzle ORM. Runs as a long-polling bot alongside an Express HTTP server.

## Architecture

### Monorepo structure (pnpm workspaces)
- `artifacts/api-server/` — main Express + Telegraf app
- `lib/db/` — Drizzle ORM schema and migrations

### Bot entry point
`artifacts/api-server/src/bot/index.ts` creates the Telegraf instance, registers all middleware and handlers, seeds the database, then launches long polling. Called from `src/index.ts` after the HTTP server starts.

### Key bot modules
| Path | Purpose |
|------|---------|
| `bot/constants.ts` | CREATOR_ID (1302073426), ADMIN_LEVELS, PERMISSIONS map |
| `bot/types.ts` | `BotContext` with session + dbUser |
| `bot/seed.ts` | Seeds shop items (18), achievements (30), daily missions (7) |
| `bot/middleware/spam.ts` | Flood/URL/profanity detection — auto-warns, escalates |
| `bot/middleware/tracker.ts` | Per-message XP/coins (10 s cooldown), boost-aware |
| `bot/services/user.ts` | `getOrCreateUser`, `getAdminLevel`, Creator auto-assign |
| `bot/services/economy.ts` | `giveCoins/XP/Gems` with atomic Drizzle transaction for XP |
| `bot/services/moderation.ts` | Warn→mute→ban escalation, `parseDuration` |
| `bot/services/tournament.ts` | Register, bracket generation, winner logic |
| `bot/services/shop.ts` | Purchase, inventory, sell, boost application |
| `bot/services/ai.ts` | Rule-based keyword AI assistant (no external API) |
| `bot/handlers/` | One file per feature domain (admin, moderation, tournament, economy, games, shop, profile, help, ai, start) |

### Database schema (`lib/db/src/schema/`)
Tables: `users`, `admins`, `adminLinks`, `warnings`, `mutes`, `bans`, `reports`, `tournaments`, `tournamentParticipants`, `shopItems`, `inventoryItems`, `purchases`, `achievements`, `userAchievements`, `dailyMissions`, `userDailyMissions`, `economyTransactions`, `actionLogs`, `settings`

## Admin Level System
| Level | Role |
|-------|------|
| 0 | Regular user |
| 1-3 | Junior mod |
| 4-6 | Senior mod |
| 7-8 | Admin (can manage L1-L6) |
| 9 | Sr Admin |
| 10 | Creator (CREATOR_ID 1302073426, auto-assigned) |

## Environment Secrets
- `TELEGRAM_BOT_TOKEN` — required for bot to connect
- `SESSION_SECRET` — for express sessions
- `DATABASE_URL` — auto-set by Replit PostgreSQL integration

## Running
The single workflow `artifacts/api-server: API Server` starts both the HTTP server (port from `$PORT`) and the Telegram bot (long polling).

## User preferences
- Russian language for bot messages
- No external AI API — rule-based keyword assistant
- Creator ID: 1302073426 (permanent, hardcoded)
