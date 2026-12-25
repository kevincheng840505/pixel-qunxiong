// 已有插圖（img/story/<事件 id>.webp）的歷史劇情；不在此列者只顯示文字。
// 目前還沒有插圖；加入圖片後把事件 id 列在這裡。
export const STORY_ART = new Set([]);
export const storyArt = id => (STORY_ART.has(id) ? `img/story/${id}.webp` : null);
