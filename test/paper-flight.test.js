import test from 'node:test'
import assert from 'node:assert/strict'
import { Group, OrthographicCamera, PlaneGeometry, Scene, Vector3 } from 'three'
import { fallingScrap } from '../src/paper-flight.js'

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
