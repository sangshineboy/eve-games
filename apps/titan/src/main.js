/**
 * 《合成大泰坦》（eve-titan-drop）主应用入口
 *
 * 串联：
 * - 物理引擎（TitanDropEngine）与 Canvas 渲染器（GameRenderer）
 * - 程序化音效合成器（SoundEngine）
 * - 触屏/鼠标 PointerEvent 瞄准投放 + 键盘辅助控制
 * - URL `?c=...` 挑战横幅、Killmail 战损结算弹窗、一键复制与战损海报预览
 */
import './styles/main.css'
import {
  SITE_COMPLIANCE,
  fetchGamePlayCount,
  initVisitorCounts,
  reportGamePlayStart,
  subscribeThemeSync,
  toggleSyncedTheme,
} from '@eve-games/shared'
import {
  DIFFICULTY_MODES,
  FACTION_SKINS,
  GAME_CONFIG,
  SHIPS,
  getDifficultyMode,
  getFactionShipConfig,
  getFactionSkin,
} from './config/ships.js'
import { SoundEngine } from './game/audio.js'
import { TitanDropEngine } from './game/engine.js'
import { GameRenderer } from './game/renderer.js'
import {
  getActiveFactionId,
  preloadFactionShipImages,
  renderShipIconDataUrl,
  setActiveFactionId,
} from './game/shipSprites.js'
import { formatEveTimestamp, formatIsk } from './utils/format.js'
import { downloadPoster, generateKillmailPoster } from './utils/poster.js'
import {
  buildChallengeBannerText,
  buildChallengeUrl,
  buildShareText,
  copyToClipboard,
  decodeChallenge,
} from './utils/share.js'
import {
  clearAutosaveState,
  loadAutosaveState,
  loadBestRecord,
  loadDifficultyPreference,
  loadFactionPreference,
  saveAutosaveState,
  saveDifficultyPreference,
  saveFactionPreference,
  saveRunToRecord,
} from './utils/storage.js'

const $ = (id) => document.getElementById(id)

const els = {
  challengeBanner: $('challenge-banner'),
  challengeBannerText: $('challenge-banner-text'),
  challengeBannerClose: $('challenge-banner-close'),
  mainSiteLink: $('main-site-link'),
  btnGuide: $('btn-guide'),
  btnTheme: $('btn-theme'),
  themeIcon: $('theme-icon'),
  themeLabel: $('theme-label'),
  btnMute: $('btn-mute'),
  muteIcon: $('mute-icon'),
  btnRestart: $('btn-restart'),
  difficultySwitcher: $('difficulty-switcher'),
  factionSwitcher: $('faction-switcher'),
  panelFactionTag: $('panel-faction-tag'),
  hudScore: $('hud-score'),
  hudBest: $('hud-best'),
  hudTitans: $('hud-titans'),
  hudShipCount: $('hud-ship-count'),
  titanStatCard: $('titan-stat-card'),
  nextShipImg: $('next-ship-img'),
  nextShipName: $('next-ship-name'),
  stageFrame: $('stage-frame'),
  tidiBadge: $('tidi-badge'),
  tidiTitle: $('tidi-title'),
  tidiReason: $('tidi-reason'),
  shakeBar: $('shake-bar'),
  btnShake: $('btn-shake'),
  shakeBtnText: $('shake-btn-text'),
  stageHint: $('stage-hint'),
  canvas: /** @type {HTMLCanvasElement} */ ($('game-canvas')),
  desktopEvoList: $('desktop-evolution-list'),
  mobileEvoList: $('mobile-evolution-list'),
  guideModal: $('guide-modal'),
  guideModalClose: $('guide-modal-close'),
  kmModal: $('km-modal'),
  kmCard: document.querySelector('.modal-card--km'),
  kmTime: $('km-time'),
  kmHeadline: $('km-headline'),
  kmLocation: $('km-location'),
  kmChallengeWin: $('km-challenge-win'),
  kmShipImg: $('km-ship-img'),
  kmMaxShip: $('km-max-ship'),
  kmShipFlavor: $('km-ship-flavor'),
  kmTitans: $('km-titans'),
  kmScore: $('km-score'),
  kmBest: $('km-best'),
  kmNewRecord: $('km-new-record'),
  btnCopyShare: $('btn-copy-share'),
  kmShareFallback: $('km-share-fallback'),
  kmShareTextarea: $('km-share-textarea'),
  btnSavePoster: $('btn-save-poster'),
  btnPlayAgain: $('btn-play-again'),
  posterModal: $('poster-modal'),
  posterModalClose: $('poster-modal-close'),
  posterPreviewImg: $('poster-preview-img'),
  btnDownloadPoster: $('btn-download-poster'),
  btnClosePoster: $('btn-close-poster'),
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
  toast: $('toast'),
}

const sound = new SoundEngine()
const renderer = new GameRenderer(els.canvas)

