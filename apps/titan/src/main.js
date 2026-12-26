import { bestBombCenter, cycleBombBurst, cycleSingleBurst, getStrikeSelection, maxSingleBurst, strikeCost, strikeTarget, targets, toggleStrikeSelection, aimCarrier, fireCarrier, carrierOrigin, weapons } from './game/carrier.js'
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
  TITAN_PROMO_VIDEO,
  fetchGamePlayCount,
  initVisitorCounts,
  reportGamePlayStart,
  subscribeThemeSync,
  toggleSyncedTheme,
} from '@eve-games/shared'
import {
  BOSON_WEAPON_CONFIG,
  DIFFICULTY_MODES,
  FACTION_SKINS,
  GAME_CONFIG,
  SHIPS,
  TITAN_FLEET_LIMIT,
  getDifficultyMode,
  getFactionLanceConfig,
  getFactionReaperConfig,
  getFactionShipConfig,
  getFactionSkin,
} from './config/ships.js'
import { GAME_VERSIONS, getGameVersion } from './config/versions.js'
import { SoundEngine } from './game/audio.js'
import { TitanDropEngine } from './game/engine.js'
import { GameRenderer } from './game/renderer.js'
import {
  getActiveFactionId,
  preloadFactionShipImages,
  renderShipIconDataUrl,
  getSettlementShipImage,
  setActiveFactionId,
} from './game/shipSprites.js'
import { formatEveTimestamp, formatIsk } from './utils/format.js'
import {
  BILIBILI_AUTHOR_UID,
  isMobileUserAgent,
  launchBilibiliSpace,
} from './utils/bilibili.js'
import { downloadPoster, generateKillmailPoster } from './utils/poster.js'
import {
  buildChallengeBannerText,
  buildChallengeUrl,
  buildShareText,
  copyToClipboard,
  decodeChallenge,
} from './utils/share.js'
import {
  attachBestRecordPoster,
  attachRecentRunPoster,
  clearAutosaveState,
  loadAutosaveState,
  loadBestRecord,
  loadRecentRuns,
  loadDifficultyPreference,
  loadFactionPreference,
  loadVersionPreference,
  saveAutosaveState,
  saveDifficultyPreference,
  saveFactionPreference,
  saveRunToRecord,
  saveVersionPreference,
} from './utils/storage.js'

const $ = (id) => document.getElementById(id)

const carrierButtons = Array.from(document.querySelectorAll('[data-carrier]'))
  .filter(btn => btn instanceof HTMLButtonElement)

const els = {
  challengeBanner: $('challenge-banner'),
  challengeBannerText: $('challenge-banner-text'),
  challengeBannerClose: $('challenge-banner-close'),
  mainSiteLink: $('main-site-link'),
  brandAvatarIcon: $('brand-avatar-icon'),
  btnVersion: $('btn-version'),
  versionModal: $('version-modal'),
  versionModalClose: $('version-modal-close'),
  versionList: $('version-list'),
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
  shakeRowGtfo: $('shake-row-gtfo'),
  shakeRowTitan: $('shake-row-titan'),
  btnShake: $('btn-shake'),
  strikeWeaponIcon: $('strike-weapon-icon'),
  bombWeaponIcon: $('bomb-weapon-icon'),
  shakeWeaponIcon: $('shake-weapon-icon'),
  shakeBtnText: $('shake-btn-text'),
  btnTitanMenu: $('btn-titan-menu'),
  titanMenuIcon: $('titan-menu-icon'),
  titanMenuText: $('titan-menu-text'),
  titanMenuCharges: $('titan-menu-charges'),
  titanWeaponMenu: $('titan-weapon-menu'),
  btnLance: $('btn-lance'),
  singleWeaponIcon: $('single-weapon-icon'),
  lanceWeaponIcon: $('lance-weapon-icon'),
  lanceBtnText: $('lance-btn-text'),
  btnBoson: $('btn-boson'),
  bosonWeaponIcon: $('boson-weapon-icon'),
  bosonBtnText: $('boson-btn-text'),
  btnReaper: $('btn-reaper'),
  reaperWeaponIcon: $('reaper-weapon-icon'),
  reaperBtnText: $('reaper-btn-text'),
  stageHint: $('stage-hint'),
  canvas: /** @type {HTMLCanvasElement} */ ($('game-canvas')),
  desktopEvoList: $('desktop-evolution-list'),
  mobileEvoList: $('mobile-evolution-list'),
  guideModal: $('guide-modal'),
  guideModalClose: $('guide-modal-close'),
  kmModal: $('km-modal'),
  kmCard: document.querySelector('.modal-card--km'),
  kmVersion: $('km-version'),
  kmTime: $('km-time'),
  kmHeadline: $('km-headline'),
  kmLocation: $('km-location'),
  kmChallengeWin: $('km-challenge-win'),
  kmShipImg: /** @type {HTMLImageElement} */ ($('km-ship-img')),
  kmMaxShip: $('km-max-ship'),
  kmShipFlavor: $('km-ship-flavor'),
  kmTitans: $('km-titans'),
  kmScore: $('km-score'),
  kmBest: $('km-best'),
  kmNewRecord: $('km-new-record'),
  btnShareRevive: /** @type {HTMLButtonElement} */ ($('btn-share-revive')),
  btnCopyShare: $('btn-copy-share'),
  kmShareFallback: $('km-share-fallback'),
  kmShareTextarea: $('km-share-textarea'),
  btnSavePoster: $('btn-save-poster'),
  btnPlayAgain: $('btn-play-again'),
  kmBilibiliLink: $('km-bilibili-link'),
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
  brandEmblem: document.querySelector('.brand-emblem'),
  cheatModal: $('cheat-modal'),
  cheatModalClose: $('cheat-modal-close'),
  cheatWaveInput: /** @type {HTMLInputElement | null} */ ($('cheat-wave-input')),
  btnCheatApplyWave: $('btn-cheat-apply-wave'),
  btnCheatRefill: $('btn-cheat-refill'),
  btnCheatSpawnTitan: $('btn-cheat-spawn-titan'),
  btnCheatSpawnSupers: $('btn-cheat-spawn-supers'),
  skillTooltip: $('skill-tooltip'),
  skillTooltipTitle: $('skill-tooltip-title'),
  skillTooltipDesc: $('skill-tooltip-desc'),
  toast: $('toast'),
}

const sound = new SoundEngine()
const renderer = new GameRenderer(els.canvas)

let activeFactionId = setActiveFactionId(loadFactionPreference())
let activeDifficultyId = loadDifficultyPreference()
let activeVersionId = loadVersionPreference()
let incomingChallenge = decodeChallenge(window.location.search)
let carrierKey = ''
let bestRecord = loadBestRecord(activeDifficultyId)
let lastSummary = null
let latestPosterDataUrl = ''
let latestPosterFileName = ''
let posterReturnButton = null
let toastTimer = null
let activePointerId = null
let refreshWeaponAim = () => {}
let resetReviveShareFlow = () => {}
let assetRefreshRaf = 0
let autosaveTimer = null
let currentRunReported = false
let currentTheme = 'dark'

