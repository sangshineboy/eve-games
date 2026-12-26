/**
 * 本地最高战绩、阵营皮肤与难度模式偏好持久化（纯前端 localStorage）
 */
import { formatIsk, saveGameHubSummary } from '@eve-games/shared'
import {
  DEFAULT_DIFFICULTY_ID,
  DEFAULT_FACTION_ID,
  DIFFICULTY_MODES,
  getDifficultyMode,
  getFactionSkin,
} from '../config/ships.js'
import { CURRENT_VERSION_ID, getGameVersion } from '../config/versions.js'

const LEGACY_RECORD_KEY = 'eve_titan_drop_record_v1'
const RECORD_KEY_PREFIX = 'eve_titan_drop_record_v2_'
const AUTOSAVE_KEY_PREFIX = 'eve_titan_drop_autosave_v1_'
const FACTION_STORAGE_KEY = 'eve_titan_drop_faction_v1'
const DIFFICULTY_STORAGE_KEY = 'eve_titan_drop_difficulty_v1'
const VERSION_STORAGE_KEY = 'eve_titan_drop_version_v1'

const DEFAULT_RECORD = {
  bestRun: null,
  lastRuns: {},
  bestScore: 0,
  bestTitans: 0,
  bestTier: 0,
  totalGames: 0,
  totalTitans: 0,
  bestPosterDataUrl: '',
  bestFactionId: DEFAULT_FACTION_ID,
  bestVersionId: CURRENT_VERSION_ID,
  bestFleetFull: false,
  bestTime: 0,
}

function getRecordKey(difficultyId = DEFAULT_DIFFICULTY_ID) {
  return `${RECORD_KEY_PREFIX}${getDifficultyMode(difficultyId).id}`
}

function getAutosaveKey(difficultyId = DEFAULT_DIFFICULTY_ID, versionId = CURRENT_VERSION_ID) {
  const ver = getGameVersion(versionId).id
  const diff = getDifficultyMode(difficultyId).id
  return `${AUTOSAVE_KEY_PREFIX}${ver}_${diff}`
}

/** 读取指定版本与难度的局中自动存档（用于断点续玩） */
export function loadAutosaveState(
  difficultyId = DEFAULT_DIFFICULTY_ID,
  versionId = CURRENT_VERSION_ID
) {
  try {
    if (typeof localStorage === 'undefined') return null
    const key = getAutosaveKey(difficultyId, versionId)
    const raw = localStorage.getItem(key)
    // 兼容早期 2.1 / 无版本号存档：仅首次接续迁移至 v2.0，避免重开后旧局再次出现。
    if (getGameVersion(versionId).id === '2.0' && !localStorage.getItem(key + '_checked')) {
      const legacyKeys = [
        `${AUTOSAVE_KEY_PREFIX}2.1_${getDifficultyMode(difficultyId).id}`,
        AUTOSAVE_KEY_PREFIX + getDifficultyMode(difficultyId).id,
      ]
      for (const legacyKey of legacyKeys) {
        const legacy = localStorage.getItem(legacyKey)
        if (!legacy) continue
        const old = !raw && JSON.parse(legacy)
        if (old?.version === 1 && (old.versionId === '2.0' || old.versionId === '2.1')) {
          const migrated = { ...old, versionId: '2.0' }
          localStorage.setItem(key, JSON.stringify(migrated))
          localStorage.setItem(key + '_checked', '1')
          return migrated
        }
      }
      try { localStorage.setItem(key + '_checked', '1') } catch { /* 仍可读取已有存档 */ }
    }
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || parsed.version !== 1) return null
    return parsed
  } catch {
    return null
  }
}

/** 写入指定版本与难度的局中自动存档 */
export function saveAutosaveState(state, difficultyId, versionId = CURRENT_VERSION_ID) {
  const modeId = getDifficultyMode(difficultyId || state?.difficultyId || DEFAULT_DIFFICULTY_ID).id
  const verId = getGameVersion(versionId || state?.versionId || CURRENT_VERSION_ID).id
  try {
    if (typeof localStorage === 'undefined') return false
    if (!state) {
      localStorage.removeItem(getAutosaveKey(modeId, verId))
      return true
    }
    localStorage.setItem(getAutosaveKey(modeId, verId), JSON.stringify(state))
    return true
  } catch {
    return false
  }
}

