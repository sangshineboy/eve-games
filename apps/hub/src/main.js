import './styles/hub.css'
import {
  SITE_COMPLIANCE,
  TITAN_PROMO_VIDEO,
  fetchGamePlayCount,
  getEveRenderUrls,
  initVisitorCounts,
  loadAllGameHubSummaries,
  subscribeThemeSync,
  toggleSyncedTheme,
} from '@eve-games/shared'
import gamesCatalog from './games.json'

const $ = (id) => document.getElementById(id)

const els = {
  mainSite: $('hub-main-site'),
  btnAboutTop: $('btn-open-about-top'),
  btnThemeToggle: $('btn-theme-toggle'),
  themeIcon: $('theme-icon'),
  themeLabel: $('theme-label'),
  statLiveCount: $('stat-live-count'),
  statGlobalPlays: $('stat-global-plays'),
  statTotalPlays: $('stat-total-plays'),
  filterTabs: $('filter-tabs'),
  gamesGrid: $('games-grid'),
  friendLinksGrid: $('friend-links-grid'),
  footerAbout: $('footer-about'),
  footerNotice: $('footer-notice'),
  footerFeedback: $('footer-feedback'),
  footerStatsInfo: $('footer-stats-info'),
  footerGithub: $('footer-github'),
  footerCopyright: $('footer-copyright'),
  footerIcp: $('footer-icp'),
  infoModal: $('info-modal'),
  infoModalKicker: $('info-modal-kicker'),
  infoModalTitle: $('info-modal-title'),
  infoModalBody: $('info-modal-body'),
  infoModalClose: $('info-modal-close'),
}

let activeFilter = 'all'
let currentTheme = 'dark'
/** @type {Record<string, number>} */
const globalPlayCounts = {}
let globalAllGamesPlays = null

function syncThemeButton(theme) {
  currentTheme = theme
  const isLight = theme === 'light'
  if (els.btnThemeToggle) {
    els.btnThemeToggle.setAttribute('aria-pressed', String(isLight))
    els.btnThemeToggle.title = isLight ? '当前浅色模式，点击切换深色主题' : '当前深色模式，点击切换浅色主题'
  }
  if (els.themeIcon) els.themeIcon.textContent = isLight ? '🌙' : '☀️'
  if (els.themeLabel) els.themeLabel.textContent = isLight ? '深色' : '浅色'
}

function bindFallbackImg(imgEl, urls) {
  if (!imgEl || !urls.length) return
  let idx = 0
  imgEl.referrerPolicy = 'no-referrer'
  imgEl.addEventListener('error', () => {
    idx += 1
    if (idx < urls.length) {
      imgEl.src = urls[idx]
    }
  })
  imgEl.src = urls[0]
}

function renderStatsAndGames() {
  const summaries = loadAllGameHubSummaries()
  const visibleGames = gamesCatalog.filter((g) => !g.hidden)
  const liveGames = visibleGames.filter((g) => g.status === 'live')
  const hasComingSoon = visibleGames.some((g) => g.status === 'coming_soon')
  if (els.filterTabs) {
    els.filterTabs.hidden = !hasComingSoon
    if (!hasComingSoon) activeFilter = 'all'
  }
  const totalPlays = Object.values(summaries).reduce(
    (sum, item) => sum + (Number(item?.totalPlays) || 0),
    0
  )

  els.statLiveCount.textContent = `${liveGames.length} 款`
  els.statTotalPlays.textContent = `${totalPlays} 局`
  if (els.statGlobalPlays) {
    els.statGlobalPlays.textContent =
      globalAllGamesPlays == null ? '— 局' : `${globalAllGamesPlays.toLocaleString('zh-CN')} 局`
  }

  const filtered =
    activeFilter === 'all'
      ? visibleGames
      : visibleGames.filter((g) => g.status === activeFilter)

  els.gamesGrid.innerHTML = filtered
    .map((game) => {
      const isLive = game.status === 'live'
      const record = summaries[game.slug]
      const globalPlays = globalPlayCounts[game.slug]
      const globalBadge =
        typeof globalPlays === 'number'
          ? `<span class="game-card__global-plays mono">全服已开 ${globalPlays.toLocaleString('zh-CN')} 局</span>`
          : `<span class="game-card__global-plays mono">全服统计加载中…</span>`

      const recordBlock = isLive
        ? record && record.headline
          ? `
            <div class="game-card__record">
              <div class="game-card__record-head">
                <span class="game-card__record-label">本机个人最高战绩</span>
                ${globalBadge}
              </div>
              <strong class="game-card__record-val mono">${record.headline}</strong>
              ${record.detail ? `<span class="game-card__record-sub">${record.detail}</span>` : ''}
            </div>
          `
          : `
            <div class="game-card__record">
              <div class="game-card__record-head">
                <span class="game-card__record-label">本机战绩墙</span>
                ${globalBadge}
              </div>
              <span class="game-card__record-sub">尚未出击，打完一局后将自动记录在此</span>
            </div>
          `
        : ''

      const promoUrl =
        game.slug === 'titan' && /^https?:\/\//i.test(String(TITAN_PROMO_VIDEO?.url || '').trim())
          ? String(TITAN_PROMO_VIDEO.url).trim()
          : ''

      const ctaHtml = isLive
        ? promoUrl
          ? `<div class="game-card__cta-row">
              <a class="game-card__cta game-card__cta--play" href="${game.path}">🚀 立即起航</a>
              <a class="game-card__cta game-card__cta--bili" href="${promoUrl}" target="_blank" rel="noopener noreferrer" title="${TITAN_PROMO_VIDEO.title}">▶ ${TITAN_PROMO_VIDEO.shortLabel}</a>
            </div>`
          : `<a class="game-card__cta game-card__cta--play" href="${game.path}">🚀 立即起航</a>`
        : `<button class="game-card__cta game-card__cta--soon" type="button" disabled>⏳ 船坞建造中，敬请期待</button>`

      return `
        <article
          class="game-card ${isLive ? 'is-live' : 'is-soon'}"
          style="--card-accent: ${game.accent}"
          data-slug="${game.slug}"
        >
          <div class="game-card__head">
            <div class="game-card__icon-wrap">
              <img
                class="game-card__img"
                data-cover-type="${game.coverTypeId}"
                alt="${game.title}"
                width="62"
                height="62"
              />
            </div>
            <div class="game-card__titles">
              <span class="game-card__badge">${game.badge}</span>
              <h3 class="game-card__title">${game.title}</h3>
              <div class="game-card__en mono">${game.englishTitle}</div>
            </div>
          </div>

          <p class="game-card__desc">${game.tagline}</p>

          <div class="game-card__tags">
            ${(game.meta || []).map((m) => `<span class="game-tag">${m}</span>`).join('')}
          </div>

          ${recordBlock}
          ${ctaHtml}
        </article>
      `
    })
    .join('')

  // 挂载双图床自动回退舰船封面图
  els.gamesGrid.querySelectorAll('img[data-cover-type]').forEach((img) => {
    const typeId = Number(img.getAttribute('data-cover-type'))
    bindFallbackImg(img, getEveRenderUrls(typeId, '', { size: 256 }))
  })
}

