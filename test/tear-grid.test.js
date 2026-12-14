import test from 'node:test'
import assert from 'node:assert/strict'
import { tapeY, sheetHeight, sheetWidth } from '../src/tape-contact.js'
import {
  paperLattice,
  fracture,
  pullYield,
  pullLoad,
  fractureRoute,
  steerFracture,
  drivenBondCount,
  materialFace,
  validateTears,
} from '../src/tear-grid.js'

const contact = (u, v, dx, dy, dz = 0) => ({ uv: [u, v], travel: [dx, dy, dz] })
test('a tear approaching the adhesive follows the exposed paper', () => {
  const route = fractureRoute({ center: [0.80, 0.81], tangent: [1, -0.22] }, fracture([]))
  assert(route.length > 10)
  const { uv } = paperLattice()
  for (const vertex of route) {
    const [u, v] = uv[vertex]
    assert((v - 0.5) * sheetHeight < tapeY((u - 0.5) * sheetWidth, 0))
  }
})

test('a central material grip tears across the tension and keeps the upper strip attached', () => {
  const load = pullLoad([contact(0.5, 0.45, 0, -82, 12)])
  const route = fractureRoute(load, fracture([]))
  const uv = paperLattice().uv
  assert(Math.abs(uv[route[0]][0] - uv[route.at(-1)][0]) > 0.95)
  const rise = Math.abs(uv[route[0]][1] - uv[route.at(-1)][1])
  assert(rise > 0.06 && rise < 0.24, 'a central downward pull follows a shallow grain angle')
  assert.equal(drivenBondCount(load.stretch, 43, route.length), route.length - 1)
  const state = fracture([route])
  assert.equal(state.scraps.length, 1)
  assert(state.scraps[0].triangles.includes(materialFace(0.5, 0.45)))
  assert(state.retained[materialFace(0.5, 0.9)])
  assert.deepEqual(validateTears(JSON.parse(JSON.stringify([route]))), [route])
})
test('turning a loaded grip bends the unopened portion and keeps the held flap releasable', () => {
  const grip = (dx, dy) => pullLoad([contact(0.54, 0.41, dx, dy, 11)])
  const route = fractureRoute(grip(0.6, -20), fracture([]))
  const prefix = route.slice(0, 32)
  const topology = fracture([prefix])
  const turned = steerFracture(grip(-20, -47), topology, [], route, prefix.length - 1)
  assert.deepEqual(turned.slice(0, prefix.length), prefix)
  const uv = paperLattice().uv
  assert(Math.abs(uv[turned.at(-1)][1] - uv[route.at(-1)][1]) > 0.15)
  assert.equal(fracture([turned]).retained[materialFace(0.54, 0.41)], 0)
  assert.equal(steerFracture(grip(16, -47), topology, [], route, prefix.length - 1), route)
})
test('a sustained diagonal pull unzips the tape edge and detaches the held bank', () => {
  for (const [u, v, dx] of [
    [0.82, 0.73, 19],
    [0.18, 0.65, -25],
    [0.85, 0.58, 38],
  ]) {
    const load = pullLoad([contact(u, v, dx, -55, 12)])
    const route = fractureRoute(load, fracture([]))
    assert.equal(drivenBondCount(load.stretch, 43, route.length), route.length - 1)
    const partial = fracture([route.slice(0, Math.floor(route.length / 2))])
    assert.equal(partial.scraps.length, 0)
    const state = fracture([route])
    assert(state.scraps.some((scrap) => scrap.triangles.includes(materialFace(u, v))))
    assert(state.retained[materialFace(u, 0.86)])
  }
})
test('compression, a light tug, and two fingers traveling together keep the fibers intact', () => {
  for (const contacts of [
    [contact(0.5, 0.42, 0, 25, 5)],
    [contact(0.5, 0.42, 0, -4, 2)],
    [contact(0.35, 0.35, 45, -25, 8), contact(0.7, 0.4, 45, -25, 8)],
    [contact(0.3, 0.4, 20, 0), contact(0.7, 0.4, -20, 0)],
  ]) {
    assert.equal(drivenBondCount(pullLoad(contacts).stretch, 43, 100), 0)
  }
  assert.equal(pullLoad([contact(0.5, 0.87, 0, -70)]), null)
  assert(pullYield(0) < pullYield(100))
})
test('spreading two fingers opens a slit between their material coordinates', () => {
  const load = pullLoad([contact(0.3, 0.45, -37, 0), contact(0.7, 0.45, 37, 0)])
  const route = fractureRoute(load, fracture([])),
    uv = paperLattice().uv
  assert(route.length > 30)
  assert(Math.max(...route.map((i) => Math.abs(uv[i][0] - 0.5))) < 0.06)
  const torn = fracture([route])
  assert(torn.retained[materialFace(0.3, 0.45)] && torn.retained[materialFace(0.7, 0.45)])
  assert.equal(torn.scraps.length, 0)
})
test('repeated traction propagates an existing notch and releases the held piece', () => {
  const load = pullLoad([contact(0.76, 0.25, 35, -65, 12)]),
    first = fractureRoute(load, fracture([]))
  for (const fraction of [0.25, 0.6, 0.9]) {
    const partial = first.slice(0, Math.floor(first.length * fraction))
    const state = fracture([partial])
    assert.equal(state.scraps.length, 0)
    const more = fractureRoute(load, state)
    assert.equal(more[0], partial.at(-1))
    const result = fracture([partial, more])
    assert.equal(result.scraps.length, 1)
    assert(result.scraps[0].triangles.includes(materialFace(0.76, 0.25)))
  }
})

test('rounding a short turn preserves the printed triangles and fingertip hit on both lips', () => {
  const path = [786, 892, 891]
  const { materialUV } = fracture([path])
  const { faces, uv } = paperLattice()
  assert.notDeepEqual(materialUV[path[1]], uv[path[1]])
  assert.equal(materialUV[path[0]], uv[path[0]])
  assert.equal(materialUV[path[2]], uv[path[2]])
  for (let h = 0; h < faces.length; h += 3) {
    const ids = faces.slice(h, h + 3)
    if (!ids.includes(path[1])) continue
    const area = (coords) => {
      const [a, b, c] = ids.map((i) => coords[i])
      return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    }
    assert(area(materialUV) / area(uv) >= 0.25 - 1e-10)
    const center = [0, 1].map((k) => ids.reduce((sum, i) => sum + materialUV[i][k] / 3, 0))
    assert.equal(materialFace(...center, materialUV), h / 3)
  }
})
