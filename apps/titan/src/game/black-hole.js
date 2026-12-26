/** 引力振荡器的短时吸积盘。仅使用动画时间，避免影响引擎的随机投放序列。 */
export function drawBlackHole(ctx, effect) {
  if (!effect) return
  const { x, y } = effect
  // 将实际播放进度映射到原始动画时间轴，保持各阶段的相对时长。
  const maxLife = 1650
  const life = effect.life / effect.maxLife * maxLife
  const tau = Math.PI * 2
  const open = 1 - Math.pow(1 - Math.min(1, life / 260), 3)
  const close = Math.max(0, (life - maxLife + 360) / 360)
  const scale = 2 * (0.18 + 0.82 * open) * (1 - close ** 3)
  const opacity = Math.min(1, (life + 25) / 100, (maxLife - life) / 150)
  const phase = life / 330 + 1.6 * close ** 2
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(-0.28 + 0.05 * Math.sin(phase))
  ctx.scale(scale, scale)
  ctx.globalAlpha = opacity

  const halo = ctx.createRadialGradient(0, 0, 34, 0, 0, 148)
  halo.addColorStop(0, '#e1ffff')
  halo.addColorStop(0.06, '#46f4db')
  halo.addColorStop(0.2, '#058998ac')
  halo.addColorStop(0.5, '#06193680')
  halo.addColorStop(1, '#04172b00')
  ctx.fillStyle = halo
  ctx.fillRect(-148, -148, 296, 296)

  // 光迹向内收紧，越靠近视界转速越快。
  ctx.lineCap = 'round'
  ctx.globalCompositeOperation = 'lighter'
  for (let i = 0; i < 52; i++) {
    const u = (i * 0.618034 + life / 1050) % 1
    const radius = 42 + 150 * (1 - u) ** 2
    const angle = i * 2.4 + phase + u ** 3 * 4
    ctx.globalAlpha = opacity * Math.sin(Math.PI * u) * 0.72
    ctx.strokeStyle = i % 3 ? '#67e8f9' : '#a7f3d0'
    ctx.lineWidth = 0.6 + (i % 4) * 0.35
    ctx.beginPath()
    ctx.arc(0, 0, radius, angle - 0.045 - u * 0.21, angle)
    ctx.stroke()
  }

  // 远侧弧线绕过黑色核心，近侧盘面覆盖视界下缘。
  for (const front of [false, true]) {
    if (front) {
      ctx.globalAlpha = opacity
      ctx.globalCompositeOperation = 'source-over'
      ctx.fillStyle = '#01030a'
      ctx.strokeStyle = '#e0fffa'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(0, 0, 36, 0, tau)
      ctx.fill()
      ctx.stroke()
      ctx.globalCompositeOperation = 'lighter'
    }
    for (let i = 0; i < 24; i++) {
      const r = 51 + i * 3.8
      ctx.globalAlpha = opacity * (1 - i / 25) * 0.72
      ctx.strokeStyle = i < 6 ? '#a7fff1' : i % 2 ? '#119ac9' : '#28d4ac'
      ctx.lineWidth = i % 3 ? 1.4 : 3
      ctx.beginPath()
      const start = front ? 0 : Math.PI
      ctx.ellipse(0, 0, r, r * (front ? 0.23 : 0.78), 0, start, start + Math.PI)
      ctx.stroke()
      const hot = (phase * 65 / r + i * 0.49) % Math.PI
      ctx.beginPath()
      ctx.ellipse(0, 0, r, r * (front ? 0.23 : 0.78), 0, start + hot, start + Math.min(Math.PI, hot + 0.38))
      ctx.strokeStyle = '#e5ffff'
      ctx.stroke()
    }
  }
  ctx.restore()
}

/** 沿螺旋进出视界。用较短的旋转半径，避免贴边舰船绕出画布。 */
export function vortexPose(hole, position, angle, index, entering) {
  const phase = hole.life / hole.maxLife
  const delay = (index * 0.618034 % 1) * 0.09
  const t = Math.max(0, Math.min(1, entering
    ? (phase - delay) / 0.37
    : (phase - 0.52 - delay) / 0.36))
  const ease = t * t * (3 - 2 * t)
  const distance = entering ? 1 - ease : ease
  if (distance >= 1) return { x: position.x, y: position.y, angle, scale: 1 }
  const dx = position.x - hole.x
  const dy = position.y - hole.y
  const spin = (entering ? 1 : -1) * (1 - distance) ** 2 * 4.4
  const cos = Math.cos(spin)
  const sin = Math.sin(spin)
  return {
    x: hole.x + distance * (dx*cos - dy*sin),
    y: hole.y + distance * (dy*cos + dx*sin),
    angle: angle + spin,
    scale: Math.sqrt(distance),
  }
}
