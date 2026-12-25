/**
 * @eve-games/shared - EVE 风格 ISK 数值与新伊甸时间格式化工具
 */

function trimTrailingZeros(fixedStr) {
  return fixedStr.replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1')
}

function addThousandsSep(numStr) {
  const [intPart, decPart] = numStr.split('.')
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return decPart !== undefined ? `${formattedInt}.${decPart}` : formattedInt
}

/**
 * 将原始 ISK 数值格式化为 EVE 玩家习惯的中文单位（万 / 亿 / 万亿）
 * @param {number} value
 * @param {{ withUnit?: boolean, compact?: boolean }} [options]
 * @returns {string}
 */
export function formatIsk(value, options = {}) {
  const { withUnit = true, compact = false } = options
  const safe = Math.max(0, Number.isFinite(value) ? value : 0)
  const space = compact ? '' : ' '

  let body
  if (safe === 0) {
    body = '0'
  } else if (safe >= 1e12) {
    const trillions = safe / 1e12
    const digits = trillions >= 100 ? 0 : trillions >= 10 ? 1 : 2
    body = `${addThousandsSep(trimTrailingZeros(trillions.toFixed(digits)))}${space}万亿`
  } else if (safe >= 1e8) {
    const hundredMillions = safe / 1e8
    const digits = hundredMillions >= 100 ? 0 : hundredMillions >= 10 ? 1 : 2
    body = `${addThousandsSep(trimTrailingZeros(hundredMillions.toFixed(digits)))}${space}亿`
  } else if (safe >= 1e4) {
    const tenThousands = safe / 1e4
    const digits = tenThousands >= 100 ? 0 : 1
    body = `${addThousandsSep(trimTrailingZeros(tenThousands.toFixed(digits)))}${space}万`
  } else {
    body = addThousandsSep(String(Math.round(safe)))
  }

  return withUnit ? `${body} ISK` : body
}

/**
 * 生成 EVE 新伊甸纪年时间戳（如 YC128.12.25 19:59）
 * @param {Date} [date]
 */
export function formatEveTimestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0')
  const ycYear = date.getFullYear() - 1898
  const month = pad(date.getMonth() + 1)
  const day = pad(date.getDate())
  const hours = pad(date.getHours())
  const minutes = pad(date.getMinutes())
  return `YC${ycYear}.${month}.${day} ${hours}:${minutes}`
}
