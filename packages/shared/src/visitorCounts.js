/**
 * @eve-games/shared - 全站访问计数模块（对齐星海漫游笔记站群 Vercount 统一方案）
 *
 * 规则：
 * - 按北京时间（UTC+8）自然日切分 `/daily/YYYY-MM-DD`
 * - 同一浏览器 30 分钟冷却期内仅只读 GET，不重复计次；大厅 `/` 与各子游戏 `/<slug>/` 共用冷却与 UV 去重键
 * - 本地预览（localhost / 127.0.0.1）与后台标签页仅只读查询，不污染线上统计数据
 * - 支持 `?preview-counter` URL 参数离线预览示例数据
 * - 展示格式：今日访问量 X 次  总访问量 Y 次  总访问人数 Z 人
 */

export const DEFAULT_OFFICIAL_ORIGIN = 'https://games.xn--eve-0i3e503eduh.top'
export const VERCOUNT_ENDPOINT = 'https://events.vercount.one/api/v2/log'

const LAST_VIEW_KEY = 'eve-games:visitor-last-view:v1'
const UV_MARK_KEY = 'eve-games:visitor-uv-counted:v1'
const VIEW_COOLDOWN_MS = 30 * 60 * 1000
const COUNT_SELECTOR = '[data-eve-visitor-counts]'

export function getBeijingDayKey(nowMs = Date.now()) {
  return new Date(nowMs + 8 * 3600 * 1000).toISOString().slice(0, 10)
}

function validCount(value) {
  return Number.isSafeInteger(value) && value >= 0
}

/**
 * 校验并解析 Vercount API 返回载荷
 * @param {any} payload
 * @param {string} day
 */
export function parseVercountResponse(payload, day) {
  const { status, data } = payload || {}
  if (
    status !== 'success' ||
    !validCount(data?.site_uv) ||
    !validCount(data?.site_pv) ||
    !validCount(data?.page_pv) ||
    data.page_pv > data.site_pv
  ) {
    throw new Error('Invalid Vercount statistics')
  }
  return {
    total: data.site_uv,
    day,
    todayViews: data.page_pv,
    totalViews: data.site_pv,
  }
}

/**
 * 将统计数据格式化为标准三段展示文案
 * @param {{ total: number, todayViews: number | null, totalViews: number | null } | null} counts
 * @returns {string[] | null}
 */
export function formatVisitorMetrics(counts) {
  if (!counts) return null
  const fmt = (value) => (value == null ? '—' : value.toLocaleString('zh-CN'))
  return [
    `今日访问量 ${fmt(counts.todayViews)}${counts.todayViews == null ? '' : ' 次'}`,
    `总访问量 ${fmt(counts.totalViews)}${counts.totalViews == null ? '' : ' 次'}`,
    `总访问人数 ${fmt(counts.total)} 人`,
  ]
}

/**
 * 初始化全站访问统计（在大厅首页渲染页脚统计；在子游戏页自动静默上报直达访客）
 * @param {{
 *   officialOrigin?: string,
 *   siteId?: string,
 *   apiBase?: string,
 * }} [options]
 */
