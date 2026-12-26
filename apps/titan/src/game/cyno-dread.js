/**
 * 定点击毁 / 无畏炸弹演出特效：
 * 诱导已亮 → 按本次实际消耗的定点击毁次数跃迁进场等量敌对帝国无畏舰（1～20 艘）→ 集火齐射 → 目标殉爆
 *
 * 死对头对应关系（四大帝国阵营互相砸场，经典皮肤为四族联军混编）：
 * - 艾玛 ↔ 米玛塔尔（19720 神示级 ↔ 19722 纳迦法级）
 * - 加达里 ↔ 盖伦特（19726 凤凰级 ↔ 19724 莫洛级）
 */
import { GAME_CONFIG } from '../config/ships.js'
import { getCachedShipSprite } from './shipSprites.js'

export const CYNO_STRIKE_DETONATE_MS = 1040
export const CYNO_STRIKE_DURATION_MS = 1550

export const DREADNOUGHT_ROSTER = [
  { factionId: 'amarr', typeId: 19720, name: '神示级', color: '#facc15' },
  { factionId: 'minmatar', typeId: 19722, name: '纳迦法级', color: '#fb923c' },
  { factionId: 'gallente', typeId: 19724, name: '莫洛级', color: '#34d399' },
  { factionId: 'caldari', typeId: 19726, name: '凤凰级', color: '#38bdf8' },
]

/** 四大帝国死对头映射：艾玛 ↔ 米玛塔尔，加达里 ↔ 盖伦特 */
export const RIVAL_FACTION_MAP = {
  amarr: 'minmatar',
  minmatar: 'amarr',
  caldari: 'gallente',
  gallente: 'caldari',
}

/** @type {Map<number, { img: HTMLImageElement | null, loaded: boolean, loading: boolean }>} */
const dreadImageCache = new Map()

function ensureDreadImage(typeId) {
  let entry = dreadImageCache.get(typeId)
  if (!entry) {
    entry = { img: null, loaded: false, loading: false }
    dreadImageCache.set(typeId, entry)
  }
  if (entry.loaded || entry.loading || typeof Image === 'undefined') return entry
  entry.loading = true
  const urls = [
    `https://image.evepc.163.com/Render/${typeId}_256.png`,
    `https://images.evetech.net/types/${typeId}/render?size=256`,
  ]
  let idx = 0
  const tryLoad = () => {
    if (idx >= urls.length) {
      entry.loading = false
      return
    }
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.referrerPolicy = 'no-referrer'
    img.onload = () => {
      entry.img = img
      entry.loaded = true
      entry.loading = false
    }
    img.onerror = () => {
      idx += 1
      tryLoad()
    }
    img.src = urls[idx]
  }
  tryLoad()
  return entry
}

/**
 * 按本次消耗的定点击毁次数（count）与当前阵营，生成对应数量的无畏舰进场阵位与舰种
 * @param {number} cx
 * @param {number} cy
 * @param {number} targetRadius
 * @param {number} [count=1]
 * @param {string} [factionId='classic']
 */
export function computeDreadPositions(cx, cy, targetRadius = 30, count = 1, factionId = 'classic') {
  const W = GAME_CONFIG.WORLD_WIDTH
  const H = GAME_CONFIG.WORLD_HEIGHT
  const total = Math.max(1, Math.min(20, Math.floor(Number(count) || 1)))
  const rivalFactionId = RIVAL_FACTION_MAP[factionId]
  const rivalDread = rivalFactionId ? DREADNOUGHT_ROSTER.find((d) => d.factionId === rivalFactionId) : null
  const pickDread = (i) => rivalDread || DREADNOUGHT_ROSTER[i % DREADNOUGHT_ROSTER.length]

  const baseDist = Math.max(82, Math.min(132, targetRadius + 70))
  const nearTop = cy < 210
  const dreads = []

  for (let i = 0; i < total; i++) {
    let ang
    let dist = baseDist
    if (total === 1) {
      ang = nearTop ? Math.PI * 0.5 : -Math.PI * 0.5
    } else if (total <= 4) {
      const span = Math.PI * 0.72
      const centerAng = nearTop ? Math.PI * 0.5 : -Math.PI * 0.5
      ang = centerAng - span / 2 + (span * i) / (total - 1)
    } else {
      // 5 艘及以上（如 6 艘无畏秒大航、10 艘无畏秒泰坦）：环绕目标 360° 围攻阵型，超 10 艘自动分内外双环
      const ringCap = Math.min(10, total)
      const isOuter = i >= ringCap
      const ringIdx = isOuter ? i - ringCap : i
      const ringCount = isOuter ? total - ringCap : ringCap
      ang = -Math.PI / 2 + (ringIdx / ringCount) * Math.PI * 2 + (isOuter ? Math.PI / ringCount : 0)
      dist = isOuter ? baseDist + 42 : baseDist + (total >= 8 ? 14 : 0)
    }

    const px = Math.max(28, Math.min(W - 28, cx + Math.cos(ang) * dist))
    const py = Math.max(74, Math.min(H - 32, cy + Math.sin(ang) * dist))
    const spec = pickDread(i)
    dreads.push({
      x: px,
      y: py,
      typeId: spec.typeId,
      color: spec.color,
      delayMs: Math.min(260, i * (total > 6 ? 26 : 48)),
    })
  }
  return dreads
}

