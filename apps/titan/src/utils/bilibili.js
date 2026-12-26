/**
 * B 站作者主页深链唤起工具（手机端优先唤起哔哩哔哩 App，未安装或被 WebView 拦截时自动回退网页版）
 */

export const BILIBILI_AUTHOR_UID = '172859920'

/**
 * 构造 B 站作者空间的 App URL Scheme 与网页版链接
 * @param {string | number} [uid=BILIBILI_AUTHOR_UID]
 */
export function buildBilibiliSpaceUrls(uid = BILIBILI_AUTHOR_UID) {
  const cleanUid = String(uid || BILIBILI_AUTHOR_UID).replace(/\D+/g, '') || BILIBILI_AUTHOR_UID
  return {
    uid: cleanUid,
    appUrl: `bilibili://space/${cleanUid}`,
    webUrl: `https://space.bilibili.com/${cleanUid}`,
  }
}

/**
 * 判断当前是否为移动终端（iOS / Android / HarmonyOS 等）
 * @param {string} [userAgent]
 */
export function isMobileUserAgent(userAgent) {
  const ua =
    typeof userAgent === 'string'
      ? userAgent
      : typeof navigator !== 'undefined'
        ? navigator.userAgent || ''
        : ''
  return /Android|iPhone|iPad|iPod|HarmonyOS|OpenHarmony|Mobile/i.test(ua)
}

/**
 * 尝试在手机端通过 `bilibili://space/{uid}` 直接唤起哔哩哔哩 App：
 * - 若唤起成功（页面切后台 / pagehide / blur），自动取消网页版回退，不打扰返回体验；
 * - 若超过 fallbackDelayMs 仍停留在当前页（未安装 App 或被微信/QQ 内置浏览器拦截），自动回退到网页版主页。
 *
 * @param {string | number} [uid=BILIBILI_AUTHOR_UID]
 * @param {{
 *   fallbackDelayMs?: number,
 *   navigate?: (url: string) => void,
 *   win?: Window,
 *   doc?: Document,
 * }} [options]
 * @returns {{ appUrl: string, webUrl: string, cancel: () => void }}
 */
export function launchBilibiliSpace(uid = BILIBILI_AUTHOR_UID, options = {}) {
  const { appUrl, webUrl } = buildBilibiliSpaceUrls(uid)
  const fallbackDelayMs =
    typeof options.fallbackDelayMs === 'number' && options.fallbackDelayMs > 0
      ? options.fallbackDelayMs
      : 1350
  const win = options.win || (typeof window !== 'undefined' ? window : null)
  const doc = options.doc || (typeof document !== 'undefined' ? document : null)
  const navigate =
    typeof options.navigate === 'function'
      ? options.navigate
      : (url) => {
          if (win && win.location) win.location.href = url
        }

  let settled = false
  let timerId = null

  const markAppOpened = () => {
    settled = true
    cleanup()
  }

  const handleVisibilityChange = () => {
    if (doc && (doc.hidden || doc.visibilityState === 'hidden')) {
      markAppOpened()
    }
  }

  const cleanup = () => {
    if (timerId !== null) {
      clearTimeout(timerId)
      timerId = null
    }
    if (doc && typeof doc.removeEventListener === 'function') {
      doc.removeEventListener('visibilitychange', handleVisibilityChange)
    }
    if (win && typeof win.removeEventListener === 'function') {
      win.removeEventListener('pagehide', markAppOpened)
      win.removeEventListener('blur', markAppOpened)
    }
  }

  if (doc && typeof doc.addEventListener === 'function') {
    doc.addEventListener('visibilitychange', handleVisibilityChange)
  }
  if (win && typeof win.addEventListener === 'function') {
    win.addEventListener('pagehide', markAppOpened)
    win.addEventListener('blur', markAppOpened)
  }

  // 先尝试直接唤起 B 站 App
  navigate(appUrl)

  // 未安装 App 或被内置 WebView 拦截时自动回退至 B 站网页主页
  timerId = setTimeout(() => {
    if (settled) return
    const isHidden = Boolean(doc && (doc.hidden || doc.visibilityState === 'hidden'))
    cleanup()
    if (!isHidden) {
      settled = true
      navigate(webUrl)
    }
  }, fallbackDelayMs)

  return {
    appUrl,
    webUrl,
    cancel: () => {
      settled = true
      cleanup()
    },
  }
}
