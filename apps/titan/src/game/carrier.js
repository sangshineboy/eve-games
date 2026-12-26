import Matter from 'matter-js'
import { GAME_CONFIG } from '../config/ships.js'

export const weapons = {
  bomb: { name:'铁骑轰炸', color:'#ffcf58', radius:120, duration:2000, hint:'清除小船' },
}

export function carrierOrigin(game) {
  let titan
  for (const body of game.shipBodies.values()) {
    if (body.plugin.shipTier === 9) return body
    if (body.plugin.shipTier === 10) titan = body
  }
  return titan
}

export function aimCarrier(game, kind, x, y) {
  if (!game.carrierEnabled || !Object.hasOwn(weapons,kind) || !game.carrierCharges ||
      game.isGameOver || game.carrierCooldown || game.carrierAction || game.isLanceAiming ||
      game.activeLance || !carrierOrigin(game) || !Number.isFinite(x+y)) return false
  game.carrierAim = {kind, x: Math.max(0, Math.min(GAME_CONFIG.WORLD_WIDTH,x)),
    y: Math.max(0, Math.min(GAME_CONFIG.WORLD_HEIGHT,y))}
  return true
}

export function fireCarrier(game) {
  const aim = game.carrierAim
  if (!aim || !aimCarrier(game,aim.kind,aim.x,aim.y)) return false
  game.carrierAction = {...aim, origin:{...carrierOrigin(game).position}, elapsed:0, impacts:0}
  game.carrierAim = null
  game.carrierCooldown = 5000
  game.carrierCharges--
  game._emitStateChange()
  return true
}

// 同一套范围规则用于瞄准预览和物理结算。
export function targets(game, action) {
  const {kind,x,y} = action
  const bodies = [...game.shipBodies.values()].filter(b =>
    b.plugin.shipTier < 5 &&
    Math.hypot(b.position.x-x,b.position.y-y) <= weapons[kind].radius)
  return bodies
}

export const impactTime = i => 800 + i*145
export function impactPoint(a,i) {
  const angle = i%3 * Math.PI*2/3 + (i>=3 ? Math.PI/3 : 0)
  return {x:a.x+60*Math.cos(angle), y:a.y+60*Math.sin(angle)}
}

export function tickCarrier(game,dt) {
  game.carrierCooldown = Math.max(0,game.carrierCooldown-dt)
  if (game.carrierAim && !carrierOrigin(game)) game.carrierAim = null
  const a = game.carrierAction
  if (!a) return
  a.elapsed += dt
  if (a.kind === 'bomb') {
    while (a.impacts < 6 && a.elapsed >= impactTime(a.impacts)) {
      const point = impactPoint(a,a.impacts++)
      game.shakeIntensity = 3
      game._spawnFireworkBurst(point.x,point.y,12,['#ff872b','#ffe388','#fff'])
      // 六个扇区各结算一次，避免重叠爆炸重复扣血。
      for (const body of targets(game,a)) {
        const angle = Math.atan2(body.position.y-a.y,body.position.x-a.x)
        const sector = (Math.round(angle*3/Math.PI)+6)%6
        if (a.impacts < 6 && sector !== [0,2,4,1,3,5][a.impacts-1]) continue
        if (body.plugin.shipTier === 4) {
          if (a.damaged?.has(body)) continue
          a.damaged ??= new Set()
          a.damaged.add(body)
          body.plugin.lastHitAtMs = game.elapsedMs
          body.plugin.hp -= 50
          if (body.plugin.hp > 0) continue
        }
        Matter.World.remove(game.matterEngine.world,body)
        game.shipBodies.delete(body.id)
      }
    }
  }
  if (a.elapsed >= weapons[a.kind].duration) {
    game.carrierAction = null
    game._emitStateChange()
  }
}