function drawDreadShip(ctx, x, y, typeId, accentColor, aimAngle, scale, alpha, compact) {
  if (scale <= 0.02 || alpha <= 0.02) return
  const r = (compact ? 17 : 21) * scale
  ctx.save()
  ctx.translate(x, y)
  ctx.globalAlpha = alpha

  const aura = ctx.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 1.45)
  aura.addColorStop(0, `${accentColor}52`)
  aura.addColorStop(0.65, 'rgba(56, 189, 248, 0.22)')
  aura.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = aura
  ctx.beginPath()
  ctx.arc(0, 0, r * 1.45, 0, Math.PI * 2)
  ctx.fill()

  const entry = ensureDreadImage(typeId)
  ctx.save()
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.clip()
  ctx.fillStyle = '#0b1220'
  ctx.fillRect(-r, -r, r * 2, r * 2)
  if (entry.img && entry.loaded) {
    ctx.drawImage(entry.img, -r * 1.08, -r * 1.08, r * 2.16, r * 2.16)
  } else {
    ctx.rotate(aimAngle - Math.PI / 2)
    ctx.fillStyle = accentColor
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 1.3
    ctx.beginPath()
    ctx.moveTo(0, -r * 0.82)
    ctx.lineTo(r * 0.34, -r * 0.2)
    ctx.lineTo(r * 0.26, r * 0.78)
    ctx.lineTo(-r * 0.26, r * 0.78)
    ctx.lineTo(-r * 0.34, -r * 0.2)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
  }
  ctx.restore()

  ctx.strokeStyle = accentColor
  ctx.lineWidth = 1.8
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.stroke()

  ctx.rotate(aimAngle)
  ctx.fillStyle = '#fef08a'
  ctx.beginPath()
  ctx.moveTo(r + 5, 0)
  ctx.lineTo(r - 1, -3.5)
  ctx.lineTo(r - 1, 3.5)
  ctx.closePath()
  ctx.fill()

  ctx.restore()
}

/**
 * 绘制诱导点亮 + N 艘无畏舰跃迁进场集火击杀动画
 * @param {CanvasRenderingContext2D} ctx
 * @param {{
 *   cx: number,
 *   cy: number,
 *   targets: Array<{ x: number, y: number, radius: number, tier: number, angle: number }>,
 *   dreads: Array<{ x: number, y: number, typeId: number, color: string, delayMs: number }>,
 *   life: number,
 *   maxLife: number,
 * }} effect
 * @param {number} dpr
 * @param {string} factionId
 */
