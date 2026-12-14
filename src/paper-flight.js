import * as THREE from 'three'
import { projectShadow } from './paper-shadow.js'

function movingShadow(geometry, settings, root) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 320
  const ctx = canvas.getContext('2d'),
    texture = new THREE.CanvasTexture(canvas)
  texture.generateMipmaps = false
  texture.minFilter = THREE.LinearFilter
  const mat = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    opacity: 0.66,
  })
  const receiver = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat)
  receiver.renderOrder = -2
  root.add(receiver)
  const coords = geometry.attributes.position,
    index = geometry.index.array
  const edges = new Map()
  for (let i = 0; i < index.length; i += 3)
    for (let j = 0; j < 3; j++) {
      const a = index[i + j],
        b = index[i + ((j + 1) % 3)]
      const key = Math.min(a, b) * coords.count + Math.max(a, b)
      if (edges.has(key)) edges.delete(key)
      else edges.set(key, [a, b])
    }
  const neighbors = new Map()
  for (const [a, b] of edges.values()) {
    if (!neighbors.has(a)) neighbors.set(a, [])
    neighbors.get(a).push(b)
  }
  const loops = []
  while (neighbors.size) {
    let a = neighbors.keys().next().value
    const ids = []
    while (neighbors.has(a)) {
      ids.push(a)
      const list = neighbors.get(a),
        b = list.pop()
      if (!list.length) neighbors.delete(a)
      a = b
    }
    loops.push(ids)
  }
  const outlines = loops.map((ids) => ids.map(() => [0, 0, 0]))
  const angle = THREE.MathUtils.degToRad(settings.lightAngle - settings.paperRotation)
  const spread = 0.22 + settings.shadowSoftness * 0.025,
    dx = 1.54 * Math.cos(angle),
    dy = 1.54 * Math.sin(angle)
  return {
    update() {
      let left = Infinity,
        right = -Infinity,
        bottom = Infinity,
        top = -Infinity
      loops.forEach((ids, k) =>
        ids.forEach((id, j) => {
          const pt = outlines[k][j],
            x = coords.getX(id),
            y = coords.getY(id),
            z = coords.getZ(id)
          pt[0] = x
          pt[1] = y
          pt[2] = z
          const r = z * spread + 0.025,
            cx = x - z * dx,
            cy = y - z * dy
          left = Math.min(left, cx - r)
          right = Math.max(right, cx + r)
          bottom = Math.min(bottom, cy - r)
          top = Math.max(top, cy + r)
        })
      )
      const w = right - left,
        h = top - bottom
      ctx.resetTransform()
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.setTransform(
        canvas.width / w,
        0,
        0,
        -canvas.height / h,
        (-left * canvas.width) / w,
        (top * canvas.height) / h
      )
      ctx.globalCompositeOperation = 'lighter'
      projectShadow(ctx, outlines, angle, 72, 1.54, spread, 0.72)
      receiver.position.set((left + right) / 2, (top + bottom) / 2, 0.0012)
      receiver.scale.set(w, h, 1)
      texture.needsUpdate = true
    },
    dispose() {
      receiver.geometry.dispose()
      mat.dispose()
      texture.dispose()
    },
  }
}