let activeFactionId = setActiveFactionId(loadFactionPreference())
let activeDifficultyId = loadDifficultyPreference()
let incomingChallenge = decodeChallenge(window.location.search)
let bestRecord = loadBestRecord(activeDifficultyId)
let lastSummary = null
let latestPosterDataUrl = ''
let toastTimer = null
let activePointerId = null
let assetRefreshRaf = 0
let autosaveTimer = null
let currentRunReported = false
let currentTheme = 'dark'
let motionListenerBound = false
let lastMotionShakeAt = 0

/** 立即将当前局中棋盘进度写入 localStorage（切后台/关页/落船后调用） */
function persistCurrentRunNow() {
  if (autosaveTimer) {
    clearTimeout(autosaveTimer)
    autosaveTimer = null
  }
  if (engine.isGameOver) {
    clearAutosaveState(activeDifficultyId)
    return
  }
  const snapshot = engine.exportSaveState()
  if (snapshot) {
    saveAutosaveState(snapshot, activeDifficultyId)
  }
}

/** 防抖自动存盘，等待刚落船/连消后物理大致稳定再写入 */
function scheduleAutosave(delayMs = 500) {
  if (engine.isGameOver) return
  if (autosaveTimer) clearTimeout(autosaveTimer)
  autosaveTimer = setTimeout(() => {
    autosaveTimer = null
    persistCurrentRunNow()
  }, delayMs)
}

/** 尝试恢复指定难度的未完成对局 */
function tryResumeAutosave(difficultyId) {
  const saved = loadAutosaveState(difficultyId)
  if (!saved) return false
  const ok = engine.importSaveState(saved)
  if (!ok) {
    clearAutosaveState(difficultyId)
    return false
  }
  currentRunReported = true
  renderEvolutionLists(engine.maxTier)
  syncHud(engine.getSnapshot())
  return true
}

function syncThemeButton(theme) {
  currentTheme = theme
  const isLight = theme === 'light'
  if (els.btnTheme) {
    els.btnTheme.setAttribute('aria-pressed', String(isLight))
    els.btnTheme.title = isLight ? '当前浅色模式，点击切换深色主题' : '当前深色模式，点击切换浅色主题'
  }
  if (els.themeIcon) els.themeIcon.textContent = isLight ? '🌙' : '☀️'
  if (els.themeLabel) els.themeLabel.textContent = isLight ? '深色' : '浅色'
}

function renderGlobalPlays(stats) {
  const text =
    stats && typeof stats.gamePlays === 'number'
      ? `全服累计已开 ${stats.gamePlays.toLocaleString('zh-CN')} 局`
      : '全服累计已开 — 局'
  document.querySelectorAll('[data-titan-global-plays]').forEach((el) => {
    el.textContent = text
  })
}

/** 显示短暂 Toast 提示 */
function showToast(message, durationMs = 2400) {
  if (!els.toast) return
  els.toast.textContent = message
  els.toast.hidden = false
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    els.toast.hidden = true
  }, durationMs)
}

/** 渲染顶部难度切换按钮组（简单版 / 中等版） */
function renderDifficultySwitcher() {
  if (!els.difficultySwitcher) return
  els.difficultySwitcher.innerHTML = DIFFICULTY_MODES.map((mode) => {
    const active = mode.id === activeDifficultyId
    return `
      <button
        type="button"
        class="seg-pill difficulty-pill${active ? ' is-active' : ''}"
        role="radio"
        aria-checked="${active}"
        data-difficulty="${mode.id}"
        style="--pill-accent: ${mode.accent}"
        title="${mode.name} · ${mode.description}"
      >${mode.shortName}</button>
    `
  }).join('')
}

/** 渲染顶部一键切换阵营皮肤按钮组 */
function renderFactionSwitcher() {
  if (!els.factionSwitcher) return
  els.factionSwitcher.innerHTML = FACTION_SKINS.map((skin) => {
    const active = skin.id === activeFactionId
    return `
      <button
        type="button"
        class="seg-pill faction-pill${active ? ' is-active' : ''}"
        role="radio"
        aria-checked="${active}"
        data-faction="${skin.id}"
        style="--pill-accent: ${skin.accent}"
        title="${skin.name} · ${skin.subtitle}"
      >${skin.shortName}</button>
    `
  }).join('')
}

/** 切换难度模式（先保存当前难度局中进度，再尝试恢复目标难度未完成对局或开启新局） */
function switchDifficultyMode(nextDifficultyId, announce = true) {
  const mode = getDifficultyMode(nextDifficultyId)
  if (mode.id === activeDifficultyId && announce) return

  // 切换前先保存当前难度的进行中对局，切回来时还能无缝续玩
  persistCurrentRunNow()

  activeDifficultyId = saveDifficultyPreference(mode.id)
  bestRecord = loadBestRecord(activeDifficultyId)

  if (els.difficultySwitcher) {
    els.difficultySwitcher.querySelectorAll('.difficulty-pill').forEach((btn) => {
      const isCurrent = btn.getAttribute('data-difficulty') === activeDifficultyId
      btn.classList.toggle('is-active', isCurrent)
      btn.setAttribute('aria-checked', String(isCurrent))
    })
  }

  closeAllModals()
  lastSummary = null
  latestPosterDataUrl = ''

  const resumed = tryResumeAutosave(activeDifficultyId)
  if (!resumed) {
    currentRunReported = false
    engine.setDifficulty(activeDifficultyId)
    renderEvolutionLists(engine.maxTier)
    syncHud(engine.getSnapshot())
  }

  if (announce) {
    sound.playUiClick()
    showToast(
      resumed
        ? `💾 已切换至【${mode.name}】并恢复未完成对局（${formatIsk(engine.score)}）`
        : `⚙️ 已切换至【${mode.name}】：${mode.description}`,
      2600
    )
  }
}

