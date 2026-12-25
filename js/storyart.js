// 已有插圖（img/story/<事件 id>.webp）的歷史劇情；不在此列者只顯示文字。
// 由 tools/gen_story_art.py 生成圖片後更新。
export const STORY_ART = new Set([]);
export const storyArt = id => (STORY_ART.has(id) ? `img/story/${id}.webp` : null);
