"""Maakt van een ruw gegenereerd dier (GLB) een model dat de app kan gebruiken.

  python3 -I tools/rig.py <map met ruwe glb's> <doelmap> [naam ...]

Landdieren krijgen een skelet met de botnamen uit src/lib/walker.ts. Zeedieren worden
recht gelegd, op lengte 1 gezet en rond de oorsprong gecentreerd. Vereist: bpy, numpy, scipy, pillow.
"""
import io
import json
import os
import struct
import sys

import bpy
import bmesh  # pas beschikbaar na bpy
import numpy as np
from PIL import Image
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

X, Y, Z = np.eye(3)
LEGS = ('fl', 'fr', 'bl', 'br')

# Gewrichten als (z, y) in een model dat 1 groot is, voeten op 0 en in z gecentreerd.
# leg: schouder/heup, elleboog/knie, pols/hak, voet. De app zoekt x zelf op.
LAND = {
    'lion': dict(front=X, faces=20000, front_leg=[(.24, .34), (.225, .20), (.235, .075), (.275, .025)],
                 hind_leg=[(-.20, .33), (-.15, .21), (-.285, .12), (-.22, .025)],
                 hips=(-.20, .35), spine=(-.05, .35), chest=(.14, .34), neck1=(.25, .40), neck2=(.32, .45), head=(.38, .47),
                 nose=(.49, .43), tail=[(-.27, .37), (-.37, .22), (-.43, .15), (-.49, .11)]),
    'lioness': dict(front=X, faces=18000, front_leg=[(.25, .36), (.24, .23), (.265, .09), (.31, .025)],
                    hind_leg=[(-.18, .40), (-.13, .26), (-.265, .14), (-.18, .025)],
                    hips=(-.18, .42), spine=(-.04, .42), chest=(.14, .41), neck1=(.27, .46), neck2=(.33, .50), head=(.38, .53),
                    nose=(.49, .50), tail=[(-.26, .45), (-.32, .25), (-.39, .15), (-.48, .16)]),
    'elephant': dict(front=X, faces=20000, front_leg=[(.08, .46), (.095, .28), (.10, .11), (.11, .03)],
                     hind_leg=[(-.36, .46), (-.34, .27), (-.39, .13), (-.39, .03)],
                     hips=(-.32, .55), spine=(-.15, .56), chest=(.05, .56), neck1=(.14, .60), neck2=(.19, .62), head=(.24, .63),
                     nose=(.38, .60), tail=[(-.46, .58), (-.475, .45), (-.47, .32), (-.47, .23)],
                     trunk=[(.40, .55), (.43, .42), (.43, .27), (.38, .14), (.26, .12)], ears=(.17, .66, .12)),
    'giraffe': dict(front=Z, faces=20000, front_leg=[(.03, .47), (.03, .37), (.02, .21), (.03, .025)],
                    hind_leg=[(-.24, .46), (-.20, .35), (-.31, .24), (-.29, .025)],
                    hips=(-.22, .49), spine=(-.10, .50), chest=(.02, .52), neck1=(.08, .58), neck2=(.16, .73), head=(.25, .90),
                    nose=(.38, .84), tail=[(-.34, .49), (-.36, .38), (-.37, .30), (-.37, .23)]),
    'gazelle': dict(front=X, faces=14000, front_leg=[(.08, .46), (.06, .36), (.085, .22), (.145, .02)],
                    hind_leg=[(-.24, .46), (-.19, .36), (-.30, .26), (-.20, .02)],
                    hips=(-.22, .49), spine=(-.10, .49), chest=(.05, .49), neck1=(.13, .55), neck2=(.18, .65), head=(.22, .74),
                    nose=(.34, .68), tail=[(-.33, .54), (-.342, .52), (-.348, .50), (-.355, .48)]),
    'polarbear': dict(front=X, faces=18000, front_leg=[(.12, .40), (.09, .26), (.12, .10), (.18, .025)],
                      hind_leg=[(-.36, .38), (-.33, .24), (-.43, .10), (-.38, .025)],
                      hips=(-.34, .42), spine=(-.18, .43), chest=(.04, .43), neck1=(.18, .47), neck2=(.24, .49), head=(.29, .50),
                      nose=(.49, .47), tail=[(-.47, .46), (-.48, .44), (-.487, .42), (-.495, .40)]),
    # turn_neck: van z, tot z, draaiing in graden; de ruwe zebra kijkt opzij
    'zebra': dict(front=Z, faces=18000, turn_neck=(.20, .42, -42), front_leg=[(.20, .47), (.18, .37), (.205, .21), (.215, .025)],
                  hind_leg=[(-.30, .47), (-.25, .37), (-.40, .27), (-.365, .025)],
                  hips=(-.28, .53), spine=(-.12, .54), chest=(.12, .52), neck1=(.23, .57), neck2=(.33, .67), head=(.43, .79),
                  nose=(.52, .62), tail=[(-.42, .60), (-.455, .48), (-.475, .36), (-.48, .27)]),
    # unbend: zie unbend(); de gewrichten horen bij de rechtgebogen houding
    'tiger': dict(front=(.763, 0, .670), unbend=(.12, .40, 38, .28, .46), faces=20000,
                  front_leg=[(.24, .40), (.265, .26), (.30, .10), (.34, .025)],
                  hind_leg=[(-.26, .42), (-.20, .27), (-.34, .14), (-.27, .025)],
                  hips=(-.26, .46), spine=(-.08, .46), chest=(.16, .45), neck1=(.32, .51), neck2=(.40, .55), head=(.46, .58),
                  nose=(.61, .51), tail=[(-.37, .48), (-.42, .33), (-.49, .19), (-.60, .20)]),
    'wolf': dict(front=(.17, 0, .985), unbend=(.18, .44, 76, .38, .52), faces=18000,
                 front_leg=[(.19, .42), (.17, .33), (.225, .13), (.27, .025)],
                 hind_leg=[(-.32, .47), (-.26, .33), (-.44, .17), (-.37, .025)],
                 hips=(-.32, .52), spine=(-.14, .53), chest=(.08, .53), neck1=(.22, .58), neck2=(.32, .63), head=(.42, .67),
                 nose=(.55, .58), tail=[(-.44, .56), (-.49, .42), (-.50, .29), (-.53, .17)]),
    'fox': dict(front=Z, unbend=(.24, .42, 45, .46, .58), faces=14000,
                front_leg=[(.22, .42), (.205, .33), (.235, .10), (.27, .025)],
                hind_leg=[(-.15, .44), (-.10, .31), (-.24, .18), (-.18, .025)],
                hips=(-.15, .50), spine=(-.02, .51), chest=(.12, .50), neck1=(.25, .56), neck2=(.31, .65), head=(.36, .71),
                nose=(.50, .63), tail=[(-.26, .53), (-.36, .38), (-.42, .22), (-.47, .06)]),
    'reindeer': dict(front=X, faces=18000, front_leg=[(.13, .44), (.12, .35), (.155, .19), (.18, .02)],
                     hind_leg=[(-.34, .46), (-.30, .36), (-.43, .27), (-.36, .02)],
                     hips=(-.32, .50), spine=(-.14, .50), chest=(.06, .50), neck1=(.20, .54), neck2=(.28, .60), head=(.36, .65),
                     nose=(.49, .55), tail=[(-.41, .56), (-.425, .55), (-.44, .54), (-.455, .53)]),
    'gorilla': dict(front=X, faces=18000, front_leg=[(.12, .66), (.08, .39), (.17, .12), (.18, .02)],
                    hind_leg=[(-.18, .40), (-.08, .25), (-.14, .07), (-.07, .02)],
                    hips=(-.20, .47), spine=(-.10, .56), chest=(.04, .66), neck1=(.10, .76), neck2=(.14, .80), head=(.18, .83),
                    nose=(.33, .72)),
}
SEA = {
    'clownfish': dict(front=-Z, faces=2600, tex=512),
    'tang': dict(front=Z, faces=2600, tex=512),
    'shark': dict(front=X, pitch=14, straight=3, faces=14000),
    'orca': dict(front=-Z, faces=12000),
    'dolphin': dict(front=Z, faces=12000),
    'manta': dict(front=(-.59, .81, 0), up=(.81, .59, 0), faces=12000, whip=True),
    'turtle': dict(front=X, faces=14000),
    'seal': dict(front=X, faces=14000, base=True),
    # De ruwe ara zit rechtop met de kop omlaag; in vlucht wijst de snavel naar voren
    'macaw': dict(front=Y, up=X, faces=9000, lift_head=(.29, .42, 80)),
}

