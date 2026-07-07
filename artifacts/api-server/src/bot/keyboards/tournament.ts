import { Markup } from "telegraf";
import type { tournamentsTable } from "@workspace/db";
type Tournament = typeof tournamentsTable.$inferSelect;

export function tournamentListKeyboard(tournaments: Tournament[], page: number = 1) {
  const pageSize = 5;
  const start = (page - 1) * pageSize;
  const items = tournaments.slice(start, start + pageSize);
  const totalPages = Math.ceil(tournaments.length / pageSize);

  const statusEmoji: Record<string, string> = {
    upcoming: "🕐",
    open: "✅",
    in_progress: "⚔️",
    completed: "🏁",
    cancelled: "❌",
  };

  const rows = items.map((t) =>
    [Markup.button.callback(
      `${statusEmoji[t.status] ?? "❓"} ${t.title}`,
      `tournament_view_${t.id}`
    )]
  );

  const nav: ReturnType<typeof Markup.button.callback>[] = [];
  if (page > 1) nav.push(Markup.button.callback("◀️", `tourn_page_${page - 1}`));
  if (totalPages > 1) nav.push(Markup.button.callback(`${page}/${totalPages}`, "noop"));
  if (page < totalPages) nav.push(Markup.button.callback("▶️", `tourn_page_${page + 1}`));

  const buttons: ReturnType<typeof Markup.button.callback>[][] = [
    ...rows,
    ...(nav.length ? [nav] : []),
    [Markup.button.callback("❌ Закрыть", "tournament_close")],
  ];

  return Markup.inlineKeyboard(buttons);
}

export function tournamentDetailKeyboard(tournamentId: number, isRegistered: boolean, canManage: boolean, status: string) {
  const buttons: ReturnType<typeof Markup.button.callback>[][] = [];

  if (status === "open" && !isRegistered) {
    buttons.push([Markup.button.callback("📝 Зарегистрироваться", `tournament_register_${tournamentId}`)]);
  }
  if (isRegistered && status === "open") {
    buttons.push([Markup.button.callback("🚪 Отменить регистрацию", `tournament_unreg_${tournamentId}`)]);
  }
  if (canManage) {
    buttons.push([
      Markup.button.callback("✏️ Редактировать", `tournament_edit_${tournamentId}`),
      Markup.button.callback("🗑️ Удалить", `tournament_delete_${tournamentId}`),
    ]);
    if (status === "upcoming") {
      buttons.push([Markup.button.callback("📂 Открыть регистрацию", `tournament_open_${tournamentId}`)]);
    }
    if (status === "open") {
      buttons.push([Markup.button.callback("⚔️ Начать турнир", `tournament_start_${tournamentId}`)]);
    }
    if (status === "in_progress") {
      buttons.push([Markup.button.callback("🏆 Результаты", `tournament_winners_${tournamentId}`)]);
    }
    buttons.push([Markup.button.callback("🔗 Сетка", `tournament_bracket_${tournamentId}`)]);
  }
  buttons.push([Markup.button.callback("🔙 Назад", "tournament_list")]);
  return Markup.inlineKeyboard(buttons);
}

export function createTournamentKeyboard() {
  return Markup.inlineKeyboard([
    [Markup.button.callback("❌ Отмена", "tournament_close")],
  ]);
}
