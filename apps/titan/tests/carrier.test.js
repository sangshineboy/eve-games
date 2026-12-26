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
  it.each(['1.0', '2.0', '2.1'])('v%s 的大航合成奖励和充能上限', versionId => {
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
