import { validateTears } from './tear-grid.js'

export const defaults = {
  tears: [],
  tearResistance: 43,
  paperX: 0,
  paperY: 0,
  paperRotation: 0,
  shadowSoftness: 48,
  paperColor: '#f2f0e9',
  paperGrain: 48,
  paperCurl: 36,
  paperCrease: 30,
  tapeGloss: 82,
  tapeWrinkle: 58,
  tapeOpacity: 30,
  wallColor: '#d0d0c8',
  wallPores: 54,
  wallRoughness: 58,
  inkColor: '#232422',
  inkHaze: 52,
  inkDensity: 94,
  inkWear: 16,
  inkMisprint: 8,
  text: 'NO HAY\nSISTEMA',
  lightAngle: 135,
  lightStrength: 65,
  lightWarmth: 35,
  layers: { paper: true, tape: true, ink: true, wall: true },
}

export const materials = {
  paper: {
    name: 'Paper',
    title: 'Paper properties',
    color: 'paperColor',
    colorLabel: 'Paper tone',
    controls: [
      ['paperGrain', 'Fiber grain'],
      ['paperCurl', 'Edge curl'],
      ['paperCrease', 'Creasing'],
    ],
  },
  tape: {
    name: 'Tape',
    title: 'Tape properties',
    controls: [
      ['tapeGloss', 'Gloss'],
      ['tapeWrinkle', 'Wrinkling'],
      ['tapeOpacity', 'Opacity'],
    ],
  },
  ink: {
    name: 'Ink',
    title: 'Ink properties',
    color: 'inkColor',
    colorLabel: 'Ink color',
    controls: [
      ['inkDensity', 'Ink density'],
      ['inkHaze', 'Bottom-right toner'],
      ['inkWear', 'Toner dropout'],
      ['inkMisprint', 'Misregistration'],
    ],
  },
  wall: {
    name: 'Wall',
    title: 'Wall properties',
    color: 'wallColor',
    colorLabel: 'Paint color',
    controls: [
      ['wallPores', 'Porosity'],
      ['wallRoughness', 'Paint roughness'],
    ],
  },
}

export const views = [
  { id: 'composition', name: 'Composition' },
  { id: 'paper', name: 'Paper edge' },
  { id: 'tape', name: 'Tape detail' },
  { id: 'ink', name: 'Ink detail' },
]

export const lights = {
  daylight: { name: 'Window light', lightAngle: 135, lightStrength: 65, lightWarmth: 35 },
  raking: { name: 'Raking light', lightAngle: 32, lightStrength: 78, lightWarmth: 12 },
  tungsten: { name: 'Warm interior', lightAngle: 207, lightStrength: 48, lightWarmth: 94 },
}

export const limits = {
  paperX: [-200, 200],
  paperY: [-150, 150],
  paperRotation: [-180, 180],
  lightAngle: [0, 360],
}
export function clampSetting(key, value) {
  const [min, max] = limits[key] || [0, 100]
  return Math.round(Math.max(min, Math.min(max, value)))
}

export function validateSettings(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new Error('Missing scene settings')
  const result = structuredClone(defaults)
  for (const [key, value] of Object.entries(result)) {
    if (!(key in input)) continue
    const next = input[key]
    if (key === 'tears') {
      result.tears = validateTears(next)
    } else if (key === 'layers') {
      for (const layer of Object.keys(value)) {
        if (typeof next?.[layer] === 'boolean') result.layers[layer] = next[layer]
      }
    } else if (typeof value === 'number' && Number.isFinite(next)) {
      result[key] = clampSetting(key, next)
    } else if (key === 'text' && typeof next === 'string') {
      result.text = next.slice(0, 240)
    } else if (key.endsWith('Color') && typeof next === 'string' && /^#[a-f\d]{6}$/i.test(next)) {
      result[key] = next.toLowerCase()
    }
  }
  return result
}

export function validateCamera(camera) {
  const valid = (v) =>
    Array.isArray(v) && v.length === 3 && v.every((x) => Number.isFinite(x) && Math.abs(x) < 1000)
  if (valid(camera?.position) && valid(camera?.target)) return camera
  return null
}
