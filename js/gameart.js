// 介面美術圖（Gemini 繪製，提示詞見 tools/game-art/prompts.md）：
// 寶物 img/items/<寶物 id>.webp、城內設施 img/bld/<設施 key>.webp、
// 劇本封面 img/scn/<劇本 id>.webp、結局 img/end/<win|lose|hero>.webp、標題 img/title.webp。
export const itemArt = id => `img/items/${id}.webp`;
export const bldArt = k => `img/bld/${k}.webp`;
// 假想劇本（英雄集結、隨機天下、飛將未亡）還沒有封面，先用標題畫
const SCN_ART = new Set(['190', '194', '200', '207', '219', '225', '234', '263']);
export const scnArt = id => (SCN_ART.has(id) ? `img/scn/${id}.webp` : 'img/title.webp');
export const endArt = k => `img/end/${k}.webp`;
export const artImg = (src, cls, size) => `<img class="${cls}" src="${src}" width="${size}" height="${size}" alt="" loading="lazy" decoding="async">`;
