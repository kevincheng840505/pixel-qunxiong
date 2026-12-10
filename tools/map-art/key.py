import sys, numpy as np
from PIL import Image, ImageFilter
def key(src, dst, size):
    a = np.asarray(Image.open(src).convert('RGB')).astype(np.float32)
    r, g, b = a[...,0], a[...,1], a[...,2]
    gex = g - np.maximum(r, b)                    # greenness
    alpha = np.clip(1 - (gex - 25) / 60, 0, 1)    # >85 fully transparent
    # despill
    g2 = np.where(gex > 0, np.maximum(r, b) + gex * 0.15, g)
    out = np.dstack([r, np.minimum(g, g2), b, alpha * 255]).astype(np.uint8)
    im = Image.fromarray(out, 'RGBA')
    im = im.crop(im.getbbox())
    im.thumbnail((size, size), Image.LANCZOS)
    im.save(dst, quality=90, method=6)
for spec in sys.argv[1:]:
    s, d, z = spec.split(':'); key(s, d, int(z))