/** 立即将当前局中棋盘进度写入 localStorage（切后台/关页/落船后调用） */
function persistCurrentRunNow() {
  if (autosaveTimer) {
    clearTimeout(autosaveTimer)
    autosaveTimer = null
  }
  if (engine.isGameOver) {
    clearAutosaveState(activeDifficultyId, activeVersionId)
    return
  }
  const snapshot = engine.exportSaveState()
  if (snapshot) {
    saveAutosaveState(snapshot, activeDifficultyId, activeVersionId)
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

/** 尝试恢复指定版本与难度的未完成对局 */
function tryResumeAutosave(difficultyId, versionId = activeVersionId) {
  const saved = loadAutosaveState(difficultyId, versionId)
  if (!saved) return false
  const ok = engine.importSaveState({ ...saved, versionId })
  if (!ok) {
    clearAutosaveState(difficultyId, versionId)
    return false
  }
  currentRunReported = true
  renderEvolutionLists(engine.maxTier)
  syncHud(engine.getSnapshot())
  return true
}

/** 同步左上角版本号徽章与版本日志弹窗 */
function syncVersionBadge() {
  const ver = getGameVersion(activeVersionId)
  if (els.btnVersion) {
    els.btnVersion.textContent = ver.isLegacy ? 'v1.0怀旧' : ver.shortTag
    els.btnVersion.classList.toggle('is-legacy', Boolean(ver.isLegacy))
    els.btnVersion.title = `当前版本：${ver.title}（点击查看更新日志或切换怀旧版）`
  }
}

function renderVersionModal() {
  if (!els.versionList) return
  els.versionList.innerHTML = GAME_VERSIONS.map((ver) => {
    const active = ver.id === activeVersionId
    return `
      <article class="version-card${active ? ' is-active' : ''}${ver.isLegacy ? ' is-legacy' : ''}">
        <div class="version-card__head">
          <div class="version-card__title-wrap">
            <h3 class="version-card__title">${ver.title}</h3>
            <span class="version-card__badge mono">${ver.badgeLabel}</span>
          </div>
          <span class="version-card__date mono">${ver.releaseDate}</span>
        </div>
        <p class="version-card__summary">${ver.summary}</p>
        <ul class="version-card__changes">
          ${ver.highlights.map((item) => `<li>${item}</li>`).join('')}
        </ul>
        <div class="version-card__foot">
          <button
            type="button"
            class="version-switch-btn"
            data-version-id="${ver.id}"
            ${active ? 'disabled' : ''}
          >
            ${active ? '✓ 当前正在游玩' : `切换至 ${ver.tag} 游玩`}
          </button>
        </div>
      </article>
    `
  }).join('')
}

/** 切换游戏版本（支持 v2.1 超级航母武器版 ⇄ v1.0 怀旧版无缝切换与独立存档恢复） */
function switchGameVersion(nextVersionId, announce = true) {
  const ver = getGameVersion(nextVersionId)
  if (ver.id === activeVersionId && announce) {
    if (els.versionModal) els.versionModal.hidden = true
    return
  }

  persistCurrentRunNow()
  activeVersionId = saveVersionPreference(ver.id)
  syncVersionBadge()
  closeAllModals()
  lastSummary = null
  latestPosterDataUrl = ''

  const resumed = tryResumeAutosave(activeDifficultyId, activeVersionId)
  if (!resumed) {
    clearVictoryModalTimer()
    currentRunReported = false
    engine.setVersion(activeVersionId)
    renderEvolutionLists(engine.maxTier)
    syncHud(engine.getSnapshot())
  }

  if (announce) {
    sound.playUiClick()
    showToast(
      resumed
        ? `🕰️ 已切换至【${ver.title}】并恢复未完成对局`
        : `🚀 已切换至【${ver.title}】`,
      2600
    )
  }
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
function hideToast() {
  if (toastTimer) {
    clearTimeout(toastTimer)
    toastTimer = null
  }
  if (els.toast) els.toast.hidden = true
}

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
const factionLogoIds = { caldari: 500001, minmatar: 500002, amarr: 500003, gallente: 500004 }
const insignia = {
  classic: 'M10 1l2 7 7 2-7 2-2 7-2-7-7-2 7-2z',
  amarr: 'M2 15Q10 -8 18 15L10 5Z M10 9v10M6 14h8',
  caldari: 'M2 4h16v5H8v4h10v3H2z M12 6v8',
  gallente: 'M16 5a8 8 0 1 0 1 9l-6-4 7-1M5 10a5 5 0 0 1 8-4',
  minmatar: 'M2 3l8 6 8-6-4 11-4 4-4-4z M10 2v16M3 10h14',
}
function renderFactionSwitcher() {
  if (!els.factionSwitcher) return
  els.factionSwitcher.innerHTML = FACTION_SKINS.map((skin) => {
    const active = skin.id === activeFactionId
    const logoId = factionLogoIds[skin.id]
    const logo = logoId
      ? `<img src="https://images.evetech.net/corporations/${logoId}/logo?size=64" alt="" referrerpolicy="no-referrer" />`
      : ''
    return `
      <button
        type="button"
        class="seg-pill faction-pill${active ? ' is-active' : ''}"
        role="radio"
        aria-checked="${active}"
        data-faction="${skin.id}"
        style="--pill-accent: ${skin.accent}"
        title="${skin.name} · ${skin.subtitle}"
      ><span class="faction-emblem" aria-hidden="true"><svg viewBox="0 0 20 20"><path d="${insignia[skin.id]}"/></svg>${logo}</span>${skin.shortName}</button>
    `
  }).join('')
  for (const img of els.factionSwitcher.querySelectorAll('img')) {
    const reveal = () => img.classList.add('loaded')
    if (img.complete && img.naturalWidth) reveal()
    else img.addEventListener('load', reveal, { once: true })
  }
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

  const resumed = tryResumeAutosave(activeDifficultyId, activeVersionId)
  if (!resumed) {
    clearVictoryModalTimer()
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
    els.kmShipImg.src = getSettlementShipImage(lastSummary.maxTier, activeFactionId)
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
  $('carrier-panel').hidden = !snapshot.carrierEnabled || snapshot.isLanceAiming
  document.querySelectorAll('.carrier-guide').forEach(el => el.toggleAttribute('hidden', !snapshot.carrierEnabled))
  els.hudScore.textContent = formatIsk(snapshot.score)
  els.hudBest.textContent = `历史最佳 ${formatIsk(bestRecord.bestScore)}`
  els.hudTitans.textContent =
    activeVersionId === '2.0'
      ? `${snapshot.titanCount} / ${TITAN_FLEET_LIMIT}`
      : `${snapshot.titanCount} 艘`
  els.hudShipCount.textContent = `总舰船 ${snapshot.shipCount} 艘`

  const nextShip = getFactionShipConfig(snapshot.nextTier, activeFactionId)
  const nextImgUrl = renderShipIconDataUrl(snapshot.nextTier, 64, activeFactionId)
  if (els.nextShipImg.getAttribute('src') !== nextImgUrl) {
    els.nextShipImg.src = nextImgUrl
  }
  els.nextShipName.textContent = nextShip.hullShort

  // 渐进式 TiDi 状态条（位于画布上方外侧，观众一眼可见且绝不遮挡舰船）
  els.hudShipCount.hidden = false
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
    const detailReason =
      snapshot.dangerStatus === 'breach'
        ? `越线临界 · 流速 ${speedPct}%`
        : snapshot.tidiReason === '船体濒临警戒线'
          ? `濒临警戒 · 流速 ${speedPct}%`
          : pct <= 10
            ? `子弹时间 ${speedPct}%`
            : `物理流速 ${speedPct}%`
    if (els.tidiReason) els.tidiReason.textContent = detailReason
    els.tidiBadge.title = `TiDi ${pct}%（总舰船 ${snapshot.shipCount} 艘 · ${detailReason}）`
  }

  // 容器低结构呼吸边框
  els.stageFrame.classList.toggle('is-warning', snapshot.dangerStatus === 'warning')
  els.stageFrame.classList.toggle('is-breach', snapshot.dangerStatus === 'breach')

  // 七个技能固定同排，瞄准时切换到发射确认栏。
  if (els.shakeBar && els.stageHint && els.btnShake && els.shakeBtnText) {
    const showGtfo = Boolean(snapshot.allowShake)
    const showLance = snapshot.carrierEnabled
    const showBar = showGtfo || showLance
    els.shakeBar.hidden = !showBar
    els.stageHint.hidden = showBar

    const hideGtfoRow = !showGtfo || Boolean(snapshot.isLanceAiming)
    if (els.shakeRowGtfo) els.shakeRowGtfo.hidden = hideGtfoRow
    els.btnShake.hidden = hideGtfoRow
    if (showGtfo && !snapshot.isLanceAiming) {
      const cdSec = Math.ceil((snapshot.shakeCooldownMs || 0) / 1000)
      const charges = snapshot.shakeCharges ?? 0
      els.btnShake.dataset.state = !charges ? '已耗尽' : cdSec ? cdSec + 's' : '×' + charges
      const maxShake = GAME_CONFIG.MAX_SHAKE_CHARGES
      if (snapshot.shakeActive) {
        els.shakeBtnText.textContent = '引力传输力场振荡器 · 传输中'
        els.btnShake.disabled = true
      } else if (charges <= 0) {
        els.shakeBtnText.textContent = '引力传输力场振荡器 · 已耗尽'
        els.btnShake.disabled = true
      } else if (cdSec > 0) {
        els.shakeBtnText.textContent = `引力传输力场振荡器 · ${cdSec}s`
        els.btnShake.disabled = true
      } else if (snapshot.shipCount === 0 || snapshot.isGameOver) {
        els.shakeBtnText.textContent = `引力传输力场振荡器 ×${charges}/${maxShake}`
        els.btnShake.disabled = true
      } else if (!snapshot.shakeReady) {
        els.shakeBtnText.textContent = '引力传输力场振荡器 · 仅剩旗舰'
        els.btnShake.disabled = true
      } else {
        els.shakeBtnText.textContent = `引力传输力场振荡器 ×${charges}/${maxShake}`
        els.btnShake.disabled = false
      }
      els.btnShake.classList.toggle('is-full', !els.btnShake.disabled && charges >= maxShake)
    }

    if (els.shakeRowTitan) els.shakeRowTitan.hidden = !showLance
    if (showLance && !snapshot.isLanceAiming) {
      carrierKey = ''
    }
    const aimingLance = Boolean(snapshot.isLanceAiming && snapshot.lanceAimWeapon === 'lance')
    const aimingBoson = Boolean(snapshot.isLanceAiming && snapshot.lanceAimWeapon === 'boson')
    const aimingReaper = Boolean(snapshot.isLanceAiming && snapshot.lanceAimWeapon === 'reaper')
    const canFireTitanWeapon =
      Boolean(snapshot.lanceCharges > 0 && snapshot.hasTitanOnBoard) &&
      !snapshot.lanceActive &&
      !snapshot.isGameOver

    if (els.btnTitanMenu && els.titanMenuText) {
      const maxLance = GAME_CONFIG.MAX_LANCE_CHARGES
      if (snapshot.lanceActive) {
        els.titanMenuText.textContent = '泰坦末日 · 发射中'
      } else if (!snapshot.lanceCharges) {
        els.titanMenuText.textContent =
          snapshot.maxTier < 10 ? '泰坦末日 · 需合泰坦' : '泰坦末日 · 已耗尽'
      } else if (!snapshot.hasTitanOnBoard) {
        els.titanMenuText.textContent = `泰坦末日 ×${snapshot.lanceCharges}/${maxLance} 需泰坦`
      } else {
        els.titanMenuText.textContent = `泰坦末日 ×${snapshot.lanceCharges}/${maxLance}`
      }
      if (els.titanMenuCharges) {
        els.titanMenuCharges.textContent = `共享充能 ×${snapshot.lanceCharges}/${maxLance}`
      }
      els.btnTitanMenu.classList.toggle('is-full', canFireTitanWeapon && snapshot.lanceCharges >= maxLance)
      els.btnTitanMenu.disabled = !canFireTitanWeapon
      if (!canFireTitanWeapon && els.titanWeaponMenu && !els.titanWeaponMenu.hidden) {
        els.titanWeaponMenu.hidden = true
        els.btnTitanMenu.setAttribute('aria-expanded', 'false')
      }
    }

    if (els.btnLance && els.lanceBtnText) {
      const lanceCfg = getFactionLanceConfig(activeFactionId)
      const lanceLabel = lanceCfg.shortName
      els.btnLance.dataset.label = lanceLabel
      els.btnLance.hidden = !showLance
      els.btnLance.style.setProperty('--lance-primary', lanceCfg.primary)
      els.btnLance.style.setProperty('--lance-outer', lanceCfg.outer)
      els.btnLance.classList.toggle('is-aiming', aimingLance)
      els.lanceBtnText.textContent = lanceLabel
      els.btnLance.disabled = !canFireTitanWeapon
    }

    if (els.btnBoson && els.bosonBtnText) {
      els.btnBoson.hidden = !showLance
      els.btnBoson.classList.toggle('is-aiming', aimingBoson)
      els.bosonBtnText.textContent = BOSON_WEAPON_CONFIG.name
      els.btnBoson.disabled = !canFireTitanWeapon
    }

    if (els.btnReaper && els.reaperBtnText) {
      const reaperCfg = getFactionReaperConfig(activeFactionId)
      const reaperLabel = reaperCfg.name.replace(/^「[^」]+」/, '')
      els.btnReaper.dataset.label = reaperLabel
      els.btnReaper.hidden = !showLance
      els.btnReaper.classList.toggle('is-aiming', aimingReaper)
      els.reaperBtnText.textContent = reaperLabel
      els.btnReaper.disabled = !canFireTitanWeapon
    }


  }

  highlightUnlockedTiers(snapshot.maxTier)
}

let kmDismissGuardTimer = null
let victoryModalTimer = null
let restartConfirmTimer = null
const RESTART_PROMPT = '⚠️ 再次点击右上角重开按钮，确认清空当前对局'
let restartConfirmation = null

function resetRestartConfirm() {
  if (restartConfirmTimer !== null) clearTimeout(restartConfirmTimer)
  restartConfirmTimer = null
  if (restartConfirmation && els.toast?.textContent === RESTART_PROMPT) hideToast()
  restartConfirmation = null
  els.btnRestart?.classList.remove('is-confirm-restart')
}

function clearVictoryModalTimer() {
  if (victoryModalTimer) {
    clearTimeout(victoryModalTimer)
    victoryModalTimer = null
  }
}

function clearKmDismissGuard() {
  if (kmDismissGuardTimer) {
    clearInterval(kmDismissGuardTimer)
    kmDismissGuardTimer = null
  }
  const closeBtn = /** @type {HTMLButtonElement | null} */ ($('km-modal-close'))
  if (closeBtn) closeBtn.disabled = false
  if (els.btnPlayAgain) els.btnPlayAgain.disabled = false
}

/** 终局立即保存，烟花期间刷新、重开或切换模式也不会丢失战绩。 */
function archiveRun(summary) {
  if (summary.isCheatRun) return { record: bestRecord, isNewScoreRecord: false, isNewTitanRecord: false }

  const saved = saveRunToRecord({ ...summary, factionId: activeFactionId }, activeDifficultyId)
  const { record, isBestRun, runTime } = saved
  bestRecord = record
  els.hudBest.textContent = `历史最佳 ${formatIsk(record.bestScore)}`

  // 即使画布导出失败，已经保存的成绩和结算弹窗仍然可用。
  try {
    renderer.render(engine, performance.now(), { cleanSnapshot: true })
    const archivePosterUrl = generateKillmailPoster({
      boardCanvas: els.canvas,
      summary,
      bestRecord: record,
      factionId: activeFactionId,
      format: 'image/jpeg',
      quality: 0.82,
    })
    if (archivePosterUrl) {
      attachRecentRunPoster(runTime, archivePosterUrl)
      if (isBestRun) {
        attachBestRecordPoster(activeDifficultyId, archivePosterUrl, {
          factionId: activeFactionId,
          versionId: summary.versionId || activeVersionId,
          fleetFull: summary.fleetFull,
          time: runTime,
        })
      }
    }
  } catch (error) {
    console.warn('战报截图保存失败', error)
  }
  return saved
}

function openKillmailModal(summary, { record, isNewScoreRecord, isNewTitanRecord }) {
  lastSummary = summary
  latestPosterDataUrl = ''
  const highestShip = getFactionShipConfig(summary.maxTier, activeFactionId)
  const diffMode = getDifficultyMode(summary.difficultyId || activeDifficultyId)
  const verCfg = getGameVersion(summary.versionId || activeVersionId)
  const hasTitan = summary.titanCount > 0

  els.kmCard?.classList.toggle('has-titan', hasTitan)
  els.kmCard?.classList.toggle('is-fleet-full', Boolean(summary.fleetFull))
  if (els.kmVersion) {
    els.kmVersion.textContent = summary.isCheatRun ? `${verCfg.tag} · 作弊测试` : verCfg.tag
    els.kmVersion.classList.toggle('is-legacy', Boolean(verCfg.isLegacy))
  }
  els.kmTime.textContent = formatEveTimestamp()
  document.querySelector('#km-modal .km-badge').textContent = summary.fleetFull
    ? 'VICTORY // 舰队满编' : 'KILL REPORT // 击毁报告'
  els.kmHeadline.textContent = summary.fleetFull
    ? '恭喜你合成满编泰坦舰队！'
    : summary.titanCount >= 2
      ? '你的泰坦旗舰编队在吉他门口惨遭强拆'
      : summary.titanCount === 1
        ? `你的${highestShip.hullName}泰坦在吉他门口惨遭强拆`
        : '你的舰队在吉他门口惨遭强拆'
  if (els.kmLocation) {
    els.kmLocation.textContent = `${summary.fleetFull ? "集结星系" : "事发星系"}：吉他 (Jita 0.9) · ${diffMode.name} · ${verCfg.tag}`
  }

  els.kmShipImg.src = getSettlementShipImage(summary.maxTier, activeFactionId)
  els.kmMaxShip.textContent = `Lv.${highestShip.level} ${highestShip.hullName}（${highestShip.shortName}）`
  els.kmShipFlavor.textContent = highestShip.flavor

  els.kmTitans.textContent = summary.fleetFull
    ? `${summary.titanCount} / ${TITAN_FLEET_LIMIT}（满编）`
    : `${summary.titanCount} 艘`
  els.kmScore.textContent = formatIsk(summary.score)
  els.kmBest.textContent = record.bestRun
    ? `${record.bestRun.titanCount} 艘泰坦 · ${formatIsk(record.bestRun.score)}`
    : `最多 ${record.bestTitans} 艘 · 最高 ${formatIsk(record.bestScore)}`
  els.kmNewRecord.hidden = !(isNewScoreRecord || isNewTitanRecord)
  if (els.kmShareFallback) els.kmShareFallback.hidden = true
  if (els.btnShareRevive) {
    resetReviveShareFlow()
    els.btnShareRevive.hidden = Boolean(summary.fleetFull || summary.reviveUsed || summary.isCheatRun)
  }
  els.btnSavePoster.textContent = summary.fleetFull ? '🏆 保存满编纪念图' : '🖼️ 保存战损图'
  const playAgainLabel = summary.fleetFull
    ? '↺ 再来一局（开启新舰队）'
    : '↺ 再来一局（激活克隆体）'

  // 判断是否打败了通过链接发起挑战的群友
  const beatChallenger =
    Boolean(incomingChallenge) &&
    (summary.titanCount > incomingChallenge.t ||
      (summary.titanCount === incomingChallenge.t && summary.score > incomingChallenge.s))
  els.kmChallengeWin.hidden = !beatChallenger

  els.kmModal.hidden = false
  els.kmModal.querySelector('.modal-card').scrollTop = 0

  // 满编胜利已有 3 秒冻结烟花缓冲；普通战败则在弹窗内保留 3 秒防误触缓冲
  clearKmDismissGuard()
  if (summary.fleetFull) {
    els.btnPlayAgain.textContent = playAgainLabel
  } else {
    const closeBtn = /** @type {HTMLButtonElement | null} */ ($('km-modal-close'))
    let guardSec = 3
    if (closeBtn) closeBtn.disabled = true
    els.btnPlayAgain.disabled = true
    els.btnPlayAgain.textContent = `↺ 再来一局（${guardSec}s）`
    kmDismissGuardTimer = setInterval(() => {
      guardSec -= 1
      if (guardSec <= 0 || els.kmModal.hidden) {
        clearKmDismissGuard()
        els.btnPlayAgain.textContent = playAgainLabel
        if (!els.kmModal.hidden) closeBtn?.focus({ preventScroll: true })
      } else {
        els.btnPlayAgain.textContent = `↺ 再来一局（${guardSec}s）`
      }
    }, 1000)
  }
}

function closeAllModals() {
  resetRestartConfirm()
  clearVictoryModalTimer()
  clearKmDismissGuard()
  resetReviveShareFlow()
  els.kmModal.hidden = true
  els.posterModal.hidden = true
  els.guideModal.hidden = true
  if (els.versionModal) els.versionModal.hidden = true
  if (els.infoModal) els.infoModal.hidden = true
  if (els.cheatModal) els.cheatModal.hidden = true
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
  versionId: activeVersionId,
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
  onTitanForged: () => {
    sound.playTitanFanfare()
    els.titanStatCard.classList.remove('is-celebrating')
    void els.titanStatCard.offsetWidth
    els.titanStatCard.classList.add('is-celebrating')
    if (engine.fleetFull) return
    scheduleAutosave(300)
  },
  onFighterMissile: (idx) => sound.playFighterMissile(idx),
  onWeaponImpact: () => sound.playWeaponImpact(),
  onWeaponKill: () => sound.playWeaponImpact(true),
  onWeaponResolved: () => {
    if (engine.shipBodies.size || engine.reviveUsed) persistCurrentRunNow()
    else clearAutosaveState(activeDifficultyId, activeVersionId)
  },
  onLanceCharge: ({ weaponType, factionId }) => {
    sound.playDoomsdayCharge(weaponType === 'reaper' ? 0.5 : 0.6, weaponType === 'boson' ? 1.2 : 1.1)
    const name =
      weaponType === 'boson'
        ? BOSON_WEAPON_CONFIG.name
        : weaponType === 'reaper'
          ? getFactionReaperConfig(factionId).name
          : getFactionLanceConfig(factionId).name
    showToast(`⚡ ${name} 正在以泰坦圆心聚能！`, 1400)
  },
  onLanceFire: ({ weaponType, factionId, hitCount, damagedCount, scoreGain }) => {
    scheduleAutosave(400)
    const name =
      weaponType === 'boson'
        ? BOSON_WEAPON_CONFIG.name
        : weaponType === 'reaper'
          ? getFactionReaperConfig(factionId).name
          : getFactionLanceConfig(factionId).name
    if (weaponType === 'reaper') {
      showToast(`🌪️ ${name} 正在 100° 扇形横扫清场！`, 2200)
    } else if (hitCount > 0) {
      showToast(`🔥 ${name} 击毁 ${hitCount} 艘舰船！+${formatIsk(scoreGain)}`, 2800)
    } else if (damagedCount > 0) {
      showToast(`⚡ ${name} 命中重创 ${damagedCount} 艘舰船！`, 2400)
    } else {
      showToast(`🔥 ${name} 撕裂星域！`, 2200)
    }
  },
  onDoomsday: ({ scoreDelta }) => {
    sound.playDoomsdayExplosion()
    scheduleAutosave(300)
    showToast(`💥 双泰坦末日武器超载！+${formatIsk(scoreDelta)}`, 3200)
  },
  onShake: ({ movedCount = 0, immuneCapitalCount = 0 } = {}) => {
    sound.playGravityShake()
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate([35, 25, 55])
      } catch {}
    }
    showToast(
      immuneCapitalCount > 0
        ? `⚡ 虫洞随机传输 ${movedCount} 艘常规舰船（${immuneCapitalCount} 艘旗舰质量过大免疫）`
        : `⚡ 引力传输力场振荡器已激活（传输 ${movedCount} 艘常规船）`,
      2200
    )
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
    resetRestartConfirm()
    clearVictoryModalTimer()
    const result = archiveRun(summary)
    clearAutosaveState(activeDifficultyId, activeVersionId)
    if (summary.fleetFull) {
      // 满编泰坦胜利：画面冻结 3 秒放烟花庆祝，防止狂点手滑，3 秒后再弹出结算弹窗
      victoryModalTimer = setTimeout(() => {
        victoryModalTimer = null
        if (engine.isGameOver && engine.fleetFull && engine.runId === summary.runId) {
          openKillmailModal(summary, result)
        }
      }, 3000)
    } else {
      sound.playGameOver()
      openKillmailModal(summary, result)
    }
  },
})

