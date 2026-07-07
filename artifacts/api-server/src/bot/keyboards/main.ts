import { Markup } from "telegraf";

export const mainMenuKeyboard = Markup.keyboard([
  ["👤 Профиль", "🪙 Баланс", "📊 Топ"],
  ["🎮 Мини-игры", "🏆 Турниры", "🛒 Магазин"],
  ["📋 Задания", "📅 Daily", "🎒 Инвентарь"],
  ["❓ Помощь", "📜 Правила"],
])
  .resize()
  .persistent();

export const cancelKeyboard = Markup.keyboard([["❌ Отмена"]])
  .resize()
  .oneTime();

export function paginationInline(
  currentPage: number,
  totalPages: number,
  prefix: string
) {
  const buttons = [];
  if (currentPage > 1) buttons.push(Markup.button.callback("◀️", `${prefix}_page_${currentPage - 1}`));
  buttons.push(Markup.button.callback(`${currentPage}/${totalPages}`, "noop"));
  if (currentPage < totalPages) buttons.push(Markup.button.callback("▶️", `${prefix}_page_${currentPage + 1}`));
  return buttons;
}