/** 清除指定版本与难度的局中自动存档（结算或手动重开时调用） */
export function clearAutosaveState(
  difficultyId = DEFAULT_DIFFICULTY_ID,
  versionId = CURRENT_VERSION_ID
) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(getAutosaveKey(difficultyId, versionId))
    }
  } catch {
    // 隐私模式安全忽略
  }
}

/** 读取当前选中的游戏版本偏好（默认 v2.1） */
export function loadVersionPreference() {
  try {
    if (typeof localStorage === 'undefined') return CURRENT_VERSION_ID
    const saved = localStorage.getItem(VERSION_STORAGE_KEY)
    return getGameVersion(saved || CURRENT_VERSION_ID).id
  } catch {
    return CURRENT_VERSION_ID
  }
}

/** 保存选中的游戏版本偏好 */
export function saveVersionPreference(versionId) {
  const validId = getGameVersion(versionId).id
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(VERSION_STORAGE_KEY, validId)
    }
  } catch {
    // 隐私模式下忽略
  }
  return validId
}

/** 读取已保存的阵营皮肤偏好 */
export function loadFactionPreference() {
  try {
    if (typeof localStorage === 'undefined') return DEFAULT_FACTION_ID
    const saved = localStorage.getItem(FACTION_STORAGE_KEY)
    return getFactionSkin(saved || DEFAULT_FACTION_ID).id
  } catch {
    return DEFAULT_FACTION_ID
  }
}

/** 保存阵营皮肤偏好 */
export function saveFactionPreference(factionId) {
  const validId = getFactionSkin(factionId).id
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(FACTION_STORAGE_KEY, validId)
    }
  } catch {
    // 隐私模式下忽略
  }
  return validId
}

/** 读取已保存的难度模式偏好 */
export function loadDifficultyPreference() {
  try {
    if (typeof localStorage === 'undefined') return DEFAULT_DIFFICULTY_ID
    const saved = localStorage.getItem(DIFFICULTY_STORAGE_KEY)
    return getDifficultyMode(saved || DEFAULT_DIFFICULTY_ID).id
  } catch {
    return DEFAULT_DIFFICULTY_ID
  }
}

/** 保存难度模式偏好 */
export function saveDifficultyPreference(difficultyId) {
  const validId = getDifficultyMode(difficultyId).id
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(DIFFICULTY_STORAGE_KEY, validId)
    }
  } catch {
    // 隐私模式下忽略
  }
  return validId
}

function parseRecordJson(raw) {
  if (!raw) return null
  const parsed = JSON.parse(raw)
  return {
    bestRun: Number.isFinite(parsed.bestRun?.score) && Number.isFinite(parsed.bestRun?.titanCount)
      ? parsed.bestRun : null,
    lastRuns: parsed.lastRuns || {},
    bestScore: Math.max(0, Number(parsed.bestScore) || 0),
    bestTitans: Math.max(0, Math.floor(Number(parsed.bestTitans) || 0)),
    bestTier: Math.max(0, Math.min(10, Math.floor(Number(parsed.bestTier) || 0))),
    totalGames: Math.max(0, Math.floor(Number(parsed.totalGames) || 0)),
    totalTitans: Math.max(0, Math.floor(Number(parsed.totalTitans) || 0)),
    bestPosterDataUrl:
      typeof parsed.bestPosterDataUrl === 'string' && parsed.bestPosterDataUrl.startsWith('data:image/')
        ? parsed.bestPosterDataUrl
        : '',
    bestFactionId: getFactionSkin(parsed.bestFactionId || DEFAULT_FACTION_ID).id,
    bestVersionId: getGameVersion(parsed.bestVersionId || CURRENT_VERSION_ID).id,
    bestFleetFull: Boolean(parsed.bestFleetFull),
    bestTime: Math.max(0, Number(parsed.bestTime) || 0),
  }
}

/**
 * 读取指定难度的本地历史最高记录（中等版自动兼容迁移旧版存储键）
 * @param {string} [difficultyId]
 */
export function loadBestRecord(difficultyId = DEFAULT_DIFFICULTY_ID) {
  const modeId = getDifficultyMode(difficultyId).id
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_RECORD }
    const raw =
      localStorage.getItem(getRecordKey(modeId)) ||
      (modeId === DEFAULT_DIFFICULTY_ID ? localStorage.getItem(LEGACY_RECORD_KEY) : null)
    return parseRecordJson(raw) || { ...DEFAULT_RECORD }
  } catch {
    return { ...DEFAULT_RECORD }
  }
}

