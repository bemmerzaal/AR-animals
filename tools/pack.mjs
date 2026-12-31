// Pakt de geometrie van de dieren compacter in (EXT_meshopt_compression), zonder dat de app iets merkt:
// na het uitpakken zijn het gewone floats in dezelfde maat. Draai dit na tools/rig.py.
//   node tools/pack.mjs public/animals/*.glb
import { readFileSync, writeFileSync } from 'node:fs'
import { MeshoptEncoder as enc } from 'meshoptimizer'

await enc.ready
const EXT = 'EXT_meshopt_compression'
const TYPES = { 5120: Int8Array, 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }
const N = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }

for (const file of process.argv.slice(2)) {
  const src = readFileSync(file), jl = src.readUInt32LE(12)
  const doc = JSON.parse(src.subarray(20, 20 + jl)), bin = src.subarray(28 + jl)
  if (doc.extensionsUsed?.includes(EXT)) continue
  const prim = doc.meshes[0].primitives[0]
  const bytes = (i) => { const v = doc.bufferViews[i]; return new Uint8Array(bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength)) }
  const ia = doc.accessors[prim.indices], iv = bytes(ia.bufferView)
  const idx = Uint32Array.from(new TYPES[ia.componentType](iv.buffer, 0, ia.count))
  // Volgorde aanpassen aan de grafische kaart; dat comprimeert ook beter
  const [remap, unique] = enc.reorderMesh(idx, true, true)
  const out = [], views = new Map()
  for (const a of Object.values(prim.attributes)) {
    const acc = doc.accessors[a], raw = bytes(acc.bufferView)
    const size = TYPES[acc.componentType].BYTES_PER_ELEMENT * N[acc.type], stride = Math.ceil((doc.bufferViews[acc.bufferView].byteStride ?? size) / 4) * 4
    let data = new Uint8Array(unique * stride)
    for (let i = 0; i < acc.count; i++) if (remap[i] !== 0xffffffff) data.set(raw.subarray(i * stride, i * stride + size), remap[i] * stride)
    let filter
    if (acc.componentType === 5126) {
      // 14 bits per as: op een dier van 2 meter is dat ruim een tiende millimeter
      data = enc.encodeFilterExp(new Float32Array(data.buffer), unique, stride, 14, 'SharedComponent')
      filter = 'EXPONENTIAL'
    }
    acc.count = unique
    views.set(acc.bufferView, { data: enc.encodeVertexBuffer(data, unique, stride), ext: { byteStride: stride, count: unique, mode: 'ATTRIBUTES', filter }, length: unique * stride })
  }
  const wide = unique > 65535 ? 4 : 2, tri = wide === 4 ? idx : Uint16Array.from(idx)
  ia.componentType = wide === 4 ? 5125 : 5123
  views.set(ia.bufferView, { data: enc.encodeIndexBuffer(new Uint8Array(tri.buffer), idx.length, wide), ext: { byteStride: wide, count: idx.length, mode: 'TRIANGLES' }, length: idx.length * wide })
  let at = 0, virtual = 0
  const push = (d) => { const o = at; out.push(Buffer.from(d)); at += d.length; const pad = -at & 3; if (pad) { out.push(Buffer.alloc(pad)); at += pad } return o }
  doc.bufferViews = doc.bufferViews.map((v, i) => {
    const p = views.get(i)
    if (!p) { const d = bytes(i); return { ...v, buffer: 0, byteOffset: push(d), byteLength: d.length } }
    const view = { buffer: 1, byteOffset: virtual, byteLength: p.length, ...(v.target ? { target: v.target } : {}), ...(p.ext.mode === 'ATTRIBUTES' ? { byteStride: p.ext.byteStride } : {}),
      extensions: { [EXT]: { buffer: 0, byteOffset: push(p.data), byteLength: p.data.length, ...p.ext } } }
    virtual += Math.ceil(p.length / 4) * 4
    return view
  })
  doc.buffers = [{ byteLength: at }, { byteLength: virtual, extensions: { [EXT]: { fallback: true } } }]
  for (const k of ['extensionsUsed', 'extensionsRequired']) doc[k] = [...(doc[k] ?? []), EXT]
  let json = Buffer.from(JSON.stringify(doc))
  json = Buffer.concat([json, Buffer.alloc(-json.length & 3, 32)])
  const head = Buffer.alloc(20), mid = Buffer.alloc(8)
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + json.length + at, 8); head.writeUInt32LE(json.length, 12); head.writeUInt32LE(0x4e4f534a, 16)
  mid.writeUInt32LE(at, 0); mid.writeUInt32LE(0x004e4942, 4)
  const glb = Buffer.concat([head, json, mid, ...out])
  writeFileSync(file, glb)
  console.log(file.split('/').pop(), src.length >> 10, '->', glb.length >> 10, 'kB')
}
