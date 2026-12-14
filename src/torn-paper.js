import * as THREE from 'three'
import { paperFreedom } from './tape-contact.js'
import { tearContact } from './tear-contact.js'
import { paperLattice, nextCorner, bondKey } from './tear-grid.js'

function makeGeometry(positions, uv, indices) {
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  if (uv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  geo.computeBoundingSphere()
  return geo
}

// Across a growing tear, two vertices may have the same UV on opposite lips.
// The triangle corner identifies which piece of printed paper to carry forward.
export function transferTearPose(front, oldCorners, vertexCorners, materialUV = paperLattice().uv) {
  const position = front.attributes.position.array
  const pose = new Float32Array(vertexCorners.length * 3)
  if (oldCorners) {
    for (let i = 0; i < vertexCorners.length; i++) {
      const j = 3 * oldCorners[vertexCorners[i]]
      pose[3 * i] = position[j]
      pose[3 * i + 1] = position[j + 1]
      pose[3 * i + 2] = position[j + 2]
    }
    return pose
  }
  // The first cut changes the intact plane to the irregular fiber grid.
  // Interpolate each new vertex on the old rendered triangle.
  const { faces } = paperLattice()
  const { widthSegments: cols, heightSegments: rows } = front.parameters
  for (let i = 0; i < vertexCorners.length; i++) {
    const [u, v] = materialUV[faces[vertexCorners[i]]]
    const x = u * cols,
      y = (1 - v) * rows
    const col = Math.min(cols - 1, Math.floor(x)),
      row = Math.min(rows - 1, Math.floor(y))
    const s = x - col,
      t = y - row,
      a = row * (cols + 1) + col
    const b = a + cols + 1,
      d = a + 1,
      c = b + 1
    for (let k = 0; k < 3; k++) {
      pose[3 * i + k] =
        s + t <= 1
          ? (1 - s - t) * position[3 * a + k] + s * position[3 * d + k] + t * position[3 * b + k]
          : (s + t - 1) * position[3 * c + k] +
            (1 - t) * position[3 * d + k] +
            (1 - s) * position[3 * b + k]
    }
  }
  return pose
}

export function looseSurface(triangles, point, vertexCorners, uv = paperLattice().uv) {
  const { faces } = paperLattice(),
    keys = new Map(),
    xyz = [],
    tex = [],
    indices = []
  for (const f of triangles)
    for (let j = 0; j < 3; j++) {
      const id = faces[3 * f + j]
      if (!keys.has(id)) {
        keys.set(id, keys.size)
        vertexCorners?.push(3 * f + j)
        tex.push(...uv[id])
        xyz.push(...point(...uv[id]))
      }
      indices.push(keys.get(id))
    }
  return makeGeometry(xyz, tex, indices)
}

export function tornSheet(topology, point, thickness) {
  const lattice = paperLattice()
  const { faces, opposite } = lattice
  const uv = topology.materialUV
  const { blocked, retained, broken } = topology
  const corners = new Int32Array(faces.length).fill(-1),
    vertexCorners = [],
    source = [],
    indices = [],
    tex = []
  const edges = [],
    xyz = []
  // Vertices are shared around each connected fan. At a slit the two lips
  // acquire separate vertices and can bend apart without stretching the print.
  for (let h = 0; h < faces.length; h++) {
    if (!retained[Math.floor(h / 3)]) continue
    if (corners[h] < 0) {
      const id = source.length,
        pending = [h]
      corners[h] = id
      const uvId = faces[h]
      vertexCorners.push(h)
      source.push(uvId)
      tex.push(...uv[uvId])
      xyz.push(...point(...uv[uvId]))
      while (pending.length) {
        const k = pending.pop(),
          prev = nextCorner(nextCorner(k))
        for (const n of [
          opposite[k] >= 0 && !blocked[k] ? nextCorner(opposite[k]) : -1,
          opposite[prev] >= 0 && !blocked[prev] ? opposite[prev] : -1,
        ]) {
          if (n >= 0 && corners[n] < 0) {
            corners[n] = id
            pending.push(n)
          }
        }
      }
    }
    indices.push(corners[h])
    if (blocked[h] || opposite[h] < 0) edges.push(h)
  }
  const loops = [],
    visited = new Set()
  for (const first of edges) {
    if (visited.has(first)) continue
    const loop = []
    let h = first
    while (!visited.has(h)) {
      visited.add(h)
      loop.push(corners[h])
      h = nextCorner(h)
      while (opposite[h] >= 0 && !blocked[h]) h = nextCorner(opposite[h])
    }
    loops.push(loop)
  }
  const nearby = Array.from({ length: source.length }, () => [])
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i],
      b = indices[i + 1],
      c = indices[i + 2]
    nearby[a].push(b, c)
    nearby[b].push(a, c)
    nearby[c].push(a, b)
  }
  const offsets = new Float32Array(xyz.length),
    counts = new Uint8Array(source.length)
  const seeds = [],
    tearEdges = []
  for (const h of edges) {
    if (!blocked[h]) continue
    const a = corners[h],
      b = corners[nextCorner(h)],
      start = faces[h],
      end = faces[nextCorner(h)]
    const dx = xyz[3 * b] - xyz[3 * a],
      dy = xyz[3 * b + 1] - xyz[3 * a + 1],
      length = Math.hypot(dx, dy)
    const pulled = broken.get(bondKey(start, end)) === start
    const opening = pulled ? 0.027 : 0.005,
      lift = pulled ? 0.093 : 0.016
    tearEdges.push([a, b])
    for (const i of [a, b]) {
      if (!counts[i]) seeds.push(i)
      counts[i]++
      offsets[3 * i] -= (dy / length) * opening
      offsets[3 * i + 1] += (dx / length) * opening
      offsets[3 * i + 2] += lift
    }
  }
  const dist = new Int8Array(source.length).fill(-1)
  for (const i of seeds) {
    dist[i] = 0
    for (let d = 0; d < 3; d++) offsets[3 * i + d] /= counts[i]
  }
  for (let head = 0; head < seeds.length; head++) {
    const i = seeds[head]
    if (dist[i] === 8) continue
    for (const n of nearby[i]) {
      if (dist[n] >= 0) continue
      dist[n] = dist[i] + 1
      seeds.push(n)
      for (let d = 0; d < 3; d++) offsets[3 * n + d] = offsets[3 * i + d] * 0.74
    }
  }
  const free = Float32Array.from(source, (id) => paperFreedom(...uv[id]))
  for (const i of seeds) {
    const freedom = free[i]
    for (let d = 0; d < 3; d++) xyz[3 * i + d] += freedom * offsets[3 * i + d]
  }
  const resolveContact = tearContact(topology, lattice, corners, nearby, free, thickness)
  const front = makeGeometry(xyz, tex, indices)
  const back = [],
    backIndices = []
  for (let i = 0; i < xyz.length; i += 3) back.push(xyz[i], xyz[i + 1], xyz[i + 2] - thickness)
  for (let i = 0; i < indices.length; i += 3)
    backIndices.push(indices[i], indices[i + 2], indices[i + 1])
  const rim = []
  for (const loop of loops) {
    const base = back.length / 3
    for (const i of loop) {
      back.push(xyz[3 * i], xyz[3 * i + 1], xyz[3 * i + 2])
      rim.push(i)
    }
    for (let k = 0; k < loop.length; k++) {
      const j = (k + 1) % loop.length,
        a = loop[k],
        b = loop[j]
      backIndices.push(a, base + j, base + k, a, b, base + j)
    }
  }
  const reverse = makeGeometry(back, null, backIndices)
  // Narrow irregular exposed pulp along the inked seam, with tapered loose fibers.
  const fibers = [],
    fiberRefs = [],
    fiberIndices = []
  let r = 197
  const rand = () => (r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 4294967296
  for (const [a, b] of tearEdges) {
    const ax = xyz[a * 3],
      ay = xyz[a * 3 + 1],
      az = xyz[a * 3 + 2]
    const dx = xyz[b * 3] - ax,
      dy = xyz[b * 3 + 1] - ay,
      dz = xyz[b * 3 + 2] - az
    const len = Math.hypot(dx, dy),
      nx = dy / len,
      ny = -dx / len
    for (let i = 0; i < 5; i++) {
      const t = (i + rand() * 0.8) / 5,
        w = 0.0007 + rand() * 0.0016,
        l = 0.002 + rand() * 0.009
      const x = ax + dx * t,
        y = ay + dy * t,
        z = az + dz * t + 0.0019,
        j = fibers.length / 3
      fibers.push(
        x - w * ny,
        y + w * nx,
        z,
        x + w * ny,
        y - w * nx,
        z,
        x + nx * l + dx * 0.045,
        y + ny * l + dy * 0.045,
        z + rand() * 0.002
      )
      fiberIndices.push(j, j + 1, j + 2)
      fiberRefs.push([a, b, t])
    }
  }
  const fuzz = makeGeometry(fibers, null, fiberIndices)
  const outlines = loops.map((loop) =>
    loop.map((i) => [xyz[3 * i], xyz[3 * i + 1], xyz[3 * i + 2]])
  )
  function boundaryPoint(u, v, cutOnly = false) {
    let nearest = 0,
      best = Infinity
    const list = cutOnly ? tearEdges.flat() : rim
    for (const i of list) {
      const d = ((tex[i * 2] - u) * 1.414) ** 2 + (tex[i * 2 + 1] - v) ** 2
      if (d < best) {
        best = d
        nearest = i
      }
    }
    return [xyz[3 * nearest], xyz[3 * nearest + 1], xyz[3 * nearest + 2]]
  }
  return {
    front,
    resolveContact,
    reverse,
    fuzz,
    outlines,
    loops,
    rim,
    fiberRefs,
    boundaryPoint,
    corners,
    vertexCorners,
  }
}
