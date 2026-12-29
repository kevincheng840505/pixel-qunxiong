"""即時會戰素材：把 Gemini 畫的兵、背景、地面整理成遊戲用的 webp，並寫出 js/rtart.js。

用法：python3 tools/rt-art/prep.py <來源資料夾>
來源資料夾放 rt-ji-walk.png 這類檔名（見 /mnt/project-files/design/即時會戰素材提示詞.md）。
兵的圖若不是透明底，會用 rembg 去背（需要 pip install rembg）。缺的檔案沿用 img/rt/ 裡現有的。
有同名的 mp4（例如 rt-ji-walk.mp4）就改用影片：抽格、找出最順的一圈動作、逐格去背、
腳底對齊，存成一條橫排的動畫圖（img/rt/rt-ji-walk.webp，每格一樣大）。
"""
import json, os, subprocess, sys, tempfile
from PIL import Image, ImageChops, ImageStat

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'img', 'rt')
# 兵種、動作；h = 行進圖在戰場上的高度（世界單位），其他動作照同一比例尺換算
KINDS = {'ji': 2.4, 'dao': 2.4, 'nu': 2.4, 'cav': 3.1, 'gen': 3.4, 'siege': 3.0, 'tree': 9.0}
POSES = {'ji': ['walk', 'attack', 'down'], 'dao': ['walk', 'attack', 'down'], 'nu': ['walk', 'attack', 'down'],
         'cav': ['run', 'attack', 'down'], 'gen': ['walk', 'attack', 'down'], 'siege': ['walk'], 'tree': ['pine', 'broad']}
# 攻城、水戰的物件：名稱 → 在戰場上的寬度（世界單位），高度照圖的比例
PROPS = {'rt-gate': 17, 'rt-gate-broken': 17, 'rt-ladder': 7.5,
         'rt-ship-mengchong': 11, 'rt-ship-zouge': 9, 'rt-ship-louchuan': 16, 'rt-ship-fire': 8.5, 'rt-ship-wreck': 11}
# 城牆圖正面那一片（左上、左下、右下、右上，原圖 1152×864 座標）拉正成可以沿牆重複的牆面貼圖
WALL_FACE = (160, 250, 126, 486, 862, 772, 886, 478)
PROPPX = 440
MAXPX = 360   # 單張立繪最大邊長（像素）
ANIMPX = 220  # 動畫每格最大邊長：十支動畫、每支十幾格，要塞進手機也吃得下的圖集（4096 以內）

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

FPS = 12           # 抽格速度
LOOP = (8, 16)     # 一圈動作的格數範圍

def frames_of(mp4):
    d = tempfile.mkdtemp()
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', mp4, '-vf', f'fps={FPS}', os.path.join(d, 'f%03d.png')], check=True)
    return [Image.open(os.path.join(d, f)).convert('RGB') for f in sorted(os.listdir(d))]