/** 实时切换阵营皮肤（不打断当前游戏进度，自动双图床预加载并刷新所有图标与画布） */
function switchFactionSkin(nextFactionId, announce = true) {
  const skin = getFactionSkin(nextFactionId)
  if (skin.id === activeFactionId && announce) return

  activeFactionId = setActiveFactionId(skin.id)
  saveFactionPreference(activeFactionId)

  if (els.factionSwitcher) {
    els.factionSwitcher.querySelectorAll('.faction-pill').forEach((btn) => {
      const isCurrent = btn.getAttribute('data-faction') === activeFactionId
      btn.classList.toggle('is-active', isCurrent)
      btn.setAttribute('aria-checked', String(isCurrent))
    })
  }
  if (els.panelFactionTag) {
    els.panelFactionTag.textContent = skin.name
  }

  // 立即重绘 HUD、图鉴与弹窗，同时双图床异步预加载真实舰船 3D 渲染图
  refreshShipVisuals()
  preloadFactionShipImages(activeFactionId, scheduleVisualRefresh)

  if (announce) {
    sound.playUiClick()
    showToast(`🚀 已切换至【${skin.name}】舰船涂装（${skin.subtitle}）`, 2200)
  }
}

/** 合批刷新 UI 图标（避免 11 张图逐张加载完触发 11 次 DOM 重建） */
function scheduleVisualRefresh() {
  if (assetRefreshRaf) return
  assetRefreshRaf = requestAnimationFrame(() => {
    assetRefreshRaf = 0
    refreshShipVisuals()
  })
}

function refreshShipVisuals() {
  renderEvolutionLists(engine.maxTier)
  syncHud(engine.getSnapshot())
  if (!els.kmModal.hidden && lastSummary) {
    const highestShip = getFactionShipConfig(lastSummary.maxTier, activeFactionId)
    els.kmShipImg.src = renderShipIconDataUrl(lastSummary.maxTier, 120, activeFactionId)
    els.kmMaxShip.textContent = `Lv.${highestShip.level} ${highestShip.hullName}（${highestShip.shortName}）`
  }
}

/** 渲染 11 级舰船合成链路列表（桌面侧栏 & 移动端图鉴弹窗） */
function renderEvolutionLists(unlockedMaxTier = 0) {
  const faction = getFactionSkin(activeFactionId)
  const diffMode = getDifficultyMode(activeDifficultyId)
  if (els.panelFactionTag) {
    els.panelFactionTag.textContent = `${faction.shortName} · ${diffMode.name}`
  }

  const buildHtml = () =>
    SHIPS.map((baseShip) => {
      const ship = getFactionShipConfig(baseShip.tier, activeFactionId)
      const iconUrl = renderShipIconDataUrl(ship.tier, 56, activeFactionId)
      const isSkipped = ship.tier < diffMode.minDropTier
      const unlockedClass = !isSkipped && ship.tier <= unlockedMaxTier ? ' is-unlocked' : ''
      const skippedClass = isSkipped ? ' is-skipped' : ''
      const titanClass = ship.tier === SHIPS.length - 1 ? ' is-titan' : ''
      const dropHint = isSkipped
        ? `${diffMode.name}跳过 · `
        : ship.tier >= diffMode.minDropTier && ship.tier <= diffMode.maxDropTier
          ? '可投放 · '
          : ''
      return `
        <li class="evo-item${unlockedClass}${skippedClass}${titanClass}" data-tier="${ship.tier}">
          <img class="evo-item__img" src="${iconUrl}" alt="${ship.hullName}" width="28" height="28" />
          <div class="evo-item__info">
            <span class="evo-item__name">Lv.${ship.level} ${ship.hullName}</span>
            <span class="evo-item__sub">${dropHint}${ship.shortName} · ${ship.hullEn}</span>
          </div>
          <span class="evo-item__val">${formatIsk(ship.score, { withUnit: false, compact: true })}</span>
        </li>
      `
    }).join('')

  const html = buildHtml()
  if (els.desktopEvoList) els.desktopEvoList.innerHTML = html
  if (els.mobileEvoList) els.mobileEvoList.innerHTML = html
}

/** 高亮本局已解锁舰船等级 */
function highlightUnlockedTiers(maxTier) {
  const diffMode = getDifficultyMode(activeDifficultyId)
  for (const list of [els.desktopEvoList, els.mobileEvoList]) {
    if (!list) continue
    const items = list.querySelectorAll('.evo-item')
    items.forEach((item) => {
      const tier = Number(item.getAttribute('data-tier'))
      const isSkipped = tier < diffMode.minDropTier
      item.classList.toggle('is-unlocked', !isSkipped && tier <= maxTier)
    })
  }
}

