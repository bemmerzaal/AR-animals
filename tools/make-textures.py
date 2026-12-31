"""Maakt alle naadloze texturen van de werelden. Draaien: python3 tools/make-textures.py"""
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy.ndimage import gaussian_filter
from scipy.spatial import cKDTree

OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'tex')
os.makedirs(OUT, exist_ok=True)
N = 1024
rng = np.random.default_rng(7)


def fbm(n=N, beta=2.0, lo=1, hi=None, stretch=(1, 1)):
    """Naadloze fractale ruis via het frequentiedomein, waarden 0..1."""
    fy = np.fft.fftfreq(n)[:, None] * n * stretch[1]
    fx = np.fft.fftfreq(n)[None, :] * n * stretch[0]
    f = np.hypot(fx, fy)
    amp = np.where(f >= lo, 1 / np.maximum(f, 1e-6) ** (beta / 2 + .5), 0)
    if hi:
        amp = np.where(f <= hi, amp, 0)
    x = np.fft.ifft2(np.fft.fft2(rng.normal(size=(n, n))) * amp).real
    a, b = np.percentile(x, [0.5, 99.5])
    return np.clip((x - a) / (b - a), 0, 1)


def worley(n=N, count=80, k=2):
    p = rng.random((count, 2)) * n
    yy, xx = np.mgrid[0:n, 0:n]
    d, i = cKDTree(p, boxsize=n).query(np.stack([xx.ravel(), yy.ravel()], 1), k=k)
    return d.reshape(n, n, k), i.reshape(n, n, k)


def ramp(t, stops):
    t = np.clip(t, 0, 1)
    xs = [s[0] for s in stops]
    return np.stack([np.interp(t, xs, [s[1][c] for s in stops]) for c in range(3)], -1)


def normal(h, strength):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    v = np.stack([-dx, dy, np.ones_like(h)], -1)
    v /= np.linalg.norm(v, axis=-1, keepdims=True)
    return (v * .5 + .5) * 255


def save(name, a, q=86):
    Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).save(f'{OUT}/{name}.webp', quality=q, method=6)


def pebbles(count, rmin, rmax):
    h = np.zeros((N, N))
    t = np.zeros((N, N))
    yy, xx = np.mgrid[-40:41, -40:41]
    for _ in range(count):
        cx, cy = rng.integers(0, N, 2)
        r = rmin + (rmax - rmin) * rng.random() ** 3
        a = rng.random() * np.pi
        u = (xx * np.cos(a) + yy * np.sin(a)) / r
        v = (-xx * np.sin(a) + yy * np.cos(a)) / (r * (.55 + .4 * rng.random()))
        d = np.clip(1 - u * u - v * v, 0, 1) ** .5
        iy, ix = np.ix_((np.arange(-40, 41) + cy) % N, (np.arange(-40, 41) + cx) % N)
        m = d * r > h[iy, ix]
        h[iy, ix] = np.where(m, d * r, h[iy, ix])
        t[iy, ix] = np.where(m & (d > 0), rng.random() * .8 + .2, t[iy, ix])
    return h, t


# Savannegrond: droge, rossige aarde met steentjes en verdorde sprieten
def soil():
    big, fine = fbm(beta=2.2), fbm(beta=.9, lo=8)
    ph, pt = pebbles(2600, 1.5, 11)
    h = big * .5 + fine * .28 + ph * .02
    col = ramp(big * .55 + fine * .45, [(0, (92, 62, 38)), (.45, (150, 108, 68)), (.75, (181, 139, 92)), (1, (205, 170, 120))])
    stone = ramp(pt, [(0, (110, 90, 70)), (1, (190, 168, 140))]) * (.75 + .25 * fine[..., None])
    col = np.where((ph > 0)[..., None], stone, col)
    im = Image.fromarray(np.clip(col, 0, 255).astype(np.uint8))
    d = ImageDraw.Draw(im)
    for _ in range(2600):
        x, y, a, l = rng.random() * N, rng.random() * N, rng.random() * 6.28, 6 + rng.random() * 26
        c = tuple(int(v) for v in np.array([198, 168, 104]) * (.65 + .45 * rng.random()))
        for ox in (-N, 0, N):
            for oy in (-N, 0, N):
                d.line([x + ox, y + oy, x + ox + np.cos(a) * l, y + oy + np.sin(a) * l], fill=c, width=1)
    col = np.asarray(im).astype(float)
    save('soil', col)
    save('soil_n', normal(h, 9))


