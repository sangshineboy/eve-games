import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  SITE_COMPLIANCE,
  decodeBase64Payload,
  encodeBase64Payload,
  formatIsk,
  formatVisitorMetrics,
  getBeijingDayKey,
  getEveIconUrls,
  getEveRenderUrls,
  getGamePlayCounterUrl,
  parsePlayCountResponse,
  parseThemeValue,
  parseVercountResponse,
  readCookieTheme,
} from '../packages/shared/src/index.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.resolve(__dirname, '..')

describe('eve-games Monorepo 架构与 @eve-games/shared 公共包验证', () => {
  it('games.json 注册表结构完整，且每款已上线游戏均对应 apps/<slug> 目录', () => {
    const catalogPath = path.join(ROOT_DIR, 'apps', 'hub', 'src', 'games.json')
    const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'))
    expect(Array.isArray(catalog)).toBe(true)
    expect(catalog.length).toBeGreaterThanOrEqual(1)

    const liveGames = catalog.filter((g) => g.status === 'live')
    expect(liveGames.length).toBeGreaterThanOrEqual(1)

    for (const game of liveGames) {
      expect(game.slug).toMatch(/^[a-z0-9-]+$/)
      expect(game.path).toBe(`./${game.slug}/`)
      const appPkg = path.join(ROOT_DIR, 'apps', game.slug, 'package.json')
      expect(fs.existsSync(appPkg)).toBe(true)
    }
  })

  it('@eve-games/shared 提供双图床 URL、Base64 挑战编解码、ISK 格式化与合规配置', () => {
    expect(getEveRenderUrls(11567)[0]).toBe('https://image.evepc.163.com/Render/11567_256.png')
    expect(getEveRenderUrls(11567)[1]).toBe(
      'https://images.evetech.net/types/11567/render?size=256'
    )
    expect(getEveIconUrls(670)).toHaveLength(2)

    const encoded = encodeBase64Payload({ t: 2, s: 120000000000 })
    expect(decodeBase64Payload(`?c=${encoded}`)).toEqual({ t: 2, s: 120000000000 })
    expect(formatIsk(120_000_000_000)).toBe('1,200 亿 ISK')
    expect(SITE_COMPLIANCE.icpNumber).toBe('苏ICP备2026104062号-1')
  })

  it('Vercount 访问统计解析与三段文案格式化正确校验非法数据', () => {
    const day = getBeijingDayKey(Date.UTC(2026, 11, 25, 17, 0, 0))
    expect(day).toBe('2026-12-26')

    const parsed = parseVercountResponse(
      { status: 'success', data: { site_uv: 448, site_pv: 1205, page_pv: 18 } },
      day
    )
    expect(parsed).toEqual({ total: 448, day: '2026-12-26', todayViews: 18, totalViews: 1205 })
    expect(formatVisitorMetrics(parsed)).toEqual([
      '今日访问量 18 次',
      '总访问量 1,205 次',
      '总访问人数 448 人',
    ])

    // page_pv > site_pv 或失败状态应当拒绝
    expect(() =>
      parseVercountResponse(
        { status: 'success', data: { site_uv: 10, site_pv: 5, page_pv: 9 } },
        day
      )
    ).toThrow()
    expect(() => parseVercountResponse({ status: 'error' }, day)).toThrow()
  })

  it('全服开局数统计使用独立命名空间，避免污染站点访问量', () => {
    const playUrl = getGamePlayCounterUrl('titan')
    expect(playUrl).toBe('https://plays.games.xn--eve-0i3e503eduh.top/titan')
    expect(new URL(playUrl).hostname).not.toBe(new URL(SITE_COMPLIANCE.siteUrl).hostname)

    const parsed = parsePlayCountResponse({
      status: 'success',
      data: { page_pv: 128, site_pv: 256, site_uv: 64 },
    })
    expect(parsed).toEqual({
      gamePlays: 128,
      totalAllGamesPlays: 256,
      totalPlayers: 64,
    })
  })

  it('跨子域主题协议正确解析 eve_theme Cookie 与非法输入', () => {
    expect(parseThemeValue('LIGHT')).toBe('light')
    expect(parseThemeValue(' dark ')).toBe('dark')
    expect(parseThemeValue('auto')).toBeNull()
    expect(readCookieTheme('foo=1; eve_theme=light; bar=2')).toBe('light')
    expect(readCookieTheme('eve_theme=dark')).toBe('dark')
    expect(readCookieTheme('other=1')).toBeNull()
  })

  it('大厅与所有已上线小游戏均挂载站群标准页脚、GitHub 图标与合规弹窗骨架', () => {
    const targets = [
      path.join(ROOT_DIR, 'apps', 'hub', 'index.html'),
      path.join(ROOT_DIR, 'apps', 'titan', 'index.html'),
    ]
    for (const htmlPath of targets) {
      const html = fs.readFileSync(htmlPath, 'utf8')
      expect(html).toContain('class="site-footer"')
      expect(html).toContain('footer-github-icon')
      expect(html).toContain('data-eve-visitor-counts')
      expect(html).toContain('id="footer-stats-info"')
      expect(html).toContain('id="footer-icp"')
      expect(html).toContain('id="info-modal"')
    }
  })

  it('公开 README 不包含私有服务器路径与部署密钥名称', () => {
    const readme = fs.readFileSync(path.join(ROOT_DIR, 'README.md'), 'utf8')
    expect(readme).not.toMatch(/\/www\/|ssh_private_key|ssh_key|remote_host|remote_user/i)
  })
})