/** 更新顶部静音按钮视觉状态 */
function syncMuteButton() {
  const muted = sound.isMuted()
  els.btnMute.setAttribute('aria-pressed', String(muted))
  els.btnMute.classList.toggle('hud-btn--muted', muted)
  els.muteIcon.textContent = muted ? '🔇' : '🔊'
}

/** 同步 HUD 实时数据、TiDi 状态与警戒框样式 */
function syncHud(snapshot) {
  els.hudScore.textContent = formatIsk(snapshot.score)
  els.hudBest.textContent = `历史最佳 ${formatIsk(Math.max(bestRecord.bestScore, snapshot.score))}`
  els.hudTitans.textContent = `${snapshot.titanCount} 艘`
  els.hudShipCount.textContent = `在场 ${snapshot.shipCount} 艘`

  const nextShip = getFactionShipConfig(snapshot.nextTier, activeFactionId)
  const nextImgUrl = renderShipIconDataUrl(snapshot.nextTier, 64, activeFactionId)
  if (els.nextShipImg.getAttribute('src') !== nextImgUrl) {
    els.nextShipImg.src = nextImgUrl
  }
  els.nextShipName.textContent = nextShip.hullShort

  // 渐进式 TiDi 状态徽章（90% -> 10%，颜色与扇区随百分比实时变化）
  els.tidiBadge.hidden = !snapshot.tidiActive
  if (snapshot.tidiActive) {
    const pct = snapshot.tidiPercent ?? 90
    const deg = Math.round((pct / 100) * 360)
    const color =
      pct <= 20 ? '#f97316' : pct <= 40 ? '#f59e0b' : pct <= 60 ? '#facc15' : '#34d399'
    els.tidiBadge.style.setProperty('--tidi-deg', `${deg}deg`)
    els.tidiBadge.style.setProperty('--tidi-color', color)
    els.tidiBadge.classList.toggle('is-extreme', pct <= 10)
    if (els.tidiTitle) {
      els.tidiTitle.textContent = `TiDi ${pct}%`
    }
    const speedPct = Math.round((snapshot.targetTimeScale ?? snapshot.timeScale ?? 1) * 100)
    els.tidiReason.textContent =
      pct <= 10 ? `子弹时间 ${speedPct}%` : `物理流速 ${speedPct}%`
  }

  // 容器低结构呼吸边框
  els.stageFrame.classList.toggle('is-warning', snapshot.dangerStatus === 'warning')
  els.stageFrame.classList.toggle('is-breach', snapshot.dangerStatus === 'breach')

  // 简单版专属「摇一摇」操作条同步（中等/困难版自动隐藏）
  if (els.shakeBar && els.stageHint && els.btnShake && els.shakeBtnText) {
    const showShake = Boolean(snapshot.allowShake)
    els.shakeBar.hidden = !showShake
    els.stageHint.hidden = showShake
    if (showShake) {
      const cdSec = Math.ceil((snapshot.shakeCooldownMs || 0) / 1000)
      if (cdSec > 0) {
        els.shakeBtnText.textContent = `摇一摇充能 ${cdSec}s`
        els.btnShake.disabled = true
      } else if (snapshot.shipCount === 0 || snapshot.isGameOver) {
        els.shakeBtnText.textContent = '摇一摇 · 先投放舰船'
        els.btnShake.disabled = true
      } else {
        els.shakeBtnText.textContent = '摇一摇 · 晃动星域'
        els.btnShake.disabled = false
      }
    }
  }

  highlightUnlockedTiers(snapshot.maxTier)
}

/** 打开高仿 EVE Killmail 战损单结算弹窗 */
function openKillmailModal(summary) {
  lastSummary = summary
  latestPosterDataUrl = ''

  // 先确保画布绘出最终定格帧，供战损海报截取
  renderer.render(engine, performance.now())

  const { record, isNewScoreRecord, isNewTitanRecord } = saveRunToRecord(
    summary,
    activeDifficultyId
  )
  bestRecord = record

  const highestShip = getFactionShipConfig(summary.maxTier, activeFactionId)
  const diffMode = getDifficultyMode(summary.difficultyId || activeDifficultyId)
  const hasTitan = summary.titanCount > 0

  els.kmCard?.classList.toggle('has-titan', hasTitan)
  els.kmTime.textContent = formatEveTimestamp()
  els.kmHeadline.textContent =
    summary.titanCount >= 2
      ? '你的泰坦旗舰编队在吉他门口惨遭强暴'
      : summary.titanCount === 1
        ? `你的${highestShip.hullName}泰坦在吉他门口惨遭强暴`
        : '你的舰队在吉他门口惨遭强暴'
  if (els.kmLocation) {
    els.kmLocation.textContent = `事发星系：吉他 (Jita 0.9) · 4-4 空间站门口 · ${diffMode.name}`
  }

  els.kmShipImg.src = renderShipIconDataUrl(summary.maxTier, 120, activeFactionId)
  els.kmMaxShip.textContent = `Lv.${highestShip.level} ${highestShip.hullName}（${highestShip.shortName}）`
  els.kmShipFlavor.textContent = highestShip.flavor

  els.kmTitans.textContent = `${summary.titanCount} 艘`
  els.kmScore.textContent = formatIsk(summary.score)
  els.kmBest.textContent = `${record.bestTitans} 艘泰坦 · ${formatIsk(record.bestScore)}`
  els.kmNewRecord.hidden = !(isNewScoreRecord || isNewTitanRecord)
  if (els.kmShareFallback) els.kmShareFallback.hidden = true

  // 判断是否打败了通过链接发起挑战的群友
  const beatChallenger =
    Boolean(incomingChallenge) &&
    (summary.titanCount > incomingChallenge.t ||
      (summary.titanCount === incomingChallenge.t && summary.score > incomingChallenge.s))
  els.kmChallengeWin.hidden = !beatChallenger

  els.kmModal.hidden = false
}

