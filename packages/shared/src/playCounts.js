/**
 * @eve-games/shared - 全服游戏开局数统计模块（纯前端零后端）
 *
 * 原理：
 * - 复用 Vercount v2 接口，但采用独立的逻辑命名空间域名 `https://plays.games.xn--eve-0i3e503eduh.top/<slug>`，
 *   与站点主域名 `https://games.xn--eve-0i3e503eduh.top` 完全隔离，**绝不污染页脚的网站访问量（PV/UV）**。
 * - `page_pv` = 单款小游戏（如 `titan`）全服累计开局数
 * - `site_pv` = 合集内所有小游戏全服累计总开局数
 * - `site_uv` = 全服累计参与过游玩的独立玩家数
 * - 防刷与防污染机制：
 *   1. 由各游戏在“玩家真实开始操作（如投放第 1 艘船）”时才上报，光打开页面或未操作就重开不计局；
 *   2. 同一浏览器 15 秒内最多上报 1 次开局；
 *   3. 本地预览（localhost / 127.0.0.1）仅执行只读 GET 查询，绝不污染线上真实开局数；
 *   4. 支持 `?preview-counter` 参数离线预览示例数字。
 */
import { DEFAULT_OFFICIAL_ORIGIN, VERCOUNT_ENDPOINT } from './visitorCounts.js'

export const DEFAULT_PLAYS_NAMESPACE = 'https://plays.games.xn--eve-0i3e503eduh.top'

const PLAY_PLAYER_MARK_KEY = 'eve-games:play-player-counted:v1'
const PLAY_COOLDOWN_PREFIX = 'eve-games:play-last-report:'
const PLAY_COOLDOWN_MS = 15 * 1000

function validCount(value) {
  return Number.isSafeInteger(value) && value >= 0
}

export function getGamePlayCounterUrl(gameSlug, namespaceOrigin = DEFAULT_PLAYS_NAMESPACE) {
  const cleanSlug = String(gameSlug || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '')
  if (!cleanSlug) throw new Error('Invalid gameSlug')
  return `${namespaceOrigin.replace(/\/+$/, '')}/${cleanSlug}`
}

/**
 * 解析 Vercount 返回的全服开局统计载荷
 * @param {any} payload
 */
export function parsePlayCountResponse(payload) {
  const { status, data } = payload || {}
  if (
    status !== 'success' ||
    !validCount(data?.page_pv) ||
    !validCount(data?.site_pv) ||
    !validCount(data?.site_uv) ||
    data.page_pv > data.site_pv
  ) {
    throw new Error('Invalid play count payload')
  }
  return {
    gamePlays: data.page_pv,
    totalAllGamesPlays: data.site_pv,
    totalPlayers: data.site_uv,
  }
}

async function fetchJsonWithTimeout(url, options = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 5000)
  try {
    const res = await fetch(url, {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: controller.signal,
      ...options,
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.json()
  } finally {
    clearTimeout(timer)
  }
}

function safeGet(key) {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null
  } catch {
    return null
  }
}

function safeSet(key, value) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value)
    }
  } catch {
    // 隐私模式安全忽略
  }
}

/**
 * 只读获取某款游戏的全服开局数（与合集总开局数）
 * @param {string} gameSlug
 * @param {{ officialOrigin?: string, namespaceOrigin?: string }} [options]
 * @returns {Promise<{ gamePlays: number, totalAllGamesPlays: number, totalPlayers: number } | null>}
 */
export async function fetchGamePlayCount(gameSlug, options = {}) {
  if (typeof window === 'undefined') return null
  if (location.search.includes('preview-counter')) {
    return { gamePlays: 1284, totalAllGamesPlays: 1284, totalPlayers: 329 }
  }

  const officialOrigin = (options.officialOrigin || DEFAULT_OFFICIAL_ORIGIN).replace(/\/+$/, '')
  const isLoopback = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(location.hostname)
  const isOfficialSite = location.origin === officialOrigin
  if ((!isLoopback && !isOfficialSite) || !/^https?:$/.test(location.protocol)) {
    return null
  }

  try {
    const endpoint = new URL(VERCOUNT_ENDPOINT)
    endpoint.searchParams.set('url', getGamePlayCounterUrl(gameSlug, options.namespaceOrigin))
    const payload = await fetchJsonWithTimeout(endpoint.toString())
    return parsePlayCountResponse(payload)
  } catch {
    return null
  }
}

/**
 * 上报玩家真实开局（仅在正式线上域名且满足 15 秒防刷冷却时执行 POST；本地预览自动降级为只读 GET）
 * @param {string} gameSlug
 * @param {{ officialOrigin?: string, namespaceOrigin?: string }} [options]
 * @returns {Promise<{ gamePlays: number, totalAllGamesPlays: number, totalPlayers: number } | null>}
 */
export async function reportGamePlayStart(gameSlug, options = {}) {
  if (typeof window === 'undefined') return null
  if (location.search.includes('preview-counter')) {
    return { gamePlays: 1285, totalAllGamesPlays: 1285, totalPlayers: 329 }
  }

  const officialOrigin = (options.officialOrigin || DEFAULT_OFFICIAL_ORIGIN).replace(/\/+$/, '')
  const isOfficialSite = location.origin === officialOrigin
  const cooldownKey = `${PLAY_COOLDOWN_PREFIX}${gameSlug}`
  const lastTs = Number(safeGet(cooldownKey) || 0)
  const withinCooldown = Number.isFinite(lastTs) && Date.now() - lastTs < PLAY_COOLDOWN_MS

  if (!isOfficialSite || document.hidden || withinCooldown) {
    return fetchGamePlayCount(gameSlug, options)
  }

  try {
    const isNewUv = safeGet(PLAY_PLAYER_MARK_KEY) !== '1'
    const payload = await fetchJsonWithTimeout(VERCOUNT_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: getGamePlayCounterUrl(gameSlug, options.namespaceOrigin),
        isNewUv,
      }),
    })
    const parsed = parsePlayCountResponse(payload)
    safeSet(cooldownKey, String(Date.now()))
    safeSet(PLAY_PLAYER_MARK_KEY, '1')
    return parsed
  } catch {
    return fetchGamePlayCount(gameSlug, options)
  }
}
