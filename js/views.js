// Экраны приложения (тёмный стиль «A»). Каждый возвращает HTML-строку; события — через data-action.
// Сами экраны — в своих файлах, здесь только оглавление для main.js.

export { topbar } from './view-kit.js';
export { homeView } from './views-home.js';
export { opsView, analyticsView } from './views-analytics.js';
export { moneyView } from './views-money.js';
export { settingsView, syncStatusText } from './views-settings.js';
export { weekView } from './plan-views.js';
