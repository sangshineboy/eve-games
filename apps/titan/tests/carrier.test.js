import { describe, expect, it, vi } from 'vitest'
import { TitanDropEngine } from '../src/game/engine.js'
import { aimCarrier, bestBombCenter, cycleBombBurst, cycleSingleBurst, fireCarrier, getStrikeSelection, targets, tickCarrier, toggleStrikeSelection } from '../src/game/carrier.js'

function setup() {
  const game = new TitanDropEngine({ versionId: '2.0' })
  game.dropCount = 1
  game.spawnShipBody(9, 210, 530)
  game.carrierCharges = 2
  return game
}

describe('超级航母武器', () => {
  it.each(['1.0', '2.0'])('v%s 的大航合成奖励和充能上限', versionId => {
    const game = new TitanDropEngine({ versionId })
    for (let i = 0; i < 5; i++) {
      const a = game.spawnShipBody(8, 100, 420)
      const b = game.spawnShipBody(8, 210, 420)
      game._pendingMergePairs.push([a,b])
      game._processPendingMerges()
    }
    expect(game.carrierCharges).toBe(versionId === '2.0' ? 4 : 0)
    expect(aimCarrier(game,'bomb',210,420)).toBe(versionId === '2.0')
  })

  it('投弹分区清场：秒杀巡洋及以下、战巡/战列打残、旗舰免疫，并按 6 枚导弹节奏触发发射回调且续盘保留进度', () => {
    const launched = []
    const game = new TitanDropEngine({
      versionId: '2.0',
      onFighterMissile: (idx) => launched.push(idx),
    })
    game.dropCount = 1
    game.spawnShipBody(9, 210, 530) // 大航（旗舰，免疫）
    game.spawnShipBody(8, 210, 210) // 小旗舰在圈内（旗舰，免疫）
    game.spawnShipBody(7, 250, 200) // 战列舰 Lv.7 (240 HP -> 90 HP)
    game.spawnShipBody(6, 160, 200) // 战列巡洋舰 Lv.6 (180 HP -> 30 HP)
    game.spawnShipBody(5, 210, 285) // 巡洋舰 Lv.5 (140 HP -> 秒杀)
    game.spawnShipBody(4, 210, 140) // 驱逐舰 Lv.4 (100 HP -> 秒杀)
    game.spawnShipBody(1, 20, 200)  // 圈外新手船（不受影响）
    game.carrierCharges = 2
    expect(aimCarrier(game,'bomb',210,200)).toBe(true)
    expect(game.dropCurrentShip()).toBeNull()
    expect(fireCarrier(game)).toBe(true)
    tickCarrier(game,900)
    const resumed = new TitanDropEngine({
      versionId: '2.0',
      onFighterMissile: (idx) => launched.push(idx),
    })
    resumed.dropCount = 1
    expect(resumed.importSaveState(JSON.parse(JSON.stringify(game.exportSaveState())))).toBe(true)
    expect(resumed.carrierAction.impacts).toBe(1)
    tickCarrier(resumed,1200)
    const ships = [...resumed.shipBodies.values()]
    expect(ships.map(b=>b.plugin.shipTier)).toEqual([9,8,7,6,1])
    expect(ships[1].plugin.hp).toBe(600) // 小旗舰满血免疫
    expect(ships[2].plugin.hp).toBe(90)  // 战列舰被打残（240 - 150）
    expect(ships[3].plugin.hp).toBe(30)  // 战巡被打残（180 - 150）
    expect(launched).toEqual([0, 1, 2, 3, 4, 5])
    expect(resumed.score).toBe(0)
    expect(resumed.carrierCharges).toBe(1)
    expect(resumed.carrierCooldown).toBe(0)
    expect(aimCarrier(resumed,'bomb',210,200)).toBe(true)
  })

  it('无大航和泰坦在场时只要有剩余次数仍可召唤铁骑轰炸', () => {
    const game = new TitanDropEngine({ versionId: '2.0' })
    game.dropCount = 1
    game.carrierCharges = 1
    game.spawnShipBody(5, 210, 220)
    expect(aimCarrier(game, 'bomb', 210, 220)).toBe(true)
    expect(fireCarrier(game)).toBe(true)
    expect(game.carrierAction.origin.y).toBeGreaterThan(600)
    tickCarrier(game, 2100)
    expect(game.shipBodies.size).toBe(0)
    expect(game.carrierCharges).toBe(0)
  })

})

