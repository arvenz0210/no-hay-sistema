import * as THREE from 'three'
import { clampSetting } from './settings.js'
import { icon } from './icons.js'

export function attachPaperTools({
  container,
  camera,
  notice,
  paper,
  tape,
  wall,
  unitsPerMM,
  getSettings,
  onEdit,
  corner,
  focus,
}) {
  const canvas = container.querySelector('canvas')
  const handles = document.createElement('div')
  handles.className = 'paper-handles'
  handles.hidden = true
  handles.innerHTML = `<button type="button" class="paper-handle" data-grip="rotate" title="Drag to rotate; use arrow keys for one degree">${icon('RotateCcw', 13)}Rotate</button>
    <button type="button" class="paper-handle" data-grip="lift" title="Drag up to lift the corner; use arrow keys to adjust">${icon('Layers3', 13)}Lift</button>`
  container.append(handles)
  const grips = [...handles.querySelectorAll('button')]
  const ray = new THREE.Raycaster()
  const pointer = new THREE.Vector2()
  const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1))
  const projected = new THREE.Vector3()
  const abort = new AbortController()
  const listeners = { signal: abort.signal }
  let active = false,
    drag = null
  canvas.tabIndex = 0
  canvas.setAttribute(
    'aria-label',
    '3D viewport. Drag to orbit or pan. Double-click a surface to inspect it.'
  )

  function aim(event) {
    const rect = canvas.getBoundingClientRect()
    pointer.set(
      (2 * (event.clientX - rect.left)) / rect.width - 1,
      1 - (2 * (event.clientY - rect.top)) / rect.height
    )
    ray.setFromCamera(pointer, camera)
  }
  function intersection(event, includeWall = false) {
    aim(event)
    const surfaces = includeWall ? [paper, tape, wall] : [paper, tape]
    return ray.intersectObjects(
      surfaces.filter((s) => s.visible),
      false
    )[0]
  }
  function wallPoint(event) {
    aim(event)
    return ray.ray.intersectPlane(plane, new THREE.Vector3())
  }
  function update() {
    handles.hidden = !active || !paper.visible
    if (handles.hidden) return
    for (const grip of grips) {
      const uv = grip.dataset.grip === 'rotate' ? [1, 1] : [1, 0]
      projected.fromArray(corner(...uv))
      notice.localToWorld(projected).project(camera)
      const x = (projected.x + 1) * 0.5 * container.clientWidth
      const y = (1 - projected.y) * 0.5 * container.clientHeight
      grip.hidden =
        Math.abs(projected.x) > 1.01 || Math.abs(projected.y) > 1.01 || Math.abs(projected.z) > 1
      grip.style.left = Math.max(36, Math.min(container.clientWidth - 36, x)) + 'px'
      grip.style.top = Math.max(17, Math.min(container.clientHeight - 17, y)) + 'px'
    }
  }
  function end(cancelled) {
    if (!drag) return
    const finished = drag
    drag = null
    if (canvas.hasPointerCapture(finished.id)) canvas.releasePointerCapture(finished.id)
    container.classList.remove('dragging-paper')
    onEdit(cancelled ? finished.original : {}, 'end')
  }
  function start(event) {
    if (!active || drag || event.button !== 0) return
    const grip = event.target.closest('[data-grip]')?.dataset.grip
    if (!grip && (event.target !== canvas || !intersection(event))) return
    event.preventDefault()
    const kind = grip || 'move'
    const s = getSettings()
    plane.constant = -0.025
    const point = wallPoint(event)
    if (!point) return
    const original =
      kind === 'move'
        ? { paperX: s.paperX, paperY: s.paperY }
        : kind === 'rotate'
          ? { paperRotation: s.paperRotation }
          : { paperCurl: s.paperCurl }
    const pivot = notice.position.clone()
    drag = {
      id: event.pointerId,
      kind,
      original,
      point,
      pivot,
      y: event.clientY,
      angle: Math.atan2(point.y - pivot.y, point.x - pivot.x),
    }
    canvas.setPointerCapture(event.pointerId)
    canvas.focus({ preventScroll: true })
    container.classList.add('dragging-paper')
    onEdit({}, 'start')
  }
  function move(event) {
    if (!drag || event.pointerId !== drag.id) return
    const d = drag,
      p = wallPoint(event)
    if (!p) return
    let patch
    if (d.kind === 'move') {
      patch = {
        paperX: clampSetting('paperX', d.original.paperX + (p.x - d.point.x) / unitsPerMM),
        paperY: clampSetting('paperY', d.original.paperY + (p.y - d.point.y) / unitsPerMM),
      }
    } else if (d.kind === 'rotate') {
      const angle = Math.atan2(p.y - d.pivot.y, p.x - d.pivot.x)
      const turn = d.original.paperRotation + THREE.MathUtils.radToDeg(angle - d.angle)
      patch = {
        paperRotation: Math.round(THREE.MathUtils.euclideanModulo(turn + 180, 360) - 180),
      }
    } else {
      patch = {
        paperCurl: clampSetting(
          'paperCurl',
          d.original.paperCurl +
            ((d.y - event.clientY) * 150) / Math.max(150, container.clientHeight * 0.6)
        ),
      }
    }
    onEdit(patch, 'move')
  }
  container.addEventListener('pointerdown', start, listeners)
  container.addEventListener('pointermove', move, listeners)
  container.addEventListener(
    'pointerup',
    (e) => {
      if (e.pointerId === drag?.id) end(false)
    },
    listeners
  )
  container.addEventListener(
    'pointercancel',
    (e) => {
      if (e.pointerId === drag?.id) end(true)
    },
    listeners
  )
  canvas.addEventListener(
    'lostpointercapture',
    (e) => {
      if (e.pointerId === drag?.id) end(false)
    },
    listeners
  )
  window.addEventListener('blur', () => end(false), listeners)
  canvas.addEventListener(
    'dblclick',
    (event) => {
      if (active || container.classList.contains('pull-mode')) return
      const hit = intersection(event, true)
      if (hit) focus(hit.point)
    },
    listeners
  )
  container.addEventListener(
    'keydown',
    (event) => {
      if (!active) return
      if (event.key === 'Escape' && drag) {
        event.preventDefault()
        event.stopPropagation()
        end(true)
        return
      }
      if (drag || !event.key.startsWith('Arrow')) return
      event.preventDefault()
      const direction = ['ArrowUp', 'ArrowRight'].includes(event.key) ? 1 : -1
      const grip = event.target.closest('[data-grip]')?.dataset.grip
      const k =
        grip === 'rotate'
          ? 'paperRotation'
          : grip === 'lift'
            ? 'paperCurl'
            : ['ArrowLeft', 'ArrowRight'].includes(event.key)
              ? 'paperX'
              : 'paperY'
      onEdit(
        { [k]: clampSetting(k, getSettings()[k] + direction * (event.shiftKey ? 10 : 1)) },
        'end'
      )
    },
    listeners
  )
  return {
    update,
    cancel() {
      if (!drag) return false
      end(true)
      return true
    },
    setActive(value) {
      end(false)
      active = value
      container.classList.toggle('paper-mode', value)
      canvas.setAttribute(
        'aria-label',
        value
          ? 'Drag the paper to move it on the wall, or use arrow keys.'
          : '3D viewport. Drag to orbit or pan. Double-click a surface to inspect it.'
      )
      update()
    },
    dispose() {
      abort.abort()
      handles.remove()
    },
  }
}
