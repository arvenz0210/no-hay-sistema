import { paperFreedom, tearLimitV } from './tape-contact.js'

// Vertex ids are part of the on-disk project format. The lattice is deterministic.
const columns = 104,
  rows = 74
const stride = columns + 1
const vertexCount = stride * (rows + 1)
let cached

export const nextCorner = (h) => (h % 3 === 2 ? h - 2 : h + 1)
export const bondKey = (a, b) => Math.min(a, b) * vertexCount + Math.max(a, b)

export function paperLattice() {
  if (cached) return cached
  const uv = [],
    faces = [],
    neighbors = Array.from({ length: vertexCount }, () => [])
  let seed = 44817
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  for (let y = 0; y <= rows; y++)
    for (let x = 0; x <= columns; x++) {
      uv.push([
        (x + (x && x < columns ? (random() - 0.5) * 0.55 : 0)) / columns,
        (y + (y && y < rows ? (random() - 0.5) * 0.55 : 0)) / rows,
      ])
      if (x < columns && y < rows) {
        const a = y * stride + x,
          b = a + 1,
          c = a + stride,
          d = c + 1
        if (random() < 0.5) faces.push(a, b, d, a, d, c)
        else faces.push(a, b, c, b, d, c)
      }
    }
  const opposite = new Int32Array(faces.length).fill(-1),
    halfEdges = new Map()
  for (let h = 0; h < faces.length; h++) {
    const a = faces[h],
      b = faces[nextCorner(h)],
      key = bondKey(a, b)
    const other = halfEdges.get(key)
    if (other === undefined) {
      halfEdges.set(key, h)
      neighbors[a].push(b)
      neighbors[b].push(a)
    } else {
      opposite[h] = other
      opposite[other] = h
    }
  }
  const bonded = Uint8Array.from(uv, ([u, v]) => paperFreedom(u, v) === 0)
  cached = { uv, faces, neighbors, opposite, halfEdges, bonded }
  return cached
}

export function validateTears(value) {
  if (!Array.isArray(value) || !value.length) return []
  const { neighbors } = paperLattice()
  return value
    .filter(
      (path) =>
        Array.isArray(path) &&
        path.length > 1 &&
        path.length <= vertexCount &&
        path.every(
          (v, i) =>
            Number.isInteger(v) &&
            v >= 0 &&
            v < vertexCount &&
            (!i || neighbors[path[i - 1]].includes(v))
        )
    )
    .map((path) => path.slice())
}

// Round grid-sized corners in material space. Both lips and the departing
// scrap sample the same point on the printed sheet. Keep endpoints, junctions
// and the outside border fixed so extending a slit cannot move its origin.
function tearCoordinates(lattice, broken) {
  if (!broken.size) return lattice.uv
  const neighbors = new Map()
  for (const key of broken.keys()) {
    const h = lattice.halfEdges.get(key)
    if (h === undefined) continue
    const a = lattice.faces[h], b = lattice.faces[nextCorner(h)]
    for (const [v, n] of [[a, b], [b, a]]) {
      if (!neighbors.has(v)) neighbors.set(v, [])
      neighbors.get(v).push(n)
    }
  }
  const uv = lattice.uv.slice()
  for (const [v, adjacent] of neighbors) {
    const [u, t] = uv[v]
    if (adjacent.length !== 2 || u === 0 || u === 1 || t === 0 || t === 1) continue
    const [a, b] = adjacent.map((n) => lattice.uv[n])
    const du = 0.23 * (a[0] + b[0] - 2 * u), dv = 0.23 * (a[1] + b[1] - 2 * t)
    let scale = 1
    // A short, angled fiber can border a very thin triangle. Stop the
    // relaxation before it inverts the print or makes picking ambiguous.
    for (const n of lattice.neighbors[v]) {
      const edge = lattice.halfEdges.get(bondKey(v, n))
      const h = lattice.faces[edge] === v ? edge : lattice.opposite[edge]
      const j = nextCorner(h), k = nextCorner(j)
      const p = lattice.faces[j], q = lattice.faces[k]
      const dx = uv[q][0] - uv[p][0], dy = uv[q][1] - uv[p][1]
      const change = dx * dv - dy * du
      if (change >= 0) continue
      const area = dx * (t - uv[p][1]) - dy * (u - uv[p][0])
      const [px, py] = lattice.uv[p], [qx, qy] = lattice.uv[q]
      const original = (qx - px) * (t - py) - (qy - py) * (u - px)
      scale = Math.min(scale, Math.max(0, (area - 0.25 * original) / -change))
    }
    uv[v] = [u + scale * du, t + scale * dv]
  }
  return uv
}