# Zeezand met stroomribbels en schelpgruis
def sand():
    yy, xx = np.mgrid[0:N, 0:N] / N
    warp = fbm(beta=2.6, hi=12)
    ph1 = (yy * 11 + (warp - .5) * 2.2) * 2 * np.pi
    rip = (np.sin(ph1) * .5 + .5) ** 1.5
    fine = fbm(beta=.5, lo=20)
    h = rip * .7 + fine * .18
    col = ramp(rip * .4 + fine * .35 + warp * .25, [(0, (158, 138, 106)), (.5, (205, 186, 148)), (1, (238, 224, 192))])
    sh, st = pebbles(700, 1, 5)
    col = np.where((sh > 0)[..., None], ramp(st, [(0, (150, 120, 100)), (1, (250, 240, 225))]), col)
    save('sand', col)
    save('sand_n', normal(h + sh * .03, 7))


# Rots
def rock():
    w, _ = worley(count=46)
    w2, _ = worley(count=420)
    crack = np.clip((w[..., 1] - w[..., 0]) / 14, 0, 1)
    crack2 = np.clip((w2[..., 1] - w2[..., 0]) / 7, 0, 1)
    b, f = fbm(beta=1.9), fbm(beta=1, lo=6)
    h = b * .7 + f * .35 + crack * .16 + crack2 * .06
    col = ramp(b * .5 + f * .5, [(0, (70, 64, 58)), (.5, (128, 118, 106)), (1, (176, 164, 146))])
    col *= (.62 + .38 * crack)[..., None] * (.85 + .15 * crack2)[..., None]
    save('rock', col)
    save('rock_n', normal(h, 11))


# Sneeuw en ijs
def snow():
    b, f = fbm(beta=2.2), fbm(beta=.7, lo=14)
    drift = fbm(beta=2, stretch=(1, 4))
    h = drift * .6 + f * .12
    col = ramp(b * .3 + drift * .5 + f * .2, [(0, (196, 212, 228)), (.5, (232, 240, 247)), (1, (253, 254, 255))])
    save('snow', col)
    save('snow_n', normal(h, 6))


# Schors
def bark():
    b = fbm(beta=1.5, stretch=(1, .16), lo=1)
    f = fbm(beta=.8, lo=8)
    ridge = 1 - np.abs(b * 2 - 1)
    h = ridge ** 2 + f * .2
    col = ramp(b * .5 + f * .3 + .1, [(0, (52, 40, 31)), (.5, (108, 88, 68)), (1, (158, 136, 110))]) * (1.05 - .5 * ridge[..., None] ** 3)
    save('bark', col[::2, ::2])
    save('bark_n', normal(1 - h, 5)[::2, ::2])


# Koraalhuid: poliepjes
def polyp():
    w, _ = worley(count=1500)
    dots = np.clip(1 - w[..., 0] / 11, 0, 1)
    b = fbm(beta=2)
    g = 150 + 60 * b + 45 * dots
    save('polyp', np.stack([g, g, g], -1)[::2, ::2])
    save('polyp_n', normal(gaussian_filter(dots, 1.4, mode='wrap'), 7)[::2, ::2])


# Caustics: scherpe lichtlijnen, naadloos
def caustics():
    c = np.zeros((512, 512))
    for cnt, amp in ((36, 1.), (70, .6)):
        w, _ = worley(512, cnt)
        e = w[..., 1] - w[..., 0]
        c += amp * np.exp(-e / 5.5) + amp * .35 * np.exp(-e / 18)
    c = np.clip(c / c.max() * 1.5, 0, 1)
    save('caustics', np.stack([c * 255] * 3, -1), 80)


# Watergolfjes (alleen normaal)
def water():
    h = fbm(512, beta=2.4, lo=2) + .4 * fbm(512, beta=1.6, lo=8)
    save('water_n', normal(h, 7))


