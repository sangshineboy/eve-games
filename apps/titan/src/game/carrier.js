import Matter from 'matter-js'
import { GAME_CONFIG, CAPITAL_MIN_TIER } from '../config/ships.js'
import { CYNO_STRIKE_DURATION_MS, computeDreadPositions } from './cyno-dread.js'

export const BOMB_DAMAGE = 150

export const weapons = {
  single: { name:'单体末日', color:'#ff819e', hint:'请瞄准旗舰及以上的舰船' },
  strike: { name:'无畏炸弹', color:'#67e8f9', hint:'请点选目标召唤无畏进场秒杀（常规船1次 / 满血小旗舰3/大航6/泰坦10次）' },
  bomb: { name:'铁骑轰炸', color:'#ffcf58', radius:120, duration:2000, hint:'轰炸区内没有可击毁的常规舰船（旗舰免疫）' },
}

/** 定点击毁单次消耗：常规船 1 次；无畏炸弹秒杀旗舰按满血 3/6/10 次 × 当前血量百分比向上取整（最低 1 次） */
export function strikeCost(body) {
  const tier = body?.plugin?.shipTier ?? 0
  const baseCost = tier >= 10 ? 10 : tier === 9 ? 6 : tier === 8 ? 3 : 1
  if (baseCost === 1) return 1
  const maxHp = body?.plugin?.maxHp || 0
  const hp = typeof body?.plugin?.hp === 'number' ? body.plugin.hp : maxHp
  if (maxHp <= 0) return baseCost
  const hpRatio = Math.max(0, Math.min(1, hp / maxHp))
  return Math.max(1, Math.ceil(baseCost * hpRatio))
}

export function carrierOrigin(game) {
  let titan
  for (const body of game.shipBodies.values()) {
    if (body.plugin.shipTier === 9) return body
    if (body.plugin.shipTier === 10) titan = body
  }
  return titan
}

// 每升一级，满血旗舰承受单体末日所需的发数翻倍。
export function singleDamage(body) {
  return body.plugin.maxHp / 2 ** (body.plugin.shipTier - CAPITAL_MIN_TIER)
}

export function strikeTarget(game, point) {
  for (const body of game.shipBodies.values()) {
    if (point.kind === 'single') {
      if (body.plugin.shipTier < CAPITAL_MIN_TIER) continue
      // 泰坦不能对自己发射单体末日：必须存在另一艘泰坦作为发射源
      if (!game.findLanceOriginTitan(body)) continue
    }
    const { x, y } = body.position
    if (Math.hypot(point.x - x, point.y - y) <= body.circleRadius) return body
  }
}

/** 自动寻找场上常规舰船最密集的铁骑轰炸落点（避免默认圈悬空打空气） */
export function bestBombCenter(game) {
  const subcaps = [...game.shipBodies.values()].filter((b) => (b.plugin.shipTier ?? 0) < CAPITAL_MIN_TIER)
  if (!subcaps.length) {
    return { x: GAME_CONFIG.WORLD_WIDTH / 2, y: GAME_CONFIG.WORLD_HEIGHT - 100 }
  }
  const r = weapons.bomb.radius
  let best = subcaps[0].position
  let bestCount = -1
  for (const cand of subcaps) {
    let cnt = 0
    for (const other of subcaps) {
      if (Math.hypot(other.position.x - cand.position.x, other.position.y - cand.position.y) <= r) {
        cnt += 1
      }
    }
    if (cnt > bestCount || (cnt === bestCount && cand.position.y > best.y)) {
      bestCount = cnt
      best = cand.position
    }
  }
  return {
    x: Math.max(0, Math.min(GAME_CONFIG.WORLD_WIDTH, best.x)),
    y: Math.max(0, Math.min(GAME_CONFIG.WORLD_HEIGHT, best.y)),
  }
}