it.each(['1.0','2.0'])('v%s 小旗舰合成、续盘与定点击毁边界', versionId => {
  const game = new TitanDropEngine({versionId})
  game.dropCount = 2
  const pair = [100,200].map(x=>game.spawnShipBody(7,x,420))
  game._pendingMergePairs.push(pair)
  game._processPendingMerges()
  if (versionId === '1.0') {
    expect(game.strikeCharges).toBe(0)
    expect(aimCarrier(game,'strike',100,420)).toBe(false)
    return
  }
  expect(game.strikeCharges).toBe(1)
  game.spawnShipBody(7,320,420)
  game.spawnShipBody(0,60,250)
  const resumed = new TitanDropEngine({versionId})
  expect(resumed.importSaveState(game.exportSaveState())).toBe(true)
  const score = resumed.score
  for (const [x,y] of [[20,20],[150,420]]) {
    expect(aimCarrier(resumed,'strike',x,y)).toBe(true)
    expect(fireCarrier(resumed)).toBe(false)
    expect(resumed.strikeCharges).toBe(1)
  }
  expect(aimCarrier(resumed,'strike',320,420)).toBe(true)
  expect(fireCarrier(resumed)).toBe(true)
  expect([...resumed.shipBodies.values()].map(b=>b.plugin.shipTier)).toEqual([8,0])
  expect(resumed.strikeCharges).toBe(0)
  expect(resumed.score).toBe(score)
  expect(aimCarrier(resumed,'strike',60,250)).toBe(false)
})

it.each([
  [8, 3, '小旗舰'],
  [9, 6, '大航'],
  [10, 10, '泰坦'],
])('无畏炸弹：消耗 %i 个定点击毁秒杀 Lv.%i %s，次数不足时拒绝且不扣次数', (tier, cost) => {
  const onKill = vi.fn()
  const game = new TitanDropEngine({ versionId: '2.0', onWeaponKill: onKill })
  game.dropCount = 2
  const target = game.spawnShipBody(tier, 210, 420)

  // 差 1 次时不可发射且不扣次数
  game.strikeCharges = cost - 1
  expect(aimCarrier(game, 'strike', 210, 420)).toBe(true)
  expect(fireCarrier(game)).toBe(false)
  expect(game.strikeCharges).toBe(cost - 1)
  expect(game.shipBodies.has(target.id)).toBe(true)

  // 攒够 3 / 6 / 10 次时发动无畏进场秒杀并扣除对应次数
  game.strikeCharges = cost + 2
  expect(aimCarrier(game, 'strike', 210, 420)).toBe(true)
  expect(fireCarrier(game)).toBe(true)
  expect(game.shipBodies.has(target.id)).toBe(false)
  expect(game.strikeCharges).toBe(2)
  expect(game.bannerText).toContain('无畏进场秒杀')
  expect(onKill).toHaveBeenCalledTimes(1)
})

it('无畏炸弹消耗按旗舰剩余血量百分比动态递减（向上取整，最低 1 次）', () => {
  const game = new TitanDropEngine({ versionId: '2.0' })
  game.dropCount = 2

  const cap = game.spawnShipBody(8, 120, 420) // 600 HP -> 50% (300) => ceil(3 * 0.5) = 2
  cap.plugin.hp = 300
  const sup = game.spawnShipBody(9, 210, 420) // 900 HP -> 50% (450) => ceil(6 * 0.5) = 3
  sup.plugin.hp = 450
  const titan = game.spawnShipBody(10, 310, 420) // 1400 HP -> 50% (700) => ceil(10 * 0.5) = 5
  titan.plugin.hp = 700

  game.strikeCharges = 10
  expect(aimCarrier(game, 'strike', 120, 420)).toBe(true)
  expect(fireCarrier(game)).toBe(true)
  expect(game.strikeCharges).toBe(8) // 10 - 2

  expect(aimCarrier(game, 'strike', 210, 420)).toBe(true)
  expect(fireCarrier(game)).toBe(true)
  expect(game.strikeCharges).toBe(5) // 8 - 3

  expect(aimCarrier(game, 'strike', 310, 420)).toBe(true)
  expect(fireCarrier(game)).toBe(true)
  expect(game.strikeCharges).toBe(0) // 5 - 5

  // 极残血泰坦（1% HP）最低消耗 1 次
  const lowTitan = game.spawnShipBody(10, 210, 420)
  lowTitan.plugin.hp = 14
  game.strikeCharges = 1
  expect(aimCarrier(game, 'strike', 210, 420)).toBe(true)
  expect(fireCarrier(game)).toBe(true)
  expect(game.strikeCharges).toBe(0)
  expect(game.shipBodies.has(lowTitan.id)).toBe(false)
})