function renderFriendLinks() {
  els.friendLinksGrid.innerHTML = SITE_COMPLIANCE.friendLinks
    .map(
      (site) => `
      <a class="friend-link-card" href="${site.url}" target="_blank" rel="noopener noreferrer">
        <span class="friend-link-card__title">${site.label}</span>
        <span class="friend-link-card__domain mono">${site.domain}</span>
      </a>
    `
    )
    .join('')
}

function openInfoModal(kind) {
  if (kind === 'about') {
    els.infoModalKicker.textContent = 'ABOUT // 关于本站'
    els.infoModalTitle.textContent = `关于「${SITE_COMPLIANCE.siteTitle}」`
    els.infoModalBody.innerHTML = SITE_COMPLIANCE.aboutParagraphs
      .map((p) => `<p>${p}</p>`)
      .join('')
  } else if (kind === 'notice') {
    els.infoModalKicker.textContent = 'NOTICE & PRIVACY // 使用须知'
    els.infoModalTitle.textContent = '使用本站前必读与隐私说明'
    els.infoModalBody.innerHTML = `
      <h3>非官方声明</h3>
      <p>${SITE_COMPLIANCE.unofficialNotice}</p>
      <h3>EVE Online 知识产权声明</h3>
      <p>${SITE_COMPLIANCE.eveIpNoticeZh}</p>
      <p>${SITE_COMPLIANCE.eveIpNoticeEn}</p>
      <p><a href="${SITE_COMPLIANCE.eveContentTermsUrl}" target="_blank" rel="noopener noreferrer">EVE Online 内容创作条款 ↗</a></p>
      <h3>隐私与本地存储（LocalStorage）说明</h3>
      <p>${SITE_COMPLIANCE.privacyNotice}</p>
    `
  } else if (kind === 'stats') {
    els.infoModalKicker.textContent = 'VISITOR STATS // 访问统计说明'
    els.infoModalTitle.textContent = '访问统计口径与防刷新规则'
    els.infoModalBody.innerHTML = `
      <div class="stats-note-box">
        <span class="stats-note-box__title">今日访问量 / 总访问量（PV）</span>
        <p>按<strong>北京时间（UTC+8）</strong>自然日切分统计。为避免频繁刷新导致数据失真，同一浏览器在 <strong class="mono">30 分钟</strong>冷却期内重复刷新或在大厅与各小游戏间切换时仅读取最新数据、不重复计次；超过 30 分钟或跨日后再次访问才计入新一次访问。</p>
      </div>
      <div class="stats-note-box">
        <span class="stats-note-box__title">总访问人数（UV）</span>
        <p>按浏览器本地存储的匿名标记去重统计累计独立访客数：同一设备同一浏览器首次访问计为 1 人，后续重复访问不再增加人数（清除浏览器本地数据、无痕模式或更换设备/浏览器会重新计入）。</p>
      </div>
      <div class="stats-note-box">
        <span class="stats-note-box__title">全服累计开局数</span>
        <p>采用独立统计命名空间，与网站访问量完全隔离、互不干扰。只有玩家在游戏内真实开始操作（如投放第 1 艘舰船）才计为 1 局，并设 <strong class="mono">15 秒</strong>防刷冷却；仅打开页面不操作不会增加开局数。</p>
      </div>
      <div class="stats-note-box stats-note-box--accent">
        <span class="stats-note-box__title">隐私与本地预览说明</span>
        <p>本站采用轻量匿名计数服务，仅记录不关联个人身份的聚合数值，不收集个人信息、不跨站追踪。后台标签页与本地预览模式下仅只读查询，不污染线上统计数据。</p>
      </div>
    `
  } else if (kind === 'feedback') {
    els.infoModalKicker.textContent = 'FEEDBACK // 反馈与申诉'
    els.infoModalTitle.textContent = '联系站长与意见反馈'
    els.infoModalBody.innerHTML = `
      <p>如遇 Bug、难度建议、新小游戏脑洞或版权申诉，欢迎通过以下渠道联系：</p>
      <p><strong>电子邮箱（首选）</strong>：<a href="mailto:${SITE_COMPLIANCE.contactEmail}">${SITE_COMPLIANCE.contactEmail}</a></p>
      <p><strong>QQ 反馈群</strong>：<a href="${SITE_COMPLIANCE.qqGroupUrl}" target="_blank" rel="noopener noreferrer">${SITE_COMPLIANCE.qqGroupNumber}（点击加群 ↗）</a></p>
      <p><strong>GitHub Issue</strong>：<a href="${SITE_COMPLIANCE.githubIssuesUrl}" target="_blank" rel="noopener noreferrer">提交问题或建议 ↗</a></p>
    `
  }
  els.infoModal.hidden = false
}