PARENT = {'spine': 'hips', 'chest': 'spine', 'neck1': 'chest', 'neck2': 'neck1', 'head': 'neck2', 'ear_l': 'head', 'ear_r': 'head',
          'tail1': 'hips', 'tail2': 'tail1', 'tail3': 'tail2', 'trunk1': 'head', 'trunk2': 'trunk1', 'trunk3': 'trunk2', 'trunk4': 'trunk3'}
for _l in LEGS:
    PARENT.update({f'{_l}_a': 'chest' if _l[0] == 'f' else 'hips', f'{_l}_b': f'{_l}_a', f'{_l}_c': f'{_l}_b', f'{_l}_d': f'{_l}_c'})
ORDER = ['hips', 'spine', 'chest', 'neck1', 'neck2', 'head', 'ear_l', 'ear_r', 'tail1', 'tail2', 'tail3',
         'trunk1', 'trunk2', 'trunk3', 'trunk4'] + [f'{l}_{s}' for l in LEGS for s in 'abcd']


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def to_b(p):
    p = np.asarray(p, float)
    return np.stack([p[..., 0], -p[..., 2], p[..., 1]], -1)


# ---------- Inlezen ----------
def images(path):
    b = open(path, 'rb').read()
    n = struct.unpack('<I', b[12:16])[0]
    doc, off = json.loads(b[20:20 + n]), 28 + n
    m = doc['materials'][0]
    pbr = m['pbrMetallicRoughness']

    def get(ref):
        if not ref:
            return None
        v = doc['bufferViews'][doc['images'][doc['textures'][ref['index']]['source']]['bufferView']]
        s = off + v.get('byteOffset', 0)
        return Image.open(io.BytesIO(b[s:s + v['byteLength']])).convert('RGB')
    return get(pbr['baseColorTexture']), get(m.get('normalTexture')), get(pbr.get('metallicRoughnessTexture'))