export function aimCarrier(game, kind, x, y) {
  if (game.singleShots.length || !game.carrierEnabled || !Object.hasOwn(weapons,kind) || game.isGameOver ||
      game.carrierAction || game.isLanceAiming || game.activeLance || !Number.isFinite(x+y)) return false
  if (kind === 'single') {
    if (!game.lanceCharges || !game.findLanceOriginTitan()) return false
    const prevTargetId = game.carrierAim?.kind === 'single' ? game.carrierAim.targetId ?? null : null
    const prevBurstCount = game.carrierAim?.kind === 'single' ? game.carrierAim.burstCount ?? 1 : 1
    game.carrierAim = { kind, x, y, targetId: prevTargetId, burstCount: prevBurstCount }
    return true
  }
  if (kind === 'strike') {
    if (!game.strikeCharges) return false
    const prevIds = game.carrierAim?.kind === 'strike' && Array.isArray(game.carrierAim.selectedIds)
      ? game.carrierAim.selectedIds
      : []
    const multi = game.carrierAim?.kind === 'strike' && game.carrierAim.multi
    game.carrierAim = { kind, x, y, selectedIds: prevIds, multi }
    return true
  }
  if (!game.carrierCharges) return false
  const prevBurst = game.carrierAim?.kind === 'bomb' ? game.carrierAim.burstCount ?? 1 : 1
  game.carrierAim = {
    kind,
    x: Math.max(0, Math.min(GAME_CONFIG.WORLD_WIDTH, x)),
    y: Math.max(0, Math.min(GAME_CONFIG.WORLD_HEIGHT, y)),
    burstCount: Math.max(1, Math.min(game.carrierCharges, prevBurst)),
  }
  return true
}

/** 切换铁骑轰炸连投波次（1..剩余充能循环） */
export function cycleBombBurst(game) {
  const aim = game.carrierAim
  if (!aim || aim.kind !== 'bomb') return 1
  const maxBurst = Math.max(1, game.carrierCharges || 1)
  aim.burstCount = (aim.burstCount || 1) >= maxBurst ? 1 : (aim.burstCount || 1) + 1
  return aim.burstCount
}

/** 获取当前多选定点击毁已选中的有效舰船列表与总消耗次数 */
export function getStrikeSelection(game) {
  const aim = game.carrierAim
  if (!aim || aim.kind !== 'strike' || !Array.isArray(aim.selectedIds)) {
    return { bodies: [], totalCost: 0 }
  }
  const bodies = []
  const validIds = []
  let totalCost = 0
  for (const id of aim.selectedIds) {
    const body = game.shipBodies.get(id)
    if (!body) continue
    validIds.push(id)
    bodies.push(body)
    totalCost += strikeCost(body)
  }
  aim.selectedIds = validIds
  return { bodies, totalCost }
}

/** 切换多选定点击毁目标（点击已选中目标则取消选中；未选中则校验剩余次数后加入列表） */
export function toggleStrikeSelection(game, body) {
  const aim = game.carrierAim
  if (!aim || aim.kind !== 'strike' || !body || !game.shipBodies.has(body.id)) {
    return { ok: false, reason: 'invalid', bodies: [], totalCost: 0 }
  }
  const { bodies, totalCost } = getStrikeSelection(game)
  aim.multi = true
  const existingIdx = aim.selectedIds.indexOf(body.id)
  if (existingIdx >= 0) {
    aim.selectedIds.splice(existingIdx, 1)
    const next = getStrikeSelection(game)
    return { ok: true, action: 'removed', cost: strikeCost(body), ...next }
  }
  const cost = strikeCost(body)
  if (totalCost + cost > game.strikeCharges) {
    return {
      ok: false,
      reason: 'insufficient',
      cost,
      remaining: Math.max(0, game.strikeCharges - totalCost),
      bodies,
      totalCost,
    }
  }
  aim.selectedIds.push(body.id)
  const next = getStrikeSelection(game)
  return { ok: true, action: 'added', cost, ...next }
}

/** 计算单艘旗舰当前最多可连续锁定发射的单体末日发数（不超过剩余充能与击杀所需发数） */
export function maxSingleBurst(game, body) {
  if (!body || body.plugin.shipTier < CAPITAL_MIN_TIER) return 1
  const needed = Math.max(1, Math.ceil((body.plugin.hp || body.plugin.maxHp || 1) / singleDamage(body)))
  return Math.max(1, Math.min(game.lanceCharges || 1, needed))
}

