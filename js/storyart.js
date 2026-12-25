// 已有插圖（img/story/<事件 id>.webp）的歷史劇情；不在此列者只顯示文字。
// 81 個事件都有圖，提示詞在 tools/story-art/prompts.json；新增圖片後把事件 id 列在這裡。
export const STORY_ART = new Set([
  'gegju', 'suanzao', 'huaxiong', 'sanying', 'qianfu', 'yuxi', 'jieqiao', 'zhaoyun', 'xianshan',
  'qingzhou', 'lianhuan', 'lijue', 'zhanglu', 'caosong', 'taoqian', 'lubu_yan', 'sunce', 'xuzhou_lost',
  'yuanmen', 'tianzi', 'wancheng', 'yuanshu_emp', 'baimen', 'zhujiu', 'yidai', 'yijing', 'tushan',
  'baima', 'qianli', 'xuyou', 'wuchao', 'ganning', 'liubiao', 'changban', 'shezhan', 'chibi',
  'jingnan', 'jiejing', 'zhaoqin', 'zhouyu', 'tongguan', 'ruchuan', 'luofeng', 'chengdu', 'weiwang',
  'xiaoyao', 'zhanglu_jiang', 'shizi', 'dingjun', 'hzwang', 'qijun', 'maicheng', 'caocao_d', 'cuanhan',
  'shudi', 'wuwang', 'zhangfei', 'yiling', 'baidi', 'nanman', 'qiqin', 'chushi', 'jieting',
  'kongcheng', 'wuzhang', 'gaoping', 'beifa', 'yinping', 'yanglu', 'wuwang_end',
  'xiaobawang', 'yuanshao_d', 'guojia', 'tanxi', 'xushu', 'sangu', 'jiangwei', 'wudi', 'mingdi',
  'zhonghui', 'jin',
]);
export const storyArt = id => (STORY_ART.has(id) ? `img/story/${id}.webp` : null);