def load(path):
    """Mesh in app-assen (Y omhoog), dubbele punten samengevoegd; UV's blijven per hoek bewaard."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    o = next(q for q in bpy.context.scene.objects if q.type == 'MESH')
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if o.data.has_custom_normals:
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.remove_doubles(threshold=1e-5)
    bpy.ops.object.mode_set(mode='OBJECT')
    return o


def get_v(o):
    a = np.empty(len(o.data.vertices) * 3, 'f4')
    o.data.vertices.foreach_get('co', a)
    a = a.reshape(-1, 3).astype(float)
    return np.stack([a[:, 0], a[:, 2], -a[:, 1]], -1)


def set_v(o, v):
    o.data.vertices.foreach_set('co', to_b(v).astype('f4').reshape(-1))
    o.data.update()


def orient(v, front, up=Y):
    f = np.asarray(front, float) / np.linalg.norm(front)
    u = np.asarray(up, float)
    u = u - f * (u @ f)
    u /= np.linalg.norm(u)
    return v @ np.stack([np.cross(u, f), u, f], 1)


def rot_x(v, deg, y=0., z=0.):
    """Kantelt om de dwarsas; `deg` mag per punt verschillen. Positief = neus omhoog."""
    a = np.radians(deg)
    dy, dz = v[:, 1] - y, v[:, 2] - z
    out = v.copy()
    out[:, 1] = y + dy * np.cos(a) + dz * np.sin(a)
    out[:, 2] = z - dy * np.sin(a) + dz * np.cos(a)
    return out


def arc(v, a, b, deg, y0):
    """Buigt alles voorbij z=a in een nette boog omhoog; voorbij z=b blijft de vorm star."""
    t = np.radians(deg)
    r = (b - a) / t
    s = v[:, 2] - a
    phi = np.clip(s / (b - a), 0, 1) * t
    rest = np.maximum(s - (b - a), 0)
    d = r - (v[:, 1] - y0)
    out = v.copy()
    k = s > 0
    out[k, 1] = (y0 + r - d * np.cos(phi) + rest * np.sin(phi))[k]
    out[k, 2] = (a + d * np.sin(phi) + rest * np.cos(phi))[k]
    return out


def unbend(v, a, b, deg, lo, hi):
    """Draait een kop die opzij kijkt weer recht: rolt de bocht in de nek (vanaf z=a, booglengte b-a) uit.

    Onder y=lo blijft alles staan (borst en voorpoten), boven y=hi werkt de volle correctie.
    """
    sg, t, L = np.sign(deg), np.radians(abs(deg)), b - a
    r = L / t
    x0 = np.median(v[(np.abs(v[:, 2] - a) < .03) & (v[:, 1] > hi - .05), 0])
    q, f = r - sg * (v[:, 0] - x0), v[:, 2] - a
    phi, rho = np.arctan2(f, q), np.hypot(q, f)
    # Voorbij de bocht draait de kop star mee
    end_q, end_f = q * np.cos(t) + f * np.sin(t), f * np.cos(t) - q * np.sin(t)
    past = phi > t
    x = x0 + sg * (r - np.where(past, end_q, rho))
    z = a + np.where(past, L + end_f, phi * r)
    k = np.where(f > 0, smooth(lo, hi, v[:, 1]), 0)
    out = v.copy()
    out[:, 0] += (x - v[:, 0]) * k
    out[:, 2] += (z - v[:, 2]) * k
    return out


def whip_tail(v):
    """De ruwe manta heeft een hoge kiel als staart; een echte manta heeft een dunne zweep."""
    v = v.copy()
    x, y, z = np.abs(v[:, 0]), v[:, 1], v[:, 2]
    near = (x > .03) & (x < .07)
    zs = np.linspace(.06, -.15, 12)
    top = [y[near & (np.abs(z - q) < .02)].max() for q in zs]
    surface = np.interp(z, zs[::-1], top[::-1])
    keel = (x < .024) & (z < .06) & (y > surface)
    y[keel] = surface[keel] + (y[keel] - surface[keel]) * .06
    tail = (x < .024) & (z < -.13)
    # de platte kiel ligt nu op y -.0115 tot -.006; het vinnetje eronder valt samen met de onderrand
    lo, hi = -.0115, -.006
    t = np.clip((-.13 - z) / .37, 0, 1)
    line = -.028 + .03 * t ** 2
    flat = line + (np.clip((y - lo) / (hi - lo), 0, 1) * 2 - 1) * (.012 * (1 - t) ** 1.5 + .0035)
    k = smooth(.13, .19, -z)
    y[tail] = (y * (1 - k) + flat * k)[tail]
    return v


def decimate(o, faces):
    n = sum(len(p.vertices) - 2 for p in o.data.polygons)
    if n > faces:
        m = o.modifiers.new('d', 'DECIMATE')
        m.ratio = faces / n
        m.use_collapse_triangulate = True
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_apply(modifier=m.name)


# ---------- Skelet ----------
def joints(v, s):
    J, tip = {}, {}
    p = lambda q, x=0.: np.array([x, q[1], q[0]])
    for b in ('hips', 'spine', 'chest', 'neck1', 'neck2', 'head'):
        J[b] = p(s[b])
    # Kop en nek volgen het echte midden, ook als het dier iets opzij kijkt
    for b in ('neck2', 'head'):
        near = np.abs(v[:, 2] - s[b][0]) < .02
        near &= np.abs(v[:, 1] - s[b][1]) < .12
        if near.sum() > 20:
            J[b][0] = (v[near, 0].min() + v[near, 0].max()) / 2 if s.get('centre_head', True) else 0
    tip['head'] = p(s['nose'], J['head'][0])
    for key, name in (('tail', 'tail'), ('trunk', 'trunk')):
        pts = s.get(key, [])
        for i, q in enumerate(pts):
            near = np.hypot(v[:, 2] - q[0], v[:, 1] - q[1]) < .035
            if key == 'trunk':
                near &= np.abs(v[:, 0]) < .06
            x = float(np.median(v[near, 0])) if near.sum() > 5 and i > 0 else 0.
            if i < len(pts) - 1:
                J[f'{name}{i + 1}'] = p(q, x)
            else:
                tip[f'{name}{i}'] = p(q, x)
    if 'ears' in s:
        z, y, x = s['ears']
        J['ear_l'], J['ear_r'] = np.array([x, y, z]), np.array([-x, y, z])
        tip['ear_l'], tip['ear_r'] = np.array([.30, y, z - .05]), np.array([-.30, y, z - .05])
    for leg in LEGS:
        side = 1 if leg[1] == 'l' else -1
        pts = s['front_leg' if leg[0] == 'f' else 'hind_leg']
        found = []
        for i, (z, y) in enumerate(pts):
            for thick in (.018, .03, .05):
                q = v[(np.abs(v[:, 1] - y) < thick) & (np.abs(v[:, 2] - z) < .1) & (v[:, 0] * side > .004)]
                if len(q) > 8:
                    break
            if i >= 2 and len(q) > 8:
                found.append((np.array([(q[:, 0].min() + q[:, 0].max()) / 2, y, (q[:, 2].min() + q[:, 2].max()) / 2 if i == 2 else z])))
            else:
                found.append(np.array([np.nan, y, z]))
        cx = found[2][0]
        # Poten kunnen links en rechts iets verschillen: schuif de voet mee met de pols
        found[3][2] += np.clip(found[2][2] - pts[2][0], -.05, .05)
        found[1][0] = cx * .97
        found[0][0] = cx * .85
        for i, k in enumerate('abcd'):
            J[f'{leg}_{k}'] = found[i]
        toe = found[3].copy()
        toe[2] += .03
        toe[1] = .008
        tip[f'{leg}_d'] = toe
    kids = {'hips': 'spine', 'spine': 'chest', 'chest': 'neck1', 'neck1': 'neck2', 'neck2': 'head'}
    for l in LEGS:
        kids.update({f'{l}_a': f'{l}_b', f'{l}_b': f'{l}_c', f'{l}_c': f'{l}_d'})
    for i in (1, 2, 3):
        kids[f'tail{i}'] = f'tail{i + 1}'
        kids[f'trunk{i}'] = f'trunk{i + 1}'
    for b in J:
        if b not in tip:
            tip[b] = J[kids[b]]
    return J, tip


def largest_only(o):
    """Losse snippers (een tweede staartpluim, een bijklauw) horen niet bij het dier."""
    e = np.empty(len(o.data.edges) * 2, 'i4')
    o.data.edges.foreach_get('vertices', e)
    n = len(o.data.vertices)
    _, lab = connected_components(coo_matrix((np.ones(len(e) // 2), (e[::2], e[1::2])), (n, n)), directed=False)
    drop = lab != np.bincount(lab).argmax()
    if not drop.any():
        return
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.delete(bm, geom=[q for q in bm.verts if drop[q.index]], context='VERTS')
    bm.to_mesh(o.data)
    bm.free()


def heat(o, J, tip, voxel=.007):
    """Warmtediffusie op een gesloten hulpmesh; daarna overzetten naar het echte model."""
    px = o.copy()
    px.data = o.data.copy()
    bpy.context.collection.objects.link(px)
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = px
    px.select_set(True)
    m = px.modifiers.new('r', 'REMESH')
    m.mode, m.voxel_size = 'VOXEL', voxel
    bpy.ops.object.modifier_apply(modifier=m.name)
    largest_only(px)
    arm = bpy.data.objects.new('skelet', bpy.data.armatures.new('skelet'))
    bpy.context.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    order = [b for b in ORDER if b in J]
    for b in order:
        e = arm.data.edit_bones.new(b)
        e.head, e.tail = to_b(J[b]), to_b(tip[b])
    for b in order:
        if b in PARENT:
            arm.data.edit_bones[b].parent = arm.data.edit_bones[PARENT[b]]
    bpy.ops.object.mode_set(mode='OBJECT')
    px.select_set(True)
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    pv = get_v(px)
    W = np.zeros((len(pv), len(order)))
    idx = {g.index: order.index(g.name) for g in px.vertex_groups if g.name in order}
    for i, vert in enumerate(px.data.vertices):
        for g in vert.groups:
            if g.group in idx:
                W[i, idx[g.group]] = g.weight
    ok = W.sum(1) > .01
    print('  hulpmesh', len(pv), 'zonder gewicht', int((~ok).sum()))
    if ok.mean() < .9:
        # Eén ongelukkig driehoekje is genoeg om vast te lopen; een ander raster lost dat op
        bpy.data.objects.remove(px)
        bpy.data.objects.remove(arm)
        if voxel > .013:
            raise SystemExit('Warmtediffusie mislukt')
        return heat(o, J, tip, voxel + .0011)
    # Overgangen uitsmeren: anders prikt de knie door de flank als de poot in galop opvouwt
    e = np.empty(len(px.data.edges) * 2, 'i4')
    px.data.edges.foreach_get('vertices', e)
    n = len(pv)
    A = coo_matrix((np.ones(len(e)), (np.r_[e[::2], e[1::2]], np.r_[e[1::2], e[::2]])), (n, n)).tocsr()
    deg = np.maximum(np.asarray(A.sum(1)), 1)
    for _ in range(round(24 * (.007 / voxel) ** 2)):
        W = W * .4 + (A @ W) / deg * .6
    v = get_v(o)
    d, i = cKDTree(pv[ok]).query(v, k=6)
    w = 1 / (d + 1e-4)
    out = (W[ok][i] * (w / w.sum(1, keepdims=True))[..., None]).sum(1)
    return order, out / out.sum(1, keepdims=True)


def tidy(name, order, v, W, J):
    """Regels die warmtediffusie niet kan weten."""
    c = {b: i for i, b in enumerate(order)}

    def blend(bone, k):
        W[:] = W * (1 - k[:, None])
        W[:, c[bone]] += k
    # Een poot trekt nooit aan de andere kant van het lijf
    for l in LEGS:
        side = 1 if l[1] == 'l' else -1
        k = smooth(-.02, .02, v[:, 0] * side)
        for s in 'abcd':
            W[:, c[f'{l}_{s}']] *= k
    W /= np.maximum(W.sum(1, keepdims=True), 1e-9)
    if name == 'elephant':
        for side, ear in ((1, 'ear_l'), (-1, 'ear_r')):
            x = v[:, 0] * side
            blend(ear, smooth(.13, .20, x) * smooth(.40, .46, v[:, 1]) * smooth(.06, .085, v[:, 2] + (x - .2) * .25))
        tusk = (np.abs(v[:, 0]) > .062) & (v[:, 2] > .30) & (v[:, 1] < .50)
        blend('head', tusk.astype(float))
    if name in ('gazelle', 'giraffe', 'reindeer'):
        # Hoorns, oren en snuit zijn star
        blend('head', smooth(J['head'][1] + .02, J['head'][1] + .06, v[:, 1]))
    return W / W.sum(1, keepdims=True)


# ---------- GLB schrijven ----------
def export(path, o, tex, rough, J=None, order=None, W=None):
    me = o.data
    me.calc_loop_triangles()
    nl = len(me.loops)
    li = np.empty(nl, 'i4'); me.loops.foreach_get('vertex_index', li)
    uv = np.empty(nl * 2, 'f4'); me.uv_layers[0].data.foreach_get('uv', uv)
    uv = uv.reshape(-1, 2)
    tri = np.empty(len(me.loop_triangles) * 3, 'i4'); me.loop_triangles.foreach_get('loops', tri)
    v = get_v(o)
    # Gladde normalen, gewogen naar oppervlak
    f = li[tri].reshape(-1, 3)
    fn = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    n = np.zeros_like(v)
    for k in range(3):
        np.add.at(n, f[:, k], fn)
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    key = np.concatenate([li[:, None], np.round(uv * 8192).astype('i4')], 1)
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    vi, uv = li[first], uv[first].copy()
    uv[:, 1] = 1 - uv[:, 1]
    f = inv.reshape(-1)[tri].reshape(-1, 3)

    buf, views, acc = bytearray(), [], []

    def view(b, target=None, stride=None):
        buf.extend(b'\0' * (-len(buf) % 4))
        views.append({'buffer': 0, 'byteOffset': len(buf), 'byteLength': len(b), **({'target': target} if target else {}), **({'byteStride': stride} if stride else {})})
        buf.extend(b)
        return len(views) - 1

    def add(a, typ, comp, target=None, mm=False, norm=False, stride=None):
        x = {'bufferView': view(a.tobytes(), target, stride), 'componentType': comp, 'count': len(a), 'type': typ, **({'normalized': True} if norm else {})}
        if mm:
            x['min'], x['max'] = a.min(0).tolist(), a.max(0).tolist()
        acc.append(x)
        return len(acc) - 1
    pad = lambda a: np.concatenate([a, np.zeros((len(a), 1))], 1)
    at = {'POSITION': add(v[vi].astype('<f4'), 'VEC3', 5126, 34962, True),
          'NORMAL': add(pad(np.round(n[vi] * 127)).astype('i1'), 'VEC3', 5120, 34962, norm=True, stride=4),
          'TEXCOORD_0': add(uv.astype('<f4'), 'VEC2', 5126, 34962)}
    nodes, skins, roots = [{'mesh': 0, 'name': 'huid', **({'skin': 0} if J else {})}], [], [0]
    if J:
        w = W[vi]
        top = np.argsort(-w, 1)[:, :4]
        w = np.take_along_axis(w, top, 1)
        w /= w.sum(1, keepdims=True)
        wi = np.round(w * 255).astype(int)
        wi[:, 0] += 255 - wi.sum(1)
        at['JOINTS_0'] = add(top.astype('u1'), 'VEC4', 5121, 34962)
        at['WEIGHTS_0'] = add(wi.astype('u1'), 'VEC4', 5121, 34962, norm=True)
        ib = []
        for b in order:
            par = PARENT.get(b)
            nodes.append({'name': b, 'translation': (J[b] - (J[par] if par else 0)).tolist()})
            m = np.eye(4)
            m[:3, 3] = -J[b]
            ib.append(m.T.reshape(-1))
        for b in order:
            kids = [order.index(k) + 1 for k in order if PARENT.get(k) == b]
            if kids:
                nodes[order.index(b) + 1]['children'] = kids
        roots.append(order.index('hips') + 1)
        skins = [{'joints': list(range(1, len(order) + 1)), 'inverseBindMatrices': add(np.array(ib).astype('<f4'), 'MAT4', 5126)}]
    big = len(vi) > 65535
    idx = add(f.astype('<u4' if big else '<u2').reshape(-1), 'SCALAR', 5125 if big else 5123, 34963)
    ims = []
    for im, q in tex:
        s = io.BytesIO()
        im.save(s, 'WEBP', quality=q, method=6)
        ims.append({'bufferView': view(s.getvalue()), 'mimeType': 'image/webp'})
    mat = {'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}, 'metallicFactor': 0, 'roughnessFactor': rough}}
    if len(ims) > 1:
        mat['normalTexture'] = {'index': 1}
    doc = {'asset': {'version': '2.0', 'generator': 'wildspoor rig.py'}, 'scene': 0, 'scenes': [{'nodes': roots}], 'nodes': nodes,
           'extensionsUsed': ['EXT_texture_webp'], 'extensionsRequired': ['EXT_texture_webp'],
           'meshes': [{'primitives': [{'attributes': at, 'indices': idx, 'material': 0}]}], 'materials': [mat], 'images': ims,
           'textures': [{'extensions': {'EXT_texture_webp': {'source': i}}} for i in range(len(ims))],
           'accessors': acc, 'bufferViews': views, 'buffers': [{'byteLength': 0}], **({'skins': skins} if skins else {})}
    buf.extend(b'\0' * (-len(buf) % 4))
    doc['buffers'][0]['byteLength'] = len(buf)
    j = json.dumps(doc, separators=(',', ':')).encode()
    j += b' ' * (-len(j) % 4)
    with open(path, 'wb') as h:
        h.write(struct.pack('<4sII', b'glTF', 2, 28 + len(j) + len(buf)) + struct.pack('<I4s', len(j), b'JSON') + j + struct.pack('<I4s', len(buf), b'BIN\0') + buf)
    print(f'  {len(f)} driehoeken, {len(vi)} punten, {os.path.getsize(path) // 1024} kB')


def textures(path, size):
    col, nor, mr = images(path)
    rough = float(np.asarray(mr)[..., 1].mean() / 255) if mr else .8
    out = [(col.resize((size, size), Image.LANCZOS), 86)]
    if nor:
        out.append((nor.resize((size, size), Image.LANCZOS), 82))
    return out, round(float(np.clip(rough, .35, .9)), 2)


def main(src, dst, names):
    for name in names or [*LAND, *SEA]:
        path = os.path.join(src, name + '.glb')
        print(name)
        o = load(path)
        largest_only(o)
        s = LAND.get(name) or SEA[name]
        v = orient(get_v(o), s['front'], s.get('up', Y))
        if name in LAND:
            lo, hi = v.min(0), v.max(0)
            v -= [(lo[0] + hi[0]) / 2 if s.get('mid') is None else s['mid'], lo[1], (lo[2] + hi[2]) / 2]
            if 'unbend' in s:
                v = unbend(v, *s['unbend'])
                v[:, 2] -= (v[:, 2].min() + v[:, 2].max()) / 2
            if name == 'reindeer':
                # Een rendier heeft een kort staartje, geen pompon
                q = (v[:, 2] < -.41) & (v[:, 1] > .48)
                base = np.array([np.median(v[q, 0]), .56, -.41])
                v[q] = base + (v[q] - base) * [.55, .6, .5] - Y * ((-.41 - v[q, 2]) * .35)[:, None]
            set_v(o, v)
            decimate(o, s['faces'])
            v = get_v(o)
            # Romp in het midden, ook als staart of kop opzij steekt
            t = v[(np.abs(v[:, 2]) < .1) & (v[:, 1] > s['hips'][1] - .05)]
            v[:, 0] -= (t[:, 0].min() + t[:, 0].max()) / 2
            if 'turn_neck' in s:
                a, b, deg = s['turn_neck']
                x = np.median(v[np.abs(v[:, 2] - a) < .02, 0])
                flip = np.sign(deg)
                k = v[:, 1] > .5
                q = v[k][:, [1, 0, 2]] * [1, flip, 1]
                v[k] = ((arc(q, a, b, abs(deg), x * flip)) * [1, flip, 1])[:, [1, 0, 2]]
            set_v(o, v)
            J, tip = joints(v, s)
            order, W = heat(o, J, tip)
            W = tidy(name, order, v, W, J)
            tex, rough = textures(path, 1024)
            export(os.path.join(dst, name + '.glb'), o, tex, rough, J, order, W)
            continue
        if 'pitch' in s:
            v = rot_x(v, s['pitch'])
        lo, hi = v.min(0), v.max(0)
        v = (v - (lo + hi) / 2) / (hi[2] - lo[2])
        if 'straight' in s:
            zs = np.linspace(-.46, .46, 40)
            mid = []
            for z in zs:
                q = v[np.abs(v[:, 2] - z) < .02]
                # Alleen de romp telt, dus vinnen (ver van de mediaan) vallen weg
                q = q[np.abs(q[:, 0] - np.median(q[:, 0])) < .13]
                mid.append((q[:, 0].min() + q[:, 0].max()) / 2)
            v[:, 0] -= np.polyval(np.polyfit(zs, mid, s['straight']), v[:, 2])
        lo, hi = v.min(0), v.max(0)
        v = (v - (lo + hi) / 2) / (hi[2] - lo[2])
        if 'lift_head' in s:
            a, b, deg = s['lift_head']
            mid = np.abs(v[:, 0]) < .05
            y0 = np.median(v[mid & (np.abs(v[:, 2] - a) < .03), 1])
            k = 1 - smooth(.05, .085, np.abs(v[:, 0]))[:, None]
            v = v * (1 - k) + arc(v, a, b, deg, y0) * k
        if s.get('whip'):
            v = whip_tail(v)
        if s.get('base'):
            v[:, 1] -= v[:, 1].min()
        set_v(o, v)
        decimate(o, s['faces'])
        tex, rough = textures(path, s.get('tex', 1024))
        export(os.path.join(dst, name + '.glb'), o, tex, rough)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], sys.argv[3:])
