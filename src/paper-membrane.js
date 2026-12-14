import { Vector3 } from 'three'
import { paperFreedom, sheetHeight, tearLimitV } from './tape-contact.js'
import { nextCorner } from './tear-grid.js'

// Keep the departing mesh's fine folds while the new solver takes over.
// Decay only the initial shape difference, so a held point can still move.
function relaxTearPose(pose) {
  if (!pose) return null
  let initialized = false,
    age = 0
  return (positions, dt) => {
    if (age >= 0.2) return
    if (!initialized) {
      for (let i = 0; i < pose.length; i++) pose[i] -= positions[i]
      initialized = true
    }
    age += dt
    const t = Math.min(1, age / 0.2)
    const weight = 1 - t * t * (3 - 2 * t)
    for (let i = 0; i < pose.length; i++) positions[i] += weight * pose[i]
  }
}

// The fine print mesh is skinned to small connected patches. Two banks of a
// slit may share a UV and still belong to different particles and constraints.
export function paperMembrane(
  front,
  backing,
  fuzz,
  rim,
  fiberRefs,
  loops,
  previous,
  initialPose,
  resolveContact
) {
  const position = front.attributes.position,
    uv = front.attributes.uv
  const base = position.array.slice(),
    rear = backing.attributes.position.array.slice()
  const pulp = fuzz.attributes.position?.array.slice()
  const relaxPose = relaxTearPose(initialPose)
  const count = position.count,
    indices = front.index.array
  // Skinning can exaggerate stretch inside a coarse patch, especially beside
  // a narrow notch. Project the printed triangles back to their fiber length.
  const maxLength = new Float32Array(indices.length)
  for (let h = 0; h < indices.length; h++) {
    const a = 3 * indices[h],
      b = 3 * indices[nextCorner(h)]
    maxLength[h] =
      1.035 * Math.hypot(base[b] - base[a], base[b + 1] - base[a + 1], base[b + 2] - base[a + 2])
  }
  const parent = Int32Array.from({ length: count }, (_, i) => i)
  const cols = 25,
    rows = 18,
    bins = new Uint16Array(count),
    freedom = new Float32Array(count)
  const bucket = (u, v) =>
    Math.max(0, Math.min(cols - 1, Math.floor(u * cols))) +
    cols * Math.max(0, Math.min(rows - 1, Math.floor(v * rows)))
  const lookup = Array.from({ length: cols * rows }, () => [])
  for (let i = 0; i < count; i++) {
    bins[i] = bucket(uv.getX(i), uv.getY(i))
    freedom[i] = paperFreedom(uv.getX(i), uv.getY(i))
    lookup[bins[i]].push(i)
  }
  function root(i) {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]]
      i = parent[i]
    }
    return i
  }
  function eachEdge(fn) {
    for (let i = 0; i < indices.length; i += 3) {
      fn(indices[i], indices[i + 1])
      fn(indices[i + 1], indices[i + 2])
      fn(indices[i + 2], indices[i])
    }
  }
  eachEdge((a, b) => {
    if (bins[a] === bins[b] && (freedom[a] === 0) === (freedom[b] === 0)) parent[root(a)] = root(b)
  })
  const nodes = [],
    nodeMap = new Map(),
    owner = new Uint16Array(count)
  for (let i = 0; i < count; i++) {
    const id = root(i)
    if (!nodeMap.has(id)) {
      nodeMap.set(id, nodes.length)
      nodes.push({
        free: freedom[i] > 0 ? 1 : 0,
        rest: new Vector3(),
        p: new Vector3(),
        prev: new Vector3(),
        count: 0,
        v: 0,
        u: 0,
        adjacent: new Set(),
      })
    }
    const k = nodeMap.get(id),
      node = nodes[k]
    owner[i] = k
    node.rest.x += base[3 * i]
    node.rest.y += base[3 * i + 1]
    node.rest.z += base[3 * i + 2]
    if (initialPose) {
      node.p.x += initialPose[3 * i]
      node.p.y += initialPose[3 * i + 1]
      node.p.z += initialPose[3 * i + 2]
    }
    node.u += uv.getX(i)
    node.v += uv.getY(i)
    node.count++
  }
  for (const n of nodes) {
    n.rest.multiplyScalar(1 / n.count)
    n.u /= n.count
    n.v /= n.count
    if (initialPose && n.free) n.p.multiplyScalar(1 / n.count)
    else {
      n.p.copy(n.rest)
      if (previous && n.free) n.p.add(previous.offset(n.u, n.v))
    }
    n.prev.copy(n.p)
  }
  eachEdge((i, j) => {
    const a = owner[i],
      b = owner[j]
    if (a !== b) {
      nodes[a].adjacent.add(b)
      nodes[b].adjacent.add(a)
    }
  })
  // Measure the material still connecting each patch to the tape. An opening
  // slit lengthens that path around its tip and lets the flap swing farther.
  const queue = nodes.filter((n) => !n.free)
  for (const n of nodes) {
    n.reach = n.free ? Infinity : 0
    n.anchor = n
    n.via = n
  }
  for (let i = 0; i < queue.length; i++) {
    const n = queue[i]
    for (const id of n.adjacent) {
      const other = nodes[id],
        length = n.reach + n.rest.distanceTo(other.rest)
      if (length >= other.reach - 1e-6) continue
      other.reach = length
      other.anchor = n.anchor
      other.via = n
      queue.push(other)
    }
  }
  // When a cut frees the bank directly below the tape, its new support is
  // around the tip. The freed lip must rotate with the rest of the flap.
  const unzipped = nodes.map(
    (n) => n.free && n.reach > (tearLimitV(n.u) - n.v) * sheetHeight + 0.16
  )
  for (let i = 0; i < count; i++) if (unzipped[owner[i]]) freedom[i] = 1
  const links = [],
    linked = new Set()
  function link(a, b, k) {
    const key = Math.min(a, b) * nodes.length + Math.max(a, b)
    if (a === b || linked.has(key)) return
    linked.add(key)
    const p = nodes[a],
      q = nodes[b],
      mass = p.free + q.free
    if (mass) links.push([p, q, p.rest.distanceTo(q.rest), k / mass])
  }
  nodes.forEach((n, i) => n.adjacent.forEach((j) => link(i, j, 0.98)))
  nodes.forEach((n, i) => {
    for (const j of n.adjacent)
      for (const k of nodes[j].adjacent) {
        if (n.rest.distanceToSquared(nodes[k].rest) < 0.18) link(i, k, 0.105)
      }
  })
  // Smoothly reproduce affine displacement within each reachable neighborhood.
  // This lets a printed stroke bend continuously across the simulation grid.
  const neighborhoods = nodes.map((n, i) => {
    const ids = new Set([i, ...n.adjacent])
    for (const j of n.adjacent) for (const k of nodes[j].adjacent) ids.add(k)
    return [...ids]
  })
  const bones = [],
    weights = [],
    starts = new Uint32Array(count + 1)
  const radius = 0.37
  for (let i = 0; i < count; i++) {
    const own = owner[i],
      x = base[3 * i],
      y = base[3 * i + 1]
    starts[i] = bones.length
    let sum = 0,
      mx = 0,
      my = 0
    for (const k of neighborhoods[own]) {
      const dx = nodes[k].rest.x - x,
        dy = nodes[k].rest.y - y
      const distance = Math.hypot(dx, dy) / radius
      if (distance >= 1) continue
      const w = (1 - distance) ** 4 * (1 + 4 * distance)
      sum += w
      mx += w * dx
      my += w * dy
      bones.push(k)
      weights.push(w)
    }
    mx /= sum
    my /= sum
    let xx = 0,
      xy = 0,
      yy = 0
    for (let j = starts[i]; j < bones.length; j++) {
      const r = nodes[bones[j]].rest,
        dx = r.x - x - mx,
        dy = r.y - y - my,
        w = weights[j] / sum
      xx += w * dx * dx
      xy += w * dx * dy
      yy += w * dy * dy
    }
    const det = xx * yy - xy * xy
    const ax = det > 1e-7 ? (yy * mx - xy * my) / det : 0,
      ay = det > 1e-7 ? (xx * my - xy * mx) / det : 0
    for (let j = starts[i]; j < bones.length; j++) {
      const r = nodes[bones[j]].rest
      weights[j] = (weights[j] / sum) * (1 - ax * (r.x - x - mx) - ay * (r.y - y - my))
    }
  }
  starts[count] = bones.length
  function nearest(u, v) {
    const bin = bucket(u, v)
    let best = -1,
      cost = Infinity
    for (
      let row = Math.max(0, Math.floor(bin / cols) - 1);
      row <= Math.min(rows - 1, Math.floor(bin / cols) + 1);
      row++
    )
      for (
        let col = Math.max(0, (bin % cols) - 1);
        col <= Math.min(cols - 1, (bin % cols) + 1);
        col++
      )
        for (const i of lookup[row * cols + col]) {
          const d = ((uv.getX(i) - u) * 1.414) ** 2 + (uv.getY(i) - v) ** 2
          if (d < cost) {
            cost = d
            best = i
          }
        }
    return best
  }
  const delta = new Vector3()
  function displacement(i, out) {
    out.set(0, 0, 0)
    if (i < 0) return out
    for (let j = starts[i]; j < starts[i + 1]; j++) {
      const n = nodes[bones[j]],
        w = weights[j]
      out.x += (n.p.x - n.rest.x) * w
      out.y += (n.p.y - n.rest.y) * w
      out.z += (n.p.z - n.rest.z) * w
    }
    return out.multiplyScalar(freedom[i])
  }
  let holds = [],
    elapsed = 0,
    awake = !!previous
  function grab(contacts) {
    holds = contacts
      .filter((g) => paperFreedom(...g.uv) > 0)
      .map((g) => ({ g, i: nearest(...g.uv) }))
      .filter((h) => h.i >= 0)
      .map(({ g, i }) => {
        const n = nodes[owner[i]]
        const reach = n.via.reach + g.rest.distanceTo(n.via.rest)
        const target = g.target.clone().sub(n.anchor.rest)
        target.clampLength(0, reach * 1.015 + 0.012).add(n.anchor.rest)
        return { g, i, target }
      })
    elapsed = 0
    awake = true
  }
  function solve(h) {
    const damping = Math.exp(-h * (holds.length ? 10 : 15)),
      k = holds.length ? 0 : 100
    for (const n of nodes) {
      if (!n.free) continue
      delta.subVectors(n.p, n.prev).multiplyScalar(damping)
      n.prev.copy(n.p)
      n.p.add(delta)
      n.p.addScaledVector(delta.subVectors(n.rest, n.p), k * h * h)
    }
    for (let pass = 0; pass < 8; pass++) {
      for (const [a, b, length, k] of links) {
        delta.subVectors(b.p, a.p)
        const d = Math.max(1e-8, delta.length())
        delta.multiplyScalar((k * (d - length)) / d)
        if (a.free) a.p.add(delta)
        if (b.free) b.p.sub(delta)
      }
      for (const { g, i, target } of holds) {
        displacement(i, delta).negate().add(target).sub(g.rest)
        let mass = 0
        for (let j = starts[i]; j < starts[i + 1]; j++)
          mass += nodes[bones[j]].free * weights[j] ** 2
        if (mass < 0.04) continue
        delta.clampLength(0, 0.035)
        for (let j = starts[i]; j < starts[i + 1]; j++) {
          const n = nodes[bones[j]]
          if (n.free) n.p.addScaledVector(delta, weights[j] / mass)
        }
      }
      for (const n of nodes) n.p.z = Math.max(n.rest.z * 0.3, n.p.z)
    }
  }
  function skin(dt) {
    const dest = position.array,
      back = backing.attributes.position.array
    for (let i = 0; i < count; i++) {
      displacement(i, delta)
      const j = 3 * i
      dest[j] = base[j] + delta.x
      dest[j + 1] = base[j + 1] + delta.y
      dest[j + 2] = Math.max(0.003, base[j + 2] + delta.z)
    }
    relaxPose?.(dest, dt)
    if (dt > 0 && awake) {
      for (let pass = 0; pass < 3; pass++) {
        for (let step = 0; step < indices.length; step++) {
          const h = pass % 2 ? indices.length - 1 - step : step
          const i = indices[h],
            j = indices[nextCorner(h)]
          const a = 3 * i,
            b = 3 * j
          const dx = dest[b] - dest[a],
            dy = dest[b + 1] - dest[a + 1],
            dz = dest[b + 2] - dest[a + 2]
          const d2 = dx * dx + dy * dy + dz * dz,
            limit = maxLength[h]
          if (d2 <= limit * limit) continue
          const mass = freedom[i] + freedom[j]
          if (!mass) continue
          const correction = (1 - limit / Math.sqrt(d2)) / mass
          const p = correction * freedom[i],
            q = correction * freedom[j]
          dest[a] += p * dx
          dest[a + 1] += p * dy
          dest[a + 2] += p * dz
          dest[b] -= q * dx
          dest[b + 1] -= q * dy
          dest[b + 2] -= q * dz
        }
      }
    }
    if (dt > 0) resolveContact?.(dest)
    if (relaxPose) for (let j = 2; j < dest.length; j += 3) dest[j] = Math.max(0.003, dest[j])
    for (let j = 0; j < dest.length; j++) back[j] = rear[j] + dest[j] - base[j]
    rim.forEach((id, i) => {
      for (let k = 0; k < 3; k++)
        back[3 * (count + i) + k] =
          rear[3 * (count + i) + k] + dest[3 * id + k] - base[3 * id + k]
    })
    if (pulp) {
      const pos = fuzz.attributes.position.array
      fiberRefs.forEach(([a, b, t], i) => {
        for (let k = 0; k < 3; k++) {
          const d =
            (dest[3 * a + k] - base[3 * a + k]) * (1 - t) +
            (dest[3 * b + k] - base[3 * b + k]) * t
          for (let j = 0; j < 3; j++) pos[9 * i + 3 * j + k] = pulp[9 * i + 3 * j + k] + d
        }
      })
    }
    for (const g of [front, backing, fuzz])
      if (g.attributes.position?.count) {
        g.attributes.position.needsUpdate = true
        g.computeVertexNormals()
        g.computeBoundingSphere()
      }
  }
  return {
    grab,
    offset(u, v) {
      return displacement(nearest(u, v), new Vector3())
    },
    outlines() {
      return loops.map((loop) =>
        loop.map((i) => [position.getX(i), position.getY(i), position.getZ(i)])
      )
    },
    step(dt) {
      if (!awake) return false
      elapsed += dt
      if (elapsed > (holds.length ? 0.6 : 0.9)) {
        awake = false
        if (!holds.length)
          for (const n of nodes) {
            n.p.copy(n.rest)
            n.prev.copy(n.rest)
          }
      } else if (dt > 0) {
        const steps = Math.max(1, Math.ceil(dt * 90))
        for (let i = 0; i < steps; i++) solve(dt / steps)
      }
      skin(dt)
      return true
    },
    get awake() {
      return awake
    },
  }
}
