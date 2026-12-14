import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import {
  surfaceMaps,
  studioEnvironment,
  inkTexture,
  randomSource,
  tapeMaps,
  copierField,
} from './scene-materials.js'

import { defaults } from './settings.js'
import { attachPaperTools } from './paper-tools.js'
import { attachTearTool } from './tear-tool.js'
import { fracture } from './tear-grid.js'
import { tornSheet, looseSurface, transferTearPose } from './torn-paper.js'
import { paperMembrane } from './paper-membrane.js'
import { fallingScrap } from './paper-flight.js'
import { projectShadow } from './paper-shadow.js'
import { sheetHeight as H, sheetWidth as W, tapeY } from './tape-contact.js'

const half = W / 2,
  top = H / 2
// Enough wall coverage for the furthest penumbra at maximum curl and source size.
const shadowPadding = 1.05
const views = {
  composition: [-0.12, 0.06, 6.98, 0.095, 0.065],
  paper: [1.88, -1.4, 1.37, 0.72, -0.43],
  tape: [-1.95, 1.34, 1.66, -0.25, 0.17],
  ink: [-0.45, -0.17, 0.72, 0.15, -0.08],
  wall: [2.91, -0.38, 2.8, 0.27, 0.12],
}
function crease(x, y, x0, y0, x1, y1, width) {
  const dx = x1 - x0,
    dy = y1 - y0
  const k = ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy)
  if (k <= 0 || k >= 1) return 0
  const d = Math.hypot(x - x0 - dx * k, y - y0 - dy * k)
  return Math.exp((-d * d) / (width * width)) * Math.sin(k * Math.PI)
}
function paperPoint(u, v, c) {
  const x = (u - 0.5) * W,
    y = (v - 0.5) * H
  const loose = 1 - THREE.MathUtils.smoothstep(v, 0.73, 0.97)
  const curl = (c.paperCurl / 100) * (1 - v) ** 2
  const z =
    0.004 +
    loose *
      ((1 - v) * (0.022 + 0.009 * Math.sin(x * 2.4)) +
        curl * (0.055 + 0.055 * u + 0.09 * u ** 4 + 0.044 * (1 - u) ** 4)) +
    loose *
      c.paperCrease *
      0.0003 *
      (crease(x, y, -2, -1.54, -0.85, 0.48, 0.19) +
        crease(x, y, 1.9, 1.55, 0.83, 0.63, 0.15) +
        0.42 * Math.sin(3.4 * x + 2 * y) * Math.sin(Math.PI * v))
  const edge =
    0.003 * (Math.sin(y * 18) + 0.4 * Math.sin(y * 57)) * Math.pow(Math.abs(u * 2 - 1), 20)
  return [x + edge, y + 0.007 * Math.sin(2 * x + 0.5) * Math.pow(Math.abs(v * 2 - 1), 12), z]
}
const rand = randomSource(544)
const pleats = [
  [-2.66, -1.3, 0.55, 0.085, 0.03],
  [-2.38, -0.49, 0.72, 0.062, 0.033],
  [-2.11, 0.04, 0.59, 0.068, 0.028],
  [-1.91, 0.37, 0.47, 0.067, 0.032],
  [-1.55, -0.02, 0.42, 0.028, 0.022],
  [-1.68, -0.19, 0.8, 0.03, 0.035],
  [-0.15, 0.92, 0.58, 0.027, 0.053],
  [0.66, 1.75, 0.62, 0.053, 0.047],
  [1.18, 1.98, 0.82, 0.08, 0.037],
  [0.92, 1.96, 0.47, 0.041, 0.046],
  [1.1, 1.88, 0.31, 0.034, 0.034],
  [1.47, 2.19, 0.68, 0.078, 0.028],
]
const tucks = Array.from({ length: 16 }, (_, i) => ({
  x: i < 6 ? -2.7 + rand() * 0.7 : 1.04 + rand() * 1.14,
  lean: (rand() - 0.48) * 0.78,
  center: rand(),
  amp: 0.025 + rand() * 0.04,
  width: 0.021 + rand() * 0.023,
}))
function tapePoint(u, v, c) {
  const x = -2.85 + u * 5.05 + 0.019 * Math.sin(v * 7.1) * (u < 0.015 || u > 0.985 ? 1 : 0)
  const y = tapeY(x, v)
  const p = paperPoint(
    THREE.MathUtils.clamp(x / W + 0.5, 0, 1),
    THREE.MathUtils.clamp(y / H + 0.5, 0, 1),
    c
  )
  let folds = 0.01 + 0.006 * Math.sin(6.2 * x + 2 * v) + 0.004 * Math.cos(3 * x - 8 * v)
  for (const [start, end, level, amplitude, width] of pleats) {
    const t = (x - start) / (end - start)
    if (t <= 0 || t >= 1) continue
    const center =
      level +
      0.087 * Math.sin(t * Math.PI * 1.65 + start) +
      0.06 * t +
      0.01 * Math.sin(20 * t + start) * Math.sin(Math.PI * t)
    const delta = ((v - center) * 0.83) / width
    folds += amplitude * Math.exp(-delta * delta) * Math.sin(Math.PI * t) ** 0.68
  }
  for (const fold of tucks) {
    const t = v - fold.center,
      d = (x - fold.x - t * fold.lean - 0.041 * Math.sin(6 * t)) / fold.width
    if (Math.abs(d) < 4) folds += fold.amp * Math.exp(-d * d - 6 * t * t)
  }
  const air =
    0.04 *
    Math.max(0, Math.sin(4 * x + 1.9 * v) + 0.18 * Math.sin(9 * x)) ** 2 *
    Math.exp(-((v - 0.32) ** 2) / 0.105)
  const above = THREE.MathUtils.smoothstep(y, top - 0.02, top + 0.1)
  const side = THREE.MathUtils.smoothstep(Math.abs(x), half - 0.035, half + 0.13)
  const z =
    THREE.MathUtils.lerp(p[2] + 0.006, 0.006, Math.max(above, side)) +
    c.tapeWrinkle * 0.014 * (folds + air)
  return [x, y, z]
}
function updateGeometry(mesh, point, c, offset = 0) {
  const g = mesh.geometry,
    uv = g.attributes.uv,
    pos = g.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const [x, y, z] = point(uv.getX(i), uv.getY(i), c)
    pos.setXYZ(i, x, y, z + offset)
  }
  pos.needsUpdate = true
  g.computeVertexNormals()
  g.computeBoundingSphere()
}

