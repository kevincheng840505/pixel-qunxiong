// 平衡性常數：反雪球、缺糧、隨機事件的數值集中在這裡，調參只改這個檔。
// 改完用 node tests/balance.mjs 看分佈（用法見該檔開頭）。

// ---------- 軍令：隨城數邊際遞減 ----------
export const ORDERS = {
  base: 3,
  chaPer: 40,                             // 君主德每 40 點 +1
  citySteps: [3, 6, 10, 15, 21, 28],      // 城池數達到每一級 +1（原本固定每 3 城 +1）
  max: 10,
};

// ---------- 缺糧：連續月數越長越重（超出表長用最後一格） ----------
export const FAMINE = {
  troopLoss: [0.04, 0.06, 0.08, 0.10],    // 各城兵力損失比例（第一個月與原規則相同）
  orderLoss: [1, 2, 3, 4],                // 各城民心損失
};
export const famineAt = (table, months) => table[Math.min(table.length, Math.max(1, months)) - 1];

// ---------- 一家獨大：鄰近勢力彼此靠攏、夾擊領先者 ----------
export const DOMINANCE = {
  ratio: 1.5,            // 據點數或兵力達第二名的幾倍算領先（另一項也須不落後）
  playerRatio: 1.4,      // 領先者是玩家時的門檻
  minCities: 8,          // 據點少於此數不算（避免開局誤判）
  needMul: 0.88,         // 進攻領先者所需兵力倍率（越低越敢打）
  attackBonus: 0.3,      // 進攻領先者的評分加成
  pincerBonus: 0.15,     // 目標每多一家敵對勢力接壤（可夾擊）再加
  pincerMax: 0.3,
  peerPenalty: 0.2,      // 鄰國互打的評分扣減
  pactPct: 25,           // 每月與另一鄰國靠攏的機率（%）
  pactRel: 10,           // 靠攏時的關係提升
  pactEnd: 6,            // 威脅解除後盟約改為停戰的月數
  peacePenalty: 15,      // 領先者求和、結盟的成功率扣減（百分點）
  proposalMul: 0.5,      // 鄰國主動向領先的玩家示好的機率倍率
  rallyRel: 10,          // 領先者是別人時，鄰國關係達此值就可能向玩家提議停戰
  rallyPct: 20,
};

// ---------- 隨機事件 ----------
export const EVENT = {
  playerPct: 10,         // 玩家每月發生機率（%）
  aiPct: 8,              // 每個電腦勢力每月發生機率（%）
  aiRichGold: 500,       // 電腦金多於此數才選花錢的選項
  bigRealm: 9,           // 城池達此數算大國：貪墨事件更常見
  smallRealm: 3,         // 城池少於等於此數算小國：流民、鄉勇更常來投
};
