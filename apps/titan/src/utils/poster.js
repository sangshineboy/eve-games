/**
 * 纯前端 Canvas 竖版战损海报生成器（750 x 1220 高清 PNG）
 *
 * 将本局最终游戏画面缩略图 + 泰坦数 + 舰队总估值 + 最高舰船图标 + 网站域名水印
 * 合成为适合 QQ 群直接发送的高仿 EVE Killmail 战损图。
 */
import {
  DEFAULT_DIFFICULTY_ID,
  DEFAULT_FACTION_ID,
  GAME_CONFIG,
  TITAN_FLEET_LIMIT,
  getDifficultyMode,
  getFactionShipConfig,
} from '../config/ships.js'
import { drawShipBubble } from '../game/shipSprites.js'
import { formatEveTimestamp, formatIsk } from './format.js'

const POSTER_W = 750
const POSTER_H = 1220

function getCommanderTitle(titanCount, maxTier) {
  if (titanCount >= TITAN_FLEET_LIMIT) return '新伊甸满编泰坦总司令'
  if (titanCount >= 3) return '新伊甸超级舰队大元帅'
  if (titanCount >= 2) return '旗舰编队总司令'
  if (titanCount === 1) return '泰坦级认证舰长'
  if (maxTier >= 8) return '低安旗舰诱导官'
  if (maxTier >= 6) return '主力会战指挥官'
  if (maxTier >= 4) return '高安护航老油条'
  return '吉他门口脆皮蛋农'
}

function getHeadline(titanCount) {
  if (titanCount >= 2) return '泰坦编队惨遭百人强拆党围剿'
  if (titanCount === 1) return '手搓泰坦在吉他门口壮烈殉爆'
  return '你的舰队在吉他门口惨遭强拆'
}

/**
 * 获取当前站点域名水印文本
 */
export function resolveSiteWatermark() {
  if (typeof window === 'undefined') return GAME_CONFIG.DEFAULT_WATERMARK
  const { hostname, pathname } = window.location
  if (!hostname || hostname === '127.0.0.1' || hostname === 'localhost') {
    return GAME_CONFIG.DEFAULT_WATERMARK
  }
  const cleanPath = pathname.replace(/\/index\.html$/, '').replace(/\/$/, '')
  return `${hostname}${cleanPath}`
}

/**
 * 合成高仿 EVE Killmail 竖版 PNG 战损图
 * @param {{
 *   boardCanvas?: HTMLCanvasElement | null,
 *   summary: { score: number, titanCount: number, maxTier: number, fleetFull?: boolean, mergeCount?: number },
 *   bestRecord?: { bestScore: number, bestTitans: number },
 *   watermark?: string,
 * }} options
 * @returns {string} PNG Data URL
 */
