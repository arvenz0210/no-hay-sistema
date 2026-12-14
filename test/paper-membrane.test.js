import test from 'node:test'
import assert from 'node:assert/strict'
import { PlaneGeometry, BufferGeometry, Vector3 } from 'three'
import { paperMembrane } from '../src/paper-membrane.js'

test('the held material point follows the finger, keeps the top pinned, and settles after release', () => {
  const front = new PlaneGeometry(4.3, 3.04, 48, 36)
  front.translate(0, 0, 0.025)
  const rest = front.attributes.position.array.slice()
  const mesh = paperMembrane(front, front.clone(), new BufferGeometry(), [], [], [], null)
  const anchor = new Vector3(0, 0, 0.025)
  const target = anchor.clone().add(new Vector3(0.12, -0.14, 0.16))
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
