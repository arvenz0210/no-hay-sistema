// Wall-space contact between the two lips of a slit. Compute the clearance
// over their actual overlap, including pairs that only cross at their edges.
function contactLift(upper, lower, thickness, buffers) {
  if (
    upper.minZ >= lower.maxZ + thickness ||
    upper.maxX <= lower.minX ||
    upper.minX >= lower.maxX ||
    upper.maxY <= lower.minY ||
    upper.minY >= lower.maxY ||
    !upper.area ||
    !lower.area
  )
    return 0

  let [input, output] = buffers
  input.set(upper.xy)
  let count = 3
  for (let i = 0; i < 6; i += 2) {
    const j = (i + 2) % 6,
      x = lower.xy[i],
      y = lower.xy[i + 1]
    const dx = lower.xy[j] - x,
      dy = lower.xy[j + 1] - y
    let ax = input[2 * count - 2],
      ay = input[2 * count - 1]
    let da = lower.area * (dx * (ay - y) - dy * (ax - x))
    let written = 0
    for (let k = 0; k < count; k++) {
      const bx = input[2 * k],
        by = input[2 * k + 1]
      const db = lower.area * (dx * (by - y) - dy * (bx - x))
      if ((da < 0) !== (db < 0)) {
        const t = da / (da - db)
        output[written++] = ax + t * (bx - ax)
        output[written++] = ay + t * (by - ay)
      }
      if (db >= 0) {
        output[written++] = bx
        output[written++] = by
      }
      ax = bx
      ay = by
      da = db
    }
    count = written / 2
    if (count < 3) return 0
    const swap = input
    input = output
    output = swap
  }
  // Both triangles are planes, so their greatest penetration is at a corner
  // of the clipped polygon. Increase wall clearance on the lifted lip only.
  let lift = 0
  for (let i = 0; i < 2 * count; i += 2) {
    const x = input[i],
      y = input[i + 1]
    const bottom = lower.z + (x - lower.xy[0]) * lower.sx + (y - lower.xy[1]) * lower.sy
    const top = upper.z + (x - upper.xy[0]) * upper.sx + (y - upper.xy[1]) * upper.sy
    lift = Math.max(lift, bottom + thickness - top)
  }
  return lift
}

function projectFace(face, pos) {
  const [a, b, c] = face.vertices
  const xy = face.xy
  for (let i = 0; i < 3; i++) {
    const j = 3 * face.vertices[i]
    xy[2 * i] = pos[j]
    xy[2 * i + 1] = pos[j + 1]
  }
  face.minX = Math.min(xy[0], xy[2], xy[4])
  face.maxX = Math.max(xy[0], xy[2], xy[4])
  face.minY = Math.min(xy[1], xy[3], xy[5])
  face.maxY = Math.max(xy[1], xy[3], xy[5])
  const z = pos[3 * a + 2],
    zb = pos[3 * b + 2],
    zc = pos[3 * c + 2]
  face.minZ = Math.min(z, zb, zc)
  face.maxZ = Math.max(z, zb, zc)
  const dxB = xy[2] - xy[0],
    dyB = xy[3] - xy[1]
  const dxC = xy[4] - xy[0],
    dyC = xy[5] - xy[1]
  const area = dxB * dyC - dxC * dyB
  face.area = Math.abs(area) > 1e-10 ? area : 0
  if (!face.area) return
  face.z = z
  face.sx = ((zb - z) * dyC - (zc - z) * dyB) / area
  face.sy = (dxB * (zc - z) - dxC * (zb - z)) / area
}

export function tearContact(topology, lattice, corners, nearby, freedom, thickness) {
  const { opposite, faces } = lattice
  const { blocked, retained, broken } = topology
  const pairs = new Set(),
    faceCount = faces.length / 3
  // Walk through intact bonds. UV neighbors across the slit can be on a
  // different piece of paper and must never share a pressure correction.
  function patch(seed) {
    const queue = [seed],
      seen = new Set(queue)
    let start = 0
    for (let ring = 0; ring < 6; ring++) {
      const end = queue.length
      for (; start < end; start++) {
        for (let h = 3 * queue[start]; h < 3 * queue[start] + 3; h++) {
          if (blocked[h] || opposite[h] < 0) continue
          const f = Math.floor(opposite[h] / 3)
          if (seen.has(f)) continue
          seen.add(f)
          queue.push(f)
        }
      }
    }
    return seen
  }
  for (const [key, start] of broken) {
    const h = lattice.halfEdges.get(key)
    if (h === undefined) continue
    const k = opposite[h]
    if (k < 0 || !retained[Math.floor(h / 3)] || !retained[Math.floor(k / 3)]) continue
    const upper = patch(Math.floor((faces[h] === start ? h : k) / 3))
    const lower = patch(Math.floor((faces[h] === start ? k : h) / 3))
    for (const a of upper) {
      if (lower.has(a)) continue
      for (const b of lower) if (!upper.has(b)) pairs.add(a * faceCount + b)
    }
  }
  if (!pairs.size) return null
  const facesById = new Map(),
    contacts = []
  function face(id) {
    if (!facesById.has(id))
      facesById.set(id, {
        vertices: corners.slice(3 * id, 3 * id + 3),
        xy: new Float64Array(6),
      })
    return facesById.get(id)
  }
  for (const pair of pairs) {
    const a = face(Math.floor(pair / faceCount)),
      b = face(pair % faceCount)
    // At the tip, faces that still share a vertex are one continuous sheet.
    if (!a.vertices.some((i) => b.vertices.includes(i))) contacts.push([a, b])
  }
  const lifts = new Float32Array(nearby.length)
  const buffers = [new Float64Array(16), new Float64Array(16)]
  return (pos) => {
    const active = []
    lifts.fill(0)
    for (const f of facesById.values()) projectFace(f, pos)
    for (const [upper, lower] of contacts) {
      const lift = contactLift(upper, lower, thickness, buffers)
      if (!lift) continue
      for (const v of upper.vertices) {
        if (!lifts[v]) active.push(v)
        lifts[v] = Math.max(lifts[v], lift)
      }
    }
    // Pressure decays into the connected flap to keep the bend continuous.
    for (let i = 0; i < active.length; i++) {
      const v = active[i],
        carry = lifts[v] * 0.72 - 0.001
      for (const n of nearby[v]) {
        if (carry <= lifts[n] || !freedom[n]) continue
        lifts[n] = carry
        active.push(n)
      }
    }
    for (let i = 0; i < lifts.length; i++) pos[3 * i + 2] += lifts[i] * freedom[i]
  }
}