const RECENT_RUNS_KEY = 'eve_titan_recent_runs_v1'

export function loadRecentRuns() {
  try {
    const rows = JSON.parse(localStorage.getItem(RECENT_RUNS_KEY) || '[]')
    if (!Array.isArray(rows)) return []
    return rows
      .filter(row => row && Number.isFinite(row.time) && Number.isFinite(row.score)
        && Number.isFinite(row.titanCount) && Number.isFinite(row.maxTier)
        && Number.isFinite(row.durationMs) && typeof row.versionId === 'string')
      .slice(0, 3)
      .map(row => ({
        ...row,
        fleetFull: Boolean(row.fleetFull),
        posterDataUrl:
          typeof row.posterDataUrl === 'string' && row.posterDataUrl.startsWith('data:image/')
            ? row.posterDataUrl
            : '',
      }))
  } catch {
    return []
  }
}

/**
 * 为指定结算时间戳的最近对局挂接战报截图（Data URL），遇到 localStorage 配额限制时自动清理较旧截图后重试
 * @param {number} runTime
 * @param {string} posterDataUrl
 * @returns {boolean}
 */
export function attachRecentRunPoster(runTime, posterDataUrl) {
  if (
    typeof localStorage === 'undefined' ||
    !Number.isFinite(runTime) ||
    typeof posterDataUrl !== 'string' ||
    !posterDataUrl.startsWith('data:image/')
  ) {
    return false
  }
  const runs = loadRecentRuns()
  const idx = runs.findIndex((row) => row.time === runTime)
  if (idx < 0) return false
  runs[idx] = { ...runs[idx], posterDataUrl }

  const tryPersist = (list) => {
    try {
      localStorage.setItem(RECENT_RUNS_KEY, JSON.stringify(list))
      return true
    } catch {
      return false
    }
  }

  if (tryPersist(runs)) return true
  // 若空间紧张，先移除更早两局的截图，优先保住最新一局的战报截图
  const trimmed = runs.map((row, i) => (i === idx ? row : { ...row, posterDataUrl: '' }))
  return tryPersist(trimmed)
}

/**
 * 为指定难度的历史最高记录挂接战报截图（Data URL）
 * @param {string} difficultyId
 * @param {string} posterDataUrl
 * @param {{ factionId?: string, versionId?: string, fleetFull?: boolean, time?: number }} [meta]
 * @returns {boolean}
 */
export function attachBestRecordPoster(difficultyId, posterDataUrl, meta = {}) {
  if (
    typeof localStorage === 'undefined' ||
    typeof posterDataUrl !== 'string' ||
    !posterDataUrl.startsWith('data:image/')
  ) {
    return false
  }
  const modeId = getDifficultyMode(difficultyId || DEFAULT_DIFFICULTY_ID).id
  const current = loadBestRecord(modeId)
  const next = {
    ...current,
    bestPosterDataUrl: posterDataUrl,
    bestFactionId: getFactionSkin(meta.factionId || current.bestFactionId).id,
    bestVersionId: getGameVersion(meta.versionId || current.bestVersionId).id,
    bestFleetFull: Boolean(meta.fleetFull ?? current.bestFleetFull),
    bestTime: Number.isFinite(meta.time) ? meta.time : Date.now(),
  }
  try {
    localStorage.setItem(getRecordKey(modeId), JSON.stringify(next))
    return true
  } catch {
    return false
  }
}

/**
 * 根据本局结算更新对应难度的历史最高记录
 * @param {{ runId?: string, fleetFull?: boolean, posterDataUrl?: string, score: number, titanCount: number, maxTier: number, difficultyId?: string, factionId?: string, versionId?: string, durationMs?: number }} summary
 * @param {string} [difficultyId]
 */
