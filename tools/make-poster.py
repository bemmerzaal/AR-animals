"""Maakt de poster: QR-code, print-pdf en het AR-doel in één keer.

python3 tools/make-poster.py https://jouw-adres.nl/
Nodig: pip install numpy scipy pillow segno fonttools brotli matplotlib trimesh
"""
import io
import json
import os
import sys
import time

import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
import numpy as np
import segno
import trimesh
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import gaussian_filter

URL = sys.argv[1] if len(sys.argv) > 1 else 'https://bemmerzaal.github.io/AR-animals/'
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
W, H = 1800, 2400
BONE, INK, SIGNAL = (242, 239, 223), (28, 42, 34), (238, 127, 45)


def font(size, weight):
    f = TTFont(f'{ROOT}/node_modules/@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-wght-normal.woff2')
    f = instantiateVariableFont(f, {'wght': weight})
    f.flavor = None
    b = io.BytesIO()
    f.save(b)
    b.seek(0)
    return ImageFont.truetype(b, size)


# Hoogtelijnen: grillig en contrastrijk, zodat de camera overal houvast vindt
rng = np.random.default_rng(12)
g = gaussian_filter(rng.normal(size=(600, 450)), 38, mode='wrap')
g = g / g.std() + .45 * (lambda q: q / q.std())(gaussian_filter(rng.normal(size=(600, 450)), 14, mode='wrap'))
fig = plt.figure(figsize=(W / 200, H / 200), dpi=200)
ax = fig.add_axes([0, 0, 1, 1])
lv = np.linspace(g.min(), g.max(), 30)
ax.contourf(g, levels=[lv[0], np.percentile(g, 26)], colors=['#cfd3b8'], extend='neither')
ax.contourf(g, levels=[np.percentile(g, 86), lv[-1]], colors=['#1c2a22'])
ax.contour(g, levels=lv, colors='#1c2a22', linewidths=[2.4 if i % 5 == 0 else 1.0 for i in range(30)])
ax.contour(g, levels=[q for q in lv if q > np.percentile(g, 86)], colors='#f2efdf', linewidths=1.2)
ax.set_xlim(0, 449)
ax.set_ylim(0, 599)
ax.axis('off')
fig.patch.set_facecolor('#f2efdf')
buf = io.BytesIO()
fig.savefig(buf, dpi=200, facecolor=fig.get_facecolor())
img = Image.open(buf).convert('RGB').resize((W, H))


def animal(name, width, flip=False, top=False):
    """Silhouet uit het 3D-model zelf."""
    m = trimesh.load(f'{ROOT}/public/animals/{name}.glb', force='mesh')
    v = m.vertices[:, [2, 0 if top else 1]].copy()
    if flip:
        v[:, 0] *= -1
    v -= v.min(0)
    k = width * 2 / v[:, 0].max()
    v *= k
    h = int(v[:, 1].max()) + 40
    im = Image.new('L', (width * 2 + 40, h), 0)
    d = ImageDraw.Draw(im)
    for t in v[m.faces]:
        d.polygon([(x + 20, h - 20 - y) for x, y in t], fill=255, outline=255)
    return im.resize((im.width // 2, im.height // 2), Image.LANCZOS)


def place(name, x, y, width, color=INK, **k):
    """x midden, y onderkant."""
    a = animal(name, width, **k)
    halo = a.filter(__import__('PIL.ImageFilter', fromlist=['x']).MaxFilter(17))
    at = (x - a.width // 2, y - a.height)
    img.paste(Image.new('RGB', a.size, BONE), at, halo)
    img.paste(Image.new('RGB', a.size, color), at, a)


place('giraffe', 1450, 1040, 460, flip=True)
place('elephant', 560, 1040, 800)
place('lioness', 1130, 1130, 440, SIGNAL)
place('orca', 1300, 2300, 820, flip=True)
place('turtle', 340, 2340, 400, top=True)
place('shark', 285, 1830, 470)
place('zebra', 260, 1420, 380)
place('polarbear', 1510, 1480, 440, flip=True)

d = ImageDraw.Draw(img)
qr = segno.make(URL, error='m')
n = qr.symbol_size(border=3)[0]
cell = 660 // n
S = n * cell
qx, qy = W // 2 - S // 2, 1240
d.rectangle([qx, qy, qx + S - 1, qy + S - 1], fill=(255, 255, 255))
for r, row in enumerate(qr.matrix_iter(border=3)):
    for c, bit in enumerate(row):
        if bit:
            d.rectangle([qx + c * cell, qy + r * cell, qx + (c + 1) * cell - 1, qy + (r + 1) * cell - 1], fill=INK)
d.rectangle([0, 0, W, 330], fill=BONE)
d.text((90, 66), 'Wildspoor', font=font(166, 620), fill=INK)
d.text((1060, 104), 'Scan de code. Houd je\ntelefoon boven de poster.', font=font(56, 450), fill=INK, spacing=12)

pub = f'{ROOT}/public'
img.save(f'{pub}/poster.png', optimize=True)
img.save(f'{pub}/poster.pdf', resolution=W / 8.0)

# AR-doel in het formaat van de 8th Wall-engine
out = f'{pub}/target'
os.makedirs(out, exist_ok=True)
img.resize((480, 640), Image.LANCZOS).convert('L').save(f'{out}/poster_luminance.jpg', quality=92)
now = int(time.time() * 1000)
json.dump({
    'imagePath': 'target/poster_luminance.jpg', 'metadata': None, 'name': 'poster', 'type': 'PLANAR',
    'properties': {'top': 0, 'left': 0, 'width': W, 'height': H, 'isRotated': False, 'originalWidth': W, 'originalHeight': H},
    'resources': {'originalImage': 'poster_luminance.jpg', 'croppedImage': 'poster_luminance.jpg', 'thumbnailImage': 'poster_luminance.jpg', 'luminanceImage': 'poster_luminance.jpg'},
    'created': now, 'updated': now,
}, open(f'{out}/poster.json', 'w'), indent=2)
print('Poster gemaakt voor', URL)
