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