/** 连续点选同一艘旗舰时叠加单体末日连射发数（1 -> 2 -> ... -> 上限 -> 1）；切换目标时重置为 1 发 */
export function cycleSingleBurst(game, body) {
  const aim = game.carrierAim
  if (!aim || aim.kind !== 'single' || !body || !game.shipBodies.has(body.id)) {
    return { burstCount: 1, maxBurst: 1, needed: 1 }
  }
  const needed = Math.max(1, Math.ceil((body.plugin.hp || body.plugin.maxHp || 1) / singleDamage(body)))
  const maxBurst = maxSingleBurst(game, body)
  if (aim.targetId === body.id) {
    aim.burstCount = aim.burstCount >= maxBurst ? 1 : (aim.burstCount || 1) + 1
  } else {
    aim.targetId = body.id
    aim.burstCount = 1
  }
  return { burstCount: aim.burstCount, maxBurst, needed }
}

export function fireCarrier(game, factionId = 'classic') {
  const aim = game.carrierAim
  if (!aim || !aimCarrier(game,aim.kind,aim.x,aim.y)) return false
  if (aim.kind === 'single') {
    const body =
      (aim.targetId != null ? game.shipBodies.get(aim.targetId) : null) || strikeTarget(game, aim)
    if (!body || body.plugin.shipTier < CAPITAL_MIN_TIER) return false
    const source = game.findLanceOriginTitan(body)
    if (!source) return false
    const maxBurst = maxSingleBurst(game, body)
    const shots = Math.max(1, Math.min(maxBurst, Math.floor(Number(aim.burstCount) || 1)))
    for (let i = 0; i < shots; i++) {
      game.singleShots.push({
        style: factionId,
        age: i === 0 ? 0 : -i * SINGLE_BURST_INTERVAL_MS,
        radius: body.circleRadius,
        originId: source.id,
        targetId: body.id,
        from: { ...source.position },
        to: { ...body.position },
      })
    }
    game.lanceCharges -= shots
    game.lanceGraceMs = Math.max(
      game.lanceGraceMs,
      SINGLE_DURATION + (shots - 1) * SINGLE_BURST_INTERVAL_MS,
    )
    game.carrierAim = null
    game._emitStateChange()
    return true
  }
  if (aim.kind === 'strike') {
    const selection = getStrikeSelection(game)
    if (aim.multi && !selection.bodies.length) return false
    const targetsToKill = selection.bodies.length > 0
      ? selection.bodies
      : (() => {
          const single = strikeTarget(game, aim)
          return single ? [single] : []
        })()
    if (!targetsToKill.length) return false

    const totalCost = targetsToKill.reduce((sum, b) => sum + strikeCost(b), 0)
    if (game.strikeCharges < totalCost) return false
    game.strikeCharges -= totalCost

    let dreadbombCount = 0
    let highestCapitalTier = 0
    const struckTargets = []
    for (const body of targetsToKill) {
      if (!game.shipBodies.has(body.id)) continue
      const isDreadbomb = body.plugin.shipTier >= CAPITAL_MIN_TIER
      struckTargets.push({
        x: body.position.x,
        y: body.position.y,
        radius: body.circleRadius || 24,
        tier: body.plugin.shipTier,
        angle: body.angle || 0,
      })
      Matter.World.remove(game.matterEngine.world, body)
      game.shipBodies.delete(body.id)
      if (isDreadbomb) {
        dreadbombCount += 1
        if (body.plugin.shipTier > highestCapitalTier) highestCapitalTier = body.plugin.shipTier
        game.shockwaves.push({
          x: body.position.x,
          y: body.position.y,
          radius: 10,
          maxRadius: body.circleRadius * 2.5,
          color: '#38bdf8',
          lineWidth: 3.6,
          life: 0,
          maxLife: 460,
        })
      }
    }
    if (struckTargets.length > 0) {
      const cx = struckTargets.reduce((s, t) => s + t.x, 0) / struckTargets.length
      const cy = struckTargets.reduce((s, t) => s + t.y, 0) / struckTargets.length
      const maxR = Math.max(...struckTargets.map((t) => t.radius))
      game.cynoStrikes ??= []
      game.cynoStrikes.push({
        cx,
        cy,
        targets: struckTargets,
        dreads: computeDreadPositions(cx, cy, maxR, totalCost, factionId),
        hasCapital: dreadbombCount > 0,
        detonated: false,
        life: 0,
        maxLife: CYNO_STRIKE_DURATION_MS,
      })
      game.shakeIntensity = Math.max(game.shakeIntensity, 4)
    }
    if (dreadbombCount > 0) {
      const tierLabel = highestCapitalTier >= 10 ? '泰坦' : highestCapitalTier === 9 ? '大航' : '小旗舰'
      game.bannerText =
        targetsToKill.length > 1
          ? `诱导点亮！${totalCost} 艘无畏进场击毁 ${targetsToKill.length} 艘舰船！`
          : `诱导点亮！${totalCost} 艘无畏进场秒杀${tierLabel}！`
      game.bannerMaxMs = game.bannerLifeMs = 1700
      game.callbacks.onWeaponKill?.()
    } else {
      game.bannerText =
        targetsToKill.length > 1
          ? `诱导已亮 · ${totalCost} 艘无畏进场集火击毁 ${targetsToKill.length} 艘舰船`
          : `诱导已亮 · ${totalCost} 艘无畏进场集火击杀！`
      game.bannerMaxMs = game.bannerLifeMs = 1500
    }
    game.carrierAim = null
    game._emitStateChange()
    return true
  }
  if (targets(game, aim).length === 0) return false
  const launchOrigin = carrierOrigin(game)?.position || {
    x: GAME_CONFIG.WORLD_WIDTH / 2,
    y: GAME_CONFIG.WORLD_HEIGHT + 28,
  }
  const shots = Math.max(1, Math.min(game.carrierCharges, Math.floor(Number(aim.burstCount) || 1)))
  game.carrierAction = {
    kind: aim.kind,
    x: aim.x,
    y: aim.y,
    origin: { ...launchOrigin },
    elapsed: 0,
    launches: 0,
    impacts: 0,
    killedCount: 0,
    remainingBurst: shots - 1,
  }
  game.carrierAim = null
  game.carrierCooldown = 0
  game.carrierCharges -= shots
  game._emitStateChange()
  return true
}

