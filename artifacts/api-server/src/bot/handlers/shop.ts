import { Telegraf } from "telegraf";
import type { BotContext } from "../types.js";
import { getOrCreateUser } from "../services/user.js";
import { getShopItems, purchaseItem, getUserInventory, sellItem } from "../services/shop.js";
import { shopCategoryKeyboard, shopItemsKeyboard, confirmPurchaseKeyboard } from "../keyboards/shop.js";
import { db, shopItemsTable, inventoryItemsTable, usersTable } from "@workspace/db";
import { eq, and, desc } from "drizzle-orm";
import { openNowKeyboard } from "./cases.js";
import { escapeHtml, getAdminLevel } from "../services/user.js";
import { PERMISSIONS } from "../constants.js";
import { logAction } from "../services/logger.js";

export function registerShopHandlers(bot: Telegraf<BotContext>): void {
  bot.command("shop", async (ctx) => {
    if (!ctx.from) return;
    const user = await getOrCreateUser(ctx.from);

    await ctx.replyWithHTML(
      `🛒 <b>Магазин LYX Esports</b>\n\n` +
      `💰 Ваш баланс: <b>${user.coins.toLocaleString()} 🪙</b> | <b>${user.gems} 💎</b>\n\n` +
      `Выберите категорию:`,
      { reply_markup: shopCategoryKeyboard().reply_markup }
    );
  });

  // Category buttons
  const categoryTypes: Record<string, string> = {
    gems: "💎 Гемы",
    battle_pass: "⭐ Battle Pass",
    xp_boost: "⚡ XP Буст",
    coin_boost: "🔥 Coin Буст",
    vip: "👑 VIP",
    tournament_ticket: "🎟️ Турнирный билет",
    case: "🎁 Кейсы",
    custom_role: "🎨 Роли",
    colored_nick: "🛡️ Цветной ник",
  };

  for (const [type, label] of Object.entries(categoryTypes)) {
    bot.action(`shop_cat_${type}`, async (ctx) => {
      if (!ctx.from) return;
      const items = (await getShopItems()).filter((i) => i.type === type);

      if (!items.length) {
        await ctx.answerCbQuery("Товары этой категории временно недоступны");
        return;
      }

      await ctx.editMessageText(
        `🛒 <b>${label}</b>\n\nВыберите товар:`,
        { parse_mode: "HTML", reply_markup: shopItemsKeyboard(items, 1).reply_markup }
      );
      await ctx.answerCbQuery();
    });
  }

  bot.action("shop_categories", async (ctx) => {
    if (!ctx.from) return;
    const user = await getOrCreateUser(ctx.from);
    await ctx.editMessageText(
      `🛒 <b>Магазин LYX Esports</b>\n\n💰 Баланс: <b>${user.coins.toLocaleString()}🪙</b>\n\nВыберите категорию:`,
      { parse_mode: "HTML", reply_markup: shopCategoryKeyboard().reply_markup }
    );
    await ctx.answerCbQuery();
  });

  bot.action(/shop_buy_(\d+)/, async (ctx) => {
    if (!ctx.from) return;
    const itemId = parseInt(ctx.match[1]!);

    const [item] = await db.select().from(shopItemsTable).where(eq(shopItemsTable.id, itemId)).limit(1);
    if (!item) { await ctx.answerCbQuery("Товар не найден"); return; }

    const user = await getOrCreateUser(ctx.from);

    const durText = item.durationDays ? `⏱️ Длительность: ${item.durationDays} дней\n` : "♾️ Постоянный\n";
    await ctx.editMessageText(
      `${item.emoji} <b>${escapeHtml(item.name)}</b>\n\n` +
      `📝 ${escapeHtml(item.description)}\n\n` +
      `💰 Цена: <b>${item.priceCoin}🪙</b>\n` +
      durText +
      `\n💼 Ваш баланс: ${user.coins.toLocaleString()}🪙\n\nПодтвердите покупку:`,
      { parse_mode: "HTML", reply_markup: confirmPurchaseKeyboard(itemId).reply_markup }
    );
    await ctx.answerCbQuery();
  });

  bot.action(/shop_confirm_(\d+)/, async (ctx) => {
    if (!ctx.from) return;
    const itemId = parseInt(ctx.match[1]!);

    const result = await purchaseItem(ctx.from.id, itemId);

    if (!result.success) {
      await ctx.answerCbQuery(`❌ ${result.reason}`, { show_alert: true });
      return;
    }

    const item = result.item!;

    if (item.type === "case") {
      // Find the newly created inventory item
      const [newInv] = await db
        .select()
        .from(inventoryItemsTable)
        .where(and(eq(inventoryItemsTable.userId, ctx.from.id), eq(inventoryItemsTable.itemId, item.id), eq(inventoryItemsTable.isActive, true)))
        .orderBy(desc(inventoryItemsTable.id))
        .limit(1);

      await ctx.editMessageText(
        `✅ <b>Куплено!</b>\n\n${item.emoji} <b>${escapeHtml(item.name)}</b>\n\nОткрыть сейчас или сохранить в инвентарь?`,
        { parse_mode: "HTML", reply_markup: newInv ? openNowKeyboard(newInv.id).reply_markup : undefined }
      );
    } else {
      await ctx.editMessageText(
        `✅ <b>Покупка успешна!</b>\n\n${item.emoji} <b>${escapeHtml(item.name)}</b>\n\nПредмет добавлен в /inventory`,
        { parse_mode: "HTML" }
      );
    }
    await ctx.answerCbQuery("✅ Куплено!");
  });

  bot.action("shop_close", async (ctx) => {
    await ctx.deleteMessage().catch(() => {});
    await ctx.answerCbQuery();
  });

  bot.action(/shop_page_(\d+)/, async (ctx) => {
    await ctx.answerCbQuery();
  });

  bot.action("noop", async (ctx) => {
    await ctx.answerCbQuery();
  });

  // /inventory
  bot.command("inventory", async (ctx) => {
    if (!ctx.from) return;
    await getOrCreateUser(ctx.from);

    const items = await getUserInventory(ctx.from.id);

    if (!items.length) {
      await ctx.replyWithHTML(
        "🎒 <b>Инвентарь пуст</b>\n\nПосетите /shop чтобы купить предметы."
      );
    }

    let text = "🎒 <b>Ваш инвентарь:</b>\n\n";
    items.forEach((entry, i) => {
      const { inv, item } = entry;
      const expires = inv.expiresAt ? ` (до ${new Date(inv.expiresAt).toLocaleDateString("ru-RU")})` : "";
      text += `${i + 1}. ${item.emoji} <b>${escapeHtml(item.name)}</b>${expires} — ID: ${inv.id}\n`;
    });

    text += `\n<i>Команды: /use [ID] | /sell [ID] | /gift [ID] @user</i>`;
    await ctx.replyWithHTML(text);
  });

  // /use [inventory_item_id]
  bot.command("use", async (ctx) => {
    if (!ctx.from) return;
    const args = (ctx.message as any).text.split(" ");
    const invId = parseInt(args[1]);
    if (isNaN(invId)) { await ctx.reply("Использование: /use <ID предмета из инвентаря>"); return; }

    const items = await getUserInventory(ctx.from.id);
    const entry = items.find((e) => e.inv.id === invId);

    if (!entry) { await ctx.reply("❌ Предмет не найден в вашем инвентаре."); return; }

    await ctx.replyWithHTML(
      `✅ Предмет активирован: ${entry.item.emoji} <b>${escapeHtml(entry.item.name)}</b>\n\n${escapeHtml(entry.item.description)}`
    );
  });

  // /sell [inventory_item_id]
  bot.command("sell", async (ctx) => {
    if (!ctx.from) return;
    const args = (ctx.message as any).text.split(" ");
    const invId = parseInt(args[1]);
    if (isNaN(invId)) { await ctx.reply("Использование: /sell <ID предмета из инвентаря>"); return; }

    const result = await sellItem(ctx.from.id, invId);

    if (!result.success) { await ctx.reply(`❌ ${result.reason}`); return; }

    await ctx.replyWithHTML(
      `💰 Продано! Получено: <b>+${result.refund}🪙</b>`
    );
  });

  // /gift [inventory_item_id] @user
  bot.command("gift", async (ctx) => {
    if (!ctx.from) return;
    const args = (ctx.message as any).text.split(" ").slice(1);
    const invId = parseInt(args[0]);
    const targetUsername = args[1]?.replace("@", "");

    if (isNaN(invId) || !targetUsername) {
      await ctx.reply("Использование: /gift [ID] @username"); return;
    }

    const items = await getUserInventory(ctx.from.id);
    const entry = items.find((e) => e.inv.id === invId);
    if (!entry) { await ctx.reply("❌ Предмет не найден в вашем инвентаре."); return; }

    const [targetUser] = await db.select().from(usersTable).where(eq(usersTable.username, targetUsername)).limit(1);
    if (!targetUser) { await ctx.reply("❌ Пользователь не найден."); return; }
    if (targetUser.id === ctx.from.id) { await ctx.reply("❌ Нельзя подарить себе."); return; }

    // Transfer item
    await db.update(inventoryItemsTable).set({ userId: targetUser.id }).where(eq(inventoryItemsTable.id, invId));

    const targetName = escapeHtml([targetUser.firstName, targetUser.lastName].filter(Boolean).join(" "));
    await ctx.replyWithHTML(
      `🎁 Подарок отправлен!\n${entry.item.emoji} <b>${escapeHtml(entry.item.name)}</b> → ${targetName}`
    );

    try {
      const senderName = escapeHtml([ctx.from.first_name, ctx.from.last_name].filter(Boolean).join(" "));
      await ctx.telegram.sendMessage(
        targetUser.id,
        `🎁 <b>${senderName}</b> подарил вам: ${entry.item.emoji} <b>${escapeHtml(entry.item.name)}</b>! Проверьте /inventory`,
        { parse_mode: "HTML" }
      );
    } catch { /* OK */ }

    await logAction({ actorId: ctx.from.id, targetId: targetUser.id, action: "gift_item", details: { itemId: entry.item.id, itemName: entry.item.name } });
  });
}