export function generateKillmailPoster(options) {
  const {
    boardCanvas,
    summary,
    bestRecord,
    factionId = DEFAULT_FACTION_ID,
    watermark = resolveSiteWatermark(),
    format = 'image/png',
    quality,
  } = options
  const canvas = document.createElement('canvas')
  canvas.width = POSTER_W
  canvas.height = POSTER_H
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''

  const highestShip = getFactionShipConfig(summary.maxTier, factionId)
  const diffMode = getDifficultyMode(summary.difficultyId || DEFAULT_DIFFICULTY_ID)
  const commanderTitle = getCommanderTitle(summary.titanCount, summary.maxTier)
  const headline = summary.fleetFull ? "恭喜你合成满编泰坦舰队！" : getHeadline(summary.titanCount)

  // 1. 深空底色
  const bg = ctx.createLinearGradient(0, 0, 0, POSTER_H)
  bg.addColorStop(0, '#040814')
  bg.addColorStop(0.5, '#08142b')
  bg.addColorStop(1, '#040915')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, POSTER_W, POSTER_H)

  // 顶部金色/红色光晕
  const glow = ctx.createRadialGradient(POSTER_W / 2, 130, 30, POSTER_W / 2, 130, 460)
  glow.addColorStop(
    0,
    summary.titanCount > 0 ? 'rgba(250, 204, 21, 0.2)' : 'rgba(239, 68, 68, 0.2)'
  )
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, POSTER_W, 560)

  // 微妙战术网格
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.05)'
  ctx.lineWidth = 1
  ctx.beginPath()
  for (let x = 30; x < POSTER_W; x += 30) {
    ctx.moveTo(x, 0)
    ctx.lineTo(x, POSTER_H)
  }
  for (let y = 30; y < POSTER_H; y += 30) {
    ctx.moveTo(0, y)
    ctx.lineTo(POSTER_W, y)
  }
  ctx.stroke()

  // 外框HUD线
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)'
  ctx.lineWidth = 2
  ctx.strokeRect(24, 24, POSTER_W - 48, POSTER_H - 48)

  // 四个发光角标
  const corners = [
    [24, 24, 1, 1],
    [POSTER_W - 24, 24, -1, 1],
    [24, POSTER_H - 24, 1, -1],
    [POSTER_W - 24, POSTER_H - 24, -1, -1],
  ]
  ctx.strokeStyle = summary.titanCount > 0 ? '#facc15' : '#38bdf8'
  ctx.lineWidth = 4
  for (const [cx, cy, dx, dy] of corners) {
    ctx.beginPath()
    ctx.moveTo(cx + dx * 28, cy)
    ctx.lineTo(cx, cy)
    ctx.lineTo(cx, cy + dy * 28)
    ctx.stroke()
  }

  // 2. Killmail 顶部栏
  ctx.fillStyle = summary.titanCount > 0 ? 'rgba(180, 83, 9, 0.34)' : 'rgba(153, 27, 27, 0.36)'
  ctx.fillRect(42, 44, POSTER_W - 84, 52)
  ctx.strokeStyle = summary.titanCount > 0 ? '#f59e0b' : '#ef4444'
  ctx.lineWidth = 1.5
  ctx.strokeRect(42, 44, POSTER_W - 84, 52)

  ctx.fillStyle = summary.titanCount > 0 ? '#fde047' : '#fca5a5'
  ctx.font = '700 22px "JetBrains Mono", Consolas, monospace'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText(summary.fleetFull ? 'VICTORY // 舰队满编' : 'EVE KILL REPORT // 合成大泰坦', 60, 70)

  ctx.fillStyle = '#94a3b8'
  ctx.font = '600 18px "JetBrains Mono", Consolas, monospace'
  ctx.textAlign = 'right'
  ctx.fillText(formatEveTimestamp(), POSTER_W - 60, 70)

  // 主标题与星系定位
  ctx.fillStyle = '#f8fafc'
  ctx.font = '800 36px "Microsoft YaHei", "PingFang SC", system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText(headline, POSTER_W / 2, 146)

  ctx.fillStyle = '#38bdf8'
  ctx.font = '600 19px "JetBrains Mono", "Microsoft YaHei", sans-serif'
  ctx.fillText(
    `吉他 (Jita 0.9) · ${diffMode.name} · 称号：${commanderTitle}`,
    POSTER_W / 2,
    190
  )

  // 3. 最终游戏战局缩略图框
  const frameW = 368
  const frameH = 544
  const frameX = (POSTER_W - frameW) / 2
  const frameY = 224

  ctx.save()
  ctx.fillStyle = '#040915'
  ctx.shadowColor = 'rgba(56, 189, 248, 0.35)'
  ctx.shadowBlur = 24
  ctx.beginPath()
  ctx.roundRect(frameX - 6, frameY - 6, frameW + 12, frameH + 12, 14)
  ctx.fill()
  ctx.restore()

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.7)'
  ctx.lineWidth = 2.2
  ctx.beginPath()
  ctx.roundRect(frameX - 6, frameY - 6, frameW + 12, frameH + 12, 14)
  ctx.stroke()

  if (boardCanvas && boardCanvas.width > 0 && boardCanvas.height > 0) {
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(frameX, frameY, frameW, frameH, 10)
    ctx.clip()
    ctx.drawImage(boardCanvas, frameX, frameY, frameW, frameH)
    ctx.restore()
  }

  // 缩略图右上角角标（展示当前游玩版本号；作弊体验局自动追加醒目标识）
  const versionBadge = summary.versionTag || 'v2.0'
  const badgeText = summary.isCheatRun ? `VER ${versionBadge} · 作弊体验` : `VER ${versionBadge}`
  const badgeW = summary.isCheatRun ? 226 : 142
  ctx.fillStyle = summary.isCheatRun ? 'rgba(69, 10, 10, 0.92)' : 'rgba(3, 9, 22, 0.86)'
  ctx.beginPath()
  ctx.roundRect(frameX + frameW - badgeW - 12, frameY + 12, badgeW, 30, 6)
  ctx.fill()
  ctx.strokeStyle = summary.isCheatRun ? '#f87171' : '#f59e0b'
  ctx.lineWidth = 1.4
  ctx.stroke()
  ctx.fillStyle = summary.isCheatRun ? '#fecaca' : '#fde68a'
  ctx.font = '700 15px "JetBrains Mono", Consolas, monospace'
  ctx.textAlign = 'center'
  ctx.fillText(badgeText, frameX + frameW - badgeW / 2 - 12, frameY + 28)

  // 4. KM 战损核心数据卡片
  const cardX = 48
  const cardY = 796
  const cardW = POSTER_W - 96
  const cardH = 294

  ctx.fillStyle = 'rgba(8, 18, 38, 0.92)'
  ctx.beginPath()
  ctx.roundRect(cardX, cardY, cardW, cardH, 16)
  ctx.fill()
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)'
  ctx.lineWidth = 2
  ctx.stroke()

  // 左侧：最高合成舰船徽章（同步当前阵营皮肤真实舰船渲染图）
  drawShipBubble(ctx, summary.maxTier, cardX + 114, cardY + 124, 68, {
    angle: 0,
    showLabel: false,
    pulse: summary.titanCount > 0 ? 0.6 : 0,
    factionId,
  })

  ctx.fillStyle = '#94a3b8'
  ctx.font = '600 18px "Microsoft YaHei", sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText(`最高合成 · ${highestShip.factionName}`, cardX + 114, cardY + 220)

  ctx.fillStyle = highestShip.shield.rim
  ctx.font = '800 23px "Microsoft YaHei", sans-serif'
  ctx.fillText(`Lv.${highestShip.level} ${highestShip.hullShort}`, cardX + 114, cardY + 254)

  // 竖分隔线
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(cardX + 228, cardY + 28)
  ctx.lineTo(cardX + 228, cardY + cardH - 28)
  ctx.stroke()

  // 右侧：本局泰坦数 + 总估值 + 历史最佳
  const infoX = cardX + 258
  ctx.textAlign = 'left'

  ctx.fillStyle = '#94a3b8'
  ctx.font = '600 20px "Microsoft YaHei", sans-serif'
  ctx.fillText('本局合出泰坦数', infoX, cardY + 52)

  ctx.fillStyle = summary.titanCount > 0 ? '#facc15' : '#e2e8f0'
  ctx.font = '800 44px "JetBrains Mono", Consolas, monospace'
  ctx.fillText(`${summary.titanCount} 艘`, infoX, cardY + 102)

  ctx.fillStyle = '#94a3b8'
  ctx.font = '600 20px "Microsoft YaHei", sans-serif'
  ctx.fillText('舰队总估值（EST. VALUE）', infoX, cardY + 158)

  ctx.fillStyle = '#38bdf8'
  ctx.font = '800 36px "JetBrains Mono", Consolas, monospace'
  ctx.fillText(formatIsk(summary.score), infoX, cardY + 206)

  if (bestRecord) {
    ctx.fillStyle = '#cbd5e1'
    ctx.font = '600 18px "JetBrains Mono", "Microsoft YaHei", sans-serif'
    ctx.fillText(
      `最多 ${bestRecord.bestTitans} 艘泰坦 · 最高估值 ${formatIsk(bestRecord.bestScore)}`,
      infoX,
      cardY + 258
    )
  }

  // 5. 底部网站域名水印与引流语
  ctx.fillStyle = '#64748b'
  ctx.font = '600 18px "Microsoft YaHei", sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText('谁说高安不能手搓泰坦？打开链接接受挑战', POSTER_W / 2, 1134)

  ctx.fillStyle = '#38bdf8'
  ctx.font = '700 22px "JetBrains Mono", Consolas, monospace'
  ctx.fillText(`⚡ ${watermark}`, POSTER_W / 2, 1170)

  return typeof quality === 'number'
    ? canvas.toDataURL(format, quality)
    : canvas.toDataURL(format)
}

/**
 * 触发浏览器下载生成的战损海报 PNG
 * @param {string} dataUrl
 * @param {string} [filename]
 */
export function downloadPoster(dataUrl, filename = 'eve-titan-killmail.png') {
  if (!dataUrl || typeof document === 'undefined') return
  const link = document.createElement('a')
  link.href = dataUrl
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
}
