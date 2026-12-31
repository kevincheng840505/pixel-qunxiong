# 烘焙結果 → 遊戲用檔案（img/rt3d/<name>-*）
import sys, os, shutil, numpy as np
from PIL import Image
D, OUT, N = sys.argv[1], sys.argv[2], sys.argv[3]
GUESS = 'nometal' not in sys.argv[4:]   # 衝車等木造物：不要把暗色木頭猜成鐵
def textures(D, OUT, N):
    al = np.asarray(Image.open(D + '/albedo.png').convert('RGB')).astype(np.float32)
    mt = np.asarray(Image.open(D + '/metal.png').convert('L')).astype(np.float32)[..., None] / 255
    # 金屬的底色要亮（金屬靠反射環境上色）；烘出來的鐵色是給非金屬用的暗色
    # 烘焙時射線常打到甲片縫，金屬遮罩有破洞：暗而無彩度的像素也當成鐵
    mx, mn = al.max(-1, keepdims=True), al.min(-1, keepdims=True)
    if GUESS: mt = np.maximum(mt, ((mx < 70) & (mx - mn < 14)).astype(np.float32))
    Image.fromarray((mt[..., 0] * 255).astype(np.uint8)).save(D + '/metal2.png')
    ao = np.asarray(Image.open(D + '/ao.png').convert('L')).astype(np.float32)[..., None] / 255
    # 鐵甲：烘出來的顏色雜亂（甲片縫、繫繩混進來），改成乾淨的鐵灰，甲片起伏交給法線與 AO
    iron = np.array([128, 124, 116], np.float32) * (0.5 + 0.5 * ao)
    al = al * (1 - mt) + iron * mt
    Image.fromarray(np.clip(al, 0, 255).astype(np.uint8)).save(f'{OUT}/{N}-albedo.webp', quality=86)
    Image.open(D + '/normal.png').convert('RGB').save(f'{OUT}/{N}-normal.webp', quality=92)
    ch = [Image.open(D + f'/{k}.png').convert('L') for k in ('ao', 'rough', 'metal2')]
    r = np.asarray(ch[1]).astype(np.float32); r = r * (1 - mt[..., 0]) + 0.42 * 255 * mt[..., 0]; ch[1] = Image.fromarray(r.astype(np.uint8))
    Image.merge('RGB', ch).save(f'{OUT}/{N}-orm.webp', quality=90)

textures(D, OUT, N)
if os.path.exists(D + '/lod1/albedo.png'): textures(D + '/lod1', OUT, N + '1')
for f in ('mesh', 'vat-pos', 'vat-nrm'): shutil.copy(f'{D}/{f}.bin', f'{OUT}/{N}-{f}.bin')
shutil.copy(f'{D}/meta.json', f'{OUT}/{N}-meta.json')
import os
if os.path.isdir(D + '/lod1'):
    for f in ('mesh', 'vat-pos', 'vat-nrm'): shutil.copy(f'{D}/lod1/{f}.bin', f'{OUT}/{N}1-{f}.bin')
    shutil.copy(f'{D}/lod1/meta.json', f'{OUT}/{N}1-meta.json')

# ---------- 頂點動畫壓縮：一張 RGBA16UI（位置量化到包圍盒、法線八面體編碼），不留空位；走/跑隔格取 ----------
import json as _j
def pack_vat(src, dst):
    m = _j.load(open(src + '/meta.json')); NV, W, R = m['nv'], m['w'], m['rpf']
    P = np.fromfile(src + '/vat-pos.bin', np.float16).reshape(-1, R * W, 4)[:, :NV, :3].astype(np.float32)
    Nn = np.fromfile(src + '/vat-nrm.bin', np.uint8).reshape(-1, R * W, 4)[:, :NV, :3].astype(np.float32) / 255 * 2 - 1
    keep, clips, row = [], {}, 0
    for name, c in m['clips'].items():
        idx = list(range(c['row'], c['row'] + c['n']))
        step = 2 if name in ('walk', 'run') and c['fps'] >= 30 else 1
        idx = idx[::step]; keep += idx
        clips[name] = {'row': row, 'n': len(idx), 'fps': c['fps'] / step, 'loop': c['loop']}; row += len(idx)
    P, Nn = P[keep], Nn[keep]
    lo, hi = P.reshape(-1, 3).min(0) - 0.001, P.reshape(-1, 3).max(0) + 0.001
    q = np.round((P - lo) / (hi - lo) * 65535).astype(np.uint16)
    n = Nn / np.maximum(1e-6, np.abs(Nn).sum(-1, keepdims=True))
    ox, oy = n[..., 0].copy(), n[..., 1].copy(); neg = n[..., 2] < 0
    ox[neg] = (1 - np.abs(n[..., 1][neg])) * np.sign(n[..., 0][neg] + 1e-9); oy[neg] = (1 - np.abs(n[..., 0][neg])) * np.sign(n[..., 1][neg] + 1e-9)
    e = lambda v: np.clip(np.round((v * 0.5 + 0.5) * 255), 0, 255).astype(np.uint16)
    a = (e(ox) << 8) | e(oy)
    out = np.concatenate([q, a[..., None]], -1).astype('<u2')
    out.tofile(dst + '-vat.bin')
    mm = {k: m[k] for k in ('nv', 'nvert', 'nidx', 'idx32', 'tris')}
    mm.update({'w': NV, 'frames': row, 'clips': clips, 'lo': lo.round(4).tolist(), 'hi': hi.round(4).tolist(), 'fmt': 'u16'})
    _j.dump(mm, open(dst + '-meta.json', 'w'), indent=1)
    for f in ('vat-pos', 'vat-nrm'):
        if os.path.exists(f'{dst}-{f}.bin'): os.remove(f'{dst}-{f}.bin')
    print('VAT', dst, row, 'frames', out.nbytes // 1024, 'KB')
pack_vat(D, f'{OUT}/{N}')
if os.path.isdir(D + '/lod1'): pack_vat(D + '/lod1', f'{OUT}/{N}1')
