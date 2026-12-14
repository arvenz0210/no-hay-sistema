import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PlaneGeometry,
  BufferGeometry,
  Vector3,
  Mesh,
  MeshBasicMaterial,
  DoubleSide,
  Raycaster,
} from 'three'
import { paperMembrane } from '../src/paper-membrane.js'
import { fracture, fractureRoute, paperLattice, pullLoad } from '../src/tear-grid.js'
import { tornSheet, transferTearPose } from '../src/torn-paper.js'
import { sheetHeight, sheetWidth, tapeY } from '../src/tape-contact.js'

test('the held material point follows the finger, keeps the top pinned, and settles after release', () => {
  const front = new PlaneGeometry(4.3, 3.04, 48, 36)
  front.translate(0, 0, 0.025)
  const rest = front.attributes.position.array.slice()
  const mesh = paperMembrane(front, front.clone(), new BufferGeometry(), [], [], [], null)
  const anchor = new Vector3(0, 0, 0.025)
  const target = anchor.clone().add(new Vector3(0.12, 0.1, 0.16))
  mesh.grab([{ uv: [0.5, 0.5], rest: anchor, target }])
  for (let i = 0; i < 24; i++) mesh.step(1 / 60)
  assert(mesh.offset(0.5, 0.5).add(anchor).distanceTo(target) < 0.012)
  assert(mesh.offset(0.5, 1).length() < 0.001)
  assert(mesh.offset(0.5, 0.42).length() > 0.02)
  assert(front.attributes.position.array.every(Number.isFinite))
  mesh.grab([])
  for (let i = 0; i < 60; i++) mesh.step(1 / 60)
  assert.deepEqual(front.attributes.position.array, rest)
  assert.equal(mesh.awake, false)
})

test('the attached paper stays beneath the adhesive during an upper-edge pull and release', () => {
  const front = new PlaneGeometry(sheetWidth, sheetHeight, 96, 72)
  front.translate(0, 0, 0.025)
  const position = front.attributes.position, rest = position.array.slice()
  const mesh = paperMembrane(front, front.clone(), new BufferGeometry(), [], [], [], null)
  const anchor = new Vector3(1.43, 0.68, 0.025)
  const gripUV = [0.5 + anchor.x / sheetWidth, 0.5 + anchor.y / sheetHeight]
  mesh.grab([{ uv: gripUV, rest: anchor, target: new Vector3(1.47, 0.10, 0.25) }])
  for (let frame = 0; frame < 80; frame++) {
    if (frame === 35) {
      const offset = mesh.offset(...gripUV)
      assert(offset.z > 0.02, 'the exposed paper lifts under the finger')
      assert(offset.y > -0.1, 'intact fibers run out of length before the finger finishes its pull')
      mesh.grab([])
    }
    mesh.step(1 / 60)
    for (let j = 0; j < rest.length; j += 3) {
      if (rest[j + 1] < tapeY(rest[j], 0)) continue
      for (let k = 0; k < 3; k++) assert.equal(position.array[j + k], rest[j + k])
    }
  }
})

test('a previously saved cut under the tape cannot raise its edges through the film', () => {
  const { uv } = paperLattice()
  const start = uv.findIndex(([u, v]) => u === 0 && v > 0.79 && v < 0.81)
  assert(start >= 0)
  const saved = Array.from({ length: 48 }, (_, i) => start + i)
  const point = (u, v) => [(u - 0.5) * sheetWidth, (v - 0.5) * sheetHeight, 0.025]
  const sheet = tornSheet(fracture([saved]), point, 0.0014)
  const { position, uv: material } = sheet.front.attributes
  for (const i of sheet.rim) {
    const [x, y] = point(material.getX(i), material.getY(i))
    if (y >= tapeY(x, 0)) assert(Math.abs(position.getZ(i) - 0.025) < 1e-6)
  }
})

test('extending a slit keeps the displayed position on each side of its lip', () => {
  const route = fractureRoute(pullLoad([{ uv: [0.5, 0.45], travel: [0, -82, 12] }]), fracture([]))
  const point = (u, v) => [4.3 * (u - 0.5), 3.04 * (v - 0.5), 0.04]
  const old = tornSheet(fracture([route.slice(0, 30)]), point, 0.0014)
  const next = tornSheet(fracture([route.slice(0, 38)]), point, 0.0014)
  const pose = transferTearPose(old.front, old.corners, next.vertexCorners)
  const mesh = paperMembrane(
    next.front,
    next.reverse,
    next.fuzz,
    next.rim,
    next.fiberRefs,
    next.loops,
    null,
    pose
  )
  mesh.grab([])
  mesh.step(0)
  const from = old.front.attributes.position,
    to = next.front.attributes.position
  const a = new Vector3(),
    b = new Vector3()
  for (const [i, corner] of next.vertexCorners.entries()) {
    a.fromBufferAttribute(from, old.corners[corner])
    b.fromBufferAttribute(to, i)
    assert(a.distanceTo(b) < 1e-6)
  }
})

test('a compressed flap stays in front of the opposite print everywhere the lips overlap', () => {
  const grid = paperLattice()
  const start = grid.uv.findIndex(([u, v]) => u === 0 && v > 0.47 && v < 0.49)
  const cut = Array.from({ length: 62 }, (_, i) => start + i)
  const topology = fracture([cut])
  const thickness = 0.00145
  const point = (u, v) => [sheetWidth * u, sheetHeight * v, 0.04]
  const sheet = tornSheet(topology, point, thickness)
  const { position, uv } = sheet.front.attributes
  const before = position.array.slice()
  // Slide the raised lip slightly over the other and push it into the same
  // depth. A top-down ray should consistently hit that lip before the other.
  const cutV = grid.uv[start][1]
  const stride = grid.uv.findIndex(([u], i) => i > 0 && u === 0)
  for (let i = 0; i < position.count; i++) {
    const originalFace = Math.floor(sheet.vertexCorners[i] / 3)
    const vCenter =
      grid.faces
        .slice(3 * originalFace, 3 * originalFace + 3)
        .reduce((sum, id) => sum + Math.floor(id / stride), 0) / 3
    if (vCenter <= Math.floor(start / stride) || uv.getX(i) > 0.52 || uv.getY(i) > cutV + 0.1)
      continue
    position.setXYZ(i, position.getX(i), position.getY(i) - 0.13, 0.024)
  }
  // Mesh bounds must include the deliberately displaced test pose.
  sheet.front.computeBoundingSphere()
  const mesh = new Mesh(sheet.front, new MeshBasicMaterial({ side: DoubleSide }))
  const ray = new Raycaster(new Vector3(), new Vector3(0, 0, -1))
  function inspect() {
    let samples = 0,
      crossings = 0
    for (let x = 0.06; x < 1.8; x += 0.041) {
      for (let dy = -0.086; dy < -0.038; dy += 0.011) {
        ray.ray.origin.set(x, cutV * sheetHeight + dy, 1)
        const hits = ray.intersectObject(mesh)
        if (hits.length !== 2) continue
        samples++
        if (hits[0].uv.y <= hits[1].uv.y || hits[1].distance - hits[0].distance < thickness - 1e-5)
          crossings++
      }
    }
    return { samples, crossings }
  }
  const pressed = inspect()
  assert(pressed.samples > 70 && pressed.crossings === pressed.samples)
  sheet.resolveContact(position.array)
  assert.deepEqual(inspect(), { samples: pressed.samples, crossings: 0 })
  for (let i = 0; i < position.count; i++) {
    if (uv.getY(i) < 0.2) assert.equal(position.getZ(i), before[3 * i + 2])
  }
})
