import { describe, expect, it } from 'vitest'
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
    for (let i = 0; i < 4; i++) {
      const a = game.spawnShipBody(8, 100, 420)
      const b = game.spawnShipBody(8, 210, 420)
      game._pendingMergePairs.push([a,b])
      game._processPendingMerges()
    }
    expect(game.carrierCharges).toBe(versionId === '2.1' ? 3 : 0)
    expect(aimCarrier(game,'bomb',210,420)).toBe(versionId === '2.1')
  })

  it('投弹分区清场、驱逐舰只扣一次血，续盘保留攻击进度和冷却', () => {
    const game = setup()
    game.spawnShipBody(4, 250, 200)
    game.spawnShipBody(3, 160, 200)
    game.spawnShipBody(5, 210, 285)
    game.spawnShipBody(1, 20, 200)
    expect(aimCarrier(game,'bomb',210,200)).toBe(true)
    expect(game.dropCurrentShip()).toBeNull()
    expect(fireCarrier(game)).toBe(true)
    tickCarrier(game,900)
    const resumed = setup()
    expect(resumed.importSaveState(JSON.parse(JSON.stringify(game.exportSaveState())))).toBe(true)
    expect(resumed.carrierAction.impacts).toBe(1)
    tickCarrier(resumed,1200)
    const ships = [...resumed.shipBodies.values()]
    expect(ships.map(b=>b.plugin.shipTier)).toEqual([9,4,5,1])
    expect(ships[1].plugin.hp).toBe(50)
    expect(resumed.score).toBe(0)
    expect(resumed.carrierCharges).toBe(1)
    expect(aimCarrier(resumed,'bomb',210,200)).toBe(false)
    tickCarrier(resumed,2900)
    expect(aimCarrier(resumed,'bomb',210,200)).toBe(true)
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
