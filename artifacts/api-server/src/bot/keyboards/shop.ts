import { Markup } from "telegraf";
import type { shopItemsTable } from "@workspace/db";
type ShopItem = typeof shopItemsTable.$inferSelect;

export function shopCategoryKeyboard() {
  return Markup.inlineKeyboard([
    [
      Markup.button.callback("💎 Гемы", "shop_cat_gems"),
      Markup.button.callback("⭐ Battle Pass", "shop_cat_battle_pass"),
    ],
    [
      Markup.button.callback("⚡ XP Буст", "shop_cat_xp_boost"),
      Markup.button.callback("🔥 Coin Буст", "shop_cat_coin_boost"),
    ],
    [
      Markup.button.callback("👑 VIP", "shop_cat_vip"),
      Markup.button.callback("🎟️ Тур. билет", "shop_cat_tournament_ticket"),
    ],
    [
      Markup.button.callback("🎁 Кейсы", "shop_cat_case"),
      Markup.button.callback("🎨 Роли", "shop_cat_custom_role"),
    ],
    [Markup.button.callback("🛡️ Цветной ник", "shop_cat_colored_nick")],
    [Markup.button.callback("❌ Закрыть", "shop_close")],
  ]);
}

export function shopItemsKeyboard(items: ShopItem[], page: number = 1) {
  const pageSize = 5;
  const start = (page - 1) * pageSize;
  const pageItems = items.slice(start, start + pageSize);
  const totalPages = Math.ceil(items.length / pageSize);

  const rows = pageItems.map((item) =>
    Markup.button.callback(
      `${item.emoji} ${item.name} — ${item.priceCoin}🪙`,
      `shop_buy_${item.id}`
    )
  );

  const nav = [];
  if (page > 1) nav.push(Markup.button.callback("◀️", `shop_page_${page - 1}`));
  if (totalPages > 1) nav.push(Markup.button.callback(`${page}/${totalPages}`, "noop"));
  if (page < totalPages) nav.push(Markup.button.callback("▶️", `shop_page_${page + 1}`));

  const buttons: ReturnType<typeof Markup.button.callback>[][] = [
    ...rows.map((b) => [b]),
    ...(nav.length ? [nav] : []),
    [Markup.button.callback("🔙 Категории", "shop_categories")],
    [Markup.button.callback("❌ Закрыть", "shop_close")],
  ];

  return Markup.inlineKeyboard(buttons);
}

export function confirmPurchaseKeyboard(itemId: number) {
  return Markup.inlineKeyboard([
    [
      Markup.button.callback("✅ Купить", `shop_confirm_${itemId}`),
      Markup.button.callback("❌ Отмена", "shop_categories"),
    ],
  ]);
}
