/**
 * @eve-games/shared - 跨子域名主题同步模块（对齐站群 `eve_theme` Cookie 协议）
 *
 * 读取优先级：
 * 1. `eve_theme` Cookie（`dark` / `light`，在 `*.xn--eve-0i3e503eduh.top` 各子站间实时同步）
 * 2. 本机 `localStorage['eve-games:theme:v1']` 回退（兼容 localhost 与离线预览）
 * 3. 默认 `'dark'`（保留游戏大厅与《合成大泰坦》深空科幻默认体验；若已在主站选过浅色则自动沿用）
 */

export const THEME_COOKIE_NAME = 'eve_theme'
export const THEME_STORAGE_KEY = 'eve-games:theme:v1'
const COOKIE_MAX_AGE = 31536000
const SHARED_DOMAIN_RE = /(^|\.)(xn--eve-0i3e503eduh\.top|eve梗指南\.top)$/i

/**
 * 规范化主题字符串
 * @param {string | null | undefined} raw
 * @returns {'light' | 'dark' | null}
 */
export function parseThemeValue(raw) {
  if (!raw || typeof raw !== 'string') return null
  const normalized = raw.trim().replace(/^"+|"+$/g, '').toLowerCase()
  if (normalized === 'dark' || normalized === 'light') return normalized
  return null
}

/**
 * 从 Cookie 字符串提取 `eve_theme`
 * @param {string} [cookieStr]
 * @returns {'light' | 'dark' | null}
 */
export function readCookieTheme(cookieStr) {
  try {
    const source =
      typeof cookieStr === 'string'
        ? cookieStr
        : typeof document !== 'undefined'
          ? document.cookie
          : ''
    const match = source.match(/(?:^|;\s*)eve_theme=(dark|light)(?:;|$)/i)
    return parseThemeValue(match?.[1])
  } catch {
    return null
  }
}

/**
 * 读取当前同步主题（Cookie -> localStorage -> defaultTheme）
 * @param {'light' | 'dark'} [defaultTheme='dark']
 * @returns {'light' | 'dark'}
 */
export function readSyncedTheme(defaultTheme = 'dark') {
  const fromCookie = readCookieTheme()
  if (fromCookie) return fromCookie
  try {
    if (typeof localStorage !== 'undefined') {
      const fromStorage = parseThemeValue(localStorage.getItem(THEME_STORAGE_KEY))
      if (fromStorage) return fromStorage
    }
  } catch {
    // 隐私模式安全回退
  }
  return defaultTheme
}

/**
 * 持久化写入主题至 `localStorage` 与 `eve_theme` 跨子域 Cookie
 * @param {'light' | 'dark'} theme
 */
export function writeSyncedTheme(theme) {
  const valid = parseThemeValue(theme) || 'dark'
  try {
    if (typeof document !== 'undefined' && typeof window !== 'undefined') {
      const domainPart = SHARED_DOMAIN_RE.test(window.location.hostname)
        ? '; domain=.xn--eve-0i3e503eduh.top'
        : ''
      document.cookie = `${THEME_COOKIE_NAME}=${valid}${domainPart}; path=/; max-age=${COOKIE_MAX_AGE}; SameSite=Lax`
    }
  } catch {
    // 忽略 Cookie 写入限制
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(THEME_STORAGE_KEY, valid)
    }
  } catch {
    // 忽略存储限制
  }
  return valid
}

/**
 * 将主题状态应用到 `<html>` 节点与 `<meta name="theme-color">`
 * @param {'light' | 'dark'} theme
 */
export function applyThemeToDocument(theme) {
  if (typeof document === 'undefined') return
  const valid = parseThemeValue(theme) || 'dark'
  document.documentElement.dataset.theme = valid
  document.documentElement.classList.toggle('dark', valid === 'dark')
  document.documentElement.classList.toggle('light', valid === 'light')
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) {
    meta.setAttribute('content', valid === 'dark' ? '#040814' : '#f1f5f9')
  }
}

/**
 * 初始化并监听跨标签/跨子域主题同步（`pageshow`、`storage`、`visibilitychange`）
 * @param {(theme: 'light' | 'dark') => void} onTheme
 * @param {'light' | 'dark'} [defaultTheme='dark']
 */
export function subscribeThemeSync(onTheme, defaultTheme = 'dark') {
  const sync = () => {
    const next = readSyncedTheme(defaultTheme)
    applyThemeToDocument(next)
    onTheme(next)
  }
  sync()

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {}
  }

  const onVisibility = () => {
    if (document.visibilityState === 'visible') sync()
  }
  window.addEventListener('pageshow', sync)
  window.addEventListener('storage', sync)
  document.addEventListener('visibilitychange', onVisibility)

  return () => {
    window.removeEventListener('pageshow', sync)
    window.removeEventListener('storage', sync)
    document.removeEventListener('visibilitychange', onVisibility)
  }
}

/**
 * 切换并广播主题
 * @param {'light' | 'dark'} currentTheme
 * @returns {'light' | 'dark'}
 */
export function toggleSyncedTheme(currentTheme) {
  const next = currentTheme === 'dark' ? 'light' : 'dark'
  writeSyncedTheme(next)
  applyThemeToDocument(next)
  return next
}
