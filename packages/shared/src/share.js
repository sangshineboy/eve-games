/**
 * @eve-games/shared - 通用 URL-safe Base64 挑战参数编解码与剪贴板工具
 */

/**
 * 将任意可序列化对象编码为 URL-safe Base64 字符串
 * @param {Record<string, unknown>} payload
 * @returns {string}
 */
export function encodeBase64Payload(payload) {
  const json = JSON.stringify(payload)
  if (typeof btoa === 'function') {
    const bytes = new TextEncoder().encode(json)
    let binary = ''
    for (const b of bytes) binary += String.fromCharCode(b)
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
  }
  return Buffer.from(json, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '')
}

/**
 * 从 URL query（`?c=...`）或裸 Base64URL 字符串解码 JSON 对象
 * @param {string} searchOrCode
 * @param {string} [paramName='c']
 * @returns {Record<string, unknown> | null}
 */
export function decodeBase64Payload(searchOrCode, paramName = 'c') {
  if (!searchOrCode || typeof searchOrCode !== 'string') return null

  let rawCode = searchOrCode.trim()
  if (rawCode.startsWith('?') || rawCode.includes(`${paramName}=`)) {
    const params = new URLSearchParams(rawCode.startsWith('?') ? rawCode : `?${rawCode}`)
    rawCode = params.get(paramName) || ''
  }
  if (!rawCode || rawCode.length > 512) return null

  try {
    const normalized = rawCode.replace(/-/g, '+').replace(/_/g, '/')
    const padLen = (4 - (normalized.length % 4)) % 4
    const padded = normalized + '='.repeat(padLen)

    let jsonText
    if (typeof atob === 'function') {
      const binary = atob(padded)
      const bytes = new Uint8Array(binary.length)
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i)
      }
      jsonText = new TextDecoder().decode(bytes)
    } else {
      jsonText = Buffer.from(padded, 'base64').toString('utf8')
    }

    const parsed = JSON.parse(jsonText)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

/**
 * 复制文本到剪贴板（兼容现代浏览器与 QQ/微信内置 WebView）
 * @param {string} text
 * @returns {Promise<boolean>}
 */
export async function copyToClipboard(text) {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // 回退到 execCommand
    }
  }

  if (typeof document === 'undefined') return false
  try {
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.setAttribute('readonly', '')
    textarea.style.position = 'fixed'
    textarea.style.top = '-9999px'
    textarea.style.left = '-9999px'
    document.body.appendChild(textarea)
    textarea.select()
    textarea.setSelectionRange(0, textarea.value.length)
    const ok = document.execCommand('copy')
    document.body.removeChild(textarea)
    return ok
  } catch {
    return false
  }
}
