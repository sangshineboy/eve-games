import { describe, expect, it, vi } from 'vitest'
import {
  DIFFICULTY_MODES,
  FACTION_SKINS,
  GAME_CONFIG,
  SHIPS,
  TITAN_TIER,
  computeTiDiState,
  getDifficultyMode,
  getFactionShipConfig,
  getShipImageUrls,
  pickRandomDropTier,
} from '../src/config/ships.js'
import { SoundEngine } from '../src/game/audio.js'
import { TitanDropEngine } from '../src/game/engine.js'
import { formatIsk } from '../src/utils/format.js'
import {
  buildChallengeBannerText,
  buildChallengeUrl,
  buildShareText,
  decodeChallenge,
  encodeChallenge,
} from '../src/utils/share.js'

describe('11级舰船配置与 ISK 格式化', () => {
  it('包含 11 级舰船、半径与价格严格递增且均预留 imageUrl 字段', () => {
    expect(SHIPS).toHaveLength(11)
    expect(SHIPS.map((s) => s.score)).toEqual([
      1_000,
      10_000,
      20_000,
      500_000,
      1_000_000,
      10_000_000,
      50_000_000,
      200_000_000,
      2_000_000_000,
      40_000_000_000,
      120_000_000_000,
    ])
    expect(SHIPS[1].id).toBe('corvette')
    expect(SHIPS[2].id).toBe('shuttle')
    for (let i = 0; i < SHIPS.length; i++) {
      expect(SHIPS[i].tier).toBe(i)
      expect(SHIPS[i].level).toBe(i + 1)
      expect(typeof SHIPS[i].imageUrl).toBe('string')
      if (i > 0) {
        expect(SHIPS[i].radius).toBeGreaterThan(SHIPS[i - 1].radius)
        expect(SHIPS[i].score).toBeGreaterThan(SHIPS[i - 1].score)
      }
    }
  })

  it('三档难度随机投放生效：简单/中等从 Lv.2 新手船起投，困难从 Lv.1 太空舱起投；仅简单版允许摇一摇', () => {
    expect(DIFFICULTY_MODES.map((m) => m.id)).toEqual(['easy', 'normal', 'hard'])
    expect(getDifficultyMode('easy').allowShake).toBe(true)
    expect(getDifficultyMode('normal').allowShake).toBe(false)
    expect(getDifficultyMode('hard').allowShake).toBe(false)

    for (let i = 0; i < 200; i++) {
      const easyTier = pickRandomDropTier(Math.random, 'easy')
      expect(easyTier).toBeGreaterThanOrEqual(1)
      expect(easyTier).toBeLessThanOrEqual(GAME_CONFIG.MAX_DROP_TIER)

      const normalTier = pickRandomDropTier(Math.random, 'normal')
      expect(normalTier).toBeGreaterThanOrEqual(1)
      expect(normalTier).toBeLessThanOrEqual(GAME_CONFIG.MAX_DROP_TIER)

      const hardTier = pickRandomDropTier(Math.random, 'hard')
      expect(hardTier).toBeGreaterThanOrEqual(0)
      expect(hardTier).toBeLessThanOrEqual(GAME_CONFIG.MAX_DROP_TIER)
    }

    const easyEngine = new TitanDropEngine({ difficultyId: 'easy' })
    expect(easyEngine.currentTier).toBeGreaterThanOrEqual(1)
    expect(easyEngine.maxTier).toBe(1)

    const hardEngine = new TitanDropEngine({ difficultyId: 'hard' })
    expect(hardEngine.maxTier).toBe(0)
  })

  it('按 EVE 风格正确格式化万 / 亿 / 万亿 ISK', () => {
    expect(formatIsk(0)).toBe('0 ISK')
    expect(formatIsk(1_000_000)).toBe('100 万 ISK')
    expect(formatIsk(15_000_000)).toBe('1,500 万 ISK')
    expect(formatIsk(125_000_000)).toBe('1.25 亿 ISK')
    expect(formatIsk(180_000_000_000)).toBe('1,800 亿 ISK')
    expect(formatIsk(1_250_000_000_000)).toBe('1.25 万亿 ISK')
  })

  it('五大阵营皮肤均配置完整的 11 级官方 TypeID 与国服/欧服双图床回退链', () => {
    expect(FACTION_SKINS.map((s) => s.id)).toEqual([
      'classic',
      'amarr',
      'caldari',
      'gallente',
      'minmatar',
    ])

    for (const skin of FACTION_SKINS) {
      expect(skin.ships).toHaveLength(11)
      for (let tier = 0; tier < 11; tier++) {
        const cfg = getFactionShipConfig(tier, skin.id)
        expect(cfg.typeId).toBeGreaterThan(0)
        expect(cfg.hullName.length).toBeGreaterThan(0)
        expect(cfg.imageUrls[0]).toBe(`https://image.evepc.163.com/Render/${cfg.typeId}_256.png`)
        expect(cfg.imageUrls[1]).toBe(
          `https://images.evetech.net/types/${cfg.typeId}/render?size=256`
        )
        expect(cfg.imageUrls[2]).toBe(`https://image.evepc.163.com/Type/${cfg.typeId}_64.png`)
      }
    }

    // 自定义 imageUrl 享有最高优先级
    const customUrls = getShipImageUrls(11567, './ships/custom-titan.png')
    expect(customUrls[0]).toBe('./ships/custom-titan.png')
    expect(customUrls[1]).toBe('https://image.evepc.163.com/Render/11567_256.png')
  })
})

