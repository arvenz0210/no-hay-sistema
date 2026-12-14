import * as THREE from 'three'
import { sheetHeight, sheetWidth, tapeY, tearLimitV } from './tape-contact.js'
import {
  pullLoad,
  pullYield,
  fractureRoute,
  steerFracture,
  drivenBondCount,
  materialFace,
} from './tear-grid.js'

export function attachTearTool({
  container,
  camera,
  notice,
  paper,
  pickScrap,
  width,
  topology,
  settings,
  navigating,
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
    heading = null,
    lastTurn = 0,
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
    heading = null
    lastTurn = 0
    opened = 0
    exhausted = false
  }
  function begin(id, x, y) {
    if (!active || !paper.visible || hands.has(id) || hands.size >= 2) return false
    aim(x, y)
    const mounted = ray.intersectObject(paper, false)[0]
    const loose = pickScrap(ray, mounted?.distance ?? Infinity)
    const hit = loose?.hit || mounted
    if (!hit) return false
    const frame = loose ? hit.object.parent : notice
    const u = hit.uv.x,
      v = hit.uv.y
    if (!loose && (v - 0.5) * sheetHeight >= tapeY((u - 0.5) * sheetWidth, 0)) return false
    // A fingertip overlapping the lip grips the exposed side of its pad.
    const uv = [u, loose ? v : Math.min(v, tearLimitV(u) - 0.032)]
    const rest = new THREE.Vector3(...point(...uv))
    const origin = frame.worldToLocal(hit.point.clone())
    const pad = rest.clone().sub(new THREE.Vector3(...point(u, v)))
    const hand = {
      id,
      uv,
      frame,
      pad,
      scrap: loose?.scrap,
      face: materialFace(...uv, topology().materialUV),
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
    hand.frame.worldToLocal(intersection)
    const dx = intersection.x - hand.origin.x,
      dy = intersection.y - hand.origin.y
    const lift = 0.28 * (1 - Math.exp(-2.8 * Math.hypot(dx, dy)))
    plane.constant = -(hand.origin.z + lift)
    if (!ray.ray.intersectPlane(plane, intersection)) return
    hand.target.copy(hand.frame.worldToLocal(intersection)).add(hand.pad)
    // The applied load comes from finger travel since pickup. The membrane
    // independently limits visible movement to the available fiber length.
    hand.travel = [dx * mm, dy * mm, lift * mm]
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
    if (!route || route.length < 2) {
      route = fractureRoute(load, topology())
      heading = load.tangent
    }
    // Only the unopened fibers respond to a change in the pull angle.
    // A few bonds between turns keep small fingertip jitters off the crack.
    const alignment = heading[0] * load.tangent[0] + heading[1] * load.tangent[1]
    if (
      opened - lastTurn >= 6 &&
      Math.abs(alignment) < 0.94 &&
      drivenBondCount(load.stretch, resistance, route.length) > opened
    ) {
      const turned = steerFracture(load, topology(), base, route, opened)
      if (turned !== route) {
        route = turned
        heading = load.tangent
      }
      lastTurn = opened
    }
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
    edit(
      cancel && settings().tears !== original ? { tears: original } : {},
      cancel ? 'cancel' : 'end'
    )
    original = null
  }
  function finish(cancel = false) {
    for (const id of [...hands.keys()]) release(id, cancel)
  }
  const on = (target, type, fn, options) =>
    target.addEventListener(type, fn, { signal: events.signal, ...options })
  on(
    canvas,
    'pointerdown',
    (e) => {
      if (!active || navigating()) return
      if (e.button !== 0 || e.shiftKey || !begin(e.pointerId, e.clientX, e.clientY)) {
        if (hands.size) e.stopImmediatePropagation()
        return
      }
      e.preventDefault()
      e.stopImmediatePropagation()
      canvas.setPointerCapture(e.pointerId)
    },
    { capture: true }
  )
  on(
    canvas,
    'wheel',
    (e) => {
      if (hands.size) {
        e.preventDefault()
        e.stopImmediatePropagation()
      }
    },
    { capture: true, passive: false }
  )
  on(canvas, 'pointermove', (e) => move(e.pointerId, e.clientX, e.clientY))
  on(canvas, 'pointerup', (e) => release(e.pointerId))
  on(canvas, 'lostpointercapture', (e) => release(e.pointerId))
  on(
    canvas,
    'pointercancel',
    (e) => {
      if (!hands.has(e.pointerId)) return
      e.stopImmediatePropagation()
      release(e.pointerId, true)
    },
    { capture: true }
  )
  on(window, 'blur', () => finish(true))
  // Keyboard users apply the same grip constraint and tensile load.
  on(canvas, 'keydown', (e) => {
    if (!active || navigating() || e.metaKey || e.ctrlKey || e.altKey) return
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
          'Pull the sheet, drag the wall to orbit, or scroll to zoom. Hold two spots to tear with your fingers. With a keyboard, hold Space and pull with the arrow keys.'
        )
    },
    dispose() {
      finish()
      events.abort()
    },
  }
}
