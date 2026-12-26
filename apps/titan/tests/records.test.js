import { expect, it, vi } from 'vitest'
import { attachBestRecordPoster, attachRecentRunPoster, loadRecentRuns, loadBestRecord, saveRunToRecord } from '../src/utils/storage.js'

it('最近三局按结算倒序跨难度保存，历史最高独立保留', () => {
  const data = new Map([['eve_titan_drop_record_v1', '{"bestScore":900}']])
  vi.stubGlobal('localStorage', {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  })
  try {
    expect(loadRecentRuns()).toEqual([])
    for (const score of [800, 200, 300, 400]) {
      saveRunToRecord({ score, titanCount: score === 800 ? 2 : 0, maxTier: 10,
        versionId:'2.0', factionId:'amarr', durationMs: 12345 }, score === 300 ? 'easy' : 'normal')
    }
    expect(loadRecentRuns().map(run => run.score)).toEqual([400,300,200])
    expect(loadRecentRuns()[1].difficultyId).toBe('easy')
    expect(loadBestRecord('normal')).toMatchObject({bestScore:900,bestTitans:2})
    expect(loadBestRecord('easy').bestScore).toBe(300)
  } finally {
    vi.unstubAllGlobals()
  }
})

it('内部版偏好回到当前版，旧进度只接续一次，已有存档优先且怀旧版隔离', async () => {
  const { loadAutosaveState, clearAutosaveState, loadVersionPreference } = await import('../src/utils/storage.js')
  const prefix = 'eve_titan_drop_autosave_v1_'
  const legacy = JSON.stringify({version:1,versionId:'2.1',score:120})
  const data = new Map([
    ['eve_titan_drop_version_v1','2.1'],
    [prefix+'2.1_easy',legacy], [prefix+'2.1_normal',legacy],
    [prefix+'2.0_normal',JSON.stringify({version:1,versionId:'2.0',score:500})],
  ])
  vi.stubGlobal('localStorage', {
    getItem: key => data.get(key) ?? null,
    setItem: (key,value) => data.set(key,value),
    removeItem: key => data.delete(key),
  })
  try {
    expect(loadVersionPreference()).toBe('2.0')
    expect(loadAutosaveState('easy','1.0')).toBeNull()
    expect(loadAutosaveState('easy')).toMatchObject({versionId:'2.0',score:120})
    expect(loadAutosaveState('normal').score).toBe(500)
    for (const mode of ['easy','normal']) {
      clearAutosaveState(mode)
      expect(loadAutosaveState(mode)).toBeNull()
    }
  } finally {
    vi.unstubAllGlobals()
  }
})

it('最近三局支持挂接并读取战报截图，配额紧张时自动清理旧截图保底存盘', () => {
  const data = new Map()
  let quotaBytes = Infinity
  vi.stubGlobal('localStorage', {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      if (value.length > quotaBytes) throw new Error('QuotaExceededError')
      data.set(key, value)
    },
  })
  let fakeNow = 1_700_000_000_000
  const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => (fakeNow += 1000))
  try {
    const r1 = saveRunToRecord({ score: 1000, titanCount: 0, maxTier: 5, versionId: '2.0', factionId: 'classic', durationMs: 5000 }, 'normal')
    expect(attachRecentRunPoster(r1.runTime, 'data:image/jpeg;base64,AAA111')).toBe(true)

    const r2 = saveRunToRecord({ score: 2000, titanCount: 1, maxTier: 10, versionId: '2.0', factionId: 'amarr', durationMs: 9000 }, 'easy')
    expect(attachRecentRunPoster(r2.runTime, 'data:image/jpeg;base64,BBB222')).toBe(true)

    const recent = loadRecentRuns()
    expect(recent).toHaveLength(2)
    expect(recent[0].posterDataUrl).toBe('data:image/jpeg;base64,BBB222')
    expect(recent[1].posterDataUrl).toBe('data:image/jpeg;base64,AAA111')

    // 模拟配额受限：塞入第 3 局大图时自动剥离前两局旧图，确保最新截图成功保存
    const r3 = saveRunToRecord({ score: 3000, titanCount: 256, maxTier: 10, fleetFull: true, versionId: '2.0', factionId: 'caldari', durationMs: 12000 }, 'normal')
    const bigPoster = 'data:image/jpeg;base64,' + 'C'.repeat(400)
    const fullSize = JSON.stringify(loadRecentRuns()).length + bigPoster.length
    quotaBytes = fullSize - 10
    expect(attachRecentRunPoster(r3.runTime, bigPoster)).toBe(true)
    const afterQuota = loadRecentRuns()
    expect(afterQuota[0].posterDataUrl).toBe(bigPoster)
    expect(afterQuota[0].fleetFull).toBe(true)
    expect(afterQuota[1].posterDataUrl).toBe('')

    // 历史最高战绩同步支持挂接并读取战报截图
    quotaBytes = Infinity
    expect(
      attachBestRecordPoster('normal', 'data:image/jpeg;base64,BEST999', {
        factionId: 'amarr',
        versionId: '2.0',
        fleetFull: true,
        time: r3.runTime,
      })
    ).toBe(true)
    const bestNormal = loadBestRecord('normal')
    expect(bestNormal.bestPosterDataUrl).toBe('data:image/jpeg;base64,BEST999')
    expect(bestNormal.bestFactionId).toBe('amarr')
    expect(bestNormal.bestFleetFull).toBe(true)
  } finally {
    nowSpy.mockRestore()
    vi.unstubAllGlobals()
  }
})

it('复活更新同一局，最高估值不覆盖泰坦更多的最佳战报', () => {
  const data = new Map()
  vi.stubGlobal('localStorage', {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  })
  try {
    const save = (runId, titanCount, score, versionId = '2.0') =>
      saveRunToRecord({ runId, titanCount, score, maxTier: 10, versionId }, 'normal')
    save('A', 2, 200)
    save('A', 3, 300)
    expect(loadBestRecord('normal')).toMatchObject({ totalGames: 1, totalTitans: 3 })
    expect(loadRecentRuns().map(r => r.score)).toEqual([300])
    attachBestRecordPoster('normal', 'data:image/jpeg;base64,AAA')
    expect(save('B', 2, 500).isBestRun).toBe(false)
    expect(loadBestRecord('normal')).toMatchObject({
      bestScore: 500, bestRun: {score: 300, titanCount: 3}, bestPosterDataUrl: 'data:image/jpeg;base64,AAA',
    })
    expect(save('C', 3, 400).isBestRun).toBe(true)
    expect(loadBestRecord('normal').bestPosterDataUrl).toBe('')
    for (const id of ['D','E','F']) save(id, 0, 100, '1.0')
    save('C', 4, 600)
    expect(loadBestRecord('normal')).toMatchObject({ totalGames: 6, totalTitans: 9 })
    expect(loadRecentRuns().map(r => r.runId)).toEqual(['C','F','E'])
  } finally {
    vi.unstubAllGlobals()
  }
})
