/**
 * 无后端 QQ 群裂变分享与 URL 挑战参数工具（复用 @eve-games/shared 通用编解码与剪贴板能力）
 */
import {
  copyToClipboard,
  decodeBase64Payload,
  encodeBase64Payload,
  formatIsk,
} from '@eve-games/shared'
import {
  DEFAULT_DIFFICULTY_ID,
  SHIPS,
  TITAN_FLEET_LIMIT,
  getDifficultyMode,
  getShipConfig,
} from '../config/ships.js'
import { getGameVersion } from '../config/versions.js'

export { copyToClipboard }

/**
 * 将战绩编码为 URL-safe Base64 字符串
 * @param {{ t: number, s: number, m: number, d?: string }} payload
 * @returns {string}
 */
export function encodeChallenge(payload) {
  const clean = {
    t: Math.max(0, Math.min(999, Math.floor(Number(payload.t) || 0))),
    s: Math.max(0, Math.min(1e15, Math.round(Number(payload.s) || 0))),
    m: Math.max(0, Math.min(SHIPS.length - 1, Math.floor(Number(payload.m) || 0))),
  }
  if (payload.d && payload.d !== DEFAULT_DIFFICULTY_ID) {
    clean.d = getDifficultyMode(payload.d).id
  }
  if (typeof payload.v === 'string' && payload.v) {
    clean.v = getGameVersion(payload.v).id
  }
  if (payload.c) {
    clean.c = 1
  }
  return encodeBase64Payload(clean)
}

/**
 * 从 URL query string（`?c=...`）或裸编码串解码挑战数据
 * @param {string} searchOrCode
 * @returns {{ t: number, s: number, m: number, d: string, v?: string, c?: boolean } | null}
 */
export function decodeChallenge(searchOrCode) {
  const parsed = decodeBase64Payload(searchOrCode, 'c')
  if (!parsed) return null

  const t = Number(parsed.t)
  const s = Number(parsed.s)
  const m = Number(parsed.m)
  if (!Number.isFinite(t) || !Number.isFinite(s) || !Number.isFinite(m)) return null
  if (t < 0 || s < 0 || m < 0 || m >= SHIPS.length) return null

  const decoded = {
    t: Math.floor(t),
    s: Math.round(s),
    m: Math.floor(m),
    d: getDifficultyMode(typeof parsed.d === 'string' ? parsed.d : DEFAULT_DIFFICULTY_ID).id,
  }
  if (typeof parsed.v === 'string' && parsed.v) {
    decoded.v = getGameVersion(parsed.v).id
  }
  if (parsed.c === 1 || parsed.c === true) {
    decoded.c = true
  }
  return decoded
}

/**
 * 拼接带 `?c=...` 挑战参数的完整分享链接（自动兼容根路径与 `/titan/` 子路径）
 * @param {{ titanCount: number, score: number, maxTier: number, difficultyId?: string, versionId?: string, isCheatRun?: boolean }} summary
 * @param {string} [baseHref]
 * @returns {string}
 */
export function buildChallengeUrl(summary, baseHref) {
  const code = encodeChallenge({
    t: summary.titanCount,
    s: summary.score,
    m: summary.maxTier,
    d: summary.difficultyId,
    v: summary.versionId,
    c: summary.isCheatRun ? 1 : 0,
  })
  const fallbackHref =
    typeof window !== 'undefined'
      ? window.location.href
      : 'https://games.xn--eve-0i3e503eduh.top/titan/'
  const url = new URL(baseHref || fallbackHref)
  url.search = ''
  url.hash = ''
  url.searchParams.set('c', code)
  return url.toString()
}

/**
 * 顶部挑衅横幅文案
 * @param {{ t: number, s: number, m: number, d?: string }} challenge
 */
