"""用 Gemini 生成歷史劇情插圖（16:9 橫幅）。
用法：GEMINI_API_KEY=... python3 tools/gen_story_art.py [事件 id ...]
不帶參數時只生成 img/story/ 尚缺的事件。畫面描述在 tools/story-art-prompts.json。
生成後記得把新的 id 加進 js/storyart.js。需要 Pillow。"""
import os, sys, json, base64, io, urllib.request, concurrent.futures as cf
from PIL import Image
MODEL = 'gemini-3.1-flash-image'
STYLE = ("Original historical illustration, semi-realistic digital painting with soft painterly brushwork, cinematic wide 16:9 composition, "
"dramatic lighting, atmospheric depth with mist and smoke, muted earthy palette with one strong accent colour. "
"Chinese Eastern Han dynasty and Three Kingdoms era (2nd to 3rd century): period armour, robes, banners and architecture. "
"Faces small or turned away, no close-up portraits. No text, no letters, no calligraphy, no watermark, no frame, no border. Scene: ")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DESC = json.load(open(os.path.join(ROOT, 'tools/story-art-prompts.json'), encoding='utf-8'))
OUT = os.path.join(ROOT, 'img/story')

def gen(eid):
    body = {"contents": [{"parts": [{"text": STYLE + DESC[eid]}]}],
            "generationConfig": {"responseModalities": ["IMAGE"], "imageConfig": {"aspectRatio": "16:9"}}}
    req = urllib.request.Request(f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent",
        data=json.dumps(body).encode(), headers={"Content-Type": "application/json", "x-goog-api-key": os.environ["GEMINI_API_KEY"]})
    err = None
    for _ in range(3):
        try:
            r = json.load(urllib.request.urlopen(req, timeout=180))
            for p in r["candidates"][0]["content"]["parts"]:
                if "inlineData" in p:
                    im = Image.open(io.BytesIO(base64.b64decode(p["inlineData"]["data"]))).convert('RGB')
                    im.resize((960, 540), Image.LANCZOS).save(f"{OUT}/{eid}.webp", quality=80, method=6)
                    return eid, 'ok'
        except Exception as e:
            err = e
    return eid, f'FAIL {err}'

if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    ids = sys.argv[1:] or [n for n in DESC if not os.path.exists(f"{OUT}/{n}.webp")]
    with cf.ThreadPoolExecutor(4) as ex:
        for n, st in ex.map(gen, ids): print(st, n)
