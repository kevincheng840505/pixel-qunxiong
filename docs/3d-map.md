# 3D 地圖（已移除）

遊戲地圖一律使用寫實 2D（`js/inkmap.js`＋`js/terramap.js`）。原本的 3D 地圖從未啟用，卻會讓瀏覽器多下載 three.js、模型與高度圖，因此整組移出：

- `js/map3d.js`（含高／中／低畫質 `QUALITY` 設定）
- `js/vendor/`：three.js、GLTFLoader、BufferGeometryUtils、meshopt_decoder
- `img/models/`：城池、關、港、村落、部隊模型
- `img/map/height.png`：地形高度圖
- `js/ui.js` 的 `is3d()` 分支、`js/inkmap.js` 的 `drawOverlay()`、`index.html` 的 `#map3d` 畫布

保留：`img/map/shanshui.webp` 是小地圖底圖（`js/terramap.js`），**不可刪除**。`tools/` 內的建模與烘焙腳本也保留（不會被網頁載入）。

## 要恢復時

最後含有 3D 的 commit 是 `953e1cc`：

```bash
git checkout 953e1cc -- js/map3d.js js/vendor img/models img/map/height.png
git diff 953e1cc -- js/ui.js js/inkmap.js index.html css/style.css   # 對照要接回的分支
```

素材也可重新產生：高度圖用 `tools/export_geo.mjs`＋`tools/bake_shanshui.py`，模型用 `tools/build_models.sh`。`tools/bake_shanshui.py` 仍會輸出 `height.png`，2D 版用不到，不要提交。
