"""寫實 2D 地圖素材（Gemini）：
1. 把 img/map/relief.webp 放大成 2752×1536 存為 tools/map-art/relief_ref.png
2. GEMINI_API_KEY=... python3 tools/map-art/gen.py tools/map-art/jobs.json   → tools/map-art/out/*.png
3. 大地圖縮成 4096×2560 存 img/map/painted.webp；圖示用 key.py 綠幕去背：
   python3 tools/map-art/key.py out/city-L1.png:img/sprites/city-L1.webp:256 ..."""
import os, sys, json, base64, urllib.request, concurrent.futures as cf
S = os.path.dirname(os.path.abspath(__file__))
def gen(job):
    name, model, prompt, ar, ref, size = job
    parts = [{"text": prompt}]
    if ref: parts.insert(0, {"inlineData": {"mimeType": "image/png", "data": base64.b64encode(open(os.path.join(S, ref), "rb").read()).decode()}})
    ic = {"aspectRatio": ar}
    if size: ic["imageSize"] = size
    body = {"contents": [{"parts": parts}], "generationConfig": {"responseModalities": ["IMAGE"], "imageConfig": ic}}
    req = urllib.request.Request(f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
        data=json.dumps(body).encode(), headers={"Content-Type": "application/json", "x-goog-api-key": os.environ["GEMINI_API_KEY"]})
    err = None
    for _ in range(2):
        try:
            r = json.load(urllib.request.urlopen(req, timeout=300))
            for p in r["candidates"][0]["content"]["parts"]:
                if "inlineData" in p:
                    open(f"{S}/out/{name}.png", 'wb').write(base64.b64decode(p["inlineData"]["data"])); return name, 'ok'
            err = str(r)[:300]
        except Exception as e: err = getattr(e, 'read', lambda: b'')()[:300] or e
    return name, f'FAIL {err}'
jobs = json.load(open(sys.argv[1]))
os.makedirs(f"{S}/out", exist_ok=True)
with cf.ThreadPoolExecutor(6) as ex:
    for n, st in ex.map(gen, jobs): print(st, n, flush=True)