function closeAllModals() {
  els.kmModal.hidden = true
  els.posterModal.hidden = true
  els.guideModal.hidden = true
  if (els.infoModal) els.infoModal.hidden = true
}

/** 打开页脚站点信息 / 合规声明 / 反馈 / 访问统计口径弹窗（复用站群统一文案） */
function openFooterInfoModal(kind) {
  if (!els.infoModal || !els.infoModalBody) return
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
      <h3>隐私与本地存储（LocalStorage / Cookie）说明</h3>
      <p>${SITE_COMPLIANCE.privacyNotice}</p>
    `
  } else if (kind === 'stats') {
    els.infoModalKicker.textContent = 'VISITOR STATS // 访问统计说明'
    els.infoModalTitle.textContent = '访问统计口径与防刷新规则'
    els.infoModalBody.innerHTML = `
      <div class="stats-note-box">
        <span class="stats-note-box__title">今日访问量 / 总访问量（PV）</span>
        <p>按<strong>北京时间（UTC+8）</strong>自然日切分统计。同一浏览器在 <strong class="mono">30 分钟</strong>冷却期内重复刷新或在大厅与各小游戏间切换时仅读取最新数据、不重复计次。</p>
      </div>
      <div class="stats-note-box">
        <span class="stats-note-box__title">总访问人数（UV）</span>
        <p>按浏览器本地存储的匿名标记去重统计累计独立访客数：同一设备同一浏览器首次访问计为 1 人。</p>
      </div>
      <div class="stats-note-box">
        <span class="stats-note-box__title">全服累计开局数</span>
        <p>采用独立统计命名空间，与网站访问量完全隔离、互不干扰。只有玩家在游戏内真实投放第 1 艘舰船才计为 1 局，并设 <strong class="mono">15 秒</strong>防刷冷却。</p>
      </div>
      <div class="stats-note-box stats-note-box--accent">
        <span class="stats-note-box__title">隐私与本地预览说明</span>
        <p>本站仅统计不关联个人身份的匿名聚合数值，本地预览与后台标签页仅只读查询，不污染线上真实数据。</p>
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

/** 创建核心游戏引擎 */
const engine = new TitanDropEngine({
  difficultyId: activeDifficultyId,
  onStateChange: (snapshot) => {
    syncHud(snapshot)
  },
  onDrop: (tier) => {
    sound.playDrop(tier)
    persistCurrentRunNow()
    scheduleAutosave(750)
    if (!currentRunReported) {
      currentRunReported = true
      void reportGamePlayStart('titan', { officialOrigin: SITE_COMPLIANCE.siteUrl }).then(
        (stats) => {
          if (stats) renderGlobalPlays(stats)
        }
      )
    }
  },
  onMerge: ({ newTier, combo, isTitan }) => {
    if (!isTitan) {
      sound.playMerge(newTier, combo)
    }
    scheduleAutosave(350)
  },
  onTitanForged: ({ titanCount }) => {
    sound.playTitanFanfare()
    els.titanStatCard.classList.remove('is-celebrating')
    void els.titanStatCard.offsetWidth
    els.titanStatCard.classList.add('is-celebrating')
    scheduleAutosave(300)
    showToast(`👑 恭喜！已成功手搓第 ${titanCount} 艘泰坦！`, 3000)
  },
  onDoomsday: ({ scoreDelta }) => {
    sound.playDoomsdayExplosion()
    scheduleAutosave(300)
    showToast(`💥 双泰坦末日武器超载！+${formatIsk(scoreDelta)}`, 3200)
  },
  onShake: () => {
    sound.playGravityShake()
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate([35, 25, 55])
      } catch {}
    }
    scheduleAutosave(650)
  },
  onDangerTick: ({ status, progress }) => {
    if (status === 'warning') {
      sound.playLowStructureAlarm(false, 0)
    } else if (status === 'breach') {
      sound.playLowStructureAlarm(true, progress)
    }
  },
  onGameOver: (summary) => {
    if (autosaveTimer) {
      clearTimeout(autosaveTimer)
      autosaveTimer = null
    }
    clearAutosaveState(activeDifficultyId)
    sound.playGameOver()
    openKillmailModal(summary)
  },
})

