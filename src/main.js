import './style.css'
import { layout, inspectorContent } from './studio-ui.js'
import { icon } from './icons.js'
import {
  defaults,
  materials,
  views,
  lights,
  validateSettings,
  validateCamera,
} from './settings.js'

const $ = (selector) => document.querySelector(selector)
const $$ = (selector) => [...document.querySelectorAll(selector)]
const key = 'astra-paper-studio.v1'
const makeProject = () => ({
  format: 'astra-paper-studio',
  version: 1,
  settings,
  camera: studio?.getCameraState() ?? initialCamera,
})
let settings = structuredClone(defaults)
let initialCamera = null
let storageAvailable = true

function readProject(raw) {
  if (raw?.format !== 'astra-paper-studio' || raw.version !== 1)
    throw new Error('Choose an Astra Studio project file.')
  return { settings: validateSettings(raw.settings), camera: validateCamera(raw.camera) }
}
try {
  const local = localStorage.getItem(key)
  if (local) ({ settings, camera: initialCamera } = readProject(JSON.parse(local)))
} catch {
  /* The defaults also support a fresh session with storage disabled. */
}

let tab = 'materials'
let material = 'paper'
let tool = 'pull'
let reference = false
let studio = null
let unavailable = false
let saveTimer = 0
let toastTimer = 0
let imageTimer = 0
let changeTimer = 0
let applyFrame = 0
let thumbnailsDirty = false
let currentView = initialCamera?.view || 'composition'
let history = [structuredClone(settings)]
let historyIndex = 0

$('#app').innerHTML = layout()
function drawInspector() {
  $('#inspector').innerHTML = inspectorContent(tab, material, settings)
  $$('[data-action="tab"]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tab === tab))
}
drawInspector()

function toast(message) {
  const el = $('#toast')
  el.textContent = message
  el.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    el.hidden = true
  }, 2900)
}

function save() {
  clearTimeout(saveTimer)
  try {
    localStorage.setItem(key, JSON.stringify(makeProject()))
    $('#saved-status').textContent = 'Saved locally'
  } catch {
    storageAvailable = false
    $('#saved-status').textContent = 'Session only'
  }
}
function scheduleSave() {
  if (!storageAvailable) return
  clearTimeout(saveTimer)
  $('#saved-status').textContent = 'Saving…'
  saveTimer = setTimeout(save, 420)
}

function updateThumbnailImages() {
  clearTimeout(imageTimer)
  if (!studio || !thumbnailsDirty || document.hidden) return
  const images = studio.captureViews()
  for (const [view, src] of Object.entries(images)) {
    const img = $('.camera-card[data-view="' + view + '"] img')
    if (img) img.src = src
  }
  thumbnailsDirty = false
}
function queueThumbnails() {
  clearTimeout(imageTimer)
  imageTimer = setTimeout(updateThumbnailImages, 700)
}
function applyLatestSettings() {
  cancelAnimationFrame(applyFrame)
  applyFrame = 0
  studio?.apply(settings)
}
function changed() {
  thumbnailsDirty = true
  clearTimeout(imageTimer)
  if (reference && studio) setSource(false)
  if (!applyFrame) applyFrame = requestAnimationFrame(applyLatestSettings)
  scheduleSave()
}
function updateHistoryButtons() {
  $('[data-action="undo"]').disabled = historyIndex === 0
  $('[data-action="redo"]').disabled = historyIndex === history.length - 1
}
function commit() {
  clearTimeout(changeTimer)
  if (JSON.stringify(settings) === JSON.stringify(history[historyIndex])) {
    if (thumbnailsDirty) queueThumbnails()
    return
  }
  history = history.slice(0, historyIndex + 1)
  history.push(structuredClone(settings))
  if (history.length > 60) history.shift()
  historyIndex = history.length - 1
  updateHistoryButtons()
  queueThumbnails()
}
function travel(direction) {
  if (studio?.cancelGesture()) return
  commit()
  const next = historyIndex + direction
  if (next < 0 || next >= history.length) return
  historyIndex = next
  settings = structuredClone(history[next])
  changed()
  drawInspector()
  updateHistoryButtons()
  queueThumbnails()
}

