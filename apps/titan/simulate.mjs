// 无头模拟：用真实引擎跑多局，统计不同玩家策略下的泰坦数
// 在 apps/titan 运行 node simulate.mjs n=30 cfg=normal:greedy:1.0,normal:greedy:2.0
import { GAME_VERSIONS } from './src/config/versions.js'
import { TitanDropEngine } from './src/game/engine.js'
import { GAME_CONFIG, getShipConfig } from './src/config/ships.js'
import { aimCarrier, fireCarrier, targets } from './src/game/carrier.js'

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// 贪心落点：遍历候选 X，预测首个接触的船，同级加分、相邻级小加分、落点越高越扣分
function greedyX(eng) {
  const tier = eng.currentTier
  const r = getShipConfig(tier).radius
  const W = GAME_CONFIG.WORLD_WIDTH
  let best = W / 2, bestScore = -Infinity
  for (let i = 0; i <= 40; i++) {
    const x = eng.clampXForTier(r + 4 + ((W - 2 * r - 8) * i) / 40, tier)
    let landingY = GAME_CONFIG.WORLD_HEIGHT - r, hit = null
    for (const b of eng.shipBodies.values()) {
      const oR = b.circleRadius
      const dx = Math.abs(b.position.x - x), s = r + oR
      if (dx < s) {
        const hy = b.position.y - Math.sqrt(s * s - dx * dx)
        if (hy < landingY) { landingY = hy; hit = b }
      }
    }
    let sc = landingY * 0.6
    if (hit) {
      const t = hit.plugin.shipTier
      if (t === tier) sc += 400
      else if (t === tier + 1) sc += 60
      else if (t < tier) sc -= 80 * (tier - t)
    } else sc += 50
    // 大船偏好边角
    sc += (tier >= 5 ? Math.abs(x - W / 2) * 0.2 : 0)
    if (sc > bestScore) { bestScore = sc; best = x }
  }
  return best
}

