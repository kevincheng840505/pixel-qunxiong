// 已有插圖（img/story/<事件 id>.webp）的歷史劇情；不在此列者只顯示文字。
// 圖片全部由程式繪製：tools/story-art/paint.js，用 node tools/story-art/render.cjs 輸出並更新這份清單。
export const STORY_ART = new Set(['changban', 'chibi', 'sangu', 'sanying', 'wuchao', 'wuzhang']);
export const storyArt = id => (STORY_ART.has(id) ? `img/story/${id}.webp` : null);