// A small position-based cloth cage drives the higher-resolution torn mesh.
// Stretch, shear, and longer bending links preserve paper stiffness; normal
// air drag, gravity, and collision with the wall govern the released scrap.
export function fallingScrap(scene, notice, geometry, layers, settings, initialOffset) {
  geometry.computeBoundingBox()
  const { min, max } = geometry.boundingBox,
    base = geometry.attributes.position.array.slice()
  const root = new THREE.Group()
  root.position.copy(notice.position)
  root.quaternion.copy(notice.quaternion)
  scene.add(root)
  for (const [source, bias] of layers) {
    if (!source.visible) continue
    const mesh = new THREE.Mesh(geometry, source.material)
    mesh.position.z = bias
    mesh.renderOrder = source.renderOrder
    mesh.frustumCulled = false
    root.add(mesh)
  }
  const shadow = settings.layers.wall ? movingShadow(geometry, settings, root) : null
  const n = 4,
    particles = [],
    links = [],
    weights = []
  const w = Math.max(0.001, max.x - min.x),
    h = Math.max(0.001, max.y - min.y),
    z = (min.z + max.z) / 2
  const dt = 1 / 100,
    gravity = new THREE.Vector3(0, -9.81 / 0.06907, 0).applyQuaternion(
      notice.quaternion.clone().invert()
    )
  const delta = new THREE.Vector3(),
    velocity = new THREE.Vector3(),
    normal = new THREE.Vector3(),
    across = new THREE.Vector3()
  const wind = new THREE.Vector3(0.26, 0, 0.16)
  let age = 0,
    accumulator = 0
  const grips = new Map()
  const currentGrip = new THREE.Vector3()
  function link(a, b, stiffness) {
    links.push([a, b, particles[a].rest.distanceTo(particles[b].rest), stiffness])
  }
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const u = x / (n - 1),
        v = y / (n - 1),
        p = new THREE.Vector3(min.x + u * w, min.y + v * h, z)
      const speed = new THREE.Vector3(
        0.5 + (v - 0.5) * 0.8,
        -0.65 - (u - 0.5) * 0.7,
        3.0 + 2.8 * (u - 0.5) + 5.4 * (v - 0.5)
      )
      const rest = p.clone()
      if (initialOffset) p.add(initialOffset(p.x, p.y))
      particles.push({ p, prev: p.clone().addScaledVector(speed, initialOffset ? 0 : -dt), rest })
      const i = y * n + x
      if (x) link(i, i - 1, 0.94)
      if (y) link(i, i - n, 0.94)
      if (x && y) {
        link(i, i - n - 1, 0.83)
        link(i - 1, i - n, 0.83)
      }
      if (x > 1) link(i, i - 2, 0.43)
      if (y > 1) link(i, i - 2 * n, 0.43)
    }
  for (let i = 0; i < base.length; i += 3) {
    const u = THREE.MathUtils.clamp((base[i] - min.x) / w, 0, 1) * (n - 1),
      v = THREE.MathUtils.clamp((base[i + 1] - min.y) / h, 0, 1) * (n - 1)
    const x = Math.min(n - 2, Math.floor(u)),
      y = Math.min(n - 2, Math.floor(v))
    weights.push([y * n + x, u - x, v - y])
  }
  function step() {
    normal.subVectors(particles[n - 1].p, particles[0].p)
    across.subVectors(particles[n * (n - 1)].p, particles[0].p)
    normal.cross(across).normalize()
    for (const node of particles) {
      velocity
        .subVectors(node.p, node.prev)
        .multiplyScalar(1 / dt)
        .sub(wind)
      const vn = velocity.dot(normal)
      const drag = 1 / (1 + Math.abs(vn) * 1.2 * dt)
      velocity
        .addScaledVector(normal, vn * (drag - 1))
        .multiplyScalar(1 / (1 + 0.055 * velocity.length() * dt))
        .add(wind)
      node.prev.copy(node.p)
      node.p.addScaledVector(velocity, dt).addScaledVector(gravity, dt * dt)
    }
    for (let pass = 0; pass < 4; pass++) {
      for (const [a, b, len, k] of links) {
        const p = particles[a].p,
          q = particles[b].p
        delta.subVectors(q, p)
        const distance = delta.length()
        if (distance < 1e-8) continue
        delta.multiplyScalar((0.5 * k * (distance - len)) / distance)
        p.add(delta)
        q.sub(delta)
      }
      for (const node of particles) node.p.z = Math.max(0.012, node.p.z)
      for (const grip of grips.values()) {
        currentGrip.set(0, 0, 0)
        for (const [i, w] of grip.nodes) currentGrip.addScaledVector(particles[i].p, w)
        delta.subVectors(grip.target, currentGrip).clampLength(0, 0.11)
        for (const [i, w] of grip.nodes)
          particles[i].p.addScaledVector(delta, w / grip.denominator)
      }
    }
  }
  return {
    hold(target, material = target, id = 0) {
      let grip = grips.get(id)
      if (!grip) {
        const u = THREE.MathUtils.clamp((material.x - min.x) / w, 0, 1) * (n - 1),
          v = THREE.MathUtils.clamp((material.y - min.y) / h, 0, 1) * (n - 1)
        const x = Math.min(n - 2, Math.floor(u)),
          y = Math.min(n - 2, Math.floor(v)),
          a = y * n + x,
          fx = u - x,
          fy = v - y
        const nodes = [
          [a, (1 - fx) * (1 - fy)],
          [a + 1, fx * (1 - fy)],
          [a + n, (1 - fx) * fy],
          [a + n + 1, fx * fy],
        ]
        grip = {
          nodes,
          target: new THREE.Vector3(),
          offsetZ: material.z - z,
          denominator: nodes.reduce((sum, [, weight]) => sum + weight * weight, 0),
        }
        grips.set(id, grip)
      }
      grip.target.copy(target)
      grip.target.z -= grip.offsetZ
      age = 0
    },
    release(id = 0) {
      grips.delete(id)
      age = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 2.3 : 0
    },
    setVisible(value) {
      root.visible = value
    },
    advance(elapsed) {
      if (!grips.size) age += elapsed
      accumulator += Math.min(0.06, elapsed)
      while (accumulator >= dt) {
        step()
        accumulator -= dt
      }
      for (let i = 0; i < weights.length; i++) {
        const [a, u, v] = weights[i]
        delta.set(base[3 * i], base[3 * i + 1], base[3 * i + 2])
        const add = (id, k) => {
          const p = particles[id]
          delta.addScaledVector(p.p, k).addScaledVector(p.rest, -k)
        }
        add(a, (1 - u) * (1 - v))
        add(a + 1, u * (1 - v))
        add(a + n, (1 - u) * v)
        add(a + n + 1, u * v)
        geometry.attributes.position.setXYZ(i, delta.x, delta.y, Math.max(0.003, delta.z))
      }
      geometry.attributes.position.needsUpdate = true
      geometry.computeVertexNormals()
      shadow?.update()
      return age < 2.3
    },
    dispose() {
      root.removeFromParent()
      geometry.dispose()
      shadow?.dispose()
    },
  }
}