// Faces connected to the taped band remain on the wall. Connectivity across
// a broken bond is removed even when both faces belong to the same flap.
export function fracture(paths) {
  const grid = paperLattice(),
    { faces, opposite, uv, bonded } = grid
  const broken = new Map()
  for (const path of paths)
    for (let i = 1; i < path.length; i++) broken.set(bondKey(path[i - 1], path[i]), path[i - 1])
  const blocked = new Uint8Array(faces.length)
  for (const k of broken.keys()) {
    const h = grid.halfEdges.get(k)
    if (h === undefined) continue
    blocked[h] = 1
    if (opposite[h] >= 0) blocked[opposite[h]] = 1
  }
  const seen = new Uint8Array(faces.length / 3),
    retained = new Uint8Array(seen.length),
    scraps = []
  for (let first = 0; first < seen.length; first++) {
    if (seen[first]) continue
    const group = [first]
    seen[first] = 1
    let mounted = false
    for (let i = 0; i < group.length; i++) {
      for (let j = 0; j < 3; j++) {
        const h = 3 * group[i] + j
        if (bonded[faces[h]]) mounted = true
        const other = opposite[h]
        if (other < 0 || blocked[h]) continue
        const f = Math.floor(other / 3)
        if (!seen[f]) {
          seen[f] = 1
          group.push(f)
        }
      }
    }
    if (mounted) {
      for (const f of group) retained[f] = 1
    } else scraps.push({ id: first, triangles: group })
  }
  const boundary = new Set()
  for (let h = 0; h < faces.length; h++)
    if (retained[Math.floor(h / 3)] && (opposite[h] < 0 || blocked[h])) {
      boundary.add(faces[h])
      boundary.add(faces[nextCorner(h)])
    }
  const tips = []
  for (const path of paths) {
    if (path.length < 2) continue
    const reach = Math.min(5, path.length - 1)
    for (const [tip, behind] of [
      [path[0], path[reach]],
      [path.at(-1), path.at(-1 - reach)],
    ]) {
      const [u, v] = uv[tip]
      if (!boundary.has(tip) || u === 0 || u === 1 || v === 0 || bonded[tip]) continue
      const degree = grid.neighbors[tip].filter((id) => broken.has(bondKey(id, tip))).length
      if (degree === 1) tips.push([tip, behind])
    }
  }
  return {
    broken,
    blocked,
    retained,
    scraps,
    boundary,
    tips,
    materialUV: tearCoordinates(grid, broken),
  }
}