// One hundred microns of stock in A4 model units. Match each boundary vertex to the front face.
function paperBacking(c) {
  const nx = 96,
    ny = 72,
    stride = nx + 1
  const positions = [],
    indices = [],
    perimeter = []
  const thickness = (0.0001 * W) / 0.297
  for (let j = 0; j <= ny; j++)
    for (let i = 0; i <= nx; i++) {
      const [x, y, z] = paperPoint(i / nx, 1 - j / ny, c)
      positions.push(x, y, z - thickness)
      if (i < nx && j < ny) {
        const a = j * stride + i,
          b = a + 1,
          d = a + stride
        indices.push(a, b, d, b, d + 1, d)
      }
    }
  for (let i = 0; i < nx; i++) perimeter.push(i)
  for (let j = 0; j < ny; j++) perimeter.push(j * stride + nx)
  for (let i = nx; i > 0; i--) perimeter.push(ny * stride + i)
  for (let j = ny; j > 0; j--) perimeter.push(j * stride)
  const start = positions.length / 3
  for (const k of perimeter)
    positions.push(positions[k * 3], positions[k * 3 + 1], positions[k * 3 + 2] + thickness)
  for (let i = 0; i < perimeter.length; i++) {
    const j = (i + 1) % perimeter.length,
      a = perimeter[i],
      b = perimeter[j]
    indices.push(a, start + i, b, b, start + i, start + j)
  }
  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geom.setIndex(indices)
  geom.userData.rim = perimeter
  geom.computeVertexNormals()
  return geom
}

