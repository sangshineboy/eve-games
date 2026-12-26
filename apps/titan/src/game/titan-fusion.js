/**
 * 双泰坦融合超载大爆炸（3 阶段电影级特效，严格对齐 playDoomsdayExplosion 音效时间轴）：
 * - Phase 1 (0 ~ 560ms)：两艘泰坦向质心引力坍缩融合、电弧拉丝、反应堆过载蓄能
 * - Phase 2 (560 ~ 610ms)：50ms 真空奇点内爆收紧（与音效吸气停顿同步）
 * - Phase 3 (610 ~ 2100ms)：EVE 经典赤道冲击环 + 超新星火球 + 水平变形眩光 + 12 道体积光束 + 28 块灼热残骸飞溅
 */
import { TITAN_TIER } from '../config/ships.js'
import { getCachedShipSprite } from './shipSprites.js'

export const TITAN_FUSION_CHARGE_MS = 560
export const TITAN_FUSION_DETONATE_MS = 610
export const TITAN_FUSION_DURATION_MS = 2100

/**
 * 绘制单个双泰坦融合爆炸特效
 * @param {CanvasRenderingContext2D} ctx
 * @param {{
 *   x: number,
 *   y: number,
 *   shipA: { x: number, y: number, angle: number },
 *   shipB: { x: number, y: number, angle: number },
 *   life: number,
 *   maxLife: number,
 * }} effect
 * @param {number} dpr
 * @param {string} factionId
 */