/** 绑定触屏与鼠标 PointerEvent 瞄准投放 */
function bindCanvasPointerControls() {
  const canvas = els.canvas

  $('btn-single').onclick = () => {
    sound.unlock()
    if (els.titanWeaponMenu) els.titanWeaponMenu.hidden = true
    els.btnTitanMenu?.setAttribute('aria-expanded', 'false')
    if (engine.carrierAim?.kind === 'single') engine.carrierAim = null
    else aimCarrier(engine,'single',210,350)
    updateCarrierPanel()
  }
  const moveTarget = e => {
    const pt = renderer.clientToWorld(e.clientX, e.clientY)
    aimCarrier(engine, engine.carrierAim.kind, pt.x, pt.y)
  }
  for (const btn of carrierButtons) {
    const kind = btn.dataset.carrier
    btn.style.setProperty('--weapon', weapons[kind].color)
    btn.title =
      kind === 'strike'
        ? '无畏炸弹：每合成 1 艘小旗舰 +1 次（上限 10 次），点诱导召唤无畏进场集火秒杀，支持连续多选（常规船 1 次；旗舰满血小旗舰3/大航6/泰坦10次，按剩余血量百分比递减）'
        : '铁骑轰炸：每合成 1 艘大航充能 1 次（上限 4 次，无冷却，可连投），秒杀巡洋及以下，对战巡/战列造成 150 点重创'
    btn.onclick = () => {
      sound.unlock()
      if (engine.carrierAim?.kind === kind) {
        engine.carrierAim = null
      } else if (kind === 'bomb') {
        const pt = bestBombCenter(engine)
        aimCarrier(engine, kind, pt.x, pt.y)
      } else {
        aimCarrier(engine, kind, 210, 350)
      }
    }
  }
  const confirm = /** @type {HTMLButtonElement} */ ($('confirm-fire'))
  const burstToggle = /** @type {HTMLButtonElement | null} */ ($('burst-toggle'))
  const weapon = () => engine.carrierAim?.kind || (engine.isLanceAiming ? engine.lanceAimWeapon : '')
  let selected = false
  let target = null
  let gesture = ''
  let lanceSwitchOriginOnly = false
  let lanceDownPt = null
  const names = {lance:'长枪', boson:'玻色力场', reaper:'收割者'}
  const syncWeaponAim = () => {
    const kind = weapon()
    const aiming = Boolean(kind && !engine.isGameOver)
    if (!aiming) {
      selected = false
      target = null
    }
    if (aiming && target) {
      if (engine.shipBodies.get(target.id) !== target) {
        target = null
        selected = false
        showToast('目标已变化，请重新选择', 1200)
      } else if (engine.carrierAim) {
        Object.assign(engine.carrierAim, target.position)
      }
    }
    if ($('weapon-confirm').hidden === aiming) {
      $('weapon-confirm').hidden = !aiming
      els.shakeBar.classList.toggle('weapon-aim', aiming)
    }
    const supportsLanceBurst =
      aiming &&
      engine.isLanceAiming &&
      (kind === 'boson' || kind === 'reaper') &&
      engine.lanceCharges > 1
    const supportsBombBurst = aiming && kind === 'bomb' && engine.carrierCharges > 1
    const supportsBurstToggle = supportsLanceBurst || supportsBombBurst
    if (burstToggle) {
      burstToggle.hidden = !supportsBurstToggle
      if (supportsBurstToggle) {
        const b = supportsBombBurst
          ? Math.max(1, Math.min(engine.carrierCharges, engine.carrierAim?.burstCount || 1))
          : Math.max(1, Math.min(engine.lanceCharges, engine.lanceAimBurst || 1))
        burstToggle.textContent = `连发 ×${b}`
        burstToggle.classList.toggle('is-multi', b > 1)
      }
    }
    if (aiming) {
      if (kind === 'strike') {
        const { bodies, totalCost } = getStrikeSelection(engine)
        selected = bodies.length > 0
        const atLimit = totalCost >= engine.strikeCharges
        const label = selected
          ? atLimit
            ? `无畏炸弹 · 已选 ${bodies.length} 艘（已达上限 ${totalCost}/${engine.strikeCharges}，点击发射）`
            : `无畏炸弹 · 已选 ${bodies.length} 艘（消耗 ${totalCost}/${engine.strikeCharges} 次，可继续多选）`
          : engine.strikeCharges >= 3
            ? '无畏炸弹 · 可连续点选多艘舰船（常规 1 次 / 满血小旗舰3/大航6/泰坦10次）'
            : '无畏炸弹 · 可连续点选多艘常规船（再点取消）'
        if ($('aim-label').textContent !== label) $('aim-label').textContent = label
        confirm.textContent = '确认发射'
        confirm.disabled = !selected || activePointerId !== null
      } else if (kind === 'single') {
        const lockedTarget =
          engine.carrierAim?.targetId != null
            ? engine.shipBodies.get(engine.carrierAim.targetId)
            : target
        let label = '单体末日 · 请瞄准旗舰（连续点击同一目标可叠加连射）'
        let burstNum = 1
        if (selected && lockedTarget) {
          const maxBurst = maxSingleBurst(engine, lockedTarget)
          burstNum = Math.max(1, Math.min(maxBurst, engine.carrierAim?.burstCount || 1))
          label =
            maxBurst > 1
              ? `单体末日 · 已锁定 ${burstNum} 发（再点目标叠加，最多 ${maxBurst} 发）`
              : '单体末日 · 已锁定（1 发）'
        }
        if ($('aim-label').textContent !== label) $('aim-label').textContent = label
        confirm.textContent = burstNum > 1 ? `发射 ×${burstNum}` : '确认发射'
        confirm.disabled = !selected || activePointerId !== null
      } else if (kind === 'bomb') {
        // 铁骑轰炸默认自动吸附常规船密集区；若圈内无常规船则禁用确认避免白扣充能
        const hitCount = engine.carrierAim ? targets(engine, engine.carrierAim).length : 0
        selected = hitCount > 0
        const b = supportsBombBurst
          ? Math.max(1, Math.min(engine.carrierCharges, engine.carrierAim?.burstCount || 1))
          : 1
        const label = selected
          ? `铁骑轰炸 · 锁定 ${hitCount} 艘常规船，可拖动调整或直接发射`
          : '铁骑轰炸 · 圈内无常规船，请拖动瞄准常规舰船'
        if ($('aim-label').textContent !== label) $('aim-label').textContent = label
        confirm.textContent = b > 1 ? `发射 ×${b}` : '确认发射'
        confirm.disabled = !selected || activePointerId !== null
      } else {
        const multiTitans = engine.isLanceAiming && engine.getTitansOnBoard().length >= 2
        const aimPrompt = multiTitans
          ? ' · 拖动瞄准，点另一艘泰坦切换发射位'
          : ' · 请瞄准'
        const adjustedPrompt = multiTitans ? ' · 可微调或点其他泰坦切换' : ' · 可调整'
        const label = (weapons[kind]?.name || names[kind]) + (selected ? adjustedPrompt : aimPrompt)
        if ($('aim-label').textContent !== label) $('aim-label').textContent = label
        const b = supportsBurstToggle ? Math.max(1, Math.min(engine.lanceCharges, engine.lanceAimBurst || 1)) : 1
        confirm.textContent = b > 1 ? `发射 ×${b}` : '确认发射'
        confirm.disabled = !selected || activePointerId !== null
      }
    }
  }
  refreshWeaponAim = syncWeaponAim
  const cancel = () => {
    engine.carrierAim = null
    engine.toggleLanceAiming(false)
    lanceSwitchOriginOnly = false
    lanceDownPt = null
    syncWeaponAim()
    updateCarrierPanel()
  }
  $('cancel-fire').onclick = cancel
  if (burstToggle) {
    burstToggle.onclick = () => {
      if (engine.carrierAim?.kind === 'bomb') {
        sound.playUiClick()
        cycleBombBurst(engine)
        syncWeaponAim()
        return
      }
      if (!engine.isLanceAiming) return
      sound.playUiClick()
      engine.cycleLanceAimBurst()
      syncWeaponAim()
    }
  }
  const fire = () => {
    if (engine.isGameOver) return
    if (engine.isLanceAiming) {
      if (engine.fireDoomsdayWeapon(engine.lanceAimWeapon, activeFactionId)) {
        hideToast()
        persistCurrentRunNow()
      }
    } else if (engine.carrierAim) {
      const kind = engine.carrierAim.kind
      if (fireCarrier(engine, activeFactionId)) {
        hideToast()
        if (kind === 'single') sound.playDoomsdayCharge(0.12, 0.65)
        else sound.playDoomsdayCharge(0.5, 1.2)
        if (kind === 'bomb') scheduleAutosave(3100)
        else if (engine.shipBodies.size || engine.reviveUsed) persistCurrentRunNow()
        else clearAutosaveState(activeDifficultyId, activeVersionId)
      } else {
        showToast(weapons[kind].hint, 1400)
      }
    }
    syncWeaponAim()
  }
  confirm.onclick = () => {
    syncWeaponAim()
    if (weapon() && !confirm.disabled) fire()
  }
  els.shakeBar.addEventListener('click', syncWeaponAim)
  canvas.addEventListener('pointerdown', (e) => {
    if (engine.isGameOver || activePointerId !== null) return
    gesture = weapon()
    if (gesture) {
      selected = false
      target = null
      syncWeaponAim()
    }
    if (e.pointerType === 'mouse' && e.button !== 0) return
    e.preventDefault()
    sound.unlock()

    activePointerId = e.pointerId
    try {
      canvas.setPointerCapture(e.pointerId)
    } catch {
      // 部分移动端 WebView 可能不支持 capture，安全忽略
    }

    if (engine.carrierAim) return moveTarget(e)
    if (engine.isLanceAiming) {
      const pt = renderer.clientToWorld(e.clientX, e.clientY)
      const currentOrigin = engine.findLanceOriginTitan()
      const hitTitan = engine.findLanceOriginTitanAt(pt.x, pt.y)
      if (hitTitan && currentOrigin && hitTitan.id !== currentOrigin.id) {
        engine.selectLanceOriginTitan(hitTitan)
        lanceSwitchOriginOnly = true
        lanceDownPt = pt
        sound.playUiClick()
        syncWeaponAim()
        return
      }
      lanceSwitchOriginOnly = false
      lanceDownPt = null
      engine.setLanceAimTarget(pt.x, pt.y)
      return
    }

    engine.setAiming(true)
    engine.setAimX(renderer.clientXToWorldX(e.clientX))
  })

  const isPointInsideCanvas = (clientX, clientY) => {
    const rect = canvas.getBoundingClientRect()
    return (
      clientX >= rect.left &&
      clientX <= rect.right &&
      clientY >= rect.top &&
      clientY <= rect.bottom
    )
  }

  canvas.addEventListener('pointermove', (e) => {
    if (weapon() && activePointerId !== e.pointerId) return
    if (engine.carrierAim) {
      if (e.pointerType === 'mouse' || activePointerId === e.pointerId) moveTarget(e)
      return
    }
    if (engine.isGameOver) return
    if (engine.isLanceAiming) {
      if (e.pointerType === 'mouse' || activePointerId === e.pointerId) {
        if (e.pointerType !== 'mouse') e.preventDefault()
        const pt = renderer.clientToWorld(e.clientX, e.clientY)
        if (lanceSwitchOriginOnly && lanceDownPt) {
          if (Math.hypot(pt.x - lanceDownPt.x, pt.y - lanceDownPt.y) > 12) {
            lanceSwitchOriginOnly = false
            engine.setLanceAimTarget(pt.x, pt.y)
          }
          return
        }
        engine.setLanceAimTarget(pt.x, pt.y)
      }
      return
    }
    if (e.pointerType === 'mouse') {
      engine.setAimX(renderer.clientXToWorldX(e.clientX))
      return
    }
    if (activePointerId === e.pointerId) {
      e.preventDefault()
      const inside = isPointInsideCanvas(e.clientX, e.clientY)
      engine.setAiming(inside)
      if (inside) {
        engine.setAimX(renderer.clientXToWorldX(e.clientX))
      }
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
    if (gesture !== weapon()) return
    const insideCanvas = isPointInsideCanvas(e.clientX, e.clientY)
    if (gesture) {
      if (!shouldDrop || engine.isGameOver) {
        cancel()
        return
      }
      const pt = renderer.clientToWorld(e.clientX, e.clientY)
      if (engine.carrierAim) {
        moveTarget(e)
      } else if (lanceSwitchOriginOnly) {
        lanceSwitchOriginOnly = false
        lanceDownPt = null
        selected = false
        showToast('已切换发射泰坦 · 请拖动瞄准方向', 1400)
        syncWeaponAim()
        return
      } else {
        engine.setLanceAimTarget(pt.x, pt.y)
      }
      lanceSwitchOriginOnly = false
      lanceDownPt = null
      selected = insideCanvas
      if (gesture === 'strike') {
        if (insideCanvas) {
          const hit = strikeTarget(engine, engine.carrierAim)
          if (hit) {
            const res = toggleStrikeSelection(engine, hit)
            if (!res.ok && res.reason === 'insufficient') {
              showToast(`💣 次数不足：锁定该船需 ${res.cost} 次（当前剩余可用 ${res.remaining} 次）`, 1800)
            } else if (res.ok) {
              sound.playUiClick()
            }
          }
        }
        selected = getStrikeSelection(engine).bodies.length > 0
      } else if (selected && gesture === 'single') {
        const hit = strikeTarget(engine, engine.carrierAim)
        if (!hit) {
          target = null
          if (engine.carrierAim) {
            engine.carrierAim.targetId = null
            engine.carrierAim.burstCount = 1
          }
          selected = false
          const hitSelfTitan = engine.findLanceOriginTitanAt(pt.x, pt.y)
          showToast(
            hitSelfTitan && !engine.findLanceOriginTitan(hitSelfTitan)
              ? '泰坦无法对自己发射单体末日（请瞄准其他旗舰）'
              : weapons[gesture].hint,
            1500,
          )
        } else {
          target = hit
          cycleSingleBurst(engine, hit)
          sound.playUiClick()
          selected = true
        }
      }
      syncWeaponAim()
      return
    }
    const worldX = renderer.clientXToWorldX(e.clientX)
    engine.setAiming(false)
    if (e.pointerType !== 'mouse' && !insideCanvas) {
      return
    }
    if (shouldDrop && !engine.isGameOver) {
      engine.dropCurrentShip(worldX)
    }
  }

  canvas.addEventListener('pointerup', (e) => releasePointer(e, true))
  canvas.addEventListener('pointercancel', (e) => releasePointer(e, false))

  // 键盘无障碍辅助操作（左右方向键 / A D 微调瞄准，空格/回车投放）
  window.addEventListener('keydown', (e) => {
    if (recordsDialog.open) return
    if (e.key === 'Escape' && els.versionModal && !els.versionModal.hidden) {
      els.versionModal.hidden = true
      return
    }
    if (e.key === 'Escape' && els.infoModal && !els.infoModal.hidden) {
      els.infoModal.hidden = true
      return
    }
    if (
      engine.isGameOver ||
      !els.guideModal.hidden ||
      !els.posterModal.hidden ||
      (els.versionModal && !els.versionModal.hidden) ||
      (els.infoModal && !els.infoModal.hidden)
    ) {
      return
    }
    if (weapon()) {
      if (e.key === 'Escape') cancel()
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

/** 触发简单版专属「末日武器 · 引力传输力场振荡器」 */
function performGravityShake() {
  const ok = engine.triggerShake()
  if (!ok) {
    const snap = engine.getSnapshot()
    if (snap.allowShake && snap.shakeActive) {
      showToast('⚡ 引力传输进行中，请等待本轮传输动画完成', 1400)
    } else if (snap.allowShake && snap.shakeCharges <= 0) {
      showToast('⚡ 引力传输力场振荡器次数已耗尽，合出泰坦可补充 +1 次！', 2000)
    } else if (snap.allowShake && snap.shakeCooldownMs > 0) {
      const sec = Math.ceil(snap.shakeCooldownMs / 1000)
      showToast(`⚡ 引力传输力场振荡器充能中，还需 ${sec} 秒`, 1400)
    } else if (snap.allowShake && snap.shipCount > 0 && snap.subcapCount === 0) {
      showToast('⚓ 质量过大：引力传输力场振荡器无法传输旗舰！', 2000)
    }
    return false
  }
  return true
}

/** 绑定顶部按钮与弹窗交互 */
const recordsDialog = /** @type {HTMLDialogElement} */ ($('records'))

function showRecords() {
  const bestList = $('records-best')
  const recent = $('records-recent')
  bestList.replaceChildren()
  recent.replaceChildren()
  function addRow(parent, title, details) {
    const row = document.createElement('div')
    const heading = document.createElement('strong')
    const sub = document.createElement('span')
    heading.textContent = title
    sub.textContent = details
    row.append(heading, sub)
    parent.append(row)
  }
  for (const mode of DIFFICULTY_MODES) {
    const record = loadBestRecord(mode.id)
    const best = record.bestRun
    const title = best
      ? mode.name + ' · ' + best.titanCount + ' 艘泰坦 · ' + formatIsk(best.score)
      : mode.name + ' · 历史统计'
    const details =
      '最高估值 ' + formatIsk(record.bestScore) + ' · 最多 ' + record.bestTitans + ' 艘 · Lv.' + record.bestTier + ' · 共 ' + record.totalGames + ' 局'
    if (record.totalGames > 0 || record.bestScore > 0) {
      const row = document.createElement('div')
      row.className = 'record-run-row'
      const info = document.createElement('div')
      info.className = 'record-run-row__info'
      const heading = document.createElement('strong')
      const sub = document.createElement('span')
      heading.textContent = title
      sub.textContent = details
      info.append(heading, sub)

      const posterBtn = document.createElement('button')
      posterBtn.type = 'button'
      posterBtn.className = 'record-poster-btn'
      posterBtn.hidden = !best && !record.bestPosterDataUrl
      posterBtn.textContent = record.bestPosterDataUrl ? '🖼️ 战报截图' : '🖼️ 生成战报'
      posterBtn.addEventListener('click', () => {
        sound.playUiClick()
        const dataUrl =
          record.bestPosterDataUrl ||
          generateKillmailPoster({
            summary: {
              score: best.score,
              titanCount: best.titanCount,
              maxTier: best.maxTier,
              difficultyId: mode.id,
              versionId: record.bestVersionId,
              fleetFull: record.bestFleetFull,
            },
            bestRecord: record,
            factionId: record.bestFactionId,
          })
        if (!dataUrl) {
          showToast('战报截图加载失败，请重试')
          return
        }
        const ext = dataUrl.startsWith('data:image/jpeg') ? 'jpg' : 'png'
        latestPosterDataUrl = dataUrl
        latestPosterFileName = `合成大泰坦-历史最高-${mode.shortName}.${ext}`
        posterReturnButton = posterBtn
        recordsDialog.close()
        els.posterPreviewImg.src = dataUrl
        els.posterModal.hidden = false
        els.posterModalClose.focus()
      })
      row.append(info, posterBtn)
      bestList.append(row)
    } else {
      addRow(bestList, title, details)
    }
  }
  const runs = loadRecentRuns()
  if (!runs.length) recent.textContent = '完成一局后，这里会显示结算记录。'
  for (const run of runs) {
    const date = new Date(run.time).toLocaleString('zh-CN', {month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})
    const mode = getDifficultyMode(run.difficultyId).shortName
    const faction = getFactionSkin(run.factionId).shortName
    const row = document.createElement('div')
    row.className = 'record-run-row'
    const info = document.createElement('div')
    info.className = 'record-run-row__info'
    const heading = document.createElement('strong')
    const sub = document.createElement('span')
    heading.textContent = mode + ' · ' + formatIsk(run.score) + ' · 泰坦 ×' + run.titanCount
    sub.textContent =
      date + ' · v' + (run.versionId === '2.1' ? '2.0' : run.versionId) + ' · ' + faction + ' · Lv.' + run.maxTier + ' · ' + Math.round(run.durationMs/1000) + ' 秒'
    info.append(heading, sub)

    const posterBtn = document.createElement('button')
    posterBtn.type = 'button'
    posterBtn.className = 'record-poster-btn'
    posterBtn.textContent = run.posterDataUrl ? '🖼️ 战报截图' : '🖼️ 生成战报'
    posterBtn.addEventListener('click', () => {
      sound.playUiClick()
      const dataUrl =
        run.posterDataUrl ||
        generateKillmailPoster({
          summary: {
            score: run.score,
            titanCount: run.titanCount,
            maxTier: run.maxTier,
            difficultyId: run.difficultyId,
            versionId: run.versionId,
            fleetFull: run.fleetFull,
          },
          bestRecord: loadBestRecord(run.difficultyId),
          factionId: run.factionId,
        })
      if (!dataUrl) {
        showToast('战报截图加载失败，请重试')
        return
      }
      const stamp = new Date(run.time).toISOString().slice(0, 10)
      const ext = dataUrl.startsWith('data:image/jpeg') ? 'jpg' : 'png'
      const prefix = run.fleetFull ? '合成大泰坦-满编泰坦舰队' : '合成大泰坦-战报'
      latestPosterDataUrl = dataUrl
      latestPosterFileName = `${prefix}-${stamp}.${ext}`
      posterReturnButton = posterBtn
      recordsDialog.close()
      els.posterPreviewImg.src = dataUrl
      els.posterModal.hidden = false
      els.posterModalClose.focus()
    })

    row.append(info, posterBtn)
    recent.append(row)
  }
  recordsDialog.showModal()
}

function bindUiEvents() {
  document.querySelectorAll('[data-records]').forEach(btn => btn.addEventListener('click', showRecords))
  recordsDialog.onclick = e => {
    if (e.target === recordsDialog && !recordsDialog.matches(':hover')) recordsDialog.close()
  }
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
    clearAutosaveState(activeDifficultyId, activeVersionId)
    closeAllModals()
    lastSummary = null
    latestPosterDataUrl = ''
    currentRunReported = false
    engine.reset()
    showToast('新克隆体已就绪，祝你在吉他好运！', 1800)
  }

  els.btnRestart.addEventListener('click', () => {
    // 进行中的对局需 3 秒内二次点击确认重开，防止手机窄屏误触清档
    const confirmed = restartConfirmation?.runId === engine.runId &&
      performance.now() < restartConfirmation.expiresAt
    if (!engine.isGameOver && engine.dropCount > 0 && !confirmed) {
      resetRestartConfirm()
      restartConfirmation = { runId: engine.runId, expiresAt: performance.now() + 3000 }
      sound.unlock()
      sound.playUiClick()
      els.btnRestart.classList.add('is-confirm-restart')
      showToast(RESTART_PROMPT, 3000)
      restartConfirmTimer = setTimeout(resetRestartConfirm, 3000)
      return
    }
    restartGame()
  })
  els.btnPlayAgain.addEventListener('click', restartGame)
  $('km-modal-close').addEventListener('click', () => {
    resetReviveShareFlow()
    els.kmModal.hidden = true
    els.btnRestart.focus({ preventScroll: true })
  })

  // 左上角神使级泰坦品牌图标（TypeID 11567）国服 ⇄ 欧服双图床回退
  if (els.brandAvatarIcon) {
    const avatarUrls = [
      'https://image.evepc.163.com/Render/11567_256.png',
      'https://images.evetech.net/types/11567/render?size=256',
      'https://image.evepc.163.com/Type/11567_64.png',
    ]
    let avatarIdx = 0
    els.brandAvatarIcon.addEventListener('error', () => {
      avatarIdx += 1
      if (avatarIdx < avatarUrls.length) {
        els.brandAvatarIcon.src = avatarUrls[avatarIdx]
      }
    })
  }

  // 定点击毁 / 无畏炸弹官方图标（TypeID 21096 诱导力场发生器）国服 ⇄ 欧服 ⇄ 内置矢量兜底回退
  if (els.strikeWeaponIcon) {
    const strikeIconUrls = [
      'https://image.evepc.163.com/Type/21096_64.png',
      'https://images.evetech.net/types/21096/icon?size=64',
      "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Ccircle cx='16' cy='16' r='14' fill='%230b1b3a' stroke='%2367e8f9' stroke-width='2'/%3E%3Ccircle cx='16' cy='16' r='5' fill='%23ffffff'/%3E%3C/svg%3E",
    ]
    let strikeIconIdx = 0
    els.strikeWeaponIcon.addEventListener('error', () => {
      strikeIconIdx += 1
      if (strikeIconIdx < strikeIconUrls.length) {
        els.strikeWeaponIcon.src = strikeIconUrls[strikeIconIdx]
      }
    })
  }

  // 铁骑轰炸官方图标（TypeID 40562）国服 ⇄ 欧服 ⇄ 内置矢量兜底回退
  if (els.bombWeaponIcon) {
    const bombIconUrls = [
      'https://image.evepc.163.com/Type/40562_64.png',
      'https://images.evetech.net/types/40562/icon?size=64',
      "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Ccircle cx='16' cy='16' r='15' fill='%23112035' stroke='%23ffcf58' stroke-width='2'/%3E%3Cpath d='M16 6 L22 22 L16 18 L10 22 Z' fill='%23ffcf58'/%3E%3C/svg%3E",
    ]
    let bombIconIdx = 0
    els.bombWeaponIcon.addEventListener('error', () => {
      bombIconIdx += 1
      if (bombIconIdx < bombIconUrls.length) {
        els.bombWeaponIcon.src = bombIconUrls[bombIconIdx]
      }
    })
  }

  // 末日武器官方图标（TypeID 40634 引力传输力场振荡器）国服 ⇄ 欧服 ⇄ 内置矢量兜底回退
  if (els.shakeWeaponIcon) {
    const weaponIconUrls = [
      'https://image.evepc.163.com/Type/40634_64.png',
      'https://images.evetech.net/types/40634/icon?size=64',
      "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Ccircle cx='16' cy='16' r='14' fill='%23052e2b' stroke='%2334d399' stroke-width='2'/%3E%3Ccircle cx='16' cy='16' r='8' fill='none' stroke='%2338bdf8' stroke-width='1.5' stroke-dasharray='3 2'/%3E%3Cpath d='M16 4v7M16 21v7M4 16h7M21 16h7' stroke='%23fde047' stroke-width='2' stroke-linecap='round'/%3E%3Ccircle cx='16' cy='16' r='3.5' fill='%23fef08a'/%3E%3C/svg%3E",
    ]
    let iconIdx = 0
    els.shakeWeaponIcon.addEventListener('error', () => {
      iconIdx += 1
      if (iconIdx < weaponIconUrls.length) {
        els.shakeWeaponIcon.src = weaponIconUrls[iconIdx]
      }
    })
  }

  // 单体末日与泰坦末日下拉触发器官方标准末日图标（TypeID 24550 审判）国服 ⇄ 欧服 ⇄ 内置矢量兜底回退
  for (const iconEl of [els.singleWeaponIcon, els.titanMenuIcon]) {
    if (!iconEl) continue
    const singleIconUrls = [
      'https://image.evepc.163.com/Type/24550_64.png',
      'https://images.evetech.net/types/24550/icon?size=64',
      "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Ccircle cx='16' cy='16' r='14' fill='%23291404' stroke='%23f59e0b' stroke-width='2'/%3E%3Ccircle cx='16' cy='16' r='6' fill='%23fde047'/%3E%3C/svg%3E",
    ]
    let singleIconIdx = 0
    iconEl.addEventListener('error', () => {
      singleIconIdx += 1
      if (singleIconIdx < singleIconUrls.length) {
        iconEl.src = singleIconUrls[singleIconIdx]
      }
    })
  }

  // 长枪末日武器官方图标（TypeID 40631 “神圣命运”电磁长枪）国服 ⇄ 欧服 ⇄ 内置矢量兜底回退
  if (els.lanceWeaponIcon) {
    const lanceIconUrls = [
      'https://image.evepc.163.com/Type/40631_64.png',
      'https://images.evetech.net/types/40631/icon?size=64',
      "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Ccircle cx='16' cy='16' r='14' fill='%23291404' stroke='%23facc15' stroke-width='2'/%3E%3Cpath d='M5 27L27 5' stroke='%23ffffff' stroke-width='3' stroke-linecap='round'/%3E%3Ccircle cx='11' cy='21' r='4.5' fill='%23facc15'/%3E%3C/svg%3E",
    ]
    let lanceIconIdx = 0
    els.lanceWeaponIcon.addEventListener('error', () => {
      lanceIconIdx += 1
      if (lanceIconIdx < lanceIconUrls.length) {
        els.lanceWeaponIcon.src = lanceIconUrls[lanceIconIdx]
      }
    })
  }

  // 玻色力场发生器官方图标（TypeID 40633）国服 ⇄ 欧服 ⇄ 内置矢量兜底回退
  if (els.bosonWeaponIcon) {
    const bosonIconUrls = [
      'https://image.evepc.163.com/Type/40633_64.png',
      'https://images.evetech.net/types/40633/icon?size=64',
      "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Ccircle cx='16' cy='16' r='14' fill='%230b1b3a' stroke='%2338bdf8' stroke-width='2'/%3E%3Cpath d='M8 24 L24 8 M8 24 L26 15 M8 24 L15 6' stroke='%237dd3fc' stroke-width='2' stroke-linecap='round'/%3E%3Ccircle cx='8' cy='24' r='3' fill='%23ffffff'/%3E%3C/svg%3E",
    ]
    let bosonIconIdx = 0
    els.bosonWeaponIcon.addEventListener('error', () => {
      bosonIconIdx += 1
      if (bosonIconIdx < bosonIconUrls.length) {
        els.bosonWeaponIcon.src = bosonIconUrls[bosonIconIdx]
      }
    })
  }

  const closeTitanWeaponMenu = () => {
    if (els.titanWeaponMenu) els.titanWeaponMenu.hidden = true
    els.btnTitanMenu?.setAttribute('aria-expanded', 'false')
  }

  // 手机端长按技能按钮显示技能说明浮层（支持未解锁/禁用状态下的技能按钮）
  let skillTooltipTimer = null
  let longPressTimer = null
  let longPressStartX = 0
  let longPressStartY = 0
  let heldSkill = null
  let suppressSkillClickUntil = 0

  const hideSkillTooltip = () => {
    if (skillTooltipTimer) {
      clearTimeout(skillTooltipTimer)
      skillTooltipTimer = null
    }
    if (els.skillTooltip) els.skillTooltip.hidden = true
  }

  const getSkillExplanation = (skillKey) => {
    const lanceLabel = getFactionLanceConfig(activeFactionId).shortName
    const reaperLabel = getFactionReaperConfig(activeFactionId).name.replace(/^「[^」]+」/, '')
    const map = {
      strike: {
        title: '无畏炸弹 · 诱导多选集火',
        desc: '每合成 1 艘小旗舰（Lv.8）获得 1 次（上限 10 次，满仓请及时使用）。瞄准时可连续点选多艘舰船点亮诱导召唤无畏进场集火（再点取消）：常规船 1 次，旗舰按剩余血量百分比动态计算消耗（满血小旗舰3/大航6/泰坦10次，最低 1 次，不计分）。',
      },
      bomb: {
        title: '铁骑轰炸 · 大航技能（无冷却可连投）',
        desc: '每合成 1 艘大航（Lv.9）充能 1 次（上限 4 次，无冷却），无需母舰在场且支持连续投弹。每波 6 枚导弹秒杀范围内 Lv.0～5 巡洋及以下，对 Lv.6 战巡与 Lv.7 战列造成 150 点重创打残，旗舰免疫。',
      },
      gtfo: {
        title: '引力传输力场振荡器',
        desc: '开启虫洞随机重排场上常规舰船（Lv.0～7）缓解拥堵，旗舰免疫传输；场上 ≥2 艘泰坦时，开启振荡器会触发强力引力潮汐将分散的泰坦拉拢融合。震荡期间免触发警戒线报警；每合成 1 艘泰坦补充 +1 次（上限 10 次）。',
      },
      'titan-menu': {
        title: '泰坦末日武器（需泰坦在场）',
        desc: '每合成 1 艘泰坦获得 1 发共享末日充能（上限 4 发，满仓请及时使用）。场上存在泰坦时，点击展开可自由选择单体末日、长枪、玻色力场发生器或收割者。',
      },
      single: {
        title: '单体末日 · 旗舰连射点杀',
        desc: '由泰坦发射阵营专属单体末日，锁定击毁旗舰（Lv.8+）：满血小旗舰需 1 发、大航需 2 发、泰坦需 4 发；连续点击同一目标可叠加连射发数一次齐发，省去反复操作。',
      },
      lance: {
        title: `${lanceLabel} · 直线反小船`,
        desc: '以泰坦为圆心发射直线高能光束，一发秒杀弹道内所有常规船（Lv.0～7，300 伤），对旗舰伤害较低（150 伤）。',
      },
      boson: {
        title: '玻色力场发生器 · 扇形反旗舰（可连发）',
        desc: '释放 50° 时空扭曲扇形波前：满血小旗舰需 2 发（300 伤）、大航需 4 发（225 伤）、泰坦需 8 发（175 伤），对常规小船伤害极低（35 伤）；瞄准时可切换连发一次齐射。',
      },
      reaper: {
        title: `${reaperLabel} · 扇形横扫清场（可连发）`,
        desc: '100° 扇形光束从一端横扫至另一端，造成 90 点伤害，专用于批量清理成片小船（Lv.0～3）；瞄准时可切换连发实现往返连续收割。',
      },
    }
    return map[skillKey] || null
  }

  const showSkillTooltip = (skillKey) => {
    const info = getSkillExplanation(skillKey)
    if (!info || !els.skillTooltip || !els.skillTooltipTitle || !els.skillTooltipDesc) return
    els.skillTooltipTitle.textContent = info.title
    els.skillTooltipDesc.textContent = info.desc
    els.skillTooltip.hidden = false
    if (skillTooltipTimer) clearTimeout(skillTooltipTimer)
    skillTooltipTimer = setTimeout(hideSkillTooltip, 5500)
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(18)
      } catch {}
    }
  }

  const cancelLongPress = () => {
    if (longPressTimer) {
      clearTimeout(longPressTimer)
      longPressTimer = null
    }
  }

  const findSkillButtonAt = (clientX, clientY, fallbackTarget) => {
    if (typeof document.elementsFromPoint === 'function') {
      for (const el of document.elementsFromPoint(clientX, clientY)) {
        const btn = el.closest?.('button[data-skill-key]')
        if (btn && els.shakeBar?.contains(btn)) return btn
      }
    }
    const direct = fallbackTarget?.closest?.('button[data-skill-key]')
    return direct && els.shakeBar?.contains(direct) ? direct : null
  }

  els.shakeBar?.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length !== 1) return cancelLongPress()
      heldSkill = null
      const touch = e.touches[0]
      const btn = findSkillButtonAt(touch.clientX, touch.clientY, e.target)
      if (!btn) return
      longPressStartX = touch.clientX
      longPressStartY = touch.clientY
      cancelLongPress()
      const skillKey = btn.dataset.skillKey
      longPressTimer = setTimeout(() => {
        longPressTimer = null
        heldSkill = btn
        showSkillTooltip(skillKey)
      }, 420)
    },
    { passive: true }
  )
  els.shakeBar?.addEventListener(
    'touchmove',
    (e) => {
      if (!longPressTimer || e.touches.length !== 1) return
      const touch = e.touches[0]
      if (Math.hypot(touch.clientX - longPressStartX, touch.clientY - longPressStartY) > 14) {
        cancelLongPress()
      }
    },
    { passive: true }
  )
  els.shakeBar?.addEventListener('touchend', (e) => {
    cancelLongPress()
    if (heldSkill && !e.touches.length) suppressSkillClickUntil = performance.now() + 500
  }, { passive: true })
  els.shakeBar?.addEventListener('touchcancel', () => {
    heldSkill = null
    cancelLongPress()
  }, { passive: true })
  els.shakeBar?.addEventListener('contextmenu', (e) => {
    if (/** @type {Element} */ (e.target)?.closest?.('button[data-skill-key]')) {
      e.preventDefault()
    }
  })
  els.shakeBar?.addEventListener(
    'click',
    (e) => {
      if (heldSkill?.contains(e.target) && performance.now() < suppressSkillClickUntil) {
        heldSkill = null
        e.preventDefault()
        e.stopImmediatePropagation()
      }
    },
    true
  )
  els.skillTooltip?.addEventListener('click', hideSkillTooltip)
  document.addEventListener('pointerdown', (e) => {
    if (!els.skillTooltip || els.skillTooltip.hidden) return
    if (!els.skillTooltip.contains(/** @type {Node} */ (e.target))) {
      hideSkillTooltip()
    }
  })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hideSkillTooltip()
  })

  // 泰坦末日武器下拉触发器（展开自由选择 4 种末日武器）
  els.btnTitanMenu?.addEventListener('click', (e) => {
    e.stopPropagation()
    sound.unlock()
    sound.playUiClick()
    if (!els.titanWeaponMenu) return
    const nextOpen = els.titanWeaponMenu.hidden
    els.titanWeaponMenu.hidden = !nextOpen
    els.btnTitanMenu.setAttribute('aria-expanded', String(nextOpen))
  })
  document.addEventListener('click', (e) => {
    if (!els.titanWeaponMenu || els.titanWeaponMenu.hidden) return
    if (els.shakeRowTitan && !els.shakeRowTitan.contains(/** @type {Node} */ (e.target))) {
      closeTitanWeaponMenu()
    }
  })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeTitanWeaponMenu()
  })

  // 泰坦长枪末日武器按钮（反小船专精）
  els.btnLance?.addEventListener('click', () => {
    closeTitanWeaponMenu()
    sound.unlock()
    sound.playUiClick()
    if (engine.isLanceAiming && engine.lanceAimWeapon === 'lance') {
      engine.toggleLanceAiming(false)
      showToast('已取消末日武器瞄准', 1300)
      return
    }
    const entered = engine.toggleLanceAiming(true, 'lance')
    if (entered) {
      showToast('点击或拖动调整方向，松开后可确认或取消', 1800)
    } else {
      showToast('需场上存在泰坦且拥有末日充能才能发射', 1800)
    }
  })

  // 玻色力场发生器按钮（反旗舰专精）
  els.btnBoson?.addEventListener('click', () => {
    closeTitanWeaponMenu()
    sound.unlock()
    sound.playUiClick()
    if (engine.isLanceAiming && engine.lanceAimWeapon === 'boson') {
      engine.toggleLanceAiming(false)
      showToast('已取消末日武器瞄准', 1300)
      return
    }
    const entered = engine.toggleLanceAiming(true, 'boson')
    if (entered) {
      showToast('点击或拖动调整方向，松开后可确认或取消', 1800)
    } else {
      showToast('需场上存在泰坦且拥有末日充能才能发射', 1800)
    }
  })

  // 扫射末日官方图标（TypeID 40632）国服 ⇄ 欧服 ⇄ 内置矢量兜底回退
  if (els.reaperWeaponIcon) {
    const reaperIconUrls = [
      'https://image.evepc.163.com/Type/40632_64.png',
      'https://images.evetech.net/types/40632/icon?size=64',
      "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Ccircle cx='16' cy='16' r='14' fill='%232e1065' stroke='%23c084fc' stroke-width='2'/%3E%3Cpath d='M16 24 L6 8 A18 18 0 0 1 26 8 Z' fill='%23c084fc' fill-opacity='0.35' stroke='%23f5d0fe' stroke-width='1.5'/%3E%3C/svg%3E",
    ]
    let reaperIconIdx = 0
    els.reaperWeaponIcon.addEventListener('error', () => {
      reaperIconIdx += 1
      if (reaperIconIdx < reaperIconUrls.length) {
        els.reaperWeaponIcon.src = reaperIconUrls[reaperIconIdx]
      }
    })
  }

  // 扫射末日按钮（100° 扇形横扫清小船）
  els.btnReaper?.addEventListener('click', () => {
    closeTitanWeaponMenu()
    sound.unlock()
    sound.playUiClick()
    if (engine.isLanceAiming && engine.lanceAimWeapon === 'reaper') {
      engine.toggleLanceAiming(false)
      showToast('已取消末日武器瞄准', 1300)
      return
    }
    const entered = engine.toggleLanceAiming(true, 'reaper')
    if (entered) {
      showToast('点击或拖动调整方向，松开后可确认或取消', 1800)
    } else {
      showToast('需场上存在泰坦且拥有末日充能才能发射', 1800)
    }
  })

  els.btnShake?.addEventListener('click', () => {
    sound.unlock()
    performGravityShake()
  })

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

  // 左上角版本号按钮：打开更新日志与怀旧版切换弹窗
  els.btnVersion?.addEventListener('click', () => {
    sound.playUiClick()
    renderVersionModal()
    if (els.versionModal) els.versionModal.hidden = false
  })
  els.versionModalClose?.addEventListener('click', () => {
    sound.playUiClick()
    if (els.versionModal) els.versionModal.hidden = true
  })
  els.versionModal?.addEventListener('click', (e) => {
    if (e.target === els.versionModal) els.versionModal.hidden = true
  })
  els.versionList?.addEventListener('click', (e) => {
    const btn = /** @type {HTMLElement | null} */ (e.target)?.closest?.('.version-switch-btn')
    if (!btn || btn.hasAttribute('disabled')) return
    const nextVer = btn.getAttribute('data-version-id')
    if (nextVer) {
      sound.unlock()
      switchGameVersion(nextVer, true)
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

  // 分享复活两步校验状态机：idle -> verifying（系统分享面板 / 复制后等待切出或 4s 校验）-> ready（点击立即复活）
  const REVIVE_BTN_DEFAULT_TEXT = '📣 分享战报给好友 · 免费复活（限 1 次）'
  let reviveFlowStage = 'idle'
  let reviveFlowRunId = ''
  let reviveTimerId = null
  let reviveVisHandler = null

  let reviveAttempt = 0
  function clearReviveWait() {
    if (reviveTimerId) {
      clearInterval(reviveTimerId)
      reviveTimerId = null
    }
    if (reviveVisHandler) {
      document.removeEventListener('visibilitychange', reviveVisHandler)
      reviveVisHandler = null
    }
  }

  resetReviveShareFlow = () => {
    reviveAttempt++
    clearReviveWait()
    reviveFlowStage = 'idle'
    reviveFlowRunId = ''
    if (els.btnShareRevive) {
      els.btnShareRevive.disabled = false
      els.btnShareRevive.classList.remove('is-ready')
      els.btnShareRevive.textContent = REVIVE_BTN_DEFAULT_TEXT
    }
  }

  function unlockReviveReady(runId, toastMsg) {
    clearReviveWait()
    reviveFlowStage = 'ready'
    reviveFlowRunId = runId
    if (els.btnShareRevive) {
      els.btnShareRevive.disabled = false
      els.btnShareRevive.classList.add('is-ready')
      els.btnShareRevive.textContent = '⚡ 分享已确认 · 点击立即复活'
    }
    if (toastMsg) showToast(toastMsg, 2600)
  }

  els.btnShareRevive?.addEventListener('click', async () => {
    if (!lastSummary || els.kmModal.hidden || !engine.isGameOver ||
        lastSummary.runId !== engine.runId || engine.reviveUsed || engine.fleetFull) return
    const button = els.btnShareRevive
    if (button.disabled) return
    sound.playUiClick()

    // 第二步：已完成分享校验，正式触发复活
    if (reviveFlowStage === 'ready' && reviveFlowRunId === engine.runId) {
      resetReviveShareFlow()
      if (!engine.revive()) return
      sound.playTitanFanfare()
      closeAllModals()
      persistCurrentRunNow()
      showToast('🧬 克隆体复活成功！旗舰已沉底就位，常规舰队虫洞重排（3.5 秒警戒豁免）', 3200)
      return
    }

    const summary = lastSummary
    const runId = summary.runId
    // 关闭或重开后，旧分享面板和剪贴板的异步结果不能操作新一局。
    const attempt = ++reviveAttempt
    const isCurrent = () => attempt === reviveAttempt && reviveFlowStage === 'verifying' &&
      summary === lastSummary && runId === engine.runId && engine.isGameOver && !els.kmModal.hidden
    const shareUrl = buildChallengeUrl(summary)
    const shareText = buildShareText({
      titanCount: summary.titanCount,
      score: summary.score,
      maxTier: summary.maxTier,
      difficultyId: summary.difficultyId,
      versionId: summary.versionId,
      versionTag: summary.versionTag,
      fleetFull: summary.fleetFull,
      isCheatRun: Boolean(summary.isCheatRun),
      shareUrl,
    })

    button.disabled = true
    reviveFlowStage = 'verifying'
    reviveFlowRunId = runId

    // 优先尝试拉起移动端系统分享面板（仅传 text，避免重复链接）
    const isMobileUa = /Android|iPhone|iPad|iPod|Mobile|HarmonyOS|MicroMessenger|QQ\//i.test(
      navigator.userAgent || ''
    )
    if (isMobileUa && typeof navigator.share === 'function') {
      button.textContent = '📤 正在唤起分享面板...'
      try {
        await navigator.share({ title: '《合成大泰坦》战报挑战', text: shareText })
        if (!isCurrent()) return
        unlockReviveReady(runId, '✅ 分享完成！点击下方按钮立即复活继续战斗')
        return
      } catch (err) {
        if (!isCurrent()) return
        if (err && err.name === 'AbortError') {
          resetReviveShareFlow()
          showToast('已取消分享，完成分享给好友即可解锁复活（机会已保留）', 2600)
          return
        }
        // 非用户取消的系统分享失败，自动降级为复制战报校验流程
      }
    }

    // 桌面端或系统分享不可用：复制战报口令 → 等待玩家去 QQ/微信 粘贴（切出切回即秒过，或 4s 倒计时校验）
    const copied = await copyToClipboard(shareText)
    if (!isCurrent()) return
    if (!copied) {
      resetReviveShareFlow()
      showToast('复制失败，请允许访问剪贴板后重试。复活机会已保留', 3200)
      return
    }

    let leftOut = false
    reviveVisHandler = () => {
      if (!isCurrent()) return
      if (document.hidden) {
        leftOut = true
      } else if (leftOut && reviveFlowStage === 'verifying') {
        unlockReviveReady(runId, '✅ 检测到已返回战场，分享确认通过！点击立即复活')
      }
    }
    document.addEventListener('visibilitychange', reviveVisHandler)

    let remaining = 4
    button.textContent = `⏳ 已复制战报 · 请粘贴发给群友（${remaining}s）`
    showToast('📋 战报挑战已复制！请先粘贴发给 QQ / 微信好友或群聊', 3200)

    reviveTimerId = setInterval(() => {
      if (!isCurrent()) return
      remaining -= 1
      if (remaining <= 0) {
        unlockReviveReady(runId, '✅ 分享已确认！点击按钮立即复活继续战斗')
      } else {
        button.textContent = `⏳ 已复制战报 · 请粘贴发给群友（${remaining}s）`
      }
    }, 1000)
  })

  // 一键复制分级 QQ 群分享文案 + 带参挑战链接
  els.btnCopyShare.addEventListener('click', async () => {
    if (!lastSummary) return
    sound.playUiClick()
    const shareUrl = buildChallengeUrl(lastSummary)
    const shareText = buildShareText({
      titanCount: lastSummary.titanCount,
      score: lastSummary.score,
      maxTier: lastSummary.maxTier,
      difficultyId: lastSummary.difficultyId,
      versionId: lastSummary.versionId,
      versionTag: lastSummary.versionTag,
      fleetFull: lastSummary.fleetFull,
      isCheatRun: Boolean(lastSummary.isCheatRun),
      shareUrl,
    })
    const copied = await copyToClipboard(shareText)
    if (copied) {
      if (els.kmShareFallback) els.kmShareFallback.hidden = true
      showToast('✅ 战绩与挑战链接已复制，快去 QQ 群炫耀一下吧！', 2800)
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
    renderer.render(engine, performance.now(), { cleanSnapshot: true })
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
    const stamp = new Date().toISOString().slice(0, 10)
    const filePrefix = lastSummary?.fleetFull ? '合成大泰坦-满编泰坦舰队' : '合成大泰坦-战损单'
    latestPosterFileName = `${filePrefix}-${stamp}.png`
    posterReturnButton = null
    els.posterPreviewImg.src = latestPosterDataUrl
    els.posterModal.hidden = false
    showToast('🖼️ 战损图已生成！手机端可长按图片保存发群', 2800)
  })

  els.btnDownloadPoster.addEventListener('click', () => {
    if (!latestPosterDataUrl) return
    sound.playUiClick()
    const stamp = new Date().toISOString().slice(0, 10)
    const fallbackName = `${lastSummary?.fleetFull ? '合成大泰坦-满编泰坦舰队' : '合成大泰坦-战损单'}-${stamp}.png`
    downloadPoster(latestPosterDataUrl, latestPosterFileName || fallbackName)
    showToast(lastSummary?.fleetFull ? '⬇️ 满编纪念图已开始下载' : '⬇️ 战报图已开始下载', 2200)
  })

  const closePosterModal = () => {
    sound.playUiClick()
    els.posterModal.hidden = true
    if (posterReturnButton) {
      recordsDialog.showModal()
      posterReturnButton.focus()
      posterReturnButton = null
    }
  }
  els.posterModalClose.addEventListener('click', closePosterModal)
  els.btnClosePoster.addEventListener('click', closePosterModal)
  els.posterModal.addEventListener('click', (e) => {
    if (e.target === els.posterModal) closePosterModal()
  })

  // 结算弹窗 & 图鉴内「关注 B 站作者」卡片：手机端优先直唤哔哩哔哩 App，未安装/被拦截时自动回退网页版
  const bindAuthorBiliClick = (el) => {
    el?.addEventListener('click', (e) => {
      sound.playUiClick()
      if (!isMobileUserAgent()) return
      e.preventDefault()
      showToast('📺 正在唤起哔哩哔哩 App…', 2000)
      launchBilibiliSpace(BILIBILI_AUTHOR_UID)
    })
  }
  bindAuthorBiliClick(els.kmBilibiliLink)
  document.querySelectorAll('[data-bili-author-link]').forEach(bindAuthorBiliClick)

  // 站群标准页脚链接与弹窗绑定
  if (els.footerGithub) els.footerGithub.href = SITE_COMPLIANCE.githubRepoUrl
  if (els.footerCopyright) els.footerCopyright.textContent = SITE_COMPLIANCE.copyrightText
  if (els.footerIcp) {
    els.footerIcp.textContent = SITE_COMPLIANCE.icpNumber
    els.footerIcp.href = SITE_COMPLIANCE.icpUrl
  }

  // B 站宣传视频预留入口：配置有效 URL 后自动全站亮起，留空则隐藏
  const promoVideoUrl = String(TITAN_PROMO_VIDEO?.url || '').trim()
  const hasPromoVideo = /^https?:\/\//i.test(promoVideoUrl)
  document.querySelectorAll('[data-bili-video-link]').forEach((el) => {
    el.hidden = !hasPromoVideo
    if (hasPromoVideo) el.setAttribute('href', promoVideoUrl)
  })
  document.querySelectorAll('[data-bili-video-sep]').forEach((el) => {
    el.hidden = !hasPromoVideo
  })
  if (hasPromoVideo) {
    document.querySelectorAll('[data-bili-video-title]').forEach((el) => {
      el.textContent = TITAN_PROMO_VIDEO.title
    })
    document.querySelectorAll('[data-bili-video-sub]').forEach((el) => {
      el.textContent = TITAN_PROMO_VIDEO.subtitle
    })
    document.querySelectorAll('[data-bili-video-short]').forEach((el) => {
      el.textContent = TITAN_PROMO_VIDEO.shortLabel
    })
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

  // 隐藏作弊模式入口：2.5 秒内连续点击左上角神使级图标 5 次打开作弊控制台
  let cheatTapCount = 0
  let cheatTapTimer = null
  const openCheatModal = () => {
    if (!els.cheatModal) return
    if (els.cheatWaveInput) {
      els.cheatWaveInput.value = String(Math.min(255, engine.titanCount || 10))
    }
    els.cheatModal.hidden = false
    els.cheatWaveInput?.focus({ preventScroll: true })
  }
  els.brandEmblem?.addEventListener('click', () => {
    cheatTapCount += 1
    if (cheatTapTimer) clearTimeout(cheatTapTimer)
    if (cheatTapCount >= 5) {
      cheatTapCount = 0
      sound.unlock()
      sound.playUiClick()
      openCheatModal()
      return
    }
    cheatTapTimer = setTimeout(() => {
      cheatTapCount = 0
      cheatTapTimer = null
    }, 2500)
  })
  els.cheatModalClose?.addEventListener('click', () => {
    sound.playUiClick()
    if (els.cheatModal) els.cheatModal.hidden = true
  })
  const applyCheatWaveValue = (raw) => {
    const val = Math.max(0, Math.min(255, Math.floor(Number(raw) || 0)))
    if (els.cheatWaveInput) els.cheatWaveInput.value = String(val)
    if (engine.isGameOver) {
      showToast('当前对局已结束，请先重开一局再使用作弊模式', 2000)
      return
    }
    if (engine.applyCheatWave(val)) {
      sound.playUiClick()
      persistCurrentRunNow()
      if (els.cheatModal) els.cheatModal.hidden = true
      showToast(`🔧 已跳转至第 ${val} 艘泰坦波次（本局不计入战绩榜）`, 2400)
    }
  }
  els.btnCheatApplyWave?.addEventListener('click', () => {
    applyCheatWaveValue(els.cheatWaveInput?.value)
  })
  els.cheatWaveInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') applyCheatWaveValue(els.cheatWaveInput?.value)
  })
  document.querySelectorAll('[data-cheat-wave]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyCheatWaveValue(btn.getAttribute('data-cheat-wave'))
    })
  })
  els.btnCheatRefill?.addEventListener('click', () => {
    if (engine.cheatRefillSkills()) {
      sound.playUiClick()
      persistCurrentRunNow()
      if (els.cheatModal) els.cheatModal.hidden = true
      showToast('⚡ 已补满全部技能充能并清空冷却', 2000)
    }
  })
  els.btnCheatSpawnTitan?.addEventListener('click', () => {
    if (engine.cheatSpawnShip(10, 140 + Math.random() * 140, GAME_CONFIG.DANGER_LINE_Y + 130)) {
      sound.playUiClick()
      persistCurrentRunNow()
      if (els.cheatModal) els.cheatModal.hidden = true
      showToast('👑 已在战场空投 1 艘泰坦', 1800)
    }
  })
  els.btnCheatSpawnSupers?.addEventListener('click', () => {
    const a = engine.cheatSpawnShip(9, 155, GAME_CONFIG.DANGER_LINE_Y + 140)
    const b = engine.cheatSpawnShip(9, 265, GAME_CONFIG.DANGER_LINE_Y + 140)
    if (a && b) {
      sound.playUiClick()
      persistCurrentRunNow()
      if (els.cheatModal) els.cheatModal.hidden = true
      showToast('🛸 已空投 2 艘大航，碰撞即可合成泰坦！', 2000)
    }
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
syncVersionBadge()
syncMuteButton()
syncHud(engine.getSnapshot())
bindCanvasPointerControls()
bindUiEvents()
subscribeThemeSync(syncThemeButton, 'dark')

// 启动时自动检测并恢复上次未完成的对局
if (tryResumeAutosave(activeDifficultyId, activeVersionId)) {
  const mode = getDifficultyMode(activeDifficultyId)
  const ver = getGameVersion(activeVersionId)
  showToast(
    `💾 已恢复【${ver.tag} · ${mode.name}】未完成对局（${formatIsk(engine.score)}），点「重开」可开新局`,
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

function updateCarrierPanel() {
  const cd = Math.ceil(engine.carrierCooldown/1000)
  const aim = engine.carrierAim?.kind
  const busy = engine.singleShots.length ? 'single' : engine.carrierAction?.kind
  const count = engine.carrierCharges
  const ready = count > 0
  const hasTitan = Boolean(engine.lanceCharges && engine.findLanceOriginTitan())
  const key = [engine.lanceCharges,hasTitan,engine.isLanceAiming,engine.versionId,engine.strikeCharges,cd,aim,busy,count,ready,engine.maxTier,engine.isGameOver,Boolean(engine.activeLance)].join('/')
  if (key === carrierKey) return
  carrierKey = key
  const blocked = Boolean(aim || busy)
  const single = aim === 'single'
  const button = /** @type {HTMLButtonElement} */ ($('btn-single'))
  button.hidden = false
  button.disabled = !hasTitan || engine.isGameOver || Boolean(engine.activeLance) || (blocked && !single)
  button.classList.toggle('is-aiming', single)
  button.setAttribute('aria-pressed', String(single))
  $('single-status').textContent = '单体末日'
  if (els.btnTitanMenu) {
    const busyTitan = busy === 'single' || Boolean(engine.activeLance)
    els.btnTitanMenu.disabled = !hasTitan || engine.isGameOver || busyTitan || (blocked && !single)
    if (busy === 'single' && els.titanMenuText) {
      els.titanMenuText.textContent = '泰坦末日武器 · 发射中'
    }
  }
  els.shakeBar.classList.toggle('single-aim', single)
  els.shakeBar.classList.toggle('carrier-busy', blocked && !single)
  for (const row of els.shakeBar.querySelectorAll('.weapon-row')) {
    row.toggleAttribute('inert', blocked && !(single && row === els.shakeRowTitan))
  }
  if (!engine.carrierEnabled) return
  const maxCarrier = GAME_CONFIG.MAX_CARRIER_CHARGES
  const maxStrike = GAME_CONFIG.MAX_STRIKE_CHARGES
  let status = `铁骑轰炸 ×${count}/${maxCarrier}`
  if (aim === 'bomb') status += ' · 瞄准中'
  else if (busy === 'bomb') status += ' · 出击中'
  else if (!count) status = engine.maxTier < 9 ? '铁骑轰炸 · 需大航' : '铁骑轰炸 · 已耗尽'
  else if (cd) status += ' · ' + cd + 's'
  $('carrier-status').textContent = status
  for(const btn of carrierButtons){
    const strike = btn.dataset.carrier === 'strike'
    if (strike) {
      $('strike-status').textContent = aim === 'strike' ? '无畏炸弹 · 请点选目标'
        : engine.strikeCharges ? `无畏炸弹 ×${engine.strikeCharges}/${maxStrike}`
        : engine.maxTier < 8 ? '无畏炸弹 · 需小旗舰' : '无畏炸弹 · 已耗尽'
    }
    const charges = strike ? engine.strikeCharges : count
    const cap = strike ? maxStrike : maxCarrier
    btn.dataset.state = busy === btn.dataset.carrier ? '出击中'
      : !charges ? (engine.maxTier >= (strike ? 8 : 9) ? '已耗尽' : strike ? '需小旗舰' : '需大航')
      : !strike && cd ? cd + 's' : `×${charges}/${cap}`
    btn.hidden = Boolean(aim && !single && btn.dataset.carrier !== aim)
    const isDisabled = Boolean(single || busy || engine.isGameOver || engine.activeLance ||
      (strike ? !engine.strikeCharges : !ready || cd > 0))
    btn.disabled = isDisabled
    btn.classList.toggle('is-full', !isDisabled && charges >= cap)
    btn.classList.toggle('is-aiming', btn.dataset.carrier === aim)
    btn.setAttribute('aria-pressed', String(btn.dataset.carrier === aim))
  }
}

// 暴露只读调试挂钩，便于本地自动化验证（不影响正常玩家体验）
if (typeof window !== 'undefined') {
  window.__EVE_TITAN_DEBUG__ = {
    engine,
    renderer,
    sound,
    getActiveFactionId,
    getActiveDifficultyId: () => activeDifficultyId,
    getActiveVersionId: () => activeVersionId,
    switchDifficultyMode,
    switchGameVersion,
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
  if (!recordsDialog.open) engine.step(deltaMs)
  if (!els.tidiBadge.hidden) {
    const aimGhost = !engine.isGameOver && engine.aimX < 175
    let bodyGhost = false
    if (!aimGhost) {
      for (const b of engine.shipBodies.values()) {
        const r = b.circleRadius || 20
        if (b.position.x - r < 155 && b.position.y - r < 86) {
          bodyGhost = true
          break
        }
      }
    }
    els.tidiBadge.classList.toggle('is-ghost', aimGhost || bodyGhost)
  }
  refreshWeaponAim()
  updateCarrierPanel()
  renderer.render(engine, nowMs)
  requestAnimationFrame(frameLoop)
}
requestAnimationFrame(frameLoop)