it('定点击毁支持连续多选（可取消勾选、校验累计次数、确认后一次性全部击毁）', () => {
  const game = new TitanDropEngine({ versionId: '2.0' })
  game.dropCount = 2
  const s1 = game.spawnShipBody(3, 100, 420)
  const s2 = game.spawnShipBody(5, 200, 420)
  const cap = game.spawnShipBody(8, 300, 420) // 600 HP -> 50% (300) => 2 次
  cap.plugin.hp = 300
  const s3 = game.spawnShipBody(2, 150, 320)

  game.strikeCharges = 4
  expect(aimCarrier(game, 'strike', 100, 420)).toBe(true)

  // 选中 s1(1) + s2(1) + 半血小旗舰(2) = 共 4 次
  expect(toggleStrikeSelection(game, s1)).toMatchObject({ ok: true, action: 'added', totalCost: 1 })
  expect(toggleStrikeSelection(game, s2)).toMatchObject({ ok: true, action: 'added', totalCost: 2 })
  expect(toggleStrikeSelection(game, cap)).toMatchObject({ ok: true, action: 'added', totalCost: 4 })

  // 再选 s3 超出剩余次数（4+1 > 4），应拒绝
  expect(toggleStrikeSelection(game, s3)).toMatchObject({ ok: false, reason: 'insufficient', remaining: 0 })

  // 再次点击 s2 取消勾选，释放 1 次，即可选中 s3
  expect(toggleStrikeSelection(game, s2)).toMatchObject({ ok: true, action: 'removed', totalCost: 3 })
  expect(toggleStrikeSelection(game, s3)).toMatchObject({ ok: true, action: 'added', totalCost: 4 })
  expect(getStrikeSelection(game).bodies.map((b) => b.id)).toEqual([s1.id, cap.id, s3.id])

  // 确认发射：一次性齐射摧毁 s1, cap, s3，保留未选中的 s2
  expect(fireCarrier(game)).toBe(true)
  expect(game.strikeCharges).toBe(0)
  expect(game.shipBodies.has(s1.id)).toBe(false)
  expect(game.shipBodies.has(cap.id)).toBe(false)
  expect(game.shipBodies.has(s3.id)).toBe(false)
  expect(game.shipBodies.has(s2.id)).toBe(true)
})

it.each([[8,1,600],[9,2,450],[10,4,350]])('单体末日击毁 Lv.%i 需要 %i 发，续盘保留伤害', (tier,hits,damage) => {
  let game = new TitanDropEngine({versionId:'2.0'})
  game.dropCount = 5
  game.lanceCharges = hits
  const shooter = game.spawnShipBody(10,100,510)
  shooter.isStatic = true
  const victim = game.spawnShipBody(tier,310,510)
  victim.isStatic = true
  game.spawnShipBody(7,100,230)
  for (const [x,y] of [[20,20],[100,230]]) {
    expect(aimCarrier(game,'single',x,y)).toBe(true)
    expect(fireCarrier(game)).toBe(false)
    expect(game.lanceCharges).toBe(hits)
  }
  for (let left=hits-1;left>=0;left--) {
    expect(aimCarrier(game,'single',310,510)).toBe(true)
    expect(fireCarrier(game)).toBe(true)
    expect(game.lanceCharges).toBe(left)
    for (let i=0;i<19;i++) game.step(50)
    const target = [...game.shipBodies.values()].find(b=>b.plugin.shipTier===tier && b.position.x > 200)
    if (!left) expect(target).toBeUndefined()
    else {
      expect(target.plugin.hp).toBe(damage*left)
      const restored = new TitanDropEngine()
      expect(restored.importSaveState(game.exportSaveState())).toBe(true)
      for (const b of restored.shipBodies.values()) {
        if (b.plugin.shipTier >= 8) b.isStatic = true
      }
      game = restored
    }
  }
  expect(aimCarrier(game,'single',310,510)).toBe(false)
  expect(game.shipBodies.size).toBe(2)
})

