"""Boetseert de dieren met afstandsvelden: spieren en vinnen vloeien in elkaar over, het skelet komt gratis mee.

Draaien:  python3 tools/sculpt.py [naam ...]
Uitvoer:  public/animals/<naam>.glb  (kijkt langs +Z; landdieren in meters, zeedieren 1 lang)
"""
import json
import os
import struct
import sys
from multiprocessing import Pool

import fast_simplification
import numpy as np
from skimage.measure import marching_cubes

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'animals')


# ---------- ruis ----------
def _h(i, j, k):
    n = (i * 374761393 + j * 668265263 + k * 2147483647) & 0xFFFFFFFF
    n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((n ^ (n >> 16)) & 0xFFFFFF) / float(0xFFFFFF)


def noise(p):
    q = np.floor(p).astype(np.int64)
    f = p - q
    f = f * f * (3 - 2 * f)
    r = 0
    for a in (0, 1):
        for b in (0, 1):
            for c in (0, 1):
                w = np.abs(1 - a - f[..., 0]) * np.abs(1 - b - f[..., 1]) * np.abs(1 - c - f[..., 2])
                r = r + w * _h(q[..., 0] + a, q[..., 1] + b, q[..., 2] + c)
    return r


def fbm(p, o=4):
    s, a = 0, .5
    for _ in range(o):
        s = s + a * noise(p)
        p, a = p * 2.03 + 11.3, a * .5
    return s