describe('Matter.js 物理引擎核心玩法、警报与 TiDi 彩蛋', () => {
  it('投放冷却期间禁止连点，冷却结束后恢复投放', () => {
    const engine = new TitanDropEngine({ rng: () => 0.1 })
    const first = engine.dropCurrentShip(210)
    expect(first).not.toBeNull()
    expect(engine.shipBodies.size).toBe(1)

    // 冷却期内重复投放被拦截
    expect(engine.dropCurrentShip(210)).toBeNull()
    expect(engine.shipBodies.size).toBe(1)

    // 推进 550ms 超过 500ms 冷却后可正常投放
    for (let i = 0; i < 34; i++) {
      engine.step(16.67)
    }
    const second = engine.dropCurrentShip(140)
    expect(second).not.toBeNull()
    expect(engine.shipBodies.size).toBe(2)
  })

  it('两艘同级舰船碰撞后自动合成为下一级并累加估值', () => {
    const onMerge = vi.fn()
    const engine = new TitanDropEngine({ rng: () => 0.2, onMerge })

    // 放置两艘相邻的护卫舰（tier 3）使其立即接触碰撞
    const r = SHIPS[3].radius
    engine.spawnShipBody(3, 200, 560, { isFromMerge: true })
    engine.spawnShipBody(3, 200 + r * 1.6, 560, { isFromMerge: true })

    for (let i = 0; i < 15; i++) {
      engine.step(16.67)
    }

    expect(onMerge).toHaveBeenCalledTimes(1)
    expect(onMerge.mock.calls[0][0].newTier).toBe(4)
    expect(engine.shipBodies.size).toBe(1)
    const [merged] = [...engine.shipBodies.values()]
    expect(merged.plugin.shipTier).toBe(4)
    expect(engine.score).toBe(SHIPS[4].score)
    expect(engine.maxTier).toBe(4)
  })

  it('两艘大航（Lv.10）碰撞合出泰坦（Lv.11），泰坦计数 +1 并触发全屏庆祝', () => {
    const onTitanForged = vi.fn()
    const engine = new TitanDropEngine({ rng: () => 0.5, onTitanForged })

    const r = SHIPS[9].radius
    engine.spawnShipBody(9, 130, 520, { isFromMerge: true })
    engine.spawnShipBody(9, 130 + r * 1.7, 520, { isFromMerge: true })

    for (let i = 0; i < 15; i++) {
      engine.step(16.67)
    }

    expect(engine.titanCount).toBe(1)
    expect(onTitanForged).toHaveBeenCalledTimes(1)
    expect(engine.flashAlpha).toBeGreaterThan(0.5)
    expect(engine.particles.length).toBeGreaterThan(40)
    expect(engine.score).toBe(SHIPS[TITAN_TIER].score)
  })

  it('两艘泰坦碰撞触发末日武器超载爆炸，双倍加分并释放星域空间', () => {
    const onDoomsday = vi.fn()
    const engine = new TitanDropEngine({ rng: () => 0.5, onDoomsday })

    const r = SHIPS[TITAN_TIER].radius
    engine.spawnShipBody(TITAN_TIER, 130, 500, { isFromMerge: true })
    engine.spawnShipBody(TITAN_TIER, 130 + r * 1.6, 500, { isFromMerge: true })

    for (let i = 0; i < 15; i++) {
      engine.step(16.67)
    }

    expect(onDoomsday).toHaveBeenCalledTimes(1)
    expect(engine.shipBodies.size).toBe(0)
    expect(engine.doomsdayCount).toBe(1)
    expect(engine.score).toBe(SHIPS[TITAN_TIER].score * GAME_CONFIG.TITAN_CLASH_MULTIPLIER)
  })

  it('渐进式 TiDi 10 艘从 90% 起步、满 30 艘才达 10%，且子弹时间依然正常判定舰船临界', () => {
    expect(computeTiDiState(9, 'safe')).toEqual({
      active: false,
      percent: 100,
      timeScale: 1,
      reason: '',
    })
    expect(computeTiDiState(10, 'safe').percent).toBe(90)
    expect(computeTiDiState(15, 'safe').percent).toBe(70)
    expect(computeTiDiState(18, 'safe').percent).toBe(58)
    expect(computeTiDiState(20, 'safe').percent).toBe(50)
    expect(computeTiDiState(25, 'safe').percent).toBe(30)
    expect(computeTiDiState(29, 'safe').percent).toBe(14)

    const extreme = computeTiDiState(30, 'safe')
    expect(extreme.percent).toBe(10)
    expect(extreme.timeScale).toBe(GAME_CONFIG.TIDI_MIN_TIME_SCALE)
    expect(extreme.timeScale).toBeLessThanOrEqual(0.35)

    // 未满 30 艘但舰船越线临界时，依然触发 10% 子弹时间
    const breachTiDi = computeTiDiState(5, 'breach')
    expect(breachTiDi.percent).toBe(10)
    expect(breachTiDi.timeScale).toBe(GAME_CONFIG.TIDI_MIN_TIME_SCALE)

    // 实战引擎测试：用棋盘错位网格摆放互不碰撞合并的 10 -> 18 -> 30 艘，验证 90% -> 58% -> 10%
    const onGameOver = vi.fn()
    const engine = new TitanDropEngine({ rng: () => 0.3, onGameOver })
    const spawnGrid = (startIdx, endIdx) => {
      for (let i = startIdx; i < endIdx; i++) {
        const col = i % 6
        const row = Math.floor(i / 6)
        const tier = (row * 2 + col) % 3
        const b = engine.spawnShipBody(tier, 36 + col * 68, 590 - row * 68, { isFromMerge: true })
        b.isStatic = true
      }
    }

    spawnGrid(0, 10)
    for (let i = 0; i < 15; i++) engine.step(16.67)
    expect(engine.tidiActive).toBe(true)
    expect(engine.tidiPercent).toBe(90)

    spawnGrid(10, 18)
    for (let i = 0; i < 30; i++) engine.step(16.67)
    expect(engine.shipBodies.size).toBe(18)
    expect(engine.tidiPercent).toBe(58)

    spawnGrid(18, 30)
    for (let i = 0; i < 65; i++) engine.step(16.67)
    expect(engine.shipBodies.size).toBe(30)
    expect(engine.tidiPercent).toBe(10)
    expect(engine.matterEngine.timing.timeScale).toBe(GAME_CONFIG.TIDI_MIN_TIME_SCALE)

    // 即使处于 TiDi 10%，投放冷却仍严格按真实 0.5 秒恢复，绝不卡手
    engine.cooldownRemainingMs = GAME_CONFIG.DROP_COOLDOWN_MS
    for (let i = 0; i < 31; i++) engine.step(16.67)
    expect(engine.cooldownRemainingMs).toBe(0)

    // 在 10% 子弹时间内，若有已落定舰船越过红色警戒线，临界判定与 2.5s 倒计时依然照常生效
    const breachingShip = engine.spawnShipBody(4, 210, GAME_CONFIG.DANGER_LINE_Y + 6, {
      isFromMerge: true,
    })
    breachingShip.isStatic = true
    for (let i = 0; i < 50; i++) engine.step(20) // 1000ms
    expect(engine.dangerStatus).toBe('breach')
    expect(engine.dangerElapsedMs).toBeGreaterThan(400)
    expect(engine.isGameOver).toBe(false)

    for (let i = 0; i < 120; i++) engine.step(20) // 再推进 2400ms，总越线超 2.5s
    expect(engine.isGameOver).toBe(true)
    expect(onGameOver).toHaveBeenCalledTimes(1)
  })

  it('舰船越过红色警戒线停留超过 2.5 秒触发低结构警报与 Game Over', () => {
    const onGameOver = vi.fn()
    const engine = new TitanDropEngine({ rng: () => 0.5, onGameOver })

    // 用静态大船稳稳堆到警戒线之上
    const ship = engine.spawnShipBody(5, 210, GAME_CONFIG.DANGER_LINE_Y + 10, {
      isFromMerge: true,
    })
    // 固定位置模拟已堆满顶到警戒线上方的状态
    ship.isStatic = true

    // 先推进 1000ms，确认处于 breach 但尚未 Game Over
    for (let i = 0; i < 50; i++) {
      engine.step(20)
    }
    expect(engine.dangerStatus).toBe('breach')
    expect(engine.tidiActive).toBe(true)
    expect(engine.isGameOver).toBe(false)

    // 再推进 2000ms，累计越线时间超过 2500ms，判定 Game Over
    for (let i = 0; i < 100; i++) {
      engine.step(20)
    }
    expect(engine.isGameOver).toBe(true)
    expect(onGameOver).toHaveBeenCalledTimes(1)
  })

  it('局中自动存盘导出与断点续玩恢复完整保留舰船、分数与难度，并抵御损坏数据', () => {
    const engine1 = new TitanDropEngine({ rng: () => 0.3, difficultyId: 'easy' })
    // 未落船前不产生空存档
    expect(engine1.exportSaveState()).toBeNull()

    engine1.dropCurrentShip(140)
    engine1.spawnShipBody(5, 220, 560, { isFromMerge: true })
    engine1.spawnShipBody(10, 300, 500, { isFromMerge: true })
    engine1.score = 120_010_000_000
    engine1.titanCount = 1
    engine1.maxTier = 10

    const saved = engine1.exportSaveState()
    expect(saved).not.toBeNull()
    expect(saved.difficultyId).toBe('easy')
    expect(saved.ships).toHaveLength(3)
    expect(saved.titanCount).toBe(1)

    // 另一实例完整恢复进度
    const engine2 = new TitanDropEngine({ rng: () => 0.5, difficultyId: 'normal' })
    expect(engine2.importSaveState(saved)).toBe(true)
    expect(engine2.difficultyId).toBe('easy')
    expect(engine2.shipBodies.size).toBe(3)
    expect(engine2.score).toBe(120_010_000_000)
    expect(engine2.titanCount).toBe(1)
    expect(engine2.maxTier).toBe(10)

    // 损坏或非法存档安全拒绝
    expect(engine2.importSaveState({ version: 99, ships: [] })).toBe(false)
    expect(engine2.importSaveState(null)).toBe(false)
  })

  it('摇一摇功能仅简单版可用，触发后施加受控震荡并进入 12 秒冷却', () => {
    const normalEngine = new TitanDropEngine({ rng: () => 0.4, difficultyId: 'normal' })
    normalEngine.dropCurrentShip(200)
    expect(normalEngine.triggerShake()).toBe(false)

    const hardEngine = new TitanDropEngine({ rng: () => 0.4, difficultyId: 'hard' })
    hardEngine.dropCurrentShip(200)
    expect(hardEngine.triggerShake()).toBe(false)

    const onShake = vi.fn()
    const easyEngine = new TitanDropEngine({ rng: () => 0.4, difficultyId: 'easy', onShake })
    // 场上无船时不能空摇
    expect(easyEngine.triggerShake()).toBe(false)

    const ship = easyEngine.dropCurrentShip(200)
    for (let i = 0; i < 40; i++) easyEngine.step(16.67)

    expect(easyEngine.triggerShake()).toBe(true)
    expect(onShake).toHaveBeenCalledTimes(1)
    expect(easyEngine.shakeCooldownMs).toBe(GAME_CONFIG.SHAKE_COOLDOWN_MS)
    expect(Math.abs(ship.velocity.x) + Math.abs(ship.velocity.y)).toBeGreaterThan(1)

    // 冷却期内禁止连摇
    expect(easyEngine.triggerShake()).toBe(false)

    // 推进 12.2 秒后冷却结束，可再次摇一摇
    for (let i = 0; i < 245; i++) easyEngine.step(50)
    expect(easyEngine.shakeCooldownMs).toBe(0)
    expect(easyEngine.triggerShake()).toBe(true)
  })
})