function contactMap(c, tornOutlines, preview = false) {
  const width = W + 2 * shadowPadding,
    height = H + 2 * shadowPadding
  const canvas = document.createElement('canvas')
  canvas.width = preview ? 640 : 1536
  canvas.height = Math.round((canvas.width * height) / width)
  const ctx = canvas.getContext('2d')
  ctx.scale(canvas.width / width, -canvas.height / height)
  ctx.translate(width / 2, -height / 2)
  const outline = []
  if (!tornOutlines) {
    for (let i = 0; i < 96; i++) outline.push(paperPoint(i / 96, 0, c))
    for (let i = 0; i < 72; i++) outline.push(paperPoint(1, i / 72, c))
    for (let i = 0; i < 96; i++) outline.push(paperPoint(1 - i / 96, 1, c))
    for (let i = 0; i < 72; i++) outline.push(paperPoint(0, 1 - i / 72, c))
  }
  const outlines = tornOutlines || [outline]

  // Each edge casts from its actual height. Sample the window and the wider
  // ambient illumination separately so the pinned edge stays close to the paint.
  ctx.globalCompositeOperation = 'lighter'
  const angle = THREE.MathUtils.degToRad(c.lightAngle - c.paperRotation)
  projectShadow(
    ctx,
    outlines,
    angle,
    preview ? 20 : 80,
    1.54,
    0.22 + c.shadowSoftness * 0.025,
    0.63
  )
  projectShadow(ctx, outlines, angle, preview ? 8 : 32, 0, 1.92, 0.23)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

export function createStudio(container, config = {}, onChange = () => {}, onEdit = () => {}) {
  let c = {
    ...defaults,
    ...config,
    layers: { paper: true, tape: true, ink: true, wall: true, ...config.layers },
  }
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false,
    preserveDrawingBuffer: true,
  })
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.04
  container.append(renderer.domElement)
  renderer.domElement.style.cssText = 'display:block;width:100%;height:100%;touch-action:none'
  const scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera(37, 1, 0.025, 90)
  scene.background = new THREE.Color('#cbc9c2')
  const env = studioEnvironment(renderer)
  scene.environment = env.texture
  scene.environmentIntensity = 0.39
  const controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = false
  controls.minDistance = 0.65
  controls.maxDistance = 18
  controls.maxPolarAngle = Math.PI * 0.81
  controls.minPolarAngle = Math.PI * 0.19
  controls.minAzimuthAngle = -1.12
  controls.maxAzimuthAngle = 1.12
  controls.rotateSpeed = 0.62
  controls.zoomToCursor = true
  const studio = new THREE.Group()
  studio.name = 'NO HAY SISTEMA'
  scene.add(studio)
  function mesh(name, geometry, material) {
    const m = new THREE.Mesh(geometry, material)
    m.name = name
    studio.add(m)
    return m
  }
  const wallMaps = surfaceMaps(true),
    paperMaps = surfaceMaps(false)
  const wall = mesh(
    'Painted plaster',
    new THREE.PlaneGeometry(32, 32),
    new THREE.MeshStandardMaterial({ ...wallMaps })
  )
  const notice = new THREE.Group()
  notice.name = 'Taped notice'
  studio.add(notice)
  const contact = mesh(
    'Paper contact shadow',
    new THREE.PlaneGeometry(W + 2 * shadowPadding, H + 2 * shadowPadding),
    new THREE.MeshBasicMaterial({
      transparent: true,
      color: 0x272829,
      opacity: 0.72,
      depthWrite: false,
      toneMapped: false,
    })
  )
  contact.position.z = 0.0015
  contact.renderOrder = -1
  const paper = mesh(
    'Uncoated paper',
    new THREE.PlaneGeometry(W, H, 96, 72),
    new THREE.MeshStandardMaterial({ ...paperMaps, side: THREE.DoubleSide, roughness: 0.92 })
  )
  const backing = mesh(
    'Paper cut edge and reverse',
    new THREE.BufferGeometry(),
    new THREE.MeshStandardMaterial({ roughness: 0.96 })
  )
  // Print follows the exact sheet surface through folds. A one-unit depth
  // bias keeps the print visible even at grazing angles.
  const printSurface = {
    side: THREE.DoubleSide,
    forceSinglePass: true,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetUnits: -1,
  }
  const field = mesh(
    'Copier transfer',
    paper.geometry,
    new THREE.MeshStandardMaterial({
      ...printSurface,
      map: copierField(),
      roughness: 0.88,
    })
  )
  field.renderOrder = 1
  const ink = mesh(
    'Printed lettering',
    paper.geometry,
    new THREE.MeshStandardMaterial({
      ...printSurface,
      roughness: 0.89,
    })
  )
  ink.renderOrder = 2
  const tape = mesh(
    'Clear packing tape',
    new THREE.PlaneGeometry(5.05, 0.83, 330, 66),
    new THREE.MeshPhysicalMaterial({
      ...tapeMaps(),
      bumpScale: 0.001,
      metalness: 0,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      clearcoat: 1,
      ior: 1.49,
      envMapIntensity: 2.1,
    })
  )
  tape.renderOrder = 3
  // Composite specular reflection independently from the film's diffuse opacity.
  // Steep folds catch the window even where the clear substrate transmits almost all light.
  tape.material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
      vec3 windowRay=reflect(-normalize(vViewPosition),normalize(normal));
      float slope=windowRay.y+0.18*windowRay.x;
      float windowBand=smoothstep(.22,.42,slope)*(1.0-smoothstep(.58,.83,slope));
      float glint=windowBand*smoothstep(0.24,0.63,length(windowRay.xy))*(1.0-roughnessFactor)*.9;
      float foldShade=smoothstep(.12,.57,-slope)*(1.0-smoothstep(.77,1.0,-slope));
      outgoingLight=mix(outgoingLight,vec3(2.50,2.52,2.52),glint*.73);
      outgoingLight*=1.0-.42*foldShade;
      diffuseColor.a=min(.93,diffuseColor.a*(1.0+glint*1.9+foldShade*.72));
      #include <opaque_fragment>`
    )
  }
  const key = new THREE.DirectionalLight(0xfff8ed, 2.4)
  // A lifted lip casts onto the print beneath it as well as onto the wall.
  paper.castShadow = true
  paper.receiveShadow = backing.receiveShadow = field.receiveShadow = ink.receiveShadow = true
  key.shadow.mapSize.set(2048, 2048)
  Object.assign(key.shadow.camera, {
    left: -3.2,
    right: 3.2,
    top: 3.2,
    bottom: -3.2,
    near: 0.5,
    far: 14,
  })
  key.shadow.camera.updateProjectionMatrix()
  key.shadow.normalBias = 0.0015
  key.shadow.bias = -0.00012
  key.shadow.radius = 3
  const intactGeometry = paper.geometry
  const fuzz = mesh(
    'Exposed torn fibers',
    new THREE.BufferGeometry(),
    new THREE.MeshStandardMaterial({ roughness: 1, side: THREE.DoubleSide })
  )
  fuzz.renderOrder = 2
  notice.add(contact, paper, backing, field, ink, tape, fuzz)
  scene.add(key)
  const daylight = new THREE.PointLight(0xf2f5ff, 84, 0, 2)
  daylight.position.set(-3.5, 3.5, 5)
  scene.add(daylight)
  const fill = new THREE.HemisphereLight(0xe5ebf4, 0xa59a87, 0.9)
  scene.add(fill)
  let view = 'composition',
    width = 1,
    height = 1,
    frame = 0,
    disposed = false,
    silent = false
  const unitsPerMM = W / 297
  let transition = null,
    sheetTopology = null,
    torn = null,
    dragTear = false,
    animateCut = false
  let membrane = null,
    hands = [],
    navigating = false,
    lastShadow = 0,
    lastFrame = performance.now()
  const scraps = []
  function makeMembrane(previous, initialPose) {
    const rim = torn?.rim || backing.geometry.userData.rim
    return paperMembrane(
      paper.geometry,
      backing.geometry,
      fuzz.geometry,
      rim,
      torn?.fiberRefs || [],
      torn?.loops || [rim],
      previous,
      initialPose,
      torn?.resolveContact
    )
  }
  function setHands(next) {
    const wasMounted = hands.some((g) => !g.scrap)
    for (const g of hands) if (g.scrap && !next.includes(g)) g.scrap.release(g.id)
    hands = next
    for (const g of hands) if (g.scrap) g.scrap.hold(g.target, g.rest, g.id)
    const mounted = hands.filter((g) => !g.scrap)
    if (mounted.length && !membrane) membrane = makeMembrane(null)
    if (mounted.length || wasMounted) membrane?.grab(mounted)
    schedule()
  }
  function clearScraps() {
    for (const scrap of scraps) scrap.dispose()
    for (const hand of hands) delete hand.scrap
    scraps.length = 0
  }
  function currentTopology() {
    return (sheetTopology ||= fracture(c.tears))
  }
  const tearTool = attachTearTool({
    container,
    camera,
    notice,
    paper,
    pickScrap(ray, maxDistance) {
      let closest
      for (const scrap of scraps) {
        const hit = scrap.intersect(ray)
        if (hit && hit.distance < maxDistance) {
          closest = { scrap, hit }
          maxDistance = hit.distance
        }
      }
      return closest
    },
    width: W,
    topology: currentTopology,
    settings: () => c,
    navigating: () => navigating,
    point: (u, v) => paperPoint(u, v, c),
    grip: setHands,
    edit: (patch, phase) => {
      if (phase === 'start') {
        transition = null
        dragTear = true
      }
      if (phase === 'move' || phase === 'split') animateCut = true
      if (phase === 'cancel') {
        animateCut = false
        if (patch.tears) clearScraps()
      }
      if (phase === 'end' || phase === 'cancel') dragTear = false
      onEdit(patch, phase === 'cancel' ? 'end' : phase)
      // Commit topology while the material contacts that produced it are still held.
      if (patch.tears && c.tears !== patch.tears) apply({ tears: patch.tears })
      schedule()
    },
  })
  const paperTools = attachPaperTools({
    container,
    camera,
    notice,
    paper,
    tape,
    wall,
    unitsPerMM,
    getSettings: () => c,
    onEdit: (patch, phase) => {
      if (phase === 'start') transition = null
      onEdit(patch, phase)
    },
    corner: (u, v) => (torn ? torn.boundaryPoint(u, v) : paperPoint(u, v, c)),
    focus: (point) => {
      const start = camera.position.clone().sub(controls.target)
      const end = point
        .clone()
        .add(start.clone().setLength(Math.max(0.65, start.length() * 0.52)))
      moveCamera(point, end, true)
    },
  })
  controls.addEventListener('start', () => {
    transition = null
    navigating = true
  })
  controls.addEventListener('end', () => {
    navigating = false
  })
  function notify() {
    if (!silent)
      onChange({
        view,
        zoom: Math.round((homeDistance() / camera.position.distanceTo(controls.target)) * 100),
      })
  }
  function draw() {
    if (disposed) return
    renderer.render(scene, camera)
    if (!silent) {
      paperTools.update()
    }
  }
  function schedule() {
    if (!frame && !disposed)
      frame = requestAnimationFrame(() => {
        frame = 0
        const now = performance.now(),
          dt = Math.min(0.06, (now - lastFrame) / 1000)
        lastFrame = now
        for (let i = scraps.length - 1; i >= 0; i--) {
          if (!scraps[i].advance(dt, camera)) {
            scraps[i].dispose()
            scraps.splice(i, 1)
          }
        }
        if (scraps.length) schedule()
        if (membrane?.step(dt)) {
          const resting = !membrane.awake && !hands.some((g) => !g.scrap)
          if (contact.visible && (now - lastShadow > 65 || !membrane.awake)) {
            contact.material.map?.dispose()
            contact.material.map = contactMap(
              c,
              resting ? torn?.outlines : membrane.outlines(),
              !resting
            )
            lastShadow = now
          }
          if (membrane.awake) schedule()
          if (resting) membrane = null
        }
        if (transition) {
          const t = Math.min(1, (performance.now() - transition.time) / 260)
          const blend = 1 - (1 - t) ** 3
          controls.target.lerpVectors(transition.fromTarget, transition.target, blend)
          camera.position.lerpVectors(transition.fromPosition, transition.position, blend)
          controls.update()
          if (t === 1) transition = null
          else schedule()
        }
        draw()
      })
  }
  function homeDistance() {
    const turn = notice.rotation.z
    const horizontal = Math.abs(W * Math.cos(turn)) + Math.abs(H * Math.sin(turn))
    const vertical = Math.abs(H * Math.cos(turn)) + Math.abs(W * Math.sin(turn))
    return Math.max(
      (views.composition[2] * vertical) / H,
      horizontal / (0.76 * 2 * Math.tan(THREE.MathUtils.degToRad(18.5)) * camera.aspect)
    )
  }
  function moveCamera(target, position, animate) {
    transition = null
    if (animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      transition = {
        time: performance.now(),
        fromTarget: controls.target.clone(),
        fromPosition: camera.position.clone(),
        target,
        position,
      }
    } else {
      controls.target.copy(target)
      camera.position.copy(position)
      controls.update()
    }
    schedule()
    notify()
  }
  function setView(name, animate = false) {
    view = views[name] ? name : 'composition'
    const [x, y, d, ax, ay] = views[view]
    const distance = view === 'composition' ? homeDistance() : d
    const localTarget =
      view === 'paper' && torn
        ? new THREE.Vector3(...torn.boundaryPoint(x / W + 0.5, y / H + 0.5, true))
        : new THREE.Vector3(x, y, 0.02)
    const target = notice.localToWorld(localTarget)
    const position = new THREE.Vector3(ax, ay, 1).normalize().multiplyScalar(distance).add(target)
    moveCamera(target, position, animate)
  }
  function getCameraState() {
    return { view, position: camera.position.toArray(), target: controls.target.toArray() }
  }
  function setCameraState(state) {
    if (!state?.position || !state?.target) return
    transition = null
    view = views[state.view] ? state.view : 'composition'
    controls.target.fromArray(state.target)
    camera.position.fromArray(state.position)
    controls.update()
    schedule()
    notify()
  }
  function apply(next = {}) {
    const prev = c
    c = { ...c, ...next, layers: { ...c.layers, ...next.layers } }
    notice.position.set(c.paperX * unitsPerMM, c.paperY * unitsPerMM, 0)
    notice.rotation.z = THREE.MathUtils.degToRad(c.paperRotation)
    notice.updateMatrixWorld(true)
    wall.material.color.set(c.wallColor)
    wall.material.normalScale.setScalar(c.wallPores * 0.008)
    wall.material.roughness = 0.3 + 0.0055 * c.wallRoughness
    paper.material.color.set(c.paperColor).multiply(new THREE.Color(1, 1.025, 1.065))
    paper.material.color.g = Math.min(1, paper.material.color.g)
    paper.material.color.b = Math.min(1, paper.material.color.b)
    paper.material.emissive.copy(paper.material.color)
    paper.material.emissiveIntensity = 0.085
    paper.material.normalScale.setScalar(c.paperGrain * 0.0027)
    field.material.normalMap = paperMaps.normalMap
    field.material.normalScale.setScalar(c.paperGrain * 0.0024)
    ink.material.normalMap = paperMaps.normalMap
    ink.material.normalScale.setScalar(c.paperGrain * 0.0019)
    field.visible = c.layers.ink !== false
    field.material.opacity = THREE.MathUtils.clamp(
      ((1 - (1 - (c.inkHaze ?? 52) / 100) ** 1.9) * c.inkDensity) / 100,
      0,
      1
    )
    ink.material.color.set(c.inkColor)
    ink.material.opacity = c.inkDensity / 100
    if (
      !ink.material.map ||
      prev.inkWear !== c.inkWear ||
      prev.text !== c.text ||
      prev.inkMisprint !== c.inkMisprint
    ) {
      ink.material.map?.dispose()
      ink.material.map = inkTexture(c.text, c.inkWear, c.inkMisprint)
      ink.material.needsUpdate = true
    }
    tape.material.color.set('#b9bdc3')
    tape.material.opacity = 0.07 + 0.005 * c.tapeOpacity
    tape.material.roughness = 0.55 - 0.0052 * c.tapeGloss
    tape.material.clearcoatRoughness = 0.38 - 0.0035 * c.tapeGloss
    const cutChanged = !paper.userData.ready || prev.tears !== c.tears
    const deformed =
      !paper.userData.ready ||
      prev.paperCurl !== c.paperCurl ||
      prev.paperCrease !== c.paperCrease
    if (cutChanged || deformed) {
      const point = (u, v) => paperPoint(u, v, c)
      const oldScraps = new Set(sheetTopology?.scraps.map((s) => s.id))
      if (cutChanged) {
        sheetTopology = c.tears.length ? fracture(c.tears) : null
        if (!animateCut) clearScraps()
      }
      const previous = membrane,
        oldFront = paper.geometry,
        oldCorners = torn?.corners
      const carryPose =
        animateCut && previous
          ? (corners) => transferTearPose(oldFront, oldCorners, corners, sheetTopology.materialUV)
          : null
      membrane = null
      if (torn) torn.front.dispose()
      backing.geometry.dispose()
      fuzz.geometry.dispose()
      if (c.tears.length) {
        const topo = currentTopology()
        torn = tornSheet(topo, point, 0.0001 / 0.06907)
        paper.geometry = field.geometry = ink.geometry = torn.front
        backing.geometry = torn.reverse
        fuzz.geometry = torn.fuzz
        if (
          animateCut &&
          (hands.length || !window.matchMedia('(prefers-reduced-motion: reduce)').matches)
        ) {
          for (const piece of topo.scraps) {
            if (oldScraps.has(piece.id)) continue
            const corners = []
            const geometry = looseSurface(piece.triangles, point, corners, sheetTopology.materialUV)
            const scrap = fallingScrap(
              scene,
              notice,
              geometry,
              [paper, field, ink],
              c,
              previous ? (x, y) => previous.offset(x / W + 0.5, y / H + 0.5) : null,
              carryPose?.(corners)
            )
            scraps.push(scrap)
            for (const g of hands)
              if (!g.scrap && piece.triangles.includes(g.face)) {
                g.scrap = scrap
                scrap.hold(g.target, g.rest, g.id)
              }
            scrap.advance(0)
          }
        }
      } else {
        torn = null
        paper.geometry = field.geometry = ink.geometry = intactGeometry
        backing.geometry = paperBacking(c)
        fuzz.geometry = new THREE.BufferGeometry()
        updateGeometry(paper, paperPoint, c)
      }
      if (previous || hands.length) {
        membrane = makeMembrane(previous, torn && carryPose?.(torn.vertexCorners))
        membrane.grab(hands.filter((g) => !g.scrap))
        membrane.step(0)
      }
      animateCut = false
    }
    fuzz.visible = !!torn && c.layers.paper !== false
    fuzz.material.color.copy(paper.material.color)
    if (
      !paper.userData.ready ||
      prev.paperCurl !== c.paperCurl ||
      prev.paperCrease !== c.paperCrease ||
      prev.tapeWrinkle !== c.tapeWrinkle
    )
      updateGeometry(tape, tapePoint, c)
    if (
      !contact.material.map ||
      cutChanged ||
      prev.paperCurl !== c.paperCurl ||
      prev.paperCrease !== c.paperCrease ||
      prev.lightAngle !== c.lightAngle ||
      prev.paperRotation !== c.paperRotation ||
      prev.shadowSoftness !== c.shadowSoftness
    ) {
      contact.material.map?.dispose()
      contact.material.map = contactMap(c, membrane?.outlines() || torn?.outlines, dragTear)
      contact.material.needsUpdate = true
    }
    backing.visible = c.layers.paper !== false
    backing.material.color.set(c.paperColor).multiply(new THREE.Color(0.98, 0.96, 0.9))
    contact.material.opacity = 0.57 + 0.0025 * c.lightStrength
    contact.visible = c.layers.paper !== false && c.layers.wall !== false
    paper.userData.ready = true
    for (const [name, obj] of Object.entries({ wall, paper, tape, ink }))
      obj.visible = c.layers[name] !== false
    const a = THREE.MathUtils.degToRad(c.lightAngle)
    key.position.set(5.8 * Math.cos(a), 5.8 * Math.sin(a), 3.1)
    key.castShadow = !!torn
    key.target.position.copy(notice.position)
    key.target.updateMatrixWorld()
    key.position.add(notice.position)
    key.color.set('#fff').lerp(new THREE.Color('#ffcb8d'), c.lightWarmth * 0.007)
    daylight.intensity = 26 + c.lightStrength * 0.85
    daylight.position.set(4 * Math.cos(a), 4 * Math.sin(a), 4.3)
    key.intensity = 0.3 + c.lightStrength * 0.024
    schedule()
  }
  function resize() {
    const wasHome =
      view === 'composition' &&
      Math.abs(camera.position.distanceTo(controls.target) - homeDistance()) < 0.01
    width = Math.max(1, container.clientWidth)
    height = Math.max(1, container.clientHeight)
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    if (wasHome) {
      // Resizing the viewport keeps a hand-orbited composition pointing at the same spot.
      const offset = camera.position.clone().sub(controls.target).setLength(homeDistance())
      camera.position.copy(controls.target).add(offset)
      controls.update()
      notify()
    }
    schedule()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(container)
  resize()
  apply()
  setView('composition')
  controls.addEventListener('change', () => {
    schedule()
    notify()
  })
  function renderAt(w, h, fn) {
    const ratio = renderer.getPixelRatio(),
      aspect = camera.aspect
    try {
      renderer.setPixelRatio(1)
      renderer.setSize(w, h, false)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      draw()
      return fn()
    } finally {
      renderer.setPixelRatio(ratio)
      renderer.setSize(width, height, false)
      camera.aspect = aspect
      camera.updateProjectionMatrix()
      draw()
    }
  }
  return {
    apply,
    setView,
    getCameraState,
    setCameraState,
    setTool(tool) {
      paperTools.setActive(tool === 'paper')
      tearTool.setActive(tool === 'pull')
      controls.enabled = tool !== 'paper'
      if (tool === 'orbit' || tool === 'pan') controls.listenToKeyEvents(renderer.domElement)
      else controls.stopListenToKeyEvents()
      transition = null
      controls.mouseButtons.LEFT = tool === 'pan' ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE
      controls.mouseButtons.RIGHT = tool === 'pull' ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN
      controls.touches.ONE = tool === 'pan' ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE
    },
    cancelGesture() {
      return tearTool.cancel() || paperTools.cancel()
    },
    zoomBy(factor) {
      transition = null
      const dir = camera.position.clone().sub(controls.target)
      dir.setLength(THREE.MathUtils.clamp(dir.length() / factor, 0.65, 18))
      camera.position.copy(controls.target).add(dir)
      controls.update()
      schedule()
      notify()
    },
    resetPaper() {
      tearTool.cancel()
      membrane = null
      apply({ tears: [] })
    },
    resetView() {
      setView('composition')
    },
    exportPNG(longEdge = 2400) {
      const scale = longEdge / Math.max(width, height)
      return renderAt(
        Math.round(width * scale),
        Math.round(height * scale),
        () =>
          new Promise((resolve, reject) =>
            renderer.domElement.toBlob(
              (b) => (b ? resolve(b) : reject(Error('PNG export failed'))),
              'image/png'
            )
          )
      )
    },
    captureViews() {
      const state = getCameraState(),
        activeTransition = transition,
        out = {}
      silent = true
      scraps.forEach((scrap) => scrap.setVisible(false))
      try {
        renderAt(360, 150, () => {
          try {
            for (const name of ['composition', 'paper', 'tape', 'ink']) {
              setView(name)
              draw()
              out[name] = renderer.domElement.toDataURL('image/jpeg', 0.9)
            }
          } finally {
            setCameraState(state)
            transition = activeTransition
          }
        })
      } finally {
        silent = false
        scraps.forEach((scrap) => scrap.setVisible(true))
      }
      return out
    },
    async exportGLB() {
      const model = studio.clone(true)
      model.scale.setScalar(0.297 / W)
      model.updateMatrixWorld(true)
      const copies = []
      model.traverse((o) => {
        if (!o.isMesh) return
        o.material = o.material.clone()
        o.geometry = o.geometry.clone()
        if (o.material.normalMap) o.geometry.computeTangents()
        copies.push(o.geometry, o.material)
      })
      let data
      try {
        data = await new GLTFExporter().parseAsync(model, { binary: true, onlyVisible: true })
      } finally {
        copies.forEach((resource) => resource.dispose())
      }
      return new Blob([data], { type: 'model/gltf-binary' })
    },
    dispose() {
      disposed = true
      cancelAnimationFrame(frame)
      observer.disconnect()
      controls.dispose()
      studio.traverse((o) => {
        o.geometry?.dispose()
        o.material?.map?.dispose()
        o.material?.bumpMap?.dispose()
        o.material?.normalMap?.dispose()
        o.material?.dispose()
      })
      key.shadow.dispose()
      env.dispose()
      paperTools.dispose()
      tearTool.dispose()
      clearScraps()
      if (torn) intactGeometry.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    },
  }
}