def sm(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    return np.asarray(a, float) + (np.asarray(b, float) - np.asarray(a, float)) * np.asarray(t)[..., None]


# ---------- vormen ----------
class Chain:
    """Ketting van bollen (x, y, z, r). `sx` maakt hem smaller of breder in x."""

    def __init__(self, pts, bones=None, k=.03, sx=1., tag='skin', rough=0, freq=8):
        self.p = np.array(pts, float)
        self.bones, self.k, self.sx, self.tag, self.rough, self.freq = bones, k, sx, tag, rough, freq

    def box(self):
        r = self.p[:, 3:].copy() * [[max(1, self.sx), 1, 1]]
        return (self.p[:, :3] - r).min(0), (self.p[:, :3] + r).max(0)

    def d(self, q):
        s = np.array([1 / self.sx, 1, 1])
        best = None
        P = self.p
        for i in range(max(1, len(P) - 1)):
            a, b = P[i], P[min(i + 1, len(P) - 1)]
            c = a[:3]
            v = (b[:3] - c) * s
            w = (q - c) * s
            L = v @ v
            t = np.clip((w @ v) / L, 0, 1) if L > 1e-12 else np.zeros(q.shape[:-1])
            e = np.linalg.norm(w - t[..., None] * v, axis=-1) - (a[3] + (b[3] - a[3]) * t)
            best = e if best is None else np.minimum(best, e)
        if self.rough:
            best = best - (fbm(q * self.freq + 7) - .47) * self.rough
        return best * min(1, self.sx)


class Loft:
    """Romp uit doorsnedes: (z, boven, onder, halve breedte)."""

    def __init__(self, sec, bones=None, k=.03, tag='skin', n=2., x=0.):
        s = np.array(sorted(sec), float)
        zz = np.linspace(s[0, 0], s[-1, 0], 220)
        # Vloeiend door de punten, zonder doorschieten
        from scipy.interpolate import PchipInterpolator
        self.z = zz
        self.v = np.stack([PchipInterpolator(s[:, 0], s[:, i])(zz) for i in (1, 2, 3)], 1)
        self.bones, self.k, self.tag, self.n, self.x = bones, k, tag, n, x

    def box(self):
        w = self.v[:, 2].max()
        return np.array([self.x - w, self.v[:, 1].min(), self.z[0]]), np.array([self.x + w, self.v[:, 0].max(), self.z[-1]])

    def d(self, q):
        z = np.clip(q[..., 2], self.z[0], self.z[-1])
        t, b, w = (np.interp(z, self.z, self.v[:, i]) for i in range(3))
        ry, cy = np.maximum((t - b) / 2, 1e-3), (t + b) / 2
        w = np.maximum(w, 1e-3)
        r = np.minimum(ry, w)
        u = (np.abs((q[..., 0] - self.x) / w) ** self.n + np.abs((q[..., 1] - cy) / ry) ** self.n) ** (1 / self.n)
        inside = (u - 1) * r
        o = np.abs(q[..., 2] - z)
        return np.where(o > 0, np.hypot(np.maximum(inside, 0), o), inside)


class Fin:
    """Vin: veelhoek in een vlak, dun naar de rand. `o` oorsprong, `u`,`v` assen, punten in (u, v)."""

    def __init__(self, o, u, v, poly, th=.012, bones=None, k=.012, tag='fin', edge=.004):
        self.o = np.array(o, float)
        self.u = np.array(u, float) / np.linalg.norm(u)
        v = np.array(v, float)
        v -= self.u * (v @ self.u)
        self.v = v / np.linalg.norm(v)
        self.n = np.cross(self.u, self.v)
        # Afgeronde contour
        P = np.array(poly, float)
        for _ in range(3):
            Q = np.roll(P, -1, 0)
            P = np.stack([P * .75 + Q * .25, P * .25 + Q * .75], 1).reshape(-1, 2)
        self.P = P
        self.th, self.bones, self.k, self.tag, self.edge = th, bones, k, tag, edge

    def box(self):
        c = self.o + self.P[:, :1] * self.u + self.P[:, 1:] * self.v
        return c.min(0) - self.th, c.max(0) + self.th

    def d(self, q):
        r = q - self.o
        a = np.stack([r @ self.u, r @ self.v], -1)
        n = np.abs(r @ self.n)
        P, Q = self.P, np.roll(self.P, -1, 0)
        d2 = np.full(a.shape[:-1], 1e9)
        ins = np.zeros(a.shape[:-1], bool)
        for p, s in zip(P, Q):
            e = s - p
            w = a - p
            t = np.clip((w @ e) / max(e @ e, 1e-12), 0, 1)
            d2 = np.minimum(d2, np.linalg.norm(w - t[..., None] * e, axis=-1))
            c = (p[1] > a[..., 1]) != (s[1] > a[..., 1])
            with np.errstate(divide='ignore', invalid='ignore'):
                ins ^= c & (a[..., 0] < (s[0] - p[0]) * (a[..., 1] - p[1]) / (s[1] - p[1] + 1e-12) + p[0])
        sd = np.where(ins, -d2, d2)
        th = self.edge + (self.th - self.edge) * sm(0, self.th * 5, -sd)
        return np.where(sd < 0, n - th, np.hypot(np.maximum(sd, 0), np.maximum(n - self.edge, 0)) - .0005)


def mirror(part):
    import copy
    m = copy.deepcopy(part)
    f = lambda b: b.replace('L_', 'R_') if b else b
    if isinstance(m, Chain):
        m.p[:, 0] *= -1
    elif isinstance(m, Loft):
        m.x *= -1
    else:
        for a in ('o', 'u', 'v'):
            getattr(m, a)[0] *= -1
        m.n = np.cross(m.u, m.v)
    if isinstance(m.bones, dict):
        m.bones = {swap(b): v for b, v in m.bones.items()}
    elif isinstance(m.bones, list):
        m.bones = [swap(b) for b in m.bones]
    elif m.bones:
        m.bones = swap(m.bones)
    return m


def swap(b):
    return {'fl': 'fr', 'bl': 'br'}.get(b[:2], b[:2]) + b[2:] if b[2:3] == '_' else b.replace('_l', '_r')


# ---------- vlechten tot één huid ----------
def build(parts, vox, faces):
    lo = np.min([p.box()[0] for p in parts], 0) - vox * 4
    hi = np.max([p.box()[1] for p in parts], 0) + vox * 4
    n = np.ceil((hi - lo) / vox).astype(int) + 1
    ax = [lo[i] + np.arange(n[i]) * vox for i in range(3)]
    F = np.full(n, .5, np.float32)
    for p in parts:
        a, b = p.box()
        m = p.k * 1.6 + vox * 4 + getattr(p, 'rough', 0)
        s = [slice(max(0, int((a[i] - m - lo[i]) / vox)), min(n[i], int((b[i] + m - lo[i]) / vox) + 2)) for i in range(3)]
        q = np.stack(np.meshgrid(*[ax[i][s[i]] for i in range(3)], indexing='ij'), -1)
        d = p.d(q)
        o = F[s[0], s[1], s[2]]
        h = np.maximum(p.k - np.abs(o - d), 0) / p.k
        F[s[0], s[1], s[2]] = np.minimum(o, d) - h * h * h * p.k / 6
    v, f, _, _ = marching_cubes(F, 0, spacing=(vox,) * 3)
    v = v + lo
    f = f[:, ::-1]
    # Losse snippers weg: alleen het grootste geheel telt
    import scipy.sparse as sp
    from scipy.sparse.csgraph import connected_components
    g = sp.coo_matrix((np.ones(len(f) * 2), (f[:, [0, 1]].ravel(), f[:, [1, 2]].ravel())), shape=(len(v),) * 2)
    _, lab = connected_components(g, directed=False)
    keep = lab == np.bincount(lab).argmax()
    f = f[keep[f[:, 0]]]
    ids = np.cumsum(keep) - 1
    v, f = v[keep], ids[f]
    if len(f) > faces:
        v, f = fast_simplification.simplify(v.astype(np.float32), f.astype(np.int32), target_count=faces, agg=3)
    v = v.astype(np.float64)
    vol = np.einsum('ij,ij->i', v[f[:, 0]], np.cross(v[f[:, 1]], v[f[:, 2]])).sum()
    if vol < 0:
        f = f[:, ::-1]
    fn = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    nn = np.zeros_like(v)
    for i in range(3):
        np.add.at(nn, f[:, i], fn)
    nn /= np.linalg.norm(nn, axis=1, keepdims=True) + 1e-12
    return v, f, nn


def tags(parts, v):
    d = np.stack([p.d(v) for p in parts], 1)
    names = np.array([p.tag for p in parts])
    return names[d.argmin(1)], d


# ---------- GLB schrijven ----------
def glb(path, v, f, n, c, joints=None, order=None, parent=None, W=None, rough=.8):
    buf, views, acc = bytearray(), [], []

    def add(a, typ, comp, target=None, mm=False, norm=False):
        while len(buf) % 4:
            buf.append(0)
        views.append({'buffer': 0, 'byteOffset': len(buf), 'byteLength': a.nbytes, **({'target': target} if target else {})})
        x = {'bufferView': len(views) - 1, 'componentType': comp, 'count': len(a), 'type': typ, **({'normalized': True} if norm else {})}
        if mm:
            x['min'], x['max'] = a.min(0).tolist(), a.max(0).tolist()
        acc.append(x)
        buf.extend(a.tobytes())
        return len(acc) - 1

    lin = np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
    rgba = np.concatenate([np.clip(lin, 0, 1), np.ones((len(c), 1))], 1)
    at = {
        'POSITION': add(v.astype('<f4'), 'VEC3', 5126, 34962, True),
        'NORMAL': add(np.concatenate([np.round(n * 127), np.zeros((len(n), 1))], 1).astype('i1')[:, :4], 'VEC3', 5120, 34962, norm=True),
        'COLOR_0': add(np.round(rgba * 65535).astype('<u2'), 'VEC4', 5123, 34962, norm=True),
    }
    views[1]['byteStride'] = 4
    nodes, skins = [], []
    if joints:
        top = np.argsort(-W, 1)[:, :4]
        w = np.take_along_axis(W, top, 1)
        w /= w.sum(1, keepdims=True)
        wi = np.round(w * 255).astype(int)
        wi[:, 0] += 255 - wi.sum(1)
        at['JOINTS_0'] = add(top.astype('u1'), 'VEC4', 5121, 34962)
        at['WEIGHTS_0'] = add(wi.astype('u1'), 'VEC4', 5121, 34962, norm=True)
    idx = add(f.astype('<u4' if len(v) > 65535 else '<u2').reshape(-1), 'SCALAR', 5125 if len(v) > 65535 else 5123, 34963)
    nodes.append({'mesh': 0, 'name': 'huid', **({'skin': 0} if joints else {})})
    roots = [0]
    if joints:
        ib = []
        for b in order:
            par = parent.get(b)
            nodes.append({'name': b, 'translation': (np.array(joints[b]) - (np.array(joints[par]) if par else 0)).tolist()})
            m = np.eye(4)
            m[:3, 3] = -np.array(joints[b])
            ib.append(m.T.reshape(-1))
        for b in order:
            kids = [order.index(k) + 1 for k in order if parent.get(k) == b]
            if kids:
                nodes[order.index(b) + 1]['children'] = kids
        roots.append(order.index('hips') + 1)
        skins = [{'joints': list(range(1, len(order) + 1)), 'inverseBindMatrices': add(np.array(ib).astype('<f4'), 'MAT4', 5126)}]
    doc = {
        'asset': {'version': '2.0', 'generator': 'wildspoor sculpt.py'}, 'scene': 0, 'scenes': [{'nodes': roots}], 'nodes': nodes,
        'meshes': [{'primitives': [{'attributes': at, 'indices': idx, 'material': 0}]}],
        'materials': [{'pbrMetallicRoughness': {'baseColorFactor': [1, 1, 1, 1], 'metallicFactor': 0, 'roughnessFactor': rough}}],
        'accessors': acc, 'bufferViews': views, 'buffers': [{'byteLength': len(buf)}], **({'skins': skins} if skins else {}),
    }
    j = json.dumps(doc, separators=(',', ':')).encode()
    j += b' ' * (-len(j) % 4)
    buf += b'\0' * (-len(buf) % 4)
    with open(path, 'wb') as o:
        o.write(struct.pack('<4sII', b'glTF', 2, 28 + len(j) + len(buf)) + struct.pack('<I4s', len(j), b'JSON') + j + struct.pack('<I4s', len(buf), b'BIN\0') + buf)


PARENT = {'spine': 'hips', 'chest': 'spine', 'neck1': 'chest', 'neck2': 'neck1', 'head': 'neck2', 'ear_l': 'head', 'ear_r': 'head',
          'tail1': 'hips', 'tail2': 'tail1', 'tail3': 'tail2', 'trunk1': 'head', 'trunk2': 'trunk1', 'trunk3': 'trunk2', 'trunk4': 'trunk3'}
for _l in ('fl', 'fr', 'bl', 'br'):
    PARENT.update({f'{_l}_a': 'chest' if _l[0] == 'f' else 'hips', f'{_l}_b': f'{_l}_a', f'{_l}_c': f'{_l}_b', f'{_l}_d': f'{_l}_c'})


def skin(v, parts, J):
    """Gewichten: elk lichaamsdeel weet bij welke botten het hoort; overgangen lopen zacht."""
    order = [b for b in ['hips', 'spine', 'chest', 'neck1', 'neck2', 'head', 'ear_l', 'ear_r', 'tail1', 'tail2', 'tail3',
                         'trunk1', 'trunk2', 'trunk3', 'trunk4'] + [f'{l}_{s}' for l in ('fl', 'fr', 'bl', 'br') for s in 'abcd'] if b in J]
    W = np.zeros((len(v), len(order)))
    D = np.stack([p.d(v) for p in parts], 1)
    A = np.exp(-np.maximum(D - D.min(1, keepdims=True), 0) / .018)
    A /= A.sum(1, keepdims=True)
    for i, p in enumerate(parts):
        if isinstance(p.bones, str):
            W[:, order.index(p.bones)] += A[:, i]
            continue
        # Langs een rij botten: verdeel naar positie tussen de gewrichten
        bs = p.bones
        P = np.array([J[b] for b in bs])
        seg = P[1:] - P[:-1]
        L = np.linalg.norm(seg, axis=1)
        best, pos = np.full(len(v), 1e9), np.zeros(len(v))
        for s in range(len(seg)):
            t = ((v - P[s]) @ seg[s]) / L[s] ** 2
            tc = np.clip(t, 0, 1)
            d = np.linalg.norm(v - P[s] - tc[:, None] * seg[s], axis=1)
            m = d < best
            best = np.where(m, d, best)
            pos = np.where(m, s + tc, pos)
        for s, b in enumerate(bs):
            # Bot s draagt het stuk van gewricht s tot s+1
            up = sm(s - .22, s + .22, pos) if s else 1.
            dn = 1 - sm(s + .78, s + 1.22, pos) if s < len(bs) - 1 else 1.
            W[:, order.index(b)] += A[:, i] * up * dn
    W /= W.sum(1, keepdims=True)
    return order, W


# ---------- viervoeters ----------
def legs(front, hind, xf, xh, thick, foot, pad):
    """front/hind: vier gewrichten (z, y). thick: stralen per gewricht. foot: 'poot', 'hoef' of 'zuil'."""
    J, parts = {}, []
    for l, pts, x, th in (('fl', front, xf, thick[0]), ('bl', hind, xh, thick[1])):
        xs = [x * .82, x, x, x]
        P = [(xs[i], pts[i][1], pts[i][0]) for i in range(4)]
        for i, s in enumerate('abcd'):
            J[f'{l}_{s}'] = P[i]
            J[f"{l[0]}r_{s}"] = (-P[i][0], P[i][1], P[i][2])
        bones = [f'{l}_{s}' for s in 'abcd']
        limb = [(*P[0], th[0])]
        for i in range(3):
            a, b = np.array(P[i]), np.array(P[i + 1])
            # Spierbuik bovenin elk segment
            limb.append((*(a * .62 + b * .38), th[i] * [1.0, .98, .86][i] * .98 + th[i + 1] * .02))
            limb.append((*(a * .2 + b * .8), th[i] * .28 + th[i + 1] * .72))
            limb.append((*b, th[i + 1]))
        parts.append(Chain(limb, bones, k=.05, sx=.86))
        d = np.array(P[3])
        if foot == 'poot':
            parts.append(Chain([(d[0], pad * .62, d[2] - pad * .2, pad * .62), (d[0], pad * .58, d[2] + pad * .85, pad * .58)], f'{l}_d', k=.03, sx=1.12))
            for t in (-1.35, -.45, .45, 1.35):
                parts.append(Chain([(d[0] + t * pad * .42, pad * .42, d[2] + pad * (1.15 - abs(t) * .16), pad * .4)], f'{l}_d', k=.012, tag='teen'))
        elif foot == 'hoef':
            parts.append(Chain([(d[0], d[1], d[2], th[3]), (d[0], pad * 1.0, d[2] + pad * .75, pad * .78), (d[0], pad * .45, d[2] + pad * .95, pad * .9)], f'{l}_d', k=.012, tag='hoef'))
        else:
            parts.append(Chain([(d[0], pad * .9, d[2], pad * .98), (d[0], pad * .42, d[2] + pad * .1, pad * 1.02)], f'{l}_d', k=.03))
            for t in (-.75, 0, .75):
                parts.append(Chain([(d[0] + t * pad * .72, pad * .2, d[2] + pad * (1.0 - .22 * abs(t)), pad * .2)], f'{l}_d', k=.008, tag='nagel'))
    return J, parts + [mirror(p) for p in parts]


def beast(torso, neck, head, tail, leg, extra=(), J2=None):
    J, lp = leg
    zs = [s[0] for s in torso]
    mid = lambda z: np.interp(z, zs, [(s[1] * .62 + s[2] * .38) for s in torso])
    zh, zc = J['bl_a'][2], J['fl_a'][2]
    J['hips'] = (0, mid(zh + .06), zh + .06)
    J['spine'] = (0, mid(zh * .55 + zc * .45), zh * .55 + zc * .45)
    J['chest'] = (0, mid(zh * .22 + zc * .78), zh * .22 + zc * .78)
    N = [tuple(p[:3]) for p in neck]
    J['neck1'], J['neck2'], J['head'] = N[0], N[len(N) // 2], N[-1]
    T = [tuple(p[:3]) for p in tail]
    J['tail1'], J['tail2'], J['tail3'] = T[0], T[len(T) // 3], T[2 * len(T) // 3]
    J.update(J2 or {})
    parts = [
        Loft(torso, ['hips', 'spine', 'chest'], k=.05, n=2.15),
        Chain(neck, ['neck1', 'neck2', 'head'], k=.07, sx=.72),
        *head,
        Chain(tail, ['tail1', 'tail2', 'tail3'], k=.03, tag='staart'),
        *lp, *extra,
    ]
    return parts, J


def both(*ps):
    return [q for p in ps for q in (p, mirror(p))]


def cat_head(y, z, s, bear=False):
    """Kop van een grote kat of beer: brede schedel, stevige snuit."""
    L = 1.32 if bear else 1.
    h = [
        Chain([(0, y + .02 * s, z, .118 * s), (0, y + .012 * s, z + .1 * s, .092 * s)], 'head', k=.03, sx=1.02),
        Chain([(0, y - .022 * s, z + .1 * s, .076 * s), (0, y - .04 * s, z + .205 * s * L, .056 * s), (0, y - .046 * s, z + .232 * s * L, .05 * s)], 'head', k=.03, sx=1.06),
        Chain([(0, y - .085 * s, z + .06 * s, .055 * s), (0, y - .092 * s, z + .195 * s * L, .031 * s)], 'head', k=.02, sx=1.15, tag='kin'),
        Chain([(0, y - .008 * s, z + .247 * s * L, .021 * s)], 'head', k=.012, sx=1.35, tag='neus'),
    ]
    h += both(
        Chain([(.062 * s, y - .025 * s, z + .05 * s, .062 * s)], 'head', k=.03),
        Chain([(.033 * s, y - .052 * s, z + .215 * s * L, .034 * s)], 'head', k=.012, tag='snor'),
        Chain([(.055 * s, y + .035 * s, z + .108 * s, .026 * s)], 'head', k=.02),
        Chain([(.0565 * s, y + .022 * s, z + .1275 * s, .0165 * s)], 'head', k=.003, tag='oog'),
        Chain([(.082 * s, y + .105 * s, z - .012 * s, .034 * s), (.094 * s, y + .138 * s, z - .008 * s, .022 * s)], 'head', k=.015, sx=1.15, tag='oor'),
    )
    return h


def horse_head(p0, d, L, s, ear):
    """Lange kop. p0 = achterhoofd, d = richting (y, z), L = lengte, s = dikte."""
    d = np.array(d) / np.linalg.norm(d)
    u = np.array([d[1], -d[0]])  # naar het voorhoofd
    at = lambda t, o=0.: (p0[1] + d[0] * L * t + u[0] * o * s, p0[2] + d[1] * L * t + u[1] * o * s)
    ch = lambda pts, **k: Chain([(x * s, *at(t, o), r * s) for x, t, o, r in pts], 'head', **k)
    h = [
        ch([(0, .0, .0, .092), (0, .28, .01, .088), (0, .62, .0, .06), (0, .9, -.005, .052), (0, 1., -.02, .044)], k=.03, sx=.82),
        ch([(0, .12, -.07, .078), (0, .32, -.075, .066), (0, .7, -.05, .036), (0, .95, -.05, .03)], k=.03, sx=.7),
        ch([(0, .96, .0, .05), (0, 1.03, -.02, .042)], k=.02, tag='snuit'),
    ]
    h += both(
        ch([(.058, .3, .028, .026)], k=.02),
        ch([(.066, .32, .022, .0185)], k=.003, tag='oog'),
        ch([(.03, 1.0, .018, .014)], k=.01, tag='snuit'),
        ch([(.045, -.03, .075, .024), (.058, -.12, .075 + ear * .5, .03), (.056, -.16, .075 + ear, .008)], k=.014, sx=.62, tag='oor'),
    )
    return h


FUR = lambda v, k=60: fbm(v * [k, k, k * .35], 3) - .47


def paint_cat(v, n, tag, male=False):
    y = v[:, 1]
    base = mix([.74, .56, .36], [.66, .48, .3], sm(.75, 1.05, y))
    under = sm(.15, -.75, n[:, 1]) * sm(.95, .4, y)
    c = mix(base, [.88, .77, .62], under * .75)
    c = mix(c, [.86, .74, .58], sm(.3, .05, y) * .35)
    c *= (1 + FUR(v)[:, None] * .3) * (1 + (fbm(v * 5, 3) - .47)[:, None] * .22)
    for t, col in {'neus': [.2, .13, .12], 'oog': [.09, .055, .025], 'kin': [.9, .84, .75], 'snor': [.88, .8, .69], 'oor': [.55, .4, .26]}.items():
        c[tag == t] = col
    m = tag == 'staart'
    c[m] = mix(c[m], [.16, .1, .07], sm(-1.24, -1.36, v[m, 2]))
    c[tag == 'kwast'] = [.14, .09, .06]
    k = tag == 'manen'
    if k.any():
        q = v[k]
        dark = sm(.95, .6, q[:, 1]) * .8 + sm(.62, .35, q[:, 2]) * .4
        c[k] = mix([.62, .41, .2], [.22, .13, .07], np.clip(dark, 0, 1)) * (1 + (fbm(q * [38, 9, 24], 4) - .47)[:, None] * 1.5)
    return c


def lioness():
    leg = legs([(.40, .74), (.33, .50), (.375, .225), (.385, .07)], [(-.50, .76), (-.36, .47), (-.60, .25), (-.545, .065)],
               .125, .115, ([.135, .085, .055, .05], [.165, .1, .05, .047]), 'poot', .066)
    torso = [(-.70, .80, .70, .04), (-.62, .90, .62, .125), (-.48, .945, .54, .165), (-.25, .93, .50, .165), (0, .935, .44, .17), (.22, .965, .40, .175), (.40, .985, .43, .16), (.52, .94, .52, .13), (.62, .86, .60, .06)]
    neck = [(0, .82, .46, .17), (0, .90, .60, .145), (0, .965, .73, .115)]
    tail = [(0, .83, -.66, .042), (0, .77, -.80, .031), (0, .62, -.93, .026), (0, .45, -1.02, .023), (0, .33, -1.12, .021), (0, .28, -1.24, .02)]
    tuft = Chain([(0, .275, -1.26, .024), (0, .27, -1.33, .034), (0, .265, -1.40, .01)], 'tail3', k=.02, tag='kwast')
    return (*beast(torso, neck, cat_head(1.0, .78, 1.12), tail, leg, [tuft]), paint_cat, 24000)


def lion():
    parts, J, _, _ = lioness()
    parts = [p for p in parts if not (p.bones == 'head')]
    parts += cat_head(1.02, .80, 1.24)
    mane = [
        Chain([(0, .96, .50, .22), (0, .99, .64, .225), (0, 1.03, .745, .185)], ['neck1', 'neck2', 'head'], k=.06, sx=.86, tag='manen', rough=.11, freq=13),
        Chain([(0, .74, .50, .19), (0, .70, .62, .17), (0, .80, .74, .155), (0, .87, .82, .09)], ['neck1', 'neck2', 'head'], k=.06, sx=.84, tag='manen', rough=.12, freq=13),
        Chain([(0, 1.12, .74, .085), (0, 1.13, .80, .055)], 'head', k=.05, sx=1.5, tag='manen', rough=.05, freq=16),
        Chain([(0, .56, .46, .12), (0, .46, .36, .06)], 'chest', k=.05, sx=.8, tag='manen', rough=.08, freq=14),
    ]
    return parts + mane, J, lambda v, n, t: paint_cat(v, n, t, True), 32000


def polarbear():
    leg = legs([(.40, .72), (.32, .46), (.36, .2), (.375, .09)], [(-.54, .74), (-.40, .43), (-.6, .2), (-.56, .085)],
               .17, .17, ([.185, .135, .11, .105], [.22, .145, .105, .1]), 'poot', .105)
    torso = [(-.80, .82, .66, .06), (-.70, .97, .52, .2), (-.50, 1.03, .40, .265), (-.2, 1.0, .34, .285), (.1, .98, .33, .275), (.32, 1.0, .37, .245), (.50, .96, .46, .2), (.64, .88, .56, .1)]
    neck = [(0, .80, .48, .215), (0, .86, .70, .165), (0, .90, .90, .125)]
    tail = [(0, .82, -.74, .06), (0, .76, -.82, .05), (0, .72, -.85, .04), (0, .70, -.86, .03)]

    def paint(v, n, tag):
        c = mix([.93, .90, .82], [.97, .955, .91], sm(.4, 1., v[:, 1]))
        c = mix(c, [.86, .80, .67], sm(.35, .05, v[:, 1]) * .6 + sm(0, -.8, n[:, 1]) * .35)
        c *= 1 + FUR(v, 50)[:, None] * .2 + (fbm(v * 4, 3) - .47)[:, None] * .12
        for t, col in {'neus': [.06, .06, .07], 'oog': [.03, .03, .035], 'oor': [.88, .84, .76]}.items():
            c[tag == t] = col
        return c
    return (*beast(torso, neck, cat_head(.93, .95, 1.12, True), tail, leg), paint, 24000)


def equine_legs(s=1.):
    return legs([(.40, .72), (.335, .535), (.355, .285), (.36, .075)], [(-.46, .78), (-.33, .53), (-.52, .335), (-.495, .075)],
                .115, .115, ([.125 * s, .078 * s, .04 * s, .03 * s], [.165 * s, .095 * s, .045 * s, .031 * s]), 'hoef', .05)


def zebra():
    torso = [(-.70, .84, .72, .05), (-.62, .93, .62, .15), (-.45, .985, .52, .2), (-.2, .955, .44, .215), (.05, .95, .41, .215), (.25, .985, .43, .19), (.42, .995, .50, .15), (.54, .93, .58, .115), (.62, .84, .64, .05)]
    neck = [(0, .82, .44, .17), (0, .99, .57, .135), (0, 1.14, .69, .115), (0, 1.25, .78, .095)]
    tail = [(0, .87, -.68, .032), (0, .78, -.735, .022), (0, .62, -.76, .019), (0, .52, -.765, .018)]
    crest = Chain([(0, 1.03, .36, .02), (0, 1.13, .46, .042), (0, 1.27, .58, .046), (0, 1.375, .69, .04), (0, 1.38, .78, .02)], ['neck1', 'neck2', 'head'], k=.012, sx=.42, tag='manen')
    tuft = Chain([(0, .52, -.765, .02), (0, .38, -.765, .036), (0, .22, -.755, .012)], 'tail3', k=.02, tag='kwast')
    parts, J = beast(torso, neck, horse_head((0, 1.27, .79), (-.62, .78), .47, 1.06, .1), tail, equine_legs(), [crest, tuft])

    def paint(v, n, tag):
        x, y, z = v.T
        w = (fbm(v * 3.2, 3) - .47) * .55 + (fbm(v * 9, 2) - .37) * .12
        # Strepen staan verticaal op de romp, waaieren uit over de bil en ringen om poten en hals
        body = z * 7.4 + w * 2.2
        ang = np.arctan2(y - .47, -(z + .16))
        rump = ang * 4.3 + 1.2 + w * 1.6
        leg = y * 17 + np.abs(x) * 5 + w * 1.6
        nz = (z - .44) * .60 + (y - .82) * .80
        nk = nz * 10.5 + 3.4 + w * 1.5
        hd = ((z - .79) * .78 - (y - 1.27) * .62) * 19 + np.abs(x) * 26 + w
        ph = body
        ph = np.where(z < -.22, rump, ph)
        ph = np.where(y < .5, leg, ph)
        ph = np.where((nz > .06) & (z > .4), nk, ph)
        ph = np.where((z > .76) & (y > .85), hd, ph)
        s = sm(-.22, .22, np.cos(ph * 2 * np.pi * .98) - .02)
        s *= 1 - sm(.0, -.85, n[:, 1]) * ((y > .38) & (y < .6))
        c = mix([.93, .90, .84], [.10, .085, .075], s)
        c = mix(c, [.80, .72, .60], (1 - s) * sm(.55, .2, y) * .3)
        c *= 1 + FUR(v)[:, None] * .16
        c[tag == 'snuit'] = [.13, .11, .10]
        c = mix(c, [.13, .11, .10], sm(.985, .93, y) * (z > .98))
        c[tag == 'oog'] = [.03, .02, .02]
        c[tag == 'hoef'] = mix([.16, .14, .12], [.3, .25, .2], sm(0, .1, y[tag == 'hoef']))
        c[tag == 'kwast'] = [.09, .075, .07]
        m = tag == 'manen'
        c[m] = mix([.9, .87, .8], [.09, .08, .07], np.maximum(s[m], sm(.0, .5, n[m, 1]) * .5))
        return c
    return parts, J, paint, 34000


def gazelle():
    leg = legs([(.36, .72), (.30, .545), (.325, .30), (.33, .06)], [(-.40, .79), (-.27, .55), (-.475, .36), (-.44, .06)],
               .085, .085, ([.095, .05, .024, .019], [.125, .068, .028, .02]), 'hoef', .032)
    torso = [(-.60, .86, .74, .04), (-.52, .955, .66, .11), (-.38, .985, .56, .145), (-.15, .95, .49, .15), (.1, .945, .48, .15), (.28, .965, .50, .135), (.42, .93, .57, .1), (.52, .84, .65, .04)]
    neck = [(0, .82, .38, .11), (0, .98, .47, .075), (0, 1.14, .545, .064), (0, 1.25, .595, .06)]
    tail = [(0, .90, -.575, .022), (0, .84, -.62, .02), (0, .76, -.64, .022), (0, .69, -.645, .01)]
    head = horse_head((0, 1.29, .60), (-.52, .85), .30, .74, .15)
    horn = both(Chain([(.026, 1.35, .635, .019), (.04, 1.47, .60, .0165), (.058, 1.58, .545, .013), (.062, 1.68, .535, .008), (.058, 1.73, .55, .003)], 'head', k=.008, tag='hoorn'))

    def paint(v, n, tag):
        x, y, z = v.T
        w = (fbm(v * 6, 3) - .47) * .05
        up = mix([.70, .47, .26], [.62, .40, .21], sm(.8, 1., y))
        c = up
        line = .635 + z * .02 + w
        inb = (z > -.47) & (z < .42) & (y > .4)
        c = np.where((inb & (y < line + .09))[:, None], np.array([.13, .09, .07]), c)
        c = np.where(((y < line) & (y > .42) & (z < .42))[:, None], np.array([.95, .92, .86]), c)
        c = np.where(((z < -.53) & (y > .6))[:, None], np.array([.95, .92, .86]), c)
        c = np.where((y < .5)[:, None], mix([.76, .56, .36], [.9, .82, .7], sm(0, .06, np.abs(np.abs(x) - .085) * (np.abs(x) < .085))), c)
        f = (y > 1.05) & (z > .66)
        c = np.where((f & (np.abs(x) > .028) & (np.abs(x) < .044))[:, None], np.array([.2, .13, .1]), c)
        c *= 1 + FUR(v, 80)[:, None] * .2
        for t, col in {'snuit': [.25, .19, .16], 'oog': [.03, .02, .02], 'hoef': [.12, .1, .09], 'staart': [.1, .08, .07], 'oor': [.72, .58, .42]}.items():
            c[tag == t] = col
        h = tag == 'hoorn'
        c[h] = mix([.13, .11, .1], [.28, .24, .2], .5 + .5 * np.cos(v[h, 1] * 210))
        return c
    p, J = beast(torso, neck, head, tail, leg, horn)
    return p, J, paint, 24000


def giraffe():
    # Maat: schouder op 1; de hals reikt tot ruim 1,7
    leg = legs([(.24, .80), (.195, .60), (.215, .33), (.22, .06)], [(-.24, .76), (-.15, .55), (-.29, .36), (-.27, .06)],
               .08, .08, ([.10, .058, .034, .026], [.115, .068, .034, .026]), 'hoef', .042)
    torso = [(-.38, .76, .66, .04), (-.32, .83, .60, .095), (-.2, .87, .55, .13), (0, .92, .52, .14), (.15, .985, .53, .13), (.26, 1.0, .58, .105), (.35, .94, .66, .07), (.41, .87, .72, .03)]
    neck = [(0, .86, .27, .125), (0, 1.05, .36, .088), (0, 1.28, .45, .068), (0, 1.50, .535, .06), (0, 1.66, .59, .056)]
    tail = [(0, .79, -.37, .02), (0, .68, -.40, .012), (0, .56, -.41, .01), (0, .46, -.41, .01)]
    head = horse_head((0, 1.70, .60), (-.42, .9), .27, .62, .09)
    ext = both(Chain([(.02, 1.735, .60, .013), (.024, 1.80, .585, .011), (.024, 1.815, .583, .0155)], 'head', k=.008, tag='hoorn'))
    ext += [Chain([(0, .97, .19, .012), (0, 1.09, .285, .022), (0, 1.32, .385, .02), (0, 1.54, .475, .019), (0, 1.70, .545, .014)], ['neck1', 'neck2', 'head'], k=.01, sx=.45, tag='manen'),
            Chain([(0, .46, -.41, .012), (0, .38, -.41, .024), (0, .29, -.405, .008)], 'tail3', k=.02, tag='kwast')]
    p, J = beast(torso, neck, head, tail, leg, ext)
    rs = np.random.default_rng(4)

    def paint(v, n, tag):
        from scipy.spatial import cKDTree
        y = v[:, 1]
        q = v * [1., 1., 1.] + (np.stack([fbm(v * 14 + i * 9, 2) for i in range(3)], 1) - .37) * .03
        seeds = v[rs.choice(len(v), 9000)]
        keep = []
        size = lambda p: .085 if p[1] < .98 and p[1] > .52 else .058 if p[1] >= .98 else .046
        for s in seeds:
            if all(np.linalg.norm(s - k) > size(s) for k in keep):
                keep.append(s)
        d, _ = cKDTree(np.array(keep)).query(q, k=2)
        gap = (d[:, 1] - d[:, 0])
        cell = sm(.008, .016, gap)
        cell *= sm(.16, .34, y)
        patch = mix([.42, .24, .12], [.60, .37, .19], fbm(v * 12, 3))
        c = mix([.90, .79, .60], patch, cell)
        c = mix(c, [.88, .78, .62], ((y > 1.55) & (v[:, 2] > .66)) * .75)
        c *= 1 + FUR(v)[:, None] * .14
        for t, col in {'snuit': [.55, .43, .33], 'oog': [.03, .02, .02], 'hoef': [.2, .16, .13], 'hoorn': [.2, .14, .1], 'manen': [.42, .25, .13], 'kwast': [.08, .06, .05], 'oor': [.85, .74, .57]}.items():
            c[tag == t] = col
        return c
    return p, J, paint, 34000


def elephant():
    leg = legs([(.30, .66), (.255, .44), (.275, .2), (.28, .09)], [(-.36, .68), (-.28, .42), (-.37, .2), (-.355, .09)],
               .155, .15, ([.15, .108, .092, .09], [.175, .115, .09, .088]), 'zuil', .088)
    torso = [(-.58, .78, .60, .06), (-.52, .87, .46, .17), (-.38, .94, .36, .245), (-.15, .97, .31, .285), (.05, .975, .32, .28), (.22, .985, .37, .24), (.36, .95, .46, .19), (.46, .88, .56, .1)]
    neck = [(0, .76, .34, .20), (0, .80, .44, .185), (0, .83, .52, .17)]
    tail = [(0, .80, -.565, .03), (0, .68, -.60, .018), (0, .54, -.61, .014), (0, .42, -.61, .013)]
    T = [(0, .74, .73), (0, .56, .80), (0, .37, .815), (0, .20, .82), (0, .10, .86)]
    J2 = {f'trunk{i + 1}': T[i] for i in range(4)}
    J2.update(ear_l=(.135, .84, .50), ear_r=(-.135, .84, .50))
    head = [
        Chain([(0, .90, .53, .150), (0, .93, .60, .125)], 'head', k=.05, sx=.95),
        Chain([(0, .80, .56, .145), (0, .76, .68, .105)], 'head', k=.05, sx=.92),
        Chain([(0, .66, .58, .075), (0, .60, .70, .035)], 'head', k=.04, sx=.9),
        Chain([(*T[0], .092), (*T[1], .070), (*T[2], .052), (*T[3], .040), (*T[4], .034)], ['trunk1', 'trunk2', 'trunk3', 'trunk4'], k=.03, tag='slurf'),
        *both(
            Chain([(.075, .985, .565, .07)], 'head', k=.05),
            Chain([(.1, .80, .665, .03)], 'head', k=.02),
            Chain([(.122, .80, .672, .0125)], 'head', k=.003, tag='oog'),
            Chain([(.068, .665, .71, .03), (.085, .56, .80, .024), (.092, .51, .92, .018), (.08, .53, 1.03, .006)], 'head', k=.012, tag='tand'),
            Fin((.135, .86, .52), (.52, .06, -.85), (.1, 1, .06), [(-.03, -.17), (-.02, .06), (.05, .155), (.2, .165), (.34, .09), (.37, -.05), (.29, -.2), (.19, -.33), (.11, -.34), (.03, -.27)], th=.017, bones='ear_l', k=.02, tag='oor', edge=.008),
        ),
    ]
    tuft = Chain([(0, .42, -.61, .013), (0, .35, -.61, .02), (0, .28, -.605, .006)], 'tail3', k=.02, tag='kwast')

    def paint(v, n, tag):
        w = fbm(v * 5, 4)
        c = mix([.45, .415, .38], [.54, .50, .455], w)
        # Rimpels en opgedroogde modder
        wr = np.abs(fbm(v * [26, 60, 26], 3) - .45)
        c *= (.84 + .16 * sm(0, .07, wr))[:, None]
        c = mix(c, [.60, .47, .34], sm(.6, .15, v[:, 1]) * .35 + sm(.4, .7, fbm(v * 3 + 5, 3)) * .2)
        t = tag == 'slurf'
        c[t] *= (.8 + .2 * sm(-.5, .3, np.cos(v[t, 1] * 260)))[:, None]
        c[tag == 'tand'] = [.93, .89, .78]
        c[tag == 'oog'] = [.05, .03, .02]
        c[tag == 'nagel'] = [.62, .57, .48]
        c[tag == 'kwast'] = [.08, .07, .06]
        return c
    p, J = beast(torso, neck, head, tail, leg, [tuft], J2)
    return p, J, paint, 34000


# ---------- zeedieren (1 lang, midden op nul) ----------
def eyes(x, y, z, r, col='oog'):
    return both(Chain([(x, y, z, r)], k=.002, tag=col))


def shark():
    body = [(-.47, .012, -.008, .012), (-.40, .021, -.016, .020), (-.30, .038, -.035, .032), (-.15, .068, -.068, .062), (0, .094, -.092, .086), (.14, .103, -.098, .095), (.27, .088, -.088, .086), (.38, .062, -.066, .066), (.46, .034, -.036, .038), (.502, .008, -.012, .010)]
    X, Y, Z = (1, 0, 0), (0, 1, 0), (0, 0, 1)
    parts = [
        Loft(body, k=.02),
        Fin((0, .08, .08), (0, 0, -1), Y, [(-.09, -.03), (-.03, .06), (.045, .125), (.085, .125), (.062, .05), (.075, -.02)], th=.011),
        Fin((0, .03, -.29), (0, 0, -1), Y, [(-.02, -.01), (.02, .032), (.045, .03), (.035, -.01)], th=.006),
        Fin((0, -.03, -.29), (0, 0, -1), (0, -1, 0), [(-.02, -.01), (.02, .03), (.045, .028), (.035, -.01)], th=.006),
        Fin((0, 0, -.43), (0, 0, -1), Y, [(-.02, -.012), (-.02, .012), (.045, .10), (.115, .185), (.135, .18), (.09, .07), (.07, .0), (.085, -.06), (.112, -.135), (.092, -.142), (.03, -.075)], th=.011),
        *both(
            Fin((.07, -.055, .13), (0, 0, -1), (.86, -.5, 0), [(-.075, -.03), (-.02, .09), (.075, .215), (.105, .21), (.08, .09), (.055, -.02)], th=.012),
            Fin((.03, -.05, -.17), (0, 0, -1), (.7, -.7, 0), [(-.03, -.02), (.02, .05), (.05, .05), (.04, -.02)], th=.008),
        ),
        *eyes(.0555, .012, .395, .0075),
    ]

    def paint(v, n, tag):
        x, y, z = v.T
        w = (fbm(v * 22, 3) - .47) * .04
        up = mix([.30, .345, .385], [.40, .44, .47], fbm(v * 9, 3))
        s = sm(-.006, .01, y + .022 + w - sm(.3, .5, z) * .012)
        s = np.where((tag == 'fin') & (y > 0), 1, s)
        s = np.where((tag == 'fin') & (y <= 0) & (np.abs(x) > .06), sm(-.2, .2, n[:, 1]), s)
        c = mix([.90, .91, .90], up, s)
        # Kieuwspleten en bek
        for i in range(5):
            g = np.abs(z - (.235 - i * .0165) - (y + .01) * .15)
            c = mix(c, [.13, .14, .16], sm(.0042, .0015, g) * (np.abs(y + .012) < .045) * (np.abs(x) > .05) * (tag == 'skin'))
        m = np.abs(y - (-.036 - (z - .39) * .12 + np.abs(x) * .1))
        c = mix(c, [.22, .10, .10], sm(.0065, .002, m) * (z > .355) * (z < .448) * (y < -.01))
        c[tag == 'oog'] = [.02, .02, .025]
        return c
    return parts, paint, 16000, .42


def orca():
    body = [(-.44, .014, -.014, .024), (-.36, .034, -.034, .026), (-.24, .075, -.072, .056), (-.08, .115, -.112, .10), (.08, .13, -.13, .122), (.22, .122, -.125, .116), (.33, .10, -.104, .098), (.42, .072, -.07, .07), (.475, .038, -.042, .044), (.50, .012, -.018, .018)]
    parts = [
        Loft(body, k=.02),
        Fin((0, .10, .04), (0, 0, -1), (0, 1, 0), [(-.075, -.03), (-.02, .08), (.028, .2), (.062, .2), (.055, .08), (.075, -.03)], th=.014),
        *both(
            Fin((.09, -.07, .2), (.2, -.1, -1), (.82, -.56, -.1), [(-.06, -.03), (-.055, .08), (-.01, .16), (.06, .165), (.09, .1), (.06, -.02)], th=.015),
            Fin((0, 0, -.43), (0, 0, -1), (1, 0, 0), [(-.035, -.01), (-.01, .05), (.045, .14), (.075, .15), (.06, .06), (.038, -.01)], th=.012),
        ),
        *eyes(.085, -.012, .375, .006),
    ]

    def paint(v, n, tag):
        x, y, z = v.T
        w = (fbm(v * 12, 2) - .37) * .012
        ax = np.abs(x)
        c = np.tile([.035, .04, .05], (len(v), 1))
        c = mix(c, [.09, .10, .12], fbm(v * 14, 3) * .7)
        white = sm(.004, -.004, y + .062 + w - sm(.28, .46, z) * .045 + sm(.1, -.05, z) * .03)
        # Witte lob op de flank
        fl = ((z + .16) / .12) ** 2 + ((y + .052 - (z + .16) * .25) / .036) ** 2
        white = np.maximum(white * (z > -.2), sm(1.1, .9, fl) * (ax > .02))
        ey = ((z - .335) / .05) ** 2 + ((y - .034 + (z - .335) * .22) / .0175) ** 2
        white = np.maximum(white, sm(1.15, .85, ey) * (ax > .03))
        white = np.where(tag == 'fin', 0, white)
        c = mix(c, [.93, .94, .93], white)
        sad = sm(1.1, .5, ((z + .06) / .075) ** 2 + ((y - .12) / .055) ** 2)
        c = mix(c, [.42, .44, .47], sad * (tag == 'skin') * .8)
        m = np.abs(y + .022 + (z - .42) * .12)
        c = mix(c, [.01, .01, .012], sm(.005, .002, m) * (z > .385))
        c[tag == 'oog'] = [.01, .01, .012]
        return c
    return parts, paint, 16000, .3


def dolphin():
    body = [(-.44, .012, -.012, .02), (-.36, .027, -.027, .021), (-.22, .06, -.058, .046), (-.05, .088, -.086, .078), (.1, .094, -.094, .088), (.22, .084, -.088, .082), (.30, .073, -.072, .068), (.365, .052, -.047, .05), (.40, .02, -.036, .03), (.46, .002, -.028, .018), (.5, -.007, -.022, .008)]
    parts = [
        Loft(body, k=.02),
        Fin((0, .075, .0), (0, 0, -1), (0, 1, 0), [(-.07, -.02), (-.02, .05), (.055, .105), (.09, .1), (.062, .04), (.06, -.02)], th=.011),
        *both(
            Fin((.06, -.055, .17), (.1, -.1, -1), (.76, -.64, 0), [(-.035, -.02), (-.01, .07), (.055, .15), (.08, .145), (.055, .06), (.035, -.02)], th=.01),
            Fin((0, 0, -.43), (0, 0, -1), (1, 0, 0), [(-.03, -.01), (0, .05), (.045, .12), (.07, .125), (.052, .05), (.034, -.01)], th=.01),
        ),
        *eyes(.060, -.005, .318, .006),
    ]

    def paint(v, n, tag):
        x, y, z = v.T
        w = (fbm(v * 10, 3) - .47) * .02
        c = mix([.33, .40, .46], [.43, .50, .55], fbm(v * 8, 3))
        c = mix(c, [.62, .67, .70], sm(.03, -.01, y + w - z * .05) * .8)
        c = mix(c, [.90, .88, .87], sm(-.028, -.055, y + w))
        c = np.where((tag == 'fin')[:, None], np.array([.30, .36, .41]), c)
        c = mix(c, [.2, .25, .29], sm(.004, .001, np.abs(y + .017 + (z - .45) * .1)) * (z > .36))
        c[tag == 'oog'] = [.02, .02, .025]
        return c
    return parts, paint, 14000, .3


def manta():
    body = [(-.30, .008, -.008, .02), (-.2, .028, -.02, .06), (-.05, .05, -.035, .11), (.1, .058, -.045, .14), (.22, .044, -.036, .14), (.29, .02, -.02, .12)]
    parts = [
        Loft(body, k=.05),
        Chain([(0, 0, -.27, .012), (0, 0, -.40, .006), (0, 0, -.62, .003)], k=.02, tag='staart'),
        Fin((0, .02, -.2), (0, 0, -1), (0, 1, 0), [(-.03, -.01), (0, .035), (.03, .035), (.03, -.01)], th=.007),
        *both(
            Fin((.0, .004, .0), (0, 0, 1), (1, 0, 0), [(-.27, .0), (-.17, .14), (-.13, .3), (-.13, .48), (-.10, .62), (-.06, .66), (.04, .5), (.15, .3), (.235, .14), (.26, .0)], th=.034, k=.05),
            Chain([(.105, .004, .27, .026), (.112, -.004, .335, .021), (.095, -.018, .385, .011)], k=.025, sx=.6, tag='hoorn'),
        ),
        *eyes(.139, .008, .262, .011),
    ]

    def paint(v, n, tag):
        x, y, z = v.T
        ax = np.abs(x)
        w = fbm(v * 14, 3) - .47
        up = mix([.065, .075, .09], [.13, .145, .165], fbm(v * 7, 3))
        sh = sm(1.2, .7, ((ax - .15) / .12) ** 2 + ((z - .13 + ax * .25) / .05) ** 2 + w)
        up = mix(up, [.72, .75, .76], sh * .85)
        dn = mix([.90, .90, .88], [.33, .34, .36], sm(.42, .62, ax + w * .2))
        spots = sm(.64, .7, fbm(v * 24 + 3, 2) * 1.35) * (ax < .2) * (z < .1)
        dn = mix(dn, [.2, .2, .22], spots)
        c = mix(dn, up, sm(-.12, .12, n[:, 1]))
        c[tag == 'oog'] = [.02, .02, .02]
        return c
    return parts, paint, 14000, .4


def turtle():
    shell = [(-.36, .02, -.03, .02), (-.30, .055, -.05, .12), (-.18, .10, -.07, .215), (0, .13, -.08, .27), (.14, .118, -.078, .26), (.25, .075, -.062, .19), (.30, .035, -.04, .11)]
    parts = [
        Loft(shell, k=.02, tag='schild', n=2.0),
        Chain([(0, .0, .26, .07), (0, .015, .34, .058), (0, .028, .405, .062), (0, .02, .46, .042), (0, .008, .488, .02)], k=.03, sx=.9, tag='huid'),
        Chain([(0, -.01, -.33, .025), (0, -.012, -.39, .008)], k=.02, tag='huid'),
        *both(
            Fin((.17, -.025, .18), (1, -.12, -.12), (0, .05, 1), [(-.05, -.06), (-.04, .06), (.1, .10), (.24, .06), (.38, -.07), (.46, -.22), (.44, -.26), (.33, -.19), (.2, -.09), (.08, -.065)], th=.02, k=.03, tag='flipper'),
            Fin((.15, -.03, -.25), (.62, -.05, -.75), (.75, 0, .62), [(-.05, -.04), (-.02, .05), (.1, .07), (.19, .03), (.2, -.03), (.1, -.06)], th=.016, k=.025, tag='flipper'),
        ),
        *eyes(.049, .038, .43, .011),
    ]

    def paint(v, n, tag):
        from scipy.spatial import cKDTree
        x, y, z = v.T
        # Hoornplaten: wervelrij, ribrij en rand
        pl = [(0, zz) for zz in (.22, .105, -.02, -.145, -.255)] + [(s * a, zz) for s in (-1, 1) for a, zz in ((.135, .165), (.165, .045), (.16, -.085), (.115, -.2))]
        d, i = cKDTree(np.array(pl)).query(np.stack([x, z], 1), k=2)
        gap = d[:, 1] - d[:, 0]
        P = np.array(pl)[i[:, 0]]
        a = np.arctan2(x - P[:, 0], z - P[:, 1])
        ray = .5 + .5 * np.sin(a * 13 + fbm(v * 20, 2) * 5)
        c = mix([.27, .17, .085], [.62, .44, .22], ray * sm(.0, .09, d[:, 0]) * .8 + fbm(v * 16, 3) * .25)
        c = mix(c, [.82, .72, .5], sm(.010, .003, gap) * .85)
        c = mix(c, [.88, .82, .62], sm(.0, -.5, n[:, 1]))
        sc = cKDTree(v[np.random.default_rng(2).choice(len(v), min(len(v), 2600), False)]).query(v, k=2)[0]
        cell = sm(.001, .006, sc[:, 1] - sc[:, 0])
        sk = mix([.80, .74, .54], [.30, .29, .19], cell * sm(-.3, .3, n[:, 1]))
        c = np.where(np.isin(tag, ['huid', 'flipper'])[:, None], sk, c)
        c[tag == 'oog'] = [.03, .025, .02]
        return c
    return parts, paint, 18000, .5


def reef_fish(body, dorsal, anal, tail, pect, eye, paint):
    parts = [
        Loft(body, k=.012),
        Fin((0, 0, 0), (0, 0, -1), (0, 1, 0), dorsal, th=.009, edge=.004),
        Fin((0, 0, 0), (0, 0, -1), (0, 1, 0), anal, th=.009, edge=.004),
        Fin((0, 0, 0), (0, 0, -1), (0, 1, 0), tail, th=.012, edge=.004, tag='staart'),
        *both(Fin(*pect[0], pect[1], th=.007, edge=.004, tag='borst')),
        *eyes(*eye),
    ]
    return parts, paint, 5200, .45


def clownfish():
    def paint(v, n, tag):
        x, y, z = v.T
        w = (fbm(v * 9, 2) - .37) * .03
        c = mix([.95, .36, .05], [1., .52, .10], sm(-.1, .15, y) * .6 + fbm(v * 20, 2) * .4)
        for z0, hw, bend in ((.235, .037, .5), (-.005, .048, -.35), (-.265, .028, 0)):
            q = np.abs(z - z0 - bend * y * y * 2.4 - (.05 * np.exp(-(y / .05) ** 2) if z0 == -.005 else 0) + w)
            on = np.isin(tag, ['skin']) | (np.abs(y) < .3)
            c = mix(c, [.05, .04, .05], sm(hw + .017, hw + .011, q) * on)
            c = mix(c, [.97, .96, .93], sm(hw + .003, hw - .003, q) * on)
        rim = np.isin(tag, ['fin', 'staart', 'borst'])
        r = np.where(tag == 'staart', sm(-.455, -.475, z), np.where(tag == 'borst', sm(.13, .16, np.abs(x)), sm(.235, .262, np.abs(y))))
        c = mix(c, [.06, .05, .05], r * rim)
        c[tag == 'oog'] = [.03, .02, .02]
        return c
    return reef_fish(
        [(-.31, .055, -.055, .018), (-.22, .10, -.10, .04), (-.05, .17, -.17, .078), (.12, .185, -.18, .09), (.27, .145, -.135, .08), (.38, .075, -.075, .052), (.44, .02, -.03, .02)],
        [(-.2, .12), (-.13, .235), (.0, .24), (.06, .215), (.17, .27), (.25, .2), (.235, .06)], [(.02, -.12), (.07, -.255), (.17, -.25), (.235, -.15), (.22, -.05)],
        [(.27, -.05), (.27, .05), (.37, .15), (.46, .14), (.5, 0), (.46, -.14), (.37, -.15)],
        [((.075, -.03, .15), (.55, 0, -.8), (0, 1, 0)), [(-.02, -.04), (-.02, .04), (.09, .09), (.17, .05), (.17, -.05), (.09, -.09)]], (.058, .035, .335, .02), paint)


def tang():
    def paint(v, n, tag):
        x, y, z = v.T
        c = mix([.03, .16, .72], [.06, .34, .93], fbm(v * 8, 3) * .7 + sm(-.1, .15, y) * .3)
        w = (fbm(v * 10, 2) - .37) * .02
        ov = ((z + .02) / .20) ** 2 + ((y - .035) / .075) ** 2
        blk = np.maximum(sm(.018, .008, np.abs(np.hypot((z + .0) / 1.7, y - .02) - .118 + w)) * (z > -.3) * (y > -.12), sm(.13, .16, y + w) * (z < .22) * (z > -.32))
        blk = np.where(ov < .8, 0, blk)
        c = mix(c, [.02, .025, .06], blk * (tag != 'borst'))
        c = mix(c, [.98, .83, .10], (tag == 'staart') * sm(-.27, -.31, z) * (np.abs(y) < .035 + (-z - .3) * .75))
        c = mix(c, [.98, .83, .1], (tag == 'borst') * sm(.09, .13, np.abs(x)))
        c[tag == 'oog'] = [.02, .02, .02]
        return c
    return reef_fish(
        [(-.32, .035, -.035, .014), (-.22, .115, -.115, .028), (-.05, .195, -.195, .05), (.12, .205, -.20, .058), (.27, .155, -.155, .052), (.38, .075, -.085, .036), (.45, .01, -.035, .014)],
        [(-.27, .13), (-.2, .23), (0, .265), (.2, .235), (.29, .13), (.27, .04), (0, .1)], [(-.1, -.15), (-.05, -.25), (.1, -.26), (.22, -.21), (.28, -.12), (.26, -.04), (0, -.1)],
        [(.28, -.03), (.28, .03), (.38, .12), (.5, .19), (.455, 0), (.5, -.19), (.38, -.12)],
        [((.045, .0, .18), (.5, 0, -.85), (0, 1, 0)), [(-.02, -.03), (-.02, .04), (.08, .075), (.15, .05), (.13, -.03), (.07, -.05)]], (.043, .062, .315, .019), paint)


def sardine():
    body = [(-.42, .016, -.016, .012), (-.3, .045, -.05, .03), (-.05, .085, -.10, .055), (.2, .08, -.095, .056), (.38, .05, -.055, .038), (.49, .0, -.01, .012)]
    parts = [Loft(body, k=.02), Fin((0, 0, -.40), (0, 0, -1), (0, 1, 0), [(-.04, -.02), (-.04, .02), (.1, .12), (.05, 0), (.1, -.12)], th=.012, edge=.008),
             Fin((0, .07, .02), (0, 0, -1), (0, 1, 0), [(-.07, -.02), (0, .06), (.06, -.02)], th=.012, edge=.008)]

    def paint(v, n, tag):
        y = v[:, 1]
        c = mix([.86, .90, .92], [.16, .30, .38], sm(.015, .05, y))
        return mix(c, [.02, .02, .03], sm(.022, .014, np.hypot(y - .008, v[:, 2] - .4)))
    return parts, paint, 320, .3


def seal():
    body = [(-.42, .10, .0, .03), (-.34, .135, .0, .075), (-.2, .20, .0, .135), (0, .26, .0, .175), (.14, .265, .0, .165), (.26, .245, .03, .12), (.34, .25, .08, .09)]
    parts = [
        Loft(body, k=.04),
        Chain([(0, .185, .33, .085), (0, .205, .395, .076), (0, .185, .455, .046), (0, .18, .478, .034)], k=.05),
        Chain([(0, .197, .506, .013)], k=.006, sx=1.3, tag='neus'),
        *both(
            Chain([(.02, .172, .475, .03)], k=.012, tag='snor'),
            Fin((.12, .07, .17), (.5, -.35, -.8), (.75, -.1, .6), [(-.03, -.035), (-.01, .045), (.09, .05), (.15, .02), (.14, -.03), (.06, -.045)], th=.018, k=.03),
            Fin((.02, .055, -.38), (.22, .0, -1), (.25, 1, .1), [(-.05, -.03), (-.05, .04), (.05, .055), (.13, .07), (.14, 0), (.12, -.035), (.04, -.035)], th=.016, k=.03),
        ),
        *eyes(.050, .222, .436, .0155),
    ]

    def paint(v, n, tag):
        y = v[:, 1]
        c = mix([.66, .64, .60], [.46, .45, .44], sm(.08, .26, y))
        sp = sm(.60, .68, fbm(v * 19, 3) * 1.3)
        c = mix(c, [.20, .19, .19], sp * sm(.03, .14, y) * .85)
        ring = sm(.05, .0, np.abs(fbm(v * 11 + 4, 2) - .42)) * .25
        c = mix(c, [.80, .78, .73], ring)
        c *= 1 + FUR(v, 80)[:, None] * .12
        c[tag == 'snor'] = [.66, .62, .56]
        c[tag == 'oog'] = [.015, .012, .012]
        c[tag == 'neus'] = [.07, .06, .06]
        return c
    return parts, paint, 14000, .55


LAND = [lioness, lion, zebra, elephant, giraffe, gazelle, polarbear]
SEA = [shark, orca, dolphin, manta, turtle, clownfish, tang, sardine, seal]


def make(fn):
    name = fn.__name__
    path = f'{OUT}/{name}.glb'
    if fn in LAND:
        parts, J, paint, faces = fn()
        size = max(np.max([p.box()[1] for p in parts], 0) - np.min([p.box()[0] for p in parts], 0))
        v, f, n = build(parts, size / 260, faces)
        tag, _ = tags(parts, v)
        c = paint(v, n, tag)
        order, W = skin(v, parts, J)
        glb(path, v, f, n, c, J, order, PARENT, W, .84)
    else:
        parts, paint, faces, rough = fn()
        v, f, n = build(parts, .0036 if name not in ('manta', 'turtle') else .0042, faces)
        tag, _ = tags(parts, v)
        glb(path, v, f, n, paint(v, n, tag), rough=rough)
    return f'{name}: {len(f)} driehoeken, {os.path.getsize(path) // 1024} kB'


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    todo = [f for f in LAND + SEA if len(sys.argv) < 2 or f.__name__ in sys.argv]
    with Pool(4) as p:
        for r in p.imap_unordered(make, todo):
            print(r, flush=True)
