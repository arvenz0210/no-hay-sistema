export const sheetWidth = 4.3
export const sheetHeight = 3.04

// Both the visible film and the adhesive boundary use this same wavy edge.
export function tapeY(x, v) {
  const ripple = 0.014 * Math.sin(3.3 * x + 0.7) + 0.009 * Math.sin(9.7 * x)
  return (
    0.86 +
    0.83 * v +
    ripple * Math.abs(2 * v - 1) ** 3 +
    0.007 * x +
    0.028 * Math.exp(-((x - 1.53) ** 2) / 0.07) * v
  )
}

// Leave one fine mesh row at the lip so interpolated faces also stay bonded.
export function tearLimitV(u) {
  return 0.5 + tapeY((u - 0.5) * sheetWidth, 0) / sheetHeight - 0.016
}

export function paperFreedom(u, v) {
  const t = Math.max(0, Math.min(1, (tearLimitV(u) - v) / 0.055))
  return t * t * (3 - 2 * t)
}