# Bladkaart acacia: fijn dubbelgeveerd blad
def leaf():
    S = 1024
    im = Image.new('RGBA', (S, S), (92, 108, 48, 0))
    d = ImageDraw.Draw(im)
    for _ in range(420):
        r = 400 * rng.random() ** .5
        a = rng.random() * 6.283
        x, y = S / 2 + r * np.cos(a), S / 2 + r * np.sin(a)
        ang, L = rng.random() * 6.283, 60 + rng.random() * 70
        tone = .6 + .55 * rng.random()
        base = np.array([112, 128, 58]) * tone if rng.random() > .12 else np.array([150, 138, 70]) * tone
        ca, sa = np.cos(ang), np.sin(ang)
        d.line([x, y, x + ca * L, y + sa * L], fill=(86, 70, 44, 255), width=3)
        for i in range(int(L / 6)):
            t = i * 6
            for s in (-1, 1):
                l = 17 * np.sin(np.pi * min(1, (t + 14) / (L + 14)) ** .8) + 5
                px, py = x + ca * t, y + sa * t
                ex, ey = px + (-sa * s * .9 + ca * .45) * l, py + (ca * s * .9 + sa * .45) * l
                c = tuple(int(v) for v in np.clip(base * (.85 + .3 * rng.random()), 0, 255)) + (255,)
                d.line([px, py, ex, ey], fill=c, width=5)
    im = im.resize((512, 512), Image.LANCZOS)
    a = np.asarray(im).copy()
    rgb = a[..., :3].astype(float)
    al = a[..., 3:].astype(float) / 255
    blur = gaussian_filter(rgb * al, (6, 6, 0)) / np.maximum(gaussian_filter(al, (6, 6, 0)), 1e-3)
    a[..., :3] = np.where(al > .5, rgb, np.clip(blur, 0, 255))
    Image.fromarray(a).save(f'{OUT}/leaf.webp', quality=88, method=6, exact=True)


# Zeewaaier: vertakt netwerk
def fan():
    # Space colonization: takken groeien naar vrije punten toe
    r, a = 470 * rng.random(5200) ** .5, rng.random(5200) * 2 * np.pi
    pts = np.stack([512 + r * np.cos(a), 490 + r * np.sin(a)], 1)
    nodes, parent = [(512., 1015.)], [-1]
    for y in range(1007, 940, -8):
        nodes.append((512., float(y)))
        parent.append(len(nodes) - 2)
    for _ in range(170):
        d, i = cKDTree(np.array(nodes)).query(pts)
        pull = {}
        for q, n, dist in zip(pts, i, d):
            if dist < 150:
                pull.setdefault(n, []).append((q - np.array(nodes[n])) / dist)
        for n, v in pull.items():
            m = np.mean(v, 0) + rng.normal(size=2) * .12
            nodes.append(tuple(np.array(nodes[n]) + m / (np.linalg.norm(m) + 1e-6) * 8))
            parent.append(n)
        d, _ = cKDTree(np.array(nodes)).query(pts)
        pts = pts[d > 11]
        if len(pts) == 0:
            break
    load = np.ones(len(nodes))
    for k in range(len(nodes) - 1, 0, -1):
        load[parent[k]] += load[k]
    im = Image.new('L', (1024, 1024), 0)
    d = ImageDraw.Draw(im)
    for k in range(1, len(nodes)):
        d.line([nodes[parent[k]], nodes[k]], fill=255, width=int(4 + .32 * load[k] ** .5))
    m = np.asarray(im.filter(ImageFilter.GaussianBlur(1)).resize((512, 512), Image.LANCZOS))
    g = 170 + 70 * fbm(512, beta=1.2)
    Image.fromarray(np.stack([g, g, g, m], -1).astype(np.uint8)).save(f'{OUT}/fan.webp', quality=86, method=6, exact=True)


if __name__ == '__main__':
    import sys
    from multiprocessing import Process
    every = [soil, sand, rock, snow, bark, polyp, caustics, water, leaf, fan]
    jobs = [Process(target=f) for f in every if len(sys.argv) < 2 or f.__name__ in sys.argv]
    [j.start() for j in jobs]
    [j.join() for j in jobs]
