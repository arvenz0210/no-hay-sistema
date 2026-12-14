import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PlaneGeometry,
  Raycaster,
  Scene,
  Vector3,
} from 'three'
import { fallingScrap } from '../src/paper-flight.js'

test('a moving loose piece can be caught at its displayed position after release', () => {
  const geometry = new PlaneGeometry(2, 1, 8, 6)
  const surface = new Mesh(geometry, new MeshBasicMaterial({ side: DoubleSide }))
  const scrap = fallingScrap(new Scene(), new Group(), geometry, [surface], {
    layers: { wall: false },
  })
  const target = new Vector3(2.6, -1.5, 0.8)
  scrap.hold(target, new Vector3())
  for (let i = 0; i < 45; i++) scrap.advance(1 / 60)
  scrap.release()
  scrap.advance(1 / 60)
  const center = new Vector3().fromBufferAttribute(geometry.attributes.position, 31)
  const ray = new Raycaster(center.clone().add(new Vector3(0, 0, 2)), new Vector3(0, 0, -1))
  const hit = scrap.intersect(ray)
  assert(hit && hit.uv && center.x > 1.25)
  scrap.dispose()
  surface.material.dispose()
})

test('a newly detached scrap keeps its folds and follows the moving grip on handoff', () => {
  const paper = new PlaneGeometry(2, 1, 8, 6)
  const pos = paper.attributes.position
  const pose = pos.array.slice()
  for (let i = 0; i < pos.count; i++) pose[3 * i + 2] = 0.2 + 0.16 * Math.cos(6 * pos.getX(i))
  const scrap = fallingScrap(
    new Scene(),
    new Group(),
    paper,
    [],
    { layers: { wall: false } },
    null,
    pose
  )
  const grip = new Vector3(0.1, 0, 0.2)
  scrap.hold(grip)
  scrap.advance(0)
  assert(pos.array.every((value, i) => Math.abs(value - pose[i]) < 1e-6))
  scrap.hold(grip.clone().add(new Vector3(0.1, -0.1, 0)))
  scrap.advance(0)
  for (let i = 0; i < pos.count; i++) {
    assert(Math.abs(pos.getX(i) - pose[3 * i] - 0.1) < 1e-6)
    assert(Math.abs(pos.getY(i) - pose[3 * i + 1] + 0.1) < 1e-6)
  }
  scrap.dispose()
})

test('a released scrap eases into a drifting descent and survives while it is in view', () => {
  const paper = new PlaneGeometry(2.4, 1.25, 8, 8)
  const positions = paper.attributes.position
  const center = () => {
    const sum = new Vector3(),
      point = new Vector3()
    for (let i = 0; i < positions.count; i++) sum.add(point.fromBufferAttribute(positions, i))
    return sum.divideScalar(positions.count)
  }
  const camera = new OrthographicCamera(-4, 4, 2, -6, 0.01, 50)
  camera.position.z = 10
  camera.updateMatrixWorld()
  const scrap = fallingScrap(new Scene(), new Group(), paper, [], { layers: { wall: false } })
  const spot = new Vector3(0.42, 0.25, 0)
  scrap.hold(spot.clone().add(new Vector3(0.1, 0, 0.3)), spot)
  for (let i = 0; i < 60; i++) scrap.advance(1 / 60, camera)
  const start = center()
  scrap.release()

  let onePageTime = null,
    drift = 0,
    alive = true
  for (let i = 1; i <= 480 && alive; i++) {
    alive = scrap.advance(1 / 60, camera)
    const displacement = center().sub(start)
    drift = Math.max(drift, Math.abs(displacement.x))
    if (i === 15) assert(displacement.y < 0 && displacement.y > -0.5)
    if (onePageTime === null && displacement.y <= -3.04) onePageTime = i / 60
    if (i <= 150) assert(alive, 'a visible scrap should keep falling')
  }
  assert(onePageTime > 1.3 && onePageTime < 3)
  assert(drift > 0.15)
  assert.equal(alive, false, 'the scrap should be retired once it leaves the frame')
  scrap.dispose()
})