it.each(['classic','amarr','caldari','gallente','minmatar'])('单体末日记录 %s 发射位置并及时清理特效', faction => {
  const game = setup()
  const source = game.spawnShipBody(10,100,150)
  const target = game.spawnShipBody(8,310,150)
  game.lanceCharges = 1
  aimCarrier(game,'single',310,150)
  expect(fireCarrier(game,faction)).toBe(true)
  expect(game.singleShots[0]).toMatchObject({style:faction,from:{x:100,y:150},to:{x:310,y:150},originId:source.id})
  expect(game.shipBodies.has(target.id)).toBe(true)
  for (let i=0;i<18;i++) game.step(50)
  expect(game.shipBodies.has(target.id)).toBe(true)
  game.step(50)
  expect(game.shipBodies.has(target.id)).toBe(false)
  expect(game.singleShots).toHaveLength(0)
})

it.each(['single','lance','boson','reaper'])('%s 命中后续盘只在动画结束时击毁一次', kind => {
  const events = []
  const callbacks = {
    onWeaponImpact: () => events.push('impact'),
    onWeaponKill: () => events.push('kill'),
    onWeaponResolved: () => events.push('resolved'),
  }
  const game = new TitanDropEngine(callbacks)
  game.dropCount = 2
  game.spawnShipBody(10,210,515).isStatic = true
  const tier = kind === 'lance' || kind === 'reaper' ? 3 : 8
  const target = game.spawnShipBody(tier,210,260)
  target.isStatic = true
  if (kind === 'boson') target.plugin.hp = 300
  game.lanceCharges = 1
  if (kind === 'single') {
    aimCarrier(game,kind,210,260)
    expect(fireCarrier(game,'caldari')).toBe(true)
  } else {
    expect(game.fireDoomsdayWeapon(kind,'classic',-Math.PI/2)).toBe(true)
  }
  for (let i=0; i<50 && !events.length; i++) game.step(40)
  expect(events).toEqual(['impact'])
  expect(game.shipBodies.has(target.id)).toBe(true)
  const restored = new TitanDropEngine(callbacks)
  expect(restored.importSaveState(JSON.parse(JSON.stringify(game.exportSaveState())))).toBe(true)
  for (let i=0;i<75;i++) restored.step(40)
  expect(events).toEqual(['impact','kill','resolved'])
  expect(restored.shipBodies.size).toBe(1)
  expect(restored.lanceCharges).toBe(0)
})

it('未击毁的大航只响命中音，动画结束后扣血', () => {
  const events = []
  const game = new TitanDropEngine({
    onWeaponImpact: () => events.push('impact'),
    onWeaponKill: () => events.push('kill'),
  })
  game.spawnShipBody(10,100,510)
  const target = game.spawnShipBody(9,310,510)
  game.lanceCharges = 1
  aimCarrier(game,'single',310,510)
  fireCarrier(game,'minmatar')
  for(let i=0;i<18;i++) game.step(50)
  expect(target.plugin.hp).toBe(900)
  game.step(50)
  expect(target.plugin.hp).toBe(450)
  expect(events).toEqual(['impact'])
})

it('多选目标消失后不会误杀原位置的新舰船', () => {
  const game = new TitanDropEngine({ versionId: '2.0' })
  game.strikeCharges = 3
  const ship = game.spawnShipBody(2, 110, 420)
  aimCarrier(game, 'strike', 110, 420)
  toggleStrikeSelection(game, ship)
  game.shipBodies.delete(ship.id)
  const next = game.spawnShipBody(3, 110, 420)
  getStrikeSelection(game)
  aimCarrier(game, 'strike', 110, 420)
  expect(fireCarrier(game)).toBe(false)
  expect(game.shipBodies.has(next.id)).toBe(true)
  expect(game.strikeCharges).toBe(3)
})

