// 共用美術工具：勢力配色與武將畫像。
import { ALL_FACTIONS as FACTIONS, NEUTRAL_COLOR, MAP_W, MAP_H } from './data.js';
import { drawPortrait } from './portrait.js';
import { PAINTED } from './portraitlist.js';
export { MAP_W, MAP_H };

const FAC = new Map(FACTIONS.map(f => [f.id, f]));   // 繪圖迴圈會大量查詢，用 Map 避免線性搜尋
export const facColor = id => FAC.get(id)?.color || NEUTRAL_COLOR;
export const facDark = id => FAC.get(id)?.dark || '#5a5246';
export const FAC_GLYPH = { cao: '曹', liu: '劉', sun: '孫', yuans: '袁', yuanh: '術', dong: '董', gong: '瓚', biao: '表', tao: '陶', yan: '益', ma: '馬', zl: '魯', lu: '呂', tan: '譚' };

// ---------- 武將頭像：優先使用 AI 繪製的厚塗畫像，否則程式繪製 ----------
const portraitCache = new Map();
export function portrait(g, factionId) {
  const key = `${g.id}:${factionId || ''}`;
  if (portraitCache.has(key)) return portraitCache.get(key);
  const url = PAINTED.has(g.name) ? `img/portraits/${encodeURIComponent(g.name)}.webp` : drawPortrait(g, facColor(factionId), facDark(factionId)).toDataURL();
  portraitCache.set(key, url);
  return url;
}