describe('URL Base64 挑战参数与分级 QQ 群分享文案', () => {
  it('挑战参数编码与解码往返一致，并能抵御非法篡改参数', () => {
    const code = encodeChallenge({ t: 2, s: 520_000_000_000, m: 10 })
    const decoded = decodeChallenge(`?c=${code}`)
    expect(decoded).toEqual({ t: 2, s: 520_000_000_000, m: 10, d: 'normal' })

    const easyCode = encodeChallenge({ t: 1, s: 150_000_000_000, m: 10, d: 'easy' })
    const easyDecoded = decodeChallenge(`?c=${easyCode}`)
    expect(easyDecoded).toEqual({ t: 1, s: 150_000_000_000, m: 10, d: 'easy' })
    expect(buildChallengeBannerText(easyDecoded)).toContain('（简单版）')

    expect(decodeChallenge('?c=not-valid-base64!!!')).toBeNull()
    expect(decodeChallenge('')).toBeNull()

    const banner = buildChallengeBannerText(decoded)
    expect(banner).toContain('群友向你发起挑战：TA 刚刚合出了 2 艘泰坦')
    expect(banner).toContain('5,200 亿 ISK')
    expect(banner).toContain('你能打败 TA 吗？')
  })

  it('生成带 ?c= 参数的挑战链接并保留 /titan 部署子路径', () => {
    const url = buildChallengeUrl(
      { titanCount: 1, score: 245_000_000_000, maxTier: 10 },
      'https://games.example.com/titan/?c=old'
    )
    expect(url).toMatch(/^https:\/\/games\.example\.com\/titan\/\?c=/)
    const parsed = decodeChallenge(new URL(url).search)
    expect(parsed).toEqual({ t: 1, s: 245_000_000_000, m: 10, d: 'normal' })
  })

  it('按 0 艘 / 1 艘 / 2 艘及以上泰坦准确生成三档 QQ 群分享文案', () => {
    const link = 'https://games.example.com/titan/?c=abc'

    const text0 = buildShareText({
      titanCount: 0,
      score: 2_600_000_000,
      maxTier: 7,
      shareUrl: link,
    })
    expect(text0).toContain('连泰坦影子都没见着就在吉他门口爆蛋了')
    expect(text0).toContain('【战列舰】')
    expect(text0).toContain('26 亿 ISK')
    expect(text0).toContain(link)

    const text1 = buildShareText({
      titanCount: 1,
      score: 215_000_000_000,
      maxTier: 10,
      shareUrl: link,
    })
    expect(text1).toContain('硬生生手搓出了 1 艘泰坦')
    expect(text1).toContain('2,150 亿 ISK')
    expect(text1).toContain(link)

    const text2 = buildShareText({
      titanCount: 3,
      score: 780_000_000_000,
      maxTier: 10,
      shareUrl: link,
    })
    expect(text2).toContain('攒出了 3 艘泰坦，旗舰编队已成型')
    expect(text2).toContain('7,800 亿 ISK')
    expect(text2).toContain(link)
  })
})

