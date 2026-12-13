import { initTitle } from './ui.js';
initTitle();

// 可「加入主畫面」並離線遊玩（只在 https 或 localhost 註冊；?debug 測試時不註冊以免快取干擾）
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost') && !location.search.includes('debug')) {
  addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
