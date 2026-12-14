import * as THREE from 'three'
import tonerScan from './materials/toner-scan.json'

export function randomSource(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

function canvas2d(width, height = width) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas.getContext('2d')
}

function texture(canvas, repeat = 1) {
  const map = new THREE.CanvasTexture(canvas)
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.repeat.set(repeat, repeat)
  map.anisotropy = 8
  return map
}

// Tileable value noise with separate scales for plaster, pulp and individual grains.
function noiseField(size, rand) {
  const data = Float32Array.from({ length: size * size }, rand)
  return (u, v) => {
    const x = u * size,
      y = v * size,
      i = Math.floor(x),
      j = Math.floor(y)
    let a = x - i,
      b = y - j
    a *= a * (3 - 2 * a)
    b *= b * (3 - 2 * b)
    const at = (dx, dy) => data[((i + dx) % size) + size * ((j + dy) % size)]
    return (1 - b) * ((1 - a) * at(0, 0) + a * at(1, 0)) + b * ((1 - a) * at(0, 1) + a * at(1, 1))
  }
}

export function surfaceMaps(wall) {
  const n = wall ? 1024 : 768,
    rand = randomSource(wall ? 385 : 701)
  const ctx = canvas2d(n),
    color = canvas2d(n)
  const height = ctx.createImageData(n, n),
    base = color.createImageData(n, n)
  const broad = noiseField(6, rand),
    medium = noiseField(48, rand),
    grit = noiseField(wall ? 225 : 310, rand)
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const u = x / n,
        v = y / n,
        t = 4 * (y * n + x)
      const a = broad(u, v) - 0.5,
        b = medium(u, v) - 0.5,
        c = grit(u, v) - 0.5,
        d = rand() - 0.5
      const h = 151 + a * 35 + b * 65 + c * 94 + d * 52
      const shade = 245 + a * 12 + b * 9 + c * 9 + d * 7
      height.data[t] = height.data[t + 1] = height.data[t + 2] = h
      base.data[t] = base.data[t + 1] = base.data[t + 2] = shade
      height.data[t + 3] = base.data[t + 3] = 255
    }
  ctx.putImageData(height, 0, 0)
  color.putImageData(base, 0, 0)
  if (wall) {
    for (let i = 0; i < 17000; i++) {
      const x = rand() * n,
        y = rand() * n,
        r = 0.3 + Math.pow(rand(), 3) * 2.1
      ctx.fillStyle = 'rgba(22,22,22,.56)'
      ctx.beginPath()
      ctx.ellipse(x, y, r, 0.6 * r, rand() * Math.PI, 0, Math.PI * 2)
      ctx.fill()
      color.fillStyle = 'rgba(44,40,34,.12)'
      color.beginPath()
      color.arc(x, y, r * 0.68, 0, Math.PI * 2)
      color.fill()
    }
  } else {
    for (let i = 0; i < 20000; i++) {
      const x = rand() * n,
        y = rand() * n
      ctx.strokeStyle = rand() > 0.5 ? 'rgba(255,255,255,.26)' : 'rgba(28,28,28,.2)'
      ctx.lineWidth = 0.4 + rand() * 0.5
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(x + rand() * 4 - 2, y + rand() * 3)
      ctx.stroke()
    }
  }
  const map = texture(color.canvas, wall ? 9 : 1)
  map.colorSpace = THREE.SRGBColorSpace
  const heights = ctx.getImageData(0, 0, n, n).data
  const normals = canvas2d(n),
    normalImage = normals.createImageData(n, n)
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const i = 4 * (y * n + x)
      const dx =
        (heights[4 * (y * n + ((x + n - 1) % n))] - heights[4 * (y * n + ((x + 1) % n))]) / 115
      const dy =
        (heights[4 * (((y + 1) % n) * n + x)] - heights[4 * (((y + n - 1) % n) * n + x)]) / 115
      const scale = 127.5 / Math.hypot(dx, dy, 1)
      normalImage.data[i] = 127.5 + dx * scale
      normalImage.data[i + 1] = 127.5 + dy * scale
      normalImage.data[i + 2] = 127.5 + scale
      normalImage.data[i + 3] = 255
    }
  normals.putImageData(normalImage, 0, 0)
  return { map, normalMap: texture(normals.canvas, wall ? 9 : 1) }
}