it('定点击毁按实际消耗次数进场对应数量无畏舰（经典皮肤混编四大帝国无畏），并在殉爆节点触发爆裂后自动清理', () => {
  const onKill = vi.fn()
  const game = new TitanDropEngine({ versionId: '2.0', onWeaponKill: onKill })
  game.strikeCharges = 12
  const ship = game.spawnShipBody(5, 210, 420)
  aimCarrier(game, 'strike', 210, 420)
  expect(fireCarrier(game, 'classic')).toBe(true)
  expect(game.shipBodies.has(ship.id)).toBe(false)
  expect(game.cynoStrikes).toHaveLength(1)
  expect(game.cynoStrikes[0].dreads).toHaveLength(1)
  expect(game.cynoStrikes[0].detonated).toBe(false)

  // 推进 1060ms 越过 1040ms 殉爆时刻
  for (let i = 0; i < 53; i++) game.step(20)
  expect(game.cynoStrikes[0].detonated).toBe(true)
  expect(onKill).toHaveBeenCalledTimes(1)

  // 继续推进至 1550ms 动画结束自动清理
  for (let i = 0; i < 30; i++) game.step(20)
  expect(game.cynoStrikes).toHaveLength(0)

  // 10 次无畏炸弹秒满血泰坦：经典皮肤进场 10 艘四大帝国混编无畏
  const titan = game.spawnShipBody(10, 210, 420)
  aimCarrier(game, 'strike', 210, 420)
  expect(fireCarrier(game, 'classic')).toBe(true)
  expect(game.shipBodies.has(titan.id)).toBe(false)
  expect(game.cynoStrikes[0].dreads).toHaveLength(10)
  expect(new Set(game.cynoStrikes[0].dreads.map((d) => d.typeId)).size).toBe(4)

  // 四大帝国死对头对应：艾玛↔米玛塔尔，加达里↔盖伦特
  const rivalCases = [
    ['amarr', 19722],
    ['minmatar', 19720],
    ['caldari', 19724],
    ['gallente', 19726],
  ]
  for (const [factionId, expectedTypeId] of rivalCases) {
    game.strikeCharges = 1
    game.cynoStrikes = []
    game.spawnShipBody(3, 210, 420)
    aimCarrier(game, 'strike', 210, 420)
    expect(fireCarrier(game, factionId)).toBe(true)
    expect(game.cynoStrikes[0].dreads[0].typeId).toBe(expectedTypeId)
  }
})

it('主动技能充能受方案 A 上限约束（定点击毁 10 / 铁骑轰炸 4 / 泰坦末日 4），满仓合成提示已满且读档自动截断', () => {
  const game = new TitanDropEngine({ versionId: '2.0' })
  game.strikeCharges = 10
  game.carrierCharges = 4
  game.lanceCharges = 4

  // 合成小旗舰（Lv.8）：定点击毁保持 10 不溢出
  const bsA = game.spawnShipBody(7, 150, 500)
  const bsB = game.spawnShipBody(7, 250, 500)
  game._pendingMergePairs = [[bsA, bsB]]
  game._processPendingMerges()
  expect(game.strikeCharges).toBe(10)
  expect(game.bannerText).toContain('10/10')

  // 合成大航（Lv.9）：铁骑轰炸保持 4 不溢出
  const capA = game.spawnShipBody(8, 150, 420)
  const capB = game.spawnShipBody(8, 250, 420)
  game._pendingMergePairs = [[capA, capB]]
  game._processPendingMerges()
  expect(game.carrierCharges).toBe(4)
  expect(game.bannerText).toContain('4/4')

  // 合成泰坦（Lv.10）：末日武器充能保持 4、引力振荡保持 10 不溢出
  game.shakeCharges = 10
  const supA = game.spawnShipBody(9, 150, 340)
  const supB = game.spawnShipBody(9, 250, 340)
  game._pendingMergePairs = [[supA, supB]]
  game._processPendingMerges()
  expect(game.lanceCharges).toBe(4)
  expect(game.shakeCharges).toBe(10)
  expect(game.bannerText).toContain('4/4')
  expect(game.bannerText).toContain('10/10')

  // 读档遇到旧存档超额充能时自动截断至上限
  game.dropCount = 1
  const saved = game.exportSaveState()
  saved.strikeCharges = 28
  saved.carrierCharges = 9
  saved.lanceCharges = 12
  saved.shakeCharges = 25
  const restored = new TitanDropEngine({ versionId: '2.0' })
  expect(restored.importSaveState(saved)).toBe(true)
  expect(restored.strikeCharges).toBe(10)
  expect(restored.carrierCharges).toBe(4)
  expect(restored.lanceCharges).toBe(4)
  expect(restored.shakeCharges).toBe(10)
})

