import { vortexPose } from '../src/game/black-hole.js'
import { describe, expect, it, vi } from 'vitest'
import {
  DIFFICULTY_MODES,
  FACTION_SKINS,
  GAME_CONFIG,
  SHIPS,
  TITAN_TIER,
  computeTiDiState,
  getDifficultyMode,
  getFactionLanceConfig,
  getFactionShipConfig,
  getShipImageUrls,
  pickRandomDropTier,
} from '../src/config/ships.js'
import { CURRENT_VERSION_ID, GAME_VERSIONS, getGameVersion } from '../src/config/versions.js'
import { SoundEngine } from '../src/game/audio.js'
import { GameRenderer } from '../src/game/renderer.js'
import { TitanDropEngine } from '../src/game/engine.js'
import {
  BILIBILI_AUTHOR_UID,
  buildBilibiliSpaceUrls,
  isMobileUserAgent,
  launchBilibiliSpace,
} from '../src/utils/bilibili.js'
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
      expect(SHIPS[i].level).toBe(i)
      expect(typeof SHIPS[i].imageUrl).toBe('string')
      if (i > 0) {
        expect(SHIPS[i].radius).toBeGreaterThan(SHIPS[i - 1].radius)
        expect(SHIPS[i].score).toBeGreaterThan(SHIPS[i - 1].score)
      }
    }
  })

  it('双档难度随机投放与无冷却配置生效：简单版 Lv.1 起投，中等版 Lv.0 太空舱起投', () => {
    expect(DIFFICULTY_MODES.map((m) => m.id)).toEqual(['easy', 'normal'])
    expect(getDifficultyMode('easy').allowShake).toBe(true)
    expect(getDifficultyMode('easy').shakeCooldownMs).toBe(0)
    expect(getDifficultyMode('normal').allowShake).toBe(true)
    expect(getDifficultyMode('normal').shakeCooldownMs).toBe(0)
    // 无效或历史难度 ID 自动安全回退至中等版
    expect(getDifficultyMode('hard').id).toBe('normal')

    for (let i = 0; i < 200; i++) {
      const easyTier = pickRandomDropTier(Math.random, 'easy')
      expect(easyTier).toBeGreaterThanOrEqual(1)
      expect(easyTier).toBeLessThanOrEqual(GAME_CONFIG.MAX_DROP_TIER)

      const normalTier = pickRandomDropTier(Math.random, 'normal')
      expect(normalTier).toBeGreaterThanOrEqual(0)
      expect(normalTier).toBeLessThanOrEqual(GAME_CONFIG.MAX_DROP_TIER)
    }

    const easyEngine = new TitanDropEngine({ difficultyId: 'easy' })
    expect(easyEngine.currentTier).toBeGreaterThanOrEqual(1)
    expect(easyEngine.maxTier).toBe(1)
    expect(easyEngine.shakeCharges).toBe(5)

    const normalEngine = new TitanDropEngine({ difficultyId: 'normal' })
    expect(normalEngine.maxTier).toBe(0)
    expect(normalEngine.shakeCharges).toBe(3)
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

    // 推进 267ms 超过 250ms 冷却后可正常投放
    for (let i = 0; i < 16; i++) {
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
    expect(engine.lanceCharges).toBe(1)
    expect(engine.shakeCharges).toBe(6) // 默认简单版初始 5 次 + 合出泰坦 +1 次
    expect(onTitanForged).toHaveBeenCalledTimes(1)
    expect(engine.flashAlpha).toBeGreaterThan(0.5)
    expect(engine.particles.length).toBeGreaterThan(40)
    expect(engine.score).toBe(SHIPS[TITAN_TIER].score)
  })

  it('合出泰坦攒 1 发种族专属长枪末日武器，以泰坦圆心充能齐射并气化弹道内非泰坦舰船', () => {
    // 四大帝国阵营对应不同颜色的长枪末日武器
    const colors = ['amarr', 'caldari', 'gallente', 'minmatar'].map(
      (id) => getFactionLanceConfig(id).primary
    )
    expect(new Set(colors).size).toBe(4)

    const onLanceCharge = vi.fn()
    const onLanceFire = vi.fn()
    const engine = new TitanDropEngine({
      rng: () => 0.3,
      onLanceCharge,
      onLanceFire,
    })

    // 合成出 1 艘泰坦（自动获赠 1 发长枪）
    const rSuper = SHIPS[9].radius
    engine.spawnShipBody(9, 210 - rSuper * 0.7, 500, { isFromMerge: true })
    engine.spawnShipBody(9, 210 + rSuper * 0.7, 500, { isFromMerge: true })
    for (let i = 0; i < 15; i++) engine.step(16.67)
    expect(engine.lanceCharges).toBe(1)

    const titan = engine.findLanceOriginTitan()
    expect(titan).not.toBeNull()
    titan.isStatic = true

    // 在泰坦正上方（弹道内）放 2 艘船，在右侧远端（弹道外）放 1 艘船
    const inBeam1 = engine.spawnShipBody(3, titan.position.x, titan.position.y - 160, {
      isFromMerge: true,
    })
    const inBeam2 = engine.spawnShipBody(5, titan.position.x + 10, titan.position.y - 260, {
      isFromMerge: true,
    })
    const outOfBeam = engine.spawnShipBody(3, titan.position.x + 150, titan.position.y - 10, {
      isFromMerge: true,
    })
    inBeam1.isStatic = true
    inBeam2.isStatic = true
    outOfBeam.isStatic = true

    // 进入瞄准并朝正上方 (-PI/2) 发射加达里动能长枪
    expect(engine.toggleLanceAiming(true)).toBe(true)
    const scoreBefore = engine.score
    expect(engine.fireLance('caldari', -Math.PI / 2)).toBe(true)
    expect(onLanceCharge).toHaveBeenCalledTimes(1)
    expect(engine.lanceCharges).toBe(0)
    expect(engine.activeLance?.phase).toBe('charging')

    // 推进 700ms 跨过 620ms 充能期，光束命中后保留目标至动画结束
    for (let i = 0; i < 20; i++) engine.step(35)
    expect(onLanceFire).not.toHaveBeenCalled()
    expect(engine.shipBodies.has(inBeam1.id)).toBe(true)
    expect(engine.shipBodies.has(inBeam2.id)).toBe(true)
    for (let i = 0; i < 40; i++) engine.step(35)
    expect(onLanceFire).toHaveBeenCalledTimes(1)
    expect(onLanceFire.mock.calls[0][0].hitCount).toBe(2)
    // 所有主动技能用于保命清场，击毁不计入舰队估值
    expect(engine.score).toBe(scoreBefore)
    expect(engine.shipBodies.has(titan.id)).toBe(true)
    expect(engine.shipBodies.has(outOfBeam.id)).toBe(true)
    expect(engine.shipBodies.has(inBeam1.id)).toBe(false)
    expect(engine.shipBodies.has(inBeam2.id)).toBe(false)

    // 推进至长枪齐射 + 消散完全结束
    for (let i = 0; i < 45; i++) engine.step(40)
    expect(engine.activeLance).toBeNull()
  })

  it('舰船血量与双末日克制：长枪秒小船/轻伤旗舰，玻色力场重创秒旗舰/轻伤小船', () => {
    const engine = new TitanDropEngine({ rng: () => 0.3 })
    const titanForBoson = engine.spawnShipBody(TITAN_TIER, 210, 210, { isFromMerge: true })
    titanForBoson.isStatic = true
    const titan = engine.spawnShipBody(TITAN_TIER, 210, 520, { isFromMerge: true })
    titan.isStatic = true

    // 1. 长枪测试：在正上方放 1 艘小旗舰（600 HP）和 1 艘护卫舰（80 HP）
    const capForLance = engine.spawnShipBody(8, 210, 320, { isFromMerge: true })
    const subForLance = engine.spawnShipBody(3, 210, 200, { isFromMerge: true })
    capForLance.isStatic = true
    subForLance.isStatic = true
    engine.lanceCharges = 2

    expect(engine.fireLance('amarr', -Math.PI / 2)).toBe(true)
    for (let i = 0; i < 20; i++) engine.step(35)
    expect(engine.shipBodies.has(subForLance.id)).toBe(true)
    for (let i = 0; i < 40; i++) engine.step(35)
    // 小船被长枪 300 伤害直接秒杀；旗舰只掉 150 血存活（剩余 450 HP）
    expect(engine.shipBodies.has(subForLance.id)).toBe(false)
    expect(engine.shipBodies.has(capForLance.id)).toBe(true)
    expect(capForLance.plugin.hp).toBe(SHIPS[8].maxHp - GAME_CONFIG.LANCE_CAPITAL_DAMAGE)

    // 推进至长枪结束
    for (let i = 0; i < 45; i++) engine.step(40)
    expect(engine.activeLance).toBeNull()

    // 2. 玻色力场测试：放 1 艘满血大航（900 HP）和 1 艘满血护卫舰（80 HP）在扇区内（上方还有 titanForBoson）
    const titanHpBeforeBoson = titanForBoson.plugin.hp
    const superForBoson = engine.spawnShipBody(9, 250, 320, { isFromMerge: true })
    const subForBoson = engine.spawnShipBody(3, 185, 290, { isFromMerge: true })
    superForBoson.isStatic = true
    subForBoson.isStatic = true

    expect(engine.fireBoson('amarr', -Math.PI / 2)).toBe(true)
    for (let i = 0; i < 20; i++) engine.step(35)
    expect(engine.shipBodies.has(superForBoson.id)).toBe(true)
    for (let i = 0; i < 45; i++) engine.step(35)
    // 玻色：小旗舰 300 伤（2 发击毁，此处剩余 450 -> 150 HP）、大航 225 伤（4 发击毁，900 -> 675 HP）、泰坦 175 伤（8 发击毁）、小船 35 伤
    expect(engine.shipBodies.has(capForLance.id)).toBe(true)
    expect(capForLance.plugin.hp).toBe(
      SHIPS[8].maxHp - GAME_CONFIG.LANCE_CAPITAL_DAMAGE - GAME_CONFIG.BOSON_CAPITAL_DAMAGE
    )
    expect(engine.shipBodies.has(superForBoson.id)).toBe(true)
    expect(superForBoson.plugin.hp).toBe(SHIPS[9].maxHp - GAME_CONFIG.BOSON_SUPERCARRIER_DAMAGE)
    expect(engine.shipBodies.has(titanForBoson.id)).toBe(true)
    expect(titanForBoson.plugin.hp).toBe(titanHpBeforeBoson - GAME_CONFIG.BOSON_TITAN_DAMAGE)
    expect(SHIPS[10].maxHp / GAME_CONFIG.BOSON_TITAN_DAMAGE).toBe(8)
    expect(engine.shipBodies.has(subForBoson.id)).toBe(true)
    expect(subForBoson.plugin.hp).toBe(SHIPS[3].maxHp - GAME_CONFIG.BOSON_SUBCAP_DAMAGE)
  })

  it('扫射末日（Reaper）：100° 扇形从一端实时横扫至另一端，低伤（90 HP）批量清小船、轻伤大船与旗舰', () => {
    const engine = new TitanDropEngine({ rng: () => 0.3 })
    const titan = engine.spawnShipBody(TITAN_TIER, 210, 520, { isFromMerge: true })
    titan.isStatic = true

    // 在正上方 100° 扇区左右两侧分别放置小船（护卫 80 HP / 穿梭机 60 HP）、驱逐（100 HP）与小旗舰（600 HP）
    const leftFrig = engine.spawnShipBody(3, 100, 340, { isFromMerge: true })
    const midDest = engine.spawnShipBody(4, 210, 290, { isFromMerge: true })
    const rightShuttle = engine.spawnShipBody(2, 320, 340, { isFromMerge: true })
    const capShip = engine.spawnShipBody(8, 290, 250, { isFromMerge: true })
    // 放在泰坦正下方（扇区外）的小船应完全不受影响
    const outsideShip = engine.spawnShipBody(1, 50, 560, { isFromMerge: true })

    leftFrig.isStatic = true
    midDest.isStatic = true
    rightShuttle.isStatic = true
    capShip.isStatic = true
    outsideShip.isStatic = true

    engine.lanceCharges = 1
    expect(engine.fireReaper('gallente', -Math.PI / 2)).toBe(true)

    // 推进 700ms 刚进入横扫前期，光束先扫到左侧护卫舰，尚未扫到右侧穿梭机
    for (let i = 0; i < 20; i++) engine.step(35) // 700ms (520ms 充能 + 180ms 横扫)
    expect(engine.activeLance.hitBodyIds.has(leftFrig.id)).toBe(true)
    expect(engine.activeLance.hitBodyIds.has(rightShuttle.id)).toBe(false)
    expect(engine.shipBodies.has(leftFrig.id)).toBe(true)
    expect(engine.shipBodies.has(rightShuttle.id)).toBe(true)

    // 继续推进至整轮横扫与消散完成
    for (let i = 0; i < 65; i++) engine.step(35)
    expect(engine.activeLance).toBeNull()

    // 扇区内所有 Lv.1~Lv.4 小船被秒杀；驱逐舰（100 HP）剩 10 HP；小旗舰（600 HP）剩 510 HP；扇区外无伤
    expect(engine.shipBodies.has(leftFrig.id)).toBe(false)
    expect(engine.shipBodies.has(rightShuttle.id)).toBe(false)
    expect(engine.shipBodies.has(midDest.id)).toBe(true)
    expect(midDest.plugin.hp).toBe(SHIPS[4].maxHp - GAME_CONFIG.REAPER_DAMAGE)
    expect(engine.shipBodies.has(capShip.id)).toBe(true)
    expect(capShip.plugin.hp).toBe(SHIPS[8].maxHp - GAME_CONFIG.REAPER_DAMAGE)
    expect(engine.shipBodies.has(outsideShip.id)).toBe(true)
    expect(outsideShip.plugin.hp).toBe(SHIPS[1].maxHp)
  })

  it('版本注册表与 v1.0 初代怀旧版模式：关闭主动末日与引力振荡，结算摘要携带版本号', () => {
    expect(CURRENT_VERSION_ID).toBe('2.0')
    expect(GAME_VERSIONS.map((v) => v.id)).toEqual(['2.0', '1.0'])
    expect(getGameVersion('1.0').isLegacy).toBe(true)

    const v1Engine = new TitanDropEngine({
      rng: () => 0.4,
      difficultyId: 'easy',
      versionId: '1.0',
    })
    expect(v1Engine.getSnapshot().versionTag).toBe('v1.0 怀旧版')
    expect(v1Engine.getSnapshot().allowShake).toBe(false)

    // v1.0 怀旧版即使在简单难度下也不启用引力振荡器与泰坦主动末日武器
    v1Engine.dropCurrentShip(200)
    expect(v1Engine.triggerShake()).toBe(false)

    const rSuper = SHIPS[9].radius
    v1Engine.spawnShipBody(9, 140, 500, { isFromMerge: true })
    v1Engine.spawnShipBody(9, 140 + rSuper * 1.6, 500, { isFromMerge: true })
    for (let i = 0; i < 15; i++) v1Engine.step(16.67)
    expect(v1Engine.titanCount).toBe(1)
    expect(v1Engine.lanceCharges).toBe(0)
    expect(v1Engine.toggleLanceAiming(true, 'lance')).toBe(false)

    const summary = v1Engine.getSummary()
    expect(summary.versionId).toBe('1.0')
    expect(summary.versionTag).toBe('v1.0 怀旧版')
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

  it('渐进式 TiDi 20 艘从 90% 起步、满 50 艘才达 10%，且子弹时间依然正常判定舰船临界', () => {
    expect(computeTiDiState(19, 'safe')).toEqual({
      active: false,
      percent: 100,
      timeScale: 1,
      reason: '',
    })
    expect(computeTiDiState(20, 'safe').percent).toBe(90)
    expect(computeTiDiState(35, 'safe').percent).toBe(50)
    expect(computeTiDiState(49, 'safe').percent).toBe(13)

    const extreme = computeTiDiState(50, 'safe')
    expect(extreme.percent).toBe(10)
    expect(extreme.timeScale).toBe(GAME_CONFIG.TIDI_MIN_TIME_SCALE)
    expect(extreme.timeScale).toBeLessThanOrEqual(0.35)

    // 未满 50 艘但舰船越线临界时，依然触发 10% 子弹时间
    const breachTiDi = computeTiDiState(5, 'breach')
    expect(breachTiDi.percent).toBe(10)
    expect(breachTiDi.timeScale).toBe(GAME_CONFIG.TIDI_MIN_TIME_SCALE)

    // 实战引擎测试：用紧凑网格摆放互不碰撞合并的 20 -> 35 -> 50 艘，验证 90% -> 50% -> 10%
    const onGameOver = vi.fn()
    const engine = new TitanDropEngine({ rng: () => 0.3, onGameOver })
    const spawnGrid = (startIdx, endIdx) => {
      for (let i = startIdx; i < endIdx; i++) {
        const col = i % 10
        const row = Math.floor(i / 10)
        const tier = (row * 2 + col) % 2
        const b = engine.spawnShipBody(tier, 24 + col * 41, 596 - row * 48, { isFromMerge: true })
        b.isStatic = true
      }
    }

    spawnGrid(0, 20)
    for (let i = 0; i < 15; i++) engine.step(16.67)
    expect(engine.tidiActive).toBe(true)
    expect(engine.tidiPercent).toBe(90)

    spawnGrid(20, 35)
    for (let i = 0; i < 30; i++) engine.step(16.67)
    expect(engine.shipBodies.size).toBe(35)
    expect(engine.tidiPercent).toBe(50)

    spawnGrid(35, 50)
    for (let i = 0; i < 65; i++) engine.step(16.67)
    expect(engine.shipBodies.size).toBe(50)
    expect(engine.tidiPercent).toBe(10)
    expect(engine.matterEngine.timing.timeScale).toBe(GAME_CONFIG.TIDI_MIN_TIME_SCALE)

    // 即使处于 TiDi 10%，投放冷却仍严格按真实 0.25 秒恢复，绝不卡手
    engine.cooldownRemainingMs = GAME_CONFIG.DROP_COOLDOWN_MS
    for (let i = 0; i < 16; i++) engine.step(16.67)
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

  it('同一点高频连投下落期间不会触发警戒线误报', () => {
    const onDangerTick = vi.fn()
    const engine = new TitanDropEngine({ rng: () => 0.5, onDangerTick })

    // 在同一 X=210 位置按 250ms 极限冷却连续投放 8 艘舰船（容器远未堆满）
    for (let drop = 0; drop < 8; drop++) {
      expect(engine.dropCurrentShip(210)).not.toBeNull()
      for (let step = 0; step < 16; step++) {
        engine.step(16.67)
      }
    }

    const falseAlarms = onDangerTick.mock.calls.filter(([info]) => info.status !== 'safe')
    expect(falseAlarms).toHaveLength(0)
    expect(engine.dangerStatus).toBe('safe')
    expect(engine.dangerElapsedMs).toBe(0)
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

  it('末日武器·引力传输力场振荡器：取消冷却、虫洞随机移动常规船、旗舰免疫且豁免期不报警', () => {
    const normalEngine = new TitanDropEngine({ rng: () => 0.4, difficultyId: 'normal' })
    expect(normalEngine.shakeCharges).toBe(3)
    normalEngine.dropCurrentShip(200)
    expect(normalEngine.triggerShake()).toBe(true)
    expect(normalEngine.blackHole).toMatchObject({ x: GAME_CONFIG.WORLD_WIDTH / 2, y: GAME_CONFIG.WORLD_HEIGHT / 2 })
    expect(normalEngine.shakeCharges).toBe(2)
    expect(normalEngine.shakeCooldownMs).toBe(0)

    // 次数耗尽时即使冷却归零也无法再次触发
    normalEngine.shakeCharges = 0
    normalEngine.shakeCooldownMs = 0
    expect(normalEngine.triggerShake()).toBe(false)

    const onShake = vi.fn()
    const onDangerTick = vi.fn()
    const easyEngine = new TitanDropEngine({
      rng: () => 0.4,
      difficultyId: 'easy',
      onShake,
      onDangerTick,
    })
    // 场上无船时不能激活
    expect(easyEngine.triggerShake()).toBe(false)

    // 场上仅有旗舰（Lv.9 小旗舰 / Lv.11 泰坦）时，质量过大无法传输且不消耗冷却
    const capOnly = easyEngine.spawnShipBody(8, 120, 520, { isFromMerge: true })
    expect(easyEngine.triggerShake()).toBe(false)
    expect(easyEngine.shakeCooldownMs).toBe(0)
    expect(easyEngine.blackHole).toBeNull()
    const capBeforeX = capOnly.position.x
    const capBeforeY = capOnly.position.y

    // 放入常规舰船 + 越线静止船，验证常规船被虫洞随机移动、旗舰原地免疫、豁免期不报警
    const ship = easyEngine.dropCurrentShip(240)
    const highShip = easyEngine.spawnShipBody(5, 280, GAME_CONFIG.DANGER_LINE_Y + 6, {
      isFromMerge: true,
    })
    highShip.isStatic = true
    for (let i = 0; i < 40; i++) easyEngine.step(16.67)
    onDangerTick.mockClear()

    const shipBeforeX = ship.position.x
    const shipBeforeY = ship.position.y
    const capPreX = capOnly.position.x
    const capPreY = capOnly.position.y

    expect(easyEngine.triggerShake()).toBe(true)
    expect(onShake).toHaveBeenCalledTimes(1)
    expect(onShake.mock.calls[0][0].movedCount).toBe(1)
    expect(onShake.mock.calls[0][0].immuneCapitalCount).toBe(1)
    expect(easyEngine.wormholeBeams.length).toBe(1)
    expect(easyEngine.shakeCooldownMs).toBe(GAME_CONFIG.SHAKE_COOLDOWN_MS)
    expect(easyEngine.shakeGraceMs).toBe(GAME_CONFIG.SHAKE_GRACE_MS)

    // 常规船发生虫洞随机位移 + 弹射速度；旗舰原地不动（质量过大免疫）
    expect(
      Math.hypot(ship.position.x - shipBeforeX, ship.position.y - shipBeforeY)
    ).toBeGreaterThan(5)
    expect(Math.abs(ship.velocity.y)).toBeGreaterThanOrEqual(3)
    expect(capOnly.position.x).toBe(capPreX)
    expect(capOnly.position.y).toBe(capPreY)
    expect(capBeforeX).toBeGreaterThan(0)
    expect(capBeforeY).toBeGreaterThan(0)
    expect(easyEngine.dangerStatus).toBe('safe')
    expect(easyEngine.dangerElapsedMs).toBe(0)

    // 震荡豁免期内推进 2.2 秒：舰船不会飞出顶部且绝不触发 warning/breach 报警
    for (let i = 0; i < 44; i++) {
      easyEngine.step(50)
      expect(ship.position.y).toBeGreaterThanOrEqual(ship.circleRadius)
      expect(easyEngine.dangerStatus).toBe('safe')
      expect(easyEngine.dangerElapsedMs).toBe(0)
    }
    const alarmCalls = onDangerTick.mock.calls.filter(([info]) => info.status !== 'safe')
    expect(alarmCalls).toHaveLength(0)

    // 黑洞传输动画未放完前禁止重复触发
    expect(easyEngine.getSnapshot().shakeActive).toBe(true)
    expect(easyEngine.getSnapshot().shakeReady).toBe(false)
    expect(easyEngine.triggerShake()).toBe(false)

    // 豁免期及黑洞动画结束后（再推进 1.5 秒，总计 3.7 秒 > 3.3 秒动画时长），恢复临界判定并可再次触发
    for (let i = 0; i < 30; i++) easyEngine.step(50)
    expect(easyEngine.shakeGraceMs).toBe(0)
    expect(easyEngine.blackHole).toBeNull()
    expect(easyEngine.dangerStatus).toBe('breach')

    // 移走越线船后无需等待冷却即可再次激活
    highShip.position.y = 520
    expect(easyEngine.shakeCooldownMs).toBe(0)
    expect(easyEngine.getSnapshot().shakeReady).toBe(true)
    expect(easyEngine.triggerShake()).toBe(true)
  })
})

describe('URL Base64 挑战参数与分级 QQ 群分享文案', () => {
  it('挑战参数编码与解码往返一致，并能抵御非法篡改参数', () => {
    const code = encodeChallenge({ t: 2, s: 520_000_000_000, m: 10 })
    const decoded = decodeChallenge(`?c=${code}`)
    expect(decoded).toEqual({ t: 2, s: 520_000_000_000, m: 10, d: 'easy' })

    const normalCode = encodeChallenge({ t: 1, s: 150_000_000_000, m: 10, d: 'normal' })
    const normalDecoded = decodeChallenge(`?c=${normalCode}`)
    expect(normalDecoded).toEqual({ t: 1, s: 150_000_000_000, m: 10, d: 'normal' })
    expect(buildChallengeBannerText(normalDecoded)).toContain('（中等版）')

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
    expect(parsed).toEqual({ t: 1, s: 245_000_000_000, m: 10, d: 'easy' })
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
    sound.playWeaponImpact()
    sound.playWeaponImpact(true)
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

describe('关注 B 站作者手机端直唤 App 与网页回退', () => {
  it('正确识别手机端与桌面端 User-Agent 并构造标准 bilibili://space Scheme', () => {
    expect(isMobileUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148')).toBe(true)
    expect(isMobileUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Mobile')).toBe(true)
    expect(isMobileUserAgent('Mozilla/5.0 (Phone; OpenHarmony 5.0) AppleWebKit/537.36')).toBe(true)
    expect(isMobileUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0')).toBe(false)

    const urls = buildBilibiliSpaceUrls(BILIBILI_AUTHOR_UID)
    expect(urls.appUrl).toBe('bilibili://space/172859920')
    expect(urls.webUrl).toBe('https://space.bilibili.com/172859920')
  })

  it('手机端先尝试 bilibili://space 唤起 App；成功切后台则取消回退，未唤起则自动回退网页版', () => {
    vi.useFakeTimers()
    try {
      const makeEventHub = () => {
        const map = new Map()
        return {
          hidden: false,
          visibilityState: 'visible',
          addEventListener(type, fn) {
            map.set(type, fn)
          },
          removeEventListener(type, fn) {
            if (map.get(type) === fn) map.delete(type)
          },
          emit(type) {
            const fn = map.get(type)
            if (fn) fn()
          },
        }
      }

      // 场景 A：App 成功唤起（页面切后台），超时后不再回退网页
      const docA = makeEventHub()
      const winA = makeEventHub()
      const visitedA = []
      launchBilibiliSpace('172859920', {
        fallbackDelayMs: 1200,
        navigate: (url) => visitedA.push(url),
        win: winA,
        doc: docA,
      })
      expect(visitedA).toEqual(['bilibili://space/172859920'])
      docA.hidden = true
      docA.visibilityState = 'hidden'
      docA.emit('visibilitychange')
      vi.advanceTimersByTime(1500)
      expect(visitedA).toEqual(['bilibili://space/172859920'])

      // 场景 B：未安装 App 或被 WebView 拦截（页面始终停留），超时后自动回退网页主页
      const docB = makeEventHub()
      const winB = makeEventHub()
      const visitedB = []
      launchBilibiliSpace('172859920', {
        fallbackDelayMs: 1200,
        navigate: (url) => visitedB.push(url),
        win: winB,
        doc: docB,
      })
      expect(visitedB).toEqual(['bilibili://space/172859920'])
      vi.advanceTimersByTime(1250)
      expect(visitedB).toEqual(['bilibili://space/172859920', 'https://space.bilibili.com/172859920'])
    } finally {
      vi.useRealTimers()
    }
  })
})

it('振荡器黑洞跟随最新泰坦，3.3 秒后消散', () => {
  const game = new TitanDropEngine()
  game.spawnShipBody(10,100,510)
  const latest = game.spawnShipBody(10,310,260)
  game.spawnShipBody(3,100,200)
  expect(game.triggerShake()).toBe(true)
  expect(game.blackHole).toMatchObject({originId:latest.id,x:310,y:260})
  expect(game.shockwaves.at(-1)).toMatchObject({x:310,y:260})
  for (let i=0;i<10;i++) game.step(30)
  expect(game.blackHole).toMatchObject(latest.position)
  for (let i=0;i<45;i++) game.step(30)
  expect(game.blackHole.life).toBe(1650)
  for (let i=0;i<54;i++) game.step(30)
  expect(game.blackHole.life).toBe(3270)
  game.step(30)
  expect(game.blackHole).toBeNull()
})

it('吸入前保留原始位置，收束后落到重排位置，期间新投放的船独立显示', () => {
  const game = new TitanDropEngine()
  const ship = game.spawnShipBody(4, 65, 492)
  expect(game.triggerShake()).toBe(true)
  const hole = game.blackHole
  const [start] = hole.arrivals
  expect(start.position).toEqual({x:65,y:492})
  expect(vortexPose(hole,start.position,0,ship.id,true)).toMatchObject({x:65,y:492,scale:1})
  const mid = { ...hole, life:1650 }
  expect(vortexPose(mid,start.position,0,ship.id,true)).toMatchObject({x:210,y:310,scale:0})
  expect(vortexPose(mid,ship.position,0,ship.id,false).scale).toBe(0)
  expect(vortexPose({...hole,life:3300},ship.position,0,ship.id,false)).toMatchObject({...ship.position,scale:1})
  expect(hole.newDrops.has(game.dropCurrentShip(100).id)).toBe(true)
})

it('静置的相邻舰船停转，重新投放和振荡器可恢复旋转', () => {
  const game = new TitanDropEngine({ rng: () => 0.7 })
  const ships = [0, 1, 2, 3].map((tier, i) =>
    game.spawnShipBody(tier, 210, 590 - i * 55, {isFromMerge:true}))
  const advance = frames => {
    for (let i = 0; i < frames; i++) game.step(1000 / 60)
  }
  advance(600)
  const angles = ships.map(b => b.angle)
  advance(300)
  for (const [i, body] of ships.entries()) {
    expect(body.angle).toBeCloseTo(angles[i], 5)
    expect(body.angularVelocity).toBe(0)
    expect(body.isStatic).toBe(false)
  }
  const dropped = game.dropCurrentShip(350)
  advance(2)
  expect(dropped.angularVelocity).not.toBe(0)
  expect(ships.every(b => Number.isFinite(b.inertia))).toBe(true)
  advance(400)
  expect(game.triggerShake()).toBe(true)
  expect(ships.every(b => Number.isFinite(b.inertia) && b.angularVelocity !== 0)).toBe(true)
})

it('v2.0 同帧多组合成到第 256 艘时只结算一次', () => {
  const onGameOver = vi.fn()
  const engine = new TitanDropEngine({ versionId: '2.0', onGameOver })
  engine.titanCount = 254
  const pair = () => [100, 260].map(x => engine.spawnShipBody(9, x, 500))
  engine._pendingMergePairs = [pair()]
  engine._processPendingMerges()
  expect(engine.isGameOver).toBe(false)
  engine._pendingMergePairs = [pair(), pair()]
  engine._processPendingMerges()
  engine.step(50)
  expect(engine.isGameOver).toBe(true)
  expect(engine.titanCount).toBe(256)
  expect(engine.bannerText).toContain('256')
  expect(onGameOver).toHaveBeenCalledTimes(1)
  expect(onGameOver).toHaveBeenCalledWith(expect.objectContaining({ fleetFull: true, titanCount: 256 }))
})

it('256 艘满编泰坦舰队存档恢复与 QQ 群满编分享/挑战文案生效，v1.0 怀旧版不设上限', () => {
  const onGameOver = vi.fn()
  const v21 = new TitanDropEngine({ versionId: '2.0', onGameOver })
  v21.dropCurrentShip(200)
  const saved = v21.exportSaveState()
  saved.titanCount = 260

  const restored = new TitanDropEngine({ versionId: '2.0', onGameOver })
  expect(restored.importSaveState(saved)).toBe(true)
  expect(restored.titanCount).toBe(256)
  expect(restored.fleetFull).toBe(true)
  expect(restored.isGameOver).toBe(true)
  expect(onGameOver).toHaveBeenCalledWith(expect.objectContaining({ fleetFull: true, titanCount: 256 }))

  const legacy = new TitanDropEngine({ versionId: '1.0' })
  legacy.titanCount = 256
  expect(legacy.fleetFull).toBe(false)

  const shareText = buildShareText({
    titanCount: 256,
    score: 30_720_000_000_000,
    maxTier: 10,
    fleetFull: true,
    shareUrl: 'https://games.xn--eve-0i3e503eduh.top/titan/?c=test',
  })
  expect(shareText).toContain('256 艘满编泰坦舰队')
  expect(shareText).toContain('【满编泰坦舰队】')

  const banner = buildChallengeBannerText({ t: 256, s: 30_720_000_000_000, m: 10, d: 'normal' })
  expect(banner).toContain('256 艘满编泰坦舰队')
})

it('引力传输黑洞动画仅吸入常规舰船（Lv.0～7），旗舰及以上完全不进入黑洞', () => {
  const engine = new TitanDropEngine({ versionId: '2.0', rng: () => 0.42 })
  const subcap = engine.spawnShipBody(5, 120, 480)
  const cap = engine.spawnShipBody(8, 220, 500)
  const supercap = engine.spawnShipBody(9, 300, 500)
  const titan = engine.spawnShipBody(10, 210, 540)

  expect(engine.triggerShake()).toBe(true)
  expect(engine.blackHole).not.toBeNull()
  expect(engine.blackHole.arrivals.map((s) => s.id)).toEqual([subcap.id])
  expect(engine.blackHole.arrivals.some((s) => s.tier >= 8)).toBe(false)
  expect(cap.position.x).toBe(220)
  expect(supercap.position.x).toBe(300)
  expect(titan.position.x).toBe(210)
})

it('SoundEngine.playFighterMissile 正常合成铁骑导弹齐射音效', () => {
  const { MockAudioContext, created } = createMockAudioContextClass()
  const sound = new SoundEngine({
    AudioContextCtor: MockAudioContext,
    storage: createMemoryStorage(),
  })
  sound.unlock()
  const oscBefore = created.oscillators.length
  const bufBefore = created.bufferSources.length
  sound.playFighterMissile(0)
  sound.playFighterMissile(1)
  expect(created.oscillators.length).toBe(oscBefore + 4)
  expect(created.bufferSources.length).toBe(bufBefore + 2)
})

it('双泰坦融合爆炸按三阶段推进：记录双舰坐标、610ms 触发超新星爆裂、2100ms 自动消散', () => {
  const engine = new TitanDropEngine({ versionId: '2.0', rng: () => 0.5 })
  const a = engine.spawnShipBody(10, 150, 480)
  const b = engine.spawnShipBody(10, 270, 480)
  engine._pendingMergePairs.push([a, b])
  engine._processPendingMerges()

  expect(engine.titanFusions).toHaveLength(1)
  expect(engine.titanFusions[0].shipA.x).toBe(150)
  expect(engine.titanFusions[0].shipB.x).toBe(270)
  expect(engine.titanFusions[0].detonated).toBe(false)

  // 推进 620ms 越过 610ms 奇点引爆点
  for (let i = 0; i < 31; i++) engine.step(20)
  expect(engine.titanFusions).toHaveLength(1)
  expect(engine.titanFusions[0].detonated).toBe(true)
  expect(engine.flashAlpha).toBeGreaterThan(0.8)

  // 继续推进至 2100ms 结束后自动清理
  for (let i = 0; i < 80; i++) engine.step(20)
  expect(engine.titanFusions).toHaveLength(0)
})

it('战败后分享复活每局仅限 1 次，清理顶部常规船并持久化复活已用标记，满编胜利不可复活', () => {
  const engine = new TitanDropEngine({ versionId: '2.0', rng: () => 0.5 })
  const topSubcap = engine.spawnShipBody(3, 210, GAME_CONFIG.DANGER_LINE_Y + 10, { isFromMerge: true })
  const bottomSubcap = engine.spawnShipBody(3, 210, 540, { isFromMerge: true })
  const topCapital = engine.spawnShipBody(8, 120, GAME_CONFIG.DANGER_LINE_Y + 60, { isFromMerge: true })
  topSubcap.isStatic = true
  engine.dropCount = 3

  engine.triggerGameOver()
  expect(engine.isGameOver).toBe(true)
  expect(engine.getSummary().reviveUsed).toBe(false)

  // 第一次复活成功：清掉顶部常规船，保留底部舰船与旗舰，并开启 3.5s 豁免
  expect(engine.revive()).toBe(true)
  expect(engine.isGameOver).toBe(false)
  expect(engine.reviveUsed).toBe(true)
  expect(engine.shakeGraceMs).toBeGreaterThanOrEqual(3500)
  expect(engine.shipBodies.has(topSubcap.id)).toBe(false)
  expect(engine.shipBodies.has(bottomSubcap.id)).toBe(true)
  expect(engine.shipBodies.has(topCapital.id)).toBe(true)

  // 存档恢复保留 reviveUsed=true，无法靠刷新白嫖第二次复活
  const restored = new TitanDropEngine({ versionId: '2.0' })
  expect(restored.importSaveState(engine.exportSaveState())).toBe(true)
  expect(restored.reviveUsed).toBe(true)
  expect(restored.runId).toBe(engine.runId)
  expect(restored.shakeGraceMs).toBe(3500)
  restored.triggerGameOver()
  expect(restored.revive()).toBe(false)
  expect(restored.isGameOver).toBe(true)

  // 256 艘满编胜利不可复活
  const winner = new TitanDropEngine({ versionId: '2.0' })
  winner.titanCount = 256
  winner.triggerGameOver()
  expect(winner.fleetFull).toBe(true)
  expect(winner.revive()).toBe(false)
})

it('复活清空场上所有舰船后仍可以续盘，并保留剩余保护时间', () => {
  const game = new TitanDropEngine()
  game.spawnShipBody(2, 100, 80)
  game.dropCount = 1
  game.triggerGameOver()
  expect(game.revive()).toBe(true)
  game.step(50)
  expect(game.shipBodies.size).toBe(0)
  const restored = new TitanDropEngine()
  expect(restored.importSaveState(game.exportSaveState())).toBe(true)
  expect(restored.shakeGraceMs).toBe(3450)
  expect(restored.reviveUsed).toBe(true)
})

it('复活时旗舰按吨位从底向上重排（泰坦/大航/小旗舰沉底），常规舰船经虫洞重置且不消耗引力振荡次数', () => {
  const game = new TitanDropEngine({ versionId: '2.0', rng: () => 0.42 })
  const topTitan = game.spawnShipBody(10, 210, 130, { isFromMerge: true })
  const topSuper = game.spawnShipBody(9, 120, 150, { isFromMerge: true })
  const topCap = game.spawnShipBody(8, 310, 160, { isFromMerge: true })
  const lowSub = game.spawnShipBody(4, 210, 540, { isFromMerge: true })
  game.dropCount = 6
  const shakesBefore = game.shakeCharges

  game.triggerGameOver()
  expect(game.revive()).toBe(true)

  // 不消耗引力振荡器次数
  expect(game.shakeCharges).toBe(shakesBefore)
  // 所有旗舰均已沉底离开警戒线，泰坦稳居最底部
  expect(topTitan.position.y).toBeGreaterThan(500)
  expect(topSuper.position.y).toBeGreaterThan(380)
  expect(topCap.position.y).toBeGreaterThan(300)
  expect(topTitan.position.y - topTitan.circleRadius).toBeGreaterThan(GAME_CONFIG.DANGER_LINE_Y)
  expect(topSuper.position.y - topSuper.circleRadius).toBeGreaterThan(GAME_CONFIG.DANGER_LINE_Y)
  expect(topCap.position.y - topCap.circleRadius).toBeGreaterThan(GAME_CONFIG.DANGER_LINE_Y)
  // 常规舰船保留并触发虫洞重排轨迹
  expect(game.shipBodies.has(lowSub.id)).toBe(true)
  expect(game.wormholeBeams.length).toBeGreaterThanOrEqual(1)
})

it('场上有两艘泰坦时支持自选发射泰坦并从对应位置与角度发射末日武器', () => {
  const game = new TitanDropEngine({ versionId: '2.0', difficultyId: 'easy' })
  game.lanceCharges = 2
  const titanLeft = game.spawnShipBody(10, 90, 560, { isFromMerge: true })
  titanLeft.plugin.createdAtMs = 100
  const titanRight = game.spawnShipBody(10, 330, 560, { isFromMerge: true })
  titanRight.plugin.createdAtMs = 200

  // 默认优先最新合成的右侧泰坦
  expect(game.getTitansOnBoard()).toHaveLength(2)
  expect(game.findLanceOriginTitan().id).toBe(titanRight.id)

  // 通过坐标命中左侧泰坦并切换为发射位
  const lx = titanLeft.position.x
  const ly = titanLeft.position.y
  expect(game.findLanceOriginTitanAt(lx, ly)?.id).toBe(titanLeft.id)
  expect(game.selectLanceOriginTitan(titanLeft)).toBe(true)
  expect(game.findLanceOriginTitan().id).toBe(titanLeft.id)

  // 从左侧泰坦向上方偏右瞄准并发射长枪，校验发射原点与角度
  expect(game.toggleLanceAiming(true, 'lance')).toBe(true)
  game.setLanceAimTarget(210, 300)
  const expectedAngle = Math.atan2(300 - ly, 210 - lx)
  expect(game.lanceAimAngle).toBeCloseTo(expectedAngle, 5)
  expect(game.fireDoomsdayWeapon('lance', 'amarr')).toBe(true)
  expect(game.activeLance.originBodyId).toBe(titanLeft.id)
  expect(game.activeLance.x).toBeCloseTo(lx, 1)
  expect(game.activeLance.y).toBeCloseTo(ly, 1)
  expect(game.activeLance.angle).toBeCloseTo(expectedAngle, 5)

  // 若选中泰坦离场，自动回退到场上另一艘泰坦
  game.shipBodies.delete(titanLeft.id)
  expect(game.findLanceOriginTitan().id).toBe(titanRight.id)
})

it('v2.0 简单版（10/30/80/160）与中等版（15/50/120 收紧）按各自节奏触发工业产能跃升，v1.0 怀旧版不受影响', () => {
  // 1. 简单版：10 / 30 / 80 / 160 艘，最高 Lv.5～7，缩放 0.90 / 0.82 / 0.74 / 0.68
  const easy = new TitanDropEngine({ versionId: '2.0', difficultyId: 'easy', rng: () => 0.99 })
  expect(easy._pickDropTier()).toBe(4)

  easy.titanCount = 9
  easy.currentTier = 1
  easy.nextTier = 1
  const supA = easy.spawnShipBody(9, 150, 420)
  const supB = easy.spawnShipBody(9, 250, 420)
  easy._pendingMergePairs = [[supA, supB]]
  easy._processPendingMerges()
  expect(easy.titanCount).toBe(10)
  expect(easy.bannerText).toContain('产能 I 级')
  expect(easy.currentTier).toBeGreaterThanOrEqual(2)
  expect(easy.currentTier).toBeLessThanOrEqual(5)

  for (const [count, minT, maxT, scale] of [
    [30, 3, 6, 0.82],
    [80, 4, 7, 0.74],
    [160, 5, 7, 0.68],
  ]) {
    easy.titanCount = count
    expect(pickRandomDropTier(() => 0, 'easy', { titanCount: count, enableProductionBoost: true })).toBe(minT)
    expect(pickRandomDropTier(() => 0.999, 'easy', { titanCount: count, enableProductionBoost: true })).toBe(maxT)
    expect(easy.getShipRadiusScale()).toBeCloseTo(scale, 2)
    expect(easy.getEffectiveRadius(7)).toBe(Math.round(SHIPS[7].radius * scale))
  }

  // 读档保留高阶待投槽（如 Lv.7 战列不被降回 Lv.4）
  easy.dropCount = 20
  easy.titanCount = 160
  easy.currentTier = 7
  easy.nextTier = 6
  const saved = easy.exportSaveState()
  const restored = new TitanDropEngine({ versionId: '2.0', difficultyId: 'easy' })
  expect(restored.importSaveState(saved)).toBe(true)
  expect(restored.currentTier).toBe(7)
  expect(restored.nextTier).toBe(6)

  // 2. 中等版平衡：10 艘尚未触发，12 / 40 / 100 艘依次升至 Lv.2～5 / Lv.3～6 / Lv.4～7，缩放 0.93 / 0.86 / 0.78
  const normal = new TitanDropEngine({ versionId: '2.0', difficultyId: 'normal', rng: () => 0.5 })
  normal.titanCount = 10
  expect(normal.getShipRadiusScale()).toBe(1)
  for (const [count, minT, maxT, scale] of [
    [12, 2, 5, 0.93],
    [40, 3, 6, 0.86],
    [100, 4, 7, 0.78],
  ]) {
    normal.titanCount = count
    expect(pickRandomDropTier(() => 0, 'normal', { titanCount: count, enableProductionBoost: true })).toBe(minT)
    expect(pickRandomDropTier(() => 0.999, 'normal', { titanCount: count, enableProductionBoost: true })).toBe(maxT)
    expect(normal.getShipRadiusScale()).toBeCloseTo(scale, 2)
  }

  // 3. v1.0 怀旧版不启用产能跃升
  const legacy = new TitanDropEngine({ versionId: '1.0', difficultyId: 'easy', rng: () => 0.99 })
  legacy.titanCount = 160
  expect(legacy._pickDropTier()).toBe(4)
})

it('双泰坦平时和平共存不自动融合，开启引力传输力场振荡器后强力潮汐牵引融合', () => {
  // 1. 平时无被动引力：左右贴墙的两艘泰坦保持共存，留足时间切换发射位或发动连射
  const passive = new TitanDropEngine({ versionId: '2.0', difficultyId: 'easy' })
  passive.spawnShipBody(10, 95, 560, { isFromMerge: true })
  passive.spawnShipBody(10, 325, 560, { isFromMerge: true })
  for (let i = 0; i < 240; i++) {
    passive.step(1000 / 60)
  }
  expect(passive.doomsdayCount).toBe(0)
  expect(passive.getTitansOnBoard()).toHaveLength(2)

  // 2. 开启引力传输力场振荡器：即使无常规船也可触发强力潮汐牵引快速融合
  const tidal = new TitanDropEngine({ versionId: '2.0', difficultyId: 'easy' })
  tidal.spawnShipBody(10, 95, 560, { isFromMerge: true })
  tidal.spawnShipBody(10, 325, 560, { isFromMerge: true })
  expect(tidal.getSnapshot().shakeReady).toBe(true)
  expect(tidal.triggerShake()).toBe(true)
  for (let i = 0; i < 90 && tidal.doomsdayCount === 0; i++) {
    tidal.step(1000 / 60)
  }
  expect(tidal.doomsdayCount).toBe(1)

  // 3. 泰坦全部消失后，正在进行的方向性末日瞄准自动退出不卡死
  const aimGame = new TitanDropEngine({ versionId: '2.0', difficultyId: 'easy' })
  const t = aimGame.spawnShipBody(10, 210, 520, { isFromMerge: true })
  aimGame.lanceCharges = 2
  expect(aimGame.toggleLanceAiming(true, 'lance')).toBe(true)
  aimGame.shipBodies.delete(t.id)
  aimGame.step(50)
  expect(aimGame.isLanceAiming).toBe(false)
})

it('作弊模式可手动设置泰坦波次、同步产能跃升、补满技能并标记 isCheatRun 随存档保留', () => {
  const game = new TitanDropEngine({ versionId: '2.0', difficultyId: 'easy', rng: () => 0.5 })
  expect(game.isCheatRun).toBe(false)

  // 跳至第 80 艘泰坦（简单版产能 III 级 Lv.4～7）
  expect(game.applyCheatWave(80)).toBe(true)
  expect(game.isCheatRun).toBe(true)
  expect(game.titanCount).toBe(80)
  expect(game.currentTier).toBeGreaterThanOrEqual(4)
  expect(game.currentTier).toBeLessThanOrEqual(7)
  expect(game.bannerText).toContain('产能 III 级')

  // 补满技能与空投泰坦
  expect(game.cheatRefillSkills()).toBe(true)
  expect(game.strikeCharges).toBe(GAME_CONFIG.MAX_STRIKE_CHARGES)
  expect(game.carrierCharges).toBe(GAME_CONFIG.MAX_CARRIER_CHARGES)
  expect(game.lanceCharges).toBe(GAME_CONFIG.MAX_LANCE_CHARGES)
  expect(game.cheatSpawnShip(10, 210, 320)).not.toBeNull()

  // 存档恢复与结算摘要均保留作弊标记
  const saved = game.exportSaveState()
  expect(saved.isCheatRun).toBe(true)
  const restored = new TitanDropEngine({ versionId: '2.0', difficultyId: 'normal' })
  expect(restored.importSaveState(saved)).toBe(true)
  expect(restored.isCheatRun).toBe(true)
  expect(restored.getSummary().isCheatRun).toBe(true)

  // 作弊局分享文案与带参挑战链接均明确标注版本号与【作弊体验模式】
  const cheatSummary = restored.getSummary()
  const cheatUrl = buildChallengeUrl(cheatSummary, 'https://games.example.com/titan/')
  const cheatChallenge = decodeChallenge(new URL(cheatUrl).search)
  expect(cheatChallenge.c).toBe(true)
  expect(cheatChallenge.v).toBe('2.0')
  expect(buildChallengeBannerText(cheatChallenge)).toContain('[v2.0]')
  expect(buildChallengeBannerText(cheatChallenge)).toContain('【作弊体验模式】')
  const cheatText = buildShareText({ ...cheatSummary, shareUrl: cheatUrl })
  expect(cheatText).toContain('[v2.0]')
  expect(cheatText).toContain('【作弊体验模式】')
})

it('玻色力场与收割者支持连续发射（长枪固定单发），收割者连发自动往返横扫', () => {
  // 1. 玻色 2 连发直接击毁满血小旗舰（600 HP = 300 × 2）
  const bosonGame = new TitanDropEngine({ versionId: '2.0' })
  const titanB = bosonGame.spawnShipBody(10, 210, 520)
  titanB.isStatic = true
  const cap = bosonGame.spawnShipBody(8, 210, 320)
  cap.isStatic = true
  bosonGame.lanceCharges = 3
  expect(bosonGame.toggleLanceAiming(true, 'boson')).toBe(true)
  expect(bosonGame.cycleLanceAimBurst()).toBe(2)
  expect(bosonGame.fireDoomsdayWeapon('boson', 'amarr', -Math.PI / 2)).toBe(true)
  expect(bosonGame.lanceCharges).toBe(1)
  for (let i = 0; i < 160; i++) bosonGame.step(35)
  expect(bosonGame.activeLance).toBeNull()
  expect(bosonGame.shipBodies.has(cap.id)).toBe(false)

  // 2. 收割者 2 连发往返横扫击毁满血巡洋舰（140 HP < 90 × 2）
  const reaperGame = new TitanDropEngine({ versionId: '2.0' })
  const titanR = reaperGame.spawnShipBody(10, 210, 520)
  titanR.isStatic = true
  const cruiser = reaperGame.spawnShipBody(5, 210, 300)
  cruiser.isStatic = true
  reaperGame.lanceCharges = 2
  expect(reaperGame.toggleLanceAiming(true, 'reaper')).toBe(true)
  expect(reaperGame.cycleLanceAimBurst()).toBe(2)
  expect(reaperGame.fireDoomsdayWeapon('reaper', 'gallente', -Math.PI / 2)).toBe(true)
  expect(reaperGame.lanceCharges).toBe(0)
  for (let i = 0; i < 160; i++) reaperGame.step(35)
  expect(reaperGame.activeLance).toBeNull()
  expect(reaperGame.shipBodies.has(cruiser.id)).toBe(false)

  // 3. 长枪不支持连发，始终固定消耗 1 发，且动画结束必须推送 lanceActive: false 解锁按钮
  const lanceStates = []
  const lanceGame = new TitanDropEngine({
    versionId: '2.0',
    onStateChange: (snap) => lanceStates.push(snap.lanceActive),
  })
  const titanL = lanceGame.spawnShipBody(10, 210, 520)
  titanL.isStatic = true
  lanceGame.lanceCharges = 3
  expect(lanceGame.toggleLanceAiming(true, 'lance')).toBe(true)
  expect(lanceGame.cycleLanceAimBurst()).toBe(1)
  expect(lanceGame.fireDoomsdayWeapon('lance', 'amarr', -Math.PI / 2, 3)).toBe(true)
  expect(lanceGame.lanceCharges).toBe(2)
  for (let i = 0; i < 80; i++) lanceGame.step(35)
  expect(lanceGame.activeLance).toBeNull()
  expect(lanceStates.at(-1)).toBe(false)
})

it.each(['boson', 'reaper'])('%s 四连发跨波次续盘保留剩余警戒豁免', type => {
  let game = new TitanDropEngine({ versionId: '2.0' })
  game.spawnShipBody(10, 210, 520)
  game.dropCount = 1
  game.lanceCharges = 4
  game.toggleLanceAiming(true, type)
  for (let i = 0; i < 3; i++) game.cycleLanceAimBurst()
  expect(game.fireDoomsdayWeapon(type, 'amarr', -Math.PI / 2)).toBe(true)
  for (const frames of [2, 46]) {
    for (let i = 0; i < frames; i++) game.step(50)
    const restored = new TitanDropEngine()
    expect(restored.importSaveState(JSON.parse(JSON.stringify(game.exportSaveState())))).toBe(true)
    expect(game.lanceGraceMs).toBeGreaterThan(3500)
    expect(restored.lanceGraceMs).toBe(game.lanceGraceMs)
    expect(restored.activeLance.remainingBurst).toBe(game.activeLance.remainingBurst)
    expect(restored.lanceCharges).toBe(0)
    game = restored
  }
  for (let i = 0; i < 150; i++) game.step(50)
  expect(game.activeLance).toBeNull()
  expect(game.lanceGraceMs).toBe(0)
})

it('产能跃升缩放静止舰船后唤醒不会恢复旧惯量', () => {
  const game = new TitanDropEngine({ versionId: '2.0' })
  const body = game.spawnShipBody(5, 210, 400)
  for (let i = 0; i < 120; i++) game.step(50)
  expect(body.inertia).toBe(Infinity)
  const before = body.plugin.restInertia
  game.titanCount = 100
  game._syncBoardShipRadii()
  const scaled = body.inertia
  expect(scaled).toBeGreaterThan(0)
  expect(scaled).toBeLessThan(before)
  game._lastMotionAtMs = game.elapsedMs
  game.step(50)
  expect(body.inertia).toBe(scaled)
  expect(body.plugin.restInertia).toBeUndefined()
})

it('满编战报截帧保留真实船位并跳过烟花、冲击波，不清空实况特效', () => {
  const game = new TitanDropEngine({ versionId: '2.0' })
  game.spawnShipBody(TITAN_TIER, 210, 500)
  game.titanCount = 256
  game.triggerGameOver()
  for (let i = 0; i < 6; i++) game.step(50)
  const particles = game.particles.length
  const waves = game.shockwaves.length
  expect(particles).toBeGreaterThan(0)
  expect(waves).toBeGreaterThan(0)

  const renderer = Object.assign(Object.create(GameRenderer.prototype), {
    ctx: { save: vi.fn(), setTransform: vi.fn(), restore: vi.fn() },
    _dilatedMs: 0, dpr: 1,
    _drawBackdrop: vi.fn(), _drawDangerLine: vi.fn(), _drawShips: vi.fn(), _drawEffects: vi.fn(),
  })
  renderer.render(game, 300, { cleanSnapshot: true })
  expect(renderer._drawShips).toHaveBeenCalledWith(renderer.ctx, game, expect.any(Number), true)
  expect(renderer._drawEffects).not.toHaveBeenCalled()
  expect(game.particles).toHaveLength(particles)
  expect(game.shockwaves).toHaveLength(waves)
  expect(renderer.ctx.restore).toHaveBeenCalledOnce()
})
