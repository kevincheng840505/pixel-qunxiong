"""即時會戰素材：把 Gemini 畫的兵、背景、地面整理成遊戲用的 webp，並寫出 js/rtart.js。

用法：python3 tools/rt-art/prep.py <來源資料夾>
來源資料夾放 rt-ji-walk.png 這類檔名（見 /mnt/project-files/design/即時會戰素材提示詞.md）。
兵的圖若不是透明底，會用 rembg 去背（需要 pip install rembg）。缺的檔案沿用 img/rt/ 裡現有的。
"""
import json, os, sys
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'img', 'rt')
# 兵種、動作；h = 行進圖在戰場上的高度（世界單位），其他動作照同一比例尺換算
KINDS = {'ji': 2.4, 'dao': 2.4, 'nu': 2.4, 'cav': 3.1, 'gen': 3.4, 'siege': 3.0}
POSES = {'ji': ['walk', 'attack', 'down'], 'dao': ['walk', 'attack', 'down'], 'nu': ['walk', 'attack', 'down'],
         'cav': ['run', 'attack', 'down'], 'gen': ['walk', 'attack', 'down'], 'siege': ['walk']}
MAXPX = 300   # 單張立繪最大邊長（像素）

_rembg = None
def cutout(im):
    global _rembg
    im = im.convert('RGBA')
    a = im.split()[3]
    if a.getextrema()[0] < 250:      # 已經有透明背景
        return im
    if _rembg is None:
        from rembg import new_session, remove
        _rembg = (new_session('isnet-general-use'), remove)
    return _rembg[1](im, session=_rembg[0])

def clean(im):
    a = im.split()[3].point(lambda v: 0 if v < 100 else min(255, int((v - 100) * 255 / 120)))
    im.putalpha(a)
    return im.crop(im.getbbox())

def main(src):
    os.makedirs(OUT, exist_ok=True)
    meta = {}
    for kind, H in KINDS.items():
        ref = None
        for pose in POSES[kind]:
            name = f'rt-{kind}-{pose}'
            out = os.path.join(OUT, name + '.webp')
            path = next((os.path.join(src, name + e) for e in ('.png', '.jpg', '.jpeg', '.webp') if os.path.exists(os.path.join(src, name + e))), None)
            if path:
                im = clean(cutout(Image.open(path)))
                src_h = im.height
                k = MAXPX / max(im.size)
                im = im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)
                im.save(out, 'WEBP', quality=86, method=6)
                print('立繪', name, im.size)
            elif os.path.exists(out):
                im = Image.open(out); src_h = None
            else:
                continue
            # 比例尺：同一兵種以行進圖原始高度為準（來源都是同樣構圖的方圖）
            if ref is None: ref = src_h or im.height
            h = H if pose == POSES[kind][0] else H * (src_h or im.height) / ref
            meta[name] = {'w': round(h * im.width / im.height, 3), 'h': round(h, 3)}
    for name, size in (('rt-bg-plain', 2560), ('rt-bg-hill', 2560), ('rt-bg-river', 2560), ('rt-bg-pass', 2560), ('rt-ground-dirt', 1024), ('rt-ground-grass', 1024)):
        path = next((os.path.join(src, name + e) for e in ('.png', '.jpg', '.jpeg', '.webp') if os.path.exists(os.path.join(src, name + e))), None)
        out = os.path.join(OUT, name + '.webp')
        if path:
            im = Image.open(path).convert('RGB'); k = size / im.width
            im.resize((size, round(im.height * k)), Image.LANCZOS).save(out, 'WEBP', quality=84, method=6)
            print('背景', name)
        if os.path.exists(out): meta[name] = {}
    js = '// 即時會戰立繪與背景（tools/rt-art/prep.py 產生，勿手改）\n// w/h：立繪在戰場上的寬高（世界單位），腳底對齊地面\nexport const RT_ART = ' + json.dumps(meta, ensure_ascii=False, indent=1) + ';\n'
    open(os.path.join(ROOT, 'js', 'rtart.js'), 'w').write(js)
    print('寫入 js/rtart.js，共', len(meta), '項')

if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else '.')