/** 绑定触屏与鼠标 PointerEvent 瞄准投放 */
function bindCanvasPointerControls() {
  const canvas = els.canvas

  canvas.addEventListener('pointerdown', (e) => {
    if (engine.isGameOver) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    e.preventDefault()
    sound.unlock()

    activePointerId = e.pointerId
    try {
      canvas.setPointerCapture(e.pointerId)
    } catch {
      // 部分移动端 WebView 可能不支持 capture，安全忽略
    }
    engine.setAiming(true)
    engine.setAimX(renderer.clientXToWorldX(e.clientX))
  })

  canvas.addEventListener('pointermove', (e) => {
    if (engine.isGameOver) return
    if (e.pointerType === 'mouse') {
      engine.setAimX(renderer.clientXToWorldX(e.clientX))
      return
    }
    if (activePointerId === e.pointerId) {
      e.preventDefault()
      engine.setAimX(renderer.clientXToWorldX(e.clientX))
    }
  })

  const releasePointer = (e, shouldDrop) => {
    if (activePointerId !== e.pointerId) return
    activePointerId = null
    try {
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId)
      }
    } catch {
      // ignore
    }
    const worldX = renderer.clientXToWorldX(e.clientX)
    engine.setAiming(false)
    if (shouldDrop && !engine.isGameOver) {
      engine.dropCurrentShip(worldX)
    }
  }

  canvas.addEventListener('pointerup', (e) => releasePointer(e, true))
  canvas.addEventListener('pointercancel', (e) => releasePointer(e, false))

  // 键盘无障碍辅助操作（左右方向键 / A D 微调瞄准，空格/回车投放）
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && els.infoModal && !els.infoModal.hidden) {
      els.infoModal.hidden = true
      return
    }
    if (
      engine.isGameOver ||
      !els.guideModal.hidden ||
      !els.posterModal.hidden ||
      (els.infoModal && !els.infoModal.hidden)
    ) {
      return
    }
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
      engine.setAimX(engine.aimX - 18)
    } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
      engine.setAimX(engine.aimX + 18)
    } else if (e.key === 's' || e.key === 'S') {
      if (document.activeElement && document.activeElement.tagName === 'BUTTON') return
      if (engine.getSnapshot().allowShake) {
        sound.unlock()
        performGravityShake()
      }
    } else if (e.key === ' ' || e.key === 'Enter') {
      if (document.activeElement && document.activeElement.tagName === 'BUTTON') return
      e.preventDefault()
      sound.unlock()
      engine.dropCurrentShip()
    }
  })
}

/** 触发简单版「摇一摇」引力震荡 */
function performGravityShake() {
  const ok = engine.triggerShake()
  if (!ok) {
    const snap = engine.getSnapshot()
    if (snap.allowShake && snap.shakeCooldownMs > 0) {
      const sec = Math.ceil(snap.shakeCooldownMs / 1000)
      showToast(`📳 引力震荡充能中，还需 ${sec} 秒`, 1400)
    }
    return false
  }
  showToast('📳 引力波已释放！星域舰船震荡重组中', 1600)
  return true
}

/** 绑定手机物理摇晃（DeviceMotionEvent）监听，仅在简单版激活 */
function ensureMotionShakeListener() {
  if (motionListenerBound || typeof window === 'undefined' || !('DeviceMotionEvent' in window)) {
    return
  }
  motionListenerBound = true
  let lastX = null
  let lastY = null
  let lastZ = null

  window.addEventListener('devicemotion', (ev) => {
    if (
      activeDifficultyId !== 'easy' ||
      engine.isGameOver ||
      !els.kmModal.hidden ||
      !els.guideModal.hidden ||
      !els.posterModal.hidden ||
      (els.infoModal && !els.infoModal.hidden)
    ) {
      return
    }
    const acc = ev.accelerationIncludingGravity || ev.acceleration
    if (!acc || acc.x == null || acc.y == null || acc.z == null) return

    if (lastX !== null) {
      const delta = Math.abs(acc.x - lastX) + Math.abs(acc.y - lastY) + Math.abs(acc.z - lastZ)
      const now = Date.now()
      if (delta > 26 && now - lastMotionShakeAt > 1200) {
        lastMotionShakeAt = now
        sound.unlock()
        performGravityShake()
      }
    }
    lastX = acc.x
    lastY = acc.y
    lastZ = acc.z
  })
}