export function initVisitorCounts(options = {}) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => {}

  const officialOrigin = (options.officialOrigin || DEFAULT_OFFICIAL_ORIGIN).replace(/\/+$/, '')
  const siteId = (options.siteId || 'games').trim()
  const isLoopback = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(location.hostname)
  const apiBase = (options.apiBase || '').trim()
  const isOfficialSite = location.origin === officialOrigin
  const canUseVercount = !apiBase && (isLoopback || isOfficialSite)

  let counts = null
  let loading = false
  let countStatus = '正在加载访问统计…'
  let memoryLastReport = { day: '', ts: 0 }
  let memoryUvCounted = false

  function safeGet(key) {
    try {
      return localStorage.getItem(key)
    } catch {
      return null
    }
  }

  function safeSet(key, value) {
    try {
      localStorage.setItem(key, value)
      return true
    } catch {
      return false
    }
  }

  function shouldReportVisit(day) {
    if (!isOfficialSite || document.hidden) return false
    if (memoryLastReport.day === day && Date.now() - memoryLastReport.ts < VIEW_COOLDOWN_MS) {
      return false
    }
    const raw = safeGet(LAST_VIEW_KEY)
    if (!raw) return true
    try {
      const parsed = JSON.parse(raw)
      if (!parsed || typeof parsed !== 'object') return true
      if (parsed.day !== day) return true
      const lastTs = Number(parsed.ts)
      if (!Number.isFinite(lastTs)) return true
      return Date.now() - lastTs >= VIEW_COOLDOWN_MS
    } catch {
      return true
    }
  }

  function isNewUniqueVisitor() {
    if (memoryUvCounted) return false
    return safeGet(UV_MARK_KEY) !== '1'
  }

  function markVisitRecorded(day) {
    const now = Date.now()
    memoryLastReport = { day, ts: now }
    memoryUvCounted = true
    safeSet(LAST_VIEW_KEY, JSON.stringify({ day, ts: now }))
    safeSet(UV_MARK_KEY, '1')
  }

  function hasCountElements() {
    return Boolean(document.querySelector(COUNT_SELECTOR))
  }

  function renderCounts() {
    const metrics = formatVisitorMetrics(counts)
    document.querySelectorAll(COUNT_SELECTOR).forEach((element) => {
      if (!metrics) {
        if (element.textContent !== countStatus) {
          element.textContent = countStatus
        }
        return
      }
      if (
        element.children.length === metrics.length &&
        metrics.every((text, i) => element.children[i].textContent === text)
      ) {
        return
      }
      element.replaceChildren(
        ...metrics.map((text) => {
          const span = document.createElement('span')
          span.className = 'footer-visitor-metric'
          span.textContent = text
          return span
        })
      )
    })
  }

  async function fetchJson(endpoint, fetchOptions = {}) {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 5000)
    try {
      const response = await fetch(endpoint, {
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: controller.signal,
        ...fetchOptions,
      })
      if (!response.ok) throw new Error('Visitor statistics unavailable')
      return await response.json()
    } finally {
      clearTimeout(timeout)
    }
  }

  async function readConfiguredCounts() {
    const data = await fetchJson(`${apiBase.replace(/\/+$/, '')}/api/v1/visitors/${siteId}`)
    if (
      !validCount(data.today) ||
      !validCount(data.total) ||
      data.total < data.today ||
      typeof data.day !== 'string'
    ) {
      throw new Error('Invalid visitor counts')
    }
    const { todayViews, totalViews } = data
    const validViews = validCount(todayViews) && validCount(totalViews) && totalViews >= todayViews
    return {
      total: data.total,
      day: data.day,
      todayViews: validViews ? todayViews : null,
      totalViews: validViews ? totalViews : null,
    }
  }

  async function readVercount(day) {
    const endpoint = new URL(VERCOUNT_ENDPOINT)
    endpoint.searchParams.set('url', `${officialOrigin}/daily/${day}`)
    const payload = await fetchJson(endpoint.toString())
    return parseVercountResponse(payload, day)
  }

  async function reportVercount(day) {
    const payload = await fetchJson(VERCOUNT_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: `${officialOrigin}/daily/${day}`,
        isNewUv: isNewUniqueVisitor(),
      }),
    })
    const parsed = parseVercountResponse(payload, day)
    markVisitRecorded(day)
    return parsed
  }

  async function syncVercount(day) {
    if (shouldReportVisit(day)) {
      try {
        return await reportVercount(day)
      } catch (err) {
        if (!hasCountElements()) throw err
      }
    }
    return readVercount(day)
  }

  async function updateCounts({ force = false } = {}) {
    const showCounts = hasCountElements()

    if (location.search.includes('preview-counter')) {
      counts = { day: getBeijingDayKey(), todayViews: 12, totalViews: 864, total: 329, preview: true }
      renderCounts()
      window.dispatchEvent(new CustomEvent('eve-visitor-counts', { detail: counts }))
      return
    }

    if ((!apiBase && !canUseVercount) || !/^https?:$/.test(location.protocol)) {
      countStatus = '访客统计未配置'
      renderCounts()
      return
    }

    const day = getBeijingDayKey()
    if (loading || (!showCounts && !shouldReportVisit(day))) return
    if (!force && counts?.day === day && !shouldReportVisit(day)) return

    loading = true
    if (showCounts && !counts) {
      countStatus = '正在加载访问统计…'
      renderCounts()
    }

    try {
      if (apiBase) {
        try {
          counts = await readConfiguredCounts()
          return
        } catch (err) {
          if (!canUseVercount) throw err
        }
      }
      counts = await syncVercount(day)
    } catch {
      if (!counts) countStatus = '访客统计暂不可用'
    } finally {
      loading = false
      if (showCounts) {
        renderCounts()
        window.dispatchEvent(new CustomEvent('eve-visitor-counts', { detail: counts }))
      }
    }
  }

  let lastDay = getBeijingDayKey()
  const timer = setInterval(() => {
    const day = getBeijingDayKey()
    if (day === lastDay) return
    lastDay = day
    counts = null
    if (!document.hidden) void updateCounts({ force: true })
  }, 30000)

  const onVisibilityChange = () => {
    if (!document.hidden) void updateCounts()
  }
  document.addEventListener('visibilitychange', onVisibilityChange)

  void updateCounts()

  return () => {
    clearInterval(timer)
    document.removeEventListener('visibilitychange', onVisibilityChange)
  }
}
