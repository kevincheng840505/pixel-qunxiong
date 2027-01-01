// 示範模式的「鎖定參數」：之後每一組修改都不能動這裡（主角動作、鏡頭高度與焦距、物件位置的種子、時間軸）。
// 要換場景或鏡頭，另開新的設定，不要改這份。
export const LOCK = Object.freeze({
  seed: 20261231,          // 所有程序化擺放、變化都從這個種子來
  fps: 30, dur: 8,         // 時間軸：30 fps、8 秒、240 格；畫面一律由「第幾格」決定
  w: 1080, h: 1920,        // 9:16 直式
  hero: Object.freeze({ unit: 'ji', clip: 'walk', x: 0, z0: 0, scale: 0.75 }), // 戟兵，模型 1 單位 = 0.75 公尺
  cam: Object.freeze({ height: 1.9, back: 4.6, focal: 32, film: 35, pitchDeg: -6 }), // 正後方跟拍：高 1.9 m、後 4.6 m、焦距 32 mm（35 mm 片幅高）
  light: Object.freeze({ kind: 'overcast' }),
});

// 每一組修改一個開關（URL ?g1=0 關掉第一組）。新的一組只往後加。
export const GROUPS = [
  { key: 'g1', name: '第一組：程序化場景', note: '城門、城牆、門樓、橋、隍、樹、草、井、牛車、草棚、招牌…' },
  { key: 'g2', name: '第二組：PBR 材質', note: '基礎色＋法線＋粗糙度，地面世界座標採樣，只有裸鐵是金屬' },
];