/** 绑定顶部按钮与弹窗交互 */
function bindUiEvents() {
  // 在子路径 /titan/ 下直接返回游戏大厅 ../；单独跑 dev:titan 根路径时回跳线上大厅
  const inSubpath = window.location.pathname.includes('/titan')
  els.mainSiteLink.href = inSubpath
    ? GAME_CONFIG.MAIN_SITE_URL
    : 'https://games.xn--eve-0i3e503eduh.top/'

  if (incomingChallenge) {
    els.challengeBannerText.textContent = buildChallengeBannerText(incomingChallenge)
    els.challengeBanner.hidden = false
  }

  els.challengeBannerClose.addEventListener('click', () => {
    sound.playUiClick()
    els.challengeBanner.hidden = true
  })

  els.btnTheme?.addEventListener('click', () => {
    sound.unlock()
    sound.playUiClick()
    const next = toggleSyncedTheme(currentTheme)
    syncThemeButton(next)
    showToast(next === 'light' ? '☀️ 已切换至浅色主题' : '🌙 已切换至深空暗色主题', 1500)
  })

  els.btnMute.addEventListener('click', () => {
    const muted = sound.toggleMute()
    syncMuteButton()
    showToast(muted ? '🔇 音效已静音' : '🔊 音效已开启', 1500)
  })

  const restartGame = () => {
    sound.unlock()
    sound.playUiClick()
    if (autosaveTimer) {
      clearTimeout(autosaveTimer)
      autosaveTimer = null
    }
    clearAutosaveState(activeDifficultyId)
    closeAllModals()
    lastSummary = null
    latestPosterDataUrl = ''
    currentRunReported = false
    engine.reset()
    showToast('新克隆体已就绪，祝你在吉他好运！', 1800)
  }

  els.btnRestart.addEventListener('click', restartGame)
  els.btnPlayAgain.addEventListener('click', restartGame)

  // 简单版「摇一摇」按钮（同时在 iOS 13+ 首次手势时请求摇晃传感器权限）
  els.btnShake?.addEventListener('click', async () => {
    sound.unlock()
    if (
      typeof DeviceMotionEvent !== 'undefined' &&
      typeof DeviceMotionEvent.requestPermission === 'function' &&
      !motionListenerBound
    ) {
      try {
        const perm = await DeviceMotionEvent.requestPermission()
        if (perm === 'granted') ensureMotionShakeListener()
      } catch {
        // 拒绝传感器权限时仍可正常点击按钮使用摇一摇
      }
    } else {
      ensureMotionShakeListener()
    }
    performGravityShake()
  })

  // 非 iOS 权限门禁设备直接挂载摇晃监听
  if (
    typeof DeviceMotionEvent !== 'undefined' &&
    typeof DeviceMotionEvent.requestPermission !== 'function'
  ) {
    ensureMotionShakeListener()
  }

  // 顶部难度模式切换（简单版 / 中等版）
  els.difficultySwitcher?.addEventListener('click', (e) => {
    const btn = /** @type {HTMLElement | null} */ (e.target)?.closest?.('.difficulty-pill')
    if (!btn) return
    const nextDifficulty = btn.getAttribute('data-difficulty')
    if (nextDifficulty) {
      sound.unlock()
      switchDifficultyMode(nextDifficulty, true)
    }
  })

  // 顶部阵营皮肤切换
  els.factionSwitcher?.addEventListener('click', (e) => {
    const btn = /** @type {HTMLElement | null} */ (e.target)?.closest?.('.faction-pill')
    if (!btn) return
    const nextFaction = btn.getAttribute('data-faction')
    if (nextFaction) {
      sound.unlock()
      switchFactionSkin(nextFaction, true)
    }
  })

  // 移动端图鉴弹窗
  els.btnGuide.addEventListener('click', () => {
    sound.playUiClick()
    els.guideModal.hidden = false
  })
  els.guideModalClose.addEventListener('click', () => {
    sound.playUiClick()
    els.guideModal.hidden = true
  })
  els.guideModal.addEventListener('click', (e) => {
    if (e.target === els.guideModal) els.guideModal.hidden = true
  })

  // 一键复制分级 QQ 群装逼文案 + 带参挑战链接
  els.btnCopyShare.addEventListener('click', async () => {
    if (!lastSummary) return
    sound.playUiClick()
    const shareUrl = buildChallengeUrl(lastSummary)
    const shareText = buildShareText({
      titanCount: lastSummary.titanCount,
      score: lastSummary.score,
      maxTier: lastSummary.maxTier,
      difficultyId: lastSummary.difficultyId,
      shareUrl,
    })
    const copied = await copyToClipboard(shareText)
    if (copied) {
      if (els.kmShareFallback) els.kmShareFallback.hidden = true
      showToast('✅ 战绩与挑战链接已复制，快去 QQ 群装逼！', 2800)
    } else {
      if (els.kmShareFallback && els.kmShareTextarea) {
        els.kmShareTextarea.value = shareText
        els.kmShareFallback.hidden = false
        els.kmShareTextarea.focus()
        els.kmShareTextarea.select()
      }
      showToast('📋 已为你展开战绩文本框，直接长按或 Ctrl+C 复制', 3000)
    }
  })

  // 生成并预览/下载 Canvas 竖版战损图
  els.btnSavePoster.addEventListener('click', () => {
    if (!lastSummary) return
    sound.playUiClick()
    latestPosterDataUrl = generateKillmailPoster({
      boardCanvas: els.canvas,
      summary: lastSummary,
      bestRecord,
      factionId: activeFactionId,
    })
    if (!latestPosterDataUrl) {
      showToast('战损图生成失败，请重试')
      return
    }
    els.posterPreviewImg.src = latestPosterDataUrl
    els.posterModal.hidden = false
    showToast('🖼️ 战损图已生成！手机端可长按图片保存发群', 2800)
  })

  els.btnDownloadPoster.addEventListener('click', () => {
    if (!latestPosterDataUrl) return
    sound.playUiClick()
    const stamp = new Date().toISOString().slice(0, 10)
    downloadPoster(latestPosterDataUrl, `合成大泰坦-战损单-${stamp}.png`)
    showToast('⬇️ 战损图 PNG 已开始下载', 2200)
  })

  const closePosterModal = () => {
    sound.playUiClick()
    els.posterModal.hidden = true
  }
  els.posterModalClose.addEventListener('click', closePosterModal)
  els.btnClosePoster.addEventListener('click', closePosterModal)
  els.posterModal.addEventListener('click', (e) => {
    if (e.target === els.posterModal) closePosterModal()
  })

  // 站群标准页脚链接与弹窗绑定
  if (els.footerGithub) els.footerGithub.href = SITE_COMPLIANCE.githubRepoUrl
  if (els.footerCopyright) els.footerCopyright.textContent = SITE_COMPLIANCE.copyrightText
  if (els.footerIcp) {
    els.footerIcp.textContent = SITE_COMPLIANCE.icpNumber
    els.footerIcp.href = SITE_COMPLIANCE.icpUrl
  }
  els.footerAbout?.addEventListener('click', () => {
    sound.playUiClick()
    openFooterInfoModal('about')
  })
  els.footerNotice?.addEventListener('click', () => {
    sound.playUiClick()
    openFooterInfoModal('notice')
  })
  els.footerFeedback?.addEventListener('click', () => {
    sound.playUiClick()
    openFooterInfoModal('feedback')
  })
  els.footerStatsInfo?.addEventListener('click', () => {
    sound.playUiClick()
    openFooterInfoModal('stats')
  })
  els.infoModalClose?.addEventListener('click', () => {
    sound.playUiClick()
    els.infoModal.hidden = true
  })
  els.infoModal?.addEventListener('click', (e) => {
    if (e.target === els.infoModal) els.infoModal.hidden = true
  })

  // 监听窗口尺寸变化以保持 HiDPI 清晰度
  window.addEventListener('resize', () => {
    renderer.resize()
  })

  // 切后台、锁屏、返回 QQ 聊天或关闭标签页前立即强存棋盘，保障手机端断点续玩
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) persistCurrentRunNow()
  })
  window.addEventListener('pagehide', persistCurrentRunNow)
  window.addEventListener('beforeunload', persistCurrentRunNow)
  setInterval(() => {
    if (!document.hidden && !engine.isGameOver && engine.dropCount > 0) {
      persistCurrentRunNow()
    }
  }, 6000)
}