it('单体末日支持对同一旗舰连续点选叠加连射，一次齐发 4 发直接秒杀满血泰坦', () => {
  const game = new TitanDropEngine({ versionId: '2.0' })
  game.spawnShipBody(10, 100, 520)
  const targetTitan = game.spawnShipBody(10, 310, 520)
  game.lanceCharges = 4

  expect(aimCarrier(game, 'single', 310, 520)).toBe(true)
  expect(cycleSingleBurst(game, targetTitan).burstCount).toBe(1)
  expect(cycleSingleBurst(game, targetTitan).burstCount).toBe(2)
  expect(cycleSingleBurst(game, targetTitan).burstCount).toBe(3)
  expect(cycleSingleBurst(game, targetTitan).burstCount).toBe(4)

  expect(fireCarrier(game, 'amarr')).toBe(true)
  expect(game.lanceCharges).toBe(0)
  expect(game.singleShots).toHaveLength(4)

  // 推进足够时间让 4 发错峰单体末日全部命中结算
  for (let i = 0; i < 45; i++) game.step(50)
  expect(game.singleShots).toHaveLength(0)
  expect(game.shipBodies.has(targetTitan.id)).toBe(false)
})

it('场上仅有 1 艘泰坦时禁止对自己发射单体末日且不扣充能', () => {
  const game = new TitanDropEngine({ versionId: '2.0' })
  const onlyTitan = game.spawnShipBody(10, 210, 520)
  game.lanceCharges = 2
  expect(aimCarrier(game, 'single', onlyTitan.position.x, onlyTitan.position.y)).toBe(true)
  expect(fireCarrier(game, 'amarr')).toBe(false)
  expect(game.lanceCharges).toBe(2)
  expect(game.singleShots).toHaveLength(0)
  expect(game.shipBodies.has(onlyTitan.id)).toBe(true)
})

it('铁骑轰炸取消冷却并支持连续多波投弹（2 连投共 300 伤直接击毁满血战列舰）', () => {
  const game = setup()
  game.carrierCharges = 3
  const bs = game.spawnShipBody(7, 210, 350)
  bs.isStatic = true

  expect(aimCarrier(game, 'bomb', 210, 350)).toBe(true)
  expect(cycleBombBurst(game)).toBe(2)
  expect(fireCarrier(game)).toBe(true)
  expect(game.carrierCooldown).toBe(0)
  expect(game.carrierCharges).toBe(1)

  // 推进 4.2 秒覆盖两波轰炸（每波 2 秒），满血战列舰（240 HP）吃两波 300 伤直接击毁
  for (let i = 0; i < 84; i++) game.step(50)
  expect(game.carrierAction).toBeNull()
  expect(game.shipBodies.has(bs.id)).toBe(false)
  // 无冷却，剩余 1 次充能可立刻再次瞄准投弹
  expect(aimCarrier(game, 'bomb', 210, 350)).toBe(true)
})

