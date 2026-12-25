/**
 * 《合成大泰坦》HTML5 Canvas 深空科幻渲染器
 *
 * 负责绘制：
 * - 深空星空 + 微弱青色战术网格 + 边缘辉光
 * - 顶部瞄准激光辅助线、落点预测指示与冷却动画
 * - 红色虚线低结构警戒线 + 呼吸闪烁 + 2.5 秒越线倒计时进度条
 * - 发光圆形护盾舰船（离屏高清精灵缓存 + 泰坦圣辉脉冲 + 直立等级标签）
 * - 合成冲击波、粒子烟花、飘字、全屏金色闪光与震屏特效
 */
import { GAME_CONFIG, TITAN_TIER, getFactionShipConfig } from '../config/ships.js'
import { getActiveFactionId, getCachedShipSprite } from './shipSprites.js'

const STAR_COUNT = 54

export class GameRenderer {
  /**
   * @param {HTMLCanvasElement} canvas
   */
  constructor(canvas) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')
    this.dpr = 2
    this.stars = this._createStars()
    this._lastRenderMs = 0
    this._dilatedMs = 0
    this.resize()
  }

  _createStars() {
    const stars = []
    // 确定性伪随机分布，避免每局闪烁跳动
    let seed = 1337
    const rand = () => {
      seed = (seed * 16807) % 2147483647
      return (seed - 1) / 2147483646
    }
    for (let i = 0; i < STAR_COUNT; i++) {
      stars.push({
        x: rand() * GAME_CONFIG.WORLD_WIDTH,
        y: rand() * GAME_CONFIG.WORLD_HEIGHT,
        size: 0.7 + rand() * 1.5,
        phase: rand() * Math.PI * 2,
        speed: 0.0012 + rand() * 0.0022,
        tint: i % 5 === 0 ? '#7dd3fc' : i % 7 === 0 ? '#fde68a' : '#e2e8f0',
      })
    }
    return stars
  }

  /** 根据设备像素比调整画布内部分辨率，确保视网膜屏极其锐利 */
  resize() {
    const dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1))
    this.dpr = dpr
    const targetW = Math.round(GAME_CONFIG.WORLD_WIDTH * dpr)
    const targetH = Math.round(GAME_CONFIG.WORLD_HEIGHT * dpr)
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW
      this.canvas.height = targetH
    }
  }

  /** 将屏幕客户端坐标映射为物理世界 X 坐标 */
  clientXToWorldX(clientX) {
    const rect = this.canvas.getBoundingClientRect()
    if (!rect.width) return GAME_CONFIG.WORLD_WIDTH / 2
    return ((clientX - rect.left) / rect.width) * GAME_CONFIG.WORLD_WIDTH
  }

  /**
   * 渲染完整一帧画面
   * @param {import('./engine.js').TitanDropEngine} engine
   * @param {number} nowMs
   */
  render(engine, nowMs) {
    const ctx = this.ctx
    if (!ctx) return

    const W = GAME_CONFIG.WORLD_WIDTH
    const H = GAME_CONFIG.WORLD_HEIGHT
    const rawDelta = this._lastRenderMs ? Math.min(50, Math.max(0, nowMs - this._lastRenderMs)) : 16.67
    this._lastRenderMs = nowMs
    const timeScale = engine.matterEngine?.timing?.timeScale ?? 1
    // 星空闪烁与警戒线流动随 TiDi 同步放慢，10% 时肉眼明显感受到“时间凝固感”
    this._dilatedMs += rawDelta * timeScale

    ctx.save()
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)

    // 轻微震屏偏移
    if (engine.shakeIntensity > 0.1) {
      const sx = (Math.random() - 0.5) * engine.shakeIntensity
      const sy = (Math.random() - 0.5) * engine.shakeIntensity
      ctx.translate(sx, sy)
    }

    this._drawBackdrop(ctx, W, H, engine, this._dilatedMs)
    this._drawDangerLine(ctx, W, engine, this._dilatedMs)
    this._drawAimGuide(ctx, engine, nowMs)
    this._drawShips(ctx, engine, this._dilatedMs)
    this._drawEffects(ctx, W, H, engine)

    ctx.restore()
  }

  _drawBackdrop(ctx, W, H, engine, nowMs) {
    // 深蓝黑宇宙背景渐变
    const bg = ctx.createLinearGradient(0, 0, 0, H)
    bg.addColorStop(0, '#040915')
    bg.addColorStop(0.55, '#071126')
    bg.addColorStop(1, '#09162e')
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, W, H)

    // 柔和星云光晕
    const nebula = ctx.createRadialGradient(W * 0.72, H * 0.28, 12, W * 0.72, H * 0.28, W * 0.72)
    nebula.addColorStop(0, 'rgba(14, 116, 144, 0.16)')
    nebula.addColorStop(0.55, 'rgba(67, 56, 202, 0.08)')
    nebula.addColorStop(1, 'rgba(0, 0, 0, 0)')
    ctx.fillStyle = nebula
    ctx.fillRect(0, 0, W, H)

    // 微弱深空战术网格
    ctx.save()
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.055)'
    ctx.lineWidth = 1
    const grid = 35
    ctx.beginPath()
    for (let x = grid; x < W; x += grid) {
      ctx.moveTo(x + 0.5, 0)
      ctx.lineTo(x + 0.5, H)
    }
    for (let y = grid; y < H; y += grid) {
      ctx.moveTo(0, y + 0.5)
      ctx.lineTo(W, y + 0.5)
    }
    ctx.stroke()
    ctx.restore()

    // 闪烁星点
    for (const star of this.stars) {
      const alpha = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(nowMs * star.speed + star.phase))
      ctx.globalAlpha = alpha
      ctx.fillStyle = star.tint
      ctx.beginPath()
      ctx.arc(star.x, star.y, star.size, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalAlpha = 1

    // 顶部投放区淡青色舱道阴影
    const topZone = ctx.createLinearGradient(0, 0, 0, GAME_CONFIG.DANGER_LINE_Y)
    topZone.addColorStop(0, 'rgba(14, 165, 233, 0.09)')
    topZone.addColorStop(1, 'rgba(14, 165, 233, 0.01)')
    ctx.fillStyle = topZone
    ctx.fillRect(0, 0, W, GAME_CONFIG.DANGER_LINE_Y)

    // TiDi 生效时的渐进式边缘光晕（越接近 10% 越浓郁，强化时间膨胀临场感）
    if (engine.tidiActive) {
      const intensity = Math.max(0, Math.min(1, (100 - (engine.tidiPercent ?? 90)) / 90))
      const pulse = 0.5 + 0.5 * Math.sin(nowMs * 0.004)
      ctx.save()
      const tintRgb = engine.tidiPercent <= 20 ? '249, 115, 22' : engine.tidiPercent <= 50 ? '245, 158, 11' : '45, 212, 191'
      ctx.strokeStyle = `rgba(${tintRgb}, ${0.12 + intensity * 0.34 + pulse * 0.12})`
      ctx.lineWidth = 3 + intensity * 4
      ctx.strokeRect(3, 3, W - 6, H - 6)

      // 降至 20% / 10% 时叠加极轻的子弹时间四周暗角，肉眼直观感受到时间变缓
      if (engine.tidiPercent <= 20) {
        const slowVignette = ctx.createRadialGradient(W / 2, H / 2, W * 0.36, W / 2, H / 2, H * 0.68)
        slowVignette.addColorStop(0, 'rgba(0, 0, 0, 0)')
        slowVignette.addColorStop(1, `rgba(249, 115, 22, ${0.1 + pulse * 0.07})`)
        ctx.fillStyle = slowVignette
        ctx.fillRect(0, 0, W, H)
      }
      ctx.restore()
    }

    // 低结构警报时的红光呼吸边缘
    if (engine.dangerStatus !== 'safe') {
      const speed = engine.dangerStatus === 'breach' ? 0.014 : 0.007
      const pulse = 0.5 + 0.5 * Math.sin(nowMs * speed)
      const alpha = engine.dangerStatus === 'breach' ? 0.16 + pulse * 0.24 : 0.08 + pulse * 0.12

      const redGlow = ctx.createRadialGradient(W / 2, H / 2, W * 0.3, W / 2, H / 2, H * 0.7)
      redGlow.addColorStop(0, 'rgba(239, 68, 68, 0)')
      redGlow.addColorStop(1, `rgba(239, 68, 68, ${alpha})`)
      ctx.fillStyle = redGlow
      ctx.fillRect(0, 0, W, H)
    }
  }

  _drawDangerLine(ctx, W, engine, nowMs) {
    const y = GAME_CONFIG.DANGER_LINE_Y
    const isWarning = engine.dangerStatus === 'warning'
    const isBreach = engine.dangerStatus === 'breach'
    const pulse = 0.5 + 0.5 * Math.sin(nowMs * (isBreach ? 0.018 : 0.007))

    ctx.save()
    ctx.strokeStyle = isBreach
      ? `rgba(248, 113, 113, ${0.72 + pulse * 0.28})`
      : isWarning
        ? `rgba(251, 146, 60, ${0.55 + pulse * 0.35})`
        : 'rgba(239, 68, 68, 0.42)'
    ctx.lineWidth = isBreach ? 2.4 : 1.6
    ctx.setLineDash([8, 6])
    ctx.lineDashOffset = -(nowMs * 0.015)
    ctx.beginPath()
    ctx.moveTo(6, y)
    ctx.lineTo(W - 6, y)
    ctx.stroke()
    ctx.setLineDash([])

    // 右侧微标：LOW STRUCTURE
    ctx.font = '700 10px "JetBrains Mono", "Cascadia Mono", Consolas, monospace'
    ctx.textAlign = 'right'
    ctx.textBaseline = 'bottom'
    ctx.fillStyle = isBreach
      ? '#fca5a5'
      : isWarning
        ? '#fdba74'
        : 'rgba(248, 113, 113, 0.55)'
    ctx.fillText(
      isBreach ? '⚠ LOW STRUCTURE // 越线警告' : 'LOW STRUCTURE 警戒线',
      W - 10,
      y - 4
    )

    // 越线 2.5 秒实时倒计时条
    if (engine.dangerElapsedMs > 40) {
      const progress = Math.min(1, engine.dangerElapsedMs / GAME_CONFIG.GAME_OVER_DELAY_MS)
      const remainSec = Math.max(
        0,
        (GAME_CONFIG.GAME_OVER_DELAY_MS - engine.dangerElapsedMs) / 1000
      )
      const barW = 148
      const barH = 18
      const bx = (W - barW) / 2
      const by = y - barH - 6

      ctx.fillStyle = 'rgba(24, 6, 12, 0.88)'
      ctx.strokeStyle = '#ef4444'
      ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.roundRect(bx, by, barW, barH, 4)
      ctx.fill()
      ctx.stroke()

      ctx.fillStyle = 'rgba(239, 68, 68, 0.78)'
      ctx.beginPath()
      ctx.roundRect(bx + 2, by + 2, Math.max(0, (barW - 4) * progress), barH - 4, 2)
      ctx.fill()

      ctx.fillStyle = '#fff1f2'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = '700 11px "JetBrains Mono", Consolas, monospace'
      ctx.fillText(`船体临界 ${remainSec.toFixed(1)}s`, W / 2, by + barH / 2 + 0.5)
    }

    ctx.restore()
  }

  _drawAimGuide(ctx, engine, nowMs) {
    if (engine.isGameOver) return

    const ship = getFactionShipConfig(engine.currentTier, getActiveFactionId())
    const x = engine.clampXForTier(engine.aimX, engine.currentTier)
    const y = Math.max(GAME_CONFIG.SPAWN_Y, ship.radius + 6)
    const landingY = engine.computeDropPreviewY()

    // 垂直瞄准虚线激光（按住瞄准时更亮，桌面悬停时保持清晰引导）
    ctx.save()
    const beamAlpha = engine.isAiming ? 0.72 : 0.34
    const grad = ctx.createLinearGradient(x, y + ship.radius, x, landingY)
    grad.addColorStop(0, `rgba(56, 189, 248, ${beamAlpha})`)
    grad.addColorStop(0.85, `rgba(56, 189, 248, ${beamAlpha * 0.4})`)
    grad.addColorStop(1, 'rgba(250, 204, 21, 0.72)')

    ctx.strokeStyle = grad
    ctx.lineWidth = engine.isAiming ? 2 : 1.3
    ctx.setLineDash([5, 6])
    ctx.beginPath()
    ctx.moveTo(x, y + ship.radius)
    ctx.lineTo(x, landingY)
    ctx.stroke()
    ctx.setLineDash([])

    // 预测落点十字光环
    ctx.strokeStyle = `rgba(56, 189, 248, ${engine.isAiming ? 0.55 : 0.25})`
    ctx.lineWidth = 1.2
    ctx.beginPath()
    ctx.arc(x, landingY, Math.min(14, ship.radius * 0.45), 0, Math.PI * 2)
    ctx.stroke()

    // 顶部待投放舰船（冷却期内平滑缩放充能）
    const readyRatio =
      engine.cooldownRemainingMs > 0
        ? Math.max(0.25, 1 - engine.cooldownRemainingMs / GAME_CONFIG.DROP_COOLDOWN_MS)
        : 1
    const scale = 0.55 + 0.45 * readyRatio
    const { canvas: sprite, logicalSize } = getCachedShipSprite(engine.currentTier, this.dpr)

    ctx.globalAlpha = readyRatio < 1 ? 0.58 + 0.35 * readyRatio : 0.96
    ctx.translate(x, y)
    ctx.scale(scale, scale)
    ctx.drawImage(sprite, -logicalSize / 2, -logicalSize / 2, logicalSize, logicalSize)

    // 瞄准轨道微光括号
    const bracketR = ship.radius + 7 + Math.sin(nowMs * 0.008) * 1.5
    ctx.strokeStyle = engine.isAiming ? '#38bdf8' : 'rgba(56, 189, 248, 0.42)'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.arc(0, 0, bracketR, -0.35, 0.35)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(0, 0, bracketR, Math.PI - 0.35, Math.PI + 0.35)
    ctx.stroke()

    ctx.restore()
  }

  _drawShips(ctx, engine, nowMs) {
    const titanPulse = 0.5 + 0.5 * Math.sin(nowMs * 0.006)

    const factionId = getActiveFactionId()
    for (const body of engine.shipBodies.values()) {
      const tier = body.plugin.shipTier
      const ship = getFactionShipConfig(tier, factionId)
      const { x, y } = body.position
      const { canvas: sprite, logicalSize } = getCachedShipSprite(tier, this.dpr, factionId)

      // 合成弹入弹性动画（180ms）
      const age = engine.elapsedMs - (body.plugin.createdAtMs || 0)
      let popScale = 1
      if (body.plugin.isFromMerge && age < 180) {
        const t = age / 180
        popScale = t < 0.65 ? 0.66 + (t / 0.65) * 0.42 : 1.08 - ((t - 0.65) / 0.35) * 0.08
      }

      ctx.save()
      ctx.translate(x, y)

      // 泰坦专属动态圣辉外环
      if (tier === TITAN_TIER) {
        ctx.save()
        ctx.strokeStyle = `rgba(254, 240, 138, ${0.28 + 0.38 * titanPulse})`
        ctx.lineWidth = 3
        ctx.beginPath()
        ctx.arc(0, 0, ship.radius + 3 + titanPulse * 4.5, 0, Math.PI * 2)
        ctx.stroke()
        ctx.restore()
      }

      // 越线舰船红色锁定警告框
      if (engine.breachingBodyIds.has(body.id)) {
        const warnPulse = 0.5 + 0.5 * Math.sin(nowMs * 0.02)
        ctx.save()
        ctx.strokeStyle = `rgba(239, 68, 68, ${0.55 + warnPulse * 0.45})`
        ctx.lineWidth = 2.6
        ctx.setLineDash([6, 4])
        ctx.beginPath()
        ctx.arc(0, 0, ship.radius + 4, 0, Math.PI * 2)
        ctx.stroke()
        ctx.restore()
      }

      // 绘制旋转的护盾+飞船高清精灵
      ctx.save()
      ctx.scale(popScale, popScale)
      ctx.rotate(body.angle)
      ctx.drawImage(sprite, -logicalSize / 2, -logicalSize / 2, logicalSize, logicalSize)
      ctx.restore()

      // 保持直立的舰船微标签（方便玩家一眼区分中大型舰船）
      if (ship.radius >= 30) {
        const label = ship.radius >= 44 ? ship.hullShort : `L${ship.level}`
        const fontSize = Math.max(9, Math.min(13, Math.round(ship.radius * 0.19)))
        ctx.font = `700 ${fontSize}px "JetBrains Mono", "Cascadia Mono", Consolas, monospace`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        const tagY = ship.radius * 0.66
        const textW = ctx.measureText(label).width
        const boxW = textW + 10
        const boxH = fontSize + 5
        ctx.fillStyle = 'rgba(3, 9, 22, 0.78)'
        ctx.beginPath()
        ctx.roundRect(-boxW / 2, tagY - boxH / 2, boxW, boxH, boxH / 2)
        ctx.fill()
        ctx.strokeStyle = ship.shield.rim
        ctx.lineWidth = 0.9
        ctx.stroke()
        ctx.fillStyle = tier === TITAN_TIER ? '#fef08a' : '#f1f5f9'
        ctx.fillText(label, 0, tagY + 0.5)
      }

      ctx.restore()
    }
  }

  _drawEffects(ctx, W, H, engine) {
    // 1. 冲击波
    for (const s of engine.shockwaves) {
      const alpha = Math.max(0, 1 - s.life / s.maxLife)
      ctx.save()
      ctx.globalAlpha = alpha * 0.85
      ctx.strokeStyle = s.color
      ctx.lineWidth = Math.max(0.8, s.lineWidth * alpha)
      ctx.beginPath()
      ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()
    }

    // 2. 粒子与泰坦金色烟花
    for (const p of engine.particles) {
      ctx.save()
      ctx.globalAlpha = Math.max(0, p.alpha)
      ctx.fillStyle = p.color
      ctx.shadowColor = p.color
      ctx.shadowBlur = 8
      ctx.beginPath()
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }

    // 3. 合成飘字
    for (const ft of engine.floatingTexts) {
      const progress = ft.life / ft.maxLife
      const alpha = progress < 0.72 ? 1 : Math.max(0, 1 - (progress - 0.72) / 0.28)
      ctx.save()
      ctx.globalAlpha = alpha
      ctx.font = `800 ${Math.round(15 * ft.scale)}px "JetBrains Mono", Consolas, monospace`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.lineWidth = 3.5
      ctx.strokeStyle = 'rgba(2, 6, 23, 0.88)'
      ctx.strokeText(ft.text, ft.x, ft.y)
      ctx.fillStyle = ft.color
      ctx.fillText(ft.text, ft.x, ft.y)
      ctx.restore()
    }

    // 4. 泰坦诞生 / 末日超载横幅
    if (engine.bannerLifeMs > 0 && engine.bannerText) {
      const ratio = engine.bannerLifeMs / engine.bannerMaxMs
      const alpha = ratio > 0.85 ? (1 - ratio) / 0.15 : Math.min(1, ratio * 3.5)
      ctx.save()
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha))
      const boxH = 38
      const by = GAME_CONFIG.DANGER_LINE_Y + 26
      const grad = ctx.createLinearGradient(20, by, W - 20, by)
      grad.addColorStop(0, 'rgba(120, 53, 15, 0.05)')
      grad.addColorStop(0.2, 'rgba(120, 53, 15, 0.92)')
      grad.addColorStop(0.8, 'rgba(120, 53, 15, 0.92)')
      grad.addColorStop(1, 'rgba(120, 53, 15, 0.05)')
      ctx.fillStyle = grad
      ctx.fillRect(14, by, W - 28, boxH)

      ctx.strokeStyle = '#facc15'
      ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.moveTo(24, by)
      ctx.lineTo(W - 24, by)
      ctx.moveTo(24, by + boxH)
      ctx.lineTo(W - 24, by + boxH)
      ctx.stroke()

      ctx.font = '800 15px "Microsoft YaHei", system-ui, sans-serif'
      ctx.fillStyle = '#fef08a'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(engine.bannerText, W / 2, by + boxH / 2)
      ctx.restore()
    }

    // 5. 全屏金色闪光 / 爆蛋红闪
    if (engine.flashAlpha > 0.01) {
      ctx.save()
      ctx.globalAlpha = engine.flashAlpha
      ctx.fillStyle = engine.flashColor
      ctx.fillRect(0, 0, W, H)
      ctx.restore()
    }
  }
}