// A grip refers to a material point throughout the gesture. All load calculations
// use millimeters on the original A4 sheet, independent of the camera and zoom.
export function pullLoad(contacts) {
  const [a, b] = contacts
  if (!a) return null
  const [u, v] = a.uv
  const [dx, dy, dz] = a.travel
  let rx, ry, stretch, center
  if (b) {
    rx = (u - b.uv[0]) * 297
    ry = (v - b.uv[1]) * 210
    const span = Math.hypot(rx, ry)
    if (span < 6) return null
    stretch = Math.hypot(rx + dx - b.travel[0], ry + dy - b.travel[1], dz - b.travel[2]) - span
    center = [(u + b.uv[0]) / 2, (v + b.uv[1]) / 2]
  } else {
    if (paperFreedom(u, v) === 0) return null
    // The tape distributes lateral traction along its width. Pushing toward it
    // takes up slack and folds the sheet before it can develop tensile load.
    const gripSlide = Math.min(1, Math.abs(dx) / 20)
    const anchor = Math.max(0, Math.min(1, u - Math.sign(dx) * gripSlide * 0.34))
    rx = (u - anchor) * 297
    ry = (v - tearLimitV(u)) * 210
    const span = Math.hypot(rx, ry)
    stretch = Math.hypot(rx + dx, ry + dy, dz) - span
    const setback = Math.min(24, span * 0.47)
    center = [u - ((rx / span) * setback) / 297, v - ((ry / span) * setback) / 210]
    // With little lateral travel, the wider bank of paper biases the crack
    // toward the grip. The measured extension still controls how far it opens.
    rx += (u - 0.5) * 297 * 0.22 * (1 - gripSlide)
  }
  const length = Math.hypot(rx, ry)
  const grainAngle = b ? 0 : 0.11 + 0.035 * Math.sin(5 * u + 4 * v)
  const cos = Math.cos(grainAngle),
    sin = Math.sin(grainAngle)
  return {
    stretch: Math.max(0, stretch),
    center,
    tangent: [(-ry * cos - rx * sin) / length, (rx * cos - ry * sin) / length],
    grip: b ? null : a.uv,
  }
}

export function pullYield(resistance) {
  return 4.5 + 0.12 * resistance
}

export function materialFace(u, v, uv = paperLattice().uv) {
  const { faces } = paperLattice()
  const col = Math.min(columns - 1, Math.max(0, Math.floor(u * columns)))
  const row = Math.min(rows - 1, Math.max(0, Math.floor(v * rows)))
  // The jittered vertices can put the hit in a neighboring regular cell.
  for (let y = Math.max(0, row - 1); y <= Math.min(rows - 1, row + 1); y++)
    for (let x = Math.max(0, col - 1); x <= Math.min(columns - 1, col + 1); x++)
      for (let k = 0; k < 2; k++) {
        const f = (y * columns + x) * 2 + k
        let inside = true
        for (let j = 0; j < 3; j++) {
          const a = uv[faces[3 * f + j]],
            b = uv[faces[3 * f + ((j + 1) % 3)]]
          if ((b[0] - a[0]) * (v - a[1]) - (b[1] - a[1]) * (u - a[0]) < -1e-10) inside = false
        }
        if (inside) return f
      }
  return -1
}

