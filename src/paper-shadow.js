export function projectShadow(ctx, outlines, angle, samples, slope, spread, weight) {
  ctx.fillStyle = 'rgba(0,0,0,' + weight / samples + ')'
  for (let i = 0; i < samples; i++) {
    const r = spread * Math.sqrt((i + 0.5) / samples)
    const theta = i * 2.39996323
    const dx = slope * Math.cos(angle) + r * Math.cos(theta)
    const dy = slope * Math.sin(angle) + r * Math.sin(theta)
    ctx.beginPath()
    for (const loop of outlines) {
      loop.forEach(([x, y, z], j) => {
        if (j === 0) ctx.moveTo(x - z * dx, y - z * dy)
        else ctx.lineTo(x - z * dx, y - z * dy)
      })
      ctx.closePath()
    }
    ctx.fill('evenodd')
  }
}