function setSource(useReference) {
  reference = useReference || unavailable
  $('.photo').hidden = !reference
  $('#canvas-host').inert = reference
  $('.camera-tools').hidden = reference
  $('#viewport-label span').textContent = reference
    ? 'Reference photograph'
    : tool === 'paper'
      ? 'Drag sheet to move'
      : tool === 'pull'
        ? 'Grab the sheet and pull'
        : 'Perspective'
  $('[data-action="render"]').setAttribute('aria-pressed', !reference)
  $('[data-action="reference"]').setAttribute('aria-pressed', reference)
}
function setTool(next) {
  if (!studio) return
  tool = next
  setSource(false)
  studio.setTool(tool)
  $('#canvas-host').classList.toggle('pan-mode', tool === 'pan')
  for (const name of ['orbit', 'pan', 'paper', 'pull'])
    $('[data-action="' + name + '"]').setAttribute('aria-pressed', tool === name)
  $('.gestures').innerHTML =
    tool === 'paper'
      ? '<span><b>Drag sheet</b> to move</span><i></i><span><b>Drag handles</b> to rotate or lift</span>'
      : '<span><b>Drag</b> to ' +
        tool +
        '</span><i></i><span><b>Scroll</b> to zoom</span><i></i><span><b>Double-click</b> to inspect</span>'
  if (tool === 'pull')
    $('.gestures').innerHTML =
      '<span><b>Pull</b> the sheet</span><i></i><span><b>Drag wall</b> to orbit</span><i></i><span><b>Scroll</b> to zoom</span>'
  if (tool === 'paper' || tool === 'pull') $('#canvas-host canvas').focus({ preventScroll: true })
}
function cameraChanged({ view, zoom }) {
  currentView = view
  $('#zoom').textContent = zoom + '%'
  $$('[data-action="view"]').forEach((b) =>
    b.setAttribute('aria-pressed', b.dataset.view === view)
  )
  if (studio) scheduleSave()
}
function selectView(view) {
  if (!studio) return
  setSource(false)
  studio.setView(view, true)
}
function closeMenus() {
  $$('.menu').forEach((el) => {
    el.hidden = true
  })
  $$('[aria-controls$="-menu"]').forEach((el) => el.setAttribute('aria-expanded', 'false'))
}
function toggleMenu(button) {
  const menu = document.getElementById(button.getAttribute('aria-controls'))
  const shouldOpen = menu.hidden
  closeMenus()
  if (shouldOpen) {
    menu.hidden = false
    button.setAttribute('aria-expanded', 'true')
  }
}
function toggleExpanded() {
  const expanded = $('.viewport-panel').classList.toggle('expanded')
  const button = $('[data-action="expand"]')
  const label = expanded ? 'Restore workspace' : 'Expand viewport'
  button.innerHTML = icon(expanded ? 'Minimize' : 'Maximize')
  button.setAttribute('aria-label', label)
  button.title = label
}

function download(blob, name) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
async function exportScene(format, size) {
  if (!studio) return
  if (applyFrame) applyLatestSettings()
  const button = $('[data-action="export-menu"]')
  button.disabled = true
  const buttonText = button.querySelector('span')
  buttonText.textContent = 'Exporting…'
  try {
    const blob = format === 'png' ? await studio.exportPNG(size) : await studio.exportGLB()
    download(
      blob,
      format === 'png'
        ? 'no-hay-sistema-' + currentView + '-' + size + '.png'
        : 'no-hay-sistema.glb'
    )
    toast(format === 'png' ? 'Render exported' : '3D model exported')
  } catch (err) {
    console.error('Export failed', err)
    toast('Export failed. Try again at a smaller size.')
  } finally {
    button.disabled = false
    buttonText.textContent = 'Export'
  }
}