export function drawCynoStrike(ctx, effect, dpr, factionId) {
  if (!effect) return
  const t = Math.max(0, effect.life)
  const maxLife = effect.maxLife || CYNO_STRIKE_DURATION_MS
  if (t >= maxLife) return

  const tau = Math.PI * 2
  const { cx, cy, targets, dreads } = effect
  const compact = dreads.length >= 6

  ctx.save()

  // 1. 殉爆前保留目标舰船的受击残影（微微震颤 + 锁定框）
  if (t < CYNO_STRIKE_DETONATE_MS) {
    const hitShake = t >= 560 ? Math.sin(t * 0.16) * 2.8 : 0
    for (const target of targets) {
      const sprite = getCachedShipSprite(target.tier, dpr, factionId)
      ctx.save()
      ctx.translate(target.x + hitShake, target.y - hitShake * 0.5)
      ctx.rotate(target.angle || 0)
      ctx.drawImage(
        sprite.canvas,
        -sprite.logicalSize / 2,
        -sprite.logicalSize / 2,
        sprite.logicalSize,
        sprite.logicalSize
      )
      ctx.restore()

      ctx.save()
      ctx.strokeStyle = t >= 560 ? '#fb923c' : '#38bdf8'
      ctx.lineWidth = 2
      ctx.setLineDash([5, 4])
      ctx.beginPath()
      ctx.arc(target.x, target.y, target.radius + 4, 0, tau)
      ctx.stroke()
      ctx.restore()
    }
  }

  // 2. Phase 1 (0 ~ 680ms): 诱导力场点亮（CYNO UP 青白十字星芒 + 扩散诱导球波）
  if (t < 680) {
    const cynoP = Math.min(1, t / 680)
    const cynoAlpha = t < 120 ? t / 120 : Math.max(0, 1 - (t - 260) / 420)
    const cynoX = dreads[0]?.x ?? cx
    const cynoY = dreads[0]?.y ?? Math.max(96, cy - 86)

    ctx.save()
    ctx.globalCompositeOperation = 'lighter'

    const waveR = 14 + (1 - Math.pow(1 - cynoP, 3)) * 120
    ctx.globalAlpha = cynoAlpha * 0.85
    ctx.strokeStyle = '#67e8f9'
    ctx.lineWidth = Math.max(1.2, (1 - cynoP) * 4.5)
    ctx.beginPath()
    ctx.arc(cynoX, cynoY, waveR, 0, tau)
    ctx.stroke()

    const glow = ctx.createRadialGradient(cynoX, cynoY, 0, cynoX, cynoY, 44)
    glow.addColorStop(0, '#ffffff')
    glow.addColorStop(0.35, '#67e8f9')
    glow.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.globalAlpha = cynoAlpha
    ctx.fillStyle = glow
    ctx.beginPath()
    ctx.arc(cynoX, cynoY, 44, 0, tau)
    ctx.fill()

    const flareLen = 58 * (0.4 + 0.6 * Math.sin(cynoP * Math.PI))
    ctx.strokeStyle = '#e0f2fe'
    ctx.lineWidth = 2.4
    ctx.beginPath()
    ctx.moveTo(cynoX - flareLen, cynoY)
    ctx.lineTo(cynoX + flareLen, cynoY)
    ctx.moveTo(cynoX, cynoY - flareLen * 0.72)
    ctx.lineTo(cynoX, cynoY + flareLen * 0.72)
    ctx.stroke()

    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = Math.min(1, cynoAlpha * 1.2)
    ctx.font = '800 12px "JetBrains Mono", "Microsoft YaHei", sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineWidth = 3
    ctx.strokeStyle = 'rgba(2, 6, 23, 0.9)'
    const label = `⚡ 诱导已亮 · ${dreads.length} 艘无畏进场`
    ctx.strokeText(label, Math.max(96, Math.min(GAME_CONFIG.WORLD_WIDTH - 96, cynoX)), Math.max(66, cynoY - 28))
    ctx.fillStyle = '#a5f3fc'
    ctx.fillText(label, Math.max(96, Math.min(GAME_CONFIG.WORLD_WIDTH - 96, cynoX)), Math.max(66, cynoY - 28))
    ctx.restore()
  }

  // 3. Phase 2 & 3: N 艘无畏舰跃迁进场 → 集火齐射 → 跃迁离场
  const primaryTarget = targets[0] || { x: cx, y: cy }
  const salvoTimes = [560, 725, 890]

  for (let i = 0; i < dreads.length; i++) {
    const dread = dreads[i]
    const arriveAt = 220 + dread.delayMs
    if (t < arriveAt) continue

    const localT = t - arriveAt
    const warpInP = Math.min(1, localT / 220)
    const leaveP = t > 1180 ? Math.min(1, (t - 1180) / (maxLife - 1180)) : 0
    const scale = (0.35 + 0.65 * (1 - Math.pow(1 - warpInP, 3))) * (1 - leaveP * 0.45)
    const alpha = Math.min(1, warpInP * 1.4) * (1 - leaveP)

    const assignedTarget = targets[i % targets.length] || primaryTarget
    const aimAngle = Math.atan2(assignedTarget.y - dread.y, assignedTarget.x - dread.x)

    if (localT < 280) {
      const jp = localT / 280
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = (1 - jp) * 0.9
      ctx.strokeStyle = '#67e8f9'
      ctx.lineWidth = 2.8 * (1 - jp) + 0.8
      ctx.beginPath()
      ctx.arc(dread.x, dread.y, 10 + jp * 34, 0, tau)
      ctx.stroke()
      ctx.restore()
    }

    drawDreadShip(ctx, dread.x, dread.y, dread.typeId, dread.color, aimAngle, scale, alpha, compact)

    // 3 轮集火炮火（按无畏阵营色系渲染炮弹/导弹尾迹）
    if (t >= 540 && t < CYNO_STRIKE_DETONATE_MS + 90) {
      for (let s = 0; s < salvoTimes.length; s++) {
        const fireStart = salvoTimes[s] + (i % 4) * 20
        const flightMs = 150
        const age = t - fireStart
        if (age < 0 || age > flightMs + 60) continue

        const shotTarget = targets[(i + s) % targets.length] || primaryTarget
        const u = Math.min(1, age / flightMs)
        const sx = dread.x + Math.cos(aimAngle) * (compact ? 15 : 18)
        const sy = dread.y + Math.sin(aimAngle) * (compact ? 15 : 18)
        const ex = shotTarget.x + Math.cos(i * 2.1 + s) * Math.min(14, shotTarget.radius * 0.35)
        const ey = shotTarget.y + Math.sin(i * 2.1 + s) * Math.min(14, shotTarget.radius * 0.35)

        ctx.save()
        ctx.globalCompositeOperation = 'lighter'

        if (age < 75) {
          const mf = 1 - age / 75
          ctx.globalAlpha = mf * 0.92
          ctx.fillStyle = dread.color
          ctx.beginPath()
          ctx.arc(sx, sy, 5 + mf * 7, 0, tau)
          ctx.fill()
        }

        if (age <= flightMs) {
          const headX = sx + (ex - sx) * u
          const headY = sy + (ey - sy) * u
          const tailU = Math.max(0, u - 0.36)
          const tailX = sx + (ex - sx) * tailU
          const tailY = sy + (ey - sy) * tailU

          const grad = ctx.createLinearGradient(tailX, tailY, headX, headY)
          grad.addColorStop(0, `${dread.color}00`)
          grad.addColorStop(0.65, dread.color)
          grad.addColorStop(1, '#ffffff')
          ctx.strokeStyle = grad
          ctx.lineWidth = compact ? 2.6 : 3.2
          ctx.lineCap = 'round'
          ctx.beginPath()
          ctx.moveTo(tailX, tailY)
          ctx.lineTo(headX, headY)
          ctx.stroke()
        } else {
          const impP = (age - flightMs) / 60
          ctx.globalAlpha = (1 - impP) * 0.9
          ctx.fillStyle = dread.color
          ctx.beginPath()
          ctx.arc(ex, ey, 5 + impP * 13, 0, tau)
          ctx.fill()
        }
        ctx.restore()
      }
    }
  }

  // 4. Phase 4 (1040 ~ 1550ms): 目标集中殉爆火球与冲击波
  if (t >= CYNO_STRIKE_DETONATE_MS) {
    const bp = Math.min(1, (t - CYNO_STRIKE_DETONATE_MS) / (maxLife - CYNO_STRIKE_DETONATE_MS))
    const ease = 1 - Math.pow(1 - bp, 3)
    const fade = Math.max(0, 1 - Math.pow(bp, 1.35))

    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    for (const target of targets) {
      const blastR = target.radius * 0.65 + ease * Math.max(68, target.radius * 2.1)
      const fire = ctx.createRadialGradient(target.x, target.y, 0, target.x, target.y, blastR)
      fire.addColorStop(0, `rgba(255, 255, 255, ${0.95 * Math.max(0, 1 - bp * 1.8)})`)
      fire.addColorStop(0.28, `rgba(254, 240, 138, ${0.88 * fade})`)
      fire.addColorStop(0.58, `rgba(249, 115, 22, ${0.62 * fade})`)
      fire.addColorStop(1, 'rgba(0, 0, 0, 0)')
      ctx.fillStyle = fire
      ctx.beginPath()
      ctx.arc(target.x, target.y, blastR, 0, tau)
      ctx.fill()

      ctx.globalAlpha = fade * 0.85
      ctx.strokeStyle = '#fde047'
      ctx.lineWidth = Math.max(1, (1 - bp) * 4.5)
      ctx.beginPath()
      ctx.arc(target.x, target.y, target.radius * 0.5 + ease * Math.max(85, target.radius * 2.4), 0, tau)
      ctx.stroke()
    }
    ctx.restore()
  }

  ctx.restore()
}
