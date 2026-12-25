/**
 * @eve-games/shared - 跨游戏同域 localStorage 命名空间与大厅战绩墙摘要协议
 *
 * 所有小游戏共享同一域名（games.xn--eve-0i3e503eduh.top），
 * 通过统一的大厅摘要键 `eve_games_hub_summary_v1`，无需后端即可在游戏大厅首页展示各款小游戏的个人战绩墙。
 */

export const HUB_SUMMARY_STORAGE_KEY = 'eve_games_hub_summary_v1'
export const SHARED_MUTE_STORAGE_KEY = 'eve_games_muted_v1'

/**
 * 安全读取 JSON 格式的 localStorage 数据
 * @template T
 * @param {string} key
 * @param {T} fallback
 * @returns {T}
 */
export function readStorageJson(key, fallback) {
  try {
    if (typeof localStorage === 'undefined') return fallback
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    return JSON.parse(raw)
  } catch {
    return fallback
  }
}

/**
 * 安全写入 JSON 格式的 localStorage 数据
 * @param {string} key
 * @param {unknown} value
 */
export function writeStorageJson(key, value) {
  try {
    if (typeof localStorage === 'undefined') return false
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

/**
 * 读取所有小游戏写入到大厅战绩墙的摘要映射表
 * @returns {Record<string, {
 *   headline: string,
 *   detail?: string,
 *   totalPlays?: number,
 *   bestScore?: number,
 *   updatedAt?: string,
 * }>}
 */
export function loadAllGameHubSummaries() {
  const data = readStorageJson(HUB_SUMMARY_STORAGE_KEY, {})
  return data && typeof data === 'object' ? data : {}
}

/**
 * 写入单个小游戏的最新战绩摘要供大厅首页展示
 * @param {string} gameSlug 游戏唯一路由 slug（如 'titan'）
 * @param {{ headline: string, detail?: string, totalPlays?: number, bestScore?: number }} summary
 */
export function saveGameHubSummary(gameSlug, summary) {
  if (!gameSlug) return false
  const all = loadAllGameHubSummaries()
  all[gameSlug] = {
    headline: String(summary.headline || ''),
    detail: summary.detail ? String(summary.detail) : '',
    totalPlays: Math.max(0, Math.floor(Number(summary.totalPlays) || 0)),
    bestScore: Math.max(0, Number(summary.bestScore) || 0),
    updatedAt: new Date().toISOString(),
  }
  return writeStorageJson(HUB_SUMMARY_STORAGE_KEY, all)
}
