import { Markup } from "telegraf";

export const adminPanelKeyboard = Markup.inlineKeyboard([
  [
    Markup.button.callback("👮 Список админов", "admin_list"),
    Markup.button.callback("🔗 Создать ссылку", "admin_genlink"),
  ],
  [
    Markup.button.callback("📜 Ссылки", "admin_links"),
    Markup.button.callback("📊 Логи", "admin_logs"),
  ],
  [
    Markup.button.callback("⚙️ Настройки бота", "admin_settings"),
    Markup.button.callback("❌ Закрыть", "admin_close"),
  ],
]);

export const moderationPanelKeyboard = Markup.inlineKeyboard([
  [
    Markup.button.callback("⚠️ Предупреждения", "mod_warnings"),
    Markup.button.callback("🔇 Муты", "mod_mutes"),
  ],
  [
    Markup.button.callback("🚫 Баны", "mod_bans"),
    Markup.button.callback("📋 Репорты", "mod_reports"),
  ],
  [Markup.button.callback("❌ Закрыть", "mod_close")],
]);