def best_loop(fr):
    """找頭尾最像的一段（跳過開頭一秒，影片開頭常是靜止的起始圖）"""
    small = [f.resize((64, 64)).convert('L') for f in fr]
    diff = lambda a, b: ImageStat.Stat(ImageChops.difference(small[a], small[b])).mean[0]
    best = None
    for st in range(min(FPS, len(fr) // 3), len(fr)):
        for L in range(LOOP[0], LOOP[1] + 1):
            if st + L >= len(fr): break
            # 頭尾要像，中間要真的有動作
            sc = diff(st, st + L) - 0.15 * diff(st, st + L // 2) + 0.02 * L
            if best is None or sc < best[0]: best = (sc, st, L)
    _, st, L = best
    return fr[st:st + L]

def strip(mp4, out):
    fr = best_loop(frames_of(mp4))
    cut = []
    for f in fr:
        im = cutout(f)
        a = im.split()[3].point(lambda v: 0 if v < 100 else min(255, int((v - 100) * 255 / 120)))
        im.putalpha(a); cut.append(im)
    # 對齊：每格腳底（不透明區最下緣）與水平重心對到同一點
    boxes = [im.getbbox() for im in cut]
    def cx(im):
        a = im.split()[3].resize((im.width // 4, 1), Image.BOX)
        w = list(a.tobytes()); t = sum(w) or 1
        return sum(i * v for i, v in enumerate(w)) / t * 4
    anc = [(cx(im), b[3]) for im, b in zip(cut, boxes)]
    L = max(b[3] - b[1] for b in boxes)
    left = max(ax - b[0] for (ax, _), b in zip(anc, boxes)); right = max(b[2] - ax for (ax, _), b in zip(anc, boxes))
    cw, ch = int(left + right) + 2, L + 2
    k = ANIMPX / max(cw, ch)
    cw2, ch2 = max(1, round(cw * k)), max(1, round(ch * k))
    sheet = Image.new('RGBA', (cw2 * len(cut), ch2), (0, 0, 0, 0))
    for i, (im, (ax, ay)) in enumerate(zip(cut, anc)):
        cell = Image.new('RGBA', (cw, ch), (0, 0, 0, 0))
        cell.alpha_composite(im, (int(left - ax) + 1, int(ch - 1 - ay)))
        sheet.paste(cell.resize((cw2, ch2), Image.LANCZOS), (i * cw2, 0))
    sheet.save(out, 'WEBP', quality=84, method=6)
    # 人物本身高度（各格不透明區高度中位數）換算成格子高度的比例
    hs = sorted(b[3] - b[1] for b in boxes)
    return len(cut), hs[len(hs) // 2], ch, cw2 / ch2

def main(src):
    os.makedirs(OUT, exist_ok=True)
    meta = {}
    old = {}
    jsp = os.path.join(ROOT, 'js', 'rtart.js')
    if os.path.exists(jsp):
        t = open(jsp).read(); old = json.loads(t[t.index('= ') + 2:t.rindex(';')])
    for kind, H in KINDS.items():
        ref = None
        for pose in POSES[kind]:
            name = f'rt-{kind}-{pose}'
            out = os.path.join(OUT, name + '.webp')
            path = next((os.path.join(src, name + e) for e in ('.png', '.jpg', '.jpeg', '.webp') if os.path.exists(os.path.join(src, name + e))), None)
            mp4 = os.path.join(src, name + '.mp4')
            if os.path.exists(mp4):
                n, fig_h, cell_h, asp = strip(mp4, out)
                print('動畫', name, n, '格')
                # 影片的人物高度當作這個兵種的比例尺（同兵種的圖與影片構圖一樣）
                if ref is None: ref = fig_h
                fh = H if pose == POSES[kind][0] else H * fig_h / ref
                h = fh * cell_h / fig_h
                meta[name] = {'w': round(h * asp, 3), 'h': round(h, 3), 'n': n}
                if pose == POSES[kind][0]: meta[name]['src_h'] = fig_h
                continue
            if path:
                im = clean(cutout(Image.open(path)))
                src_h = im.height
                k = MAXPX / max(im.size)
                im = im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)
                im.save(out, 'WEBP', quality=86, method=6)
                print('立繪', name, im.size)
            elif name in old:
                # 這次沒給來源：沿用之前的檔案與尺寸（縮過的圖已失去原本的比例尺，不能重算）
                meta[name] = old[name]
                if ref is None and 'src_h' in old[name]: ref = old[name]['src_h']
                continue
            elif os.path.exists(out):
                im = Image.open(out); src_h = None
            else:
                continue
            # 比例尺：同一兵種以行進圖原始高度為準（來源都是同樣構圖的方圖）
            if ref is None: ref = src_h or im.height
            h = H if pose == POSES[kind][0] else H * (src_h or im.height) / ref
            meta[name] = {'w': round(h * im.width / im.height, 3), 'h': round(h, 3)}
            if src_h and pose == POSES[kind][0]: meta[name]['src_h'] = src_h   # 比例尺，之後只換部分圖時沿用
    for name, W in PROPS.items():
        path = next((os.path.join(src, name + e) for e in ('.png', '.jpg', '.jpeg', '.webp') if os.path.exists(os.path.join(src, name + e))), None)
        out = os.path.join(OUT, name + '.webp')
        if path:
            im = clean(cutout(Image.open(path)))
            k = PROPPX / max(im.size)
            im = im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)
            im.save(out, 'WEBP', quality=86, method=6)
            print('物件', name, im.size)
        elif name in old: meta[name] = old[name]; continue
        elif os.path.exists(out): im = Image.open(out)
        else: continue
        meta[name] = {'w': W, 'h': round(W * im.height / im.width, 3)}
    path = next((os.path.join(src, 'rt-wall' + e) for e in ('.png', '.jpg') if os.path.exists(os.path.join(src, 'rt-wall' + e))), None)
    out = os.path.join(OUT, 'rt-wall-face.webp')
    if path:
        im = Image.open(path).convert('RGB'); sx, sy = im.width / 1152, im.height / 864
        q = tuple(v * (sx if i % 2 == 0 else sy) for i, v in enumerate(WALL_FACE))
        im.transform((1024, 400), Image.QUAD, q, Image.BICUBIC).save(out, 'WEBP', quality=84, method=6)
        print('牆面', out)
    if os.path.exists(out): meta['rt-wall-face'] = {}
    for name, size in (('rt-bg-plain', 2560), ('rt-bg-hill', 2560), ('rt-bg-river', 2560), ('rt-bg-pass', 2560), ('rt-bg-siege', 2560), ('rt-bg-water', 2560), ('rt-ground-dirt', 1024), ('rt-ground-grass', 1024), ('rt-water', 1024)):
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