// Follow the fibers across the tensile axis. The cursor never supplies a crack
// destination. Existing free boundaries and opened notches arrest or seed a rip.
export function fractureRoute(load, topology, activeTip) {
  const { uv, neighbors, halfEdges, opposite, bonded } = paperLattice()
  const [tx, ty] = load.tangent
  const origin = activeTip === undefined ? load.center : uv[activeTip]
  let cx = origin[0],
    cy = Math.min(origin[1], tearLimitV(cx) - 1 / rows)
  let f = materialFace(cx, cy, topology.materialUV)
  // On a second pull the projected stress center can be in the missing scrap.
  // Seed the remaining sheet at the material the finger actually picked up.
  if (!topology.retained[f] && load.grip) {
    ;[cx, cy] = load.grip
    f = materialFace(cx, cy, topology.materialUV)
  }
  if (f < 0 || !topology.retained[f]) return []
  let seed = paperLattice()
    .faces.slice(3 * f, 3 * f + 3)
    .filter((id) => !bonded[id])
    .sort(
      (a, b) =>
        Math.hypot((uv[a][0] - cx) * 297, (uv[a][1] - cy) * 210) -
        Math.hypot((uv[b][0] - cx) * 297, (uv[b][1] - cy) * 210)
    )[0]
  if (seed === undefined) return []
  let bestTip = Infinity,
    continuation = 0
  for (const [id, behind] of topology.tips) {
    if (activeTip !== undefined && id !== activeTip) continue
    const [u, v] = uv[id],
      [x, y] = uv[behind]
    const dx = (u - x) * 297,
      dy = (v - y) * 210
    const alignment = (tx * dx + ty * dy) / Math.hypot(dx, dy)
    const sx = (u - cx) * 297,
      sy = (v - cy) * 210
    const normalDistance = Math.abs(sy * tx - sx * ty)
    const cost = normalDistance + 0.09 * Math.abs(sx * tx + sy * ty)
    if (Math.abs(alignment) > 0.62 && normalDistance < 17 && cost < bestTip) {
      seed = id
      continuation = Math.sign(alignment)
      bestTip = cost
    }
  }
  const used = new Set([seed])
  const phase = 7 * cx + 3 * cy
  function branch(sign) {
    const path = [seed]
    while (path.length < columns + rows) {
      const id = path.at(-1),
        [u, v] = uv[id]
      // Once an upward-running rip meets the adhesive it can unzip the
      // exposed fibers along its lip, all the way to the side of the sheet.
      const alongTape = load.grip && sign * ty >= 0 && v >= tearLimitV(u) - 2 / rows
      let best = -1,
        high = -Infinity
      for (const n of neighbors[id]) {
        if (used.has(n) || bonded[n]) continue
        const key = bondKey(id, n),
          h = halfEdges.get(key),
          other = opposite[h]
        if (
          other < 0 ||
          topology.blocked[h] ||
          !topology.retained[Math.floor(h / 3)] ||
          !topology.retained[Math.floor(other / 3)]
        )
          continue
        const x = (uv[n][0] - u) * 297,
          y = (uv[n][1] - v) * 210
        const along = (alongTape ? sign * x : sign * (x * tx + y * ty)) / Math.hypot(x, y)
        if (along < 0.14) continue
        const sx = (uv[n][0] - cx) * 297,
          sy = (uv[n][1] - cy) * 210
        const t = sx * tx + sy * ty
        const grain =
          5.2 * (Math.sin(t / 39 + phase) - Math.sin(phase)) +
          2.4 * Math.sin(t / 16) +
          1.2 * Math.sin(t / 7.5)
        const cost = alongTape
          ? Math.abs((uv[n][1] - tearLimitV(uv[n][0]) + 1 / rows) * 210)
          : Math.abs(sy * tx - sx * ty - grain)
        const score = along - 0.21 * cost
        if (score > high) {
          high = score
          best = n
        }
      }
      if (best < 0) break
      used.add(best)
      path.push(best)
      if (topology.boundary.has(best)) break
    }
    return path
  }
  if (continuation) return branch(continuation)
  if (activeTip !== undefined) return []
  const left = branch(-1),
    right = branch(1)
  const reachesLeft = topology.boundary.has(left.at(-1))
  const reachesRight = topology.boundary.has(right.at(-1))
  // Begin at the closest stress raiser. If both branches end inside the
  // mounted strip there is no exposed notch from which to propagate.
  if (!reachesLeft && !reachesRight) return []
  const startLeft = reachesLeft && (!reachesRight || left.length <= right.length)
  const [start, end] = startLeft ? [left, right] : [right, left]
  return start.reverse().concat(end.slice(1))
}

export function drivenBondCount(stretch, resistance, routeLength) {
  return Math.min(
    Math.max(0, routeLength - 1),
    Math.max(0, Math.floor((stretch - pullYield(resistance)) * (3.9 - resistance * 0.011)))
  )
}

export function steerFracture(load, topology, base, route, opened) {
  const onward = fractureRoute(load, topology, route[opened])
  if (onward.length < 2 || !topology.boundary.has(onward.at(-1))) return route
  const turned = route.slice(0, opened).concat(onward)
  // The finger supplies tension to its own flap. A proposed turn which sheds
  // the opposite bank would leave the held paper stretched against the tape.
  if (load.grip) {
    const next = fracture([...base, turned])
    if (next.retained[materialFace(...load.grip, next.materialUV)]) return route
  }
  return turned
}
