import test from 'node:test'
import assert from 'node:assert/strict'
import { PlaneGeometry, BufferGeometry, Vector3 } from 'three'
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