function resetGroup(keys) {
  commit()
  for (const k of keys) settings[k] = defaults[k]
  changed()
  commit()
  drawInspector()
}

document.addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action]')
  if (!event.target.closest('.menu-anchor')) closeMenus()
  if (!button || button.disabled) return
  const action = button.dataset.action
  if (['project', 'export-menu', 'shortcuts'].includes(action)) {
    toggleMenu(button)
    return
  }
  closeMenus()
  switch (action) {
    case 'tab':
      tab = button.dataset.tab
      drawInspector()
      break
    case 'material':
      material = button.dataset.material
      drawInspector()
      break
    case 'view':
      selectView(button.dataset.view)
      break
    case 'orbit':
    case 'pan':
    case 'paper':
    case 'pull':
      setTool(action)
      break
    case 'reference':
      setSource(true)
      break
    case 'render':
      setSource(false)
      break
    case 'expand':
      toggleExpanded()
      break
    case 'in':
      studio?.zoomBy(1.18)
      break
    case 'out':
      studio?.zoomBy(1 / 1.18)
      break
    case 'fit':
      studio?.resetView()
      break
    case 'layer':
      commit()
      settings.layers[button.dataset.layer] = !settings.layers[button.dataset.layer]
      changed()
      commit()
      drawInspector()
      break
    case 'reset-material': {
      const m = materials[material]
      resetGroup([...m.controls.map(([k]) => k), ...(m.color ? [m.color] : [])])
      break
    }
    case 'repair':
      resetGroup(['tears'])
      break
    case 'reset-placement':
      resetGroup(['paperX', 'paperY', 'paperRotation'])
      break
    case 'reset-light':
      resetGroup(['lightAngle', 'lightStrength', 'lightWarmth', 'shadowSoftness'])
      break
    case 'undo':
      travel(-1)
      break
    case 'redo':
      travel(1)
      break
    case 'png':
    case 'glb':
      await exportScene(action, Number(button.dataset.size))
      break
    case 'save-project':
      download(
        new Blob([JSON.stringify(makeProject(), null, 2)], { type: 'application/json' }),
        'no-hay-sistema.astra.json'
      )
      toast('Project file saved')
      break
    case 'open-project':
      $('#file-input').click()
      break
  }
})

