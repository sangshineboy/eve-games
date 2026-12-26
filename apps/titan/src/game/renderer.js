import { drawBlackHole, vortexPose } from './black-hole.js'
import { drawCynoStrike } from './cyno-dread.js'
import { drawTitanFusion } from './titan-fusion.js'
import { drawSingleDoomsday } from './single-doomsday.js'
import { drawCarrier } from './carrier-renderer.js'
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
import {
  BOSON_WEAPON_CONFIG,
  CAPITAL_MIN_TIER,
  GAME_CONFIG,
  TITAN_TIER,
  getFactionLanceConfig,
  getFactionReaperConfig,
  getFactionShipConfig,
} from '../config/ships.js'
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

  /** 将屏幕客户端坐标映射为物理世界 (x, y) 坐标（供泰坦长枪 360° 瞄准） */
  clientToWorld(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect()
    if (!rect.width || !rect.height) {
      return { x: GAME_CONFIG.WORLD_WIDTH / 2, y: GAME_CONFIG.WORLD_HEIGHT / 2 }
    }
    return {
      x: ((clientX - rect.left) / rect.width) * GAME_CONFIG.WORLD_WIDTH,
      y: ((clientY - rect.top) / rect.height) * GAME_CONFIG.WORLD_HEIGHT,
    }
  }

  /**
   * 渲染完整一帧画面
   * @param {import('./engine.js').TitanDropEngine} engine
   * @param {number} nowMs
   * @param {{ cleanSnapshot?: boolean }} [options]
   */
  render(engine, nowMs, options = {}) {
    const ctx = this.ctx
    if (!ctx) return
    const cleanSnapshot = Boolean(options.cleanSnapshot)

    const W = GAME_CONFIG.WORLD_WIDTH
    const H = GAME_CONFIG.WORLD_HEIGHT
    const rawDelta = this._lastRenderMs ? Math.min(50, Math.max(0, nowMs - this._lastRenderMs)) : 16.67
    this._lastRenderMs = nowMs
    const timeScale = engine.matterEngine?.timing?.timeScale ?? 1
    // 星空闪烁与警戒线流动随 TiDi 同步放慢，10% 时肉眼明显感受到“时间凝固感”
    this._dilatedMs += rawDelta * timeScale

    ctx.save()
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)

    // 轻微震屏偏移（战损海报截帧时保持严格居中不偏移）
    if (!cleanSnapshot && engine.shakeIntensity > 0.1) {
      const sx = (Math.random() - 0.5) * engine.shakeIntensity
      const sy = (Math.random() - 0.5) * engine.shakeIntensity
      ctx.translate(sx, sy)
    }

    this._drawBackdrop(ctx, W, H, engine, this._dilatedMs)
    this._drawDangerLine(ctx, W, engine, this._dilatedMs)
    if (!cleanSnapshot) {
      this._drawTitanGravityTether(ctx, engine, nowMs)
    }
    if (!cleanSnapshot) {
      if (engine.isLanceAiming) {
        this._drawLanceAimCorridor(ctx, engine, nowMs)
      } else if (!engine.carrierAim) {
        this._drawAimGuide(ctx, engine, nowMs)
      }
    }
    this._drawShips(ctx, engine, this._dilatedMs)
    if (!cleanSnapshot && engine.isLanceAiming) {
      this._drawLanceOriginBadges(ctx, engine, nowMs)
    }
    if (engine.activeLance) {
      this._drawActiveLance(ctx, engine, nowMs)
    }
    drawSingleDoomsday(ctx, engine, getActiveFactionId(), nowMs)
    this._drawEffects(ctx, W, H, engine, cleanSnapshot)
    drawCarrier(ctx, engine, nowMs)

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
    const isShakeGrace = (engine.shakeGraceMs || 0) > 0
    const isWarning = !isShakeGrace && engine.dangerStatus === 'warning'
    const isBreach = !isShakeGrace && engine.dangerStatus === 'breach'
    const pulse = 0.5 + 0.5 * Math.sin(nowMs * (isBreach ? 0.018 : 0.007))

    ctx.save()

    // 引力震荡豁免期：绘制顶部能量封顶护盾条，防止满屏弹射的舰船飞出画面
    if (isShakeGrace) {
      const shieldGrad = ctx.createLinearGradient(0, 0, W, 0)
      shieldGrad.addColorStop(0, 'rgba(52, 211, 153, 0.12)')
      shieldGrad.addColorStop(0.5, `rgba(52, 211, 153, ${0.55 + pulse * 0.3})`)
      shieldGrad.addColorStop(1, 'rgba(56, 189, 248, 0.12)')
      ctx.fillStyle = shieldGrad
      ctx.fillRect(6, 2, W - 12, 4)
    }

    ctx.strokeStyle = isShakeGrace
      ? `rgba(52, 211, 153, ${0.48 + pulse * 0.25})`
      : isBreach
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

    // 右侧微标：LOW STRUCTURE / 引力震荡豁免
    ctx.font = '700 10px "JetBrains Mono", "Cascadia Mono", Consolas, monospace'
    ctx.textAlign = 'right'
    ctx.textBaseline = 'bottom'
    ctx.fillStyle = isShakeGrace
      ? '#6ee7b7'
      : isBreach
        ? '#fca5a5'
        : isWarning
          ? '#fdba74'
          : 'rgba(248, 113, 113, 0.55)'
    ctx.fillText(
      isShakeGrace
        ? `🛡 引力震荡中 · 警报豁免 ${(engine.shakeGraceMs / 1000).toFixed(1)}s`
        : isBreach
          ? '⚠ LOW STRUCTURE // 越线警告'
          : 'LOW STRUCTURE 警戒线',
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
    const r =
      typeof engine.getEffectiveRadius === 'function'
        ? engine.getEffectiveRadius(engine.currentTier)
        : ship.radius
    const sizeScale = r / ship.radius
    const x = engine.clampXForTier(engine.aimX, engine.currentTier)
    const y = Math.max(GAME_CONFIG.SPAWN_Y, r + 6)
    const landingY = engine.computeDropPreviewY()

    // 垂直瞄准虚线激光（按住瞄准时更亮，桌面悬停时保持清晰引导）
    ctx.save()
    const beamAlpha = engine.isAiming ? 0.72 : 0.34
    const grad = ctx.createLinearGradient(x, y + r, x, landingY)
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
    ctx.scale(scale * sizeScale, scale * sizeScale)
    ctx.drawImage(sprite, -logicalSize / 2, -logicalSize / 2, logicalSize, logicalSize)
    ctx.scale(1 / sizeScale, 1 / sizeScale)

    // 瞄准轨道微光括号
    const bracketR = r + 7 + Math.sin(nowMs * 0.008) * 1.5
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
    const hole = engine.blackHole?.hidden ? null : engine.blackHole
    if (hole && hole.life < hole.maxLife * 0.52) {
      for (const ship of hole.arrivals) {
        const pose = vortexPose(hole, ship.position, ship.angle, ship.id, true)
        if (!pose.scale) continue
        const { canvas, logicalSize } = getCachedShipSprite(ship.tier, this.dpr, factionId)
        ctx.save()
        ctx.translate(pose.x, pose.y)
        ctx.rotate(pose.angle)
        const size = logicalSize * pose.scale
        ctx.drawImage(canvas, -size/2, -size/2, size, size)
        ctx.restore()
      }
    }
    for (const body of engine.shipBodies.values()) {
      const tier = body.plugin.shipTier
      const ship = getFactionShipConfig(tier, factionId)
      const pose =
        hole &&
        tier < CAPITAL_MIN_TIER &&
        !hole.newDrops.has(body.id) &&
        vortexPose(hole, body.position, body.angle, body.id, false)
      if (pose && !pose.scale) continue
      const { x, y } = pose || body.position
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
      if (pose) ctx.scale(pose.scale, pose.scale)

      // 泰坦专属动态圣辉外环
      const r = body.circleRadius || ship.radius
      const sizeScale = r / ship.radius
      if (tier === TITAN_TIER) {
        ctx.save()
        ctx.strokeStyle = `rgba(254, 240, 138, ${0.28 + 0.38 * titanPulse})`
        ctx.lineWidth = 3
        ctx.beginPath()
        ctx.arc(0, 0, r + 3 + titanPulse * 4.5, 0, Math.PI * 2)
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
        ctx.arc(0, 0, r + 4, 0, Math.PI * 2)
        ctx.stroke()
        ctx.restore()
      }

      // 绘制旋转的护盾+飞船高清精灵（按当前产能视角比例缩放，与物理圆 1:1 吻合）
      ctx.save()
      ctx.scale(popScale * sizeScale, popScale * sizeScale)
      ctx.rotate(pose?.angle ?? body.angle)
      ctx.drawImage(sprite, -logicalSize / 2, -logicalSize / 2, logicalSize, logicalSize)
      ctx.restore()

      // 保持直立的舰船微标签（方便玩家一眼区分中大型舰船）
      if (r >= 24) {
        const label = r >= 34 ? ship.hullShort : `L${ship.level}`
        const fontSize = Math.max(9, Math.min(13, Math.round(r * 0.21)))
        ctx.font = `700 ${fontSize}px "JetBrains Mono", "Cascadia Mono", Consolas, monospace`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        const tagY = r * 0.66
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

      // 受损舰船专属护盾/结构血条（满血隐藏保持画面清爽，受损即显示剩余血量）
      const hp = typeof body.plugin.hp === 'number' ? body.plugin.hp : ship.maxHp
      const maxHp = body.plugin.maxHp || ship.maxHp || 100
      if (hp < maxHp && hp > 0) {
        const ratio = Math.max(0, Math.min(1, hp / maxHp))
        const barW = Math.min(60, Math.max(24, Math.round(r * 1.12)))
        const barH = r >= 46 ? 6 : 4.5
        const barY = -r * 0.68
        const fillColor =
          ratio > 0.55 ? '#34d399' : ratio > 0.28 ? '#f59e0b' : '#f43f5e'

        ctx.fillStyle = 'rgba(2, 6, 23, 0.86)'
        ctx.beginPath()
        ctx.roundRect(-barW / 2 - 1, barY - barH / 2 - 1, barW + 2, barH + 2, 3)
        ctx.fill()

        ctx.fillStyle = fillColor
        ctx.beginPath()
        ctx.roundRect(-barW / 2, barY - barH / 2, Math.max(2, barW * ratio), barH, 2)
        ctx.fill()

        ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)'
        ctx.lineWidth = 0.7
        ctx.strokeRect(-barW / 2 - 0.5, barY - barH / 2 - 0.5, barW + 1, barH + 1)
      }

      ctx.restore()
    }
  }

  /** 绘制泰坦末日武器 360° 预瞄引导区（长枪：双平行通道；玻色：冰蓝三射线扇形锥区） */
  _drawLanceAimCorridor(ctx, engine, nowMs) {
    const origin = engine.findLanceOriginTitan()
    if (!origin) return

    const ox = origin.position.x
    const oy = origin.position.y
    const angle = engine.lanceAimAngle
    const isBoson = engine.lanceAimWeapon === 'boson'
    const isReaper = engine.lanceAimWeapon === 'reaper'
    const cfg = isBoson
      ? BOSON_WEAPON_CONFIG
      : isReaper
        ? getFactionReaperConfig(getActiveFactionId())
        : getFactionLanceConfig(getActiveFactionId())
    const pulse = 0.5 + 0.5 * Math.sin(nowMs * 0.009)

    ctx.save()
    ctx.translate(ox, oy)
    ctx.rotate(angle)

    if (isBoson || isReaper) {
      const range = isBoson ? GAME_CONFIG.BOSON_RANGE : 620
      const halfA = isBoson ? GAME_CONFIG.BOSON_HALF_ANGLE : GAME_CONFIG.REAPER_HALF_ANGLE

      const coneGrad = ctx.createRadialGradient(0, 0, 18, 0, 0, range)
      coneGrad.addColorStop(0, cfg.guideFill)
      coneGrad.addColorStop(0.75, cfg.guideFill)
      coneGrad.addColorStop(1, 'rgba(0, 0, 0, 0)')
      ctx.fillStyle = coneGrad
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.arc(0, 0, range, -halfA, halfA)
      ctx.closePath()
      ctx.fill()

      ctx.strokeStyle = isReaper ? cfg.primary : cfg.guide
      ctx.globalAlpha = 0.7 + pulse * 0.24
      ctx.lineWidth = 1.6
      for (const a of isBoson ? [-halfA, 0, halfA] : [-halfA, halfA]) {
        ctx.beginPath()
        ctx.moveTo(0, 0)
        ctx.lineTo(Math.cos(a) * range, Math.sin(a) * range)
        ctx.stroke()
      }

      // 扫射末日预瞄时展示一条动态往复横扫预览光束，一眼看清扫射轨迹
      if (isReaper) {
        const previewA = -halfA + ((nowMs * 0.0014) % 1) * (halfA * 2)
        ctx.strokeStyle = cfg.core
        ctx.globalAlpha = 0.85
        ctx.lineWidth = 2
        ctx.setLineDash([8, 5])
        ctx.beginPath()
        ctx.moveTo(0, 0)
        ctx.lineTo(Math.cos(previewA) * range, Math.sin(previewA) * range)
        ctx.stroke()
        ctx.setLineDash([])
      }

      ctx.setLineDash([7, 5])
      ctx.beginPath()
      ctx.arc(0, 0, range, -halfA, halfA)
      ctx.stroke()
      ctx.setLineDash([])
    } else {
      const halfW = GAME_CONFIG.LANCE_HALF_WIDTH
      const beamLen = 780

      const fillGrad = ctx.createLinearGradient(0, 0, beamLen, 0)
      fillGrad.addColorStop(0, cfg.guideFill)
      fillGrad.addColorStop(0.75, cfg.guideFill)
      fillGrad.addColorStop(1, 'rgba(0, 0, 0, 0)')
      ctx.fillStyle = fillGrad
      ctx.fillRect(0, -halfW, beamLen, halfW * 2)

      ctx.strokeStyle = cfg.guide
      ctx.globalAlpha = 0.72 + pulse * 0.24
      ctx.lineWidth = 1.6
      ctx.beginPath()
      ctx.moveTo(0, -halfW)
      ctx.lineTo(beamLen, -halfW)
      ctx.moveTo(0, halfW)
      ctx.lineTo(beamLen, halfW)
      ctx.stroke()

      ctx.strokeStyle = cfg.primary
      ctx.globalAlpha = 0.55 + pulse * 0.3
      ctx.lineWidth = 1.2
      ctx.setLineDash([8, 6])
      ctx.lineDashOffset = -(nowMs * 0.05)
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(beamLen, 0)
      ctx.stroke()
      ctx.setLineDash([])
    }

    // 发射泰坦圆心锁定光环
    ctx.globalAlpha = 0.85
    ctx.strokeStyle = cfg.primary
    ctx.lineWidth = 2.4
    ctx.beginPath()
    ctx.arc(0, 0, 26 + pulse * 6, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()

    // 高亮标出命中区内的目标（克制目标用高饱和警示环，低伤目标用淡青色环）
    for (const body of engine.shipBodies.values()) {
      if (!engine.isBodyInDoomsdayArea(body, origin.id, ox, oy, angle, engine.lanceAimWeapon)) {
        continue
      }
      const isCapital = body.plugin.shipTier >= CAPITAL_MIN_TIER
      const isSmall = body.plugin.shipTier <= 3
      const isEffective = isBoson ? isCapital : isReaper ? isSmall : !isCapital
      const r = body.circleRadius || 18
      ctx.save()
      ctx.strokeStyle = isEffective ? (isBoson ? '#f43f5e' : cfg.primary) : 'rgba(148, 163, 184, 0.7)'
      ctx.globalAlpha = isEffective ? 0.72 + pulse * 0.28 : 0.45 + pulse * 0.2
      ctx.lineWidth = isEffective ? 2.4 : 1.4
      ctx.setLineDash([5, 3])
      ctx.beginPath()
      ctx.arc(body.position.x, body.position.y, r + 5, 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()
    }
  }

  /** 场上存在 ≥2 艘泰坦时，绘制微妙的双星引力牵引弦（振荡潮汐期自动强化为青绿潮汐流光） */
  _drawTitanGravityTether(ctx, engine, nowMs) {
    const titans = typeof engine.getTitansOnBoard === 'function' ? engine.getTitansOnBoard() : []
    if (titans.length < 2) return
    const tidalBoost = engine.shakeGraceMs > 0 && Boolean(engine.blackHole)
    const pulse = 0.5 + 0.5 * Math.sin(nowMs * (tidalBoost ? 0.015 : 0.005))

    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    for (let i = 0; i < titans.length; i++) {
      for (let j = i + 1; j < titans.length; j++) {
        const a = titans[i].position
        const b = titans[j].position
        const grad = ctx.createLinearGradient(a.x, a.y, b.x, b.y)
        if (tidalBoost) {
          grad.addColorStop(0, 'rgba(52, 211, 153, 0.72)')
          grad.addColorStop(0.5, 'rgba(167, 243, 208, 0.95)')
          grad.addColorStop(1, 'rgba(52, 211, 153, 0.72)')
        } else {
          grad.addColorStop(0, 'rgba(250, 204, 21, 0.14)')
          grad.addColorStop(0.5, 'rgba(253, 224, 71, 0.34)')
          grad.addColorStop(1, 'rgba(250, 204, 21, 0.14)')
        }
        ctx.strokeStyle = grad
        ctx.lineWidth = tidalBoost ? 3.2 + pulse * 1.4 : 1.5 + pulse * 0.6
        ctx.setLineDash(tidalBoost ? [12, 6] : [6, 8])
        ctx.lineDashOffset = -(nowMs * (tidalBoost ? 0.08 : 0.025))
        ctx.beginPath()
        ctx.moveTo(a.x, a.y)
        ctx.lineTo(b.x, b.y)
        ctx.stroke()
      }
    }
    ctx.setLineDash([])
    ctx.restore()
  }

  /** 在舰船图层之上绘制多泰坦的「发射位 / 点此切换」徽章，避免被泰坦本体遮挡 */
  _drawLanceOriginBadges(ctx, engine, nowMs) {
    const titansOnBoard = typeof engine.getTitansOnBoard === 'function' ? engine.getTitansOnBoard() : []
    if (titansOnBoard.length < 2) return
    const origin = engine.findLanceOriginTitan()
    if (!origin) return

    const isBoson = engine.lanceAimWeapon === 'boson'
    const isReaper = engine.lanceAimWeapon === 'reaper'
    const cfg = isBoson
      ? BOSON_WEAPON_CONFIG
      : isReaper
        ? getFactionReaperConfig(getActiveFactionId())
        : getFactionLanceConfig(getActiveFactionId())
    const pulse = 0.5 + 0.5 * Math.sin(nowMs * 0.009)

    for (const titan of titansOnBoard) {
      const tx = titan.position.x
      const ty = titan.position.y
      const tr = titan.circleRadius || 56
      const badgeY = ty - tr * 0.44
      const isCurrent = titan.id === origin.id

      ctx.save()
      if (isCurrent) {
        ctx.strokeStyle = cfg.primary
        ctx.globalAlpha = 0.9
        ctx.lineWidth = 2.6
        ctx.beginPath()
        ctx.arc(tx, ty, tr + 5, 0, Math.PI * 2)
        ctx.stroke()

        ctx.fillStyle = 'rgba(7, 13, 28, 0.9)'
        ctx.strokeStyle = cfg.primary
        ctx.lineWidth = 1.5
        ctx.beginPath()
        ctx.roundRect(tx - 30, badgeY - 11, 60, 22, 11)
        ctx.fill()
        ctx.stroke()
        ctx.fillStyle = '#ffffff'
        ctx.font = 'bold 11px "Orbitron", "PingFang SC", sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText('发射位', tx, badgeY)
      } else {
        ctx.strokeStyle = '#67e8f9'
        ctx.globalAlpha = 0.68 + pulse * 0.3
        ctx.lineWidth = 2.4
        ctx.setLineDash([7, 5])
        ctx.beginPath()
        ctx.arc(tx, ty, tr + 6, 0, Math.PI * 2)
        ctx.stroke()
        ctx.setLineDash([])

        ctx.fillStyle = 'rgba(6, 24, 42, 0.92)'
        ctx.strokeStyle = '#67e8f9'
        ctx.lineWidth = 1.5
        ctx.beginPath()
        ctx.roundRect(tx - 38, badgeY - 11, 76, 22, 11)
        ctx.fill()
        ctx.stroke()
        ctx.fillStyle = '#a5f3fc'
        ctx.font = 'bold 11px "PingFang SC", sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText('点此切换', tx, badgeY)
      }
      ctx.restore()
    }
  }

  /**
   * 绘制 EVE 泰坦末日武器实景特效：
   * - 'lance'：参考《电磁长枪》视频三阶段（平行引导内吸 → 奇点爆发 → 炽白+阵营色湍流等离子长枪）
   * - 'boson'：参考《泰坦波色欣赏》视频三阶段（三道冰蓝引导射线+引力透镜 → 锥形弧形玻色冲击波前连射+时空丝状流光）
   */
  _drawActiveLance(ctx, engine, nowMs) {
    const lance = engine.activeLance
    if (!lance) return
    if (lance.weaponType === 'boson') {
      this._drawActiveBoson(ctx, lance, nowMs)
      return
    }
    if (lance.weaponType === 'reaper') {
      this._drawActiveReaper(ctx, lance, nowMs)
      return
    }

    const cfg = getFactionLanceConfig(lance.factionId)
    const ox = lance.x
    const oy = lance.y
    const halfW = GAME_CONFIG.LANCE_HALF_WIDTH
    const beamLen = 780
    const chargeMs = GAME_CONFIG.LANCE_CHARGE_MS
    const fireMs = GAME_CONFIG.LANCE_FIRE_MS
    const fadeMs = GAME_CONFIG.LANCE_FADE_MS

    ctx.save()
    ctx.translate(ox, oy)
    ctx.rotate(lance.angle)

    if (lance.phase === 'charging') {
      const p = Math.max(0, Math.min(1, lance.elapsedMs / chargeMs))
      const corridorHalf = halfW * (1.12 - p * 0.42)

      // 1. 平行引导光束通道（随充能逐步收紧增亮）
      ctx.globalCompositeOperation = 'lighter'
      const corrGrad = ctx.createLinearGradient(0, 0, beamLen, 0)
      corrGrad.addColorStop(0, cfg.guideFill)
      corrGrad.addColorStop(0.8, cfg.guideFill)
      corrGrad.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = corrGrad
      ctx.fillRect(0, -corridorHalf, beamLen, corridorHalf * 2)

      ctx.strokeStyle = cfg.guide
      ctx.globalAlpha = 0.45 + p * 0.55
      ctx.lineWidth = 1.4 + p * 1.4
      ctx.beginPath()
      ctx.moveTo(0, -corridorHalf)
      ctx.lineTo(beamLen, -corridorHalf)
      ctx.moveTo(0, corridorHalf)
      ctx.lineTo(beamLen, corridorHalf)
      ctx.stroke()

      // 2. 泰坦周身 8 道向心弯曲能量汇聚电弧（还原视频 00:00.5 - 00:04.5）
      const arcOuter = 74 * (1 - p * 0.45) + 18
      ctx.strokeStyle = p > 0.65 ? cfg.primary : cfg.guide
      ctx.lineWidth = 1.6 + p * 1.4
      for (let i = 0; i < 8; i++) {
        const a = (Math.PI * 2 * i) / 8 + nowMs * 0.003
        const sx = Math.cos(a) * arcOuter
        const sy = Math.sin(a) * arcOuter
        const cx = Math.cos(a + 0.55) * (arcOuter * 0.48)
        const cy = Math.sin(a + 0.55) * (arcOuter * 0.48)
        ctx.globalAlpha = 0.35 + p * 0.6
        ctx.beginPath()
        ctx.moveTo(sx, sy)
        ctx.quadraticCurveTo(cx, cy, 0, 0)
        ctx.stroke()
      }

      // 3. 奇点聚能球与坍缩冲击环（还原视频 00:13.5 - 00:14.0）
      if (p > 0.45) {
        const orbP = (p - 0.45) / 0.55
        const orbR = 14 + orbP * 32
        const orbGrad = ctx.createRadialGradient(0, 0, 2, 0, 0, orbR)
        orbGrad.addColorStop(0, '#ffffff')
        orbGrad.addColorStop(0.38, cfg.primary)
        orbGrad.addColorStop(0.75, cfg.outer)
        orbGrad.addColorStop(1, 'rgba(0,0,0,0)')
        ctx.globalAlpha = 0.55 + orbP * 0.45
        ctx.fillStyle = orbGrad
        ctx.beginPath()
        ctx.arc(0, 0, orbR, 0, Math.PI * 2)
        ctx.fill()

        ctx.strokeStyle = cfg.primary
        ctx.lineWidth = 2.2
        ctx.globalAlpha = (1 - orbP) * 0.9
        ctx.beginPath()
        ctx.arc(0, 0, 86 * (1 - orbP * 0.72), 0, Math.PI * 2)
        ctx.stroke()
      }

      ctx.restore()
      return
    }

    // Phase 2 (firing) & Phase 3 (fading)：炽白核心 + 阵营色宽幅等离子湍流长枪光束
    const fireElapsed = Math.max(0, lance.elapsedMs - chargeMs)
    const fadeRatio =
      lance.phase === 'fading'
        ? Math.max(0, 1 - (fireElapsed - fireMs) / fadeMs)
        : 1
    const igniteScale = Math.min(1, fireElapsed / 85)
    const widthScale = igniteScale * (0.25 + fadeRatio * 0.75)
    const jitter = Math.sin(nowMs * 0.09) * 2.5

    ctx.globalCompositeOperation = 'lighter'

    // 1. 宽幅外层体积辉光
    const outerHalf = (halfW * 1.35 + jitter) * widthScale
    const outerGrad = ctx.createLinearGradient(0, -outerHalf, 0, outerHalf)
    outerGrad.addColorStop(0, 'rgba(0,0,0,0)')
    outerGrad.addColorStop(0.25, cfg.outer)
    outerGrad.addColorStop(0.5, cfg.primary)
    outerGrad.addColorStop(0.75, cfg.outer)
    outerGrad.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.globalAlpha = 0.62 * fadeRatio
    ctx.fillStyle = outerGrad
    ctx.fillRect(0, -outerHalf, beamLen, outerHalf * 2)

    // 2. 湍流等离子波动光鞘（沿光束高速向外涌动，还原视频中翻涌的炙热光枪边沿）
    const sheathHalf = (halfW * 0.68) * widthScale
    ctx.beginPath()
    ctx.moveTo(0, -sheathHalf)
    const stepX = 24
    for (let x = 0; x <= beamLen; x += stepX) {
      const wave =
        Math.sin(x * 0.045 - nowMs * 0.048) * 5.2 +
        Math.cos(x * 0.11 - nowMs * 0.072) * 2.6
      ctx.lineTo(x, -(sheathHalf + wave * fadeRatio))
    }
    for (let x = beamLen; x >= 0; x -= stepX) {
      const wave =
        Math.sin(x * 0.045 - nowMs * 0.048 + 1.4) * 5.2 +
        Math.cos(x * 0.11 - nowMs * 0.072 + 0.9) * 2.6
      ctx.lineTo(x, sheathHalf + wave * fadeRatio)
    }
    ctx.closePath()
    ctx.globalAlpha = 0.88 * fadeRatio
    ctx.fillStyle = cfg.primary
    ctx.fill()

    // 3. 炽白超高能长枪内核
    const coreHalf = Math.max(2, (8.5 + jitter * 0.45) * widthScale)
    ctx.globalAlpha = 0.98 * fadeRatio
    ctx.fillStyle = cfg.core
    ctx.fillRect(0, -coreHalf, beamLen, coreHalf * 2)

    // 4. 高速沿轴喷射的能量流光针
    ctx.strokeStyle = cfg.core
    ctx.lineWidth = 1.6
    for (let i = 0; i < 6; i++) {
      const offset = ((nowMs * 0.95 + i * 137) % beamLen)
      const len = 38 + (i % 3) * 24
      const yy = ((i % 2 === 0 ? 1 : -1) * (6 + (i * 4) % 18)) * widthScale
      ctx.globalAlpha = 0.72 * fadeRatio
      ctx.beginPath()
      ctx.moveTo(offset, yy)
      ctx.lineTo(offset + len, yy)
      ctx.stroke()
    }

    // 5. 泰坦圆心耀眼发射奇点球（还原视频 00:14.5 - 00:28.5 泰坦舰首灼热光球）
    const muzzleR = (38 + Math.sin(nowMs * 0.06) * 4) * widthScale
    const muzzleGrad = ctx.createRadialGradient(0, 0, 2, 0, 0, muzzleR)
    muzzleGrad.addColorStop(0, '#ffffff')
    muzzleGrad.addColorStop(0.32, cfg.core)
    muzzleGrad.addColorStop(0.62, cfg.primary)
    muzzleGrad.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.globalAlpha = 0.96 * fadeRatio
    ctx.fillStyle = muzzleGrad
    ctx.beginPath()
    ctx.arc(0, 0, muzzleR, 0, Math.PI * 2)
    ctx.fill()

    ctx.strokeStyle = cfg.primary
    ctx.lineWidth = 2.2
    ctx.globalAlpha = 0.7 * fadeRatio
    ctx.beginPath()
    ctx.arc(0, 0, muzzleR * 0.85, 0, Math.PI * 2)
    ctx.stroke()

    ctx.restore()
  }

  /**
   * 绘制 EVE 玻色力场发生器实景特效（参考《泰坦波色欣赏》视频）
   * - 充能期：三道向外张开的冰蓝引导射线 + 泰坦周身冷蓝紫引力透镜波纹
   * - 齐射期：扇形冰蓝时空扭曲光锥 + 连续高速向外推进的弧形波前 + 密集冰白丝状撕裂流光
   */
  _drawActiveBoson(ctx, lance, nowMs) {
    const cfg = BOSON_WEAPON_CONFIG
    const range = GAME_CONFIG.BOSON_RANGE
    const halfA = GAME_CONFIG.BOSON_HALF_ANGLE
    const chargeMs = GAME_CONFIG.BOSON_CHARGE_MS
    const fireMs = GAME_CONFIG.BOSON_FIRE_MS
    const fadeMs = GAME_CONFIG.BOSON_FADE_MS

    ctx.save()
    ctx.translate(lance.x, lance.y)
    ctx.rotate(lance.angle)
    ctx.globalCompositeOperation = 'lighter'

    if (lance.phase === 'charging') {
      const p = Math.max(0, Math.min(1, lance.elapsedMs / chargeMs))

      // 1. 泰坦周身冷蓝紫色时空引力波纹（还原视频 00:01.3 - 00:06.6）
      for (let i = 0; i < 3; i++) {
        const ringP = (p * 1.4 + i * 0.33) % 1
        const ringR = 92 * (1 - ringP * 0.75) + 14
        ctx.strokeStyle = i === 0 ? '#a5b4fc' : '#38bdf8'
        ctx.globalAlpha = (1 - ringP) * 0.65
        ctx.lineWidth = 1.8 + p * 1.2
        ctx.beginPath()
        ctx.arc(0, 0, ringR, 0, Math.PI * 2)
        ctx.stroke()
      }

      // 2. 三道向锥形张开的冰蓝引导射线（带轻微弧度收缩呼吸）
      const bend = Math.sin(p * Math.PI * 2) * 0.08
      const rays = [-halfA + bend, 0, halfA - bend]
      rays.forEach((a, idx) => {
        ctx.strokeStyle = idx === 1 ? '#e0f2fe' : '#38bdf8'
        ctx.globalAlpha = 0.5 + p * 0.48
        ctx.lineWidth = idx === 1 ? 2.4 : 1.7
        ctx.beginPath()
        ctx.moveTo(14, 0)
        ctx.quadraticCurveTo(
          64,
          Math.sin(a) * 42,
          Math.cos(a) * range,
          Math.sin(a) * range
        )
        ctx.stroke()
      })

      // 3. 发射口冰蓝聚能光点
      const orbR = 12 + p * 20
      const orbGrad = ctx.createRadialGradient(20, 0, 1, 20, 0, orbR)
      orbGrad.addColorStop(0, '#ffffff')
      orbGrad.addColorStop(0.45, '#38bdf8')
      orbGrad.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.globalAlpha = 0.7 + p * 0.3
      ctx.fillStyle = orbGrad
      ctx.beginPath()
      ctx.arc(20, 0, orbR, 0, Math.PI * 2)
      ctx.fill()

      ctx.restore()
      return
    }

    // Phase 2 (firing) & Phase 3 (fading)：锥形时空撕裂光幕 + 连续弧形玻色冲击波前
    const fireElapsed = Math.max(0, lance.elapsedMs - chargeMs)
    const fadeRatio =
      lance.phase === 'fading'
        ? Math.max(0, 1 - (fireElapsed - fireMs) / fadeMs)
        : 1
    const ignite = Math.min(1, fireElapsed / 100)
    const activeRange = range * (0.28 + 0.72 * ignite)

    // 裁剪到扇形锥体内绘制，保持边缘利落如真实玻色力场
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.arc(0, 0, activeRange + 16, -halfA, halfA)
    ctx.closePath()
    ctx.clip()

    // 1. 锥形冰蓝-靛紫时空体积底光
    const coneGrad = ctx.createRadialGradient(18, 0, 10, 18, 0, activeRange)
    coneGrad.addColorStop(0, 'rgba(224, 242, 254, 0.85)')
    coneGrad.addColorStop(0.28, 'rgba(56, 189, 248, 0.58)')
    coneGrad.addColorStop(0.72, 'rgba(29, 78, 216, 0.34)')
    coneGrad.addColorStop(1, 'rgba(30, 58, 138, 0)')
    ctx.globalAlpha = 0.9 * fadeRatio
    ctx.fillStyle = coneGrad
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.arc(0, 0, activeRange, -halfA, halfA)
    ctx.closePath()
    ctx.fill()

    // 2. 22 道密集高速向外奔涌的冰白/天蓝时空撕裂丝状流光（还原视频标志性拉丝感）
    for (let i = 0; i < 22; i++) {
      const frac = (i / 21) * 2 - 1 // -1 .. +1
      const jitterA = Math.sin(nowMs * 0.015 + i * 2.1) * 0.03
      const rayA = frac * halfA * 0.94 + jitterA
      const startR = 26 + ((nowMs * 0.42 + i * 53) % (activeRange * 0.65))
      const segLen = 58 + (i % 4) * 32
      const endR = Math.min(activeRange, startR + segLen)
      const rayGrad = ctx.createLinearGradient(
        Math.cos(rayA) * startR,
        Math.sin(rayA) * startR,
        Math.cos(rayA) * endR,
        Math.sin(rayA) * endR
      )
      rayGrad.addColorStop(0, 'rgba(56, 189, 248, 0)')
      rayGrad.addColorStop(0.55, i % 3 === 0 ? 'rgba(255, 255, 255, 0.92)' : 'rgba(125, 211, 252, 0.85)')
      rayGrad.addColorStop(1, 'rgba(56, 189, 248, 0)')

      ctx.strokeStyle = rayGrad
      ctx.globalAlpha = (0.45 + 0.45 * Math.abs(Math.sin(nowMs * 0.02 + i))) * fadeRatio
      ctx.lineWidth = i % 3 === 0 ? 3.2 : 2.1
      ctx.beginPath()
      ctx.moveTo(Math.cos(rayA) * startR, Math.sin(rayA) * startR)
      ctx.lineTo(Math.cos(rayA) * endR, Math.sin(rayA) * endR)
      ctx.stroke()
    }

    // 3. 连续 4 道标志性弧形玻色冲击波前（从泰坦前方高速推进至锥区末端，还原视频 00:09.3 - 00:29.3）
    for (let w = 0; w < 4; w++) {
      const cycle = ((fireElapsed * 0.0024 + w * 0.25) % 1)
      const waveR = 38 + cycle * (activeRange - 38)
      const waveAlpha = Math.sin(cycle * Math.PI) * fadeRatio

      // 厚重外层蓝晕弧
      ctx.strokeStyle = '#38bdf8'
      ctx.globalAlpha = waveAlpha * 0.72
      ctx.lineWidth = 10 * (1 - cycle * 0.35)
      ctx.beginPath()
      ctx.arc(0, 0, waveR, -halfA * 1.02, halfA * 1.02)
      ctx.stroke()

      // 锐利炽白前沿弧线
      ctx.strokeStyle = '#ffffff'
      ctx.globalAlpha = waveAlpha * 0.95
      ctx.lineWidth = 3.2 * (1 - cycle * 0.25)
      ctx.beginPath()
      ctx.arc(0, 0, waveR + 2, -halfA * 1.02, halfA * 1.02)
      ctx.stroke()
    }

    // 4. 发射口冰蓝时空透镜核心
    const muzzleR = 32 * fadeRatio
    const muzzleGrad = ctx.createRadialGradient(18, 0, 2, 18, 0, muzzleR)
    muzzleGrad.addColorStop(0, '#ffffff')
    muzzleGrad.addColorStop(0.45, '#7dd3fc')
    muzzleGrad.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.globalAlpha = 0.92 * fadeRatio
    ctx.fillStyle = muzzleGrad
    ctx.beginPath()
    ctx.arc(18, 0, muzzleR, 0, Math.PI * 2)
    ctx.fill()

    ctx.restore()
  }

  /**
   * 绘制扫射末日（Reaper 扇形横扫长枪）：
   * - 充能期：展示 100° 横扫边界线并在起始边预热
   * - 横扫期：已扫过扇区留下阵营色灼热余辉，单束炽白+阵营色修长激光从一端实时横扫到另一端
   */
  _drawActiveReaper(ctx, lance, nowMs) {
    const cfg = getFactionReaperConfig(lance.factionId)
    const beamLen = 780
    const chargeMs = GAME_CONFIG.REAPER_CHARGE_MS
    const sweepMs = GAME_CONFIG.REAPER_SWEEP_MS
    const fadeMs = GAME_CONFIG.REAPER_FADE_MS
    const startA = lance.sweepStartAngle
    const endA = lance.sweepEndAngle
    const curA = lance.currentAngle ?? startA

    ctx.save()
    ctx.translate(lance.x, lance.y)
    ctx.globalCompositeOperation = 'lighter'

    if (lance.phase === 'charging') {
      const p = Math.max(0, Math.min(1, lance.elapsedMs / chargeMs))

      // 两侧横扫边界线 + 起始边高亮预热光束
      ctx.strokeStyle = cfg.guide
      ctx.globalAlpha = 0.35 + p * 0.45
      ctx.lineWidth = 1.4
      for (const a of [startA, endA]) {
        ctx.beginPath()
        ctx.moveTo(0, 0)
        ctx.lineTo(Math.cos(a) * beamLen, Math.sin(a) * beamLen)
        ctx.stroke()
      }

      ctx.strokeStyle = cfg.primary
      ctx.globalAlpha = 0.55 + p * 0.45
      ctx.lineWidth = 2 + p * 4
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(Math.cos(startA) * beamLen, Math.sin(startA) * beamLen)
      ctx.stroke()

      const orbR = 14 + p * 22
      const orbGrad = ctx.createRadialGradient(0, 0, 2, 0, 0, orbR)
      orbGrad.addColorStop(0, '#ffffff')
      orbGrad.addColorStop(0.5, cfg.primary)
      orbGrad.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = orbGrad
      ctx.beginPath()
      ctx.arc(0, 0, orbR, 0, Math.PI * 2)
      ctx.fill()

      ctx.restore()
      return
    }

    const fireElapsed = Math.max(0, lance.elapsedMs - chargeMs)
    const fadeRatio =
      lance.phase === 'fading'
        ? Math.max(0, 1 - (fireElapsed - sweepMs) / fadeMs)
        : 1

    // 1. 已横扫过的扇面灼热余辉残影（拖尾 32° 衰减）
    const trailStart = Math.max(startA, curA - 0.56)
    if (curA > trailStart) {
      const trailGrad = ctx.createRadialGradient(0, 0, 18, 0, 0, 560)
      trailGrad.addColorStop(0, cfg.primary)
      trailGrad.addColorStop(0.55, cfg.outer)
      trailGrad.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.globalAlpha = 0.28 * fadeRatio
      ctx.fillStyle = trailGrad
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.arc(0, 0, 560, trailStart, curA)
      ctx.closePath()
      ctx.fill()
    }

    // 2. 正在高速横扫的修长炽白+阵营色长枪光束
    ctx.rotate(curA)
    const outerHalf = 26 * fadeRatio
    const outerGrad = ctx.createLinearGradient(0, -outerHalf, 0, outerHalf)
    outerGrad.addColorStop(0, 'rgba(0,0,0,0)')
    outerGrad.addColorStop(0.28, cfg.outer)
    outerGrad.addColorStop(0.5, cfg.primary)
    outerGrad.addColorStop(0.72, cfg.outer)
    outerGrad.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.globalAlpha = 0.68 * fadeRatio
    ctx.fillStyle = outerGrad
    ctx.fillRect(0, -outerHalf, beamLen, outerHalf * 2)

    const midHalf = (11 + Math.sin(nowMs * 0.08) * 1.8) * fadeRatio
    ctx.globalAlpha = 0.9 * fadeRatio
    ctx.fillStyle = cfg.primary
    ctx.fillRect(0, -midHalf, beamLen, midHalf * 2)

    const coreHalf = Math.max(1.8, 5.2 * fadeRatio)
    ctx.globalAlpha = 0.98 * fadeRatio
    ctx.fillStyle = cfg.core
    ctx.fillRect(0, -coreHalf, beamLen, coreHalf * 2)

    // 泰坦圆心发射奇点球
    const muzzleR = 30 * fadeRatio
    const muzzleGrad = ctx.createRadialGradient(0, 0, 2, 0, 0, muzzleR)
    muzzleGrad.addColorStop(0, '#ffffff')
    muzzleGrad.addColorStop(0.45, cfg.primary)
    muzzleGrad.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.globalAlpha = 0.95 * fadeRatio
    ctx.fillStyle = muzzleGrad
    ctx.beginPath()
    ctx.arc(0, 0, muzzleR, 0, Math.PI * 2)
    ctx.fill()

    ctx.restore()
  }

  _drawEffects(ctx, W, H, engine, cleanSnapshot = false) {
    // 0. 末日武器虫洞传输轨迹（起止虫洞连线与出入口光点）
    if (!engine.blackHole && engine.wormholeBeams && engine.wormholeBeams.length > 0) {
      for (const b of engine.wormholeBeams) {
        const alpha = Math.max(0, 1 - b.life / b.maxLife)
        ctx.save()
        ctx.globalAlpha = alpha * 0.72
        const grad = ctx.createLinearGradient(b.x1, b.y1, b.x2, b.y2)
        grad.addColorStop(0, '#38bdf8')
        grad.addColorStop(1, '#34d399')
        ctx.strokeStyle = grad
        ctx.lineWidth = Math.max(1, 2.4 * alpha)
        ctx.setLineDash([6, 5])
        ctx.beginPath()
        ctx.moveTo(b.x1, b.y1)
        ctx.lineTo(b.x2, b.y2)
        ctx.stroke()
        ctx.setLineDash([])

        ctx.fillStyle = '#38bdf8'
        ctx.beginPath()
        ctx.arc(b.x1, b.y1, 3.5 * alpha + 1, 0, Math.PI * 2)
        ctx.fill()

        ctx.fillStyle = '#6ee7b7'
        ctx.beginPath()
        ctx.arc(b.x2, b.y2, 4 * alpha + 1.5, 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()
      }
    }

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

    if (!engine.blackHole?.hidden) drawBlackHole(ctx, engine.blackHole)

    // 1.5 双泰坦融合超载大爆炸（3 阶段电影级超新星）
    if (engine.titanFusions && engine.titanFusions.length > 0) {
      const factionId = getActiveFactionId()
      for (const fusion of engine.titanFusions) {
        drawTitanFusion(ctx, fusion, this.dpr, factionId)
      }
    }

    // 1.6 定点击毁 / 无畏炸弹：诱导已亮 → N 艘无畏舰进场集火击杀
    if (engine.cynoStrikes && engine.cynoStrikes.length > 0) {
      const factionId = getActiveFactionId()
      for (const strike of engine.cynoStrikes) {
        drawCynoStrike(ctx, strike, this.dpr, factionId)
      }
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
      const by = GAME_CONFIG.DANGER_LINE_Y - boxH / 2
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

    // 5. 全屏金色闪光 / 爆蛋红闪（战损图截帧时关闭全屏遮罩，保留清晰终局舰队布局）
    if (!cleanSnapshot && engine.flashAlpha > 0.01) {
      ctx.save()
      ctx.globalAlpha = engine.flashAlpha
      ctx.fillStyle = engine.flashColor
      ctx.fillRect(0, 0, W, H)
      ctx.restore()
    }
  }
}
