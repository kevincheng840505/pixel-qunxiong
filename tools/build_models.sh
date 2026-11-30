#!/bin/sh
# 重建建築模型：Blender 程式化建模 → gltfpack（meshopt 壓縮）→ img/models
# 需要：pip 版 bpy（PYTHONPATH 指到安裝處）、npx gltfpack
set -e
RAW=build/models_raw
mkdir -p "$RAW" img/models
python3 tools/blender_buildings.py "$RAW" "$@"
for f in "$RAW"/*.glb; do
  npx --yes gltfpack@0.22 -i "$f" -o "img/models/$(basename "$f")" -cc -kn -km >/dev/null
done
cp "$RAW/models.json" img/models/
du -sh img/models