export function buildChallengeBannerText(challenge) {
  const iskText = formatIsk(challenge.s)
  const verTag = challenge.v ? `[${getGameVersion(challenge.v).tag}]` : ''
  const diffTag =
    challenge.d && challenge.d !== DEFAULT_DIFFICULTY_ID
      ? `（${getDifficultyMode(challenge.d).name}）`
      : ''
  const cheatTag = challenge.c ? '【作弊体验模式】' : ''
  if (challenge.t >= TITAN_FLEET_LIMIT) {
    return `群友向你发起挑战${verTag}${diffTag}${cheatTag}：TA 刚刚合出了 ${TITAN_FLEET_LIMIT} 艘满编泰坦舰队（估值 ${iskText}），你能追平满编或超越估值吗？`
  }
  return `群友向你发起挑战${verTag}${diffTag}${cheatTag}：TA 刚刚合出了 ${challenge.t} 艘泰坦（估值 ${iskText}），你能打败 TA 吗？`
}

/**
 * 根据本局成绩生成 Emoji 舰队排面条
 * @param {number} titanCount
 * @param {number} maxTier
 */
export function buildFleetEmojiLine(titanCount, maxTier) {
  if (titanCount >= TITAN_FLEET_LIMIT) {
    return `【满编泰坦舰队】👑×${titanCount} 🌟⚓🛡️🏆`
  }
  if (titanCount >= 2) {
    const crowns = '👑'.repeat(Math.min(5, titanCount))
    return `【旗舰编队】${crowns}${titanCount > 5 ? `×${titanCount}` : ''} 🌟⚓🛡️`
  }
  if (titanCount === 1) {
    return '【泰坦成型】🥚🛸🚀💠🛡️⚓🌟👑'
  }
  const clampedMax = Math.max(0, Math.min(SHIPS.length - 1, maxTier))
  const start = Math.max(0, clampedMax - 4)
  const line = SHIPS.slice(start, clampedMax + 1)
    .map((s) => s.emoji)
    .join('')
  return `【舰队排面】${line} 💥`
}

/**
 * 生成分级 QQ 群战绩分享文案（严格按 0 艘 / 1 艘 / 2 艘及以上三档区分）
 * @param {{ titanCount: number, score: number, maxTier: number, shareUrl: string, fleetFull?: boolean, difficultyId?: string }} data
 * @returns {string}
 */
export function buildShareText(data) {
  const titanCount = Math.max(0, Math.floor(data.titanCount || 0))
  const maxShip = getShipConfig(data.maxTier)
  const iskText = formatIsk(data.score)
  const emojiLine = buildFleetEmojiLine(titanCount, data.maxTier)
  const link = data.shareUrl
  const verLabel = data.versionTag || (data.versionId ? getGameVersion(data.versionId).tag : '')
  const modeTag =
    (verLabel ? `[${verLabel}]` : '') +
    (data.difficultyId && data.difficultyId !== DEFAULT_DIFFICULTY_ID
      ? `（${getDifficultyMode(data.difficultyId).name}）`
      : '') +
    (data.isCheatRun ? '【作弊体验模式】' : '')

  if (titanCount === 0) {
    return (
      `我在《合成大泰坦》${modeTag}里连泰坦影子都没见着就在吉他门口爆蛋了，最高只合到【${maxShip.name}】，估值 ${iskText}，谁来替我报仇？\n` +
      `${emojiLine}\n` +
      `👉 ${link}`
    )
  }

  if (titanCount === 1) {
    return (
      `我在《合成大泰坦》${modeTag}里硬生生手搓出了 1 艘泰坦！总估值 ${iskText}，服不服？来试试你能合几艘\n` +
      `${emojiLine}\n` +
      `👉 ${link}`
    )
  }

  if (data.fleetFull || titanCount >= TITAN_FLEET_LIMIT) {
    return (
      `🏆 我在《合成大泰坦》${modeTag}里肝出了 ${TITAN_FLEET_LIMIT} 艘满编泰坦舰队，达成新伊甸舰队上限通关！（总估值 ${iskText}）谁还能来碰一碰？\n` +
      `${emojiLine}\n` +
      `👉 ${link}`
    )
  }

  return (
    `我在《合成大泰坦》${modeTag}里攒出了 ${titanCount} 艘泰坦，旗舰编队已成型（总估值 ${iskText}），谁来碰一碰？\n` +
    `${emojiLine}\n` +
    `👉 ${link}`
  )
}
