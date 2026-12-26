import { describe, expect, it, vi } from 'vitest'
import { TitanDropEngine } from '../src/game/engine.js'
import { aimCarrier, fireCarrier, targets, tickCarrier } from '../src/game/carrier.js'

function setup() {
  const game = new TitanDropEngine({ versionId: '2.1' })
  game.dropCount = 1
  game.spawnShipBody(9, 210, 530)
  game.carrierCharges = 2
  return game
}

describe('超级航母武器', () => {
  it.each(['1.0', '2.1'])('v%s 的大航合成奖励和充能上限', versionId => {
    const game = new TitanDropEngine({ versionId })
    for (let i = 0; i < 5; i++) {
      const a = game.spawnShipBody(8, 100, 420)
      const b = game.spawnShipBody(8, 210, 420)
      game._pendingMergePairs.push([a,b])
      game._processPendingMerges()
    }
    expect(game.carrierCharges).toBe(versionId === '2.1' ? 4 : 0)
    expect(aimCarrier(game,'bomb',210,420)).toBe(versionId === '2.1')
  })

  it('投弹分区清场：秒杀巡洋及以下、战巡/战列打残、旗舰免疫，并按 6 枚导弹节奏触发发射回调且续盘保留进度', () => {
    const launched = []
    const game = new TitanDropEngine({
      versionId: '2.1',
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
      versionId: '2.1',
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
    expect(aimCarrier(resumed,'bomb',210,200)).toBe(false)
    tickCarrier(resumed,2900)
    expect(aimCarrier(resumed,'bomb',210,200)).toBe(true)
  })

  it('无大航和泰坦在场时只要有剩余次数仍可召唤铁骑轰炸', () => {
    const game = new TitanDropEngine({ versionId: '2.1' })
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

it.each(['1.0','2.1'])('v%s 小旗舰合成、续盘与定点击毁边界', versionId => {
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
  [8, 5, '小旗舰'],
  [9, 10, '大航'],
  [10, 20, '泰坦'],
])('无畏炸弹：消耗 %i 个定点击毁秒杀 Lv.%i %s，次数不足时拒绝且不扣次数', (tier, cost) => {
  const onKill = vi.fn()
  const game = new TitanDropEngine({ versionId: '2.1', onWeaponKill: onKill })
  game.dropCount = 2
  const target = game.spawnShipBody(tier, 210, 420)

  // 差 1 次时不可发射且不扣次数
  game.strikeCharges = cost - 1
  expect(aimCarrier(game, 'strike', 210, 420)).toBe(true)
  expect(fireCarrier(game)).toBe(false)
  expect(game.strikeCharges).toBe(cost - 1)
  expect(game.shipBodies.has(target.id)).toBe(true)

  // 攒够 5 / 10 / 20 次时发动无畏炸弹直接秒杀并扣除对应次数
  game.strikeCharges = cost + 2
  expect(aimCarrier(game, 'strike', 210, 420)).toBe(true)
  expect(fireCarrier(game)).toBe(true)
  expect(game.shipBodies.has(target.id)).toBe(false)
  expect(game.strikeCharges).toBe(2)
  expect(game.bannerText).toContain('无畏炸弹')
  expect(onKill).toHaveBeenCalledTimes(1)
})

it.each([[8,1,600],[9,2,450],[10,4,350]])('单体末日击毁 Lv.%i 需要 %i 发，续盘保留伤害', (tier,hits,damage) => {
  let game = new TitanDropEngine({versionId:'2.1'})
  game.dropCount = 5
  game.lanceCharges = hits
  if (tier !== 10) game.spawnShipBody(10,100,510)
  game.spawnShipBody(tier,310,510)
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
    const target = [...game.shipBodies.values()].find(b=>b.plugin.shipTier===tier)
    if (!left) expect(target).toBeUndefined()
    else {
      expect(target.plugin.hp).toBe(damage*left)
      const restored = new TitanDropEngine()
      expect(restored.importSaveState(game.exportSaveState())).toBe(true)
      game = restored
    }
  }
  expect(aimCarrier(game,'single',310,510)).toBe(false)
  expect(game.shipBodies.size).toBe(tier===10 ? 1 : 2)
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
