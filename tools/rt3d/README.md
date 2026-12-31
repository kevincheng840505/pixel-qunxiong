# 即時會戰 3D 士兵（Blender 流程）

產出 `img/rt3d/<兵種>-*`：遊戲裡的寫實 3D 士兵（js/rt3d.js 載入，js/rtbattleui.js 使用）。

## 素材來源（馬以外都是 CC0）
- 人體：MakeHuman / MPFB 2（Blender 擴充）＋ makehuman_system_assets_cc0
- 布料、皮革、金屬貼圖與 HDRI：Poly Haven（放在 `~/w3d/tex/`，`hdri.hdr` = farmland_overcast）
- 馬："Horse" by sevketkabatas6153（Sketchfab，經 Objaverse），**CC BY 4.0，必須標註作者**。原骨架不用，`horse/horse.py` 重新綁骨架並手做步態。
- 動作：CMU Graphics Lab Motion Capture（BVH，sparse clone `meshula/cmu-mocap` 到 `~/mh/cmu`）

## 步驟（腳本假設工作目錄是 `~/w3d`）
```
B=blender   # Blender 5.3
cp tools/rt3d/*.py ~/w3d/ && cd ~/w3d
$B -b --python human.py                                   # 寫實人體＋game_engine 骨架 → human.blend
$B -b human.blend --python outfit2.py --python render.py -- out.png full 64 0     # 高模樣張
$B -b human.blend --python outfit2.py --python anim.py --python render.py --python sheet.py -- x.png full 8 0 attack 24 /tmp/a -1.3   # 動作接觸表
$B -b human.blend --python outfit2.py --python anim.py --python export.py -- ~/w3d/out   # 低模、烘焙、頂點動畫（約 6 分鐘）
python3 topack.py ~/w3d/out <repo>/img/rt3d ji
UNIT=dao $B -b human.blend --python outfit2.py --python anim.py --python export.py -- ~/w3d/out-dao && python3 topack.py ~/w3d/out-dao <repo>/img/rt3d dao
```

騎兵：
```
$B -b --python horse/horse.py                 # 馬：縮放、重綁 24 根骨頭（H_ 前綴）、慢步／奔馳／待機／倒地 → horse/horse.blend
$B -b human.blend --python cav.py --python cavsheet.py -- /tmp/cav run,attack,idle 0.3   # 騎兵接觸表
$B -b human.blend --python cav.py --python export.py -- ~/w3d/out-cav && python3 topack.py ~/w3d/out-cav <repo>/img/rt3d cav
```
`cav.py` 自己先跑 outfit2 與 anim，再載入馬、做低鞍（無馬鐙）與障泥，騎手每格跟著馬背起伏。export 烘焙時把馬移開 2.5 m 免得和站姿騎手重疊，輸出頂點動畫時再移回。

主將（白馬）與衝車：
```
GEN=1 $B -b human.blend --python cav.py --python export.py -- ~/w3d/out-gen && python fillmiss.py ~/w3d/out-gen --horse && python3 topack.py ~/w3d/out-gen <repo>/img/rt3d gen
$B -b --python ram.py -- ~/w3d/out-ram && python3 topack.py ~/w3d/out-ram <repo>/img/rt3d ram nometal   # 木造物不要猜鐵
```
`ram.py` 自成一檔：木架、實心木輪、生皮車棚、鐵頭撞木；骨架 root／四輪／撞木，自身烘焙（不用高低模）。

## 檔案
- `outfit2.py`：`UNIT=ji` 戟兵（預設）／`UNIT=dao` 刀盾兵（環首刀、紅漆木盾）／`UNIT=nu` 弩兵（木臂銅機漢弩）。漢代步兵——絳色袍、褲、行縢、履、札甲（甲片沿身體截面排列）、兜鍪、卜字戟。不加馬鐙或後代甲冑。
- `anim.py`：走、跑、待機用動捕（右臂固定握戟），刺擊、倒地是手調關鍵格。
- `export.py`：低模（近景約 4,600 面、遠景約 1,200 面）、一張 1024 烘焙貼圖（顏色／法線／AO＋粗糙＋金屬），
  動作烘成頂點動畫貼圖（每格每頂點的位置與法線，half float）。座標換成 three.js（x, z, −y），模型面向 +z。
- `topack.py`：轉成 webp、鐵甲底色整理、複製到 img/rt3d。

## 遊戲端
- 一個兵種一次繪製（InstancedBufferGeometry），每個兵只送位置、朝向、動作格數。
- `localStorage.pxqx.rt3d = 'off'` 可關掉 3D 兵，全用手繪立繪。