function createMockAudioContextClass() {
  const created = {
    oscillators: [],
    bufferSources: [],
    filters: [],
    buffers: [],
    compressors: 0,
    delays: 0,
  }

  function makeSimpleParam(initial = 0) {
    const p = {
      value: initial,
      setValueAtTime: vi.fn((v) => {
        p.value = v
      }),
      linearRampToValueAtTime: vi.fn((v) => {
        p.value = v
      }),
      exponentialRampToValueAtTime: vi.fn((v) => {
        p.value = v
      }),
      setTargetAtTime: vi.fn((v) => {
        p.value = v
      }),
      cancelScheduledValues: vi.fn(),
    }
    return p
  }

  class MockAudioContext {
    constructor() {
      this.state = 'running'
      this.currentTime = 1.0
      this.sampleRate = 44100
      this.destination = { connect: vi.fn() }
    }
    resume() {
      this.state = 'running'
      return Promise.resolve()
    }
    createGain() {
      return {
        gain: makeSimpleParam(1),
        connect: vi.fn((dest) => dest),
        disconnect: vi.fn(),
      }
    }
    createDynamicsCompressor() {
      created.compressors += 1
      return {
        threshold: makeSimpleParam(-14),
        knee: makeSimpleParam(16),
        ratio: makeSimpleParam(4),
        attack: makeSimpleParam(0.004),
        release: makeSimpleParam(0.16),
        connect: vi.fn((dest) => dest),
        disconnect: vi.fn(),
      }
    }
    createDelay() {
      created.delays += 1
      return {
        delayTime: makeSimpleParam(0.135),
        connect: vi.fn((dest) => dest),
        disconnect: vi.fn(),
      }
    }
    createBiquadFilter() {
      const f = {
        type: 'lowpass',
        frequency: makeSimpleParam(1000),
        Q: makeSimpleParam(1),
        connect: vi.fn((dest) => dest),
        disconnect: vi.fn(),
      }
      created.filters.push(f)
      return f
    }
    createOscillator() {
      const osc = {
        type: 'sine',
        frequency: makeSimpleParam(440),
        detune: makeSimpleParam(0),
        start: vi.fn(),
        stop: vi.fn(),
        connect: vi.fn((dest) => dest),
        disconnect: vi.fn(),
      }
      created.oscillators.push(osc)
      return osc
    }
    createBuffer(channels, length, sampleRate) {
      const data = new Float32Array(length)
      const buf = {
        numberOfChannels: channels,
        length,
        sampleRate,
        getChannelData: () => data,
      }
      created.buffers.push(buf)
      return buf
    }
    createBufferSource() {
      const src = {
        buffer: null,
        loop: false,
        start: vi.fn(),
        stop: vi.fn(),
        connect: vi.fn((dest) => dest),
        disconnect: vi.fn(),
      }
      created.bufferSources.push(src)
      return src
    }
  }

  return { MockAudioContext, created }
}