export function drawTitanFusion(ctx, effect, dpr, factionId) {
  if (!effect) return
  const t = Math.max(0, effect.life)
  const maxLife = effect.maxLife || TITAN_FUSION_DURATION_MS
  if (t >= maxLife) return

  const { x, y, shipA, shipB } = effect
  const tau = Math.PI * 2

  ctx.save()

  // =========================================================================
  // Phase 1 & 2 (0 ~ 610ms): 双泰坦引力坍缩融合 + 反应堆超载 + 50ms 真空奇点
  // =========================================================================
  if (t < TITAN_FUSION_DETONATE_MS) {
    const chargeP = Math.min(1, t / TITAN_FUSION_CHARGE_MS)
    const pinchP =
      t >= TITAN_FUSION_CHARGE_MS
        ? (t - TITAN_FUSION_CHARGE_MS) / (TITAN_FUSION_DETONATE_MS - TITAN_FUSION_CHARGE_MS)
        : 0
    const easeIn = chargeP * chargeP * (3 - 2 * chargeP)
    const sprite = getCachedShipSprite(TITAN_TIER, dpr, factionId)

    // 1. 两艘泰坦螺旋靠拢并在过载震颤中融为一体
    const ships = [shipA, shipB]
    for (let idx = 0; idx < ships.length; idx++) {
      const s = ships[idx]
      const pull = 1 - easeIn * 0.88
      const spiral = easeIn * (idx === 0 ? 0.55 : -0.55)
      const dx = s.x - x
      const dy = s.y - y
      const cos = Math.cos(spiral)
      const sin = Math.sin(spiral)
      const jitter = (1 + chargeP * 4.5) * Math.sin(t * 0.09 + idx * 2.7)
      const px = x + (dx * cos - dy * sin) * pull + jitter
      const py = y + (dx * sin + dy * cos) * pull - jitter * 0.6
      const scale = (1 - chargeP * 0.22) * (1 - pinchP * 0.72)

      ctx.save()
      ctx.translate(px, py)
      ctx.rotate(s.angle + spiral * 1.4)
      ctx.scale(scale, scale)
      ctx.globalAlpha = Math.max(0, 1 - pinchP * 0.85)
      ctx.drawImage(
        sprite.canvas,
        -sprite.logicalSize / 2,
        -sprite.logicalSize / 2,
        sprite.logicalSize,
        sprite.logicalSize
      )
      ctx.restore()
    }

    // 2. 双泰坦之间的高能等离子拉弧
    if (pinchP < 0.7) {
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      const arcAlpha = Math.sin(chargeP * Math.PI) * 0.92 + 0.15
      const ax = x + (shipA.x - x) * (1 - easeIn * 0.85)
      const ay = y + (shipA.y - y) * (1 - easeIn * 0.85)
      const bx = x + (shipB.x - x) * (1 - easeIn * 0.85)
      const by = y + (shipB.y - y) * (1 - easeIn * 0.85)
      for (let a = 0; a < 3; a++) {
        ctx.beginPath()
        ctx.moveTo(ax, ay)
        for (let step = 1; step <= 5; step++) {
          const u = step / 6
          const wave = Math.sin(t * 0.08 + step * 2.1 + a * 1.9) * (12 + chargeP * 14)
          ctx.lineTo(ax + (bx - ax) * u + wave, ay + (by - ay) * u - wave * 0.7)
        }
        ctx.lineTo(bx, by)
        ctx.strokeStyle = a === 0 ? '#ffffff' : a === 1 ? '#fde047' : '#38bdf8'
        ctx.lineWidth = a === 0 ? 2.4 : 1.5
        ctx.globalAlpha = arcAlpha * (1 - pinchP)
        ctx.stroke()
      }
      ctx.restore()
    }

    // 3. 18 道向心坍缩光丝
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    for (let i = 0; i < 18; i++) {
      const ang = (i / 18) * tau + chargeP * 1.6
      const outerR = (135 - chargeP * 85) * (1 - pinchP * 0.65)
      const innerR = Math.max(4, outerR - 36 - chargeP * 24)
      ctx.strokeStyle = i % 3 === 0 ? '#7dd3fc' : '#fef08a'
      ctx.lineWidth = i % 2 === 0 ? 2.1 : 1.2
      ctx.globalAlpha = (0.28 + chargeP * 0.65) * (1 - pinchP * 0.3)
      ctx.beginPath()
      ctx.moveTo(x + Math.cos(ang) * outerR, y + Math.sin(ang) * outerR)
      ctx.lineTo(x + Math.cos(ang) * innerR, y + Math.sin(ang) * innerR)
      ctx.stroke()
    }

    // 4. 中心反应堆过载核心（Phase 2 骤缩为灼白奇点）
    const coreR =
      pinchP > 0
        ? 46 * (1 - pinchP * 0.68)
        : 14 + chargeP * 32 + Math.sin(t * 0.14) * 3
    const coreGrad = ctx.createRadialGradient(x, y, 0, x, y, coreR * 2.2)
    coreGrad.addColorStop(0, '#ffffff')
    coreGrad.addColorStop(0.28, '#fef08a')
    coreGrad.addColorStop(0.62, pinchP > 0 ? 'rgba(56, 189, 248, 0.82)' : 'rgba(249, 115, 22, 0.7)')
    coreGrad.addColorStop(1, 'rgba(0, 0, 0, 0)')
    ctx.fillStyle = coreGrad
    ctx.globalAlpha = 0.85 + chargeP * 0.15
    ctx.beginPath()
    ctx.arc(x, y, coreR * 2.2, 0, tau)
    ctx.fill()

    // 真空内爆暗环（仅 50ms 奇点瞬间出现，制造爆炸前的“吸气感”）
    if (pinchP > 0) {
      ctx.globalCompositeOperation = 'source-over'
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = 2.6
      ctx.globalAlpha = 0.9
      ctx.beginPath()
      ctx.arc(x, y, Math.max(8, 52 * (1 - pinchP * 0.78)), 0, tau)
      ctx.stroke()
    }
    ctx.restore()
    ctx.restore()
    return
  }

  // =========================================================================
  // Phase 3 (610 ~ 2100ms): 超新星末日大爆炸
  // =========================================================================
  const blastT = t - TITAN_FUSION_DETONATE_MS
  const blastDur = Math.max(1, maxLife - TITAN_FUSION_DETONATE_MS)
  const p = Math.min(1, blastT / blastDur)
  const easeOut = 1 - Math.pow(1 - p, 3)
  const fastOut = 1 - Math.pow(1 - Math.min(1, p * 1.45), 3)
  const fade = Math.max(0, 1 - Math.pow(p, 1.45))

  ctx.globalCompositeOperation = 'lighter'

  // 1. 炽热残余星云辉光
  const nebulaR = 45 + easeOut * 215
  const nebulaGrad = ctx.createRadialGradient(x, y, 0, x, y, nebulaR)
  nebulaGrad.addColorStop(0, `rgba(255, 255, 255, ${0.95 * Math.max(0, 1 - p * 1.9)})`)
  nebulaGrad.addColorStop(0.22, `rgba(254, 240, 138, ${0.86 * fade})`)
  nebulaGrad.addColorStop(0.48, `rgba(251, 146, 60, ${0.55 * fade})`)
  nebulaGrad.addColorStop(0.75, `rgba(56, 189, 248, ${0.24 * fade})`)
  nebulaGrad.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = nebulaGrad
  ctx.beginPath()
  ctx.arc(x, y, nebulaR, 0, tau)
  ctx.fill()

  // 2. 12 道旋转体积星芒射线
  const rayFade = Math.max(0, 1 - p * 1.35)
  if (rayFade > 0.01) {
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * tau + p * 0.35 + (i % 2) * 0.14
      const rayLen = (i % 2 === 0 ? 225 : 155) * fastOut + 24
      const halfSpread = i % 2 === 0 ? 0.065 : 0.04
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(ang)
      const rg = ctx.createLinearGradient(0, 0, rayLen, 0)
      rg.addColorStop(0, '#ffffff')
      rg.addColorStop(0.35, i % 3 === 0 ? '#7dd3fc' : '#fde047')
      rg.addColorStop(1, 'rgba(0, 0, 0, 0)')
      ctx.fillStyle = rg
      ctx.globalAlpha = rayFade * (i % 2 === 0 ? 0.62 : 0.38)
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(rayLen, -Math.sin(halfSpread) * rayLen)
      ctx.lineTo(rayLen, Math.sin(halfSpread) * rayLen)
      ctx.closePath()
      ctx.fill()
      ctx.restore()
    }
  }

  // 3. EVE 泰坦殉爆经典倾斜赤道冲击盘（双层椭圆波前）
  const discR = 28 + easeOut * 250
  const discAlpha = Math.max(0, 1 - p * 1.12)
  if (discAlpha > 0.01) {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(-0.24)
    ctx.globalAlpha = discAlpha * 0.92
    ctx.strokeStyle = '#fef08a'
    ctx.lineWidth = Math.max(1.2, (1 - p) * 10)
    ctx.beginPath()
    ctx.ellipse(0, 0, discR, discR * 0.28, 0, 0, tau)
    ctx.stroke()

    ctx.globalAlpha = discAlpha * 0.78
    ctx.strokeStyle = '#38bdf8'
    ctx.lineWidth = Math.max(1, (1 - p) * 4.5)
    ctx.beginPath()
    ctx.ellipse(0, 0, discR * 1.12, discR * 0.32, 0, 0, tau)
    ctx.stroke()
    ctx.restore()
  }

  // 4. 双层球形冲击波（外层青白 EMP + 内层炽金热浪）
  const empR = 24 + fastOut * 270
  const empAlpha = Math.max(0, 1 - p * 1.25)
  if (empAlpha > 0.01) {
    ctx.globalAlpha = empAlpha * 0.85
    ctx.strokeStyle = '#e0f2fe'
    ctx.lineWidth = Math.max(1, (1 - p) * 5.5)
    ctx.beginPath()
    ctx.arc(x, y, empR, 0, tau)
    ctx.stroke()

    ctx.globalAlpha = empAlpha * 0.72
    ctx.strokeStyle = '#fb923c'
    ctx.lineWidth = Math.max(1, (1 - p) * 7)
    ctx.beginPath()
    ctx.arc(x, y, 16 + easeOut * 185, 0, tau)
    ctx.stroke()
  }

  // 5. 水平变形镜头眩光（Anamorphic Lens Flare）
  const flareFade = Math.max(0, 1 - p * 1.65)
  if (flareFade > 0.01) {
    const flareW = 140 + fastOut * 260
    const flareH = Math.max(2, 18 * flareFade)
    const fg = ctx.createLinearGradient(x - flareW, y, x + flareW, y)
    fg.addColorStop(0, 'rgba(56, 189, 248, 0)')
    fg.addColorStop(0.28, `rgba(125, 211, 252, ${0.55 * flareFade})`)
    fg.addColorStop(0.5, `rgba(255, 255, 255, ${0.95 * flareFade})`)
    fg.addColorStop(0.72, `rgba(253, 224, 71, ${0.55 * flareFade})`)
    fg.addColorStop(1, 'rgba(250, 204, 21, 0)')
    ctx.fillStyle = fg
    ctx.beginPath()
    ctx.ellipse(x, y, flareW, flareH, 0, 0, tau)
    ctx.fill()
  }

  // 6. 28 块确定性灼热舰体残骸与星火尾迹
  for (let i = 0; i < 28; i++) {
    const ang = (i * 2.399963) % tau // 黄金角均匀分布
    const speed = 95 + (i % 7) * 32
    const drag = 1 - Math.pow(1 - p, 2.2)
    const dist = 16 + speed * drag
    const px = x + Math.cos(ang) * dist
    const py = y + Math.sin(ang) * dist
    const tailDist = Math.max(6, dist - (18 + (i % 4) * 7) * (1 - p * 0.7))
    const tx = x + Math.cos(ang) * tailDist
    const ty = y + Math.sin(ang) * tailDist
    const shardAlpha = Math.max(0, 1 - Math.pow(p, 1.3 + (i % 3) * 0.25))
    if (shardAlpha <= 0.02) continue

    ctx.strokeStyle = i % 4 === 0 ? '#7dd3fc' : i % 2 === 0 ? '#fef08a' : '#fb923c'
    ctx.lineWidth = i % 3 === 0 ? 2.8 : 1.7
    ctx.lineCap = 'round'
    ctx.globalAlpha = shardAlpha * 0.9
    ctx.beginPath()
    ctx.moveTo(tx, ty)
    ctx.lineTo(px, py)
    ctx.stroke()

    ctx.fillStyle = '#ffffff'
    ctx.globalAlpha = shardAlpha
    ctx.beginPath()
    ctx.arc(px, py, i % 3 === 0 ? 2.4 : 1.5, 0, tau)
    ctx.fill()
  }

  ctx.restore()
}
