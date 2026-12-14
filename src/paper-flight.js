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
    receiver,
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
export function fallingScrap(
  scene,
  notice,
  geometry,
  layers,
  settings,
  initialOffset,
  initialPose
) {
  geometry.computeBoundingBox()
  const { min, max } = geometry.boundingBox.clone(),
    base = geometry.attributes.position.array.slice()
  const carry = new THREE.Vector3()
  let firstGrip = null,
    gripOrigin = null,
    separationAge = 0
  const settleTime = 0.48
  const root = new THREE.Group()
  root.position.copy(notice.position)
  root.quaternion.copy(notice.quaternion)
  scene.add(root)
  let surface
  for (const source of layers) {
    if (!source.visible) continue
    const mesh = new THREE.Mesh(geometry, source.material)
    if (source === layers[0]) surface = mesh
    mesh.castShadow = source.castShadow
    mesh.receiveShadow = source.receiveShadow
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
  const dt = 1 / 100
  const worldToPaper = notice.quaternion.clone().invert()
  const gravity = new THREE.Vector3(0, -9.81 / 0.06907, 0).applyQuaternion(worldToPaper)
  const horizontal = new THREE.Vector3(1, 0, 0).applyQuaternion(worldToPaper)
  const delta = new THREE.Vector3(),
    velocity = new THREE.Vector3(),
    normal = new THREE.Vector3(),
    across = new THREE.Vector3()
  const wind = new THREE.Vector3(0.26, 0, 0.16)
  const breeze = new THREE.Vector3()
  const flutterRate = 3.9 / Math.sqrt(THREE.MathUtils.clamp(Math.sqrt(w * h), 0.55, 2.5))
  const initialPhase = 2.1 * min.x + 1.6 * min.y + w / (w + h)
  const bounds = new THREE.Box3(),
    frustum = new THREE.Frustum(),
    projection = new THREE.Matrix4()
  let flightTime = 0,
    outOfViewTime = 0,
    retired = false,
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
      particles.push({
        p,
        prev: p.clone().addScaledVector(speed, initialOffset ? 0 : -dt),
        rest,
        u,
        v,
      })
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
    const free = grips.size === 0
    const faceDrag = free ? 5.2 : 1.2,
      edgeDrag = free ? 2 : 0.055
    // At this framing, an unconstrained A4 sheet should drift its own height
    // in about two seconds. Keep the full gravitational load on a held sheet.
    const load = initialPose ? THREE.MathUtils.smoothstep(separationAge, 0, settleTime) : 1
    const gravityStep = dt * dt * (free ? 0.045 : 0.045 + 0.955 * load)
    if (free) flightTime += dt
    const phase = initialPhase + flightTime * flutterRate
    const sway = Math.sin(phase),
      pitch = Math.cos(phase)
    // A free sheet briefly settles onto the air, then drifts as the pressure
    // changes across its edges. All forces advance on the fixed solver clock.
    if (free) breeze.copy(horizontal).multiplyScalar(1.15 * sway + 0.2 * Math.sin(1.7 * phase))
    normal.subVectors(particles[n - 1].p, particles[0].p)
    across.subVectors(particles[n * (n - 1)].p, particles[0].p)
    normal.cross(across).normalize()
    for (const node of particles) {
      if (free) {
        breeze.z =
          0.38 / (1 + node.p.z) + (node.u - 0.5) * 1.6 * sway + (node.v - 0.5) * 1.8 * pitch
      }
      const air = free ? breeze : wind
      velocity
        .subVectors(node.p, node.prev)
        .multiplyScalar(1 / dt)
        .sub(air)
      const vn = velocity.dot(normal)
      const drag = 1 / (1 + Math.abs(vn) * faceDrag * dt)
      velocity
        .addScaledVector(normal, vn * (drag - 1))
        .multiplyScalar(1 / (1 + edgeDrag * velocity.length() * dt))
        .add(air)
      node.prev.copy(node.p)
      node.p.addScaledVector(velocity, dt).addScaledVector(gravity, gravityStep)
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
    intersect(ray) {
      if (!surface || !root.visible) return null
      geometry.computeBoundingBox()
      geometry.computeBoundingSphere()
      surface.updateWorldMatrix(true, false)
      return ray.intersectObject(surface, false)[0]
    },
    hold(target, material = target, id = 0) {
      if (initialPose && !gripOrigin) {
        firstGrip = id
        gripOrigin = target.clone().sub(carry)
      }
      if (id === firstGrip && initialPose) carry.subVectors(target, gripOrigin)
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
      flightTime = outOfViewTime = 0
    },
    release(id = 0) {
      if (!grips.delete(id)) return
      if (id === firstGrip) {
        firstGrip = null
        gripOrigin = null
      }
      if (grips.size) return
      retired = !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      // Retain the direction of the handoff but soften the last frame's
      // constraint impulse, which can otherwise launch a light scrap.
      for (const node of particles) {
        delta.subVectors(node.p, node.prev)
        node.prev.copy(node.p).addScaledVector(delta, -1 / (1 + delta.length() / (2.4 * dt)))
      }
    },
    setVisible(value) {
      root.visible = value
    },
    advance(elapsed, camera) {
      if (retired) return false
      separationAge += elapsed
      const blend = THREE.MathUtils.smoothstep(separationAge, 0, settleTime)
      if (blend === 1) initialPose = null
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
        if (initialPose) {
          // Advect the last attached pose with the grip while the loose sheet
          // takes its weight. Both solvers drive a single printed surface.
          velocity.fromArray(initialPose, 3 * i).add(carry)
          delta.lerp(velocity, 1 - blend)
        }
        geometry.attributes.position.setXYZ(i, delta.x, delta.y, Math.max(0.003, delta.z))
      }
      geometry.attributes.position.needsUpdate = true
      geometry.computeVertexNormals()
      shadow?.update()
      if (camera && !grips.size && flightTime > 0.35) {
        // A slow scrap can stay visible much longer in a portrait viewport.
        // Retire it after both the sheet and its cast shadow have left the view.
        root.updateWorldMatrix(true, true)
        bounds.makeEmpty()
        for (const node of particles) bounds.expandByPoint(node.p)
        bounds.expandByScalar((max.z - min.z) / 2 + 0.08).applyMatrix4(root.matrixWorld)
        frustum.setFromProjectionMatrix(
          projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
        )
        const visible =
          frustum.intersectsBox(bounds) || (shadow && frustum.intersectsObject(shadow.receiver))
        outOfViewTime = visible ? 0 : outOfViewTime + elapsed
      }
      return outOfViewTime < 0.3
    },
    dispose() {
      root.removeFromParent()
      geometry.dispose()
      shadow?.dispose()
    },
  }
}
