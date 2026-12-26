import { expect, it, vi } from 'vitest'
import { loadRecentRuns, loadBestRecord, saveRunToRecord } from '../src/utils/storage.js'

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
        versionId:'2.1', factionId:'amarr', durationMs: 12345 }, score === 300 ? 'easy' : 'normal')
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
  const legacy = JSON.stringify({version:1,versionId:'2.0',score:120})
  const data = new Map([
    ['eve_titan_drop_version_v1','2.0'],
    [prefix+'easy',legacy], [prefix+'normal',legacy],
    [prefix+'2.1_normal',JSON.stringify({version:1,versionId:'2.1',score:500})],
  ])
  vi.stubGlobal('localStorage', {
    getItem: key => data.get(key) ?? null,
    setItem: (key,value) => data.set(key,value),
    removeItem: key => data.delete(key),
  })
  try {
    expect(loadVersionPreference()).toBe('2.1')
    expect(loadAutosaveState('easy','1.0')).toBeNull()
    expect(loadAutosaveState('easy')).toMatchObject({versionId:'2.1',score:120})
    expect(loadAutosaveState('normal').score).toBe(500)
    for (const mode of ['easy','normal']) {
      clearAutosaveState(mode)
      expect(loadAutosaveState(mode)).toBeNull()
    }
  } finally {
    vi.unstubAllGlobals()
  }
})