document.addEventListener('input', (event) => {
  const el = event.target,
    property = el.dataset.key
  if (!property) return
  if (el.type === 'range') {
    settings[property] = Number(el.value)
    const unit = el.dataset.unit
    el.style.setProperty('--fill', (100 * (el.value - el.min)) / (el.max - el.min) + '%')
    el.setAttribute('aria-valuetext', el.value + unit)
    $('[data-value="' + property + '"]').textContent = el.value + unit
    if (tab === 'lighting' && property !== 'shadowSoftness') {
      const preset = $('#light-preset')
      if (!preset.querySelector('[value="custom"]'))
        preset.append(new Option('Custom light', 'custom'))
      preset.value = 'custom'
    }
  } else if (el.type === 'color') {
    settings[property] = el.value
    const value = el.closest('.color-value')
    value.querySelector('i').style.background = el.value
    value.querySelector('span').textContent = el.value.toUpperCase()
  } else settings[property] = el.value
  changed()
  if (el.tagName === 'TEXTAREA') {
    clearTimeout(changeTimer)
    changeTimer = setTimeout(commit, 600)
  }
})
document.addEventListener('change', async (event) => {
  const el = event.target
  if (el.dataset.key) {
    commit()
    return
  }
  if (el.id === 'light-preset' && lights[el.value]) {
    commit()
    const { lightAngle, lightStrength, lightWarmth } = lights[el.value]
    Object.assign(settings, { lightAngle, lightStrength, lightWarmth })
    changed()
    commit()
    drawInspector()
  }
  if (el.id === 'file-input') {
    try {
      const file = el.files[0]
      if (!file) return
      if (file.size > 1000000) throw new Error('Choose a smaller Astra Studio project file.')
      const project = readProject(JSON.parse(await file.text()))
      commit()
      settings = project.settings
      changed()
      initialCamera = project.camera
      if (applyFrame) applyLatestSettings()
      if (initialCamera) studio?.setCameraState(initialCamera)
      else studio?.resetView()
      commit()
      queueThumbnails()
      drawInspector()
      setSource(false)
      toast('Project opened')
    } catch {
      toast('This file could not be opened as an Astra Studio project.')
    } finally {
      el.value = ''
    }
  }
})
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    const open = $('[aria-expanded="true"]')
    closeMenus()
    if (open) open.focus()
    else if ($('.viewport-panel').classList.contains('expanded')) toggleExpanded()
    return
  }
  if (event.target.closest('input,textarea,select,[contenteditable]')) return
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
    event.preventDefault()
    travel(event.shiftKey ? 1 : -1)
    return
  }
  if (event.metaKey || event.ctrlKey || event.altKey) return
  const k = event.key.toLowerCase()
  if (k === 'f') {
    setSource(false)
    studio?.resetView()
  }
  if (k === 't') setTool('pull')
  if (k === 'm') setTool('paper')
  if (k === 'o' || k === 'h') setTool(k === 'o' ? 'orbit' : 'pan')
  if (['1', '2', '3', '4'].includes(k)) selectView(views[Number(k) - 1].id)
})

const sizeObserver = new ResizeObserver(([entry]) => {
  const { width, height } = entry.contentRect
  $('#canvas-size').textContent = Math.round(width) + ' × ' + Math.round(height)
})
sizeObserver.observe($('#canvas-host'))
window.addEventListener('pagehide', save)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) save()
  else if (thumbnailsDirty) queueThumbnails()
})
function editPaper(patch, phase) {
  if (phase === 'start') {
    commit()
    return
  }
  if (Object.entries(patch).some(([k, v]) => settings[k] !== v)) {
    Object.assign(settings, patch)
    if (patch.tears && tab === 'scene') $('[data-action="repair"]').disabled = !patch.tears.length
    changed()
    for (const [k, v] of Object.entries(patch)) {
      const el = document.querySelector('[data-key="' + k + '"]')
      if (!el) continue
      el.value = v
      el.style.setProperty('--fill', (100 * (v - el.min)) / (el.max - el.min) + '%')
      el.setAttribute('aria-valuetext', v + el.dataset.unit)
      document.querySelector('[data-value="' + k + '"]').textContent = v + el.dataset.unit
    }
  }
  if (phase === 'end') commit()
}
async function start() {
  try {
    const { createStudio } = await import('./scene.js')
    studio = createStudio($('#canvas-host'), settings, cameraChanged, editPaper)
    if (initialCamera) studio.setCameraState(initialCamera)
    const requestedTool = new URLSearchParams(location.search).get('tool')
    setTool(['orbit', 'pan', 'paper'].includes(requestedTool) ? requestedTool : 'pull')
    $('#renderer-status').innerHTML = '<i></i>WebGL 2'
    if (JSON.stringify(settings) !== JSON.stringify(defaults)) {
      thumbnailsDirty = true
      queueThumbnails()
    }
  } catch (err) {
    console.error('3D renderer could not start', err)
    unavailable = true
    $('#renderer-status').textContent = 'WebGL unavailable'
    setSource(true)
    $('[data-action="render"]').disabled = true
    $('.inspector').inert = true
    for (const b of $$('[data-action="view"],[data-action="png"],[data-action="glb"]'))
      b.disabled = true
    toast('Enable WebGL 2 in your browser to open the 3D scene.')
  } finally {
    $('#scene-load').hidden = true
  }
}

requestAnimationFrame(() => setTimeout(start, 0))