// 同一套范围规则用于瞄准预览和物理结算（涵盖巡洋及以下秒杀 + 战巡/战列重创，旗舰免疫）。
export function targets(game, action) {
  const {kind,x,y} = action
  const bodies = [...game.shipBodies.values()].filter(b =>
    b.plugin.shipTier < CAPITAL_MIN_TIER &&
    Math.hypot(b.position.x-x,b.position.y-y) <= weapons[kind].radius)
  return bodies
}

export const impactTime = i => 800 + i*145
export const launchTime = i => impactTime(i) - 300
export function impactPoint(a,i) {
  const angle = i%3 * Math.PI*2/3 + (i>=3 ? Math.PI/3 : 0)
  return {x:a.x+60*Math.cos(angle), y:a.y+60*Math.sin(angle)}
}

export function tickCarrier(game,dt) {
  game.carrierCooldown = Math.max(0,game.carrierCooldown-dt)
  if (game.carrierAim?.kind === 'single' && !game.findLanceOriginTitan()) game.carrierAim = null
  const a = game.carrierAction
  if (!a) return
  a.elapsed += dt
  if (a.kind === 'bomb') {
    a.launches ??= a.impacts
    while (a.launches < 6 && a.elapsed >= launchTime(a.launches)) {
      const idx = a.launches++
      game.callbacks.onFighterMissile?.(idx)
    }
    while (a.impacts < 6 && a.elapsed >= impactTime(a.impacts)) {
      const point = impactPoint(a,a.impacts++)
      game.shakeIntensity = 3
      game._spawnFireworkBurst(point.x,point.y,12,['#ff872b','#ffe388','#fff'])
      // 六个扇区各结算一次，每艘常规舰船单次轰炸只吃一次 150 点伤害（巡洋及以下秒杀，战巡/战列打残）。
      for (const body of targets(game,a)) {
        const angle = Math.atan2(body.position.y-a.y,body.position.x-a.x)
        const sector = (Math.round(angle*3/Math.PI)+6)%6
        if (a.impacts < 6 && sector !== [0,2,4,1,3,5][a.impacts-1]) continue
        if (a.damaged?.has(body)) continue
        a.damaged ??= new Set()
        a.damaged.add(body)
        body.plugin.lastHitAtMs = game.elapsedMs
        body.plugin.hp = Math.max(0, body.plugin.hp - BOMB_DAMAGE)
        if (body.plugin.hp > 0) continue
        Matter.World.remove(game.matterEngine.world,body)
        game.shipBodies.delete(body.id)
        a.killedCount = (a.killedCount || 0) + 1
      }
    }
  }
  if (a.elapsed >= weapons[a.kind].duration) {
    if (a.killedCount > 0) {
      game.bannerText = `铁骑轰炸 · 击毁 ${a.killedCount} 艘`
      game.bannerMaxMs = game.bannerLifeMs = 1500
    } else if (a.damaged?.size > 0) {
      game.bannerText = `铁骑轰炸 · 重创 ${a.damaged.size} 艘`
      game.bannerMaxMs = game.bannerLifeMs = 1400
    }
    if ((a.remainingBurst || 0) > 0) {
      const nextOrigin = carrierOrigin(game)?.position || a.origin
      a.origin = { ...nextOrigin }
      a.elapsed = 0
      a.launches = 0
      a.impacts = 0
      a.killedCount = 0
      a.damaged = new Set()
      a.remainingBurst -= 1
      game._emitStateChange()
      return
    }
    game.carrierAction = null
    game._emitStateChange()
  }
}