function createMemoryStorage() {
  const map = new Map()
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  }
}

describe('SoundEngine v2 程序化音效管线', () => {
  it('初始化母带限幅与空间延迟总线，并无错触发跃迁投放、阶梯合成、末日武器充能与齐射', () => {
    const { MockAudioContext, created } = createMockAudioContextClass()
    const storage = createMemoryStorage()
    const sound = new SoundEngine({ AudioContextCtor: MockAudioContext, storage })

    sound.unlock()
    expect(created.compressors).toBe(1)
    expect(created.delays).toBe(1)

    // 跃迁投放包含粉红噪声扫频 + 双振子滑音 + 质量低频，且粉红噪声缓冲被复用缓存
    sound.playDrop(1)
    sound.playDrop(4)
    expect(created.bufferSources.length).toBe(2)
    expect(created.buffers.length).toBe(1)

    // 旗舰级合成（Lv.9 / Lv.10）叠加铜管号角
    sound.playMerge(3, 1)
    sound.playMerge(9, 2)

    // 泰坦合成 & 双泰坦末日武器充能/齐射均正常编排双涡轮充能与等离子噪声
    const oscBeforeDoomsday = created.oscillators.length
    sound.playTitanFanfare()
    sound.playDoomsdayExplosion()
    sound.playGravityShake()
    sound.playGameOver()
    expect(created.oscillators.length).toBeGreaterThan(oscBeforeDoomsday + 20)
    // 白噪与粉红噪声各只生成一次缓存
    expect(created.buffers.length).toBe(2)
  })

  it('低结构警报按越线进度（0 -> 1）动态加快脉冲频率', () => {
    const { MockAudioContext } = createMockAudioContextClass()
    const sound = new SoundEngine({
      AudioContextCtor: MockAudioContext,
      storage: createMemoryStorage(),
    })

    let fakeNow = 2000
    const nowSpy = vi.spyOn(performance, 'now').mockImplementation(() => fakeNow)
    try {
      // 刚开始越线（progress=0）：间隔 540ms
      expect(sound.playLowStructureAlarm(true, 0)).toBe(true)
      fakeNow += 320
      expect(sound.playLowStructureAlarm(true, 0)).toBe(false)
      fakeNow += 240
      expect(sound.playLowStructureAlarm(true, 0)).toBe(true)

      // 逼近爆蛋极限（progress=1）：间隔收紧至 260ms，300ms 后即可再次响铃
      fakeNow += 300
      expect(sound.playLowStructureAlarm(true, 1)).toBe(true)
    } finally {
      nowSpy.mockRestore()
    }
  })
})
