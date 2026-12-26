/**
 * 舰船视觉渲染模块：
 * - 官方 EVE 真实舰船 3D 渲染图（国服 image.evepc.163.com ⇄ 欧服 images.evetech.net 双图床回退）
 * - 支持顶部实时切换五大阵营皮肤（星海经典 / 艾玛 / 加达里 / 盖伦特 / 米玛塔尔）
 * - 外层发光圆形力场护盾（蓝→青→紫→金等级渐变 + 径向融合遮罩 + 菲涅尔高光）
 * - 离线/无网时自动无缝回退至 11 级内置矢量飞船剪影
 */
import {
  DEFAULT_FACTION_ID,
  SHIPS,
  TITAN_TIER,
  getFactionShipConfig,
  getFactionSkin,
} from '../config/ships.js'

let activeFactionId = DEFAULT_FACTION_ID

/**
 * 按 URL 列表缓存已加载/加载中的真实舰船图片
 * @type {Map<string, { img: HTMLImageElement | null, status: 'loading' | 'loaded' | 'error' }>}
 */
const shipAssetCache = new Map()
/** @type {Map<string, HTMLCanvasElement>} */
const spriteCanvasCache = new Map()
/** @type {Map<string, string>} */
const iconDataUrlCache = new Map()

function getAssetKey(factionId, tier) {
  return `${factionId}:${tier}`
}

/** 获取当前激活的阵营皮肤 ID */
export function getActiveFactionId() {
  return activeFactionId
}

/** 切换当前激活阵营皮肤（同时清空精灵与图标缓存以立即刷新画面） */
export function setActiveFactionId(factionId) {
  const skin = getFactionSkin(factionId)
  if (activeFactionId !== skin.id) {
    activeFactionId = skin.id
    spriteCanvasCache.clear()
    iconDataUrlCache.clear()
  }
  return activeFactionId
}

/**
 * 按双图床优先级加载单艘舰船的官方渲染图（带 CORS 匿名请求，保障 Canvas 战损海报可导出）
 * @param {string} factionId
 * @param {number} tier
 * @param {() => void} [onAssetLoaded]
 */
function loadShipRenderChain(factionId, tier, onAssetLoaded) {
  if (typeof Image === 'undefined') return
  const key = getAssetKey(factionId, tier)
  const existing = shipAssetCache.get(key)
  if (existing && (existing.status === 'loading' || existing.status === 'loaded')) {
    return
  }

  const ship = getFactionShipConfig(tier, factionId)
  const urls = ship.imageUrls
  if (!urls || urls.length === 0) {
    shipAssetCache.set(key, { img: null, status: 'error' })
    return
  }

  const entry = { img: null, status: /** @type {'loading' | 'loaded' | 'error'} */ ('loading') }
  shipAssetCache.set(key, entry)

  const tryLoad = (attemptIndex) => {
    if (attemptIndex >= urls.length) {
      entry.status = 'error'
      return
    }
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.decoding = 'async'
    img.referrerPolicy = 'no-referrer'
    img.onload = () => {
      entry.img = img
      entry.status = 'loaded'
      // 清除所有相关离屏缓存，确保下一帧立即切换为高清真船渲染图
      spriteCanvasCache.clear()
      iconDataUrlCache.clear()
      onAssetLoaded?.()
    }
    img.onerror = () => {
      tryLoad(attemptIndex + 1)
    }
    img.src = urls[attemptIndex]
  }

  tryLoad(0)
}

/**
 * 预加载指定阵营皮肤的全部 11 级舰船官方渲染图
 * @param {string} [factionId]
 * @param {() => void} [onAssetLoaded]
 */
export function preloadFactionShipImages(factionId = activeFactionId, onAssetLoaded) {
  const skin = getFactionSkin(factionId)
  for (const ship of SHIPS) {
    loadShipRenderChain(skin.id, ship.tier, onAssetLoaded)
  }
}

/** 兼容旧函数名：预加载当前激活阵营的全部舰船图片 */
export function preloadCustomShipImages(onAssetLoaded) {
  preloadFactionShipImages(activeFactionId, onAssetLoaded)
}

