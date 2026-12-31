# 烘焙結果 → 遊戲用檔案（img/rt3d/<name>-*）
import sys, shutil, numpy as np
from PIL import Image
D, OUT, N = sys.argv[1], sys.argv[2], sys.argv[3]
al = np.asarray(Image.open(D + '/albedo.png').convert('RGB')).astype(np.float32)
mt = np.asarray(Image.open(D + '/metal.png').convert('L')).astype(np.float32)[..., None] / 255
# 金屬的底色要亮（金屬靠反射環境上色）；烘出來的鐵色是給非金屬用的暗色
# 烘焙時射線常打到甲片縫，金屬遮罩有破洞：暗而無彩度的像素也當成鐵
mx, mn = al.max(-1, keepdims=True), al.min(-1, keepdims=True)
mt = np.maximum(mt, ((mx < 70) & (mx - mn < 14)).astype(np.float32))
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
for f in ('mesh', 'vat-pos', 'vat-nrm'): shutil.copy(f'{D}/{f}.bin', f'{OUT}/{N}-{f}.bin')
shutil.copy(f'{D}/meta.json', f'{OUT}/{N}-meta.json')
import os
if os.path.isdir(D + '/lod1'):
    for f in ('mesh', 'vat-pos', 'vat-nrm'): shutil.copy(f'{D}/lod1/{f}.bin', f'{OUT}/{N}1-{f}.bin')
    shutil.copy(f'{D}/lod1/meta.json', f'{OUT}/{N}1-meta.json')