export function inkTexture(text, wear, misprint) {
  const w = 2048,
    h = 1448,
    ctx = canvas2d(2 * w, 2 * h),
    rand = randomSource(95)
  ctx.scale(2, 2)
  const lines = String(text).replace(/\r/g, '').split('\n')
  const fontSize = Math.min(278, 750 / Math.max(1, lines.length))
  ctx.font = fontSize + 'px Arial, Helvetica, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const maxWidth = Math.max(1, ...lines.map((line) => ctx.measureText(line).width))
  ctx.translate(w * 0.528, h * 0.454)
  ctx.scale(Math.min(1, (w * 0.87) / maxWidth), 1)
  const spacing = fontSize * 1.22
  lines.forEach((line, i) => {
    const y = (i - (lines.length - 1) / 2) * spacing
    if (misprint > 0) {
      ctx.fillStyle = 'rgba(255,255,255,.19)'
      ctx.fillText(line, misprint * 0.06, y + misprint * 0.015)
    }
    ctx.fillStyle = 'white'
    ctx.fillText(line, 0, y)
  })
  ctx.setTransform(2, 0, 0, 2, 0, 0)
  ctx.globalCompositeOperation = 'destination-out'
  for (let i = 0; i < wear * 750; i++) {
    const x = rand() * w,
      y = h * (0.15 + rand() * 0.7)
    ctx.fillStyle = 'rgba(0,0,0,' + (0.08 + rand() * 0.64) + ')'
    const r = 0.19 + rand() ** 2 * 0.8
    ctx.beginPath()
    ctx.ellipse(x, y, r * (1 + rand() * 0.7), r * 0.73, rand() * Math.PI, 0, Math.PI * 2)
    ctx.fill()
  }
  // Toner particles deposit in the shallow recesses of the pulp, leaving a granular optical density.
  const raster = ctx.getImageData(0, 0, 2 * w, 2 * h)
  for (let i = 0; i < raster.data.length; i += 4) {
    if (!raster.data[i + 3]) continue
    const grain = rand()
    raster.data[i + 3] *= 1 - (0.008 + 0.0019 * wear) * grain * grain
    if (grain > 0.987) raster.data[i + 3] *= 1 - 0.0035 * wear * rand()
  }
  ctx.putImageData(raster, 0, 0)
  const map = texture(ctx.canvas)
  map.colorSpace = THREE.SRGBColorSpace
  return map
}

export function studioEnvironment(renderer) {
  const ctx = canvas2d(1024, 512)
  const sky = ctx.createLinearGradient(0, 0, 0, 512)
  sky.addColorStop(0, '#c6c9c8')
  sky.addColorStop(0.42, '#a5a4a0')
  sky.addColorStop(0.6, '#484742')
  sky.addColorStop(1, '#92918b')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, 1024, 512)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(110, 30, 165, 220)
  ctx.fillRect(283, 30, 85, 220)
  ctx.fillStyle = '#363733'
  ctx.fillRect(605, 150, 80, 115)
  ctx.fillStyle = '#e9e5da'
  ctx.fillRect(810, 98, 62, 145)
  const env = new THREE.CanvasTexture(ctx.canvas)
  env.colorSpace = THREE.SRGBColorSpace
  env.mapping = THREE.EquirectangularReflectionMapping
  const gen = new THREE.PMREMGenerator(renderer),
    result = gen.fromEquirectangular(env)
  gen.dispose()
  env.dispose()
  return result
}