function play({ diff, version = '2.0', strategy, seed, maxMinutes = 25, useTools = true }) {
  const rng = mulberry32(seed)
  const eng = new TitanDropEngine({ rng: mulberry32(seed * 7 + 1), difficultyId: diff, versionId: version })
  const dt = 1000 / 60
  let nextActionAt = 500
  const titanTimes = []
  let lastTitans = 0
  let bomb=0, shakesUsed = 0, dds = 0, peakShips = 0, minTidi = 100, tidiLowMs = 0, breachMs = 0
  const maxMs = maxMinutes * 60000
  let t = 0
  while (!eng.isGameOver && t < maxMs) {
    t += dt
    eng.step(dt)
    peakShips = Math.max(peakShips, eng.shipBodies.size)
    minTidi = Math.min(minTidi, eng.tidiPercent)
    if (eng.tidiPercent <= 40) tidiLowMs += dt
    if (eng.dangerStatus === 'breach') breachMs += dt
    if (eng.titanCount > lastTitans) { titanTimes.push(Math.round(t / 1000)); lastTitans = eng.titanCount }

    if (useTools) {
      // 大航优先配对，否则在警戒时选择最高船附近清场或聚拢。
      if(eng.carrierCharges && !eng.carrierCooldown && !eng.activeLance){
        const ships=[...eng.shipBodies.values()]
        const caps=ships.filter(b=>b.plugin.shipTier===9)
        let kind,pt
        if(caps.length>=2 && Math.abs(caps[0].position.x-caps[1].position.x)<=260){
          pt={x:(caps[0].position.x+caps[1].position.x)/2,y:(caps[0].position.y+caps[1].position.y)/2}
          if(targets(eng,{kind:'paint',...pt}).some(t=>t.body.plugin.shipTier===9))kind='paint'
        }
        if(!kind && eng.dangerStatus!=='safe'){
          pt=ships.reduce((a,b)=>a.position.y<b.position.y?a:b).position
          kind=targets(eng,{kind:'bomb',...pt}).length>=3?'bomb':'pull'
        }
        if(kind && aimCarrier(eng,kind,pt.x,pt.y) && fireCarrier(eng)){
          if(kind==='paint')paint++;else if(kind==='bomb')bomb++;else pull++
        }
      }
      if (eng.dangerStatus !== 'safe' && eng.shakeCharges > 0 && eng.shakeCooldownMs <= 0) {
        if (eng.triggerShake()) shakesUsed++
      }
      // 有末日充能就打：乱点玩家随机角度长枪，聪明玩家对着下方扫收割者
      if (eng.lanceCharges > 0 && !eng.activeLance && (strategy !== 'greedy' || eng.dangerStatus !== 'safe' || eng.shipBodies.size > 18)) {
        const types = ['lance', 'boson', 'reaper']
        const w = strategy === 'greedy' ? 'reaper' : types[Math.floor(rng() * 3)]
        const ang = strategy === 'greedy' ? Math.PI / 2 * (rng() < 0.5 ? 0.7 : 1.3) : rng() * Math.PI * 2
        if (eng.fireDoomsdayWeapon(w, 'classic', ang)) dds++
      }
    }

    if (t >= nextActionAt && eng.cooldownRemainingMs <= 0 && !eng.activeLance) {
      let x
      if (strategy === 'greedy') x = greedyX(eng)
      else if (strategy === 'center') x = GAME_CONFIG.WORLD_WIDTH / 2 + (rng() - 0.5) * 40
      else x = rng() * GAME_CONFIG.WORLD_WIDTH
      eng.dropCurrentShip(x)
      const iv = strategy === 'spam' ? 250 : strategy === 'greedy' ? 550 + rng() * 300 : 350 + rng() * 650
      nextActionAt = t + iv
    }
  }
  return {
    bomb,titans: eng.titanCount, doomsdayClash: eng.doomsdayCount, drops: eng.dropCount, sec: Math.round(t / 1000),
    over: eng.isGameOver, maxTier: eng.maxTier, shakesUsed, dds, peakShips, minTidi,
    tidiLowSec: Math.round(tidiLowMs / 1000), titanTimes, score: eng.score,
  }
}

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')))
const N = Number(args.n || 12)
const configs = (args.cfg || 'normal:greedy:1.0,normal:greedy:2.1').split(',')
for (const c of configs) {
  const [diff, strategy, version = '2.0', tools = '1'] = c.split(':')
  if (!GAME_VERSIONS.some(v => v.id === version)) throw new Error('不支持的游戏版本 ' + version)
  const res = []
  const t0 = Date.now()
  for (let i = 0; i < N; i++) res.push(play({ diff, strategy, version, seed: 1000 + i, useTools: tools === '1', maxMinutes: Number(args.min || 25) }))
  const avg = (k) => (res.reduce((s, r) => s + r[k], 0) / res.length).toFixed(2)
  console.log('轰炸总次数', res.reduce((n,r)=>n+r.bomb,0))
  const dist = {}
  res.forEach((r) => (dist[r.titans] = (dist[r.titans] || 0) + 1))
  const tierDist = {}
  res.forEach((r) => (tierDist[r.maxTier] = (tierDist[r.maxTier] || 0) + 1))
  console.log(`\n=== ${diff} / ${strategy} / v${version} / tools=${tools}  (N=${N}, ${((Date.now() - t0) / 1000).toFixed(0)}s)`)
  console.log(`泰坦 avg=${avg('titans')} 分布=${JSON.stringify(dist)}  最高等级分布=${JSON.stringify(tierDist)}`)
  console.log(`时长avg=${avg('sec')}s 投放avg=${avg('drops')} 超时未死=${res.filter((r) => !r.over).length} 峰值船数avg=${avg('peakShips')} 界面TiDi(<=40%)秒avg=${avg('tidiLowSec')} 振荡器avg=${avg('shakesUsed')} 末日avg=${avg('dds')}`)
  console.log('首泰坦时间(s):', res.map((r) => r.titanTimes[0] ?? '-').join(' '))
  console.log('每局:', res.map((r) => `${r.titans}T/${r.sec}s`).join(' '))
}