export const SINGLE_DURATION = 930
export const SINGLE_BURST_INTERVAL_MS = 240
export function impactTimeMs(style) {
  return style === 'caldari' ? 380 : style === 'minmatar' ? 175 : 90
}

export function tickSingleShot(game, dt) {
  if (!game.singleShots.length) return
  const remaining = []
  let resolvedAny = false

  for (const shot of game.singleShots) {
    const body = game.shipBodies.get(shot.targetId)
    const source = game.shipBodies.get(shot.originId)
    if (source) Object.assign(shot.from, source.position)
    if (body) Object.assign(shot.to, body.position)

    const prevAge = shot.age
    shot.age += dt
    if (shot.age < 0) {
      remaining.push(shot)
      continue
    }

    const contact = impactTimeMs(shot.style)
    if (body && prevAge < contact && shot.age >= contact) {
      game.callbacks.onWeaponImpact?.()
      game.shakeIntensity = Math.max(game.shakeIntensity, 3)
      body.plugin.lastHitAtMs = game.elapsedMs
    }

    if (shot.age < SINGLE_DURATION) {
      remaining.push(shot)
      continue
    }

    resolvedAny = true
    if (body && game.shipBodies.has(body.id)) {
      body.plugin.hp = Math.max(0, body.plugin.hp - singleDamage(body))
      body.plugin.lastHitAtMs = game.elapsedMs
      const { x, y } = body.position
      const killed = body.plugin.hp === 0
      if (killed) {
        Matter.World.remove(game.matterEngine.world, body)
        game.shipBodies.delete(body.id)
        game.shakeIntensity = Math.max(game.shakeIntensity, 10)
        game.shockwaves.push({
          x,
          y,
          radius: 8,
          maxRadius: body.circleRadius * 2.4,
          color: '#ffad52',
          lineWidth: 4,
          life: 0,
          maxLife: 520,
        })
        game.callbacks.onWeaponKill?.()
      }
      game._spawnFireworkBurst(
        x,
        y,
        killed ? 56 : 12,
        killed ? ['#fff', '#ffde83', '#ff792b'] : ['#fff', '#65ceff'],
      )
      game.bannerText = killed ? '单体末日 · 旗舰已击毁' : '单体末日 · 剩余 ' + body.plugin.hp + ' HP'
      game.bannerMaxMs = game.bannerLifeMs = 1000
    }
  }

  game.singleShots = remaining
  if (resolvedAny) {
    game._emitStateChange()
    if (!remaining.length) {
      game.callbacks.onWeaponResolved?.()
    }
  }
}