/**
 * 绘制 11 级 EVE 风格飞船矢量剪影（作为离线/图片未就绪时的无缝兜底视觉）
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} tier
 * @param {number} r
 * @param {typeof SHIPS[number]['shield']} palette
 */
export function drawShipSilhouette(ctx, tier, r, palette) {
  ctx.save()
  ctx.fillStyle = palette.hull
  ctx.strokeStyle = palette.rim
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.lineWidth = Math.max(1.1, r * 0.042)

  const engineGlow = (x, y, rad, color = palette.accent) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad)
    g.addColorStop(0, '#ffffff')
    g.addColorStop(0.45, color)
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(x, y, rad, 0, Math.PI * 2)
    ctx.fill()
  }

  switch (tier) {
    case 0: {
      ctx.beginPath()
      ctx.ellipse(0, 0, r * 0.42, r * 0.56, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#082f49'
      ctx.beginPath()
      ctx.ellipse(0, -r * 0.14, r * 0.25, r * 0.15, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = palette.rim
      ctx.beginPath()
      ctx.ellipse(0, -r * 0.16, r * 0.18, r * 0.06, 0, 0, Math.PI * 2)
      ctx.fill()
      engineGlow(0, r * 0.5, r * 0.22, palette.rim)
      break
    }
    case 1: {
      ctx.beginPath()
      ctx.moveTo(0, -r * 0.6)
      ctx.lineTo(r * 0.2, -r * 0.2)
      ctx.lineTo(r * 0.5, -r * 0.02)
      ctx.lineTo(r * 0.44, r * 0.36)
      ctx.lineTo(r * 0.16, r * 0.26)
      ctx.lineTo(r * 0.1, r * 0.48)
      ctx.lineTo(-r * 0.14, r * 0.48)
      ctx.lineTo(-r * 0.2, r * 0.18)
      ctx.lineTo(-r * 0.48, r * 0.28)
      ctx.lineTo(-r * 0.36, -r * 0.18)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      engineGlow(0, 0, r * 0.22, palette.rim)
      break
    }
    case 2: {
      ctx.beginPath()
      ctx.moveTo(0, -r * 0.62)
      ctx.lineTo(r * 0.5, r * 0.36)
      ctx.lineTo(r * 0.14, r * 0.22)
      ctx.lineTo(0, r * 0.42)
      ctx.lineTo(-r * 0.14, r * 0.22)
      ctx.lineTo(-r * 0.5, r * 0.36)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      engineGlow(-r * 0.18, r * 0.36, r * 0.18)
      engineGlow(r * 0.18, r * 0.36, r * 0.18)
      break
    }
    case 3: {
      ctx.beginPath()
      ctx.moveTo(0, -r * 0.66)
      ctx.lineTo(r * 0.18, -r * 0.22)
      ctx.lineTo(r * 0.6, r * 0.06)
      ctx.lineTo(r * 0.48, r * 0.44)
      ctx.lineTo(r * 0.2, r * 0.24)
      ctx.lineTo(r * 0.14, r * 0.52)
      ctx.lineTo(-r * 0.14, r * 0.52)
      ctx.lineTo(-r * 0.2, r * 0.24)
      ctx.lineTo(-r * 0.48, r * 0.44)
      ctx.lineTo(-r * 0.6, r * 0.06)
      ctx.lineTo(-r * 0.18, -r * 0.22)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      engineGlow(-r * 0.22, r * 0.44, r * 0.17)
      engineGlow(r * 0.22, r * 0.44, r * 0.17)
      break
    }
    case 4: {
      ctx.beginPath()
      ctx.moveTo(-r * 0.18, -r * 0.66)
      ctx.lineTo(-r * 0.06, -r * 0.28)
      ctx.lineTo(r * 0.06, -r * 0.28)
      ctx.lineTo(r * 0.18, -r * 0.66)
      ctx.lineTo(r * 0.3, -r * 0.22)
      ctx.lineTo(r * 0.52, r * 0.14)
      ctx.lineTo(r * 0.36, r * 0.5)
      ctx.lineTo(r * 0.14, r * 0.38)
      ctx.lineTo(0, r * 0.58)
      ctx.lineTo(-r * 0.14, r * 0.38)
      ctx.lineTo(-r * 0.36, r * 0.5)
      ctx.lineTo(-r * 0.52, r * 0.14)
      ctx.lineTo(-r * 0.3, -r * 0.22)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      engineGlow(0, r * 0.56, r * 0.2)
      break
    }
    case 5: {
      ctx.beginPath()
      ctx.moveTo(0, -r * 0.68)
      ctx.lineTo(r * 0.24, -r * 0.38)
      ctx.lineTo(r * 0.28, -r * 0.08)
      ctx.lineTo(r * 0.6, r * 0.08)
      ctx.lineTo(r * 0.5, r * 0.36)
      ctx.lineTo(r * 0.26, r * 0.32)
      ctx.lineTo(r * 0.2, r * 0.58)
      ctx.lineTo(-r * 0.2, r * 0.58)
      ctx.lineTo(-r * 0.26, r * 0.32)
      ctx.lineTo(-r * 0.5, r * 0.36)
      ctx.lineTo(-r * 0.6, r * 0.08)
      ctx.lineTo(-r * 0.28, -r * 0.08)
      ctx.lineTo(-r * 0.24, -r * 0.38)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      engineGlow(0, -r * 0.12, r * 0.18, palette.rim)
      break
    }
    case 6: {
      ctx.beginPath()
      ctx.moveTo(0, -r * 0.68)
      ctx.lineTo(r * 0.32, -r * 0.26)
      ctx.lineTo(r * 0.64, -r * 0.02)
      ctx.lineTo(r * 0.54, r * 0.32)
      ctx.lineTo(r * 0.32, r * 0.44)
      ctx.lineTo(r * 0.24, r * 0.6)
      ctx.lineTo(0, r * 0.48)
      ctx.lineTo(-r * 0.24, r * 0.6)
      ctx.lineTo(-r * 0.32, r * 0.44)
      ctx.lineTo(-r * 0.54, r * 0.32)
      ctx.lineTo(-r * 0.64, -r * 0.02)
      ctx.lineTo(-r * 0.32, -r * 0.26)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      engineGlow(0, r * 0.1, r * 0.2, palette.rim)
      break
    }
    case 7: {
      ctx.beginPath()
      ctx.moveTo(0, -r * 0.72)
      ctx.lineTo(r * 0.22, -r * 0.52)
      ctx.lineTo(r * 0.34, -r * 0.26)
      ctx.lineTo(r * 0.58, -r * 0.16)
      ctx.lineTo(r * 0.64, r * 0.16)
      ctx.lineTo(r * 0.44, r * 0.42)
      ctx.lineTo(r * 0.36, r * 0.62)
      ctx.lineTo(r * 0.14, r * 0.52)
      ctx.lineTo(0, r * 0.64)
      ctx.lineTo(-r * 0.14, r * 0.52)
      ctx.lineTo(-r * 0.36, r * 0.62)
      ctx.lineTo(-r * 0.44, r * 0.42)
      ctx.lineTo(-r * 0.64, r * 0.16)
      ctx.lineTo(-r * 0.58, -r * 0.16)
      ctx.lineTo(-r * 0.34, -r * 0.26)
      ctx.lineTo(-r * 0.22, -r * 0.52)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      engineGlow(0, -r * 0.06, r * 0.22, palette.rim)
      break
    }
    case 8: {
      ctx.beginPath()
      ctx.moveTo(-r * 0.26, -r * 0.7)
      ctx.lineTo(r * 0.26, -r * 0.7)
      ctx.lineTo(r * 0.46, -r * 0.42)
      ctx.lineTo(r * 0.62, -r * 0.12)
      ctx.lineTo(r * 0.6, r * 0.38)
      ctx.lineTo(r * 0.36, r * 0.64)
      ctx.lineTo(-r * 0.36, r * 0.64)
      ctx.lineTo(-r * 0.6, r * 0.38)
      ctx.lineTo(-r * 0.62, -r * 0.12)
      ctx.lineTo(-r * 0.46, -r * 0.42)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      engineGlow(0, 0, r * 0.24, palette.rim)
      break
    }
    case 9: {
      ctx.beginPath()
      ctx.moveTo(0, -r * 0.72)
      ctx.lineTo(r * 0.34, -r * 0.46)
      ctx.lineTo(r * 0.72, -r * 0.12)
      ctx.lineTo(r * 0.66, r * 0.24)
      ctx.lineTo(r * 0.42, r * 0.18)
      ctx.lineTo(r * 0.36, r * 0.6)
      ctx.lineTo(0, r * 0.44)
      ctx.lineTo(-r * 0.36, r * 0.6)
      ctx.lineTo(-r * 0.42, r * 0.18)
      ctx.lineTo(-r * 0.66, r * 0.24)
      ctx.lineTo(-r * 0.72, -r * 0.12)
      ctx.lineTo(-r * 0.34, -r * 0.46)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      engineGlow(0, -r * 0.06, r * 0.28, palette.rim)
      break
    }
    case 10:
    default: {
      ctx.beginPath()
      ctx.moveTo(0, -r * 0.72)
      ctx.bezierCurveTo(r * 0.56, -r * 0.7, r * 0.74, -r * 0.26, r * 0.54, r * 0.04)
      ctx.lineTo(r * 0.62, r * 0.34)
      ctx.lineTo(r * 0.34, r * 0.44)
      ctx.lineTo(r * 0.26, r * 0.68)
      ctx.lineTo(0, r * 0.58)
      ctx.lineTo(-r * 0.26, r * 0.68)
      ctx.lineTo(-r * 0.34, r * 0.44)
      ctx.lineTo(-r * 0.62, r * 0.34)
      ctx.lineTo(-r * 0.54, r * 0.04)
      ctx.bezierCurveTo(-r * 0.74, -r * 0.26, -r * 0.56, -r * 0.7, 0, -r * 0.72)
      ctx.closePath()
      const hullGrad = ctx.createLinearGradient(0, -r * 0.72, 0, r * 0.68)
      hullGrad.addColorStop(0, '#fffbeb')
      hullGrad.addColorStop(0.45, '#fde68a')
      hullGrad.addColorStop(1, '#d97706')
      ctx.fillStyle = hullGrad
      ctx.fill()
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = Math.max(1.6, r * 0.032)
      ctx.stroke()
      engineGlow(0, -r * 0.16, r * 0.36, '#facc15')
      break
    }
  }

  ctx.restore()
}

/**
 * 绘制完整的“发光圆形力场护盾 + 官方真实舰船 3D 渲染图（或矢量兜底）”
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} tier
 * @param {number} x
 * @param {number} y
 * @param {number} radius
 * @param {{ angle?: number, showLabel?: boolean, pulse?: number, factionId?: string }} [options]
 */
export function drawShipBubble(ctx, tier, x, y, radius, options = {}) {
  const { angle = 0, showLabel = true, pulse = 0, factionId = activeFactionId } = options
  const ship = getFactionShipConfig(tier, factionId)
  const palette = ship.shield
  const assetEntry = shipAssetCache.get(getAssetKey(ship.factionId, tier))
  const hasRealImage = Boolean(assetEntry && assetEntry.status === 'loaded' && assetEntry.img)

  ctx.save()
  ctx.translate(x, y)

  // 1. 外层力场辉光
  const outerGlowRadius = radius * (tier === TITAN_TIER ? 1.18 : 1.12)
  const outerGrad = ctx.createRadialGradient(0, 0, radius * 0.72, 0, 0, outerGlowRadius)
  outerGrad.addColorStop(0, 'rgba(0, 0, 0, 0)')
  outerGrad.addColorStop(0.55, palette.glow.replace(/[\d.]+\)$/, '0.34)'))
  outerGrad.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = outerGrad
  ctx.beginPath()
  ctx.arc(0, 0, outerGlowRadius, 0, Math.PI * 2)
  ctx.fill()

  // 2. 圆形护盾底层渐变
  const bodyGrad = ctx.createRadialGradient(
    -radius * 0.28,
    -radius * 0.3,
    radius * 0.08,
    0,
    0,
    radius
  )
  bodyGrad.addColorStop(0, palette.mid)
  bodyGrad.addColorStop(0.58, palette.core)
  bodyGrad.addColorStop(0.88, palette.mid)
  bodyGrad.addColorStop(1, palette.rim)

  ctx.fillStyle = bodyGrad
  ctx.beginPath()
  ctx.arc(0, 0, radius - 0.8, 0, Math.PI * 2)
  ctx.fill()

  // 3. 舰船主体：优先绘制真实 EVE 官方 3D 舰船渲染图，未就绪/离线时回退矢量剪影
  if (hasRealImage && assetEntry.img) {
    ctx.save()
    ctx.beginPath()
    ctx.arc(0, 0, radius - 2.2, 0, Math.PI * 2)
    ctx.clip()

    ctx.rotate(angle)
    // 适度放大 256px 渲染图，让真实舰体饱满呈现于圆形护盾中央
    const drawSize = radius * 2.02
    ctx.drawImage(assetEntry.img, -drawSize / 2, -drawSize / 2, drawSize, drawSize)
    ctx.restore()

    // 边缘力场色环融合遮罩：保留舰体高对比清晰度，同时让蓝→青→紫→金等级护盾一眼可辨
    ctx.save()
    ctx.beginPath()
    ctx.arc(0, 0, radius - 1.5, 0, Math.PI * 2)
    ctx.clip()
    const shieldTint = ctx.createRadialGradient(0, 0, radius * 0.45, 0, 0, radius)
    shieldTint.addColorStop(0, 'rgba(0, 0, 0, 0)')
    shieldTint.addColorStop(0.74, palette.core + '38')
    shieldTint.addColorStop(0.92, palette.mid + 'b8')
    shieldTint.addColorStop(1, palette.rim)
    ctx.fillStyle = shieldTint
    ctx.fillRect(-radius, -radius, radius * 2, radius * 2)
    ctx.restore()
  } else {
    // 兜底矢量模式：护盾内部同心网格 + 矢量飞船剪影
    ctx.save()
    ctx.beginPath()
    ctx.arc(0, 0, radius - 2, 0, Math.PI * 2)
    ctx.clip()
    ctx.strokeStyle = palette.rim
    ctx.globalAlpha = tier >= 8 ? 0.16 : 0.1
    ctx.lineWidth = Math.max(0.8, radius * 0.018)
    const ringStep = Math.max(10, radius * 0.34)
    for (let rad = ringStep; rad < radius; rad += ringStep) {
      ctx.beginPath()
      ctx.arc(0, 0, rad, 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.restore()

    ctx.save()
    ctx.rotate(angle)
    drawShipSilhouette(ctx, tier, radius * 0.86, palette)
    ctx.restore()
  }

  // 4. 护盾发光边界环（泰坦额外加厚圣辉金边）
  ctx.save()
  ctx.strokeStyle = palette.rim
  ctx.lineWidth = Math.max(2, radius * (tier === TITAN_TIER ? 0.056 : 0.05))
  ctx.shadowColor = palette.glow
  ctx.shadowBlur = tier === TITAN_TIER ? 16 : 9
  ctx.beginPath()
  ctx.arc(0, 0, radius - ctx.lineWidth * 0.5, 0, Math.PI * 2)
  ctx.stroke()
  ctx.restore()

  // 上方玻璃力场高光月牙
  ctx.save()
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.56)'
  ctx.lineWidth = Math.max(1.4, radius * 0.044)
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.arc(0, 0, radius * 0.85, -Math.PI * 0.78, -Math.PI * 0.35)
  ctx.stroke()
  ctx.restore()

  // 泰坦脉冲外环微光
  if (tier === TITAN_TIER && pulse > 0) {
    ctx.save()
    ctx.strokeStyle = `rgba(254, 240, 138, ${0.25 + 0.35 * pulse})`
    ctx.lineWidth = 2.5
    ctx.beginPath()
    ctx.arc(0, 0, radius + 3 + pulse * 4, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }

  // 5. 可选底部直立标签
  if (showLabel && radius >= 28) {
    const label = radius >= 50 ? ship.hullShort : `L${ship.level}`
    const fontSize = Math.max(9, Math.min(13, Math.round(radius * 0.2)))
    ctx.save()
    ctx.font = `700 ${fontSize}px "JetBrains Mono", "Cascadia Mono", Consolas, monospace`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const tagY = radius * 0.66
    const metrics = ctx.measureText(label)
    const padX = 5
    const boxW = metrics.width + padX * 2
    const boxH = fontSize + 4
    ctx.fillStyle = 'rgba(3, 9, 22, 0.78)'
    ctx.beginPath()
    ctx.roundRect(-boxW / 2, tagY - boxH / 2, boxW, boxH, boxH / 2)
    ctx.fill()
    ctx.strokeStyle = palette.rim
    ctx.lineWidth = 0.9
    ctx.stroke()
    ctx.fillStyle = tier === TITAN_TIER ? '#fef08a' : '#f8fafc'
    ctx.fillText(label, 0, tagY + 0.5)
    ctx.restore()
  }

  ctx.restore()
}

/**
 * 获取或生成当前阵营的离屏高清精灵缓存
 * @param {number} tier
 * @param {number} dpr
 * @param {string} [factionId]
 * @returns {{ canvas: HTMLCanvasElement, logicalSize: number }}
 */
export function getCachedShipSprite(tier, dpr = 2, factionId = activeFactionId) {
  const safeDpr = Math.min(3, Math.max(1, Math.round(dpr * 2) / 2))
  const key = `${factionId}:${tier}@${safeDpr}`
  const ship = getFactionShipConfig(tier, factionId)
  const pad = Math.ceil(ship.radius * 0.3)
  const logicalSize = (ship.radius + pad) * 2

  const existing = spriteCanvasCache.get(key)
  if (existing) {
    return { canvas: existing, logicalSize }
  }

  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(logicalSize * safeDpr)
  canvas.height = Math.ceil(logicalSize * safeDpr)
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.scale(safeDpr, safeDpr)
    drawShipBubble(ctx, tier, logicalSize / 2, logicalSize / 2, ship.radius, {
      angle: 0,
      showLabel: false,
      factionId,
    })
  }
  spriteCanvasCache.set(key, canvas)
  return { canvas, logicalSize }
}

/**
 * 渲染当前阵营任意舰船图标为 PNG DataURL（用于 HUD 预览、进化图鉴、Killmail 战损弹窗）
 * @param {number} tier
 * @param {number} [size=72]
 * @param {string} [factionId]
 * @returns {string}
 */
export function renderShipIconDataUrl(tier, size = 72, factionId = activeFactionId) {
  const key = `${factionId}:${tier}_${size}`
  if (iconDataUrlCache.has(key)) {
    return iconDataUrlCache.get(key)
  }
  if (typeof document === 'undefined') return ''
  const canvas = document.createElement('canvas')
  const dpr = 2
  canvas.width = size * dpr
  canvas.height = size * dpr
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''
  ctx.scale(dpr, dpr)
  drawShipBubble(ctx, tier, size / 2, size / 2, size * 0.42, {
    angle: 0,
    showLabel: false,
    factionId,
  })
  try {
    const url = canvas.toDataURL('image/png')
    iconDataUrlCache.set(key, url)
    return url
  } catch {
    return ''
  }
}

/** 结算卡片单独展示完整舰船，跳过战场护盾与圆形裁剪。 */
export function getSettlementShipImage(tier, factionId = activeFactionId) {
  const ship = getFactionShipConfig(tier, factionId)
  const asset = shipAssetCache.get(getAssetKey(ship.factionId, tier))
  if (asset?.img) return asset.img.src

  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 192
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''
  ctx.translate(96, 96)
  drawShipSilhouette(ctx, tier, 84, ship.shield)
  return canvas.toDataURL()
}