export function tapeMaps() {
  const w = 1856,
    h = 192,
    ctx = canvas2d(w, h),
    height = canvas2d(w, h),
    rand = randomSource(992)
  const patches = ctx.createImageData(w, h),
    broad = noiseField(8, rand),
    fine = noiseField(41, rand)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = x / w,
        v = y / h,
        i = 4 * (y * w + x)
      const contact =
        Math.sin(u * 31 + 1.82 * Math.sin(u * 9) + Math.sin(v * 4.8 + u * 8) * 0.81) +
        0.67 * Math.cos(16 * u - v * 5) +
        0.39 * (broad(u, v * 0.24) - 0.5) +
        0.15 * (fine(u, v * 0.24) - 0.5)
      const coverage =
        THREE.MathUtils.smoothstep(contact, 0.16, 0.24) *
        THREE.MathUtils.smoothstep(v, 0.12, 0.56)
      const val = 240 - coverage * (44 + 40 * broad(u, v * 0.24)) + (rand() - 0.5) * 5
      patches.data[i] = val - 2
      patches.data[i + 1] = val
      patches.data[i + 2] = val + 2
      patches.data[i + 3] = 255
    }
  ctx.putImageData(patches, 0, 0)
  height.fillStyle = '#808080'
  height.fillRect(0, 0, w, h)
  for (let i = 0; i < 160; i++) {
    const x = rand() * w,
      y = rand() * h,
      d = (rand() - 0.38) * 150,
      e = (rand() - 0.5) * 38
    height.strokeStyle = 'rgba(195,195,195,.20)'
    height.lineWidth = 0.6 + rand()
    height.beginPath()
    height.moveTo(x, y)
    height.quadraticCurveTo(x + d * 0.45, y + e * 0.33, x + d, y + e)
    height.stroke()
  }
  // Contact patches interrupt the shine where the adhesive has trapped small pockets of air.
  for (let i = 0; i < 740; i++) {
    const x = rand() * w,
      y = rand() * h,
      r = 0.45 + Math.pow(rand(), 3) * 3.4
    ctx.strokeStyle = 'rgba(255,255,255,.67)'
    ctx.lineWidth = 0.65
    ctx.beginPath()
    ctx.ellipse(x, y, r * 1.5, r, rand() * Math.PI, 0, Math.PI * 2)
    ctx.stroke()
    height.fillStyle = 'rgba(187,187,187,.31)'
    height.beginPath()
    height.ellipse(x, y, r * 1.5, r, 0, 0, Math.PI * 2)
    height.fill()
  }
  const map = texture(ctx.canvas)
  map.colorSpace = THREE.SRGBColorSpace
  return { map, bumpMap: texture(height.canvas) }
}

export function copierField() {
  const w = 2048,
    h = 1448
  const ctx = canvas2d(w, h),
    rand = randomSource(297)
  const pixels = ctx.createImageData(w, h)
  const { width, height, extent } = tonerScan
  const [left, top, right, bottom] = extent
  const scan = Uint8Array.from(atob(tonerScan.density), (value) => value.charCodeAt(0))
  const fiber = noiseField(165, rand)
  // The scanned mask carries the crease and cloudy deposit from the actual notice.
  // Add toner-scale variation at render resolution without repeating camera pixels.
  for (let y = Math.floor(top * h); y < h; y++) {
    const v = y / h
    const sy = THREE.MathUtils.clamp((v - top) / (bottom - top), 0, 1) * (height - 1)
    const iy = Math.min(height - 2, Math.floor(sy)),
      fy = sy - iy
    const roller = Math.sin(y * 0.87 + Math.sin(y * 0.12)) * 0.035 + (rand() - 0.5) * 0.065
    for (let x = Math.floor(left * w); x < w; x++) {
      const u = x / w
      const sx = THREE.MathUtils.clamp((u - left) / (right - left), 0, 1) * (width - 1)
      const ix = Math.min(width - 2, Math.floor(sx)),
        fx = sx - ix,
        row = iy * width + ix
      const a = THREE.MathUtils.lerp(scan[row], scan[row + 1], fx)
      const b = THREE.MathUtils.lerp(scan[row + width], scan[row + width + 1], fx)
      const deposit = THREE.MathUtils.lerp(a, b, fy) / 255
      const margin = THREE.MathUtils.clamp(Math.min(0.987 - u, 0.987 - v) * w, 0, 1)
      const grain = fiber(u, v) - 0.5,
        dust = rand()
      const pigment = 76 + grain * 24 + dust * 12
      const i = (y * w + x) * 4
      pixels.data[i] = pigment - 5
      pixels.data[i + 1] = pigment
      pixels.data[i + 2] = pigment + 8
      pixels.data[i + 3] =
        255 *
        margin *
        Math.min(1, deposit ** 0.88 * (1 + roller + grain * 0.16) * (dust < 0.025 ? 0.4 : 1))
    }
  }
  ctx.putImageData(pixels, 0, 0)
  const map = texture(ctx.canvas)
  map.colorSpace = THREE.SRGBColorSpace
  return map
}
