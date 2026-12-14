import * as THREE from 'three'
import { paperFreedom } from './tape-contact.js'
import { pullLoad, pullYield, fractureRoute, drivenBondCount, materialFace } from './tear-grid.js'

export function attachTearTool({
  container,
  camera,
  notice,
  paper,
  width,
  topology,
  settings,
  point,
  edit,
  grip,
}) {
  const canvas = container.querySelector('canvas'),
    events = new AbortController()
  const ray = new THREE.Raycaster(),
    ndc = new THREE.Vector2()
  const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1)),
    intersection = new THREE.Vector3()
  const hands = new Map()
  let active = false,
    original = null,
    base = null,
    route = null,
    opened = 0,
    exhausted = false,
    pending = 0
  const mm = 297 / width
  function aim(x, y) {
    const r = canvas.getBoundingClientRect()
    ndc.set((2 * (x - r.left)) / r.width - 1, 1 - (2 * (y - r.top)) / r.height)
    ray.setFromCamera(ndc, camera)
  }
  function restartLoad() {
    base = settings().tears
    route = null
    opened = 0
    exhausted = false
  }
  function begin(id, x, y) {
    if (!active || !paper.visible || hands.has(id) || hands.size >= 2) return false
    aim(x, y)
    const hit = ray.intersectObject(paper, false)[0]
    if (!hit) return false
    const uv = [hit.uv.x, hit.uv.y],
      rest = new THREE.Vector3(...point(...uv))
    const origin = notice.worldToLocal(hit.point.clone())
    const hand = {
      id,
      uv,
      freedom: paperFreedom(...uv),
      face: materialFace(...uv),
      rest,
      origin,
      target: origin.clone(),
      x,
      y,
      travel: [0, 0, 0],
    }
    if (!hands.size) {
      original = settings().tears
      edit({}, 'start')
    }
    flush()
    hands.set(id, hand)
    restartLoad()
    canvas.focus({ preventScroll: true })
    container.classList.add('holding-paper')
    move(id, x, y)
    return true
  }
  function move(id, x, y) {
    const hand = hands.get(id)
    if (!hand) return
    hand.x = x
    hand.y = y
    aim(x, y)
    // Lift the grasped pad off the wall. Intersect at its new depth so the
    // same printed material point stays underneath the moving fingertip.
    plane.constant = -hand.origin.z
    if (!ray.ray.intersectPlane(plane, intersection)) return
    notice.worldToLocal(intersection)
    const slide = Math.hypot(intersection.x - hand.origin.x, intersection.y - hand.origin.y)
    const lift = 0.036 + 0.42 * (1 - Math.exp(-1.55 * slide))
    plane.constant = -(hand.origin.z + lift)
    if (!ray.ray.intersectPlane(plane, intersection)) return
    hand.target.copy(notice.worldToLocal(intersection))
    hand.target.lerp(hand.origin, 1 - hand.freedom)
    hand.travel = [
      (hand.target.x - hand.rest.x) * mm,
      (hand.target.y - hand.rest.y) * mm,
      (hand.target.z - hand.rest.z) * mm,
    ]
    if (!pending) pending = requestAnimationFrame(evaluate)
  }
  function flush() {
    if (!pending) return
    cancelAnimationFrame(pending)
    evaluate()
  }
  function evaluate() {
    pending = 0
    const contacts = [...hands.values()]
    grip(contacts)
    if (exhausted) return
    const load = pullLoad(contacts.filter((g) => !g.scrap))
    const resistance = settings().tearResistance
    if (!load || load.stretch <= pullYield(resistance)) return
    if (!route) route = fractureRoute(load, topology())
    const bonds = drivenBondCount(load.stretch, resistance, route.length)
    if (bonds <= opened) return
    opened = bonds
    exhausted = bonds === route.length - 1
    edit({ tears: [...base, route.slice(0, bonds + 1)] }, exhausted ? 'split' : 'move')
  }
  function release(id, cancel = false) {
    if (!hands.has(id)) return
    if (cancel) {
      cancelAnimationFrame(pending)
      pending = 0
    } else flush()
    const leaving = cancel ? [...hands.keys()] : [id]
    for (const key of leaving) {
      hands.delete(key)
      if (typeof key === 'number' && canvas.hasPointerCapture(key))
        canvas.releasePointerCapture(key)
    }
    grip([...hands.values()])
    if (hands.size) {
      restartLoad()
      return
    }
    container.classList.remove('holding-paper')
    edit(cancel ? { tears: original } : {}, cancel ? 'cancel' : 'end')
    original = null
  }
  function finish(cancel = false) {
    for (const id of [...hands.keys()]) release(id, cancel)
  }
  const on = (target, type, fn) => target.addEventListener(type, fn, { signal: events.signal })
  on(canvas, 'pointerdown', (e) => {
    if (e.button !== 0 || !begin(e.pointerId, e.clientX, e.clientY)) return
    e.preventDefault()
    canvas.setPointerCapture(e.pointerId)
  })
  on(canvas, 'pointermove', (e) => move(e.pointerId, e.clientX, e.clientY))
  on(canvas, 'pointerup', (e) => release(e.pointerId))
  on(canvas, 'lostpointercapture', (e) => release(e.pointerId))
  on(canvas, 'pointercancel', (e) => release(e.pointerId, true))
  on(window, 'blur', () => finish(true))
  // Keyboard users apply the same grip constraint and tensile load.
  on(canvas, 'keydown', (e) => {
    if (!active || e.metaKey || e.ctrlKey || e.altKey) return
    if (e.key === 'Escape' && hands.size) {
      e.preventDefault()
      e.stopPropagation()
      finish(true)
      return
    }
    if (e.code === 'Space') {
      e.preventDefault()
      if (e.repeat || hands.size) return
      const r = canvas.getBoundingClientRect()
      begin('keyboard', r.left + r.width / 2, r.top + r.height / 2)
    }
    const hand = hands.get('keyboard')
    if (!hand) return
    const d = e.shiftKey ? 24 : 8
    const step = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] }[
      e.key
    ]
    if (step) {
      e.preventDefault()
      move(hand.id, hand.x + step[0], hand.y + step[1])
    }
  })
  on(canvas, 'keyup', (e) => {
    if (e.code === 'Space' && hands.has('keyboard')) {
      e.preventDefault()
      release('keyboard')
    }
  })
  on(canvas, 'blur', () => finish())
  return {
    cancel() {
      if (!hands.size) return false
      finish(true)
      return true
    },
    setActive(next) {
      if (next !== active) finish()
      active = next
      container.classList.toggle('pull-mode', active)
      if (active)
        canvas.setAttribute(
          'aria-label',
          'Grab the sheet and pull, or hold two spots and pull apart. With a keyboard, hold Space and pull with the arrow keys.'
        )
    },
    dispose() {
      finish()
      events.abort()
    },
  }
}
