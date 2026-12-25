/**
 * @eve-games/shared - EVE 官方图床双源 URL 工具（国服 ⇄ 欧服自动回退）
 *
 * 所有小游戏共用此模块获取真实 EVE 舰船/物品 3D 渲染图与图标，
 * 默认带 CORS 匿名请求头，兼容 HTML5 Canvas `toDataURL()` 海报导出。
 */

/**
 * 构建 EVE 舰船/物品的多源渲染图回退列表
 * 优先级：自定义贴图 → 国服 256px Render → 欧服 256px Render → 国服 64px Type 兜底
 * @param {number} typeId
 * @param {string} [customImageUrl]
 * @param {{ size?: 64 | 128 | 256 | 512 }} [options]
 * @returns {string[]}
 */
export function getEveRenderUrls(typeId, customImageUrl = '', options = {}) {
  const size = options.size || 256
  const urls = []
  if (customImageUrl && customImageUrl.trim()) {
    urls.push(customImageUrl.trim())
  }
  if (Number.isInteger(typeId) && typeId > 0) {
    urls.push(
      `https://image.evepc.163.com/Render/${typeId}_${size}.png`,
      `https://images.evetech.net/types/${typeId}/render?size=${size}`,
      `https://image.evepc.163.com/Type/${typeId}_64.png`
    )
  }
  return urls
}

/**
 * 构建 EVE 物品 64px 图标双源回退列表（适合装备、技能、道具类小游戏）
 * @param {number} typeId
 * @returns {string[]}
 */
export function getEveIconUrls(typeId) {
  if (!Number.isInteger(typeId) || typeId <= 0) return []
  return [
    `https://image.evepc.163.com/Type/${typeId}_64.png`,
    `https://images.evetech.net/types/${typeId}/icon?size=64`,
  ]
}

/**
 * 按回退队列加载 Image（支持 crossOrigin='anonymous'，自动尝试下一个源）
 * @param {string[]} urls
 * @param {{ onLoad?: (img: HTMLImageElement) => void, onError?: () => void }} [callbacks]
 */
export function loadImageWithFallback(urls, callbacks = {}) {
  if (typeof Image === 'undefined' || !Array.isArray(urls) || urls.length === 0) {
    callbacks.onError?.()
    return
  }

  const tryNext = (idx) => {
    if (idx >= urls.length) {
      callbacks.onError?.()
      return
    }
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.decoding = 'async'
    img.referrerPolicy = 'no-referrer'
    img.onload = () => callbacks.onLoad?.(img)
    img.onerror = () => tryNext(idx + 1)
    img.src = urls[idx]
  }

  tryNext(0)
}