renderDifficultySwitcher()
renderFactionSwitcher()
renderEvolutionLists(engine.maxTier)
syncMuteButton()
syncHud(engine.getSnapshot())
bindCanvasPointerControls()
bindUiEvents()
subscribeThemeSync(syncThemeButton, 'dark')

// 启动时自动检测并恢复上次未完成的对局
if (tryResumeAutosave(activeDifficultyId)) {
  const mode = getDifficultyMode(activeDifficultyId)
  showToast(
    `💾 已恢复【${mode.name}】未完成对局（${formatIsk(engine.score)}），点「重开」可开新局`,
    3200
  )
}

// 预加载当前阵营皮肤的全部 11 级官方 EVE 3D 舰船渲染图（国服 ⇄ 欧服自动回退）
preloadFactionShipImages(activeFactionId, scheduleVisualRefresh)

// 静默同步访问人数统计（与大厅共享 30 分钟冷却，避免直达 /titan/?c=... 的群友漏统计）
initVisitorCounts({
  officialOrigin: SITE_COMPLIANCE.siteUrl,
  siteId: 'games',
  apiBase: import.meta.env.VITE_VISITOR_API_URL || '',
})

// 加载《合成大泰坦》全服累计开局数（只读查询，真实投放第 1 艘船时才计 1 局）
void fetchGamePlayCount('titan', { officialOrigin: SITE_COMPLIANCE.siteUrl }).then((stats) => {
  if (stats) renderGlobalPlays(stats)
})

// 暴露只读调试挂钩，便于本地自动化验证（不影响正常玩家体验）
if (typeof window !== 'undefined') {
  window.__EVE_TITAN_DEBUG__ = {
    engine,
    renderer,
    sound,
    getActiveFactionId,
    getActiveDifficultyId: () => activeDifficultyId,
    switchDifficultyMode,
    switchFactionSkin,
    persistCurrentRunNow,
    getSnapshot: () => engine.getSnapshot(),
    triggerTestGameOver: () => engine.triggerGameOver(),
  }
}

// 主渲染与物理步进循环
let lastFrameMs = performance.now()
function frameLoop(nowMs) {
  const deltaMs = nowMs - lastFrameMs
  lastFrameMs = nowMs
  engine.step(deltaMs)
  renderer.render(engine, nowMs)
  requestAnimationFrame(frameLoop)
}
requestAnimationFrame(frameLoop)