export function saveRunToRecord(summary, difficultyId) {
  const modeId = getDifficultyMode(difficultyId || summary.difficultyId || DEFAULT_DIFFICULTY_ID).id
  const prev = loadBestRecord(modeId)
  const isNewScoreRecord = summary.score > prev.bestScore && summary.score > 0
  const isNewTitanRecord = summary.titanCount > prev.bestTitans && summary.titanCount > 0

  // 每个难度和版本各有一个续盘槽，不能依赖可能已被挤出最近三局的记录。
  const versionId = getGameVersion(summary.versionId).id
  const runId = summary.runId || ''
  const last = prev.lastRuns[versionId]
  const replacing = Boolean(runId && last?.runId === runId)
  const runTime = Date.now()
  const score = Math.round(summary.score)
  const titanCount = Math.floor(summary.titanCount || 0)
  const factionId = getFactionSkin(summary.factionId).id
  const previousScore = prev.bestRun?.score ?? prev.bestScore
  const sameRun = Boolean(runId && runId === prev.bestRun?.runId)
  const winsTie = score > previousScore || (score === previousScore && (!prev.bestRun || sameRun))
  const isBestRun = titanCount > prev.bestTitans || (titanCount === prev.bestTitans && winsTie)
  const next = {
    ...prev,
    lastRuns: { ...prev.lastRuns, [versionId]: { runId, titanCount } },
    ...(isBestRun ? {
      bestRun: { runId, score, titanCount, maxTier: summary.maxTier },
      bestPosterDataUrl: '',
      bestTime: runTime,
      bestFactionId: factionId,
      bestVersionId: versionId,
      bestFleetFull: Boolean(summary.fleetFull),
    } : {}),
    bestScore: Math.max(prev.bestScore, Math.round(summary.score || 0)),
    bestTitans: Math.max(prev.bestTitans, Math.floor(summary.titanCount || 0)),
    bestTier: Math.max(prev.bestTier, Math.floor(summary.maxTier || 0)),
    totalGames: prev.totalGames + (replacing ? 0 : 1),
    totalTitans: prev.totalTitans + titanCount - (replacing ? last.titanCount : 0),
  }

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(getRecordKey(modeId), JSON.stringify(next))
      const run = {
        runId,
        time: runTime,
        difficultyId: modeId,
        factionId: getFactionSkin(summary.factionId).id,
        versionId: getGameVersion(summary.versionId).id,
        score: Math.round(summary.score),
        titanCount: summary.titanCount,
        maxTier: summary.maxTier,
        durationMs: summary.durationMs || 0,
        fleetFull: Boolean(summary.fleetFull),
        posterDataUrl:
          typeof summary.posterDataUrl === 'string' && summary.posterDataUrl.startsWith('data:image/')
            ? summary.posterDataUrl
            : '',
      }
      const nextRuns = [run, ...loadRecentRuns().filter(row => !runId || row.runId !== runId).slice(0, 2)]
      try {
        localStorage.setItem(RECENT_RUNS_KEY, JSON.stringify(nextRuns))
      } catch {
        // 极端配额不足时剥离旧局截图，确保本局战绩元数据必落盘
        const slimRuns = nextRuns.map((row, i) => (i === 0 ? row : { ...row, posterDataUrl: '' }))
        try {
          localStorage.setItem(RECENT_RUNS_KEY, JSON.stringify(slimRuns))
        } catch {
          localStorage.setItem(
            RECENT_RUNS_KEY,
            JSON.stringify(slimRuns.map((row) => ({ ...row, posterDataUrl: '' })))
          )
        }
      }
    }
  } catch {
    // 隐私模式或配额限制时忽略
  }

  // 同步汇总本机所有难度的最高战绩到大厅首页战绩墙（同域 localStorage 共享）
  const allModeRecords = DIFFICULTY_MODES.map((m) =>
    m.id === modeId ? next : loadBestRecord(m.id)
  )
  const overallBestTitans = Math.max(...allModeRecords.map((r) => r.bestTitans))
  const overallBestScore = Math.max(...allModeRecords.map((r) => r.bestScore))
  const overallTotalPlays = allModeRecords.reduce((sum, r) => sum + r.totalGames, 0)

  saveGameHubSummary('titan', {
    headline: `最多 ${overallBestTitans} 艘泰坦 · 最高估值 ${formatIsk(overallBestScore)}`,
    detail: `本机已出击 ${overallTotalPlays} 局（${getDifficultyMode(modeId).name}最新记录）`,
    totalPlays: overallTotalPlays,
    bestScore: overallBestScore,
  })

  return {
    record: next,
    prevRecord: prev,
    isNewScoreRecord,
    isNewTitanRecord,
    isBestRun,
    runTime,
  }
}
