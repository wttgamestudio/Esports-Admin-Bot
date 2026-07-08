import { Markup } from "telegraf";
import type { shopItemsTable } from "@workspace/db";
type ShopItem = typeof shopItemsTable.$inferSelect;

export function caseListKeyboard(cases: ShopItem[]) {
  const rows = cases.map(c =>
    [Markup.button.callback(`${c.emoji} ${c.name} — ${c.priceCoin}🪙`, `shop_buy_${c.id}`)]
  );
  return Markup.inlineKeyboard([
    ...rows,
    [Markup.button.callback("🎁 Мои кейсы", "cases_my"), Markup.button.callback("📋 Дроп-таблица", "cases_info_menu")],
    [Markup.button.callback("📜 История", "cases_history"), Markup.button.callback("🏆 Топ дропов", "cases_top")],
    [Markup.button.callback("🆓 Бесплатный кейс", "cases_free")],
    [Markup.button.callback("❌ Закрыть", "cases_close")],
  ]);
}

export function caseInfoMenuKeyboard() {
  return Markup.inlineKeyboard([
    [Markup.button.callback("⚪ Обычный кейс",     "cases_info_common")],
    [Markup.button.callback("🔵 Редкий кейс",      "cases_info_rare")],
    [Markup.button.callback("🟡 Легендарный кейс", "cases_info_legendary")],
    [Markup.button.callback("🔙 Назад", "cases_back_main")],
  ]);
}

export function myCasesKeyboard(invIds: { id: number; name: string }[]) {
  const rows = invIds.map(c =>
    [Markup.button.callback(`🎁 Открыть: ${c.name}`, `case_open_${c.id}`)]
  );
  return Markup.inlineKeyboard([
    ...rows,
    [Markup.button.callback("🔧 Крафт кейса", "cases_craft_info")],
    [Markup.button.callback("🔙 Назад", "cases_back_main")],
    [Markup.button.callback("❌ Закрыть", "cases_close")],
  ]);
}

export function openNowKeyboard(invItemId: number) {
  return Markup.inlineKeyboard([
    [Markup.button.callback("🎁 Открыть сейчас!", `case_open_${invItemId}`)],
    [Markup.button.callback("🎒 В инвентарь", "cases_close")],
  ]);
}