function bindEvents() {
  els.mainSite.href = SITE_COMPLIANCE.mainSiteUrl
  els.footerGithub.href = SITE_COMPLIANCE.githubRepoUrl
  els.footerCopyright.textContent = SITE_COMPLIANCE.copyrightText
  els.footerIcp.textContent = SITE_COMPLIANCE.icpNumber
  els.footerIcp.href = SITE_COMPLIANCE.icpUrl

  els.filterTabs.addEventListener('click', (e) => {
    const tab = e.target?.closest?.('.filter-tab')
    if (!tab) return
    activeFilter = tab.getAttribute('data-filter') || 'all'
    els.filterTabs.querySelectorAll('.filter-tab').forEach((btn) => {
      const isActive = btn === tab
      btn.classList.toggle('is-active', isActive)
      btn.setAttribute('aria-selected', String(isActive))
    })
    renderStatsAndGames()
  })

  els.btnAboutTop.addEventListener('click', () => openInfoModal('about'))
  els.btnThemeToggle?.addEventListener('click', () => {
    syncThemeButton(toggleSyncedTheme(currentTheme))
  })
  els.footerAbout.addEventListener('click', () => openInfoModal('about'))
  els.footerNotice.addEventListener('click', () => openInfoModal('notice'))
  els.footerFeedback.addEventListener('click', () => openInfoModal('feedback'))
  els.footerStatsInfo.addEventListener('click', () => openInfoModal('stats'))

  const closeModal = () => {
    els.infoModal.hidden = true
  }
  els.infoModalClose.addEventListener('click', closeModal)
  els.infoModal.addEventListener('click', (e) => {
    if (e.target === els.infoModal) closeModal()
  })
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !els.infoModal.hidden) closeModal()
  })

  // 当玩家从子游戏返回大厅时，刷新同域 localStorage 战绩墙
  window.addEventListener('pageshow', renderStatsAndGames)
}

async function refreshGlobalPlayCounts() {
  const liveGames = gamesCatalog.filter((g) => g.status === 'live')
  const results = await Promise.all(
    liveGames.map(async (g) => ({
      slug: g.slug,
      stats: await fetchGamePlayCount(g.slug, { officialOrigin: SITE_COMPLIANCE.siteUrl }),
    }))
  )
  let totalAll = null
  for (const { slug, stats } of results) {
    if (!stats) continue
    globalPlayCounts[slug] = stats.gamePlays
    totalAll = stats.totalAllGamesPlays
  }
  if (totalAll !== null) {
    globalAllGamesPlays = totalAll
  }
  renderStatsAndGames()
}

renderFriendLinks()
renderStatsAndGames()
bindEvents()
subscribeThemeSync(syncThemeButton, 'dark')
void refreshGlobalPlayCounts()
initVisitorCounts({
  officialOrigin: SITE_COMPLIANCE.siteUrl,
  siteId: 'games',
  apiBase: import.meta.env.VITE_VISITOR_API_URL || '',
})