it.each([100, 1000])('单体四连发经过 %i ms 续盘只结算剩余弹药', elapsed => {
  const game = new TitanDropEngine({ versionId: '2.0' })
  game.dropCount = 2
  game.lanceCharges = 4
  game.spawnShipBody(10, 100, 520)
  const target = game.spawnShipBody(10, 310, 520)
  aimCarrier(game, 'single', 310, 520)
  for (let i = 0; i < 4; i++) cycleSingleBurst(game, target)
  expect(fireCarrier(game, 'amarr')).toBe(true)
  for (let i = 0; i < elapsed; i += 50) game.step(50)
  const saved = JSON.parse(JSON.stringify(game.exportSaveState()))
  const restored = new TitanDropEngine()
  expect(restored.importSaveState(saved)).toBe(true)
  expect(restored.singleShots.map(s => s.age)).toEqual(game.singleShots.map(s => s.age))
  expect(restored.singleShots.length).toBe(elapsed === 100 ? 4 : 3)
  expect(restored.lanceCharges).toBe(0)
  const victim = restored.shipBodies.get(restored.singleShots[0].targetId)
  expect(victim.plugin.hp).toBe(elapsed === 100 ? 1400 : 1050)
  for (let t = elapsed; t < 1500; t += 50) restored.step(50)
  expect(victim.plugin.hp).toBe(350)
  for (let i = 0; i < 3; i++) restored.step(50)
  expect(restored.shipBodies.has(victim.id)).toBe(false)
  expect(restored.singleShots).toHaveLength(0)

  const legacy = new TitanDropEngine()
  expect(legacy.importSaveState({ ...saved, singleShot: saved.singleShots[0], singleShots: undefined })).toBe(true)
  expect(legacy.singleShots).toHaveLength(1)
})

it('黑洞中进入瞄准再取消和续盘均不会提前释放振荡器，结束后通知按钮恢复', () => {
  const game = new TitanDropEngine({ versionId: '2.0' })
  game.spawnShipBody(3, 210, 510)
  game.dropCount = 1
  game.carrierCharges = 1
  expect(game.triggerShake()).toBe(true)
  expect(aimCarrier(game, 'bomb', 210, 510)).toBe(true)
  game.step(50)
  expect(game.blackHole.hidden).toBe(true)
  game.carrierAim = null
  game.step(50)
  // 取消瞄准后自动恢复黑洞视觉动画，且仍禁止提前重复发动
  expect(game.blackHole.hidden).toBe(false)
  expect(game.triggerShake()).toBe(false)
  const onStateChange = vi.fn()
  const restored = new TitanDropEngine({ onStateChange })
  expect(restored.importSaveState(game.exportSaveState())).toBe(true)
  expect(restored.blackHole.hidden).toBe(true)
  for (const current of [game, restored]) {
    for (let i = 0; i < 63; i++) current.step(50)
    expect(current.triggerShake()).toBe(false)
    current.step(50)
    expect(current.getSnapshot()).toMatchObject({ shakeActive: false, shakeReady: true })
  }
  expect(onStateChange).toHaveBeenLastCalledWith(expect.objectContaining({ shakeActive: false, shakeReady: true }))
  expect(restored.triggerShake()).toBe(true)
})

it('铁骑轰炸自动吸附常规船密集区、空圈拒绝发射不扣充能，且续盘钳制 remainingBurst 上限', () => {
  const game = setup()
  game.carrierCharges = 3
  const subA = game.spawnShipBody(3, 300, 520)
  const subB = game.spawnShipBody(4, 320, 510)
  subA.isStatic = subB.isStatic = true

  // 自动吸附到常规船密集区
  const center = bestBombCenter(game)
  expect(Math.hypot(center.x - 300, center.y - 520)).toBeLessThan(30)

  // 瞄准空旷区域（无常规船）拒绝发射且不扣充能
  expect(aimCarrier(game, 'bomb', 60, 150)).toBe(true)
  expect(fireCarrier(game)).toBe(false)
  expect(game.carrierCharges).toBe(3)

  // 篡改存档 remainingBurst=99 续盘后被安全钳制到上限 3
  expect(aimCarrier(game, 'bomb', center.x, center.y)).toBe(true)
  expect(fireCarrier(game)).toBe(true)
  const saved = game.exportSaveState()
  saved.carrierAction.remainingBurst = 99
  const restored = new TitanDropEngine()
  expect(restored.importSaveState(saved)).toBe(true)
  expect(restored.carrierAction.remainingBurst).toBe(3)
})
