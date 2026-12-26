import { tickCarrier, weapons, tickSingleShot, SINGLE_DURATION, SINGLE_BURST_INTERVAL_MS } from './carrier.js'
import { CYNO_STRIKE_DETONATE_MS } from './cyno-dread.js'
import { TITAN_FUSION_DETONATE_MS, TITAN_FUSION_DURATION_MS } from './titan-fusion.js'
/**
 * 《合成大泰坦》核心物理与规则引擎（基于 Matter.js）
 *
 * 负责：
 * - 圆形力场刚体物理碰撞、弹跳与堆叠
 * - 11 级舰船合成链路、泰坦诞生特效事件、双泰坦末日武器超载爆炸
 * - 投放冷却（0.25s）、低结构警报与 2.5s 越线 Game Over 判定
 * - EVE 特色 10% 时间膨胀（TiDi）彩蛋（20～50 艘渐进减速，越线时最低 0.32）
 * - 视觉特效数据队列（粒子、冲击波、飘字、金闪、震屏）
 *
 * 注：本模块保持与 DOM 渲染解耦，便于在 Vitest 中直接进行确定性物理与规则回归测试。
 */
import Matter from 'matter-js'
import {
  BOSON_WEAPON_CONFIG,
  CAPITAL_MIN_TIER,
  DEFAULT_DIFFICULTY_ID,
  GAME_CONFIG,
  SHIPS,
  TITAN_FLEET_LIMIT,
  TITAN_TIER,
  computeTiDiState,
  getDifficultyMode,
  getFactionLanceConfig,
  getFactionReaperConfig,
  getProductionRadiusScale,
  getProductionStage,
  getShipConfig,
  pickRandomDropTier,
} from '../config/ships.js'
import { CURRENT_VERSION_ID, getGameVersion } from '../config/versions.js'
import { formatIsk } from '../utils/format.js'

const { Engine, World, Bodies, Body, Events } = Matter

const FIXED_STEP_MS = 1000 / 60
const WALL_THICKNESS = 80
const TRANSPORT_MS = 3300

function lanceTiming(type) {
  const chargeMs =
    type === 'boson'
      ? GAME_CONFIG.BOSON_CHARGE_MS
      : type === 'reaper'
        ? GAME_CONFIG.REAPER_CHARGE_MS
        : GAME_CONFIG.LANCE_CHARGE_MS
  const fireMs =
    type === 'boson'
      ? GAME_CONFIG.BOSON_FIRE_MS
      : type === 'reaper'
        ? GAME_CONFIG.REAPER_SWEEP_MS
        : GAME_CONFIG.LANCE_FIRE_MS
  const fadeMs =
    type === 'boson'
      ? GAME_CONFIG.BOSON_FADE_MS
      : type === 'reaper'
        ? GAME_CONFIG.REAPER_FADE_MS
        : GAME_CONFIG.LANCE_FADE_MS
  return { chargeMs, fireMs, totalMs: chargeMs + fireMs + fadeMs }
}

// 堆叠接触时，摩擦会在相邻圆形刚体之间反复传递微小扭矩。
// 仅在船心持续稳定后消除自旋，不锁定位置或碰撞响应。
function settleSpin(body, idle) {
  if (body.isStatic) return
  const state = body.plugin
  if (!idle || !state.hasCollided || body.speed > 0.35) {
    if (state.restInertia !== undefined) {
      Body.setInertia(body, state.restInertia)
      delete state.restInertia
    }
    state.quietMs = 0
    return
  }
  if (state.restInertia !== undefined) return
  state.quietMs = (state.quietMs || 0) + FIXED_STEP_MS
  if (state.quietMs < 250) {
    Body.setAngularVelocity(body, body.angularVelocity * 0.8)
    return
  }
  state.restInertia = body.inertia
  Body.setAngularVelocity(body, 0)
  Body.setInertia(body, Infinity)
}

export class TitanDropEngine {
  /**
   * @param {{
   *   onWeaponImpact?: () => void,
   *   onWeaponKill?: () => void,
   *   onWeaponResolved?: () => void,
   *   rng?: () => number,
   *   onStateChange?: (snapshot: ReturnType<TitanDropEngine['getSnapshot']>) => void,
   *   onDrop?: (tier: number) => void,
   *   onMerge?: (info: { newTier: number, scoreDelta: number, combo: number, isTitan: boolean }) => void,
   *   onTitanForged?: (info: { titanCount: number, score: number }) => void,
   *   onDoomsday?: (info: { scoreDelta: number, titanCount: number }) => void,
   *   onDangerTick?: (info: { status: 'safe' | 'warning' | 'breach', elapsedMs: number, progress: number }) => void,
   *   onGameOver?: (summary: ReturnType<TitanDropEngine['getSummary']>) => void,
   * }} [callbacks]
   */
  constructor(callbacks = {}) {
    this.callbacks = callbacks
    this.rng = callbacks.rng || Math.random
    this.difficultyId = getDifficultyMode(callbacks.difficultyId || DEFAULT_DIFFICULTY_ID).id
    this.versionId = getGameVersion(callbacks.versionId || CURRENT_VERSION_ID).id

    this.matterEngine = null
    /** @type {Matter.Body[]} */
    this.walls = []
    /** @type {Map<number, Matter.Body>} */
    this.shipBodies = new Map()
    /** @type {Array<[Matter.Body, Matter.Body]>} */
    this._pendingMergePairs = []

    this.reset(this.difficultyId, this.versionId)
  }

  /** 切换难度模式并重置对局 */
  setDifficulty(difficultyId) {
    this.difficultyId = getDifficultyMode(difficultyId).id
    this.reset(this.difficultyId, this.versionId)
  }

  /** 切换游戏版本（如 v2.1 超级航母武器版 / v1.0 怀旧版）并重置对局 */
  setVersion(versionId) {
    this.versionId = getGameVersion(versionId).id
    this.reset(this.difficultyId, this.versionId)
  }

  /** 重置一整局游戏状态 */
  reset(difficultyId = this.difficultyId, versionId = this.versionId) {
    this.difficultyId = getDifficultyMode(difficultyId).id
    this.versionId = getGameVersion(versionId).id
    const diffMode = getDifficultyMode(this.difficultyId)
    if (this.matterEngine) {
      Events.off(this.matterEngine)
      World.clear(this.matterEngine.world, false)
      Engine.clear(this.matterEngine)
    }

    this.matterEngine = Engine.create({
      gravity: { x: 0, y: 1.55, scale: 0.001 },
      positionIterations: 12,
      velocityIterations: 8,
      constraintIterations: 2,
    })
    this.matterEngine.timing.timeScale = 1

    const W = GAME_CONFIG.WORLD_WIDTH
    const H = GAME_CONFIG.WORLD_HEIGHT
    const T = WALL_THICKNESS
    const wallOpts = {
      isStatic: true,
      restitution: 0.04,
      friction: 0.45,
      frictionStatic: 0.6,
      label: 'wall',
    }

    // 左壁、右壁、底壁（顶部敞开供投放）
    this.walls = [
      Bodies.rectangle(-T / 2, H / 2, T, H + T * 2, wallOpts),
      Bodies.rectangle(W + T / 2, H / 2, T, H + T * 2, wallOpts),
      Bodies.rectangle(W / 2, H + T / 2, W + T * 2, T, wallOpts),
    ]
    World.add(this.matterEngine.world, this.walls)

    this.shipBodies = new Map()
    this._pendingMergePairs = []

    // 游戏核心数值
    this.score = 0
    this.titanCount = 0
    this.doomsdayCount = 0
    this.runId = globalThis.crypto?.randomUUID?.() ?? Date.now() + '-' + Math.random().toString(36).slice(2)
    this.dropCount = 0
    this.mergeCount = 0
    this.maxTier = diffMode.minDropTier

    // 投放与瞄准状态
    this.currentTier = this._pickDropTier()
    this.nextTier = this._pickDropTier()
    this.aimX = W / 2
    this.isAiming = false
    const verCfg = getGameVersion(this.versionId)
    this.cooldownRemainingMs = 0
    this.shakeCooldownMs = 0
    this.shakeGraceMs = 0
    this.shakeCharges =
      verCfg.features.enableGtfo && diffMode.allowShake
        ? Math.max(0, Number(diffMode.initialShakeCharges) || 0)
        : 0
    this.shakeCount = 0
    this._shakeDirection = 1

    // 泰坦三末日武器状态（每合成 1 艘泰坦攒 1 发，可在长枪 / 玻色 / 扫射末日间任选发射）
    this.carrierEnabled = Boolean(getGameVersion(this.versionId).features.enableCarrier)
    this.singleShots = []
    this.strikeCharges = 0
    this.carrierCharges = 0
    this.carrierCooldown = 0
    this.carrierAim = null
    this.carrierAction = null
    this.lanceCharges = 0
    this.isLanceAiming = false
    /** @type {number | null} 玩家手动指定的泰坦末日发射源 body.id（场上多艘泰坦时可自由切换） */
    this.lanceOriginId = null
    /** @type {'lance' | 'boson' | 'reaper'} */
    this.lanceAimWeapon = 'lance'
    this.lanceAimAngle = -Math.PI / 2
    /** 玻色 / 收割者连发瞄准次数（长枪固定为 1） */
    this.lanceAimBurst = 1
    /** @type {{ weaponType: 'lance' | 'boson' | 'reaper', phase: 'charging' | 'firing' | 'fading', elapsedMs: number, originBodyId: number, x: number, y: number, angle: number, sweepStartAngle?: number, sweepEndAngle?: number, currentAngle?: number, hitBodyIds?: Set<number>, factionId: string, hitCount: number, damagedCount: number, scoreGain: number, fired: boolean, remainingBurst: number } | null} */
    this.activeLance = null
    this.lanceGraceMs = 0

    // 连击与计时器
    this.elapsedMs = 0
    this._lastMotionAtMs = 0
    this._accumulatorMs = 0
    this._comboCount = 0
    this._lastMergeAtMs = -9999

    // 警报与 TiDi 状态
    /** @type {'safe' | 'warning' | 'breach'} */
    this.dangerStatus = 'safe'
    this.dangerElapsedMs = 0
    /** @type {Set<number>} */
    this.breachingBodyIds = new Set()
    this.tidiActive = false
    this.tidiPercent = 100
    this.tidiTargetTimeScale = 1
    this.tidiReason = ''

    // 胜负状态
    this.isGameOver = false
    this.reviveUsed = false
    this.isCheatRun = false

    // 视觉特效池
    /** @type {Array<{ x: number, y: number, vx: number, vy: number, size: number, color: string, alpha: number, life: number, maxLife: number, gravity?: number }>} */
    this.particles = []
    /** @type {Array<{ x: number, y: number, radius: number, maxRadius: number, color: string, lineWidth: number, life: number, maxLife: number }>} */
    this.shockwaves = []
    /** @type {Array<{ x1: number, y1: number, x2: number, y2: number, color: string, life: number, maxLife: number }>} */
    this.wormholeBeams = []
    this.blackHole = null
    /** @type {Array<{ x: number, y: number, shipA: { x: number, y: number, angle: number }, shipB: { x: number, y: number, angle: number }, life: number, maxLife: number, detonated: boolean }>} */
    this.titanFusions = []
    this.cynoStrikes = []
    /** @type {Array<{ x: number, y: number, vy: number, text: string, color: string, scale: number, life: number, maxLife: number }>} */
    this.floatingTexts = []
    this.flashAlpha = 0
    this.flashColor = '#facc15'
    this.shakeIntensity = 0
    this.bannerText = ''
    this.bannerLifeMs = 0
    this.bannerMaxMs = 2200
    this.victoryFireworksMs = 0
    this._victoryFireworkAccMs = 0

    this._bindCollisionEvents()
    this._emitStateChange()
  }

  _bindCollisionEvents() {
    const inspectPairs = (event) => {
      if (this.isGameOver) return
      for (const pair of event.pairs) {
        const { bodyA, bodyB } = pair
        const tierA = bodyA?.plugin?.shipTier
        const tierB = bodyB?.plugin?.shipTier

        // 同一点高频连投时，两艘刚投放还在空中下落的舰船轻微蹭碰不算“落地稳态”，避免误触阈值报警
        const isFreshFallingA =
          tierA !== undefined &&
          !bodyA.plugin.isFromMerge &&
          this.elapsedMs - (bodyA.plugin.createdAtMs || 0) < 650 &&
          bodyA.position.y < GAME_CONFIG.DANGER_LINE_Y + 60
        const isFreshFallingB =
          tierB !== undefined &&
          !bodyB.plugin.isFromMerge &&
          this.elapsedMs - (bodyB.plugin.createdAtMs || 0) < 650 &&
          bodyB.position.y < GAME_CONFIG.DANGER_LINE_Y + 60

        if (!(isFreshFallingA && isFreshFallingB)) {
          if (tierA !== undefined) bodyA.plugin.hasCollided = true
          if (tierB !== undefined) bodyB.plugin.hasCollided = true
        }

        if (tierA !== undefined && tierB !== undefined && tierA === tierB) {
          this._pendingMergePairs.push([bodyA, bodyB])
        }
      }
    }

    Events.on(this.matterEngine, 'collisionStart', inspectPairs)
    Events.on(this.matterEngine, 'collisionActive', inspectPairs)
  }

  /**
   * 创建并添加一艘圆形护盾舰船刚体
   * @param {number} tier
   * @param {number} x
   * @param {number} y
   * @param {{ isFromMerge?: boolean }} [options]
   */
  spawnShipBody(tier, x, y, options = {}) {
    const ship = getShipConfig(tier)
    const radius = this.getEffectiveRadius(tier)
    const clampedX = this.clampXForTier(x, tier)
    const clampedY = Math.max(
      radius + 4,
      Math.min(GAME_CONFIG.WORLD_HEIGHT - radius - 2, y)
    )

    const body = Bodies.circle(clampedX, clampedY, radius, {
      restitution: 0.05,
      friction: 0.36,
      frictionStatic: 0.55,
      frictionAir: 0.012,
      density: 0.0022 / (1 + tier * 0.09),
      slop: 0.08,
      label: `ship-${ship.id}`,
      plugin: {
        shipTier: tier,
        hp:
          typeof options.hp === 'number' && Number.isFinite(options.hp)
            ? Math.max(1, Math.min(ship.maxHp, options.hp))
            : ship.maxHp,
        maxHp: ship.maxHp,
        lastHitAtMs: -9999,
        createdAtMs: this.elapsedMs,
        physicsAgeMs: 0,
        hasCollided: Boolean(options.isFromMerge),
        isFromMerge: Boolean(options.isFromMerge),
      },
    })

    World.add(this.matterEngine.world, body)
    this.shipBodies.set(body.id, body)
    if (tier > this.maxTier) {
      this.maxTier = tier
    }
    return body
  }

  /** 是否启用 v2.0 泰坦工业产能跃升（简单 + 中等模式通用，v1.0 怀旧版关闭） */
  _isProductionBoostEnabled() {
    return Boolean(getGameVersion(this.versionId).features.enableTitanWeapons)
  }

  /** 当前产能阶段对应的舰船尺寸缩放倍率（后期起投等级升高时自动缩小图标腾出星域空间） */
  getShipRadiusScale() {
    return getProductionRadiusScale(this.titanCount, this._isProductionBoostEnabled(), this.difficultyId)
  }

  /** 获取当前阶段某等级舰船的实际物理与渲染半径 */
  getEffectiveRadius(tier) {
    const ship = getShipConfig(tier)
    return Math.max(12, Math.round(ship.radius * this.getShipRadiusScale()))
  }

  /** 产能跃升或跳波后，将场上已有舰船碰撞体与圆半径同步缩放到当前视角比例 */
  _syncBoardShipRadii() {
    const W = GAME_CONFIG.WORLD_WIDTH
    const H = GAME_CONFIG.WORLD_HEIGHT
    for (const body of this.shipBodies.values()) {
      const tier = body.plugin.shipTier || 0
      const targetR = this.getEffectiveRadius(tier)
      const currentR = body.circleRadius || getShipConfig(tier).radius
      if (Math.abs(targetR - currentR) < 0.5 || currentR <= 0) continue
      const ratio = targetR / currentR
      // 静止时惯量被锁为 Infinity，先解除锁定，避免唤醒时写回缩放前的惯量。
      settleSpin(body, false)
      Body.scale(body, ratio, ratio)
      body.circleRadius = targetR
      const nx = Math.max(targetR + 4, Math.min(W - targetR - 4, body.position.x))
      const ny = Math.max(targetR + 4, Math.min(H - targetR - 2, body.position.y))
      if (nx !== body.position.x || ny !== body.position.y) {
        Body.setPosition(body, { x: nx, y: ny })
      }
    }
  }

  /** 按当前难度与本局泰坦数抽取下一艘投放舰船等级 */
  _pickDropTier() {
    return pickRandomDropTier(this.rng, this.difficultyId, {
      titanCount: this.titanCount,
      enableProductionBoost: this._isProductionBoostEnabled(),
    })
  }

  /** 将 X 坐标安全限制在物理容器两侧护盾边界内 */
  clampXForTier(x, tier = this.currentTier) {
    const radius = this.getEffectiveRadius(tier)
    const margin = radius + 4
    return Math.max(margin, Math.min(GAME_CONFIG.WORLD_WIDTH - margin, x))
  }

  /** 更新瞄准准星 X 坐标 */
  setAimX(x) {
    if (this.isGameOver) return
    this.aimX = this.clampXForTier(x, this.currentTier)
  }

  setAiming(active) {
    this.isAiming = Boolean(active) && !this.isGameOver
  }

  /**
   * 尝试从当前瞄准位置投放舰船
   * @param {number} [overrideX]
   * @returns {Matter.Body | null}
   */
  dropCurrentShip(overrideX) {
    if (this.carrierAim || this.isGameOver || this.cooldownRemainingMs > 0) {
      return null
    }

    if (typeof overrideX === 'number' && Number.isFinite(overrideX)) {
      this.aimX = this.clampXForTier(overrideX, this.currentTier)
    } else {
      this.aimX = this.clampXForTier(this.aimX, this.currentTier)
    }

    const tier = this.currentTier
    const ship = getShipConfig(tier)
    const radius = this.getEffectiveRadius(tier)
    const spawnY = Math.max(GAME_CONFIG.SPAWN_Y, radius + 6)
    const body = this.spawnShipBody(tier, this.aimX, spawnY, { isFromMerge: false })

    this.blackHole?.newDrops.add(body.id)

    // 给予极轻微的随机角速度，让圆球下落堆叠更有自然手感
    Body.setAngularVelocity(body, (this.rng() - 0.5) * 0.03)

    this._lastMotionAtMs = this.elapsedMs
    this.dropCount += 1
    this.cooldownRemainingMs = GAME_CONFIG.DROP_COOLDOWN_MS

    // 投放时增加基础舰体估值（逃生舱 100 万起步，高阶投放对应微幅提升）
    this.score += Math.round(ship.score * 0.25)

    this.currentTier = this.nextTier
    this.nextTier = this._pickDropTier()
    this.aimX = this.clampXForTier(this.aimX, this.currentTier)

    this.callbacks.onDrop?.(tier)
    this._emitStateChange()
    return body
  }

  /**
   * 计算当前瞄准垂直激光线的预测落点 Y（供渲染器绘制精准辅助线）
   */
  computeDropPreviewY() {
    const r = this.getEffectiveRadius(this.currentTier)
    const x = this.clampXForTier(this.aimX, this.currentTier)
    let landingY = GAME_CONFIG.WORLD_HEIGHT - r

    for (const body of this.shipBodies.values()) {
      const otherR = body.circleRadius || getShipConfig(body.plugin.shipTier).radius
      const dx = Math.abs(body.position.x - x)
      const sumR = r + otherR
      if (dx < sumR) {
        const dy = Math.sqrt(Math.max(0, sumR * sumR - dx * dx))
        const hitY = body.position.y - dy
        if (hitY < landingY && hitY > GAME_CONFIG.SPAWN_Y) {
          landingY = hitY
        }
      }
    }

    return Math.max(GAME_CONFIG.SPAWN_Y + r, landingY)
  }

  /**
   * 简单版专属「末日武器 · 引力传输力场振荡器」：
   * 还原 EVE 真实装备机制——在本地生成虫洞随机传输移动所有常规舰船（Lv.0~Lv.7）并附带满屏弹射动量；
   * 旗舰（Lv.8 小旗舰 / Lv.9 大航 / Lv.10 泰坦）因质量过大免疫传输，原地稳固不动；
   * 震荡期间开启 3.2 秒警戒线报警豁免与顶部护盾封顶反弹。
   * @returns {boolean} 是否成功触发
   */
  triggerShake() {
    const diffMode = getDifficultyMode(this.difficultyId)
    const verCfg = getGameVersion(this.versionId)
    if (
      !verCfg.features.enableGtfo ||
      !diffMode.allowShake ||
      this.isGameOver ||
      this.singleShots.length || this.carrierAim || this.carrierAction || this.blackHole || this.shakeCharges <= 0 ||
      this.shakeCooldownMs > 0 ||
      this.shipBodies.size === 0
    ) {
      return false
    }

    /** @type {Matter.Body[]} */
    const subcaps = []
    /** @type {Matter.Body[]} */
    const capitals = []
    /** @type {Matter.Body[]} */
    const titansOnBoard = []
    /** @type {Array<{ x: number, y: number, r: number }>} */
    const occupied = []

    for (const body of this.shipBodies.values()) {
      const tier = body.plugin.shipTier || 0
      const r = body.circleRadius || getShipConfig(tier).radius
      if (tier >= CAPITAL_MIN_TIER) {
        capitals.push(body)
        if (tier >= TITAN_TIER && !body.isStatic) {
          titansOnBoard.push(body)
        }
        occupied.push({ x: body.position.x, y: body.position.y, r })
      } else if (body.isStatic) {
        occupied.push({ x: body.position.x, y: body.position.y, r })
      } else {
        subcaps.push(body)
      }
    }

    // 场上全为旗舰且不足两艘泰坦时，既无可传输常规船也无双泰坦牵引目标，不白白消耗冷却
    if (subcaps.length === 0 && titansOnBoard.length < 2) {
      return false
    }

    // 仅记录会被虫洞传输的常规舰船（Lv.0～7），旗舰及以上质量过大不进入黑洞吸积盘。
    const arrivals = subcaps.map(body => ({
      id: body.id, tier: body.plugin.shipTier, position: { ...body.position }, angle: body.angle,
    }))
    const dir = this._shakeDirection
    this._shakeDirection = -dir
    const W = GAME_CONFIG.WORLD_WIDTH
    const H = GAME_CONFIG.WORLD_HEIGHT

    // 1. 生成本地虫洞，将所有常规舰船随机传输到场内空位并赋予满屏散射初速度
    for (const body of subcaps) {
      const tier = body.plugin.shipTier || 0
      const r = body.circleRadius || getShipConfig(tier).radius
      const oldX = body.position.x
      const oldY = body.position.y

      const minX = r + 14
      const maxX = Math.max(minX + 1, W - r - 14)
      // 虫洞出口严格限制在红色警戒线下方安全区，避免刚传输就顶到警戒线以上
      const minY = Math.min(H - r - 24, GAME_CONFIG.DANGER_LINE_Y + r + 26)
      const maxY = Math.max(minY + 1, H - r - 18)

      // 最多采样 16 个候选虫洞出口，优先避开旗舰与已落位舰船并均匀分散在安全区内
      let bestX = oldX
      let bestY = oldY
      let bestScore = -Infinity

      for (let attempt = 0; attempt < 16; attempt++) {
        const cx = minX + this.rng() * (maxX - minX)
        const cy = minY + this.rng() * (maxY - minY)
        let minClearance = Infinity
        for (const occ of occupied) {
          const d = Math.hypot(cx - occ.x, cy - occ.y) - (r + occ.r + 3)
          if (d < minClearance) minClearance = d
        }
        const travelDist = Math.hypot(cx - oldX, cy - oldY)
        const score = (minClearance >= 0 ? 1000 : minClearance * 4) + Math.min(240, travelDist)
        if (score > bestScore) {
          bestScore = score
          bestX = cx
          bestY = cy
        }
        if (minClearance >= 4 && travelDist >= 70) break
      }

      occupied.push({ x: bestX, y: bestY, r })
      settleSpin(body, false)
      Body.setPosition(body, { x: bestX, y: bestY })

      // 双向均衡随机散射 + 贴边向心微回拉，彻底杜绝全部舰船偏向左上角撞墙堆高
      const sizeFactor = Math.max(0.7, 1.12 - tier * 0.05)
      const centerPullX = ((W / 2 - bestX) / (W / 2)) * 4.2
      const vx = (this.rng() - 0.5) * 14 * sizeFactor + centerPullX
      const vy = -(4.2 + this.rng() * 6.2) * sizeFactor

      Body.setVelocity(body, {
        x: Math.max(-13, Math.min(13, vx)),
        y: Math.max(-12, Math.min(-2.5, vy)),
      })
      Body.setAngularVelocity(body, (this.rng() - 0.5) * 0.45)

      this.wormholeBeams.push({
        x1: oldX,
        y1: oldY,
        x2: bestX,
        y2: bestY,
        color: '#38bdf8',
        life: 0,
        maxLife: 540,
      })

      this.shockwaves.push(
        {
          x: oldX,
          y: oldY,
          radius: r * 0.4,
          maxRadius: r * 1.9,
          color: '#38bdf8',
          lineWidth: 2.2,
          life: 0,
          maxLife: 340,
        },
        {
          x: bestX,
          y: bestY,
          radius: r * 0.35,
          maxRadius: r * 2.1,
          color: '#34d399',
          lineWidth: 2.6,
          life: 0,
          maxLife: 420,
        }
      )
    }

    // 2. 旗舰（Lv.8 小旗舰 / Lv.9 大航 / Lv.10 泰坦）质量过大免疫黑洞传输；
    // 若场上有 ≥2 艘泰坦，则施加「泰坦引力潮汐」强力向彼此拉拢汇合，解决双泰坦分居两侧难以融合的痛点
    const hasTitanTidalPull = titansOnBoard.length >= 2
    const titanMeanX = hasTitanTidalPull
      ? titansOnBoard.reduce((s, t) => s + t.position.x, 0) / titansOnBoard.length
      : W / 2
    capitals.forEach((cap, idx) => {
      const isPulledTitan = hasTitanTidalPull && cap.plugin.shipTier >= TITAN_TIER && !cap.isStatic
      if (!cap.isStatic) {
        if (isPulledTitan) {
          settleSpin(cap, false)
          const dxToCenter = titanMeanX - cap.position.x
          const pullVx = Math.abs(dxToCenter) > 4 ? Math.sign(dxToCenter) * 3.2 : 0
          Body.setVelocity(cap, {
            x: pullVx,
            y: cap.velocity.y * 0.2,
          })
        } else {
          Body.setVelocity(cap, {
            x: cap.velocity.x * 0.15,
            y: cap.velocity.y * 0.15,
          })
        }
      }
      const r = cap.circleRadius || getShipConfig(cap.plugin.shipTier).radius
      this.shockwaves.push({
        x: cap.position.x,
        y: cap.position.y,
        radius: r * 0.85,
        maxRadius: r * 1.45,
        color: isPulledTitan ? '#34d399' : '#f59e0b',
        lineWidth: 3.2,
        life: 0,
        maxLife: 620,
      })
      if (idx === 0) {
        this.floatingTexts.push({
          x: cap.position.x,
          y: Math.max(96, cap.position.y - r * 0.5),
          vy: -0.032,
          text: isPulledTitan ? '🌀 引力潮汐 · 牵引泰坦汇合' : '⚓ 质量过大 · 旗舰免疫传输',
          color: isPulledTitan ? '#6ee7b7' : '#fde68a',
          scale: 0.92,
          life: 0,
          maxLife: 1350,
        })
      }
    })

    // 引力震荡期间开启警戒线警报豁免（并启用顶部防飞出护盾反弹），避免满屏乱飞时触发阈值报警
    this.shakeGraceMs = GAME_CONFIG.SHAKE_GRACE_MS
    this.dangerStatus = 'safe'
    this.dangerElapsedMs = 0
    this.breachingBodyIds.clear()
    this._evaluateDangerAndTiDi(0)
    this.shakeCharges = Math.max(0, this.shakeCharges - 1)
    this.shakeCooldownMs = 0
    this._lastMotionAtMs = this.elapsedMs
    this.shakeCount += 1

    // 释放时锁定最新泰坦；若其离场，黑洞在最后的位置收束。
    const titan = this.findLanceOriginTitan()
    const { x, y } = titan?.position ?? { x: W / 2, y: H / 2 }
    this.blackHole = { x, y, arrivals, newDrops: new Set(), originId: titan?.id, life: 0, maxLife: TRANSPORT_MS }
    this.shakeIntensity = Math.max(this.shakeIntensity, 18)
    this.shockwaves.push({
      x,
      y,
      radius: 26,
      maxRadius: 360,
      color: '#34d399',
      lineWidth: 3.8,
      life: 0,
      maxLife: 540,
    })
    this._spawnFireworkBurst(
      x,
      y,
      30,
      ['#6ee7b7', '#34d399', '#38bdf8', '#e0f2fe']
    )
    this.floatingTexts.push({
      x: W / 2,
      y: GAME_CONFIG.DANGER_LINE_Y + 56,
      vy: -0.042,
      text:
        hasTitanTidalPull && subcaps.length > 0
          ? `🌀 传输 ${subcaps.length} 艘常规船 · 牵引双泰坦汇合！`
          : hasTitanTidalPull
            ? '🌀 引力潮汐 · 牵引双泰坦汇合！'
            : capitals.length > 0
              ? `⚡ 虫洞传输 ${subcaps.length} 艘常规船！`
              : '⚡ 引力传输力场振荡器 · 激活！',
      color: '#6ee7b7',
      scale: 1.12,
      life: 0,
      maxLife: 1100,
    })

    this.callbacks.onShake?.({
      shakeCount: this.shakeCount,
      movedCount: subcaps.length,
      immuneCapitalCount: capitals.length,
    })
    this._emitStateChange()
    return true
  }

  /** 获取场上所有泰坦列表（按合成时间从新到旧排序） */
  getTitansOnBoard() {
    const titans = []
    for (const body of this.shipBodies.values()) {
      if (body.plugin.shipTier === TITAN_TIER) {
        titans.push(body)
      }
    }
    titans.sort((a, b) => (b.plugin.createdAtMs || 0) - (a.plugin.createdAtMs || 0))
    return titans
  }

  /** 查找坐标点命中的场上泰坦（多艘重叠时取圆心最近的一艘） */
  findLanceOriginTitanAt(worldX, worldY) {
    if (!Number.isFinite(worldX + worldY)) return null
    let hit = null
    let bestDist = Infinity
    for (const body of this.shipBodies.values()) {
      if (body.plugin.shipTier !== TITAN_TIER) continue
      const d = Math.hypot(worldX - body.position.x, worldY - body.position.y)
      const r = (body.circleRadius || 56) + 6
      if (d <= r && d < bestDist) {
        bestDist = d
        hit = body
      }
    }
    return hit
  }

  /** 手动指定场上哪艘泰坦作为末日武器发射点 */
  selectLanceOriginTitan(titanOrId) {
    const id = typeof titanOrId === 'number' ? titanOrId : titanOrId?.id
    if (typeof id !== 'number') return false
    const body = this.shipBodies.get(id)
    if (!body || body.plugin.shipTier !== TITAN_TIER) return false
    const changed = this.lanceOriginId !== body.id
    this.lanceOriginId = body.id
    if (changed) this._emitStateChange()
    return changed
  }

  /** 查找场上用于发射末日武器的泰坦（优先返回玩家选中的泰坦，否则取最新合成的那艘） */
  findLanceOriginTitan(exclude = null) {
    if (this.lanceOriginId != null) {
      const selected = this.shipBodies.get(this.lanceOriginId)
      if (selected && selected !== exclude && selected.plugin.shipTier === TITAN_TIER) {
        return selected
      }
    }
    let best = null
    for (const body of this.shipBodies.values()) {
      if (body !== exclude && body.plugin.shipTier === TITAN_TIER) {
        if (!best || (body.plugin.createdAtMs || 0) >= (best.plugin.createdAtMs || 0)) {
          best = body
        }
      }
    }
    if (!exclude) {
      this.lanceOriginId = best ? best.id : null
    }
    return best
  }

  /** 进入或退出泰坦末日武器瞄准模式（支持 'lance' 长枪 / 'boson' 玻色 / 'reaper' 扫射末日） */
  toggleLanceAiming(forceState, weaponType = 'lance') {
    const nextWeapon =
      weaponType === 'boson' ? 'boson' : weaponType === 'reaper' ? 'reaper' : 'lance'
    const want =
      typeof forceState === 'boolean'
        ? forceState
        : !(this.isLanceAiming && this.lanceAimWeapon === nextWeapon)
    if (!want) {
      if (this.isLanceAiming) {
        this.isLanceAiming = false
        this._emitStateChange()
      }
      return false
    }
    const verCfg = getGameVersion(this.versionId)
    if (
      !verCfg.features.enableTitanWeapons ||
      this.isGameOver ||
      this.singleShots.length || this.carrierAim || this.carrierAction || this.lanceCharges <= 0 ||
      this.activeLance ||
      !this.findLanceOriginTitan()
    ) {
      return false
    }
    this.lanceAimWeapon = nextWeapon
    this.lanceAimBurst = 1
    this.isLanceAiming = true
    this.isAiming = false
    this._emitStateChange()
    return true
  }

  /** 玻色与收割者支持连发切换（1..剩余充能），长枪固定为 1 */
  cycleLanceAimBurst() {
    if (this.lanceAimWeapon !== 'boson' && this.lanceAimWeapon !== 'reaper') {
      this.lanceAimBurst = 1
      return 1
    }
    const maxBurst = Math.max(1, this.lanceCharges)
    this.lanceAimBurst = this.lanceAimBurst >= maxBurst ? 1 : this.lanceAimBurst + 1
    this._emitStateChange()
    return this.lanceAimBurst
  }

  /** 设置玻色 / 收割者连发次数 */
  setLanceAimBurst(count) {
    if (this.lanceAimWeapon !== 'boson' && this.lanceAimWeapon !== 'reaper') {
      this.lanceAimBurst = 1
      return 1
    }
    const maxBurst = Math.max(1, this.lanceCharges)
    this.lanceAimBurst = Math.max(1, Math.min(maxBurst, Math.floor(Number(count) || 1)))
    this._emitStateChange()
    return this.lanceAimBurst
  }

  /** 根据画布世界坐标更新末日武器瞄准方向（以泰坦圆心为原点） */
  setLanceAimTarget(worldX, worldY) {
    const origin = this.findLanceOriginTitan()
    if (!origin) return
    const dx = worldX - origin.position.x
    const dy = worldY - origin.position.y
    if (Math.hypot(dx, dy) > 4) {
      this.lanceAimAngle = Math.atan2(dy, dx)
    }
  }

  /**
   * 以场上泰坦为圆心启动末日武器（'lance' 长枪 / 'boson' 玻色 / 'reaper' 扫射末日）
   * - 玻色与收割者支持连续发射（burstCount，上限为当前剩余末日充能），长枪固定单发
   * @param {'lance' | 'boson' | 'reaper'} [weaponType='lance']
   * @param {string} [factionId='classic']
   * @param {number} [overrideAngle]
   * @param {number} [burstCount]
   * @returns {boolean}
   */
  fireDoomsdayWeapon(weaponType = 'lance', factionId = 'classic', overrideAngle, burstCount) {
    const verCfg = getGameVersion(this.versionId)
    if (
      !verCfg.features.enableTitanWeapons ||
      this.isGameOver ||
      this.singleShots.length || this.carrierAim || this.carrierAction || this.lanceCharges <= 0 ||
      this.activeLance
    ) {
      return false
    }
    const origin = this.findLanceOriginTitan()
    if (!origin) return false

    const type =
      weaponType === 'boson' ? 'boson' : weaponType === 'reaper' ? 'reaper' : 'lance'
    const angle =
      typeof overrideAngle === 'number' && Number.isFinite(overrideAngle)
        ? overrideAngle
        : this.lanceAimAngle
    const allowBurst = type === 'boson' || type === 'reaper'
    const requestedBurst = allowBurst ? (burstCount ?? this.lanceAimBurst ?? 1) : 1
    const shots = Math.max(1, Math.min(this.lanceCharges, Math.floor(Number(requestedBurst) || 1)))

    this.lanceCharges -= shots
    this.isLanceAiming = false
    this.lanceAimWeapon = type
    this.lanceAimAngle = angle
    this.lanceAimBurst = 1

    const sweepStartAngle = angle - GAME_CONFIG.REAPER_HALF_ANGLE
    const sweepEndAngle = angle + GAME_CONFIG.REAPER_HALF_ANGLE

    this.activeLance = {
      weaponType: type,
      phase: 'charging',
      elapsedMs: 0,
      originBodyId: origin.id,
      x: origin.position.x,
      y: origin.position.y,
      angle,
      sweepStartAngle,
      sweepEndAngle,
      currentAngle: sweepStartAngle,
      hitBodyIds: new Set(),
      factionId,
      hitCount: 0,
      damagedCount: 0,
      scoreGain: 0,
      fired: false,
      remainingBurst: shots - 1,
    }

    const { totalMs } = lanceTiming(type)

    // 末日武器充能 + 齐射期间免触发警戒线报警（连发自动顺延豁免期）
    this.lanceGraceMs = totalMs * shots + 600
    this.dangerStatus = 'safe'
    this.dangerElapsedMs = 0
    this.breachingBodyIds.clear()

    this.callbacks.onLanceCharge?.({
      weaponType: type,
      factionId,
      lanceCharges: this.lanceCharges,
      angle,
    })
    this._emitStateChange()
    return true
  }

  /** 以场上泰坦为圆心启动长枪末日武器（向后兼容便捷封装） */
  fireLance(factionId = 'classic', overrideAngle) {
    return this.fireDoomsdayWeapon('lance', factionId, overrideAngle)
  }

  /** 以场上泰坦为圆心启动玻色力场发生器 */
  fireBoson(factionId = 'classic', overrideAngle) {
    return this.fireDoomsdayWeapon('boson', factionId, overrideAngle)
  }

  /** 以场上泰坦为圆心启动扫射末日（扇形横扫长枪，低伤清小船） */
  fireReaper(factionId = 'classic', overrideAngle) {
    return this.fireDoomsdayWeapon('reaper', factionId, overrideAngle)
  }

  _updateActiveLance(dt) {
    if (this.lanceGraceMs > 0) {
      this.lanceGraceMs = Math.max(0, this.lanceGraceMs - dt)
    }
    const lance = this.activeLance
    if (!lance) return

    // 实时跟随发射泰坦圆心
    const origin = this.shipBodies.get(lance.originBodyId)
    if (origin) {
      lance.x = origin.position.x
      lance.y = origin.position.y
    }

    lance.elapsedMs += dt
    const isBoson = lance.weaponType === 'boson'
    const isReaper = lance.weaponType === 'reaper'
    const cfg = isBoson
      ? BOSON_WEAPON_CONFIG
      : isReaper
        ? getFactionReaperConfig(lance.factionId)
        : getFactionLanceConfig(lance.factionId)
    const { chargeMs, fireMs, totalMs } = lanceTiming(lance.weaponType)
    const fireEndMs = chargeMs + fireMs

    if (lance.elapsedMs < chargeMs) {
      lance.phase = 'charging'
      const p = lance.elapsedMs / chargeMs
      this.shakeIntensity = Math.max(this.shakeIntensity, 1.5 + p * 5)
      if (this.rng() < 0.65) {
        const ang = this.rng() * Math.PI * 2
        const dist = 56 + (1 - p) * 58
        this.particles.push({
          x: lance.x + Math.cos(ang) * dist,
          y: lance.y + Math.sin(ang) * dist,
          vx: -Math.cos(ang) * (0.14 + p * 0.16),
          vy: -Math.sin(ang) * (0.14 + p * 0.16),
          size: 1.8 + this.rng() * 2.2,
          color: cfg.sparks[Math.floor(this.rng() * cfg.sparks.length)],
          alpha: 0.95,
          life: 0,
          maxLife: 240,
          gravity: 0,
        })
      }
      return
    }

    if (!lance.fired) {
      lance.fired = true
      lance.phase = 'firing'
      if (isReaper) {
        this.flashColor = cfg.primary
        this.flashAlpha = 0.36
        this.shakeIntensity = Math.max(this.shakeIntensity, 12)
        this.shockwaves.push({
          x: lance.x,
          y: lance.y,
          radius: 26,
          maxRadius: 210,
          color: cfg.primary,
          lineWidth: 3.4,
          life: 0,
          maxLife: 540,
        })
        this.bannerText = `${cfg.name} · 扇形横扫清场！`
        this.bannerMaxMs = 2000
        this.bannerLifeMs = 2000
        this.callbacks.onLanceFire?.({
          weaponType: 'reaper',
          factionId: lance.factionId,
          hitCount: 0,
          damagedCount: 0,
          scoreGain: 0,
          lanceCharges: this.lanceCharges,
        })
      } else {
        for (const body of this.shipBodies.values()) {
          if (this.isBodyInDoomsdayArea(body, lance.originBodyId, lance.x, lance.y, lance.angle, lance.weaponType)) {
            lance.hitBodyIds.add(body.id)
          }
        }
      }
    }

    if (lance.elapsedMs < fireEndMs) {
      lance.phase = 'firing'
      const fireElapsed = lance.elapsedMs - chargeMs
      if (!isReaper && lance.hitBodyIds.size && fireElapsed >= 100 && fireElapsed - dt < 100) {
        this.callbacks.onWeaponImpact?.()
      }

      if (isReaper) {
        const prevAngle = lance.currentAngle ?? lance.sweepStartAngle
        const progress = Math.min(1, fireElapsed / fireMs)
        const nextAngle =
          lance.sweepStartAngle + (lance.sweepEndAngle - lance.sweepStartAngle) * progress
        lance.currentAngle = nextAngle
        this.shakeIntensity = Math.max(this.shakeIntensity, 6)
        this._executeReaperBeamTick(lance, cfg, prevAngle, nextAngle)
      } else {
        this.shakeIntensity = Math.max(this.shakeIntensity, isBoson ? 9.5 : 8.5)
      }

      // 沿光束/扇面高速喷射能量尾迹火花
      const beamAngle = isReaper ? lance.currentAngle : lance.angle
      for (let i = 0; i < 3; i++) {
        let sx = lance.x
        let sy = lance.y
        let vx = 0
        let vy = 0
        if (isBoson) {
          const spread = (this.rng() - 0.5) * GAME_CONFIG.BOSON_HALF_ANGLE * 2
          const a = lance.angle + spread
          const dist = 34 + this.rng() * (GAME_CONFIG.BOSON_RANGE - 40)
          sx = lance.x + Math.cos(a) * dist
          sy = lance.y + Math.sin(a) * dist
          vx = Math.cos(a) * (0.24 + this.rng() * 0.24)
          vy = Math.sin(a) * (0.24 + this.rng() * 0.24)
        } else {
          const dx = Math.cos(beamAngle)
          const dy = Math.sin(beamAngle)
          const nx = -dy
          const ny = dx
          const along = 22 + this.rng() * 520
          const halfW = isReaper ? GAME_CONFIG.REAPER_BEAM_HALF_WIDTH : GAME_CONFIG.LANCE_HALF_WIDTH
          const side = (this.rng() - 0.5) * halfW * 1.3
          sx = lance.x + dx * along + nx * side
          sy = lance.y + dy * along + ny * side
          vx = dx * (0.28 + this.rng() * 0.28) + nx * (this.rng() - 0.5) * 0.14
          vy = dy * (0.28 + this.rng() * 0.28) + ny * (this.rng() - 0.5) * 0.14
        }
        if (sx < -20 || sx > GAME_CONFIG.WORLD_WIDTH + 20 || sy < -20 || sy > GAME_CONFIG.WORLD_HEIGHT + 20) {
          continue
        }
        this.particles.push({
          x: sx,
          y: sy,
          vx,
          vy,
          size: 1.6 + this.rng() * 2.6,
          color: cfg.sparks[Math.floor(this.rng() * cfg.sparks.length)],
          alpha: 1,
          life: 0,
          maxLife: 240 + this.rng() * 180,
          gravity: 0,
        })
      }
      return
    }

    if (lance.elapsedMs < totalMs) {
      if (isReaper && Math.abs(lance.currentAngle - lance.sweepEndAngle) > 1e-4) {
        this._executeReaperBeamTick(lance, cfg, lance.currentAngle, lance.sweepEndAngle)
        lance.currentAngle = lance.sweepEndAngle
      }
      lance.phase = 'fading'
      return
    }

    if (isReaper) this._resolveReaper(lance, cfg)
    else this._executeLanceSweep(lance, cfg)
    if (lance.hitCount) this.callbacks.onWeaponKill?.()

    // 若玻色或收割者设置了连发，立即无缝衔接下一发（收割者交替往返横扫）
    if ((lance.remainingBurst || 0) > 0) {
      const nextOrigin = this.shipBodies.get(lance.originBodyId) || this.findLanceOriginTitan()
      const nextStart = isReaper ? lance.sweepEndAngle : lance.sweepStartAngle
      const nextEnd = isReaper ? lance.sweepStartAngle : lance.sweepEndAngle
      this.activeLance = {
        weaponType: lance.weaponType,
        phase: 'charging',
        elapsedMs: 0,
        originBodyId: nextOrigin ? nextOrigin.id : lance.originBodyId,
        x: nextOrigin ? nextOrigin.position.x : lance.x,
        y: nextOrigin ? nextOrigin.position.y : lance.y,
        angle: lance.angle,
        sweepStartAngle: nextStart,
        sweepEndAngle: nextEnd,
        currentAngle: nextStart,
        hitBodyIds: new Set(),
        factionId: lance.factionId,
        hitCount: 0,
        damagedCount: 0,
        scoreGain: 0,
        fired: false,
        remainingBurst: lance.remainingBurst - 1,
      }
      this.callbacks.onLanceCharge?.({
        weaponType: lance.weaponType,
        factionId: lance.factionId,
        lanceCharges: this.lanceCharges,
      })
      this._emitStateChange()
      return
    }

    this.activeLance = null
    this._emitStateChange()
    this.callbacks.onWeaponResolved?.()
  }

  /** 光束扫过时记录命中，动画结束后统一结算。 */
  _executeReaperBeamTick(lance, cfg, prevAngle, nextAngle) {
    const ox = lance.x
    const oy = lance.y
    const minA = Math.min(prevAngle, nextAngle)
    const maxA = Math.max(prevAngle, nextAngle)
    const halfW = GAME_CONFIG.REAPER_BEAM_HALF_WIDTH


    /** @type {Matter.Body[]} */
    const newlyHit = []
    for (const body of this.shipBodies.values()) {
      if (body.id === lance.originBodyId || lance.hitBodyIds.has(body.id)) continue
      const vx = body.position.x - ox
      const vy = body.position.y - oy
      const dist = Math.hypot(vx, vy)
      if (dist <= 0) continue
      const r = body.circleRadius || getShipConfig(body.plugin.shipTier).radius
      const bodyAngle = Math.atan2(vy, vx)
      // 将角度归一化到与扫射区间最接近的同周期位置
      const midA = (minA + maxA) / 2
      let rel = bodyAngle - midA
      while (rel > Math.PI) rel -= Math.PI * 2
      while (rel < -Math.PI) rel += Math.PI * 2
      const normAngle = midA + rel
      const angularWidth = Math.atan2(halfW + r * 0.65, Math.max(20, dist))
      if (normAngle >= minA - angularWidth && normAngle <= maxA + angularWidth) {
        newlyHit.push(body)
      }
    }

    if (newlyHit.length && !lance.hitBodyIds.size) this.callbacks.onWeaponImpact?.()
    for (const body of newlyHit) lance.hitBodyIds.add(body.id)
  }

  _resolveReaper(lance, cfg) {
    const damage = GAME_CONFIG.REAPER_DAMAGE
    const dx = Math.cos(lance.currentAngle)
    const dy = Math.sin(lance.currentAngle)
    for (const id of lance.hitBodyIds) {
      const body = this.shipBodies.get(id)
      if (!body) continue
      const ship = getShipConfig(body.plugin.shipTier)
      const prevHp = typeof body.plugin.hp === 'number' ? body.plugin.hp : ship.maxHp
      const nextHp = Math.max(0, prevHp - damage)
      body.plugin.hp = nextHp
      body.plugin.maxHp = ship.maxHp
      body.plugin.lastHitAtMs = this.elapsedMs

      if (nextHp <= 0) {
        World.remove(this.matterEngine.world, body)
        this.shipBodies.delete(body.id)
        lance.hitCount += 1

        this._spawnFireworkBurst(body.position.x, body.position.y, 14, cfg.sparks)
        this.shockwaves.push({
          x: body.position.x,
          y: body.position.y,
          radius: ship.radius * 0.4,
          maxRadius: ship.radius * 1.9,
          color: cfg.primary,
          lineWidth: 2.4,
          life: 0,
          maxLife: 360,
        })
        this.floatingTexts.push({
          x: body.position.x,
          y: Math.max(88, body.position.y - ship.radius * 0.25),
          vy: -0.05,
          text: '💥 已击毁',
          color: cfg.primary,
          scale: 0.94,
          life: 0,
          maxLife: 880,
        })
      } else {
        lance.damagedCount += 1
        if (!body.isStatic) {
          Body.setVelocity(body, {
            x: body.velocity.x + dx * 2.2,
            y: body.velocity.y + dy * 2.2,
          })
        }
        this.floatingTexts.push({
          x: body.position.x,
          y: Math.max(88, body.position.y - ship.radius * 0.4),
          vy: -0.04,
          text: `-${damage}`,
          color: '#e2e8f0',
          scale: 0.85,
          life: 0,
          maxLife: 780,
        })
      }
    }

    if (lance.hitCount > 0) {
      this.bannerText = `${cfg.name} · 已清扫 ${lance.hitCount} 艘`
      this.bannerMaxMs = this.bannerLifeMs = 1400
    }
  }

  /** 判断某艘舰船是否处于当前末日武器命中区域（长枪直线走廊 / 玻色 50° 扇形 / 扫射 100° 扇形） */
  isBodyInDoomsdayArea(body, originId, ox, oy, angle, weaponType) {
    if (body.id === originId) return false
    const vx = body.position.x - ox
    const vy = body.position.y - oy
    const r = body.circleRadius || getShipConfig(body.plugin.shipTier).radius

    if (weaponType === 'boson' || weaponType === 'reaper') {
      const dist = Math.hypot(vx, vy)
      const maxRange = weaponType === 'boson' ? GAME_CONFIG.BOSON_RANGE + r * 0.65 : 780
      if (dist <= 0 || dist > maxRange) return false
      let diff = Math.atan2(vy, vx) - angle
      while (diff > Math.PI) diff -= Math.PI * 2
      while (diff < -Math.PI) diff += Math.PI * 2
      const halfAngle =
        weaponType === 'boson' ? GAME_CONFIG.BOSON_HALF_ANGLE : GAME_CONFIG.REAPER_HALF_ANGLE
      const angularAllowance = Math.atan2(r * 0.6, Math.max(24, dist))
      return Math.abs(diff) <= halfAngle + angularAllowance
    }

    const dx = Math.cos(angle)
    const dy = Math.sin(angle)
    const proj = vx * dx + vy * dy
    if (proj <= 0) return false
    const perp = Math.abs(vx * dy - vy * dx)
    return perp <= GAME_CONFIG.LANCE_HALF_WIDTH + r * 0.72
  }

  _executeLanceSweep(lance, cfg) {
    const ox = lance.x
    const oy = lance.y
    const dx = Math.cos(lance.angle)
    const dy = Math.sin(lance.angle)
    const isBoson = lance.weaponType === 'boson'

    /** @type {Matter.Body[]} */
    const targets = []
    for (const body of this.shipBodies.values()) {
      if (lance.hitBodyIds.has(body.id)) {
        targets.push(body)
      }
    }

    let hitCount = 0
    let damagedCount = 0
    let scoreGain = 0

    for (const body of targets) {
      const tier = body.plugin.shipTier
      const ship = getShipConfig(tier)
      const isCapital = tier >= CAPITAL_MIN_TIER
      const damage = isBoson
        ? tier >= TITAN_TIER
          ? GAME_CONFIG.BOSON_TITAN_DAMAGE
          : tier === 9
            ? GAME_CONFIG.BOSON_SUPERCARRIER_DAMAGE
            : isCapital
              ? GAME_CONFIG.BOSON_CAPITAL_DAMAGE
              : GAME_CONFIG.BOSON_SUBCAP_DAMAGE
        : isCapital
          ? GAME_CONFIG.LANCE_CAPITAL_DAMAGE
          : GAME_CONFIG.LANCE_SUBCAP_DAMAGE

      const prevHp = typeof body.plugin.hp === 'number' ? body.plugin.hp : ship.maxHp
      const nextHp = Math.max(0, prevHp - damage)
      body.plugin.hp = nextHp
      body.plugin.maxHp = ship.maxHp
      body.plugin.lastHitAtMs = this.elapsedMs

      if (nextHp <= 0) {
        World.remove(this.matterEngine.world, body)
        this.shipBodies.delete(body.id)
        hitCount += 1

        this._spawnFireworkBurst(body.position.x, body.position.y, isCapital ? 28 : 16, cfg.sparks)
        this.shockwaves.push({
          x: body.position.x,
          y: body.position.y,
          radius: ship.radius * 0.45,
          maxRadius: ship.radius * (isCapital ? 2.5 : 2.1),
          color: cfg.primary,
          lineWidth: isCapital ? 4 : 2.8,
          life: 0,
          maxLife: 480,
        })
        this.floatingTexts.push({
          x: body.position.x,
          y: Math.max(88, body.position.y - ship.radius * 0.3),
          vy: -0.052,
          text: '💥 已击毁',
          color: cfg.primary,
          scale: isCapital ? 1.12 : 0.96,
          life: 0,
          maxLife: 980,
        })
      } else {
        damagedCount += 1
        // 存活目标显示血条并受冲击轻推 + 飘出精准扣血数值
        if (!body.isStatic) {
          const push = isCapital ? 2.2 : 4.2
          Body.setVelocity(body, {
            x: body.velocity.x + dx * push,
            y: body.velocity.y + dy * push,
          })
        }
        this.shockwaves.push({
          x: body.position.x,
          y: body.position.y,
          radius: ship.radius * 0.65,
          maxRadius: ship.radius * 1.45,
          color: cfg.primary,
          lineWidth: 2.4,
          life: 0,
          maxLife: 380,
        })
        const isHeavy = damage >= 500
        this.floatingTexts.push({
          x: body.position.x,
          y: Math.max(88, body.position.y - ship.radius * 0.45),
          vy: -0.044,
          text: isHeavy ? `-${damage} 重创!` : `-${damage}`,
          color: isHeavy ? '#fb7185' : '#bae6fd',
          scale: isHeavy ? 1.12 : 0.9,
          life: 0,
          maxLife: 920,
        })
      }
    }

    lance.hitCount = hitCount
    lance.damagedCount = damagedCount
    lance.scoreGain = 0

    this.flashColor = cfg.primary
    this.flashAlpha = isBoson ? 0.46 : 0.52
    this.shakeIntensity = Math.max(this.shakeIntensity, isBoson ? 20 : 18)
    this.shockwaves.push(
      {
        x: ox,
        y: oy,
        radius: 24,
        maxRadius: isBoson ? 240 : 195,
        color: cfg.core,
        lineWidth: 4.5,
        life: 0,
        maxLife: 560,
      },
      {
        x: ox,
        y: oy,
        radius: 32,
        maxRadius: isBoson ? 320 : 270,
        color: cfg.primary,
        lineWidth: 3.5,
        life: 0,
        maxLife: 680,
      }
    )

    if (hitCount > 0) {
      this.bannerText = `${cfg.name} · 击毁 ${hitCount} 艘`
    } else if (damagedCount > 0) {
      this.bannerText = `${cfg.name} · 重创 ${damagedCount} 艘目标！`
    } else {
      this.bannerText = `${cfg.name} · 撕裂星域！`
    }
    this.bannerMaxMs = 2400
    this.bannerLifeMs = 2400

    this.callbacks.onLanceFire?.({
      weaponType: lance.weaponType,
      factionId: lance.factionId,
      hitCount,
      damagedCount,
      scoreGain,
      lanceCharges: this.lanceCharges,
    })
    this._emitStateChange()
  }

  /**
   * 推进一帧游戏逻辑（固定步长物理 + 实时特效 + 警报与 TiDi 判定）
   * @param {number} realDeltaMs
   */
  step(realDeltaMs) {
    const dt = Math.min(50, Math.max(0, Number.isFinite(realDeltaMs) ? realDeltaMs : 0))
    if (dt === 0) return

    this._updateEffects(dt)
    if (this.isGameOver) return

    this.elapsedMs += dt
    if (this.carrierEnabled) tickCarrier(this, dt)

    if (this.cooldownRemainingMs > 0) {
      this.cooldownRemainingMs = Math.max(0, this.cooldownRemainingMs - dt)
    }
    if (this.shakeCooldownMs > 0) {
      const prevSec = Math.ceil(this.shakeCooldownMs / 1000)
      this.shakeCooldownMs = Math.max(0, this.shakeCooldownMs - dt)
      const nextSec = Math.ceil(this.shakeCooldownMs / 1000)
      if (nextSec !== prevSec) {
        this._emitStateChange()
      }
    }
    if (this.shakeGraceMs > 0) {
      this.shakeGraceMs = Math.max(0, this.shakeGraceMs - dt)
    }
    tickSingleShot(this, dt)
    this._updateActiveLance(dt)
    if (this.isLanceAiming && !this.findLanceOriginTitan()) {
      this.isLanceAiming = false
      this._emitStateChange()
    }

    // 固定步长物理迭代，确保 60Hz / 120Hz / 144Hz 屏幕物理手感完全一致
    this._accumulatorMs += dt
    let steps = 0
    while (this._accumulatorMs >= FIXED_STEP_MS && steps < 4) {
      this._applyTitanMutualGravity()
      Engine.update(this.matterEngine, FIXED_STEP_MS)
      const physDt = FIXED_STEP_MS * (this.matterEngine.timing.timeScale ?? 1)
      for (const body of this.shipBodies.values()) {
        body.plugin.physicsAgeMs = (body.plugin.physicsAgeMs || 0) + physDt
        settleSpin(body, this.elapsedMs - this._lastMotionAtMs >= 1200 && !this.shakeGraceMs)
        // 引力震荡期间启用顶部能量护盾反弹，防止满屏弹射的舰船飞出画面顶部
        if (this.shakeGraceMs > 0 && !body.isStatic) {
          const r = body.circleRadius || getShipConfig(body.plugin.shipTier).radius
          const minY = r + 6
          if (body.position.y < minY) {
            Body.setPosition(body, { x: body.position.x, y: minY })
            if (body.velocity.y < 0) {
              Body.setVelocity(body, {
                x: body.velocity.x * 0.92,
                y: Math.abs(body.velocity.y) * 0.58,
              })
            }
          }
        }
      }
      this._processPendingMerges()
      if (this.isGameOver) return
      this._accumulatorMs -= FIXED_STEP_MS
      steps += 1
    }

    if (this.blackHole?.originId != null) {
      const origin = this.shipBodies.get(this.blackHole.originId)
      if (origin) Object.assign(this.blackHole, origin.position)
    }
    this._evaluateDangerAndTiDi(dt)
  }

  _processPendingMerges() {
    if (this._pendingMergePairs.length === 0) return

    const pairs = this._pendingMergePairs
    this._pendingMergePairs = []
    /** @type {Set<number>} */
    const consumed = new Set()
    let stateMutated = false

    for (const [bodyA, bodyB] of pairs) {
      if (consumed.has(bodyA.id) || consumed.has(bodyB.id)) continue
      if (!this.shipBodies.has(bodyA.id) || !this.shipBodies.has(bodyB.id)) continue

      // 被末日锁定的舰船保持在物理世界，结算前不参与同级合成。
      if ([bodyA,bodyB].some(b => this.singleShots[0]?.targetId === b.id ||
          this.activeLance?.hitBodyIds.has(b.id))) continue
      const tier = bodyA.plugin.shipTier
      if (tier !== bodyB.plugin.shipTier) continue

      consumed.add(bodyA.id)
      consumed.add(bodyB.id)

      const mx = (bodyA.position.x + bodyB.position.x) / 2
      const my = (bodyA.position.y + bodyB.position.y) / 2

      // 移除已合并的两艘旧船
      World.remove(this.matterEngine.world, [bodyA, bodyB])
      this.shipBodies.delete(bodyA.id)
      this.shipBodies.delete(bodyB.id)

      // 连击判定（1.15 秒内连续合成递增连击）
      if (this.elapsedMs - this._lastMergeAtMs <= 1150) {
        this._comboCount += 1
      } else {
        this._comboCount = 1
      }
      this._lastMergeAtMs = this.elapsedMs
      this.mergeCount += 1
      stateMutated = true

      if (tier >= TITAN_TIER) {
        // 两个泰坦相撞：触发终极末日武器超载融合爆炸 + 双倍加分 + 释放空间！
        this._triggerDoomsdayClash(mx, my, bodyA, bodyB)
      } else {
        const newTier = tier + 1
        const newShip = getShipConfig(newTier)
        const spawned = this.spawnShipBody(newTier, mx, my, { isFromMerge: true })
        // 合成瞬间微弱上弹与柔和推力，增强手感
        Body.setVelocity(spawned, {
          x: (bodyA.velocity.x + bodyB.velocity.x) * 0.25,
          y: Math.min(-0.6, (bodyA.velocity.y + bodyB.velocity.y) * 0.2),
        })

        this.score += newShip.score
        const isTitan = newTier === TITAN_TIER

        if (newTier === CAPITAL_MIN_TIER && this.carrierEnabled) {
          const strikeFull = this.strikeCharges >= GAME_CONFIG.MAX_STRIKE_CHARGES
          this.strikeCharges = Math.min(GAME_CONFIG.MAX_STRIKE_CHARGES, this.strikeCharges + 1)
          this.bannerText = strikeFull
            ? `小旗舰就绪 · 无畏炸弹已满（${GAME_CONFIG.MAX_STRIKE_CHARGES}/${GAME_CONFIG.MAX_STRIKE_CHARGES}）快使用`
            : '小旗舰就绪 · 无畏炸弹 +1'
          this.bannerMaxMs = this.bannerLifeMs = 2000
        }
        if (newTier === 9 && this.carrierEnabled) {
          const carrierFull = this.carrierCharges >= GAME_CONFIG.MAX_CARRIER_CHARGES
          this.carrierCharges = Math.min(GAME_CONFIG.MAX_CARRIER_CHARGES, this.carrierCharges + 1)
          this.bannerText = carrierFull
            ? `大航就绪 · 铁骑轰炸已满（${GAME_CONFIG.MAX_CARRIER_CHARGES}/${GAME_CONFIG.MAX_CARRIER_CHARGES}）快使用`
            : '大航就绪 · 铁骑轰炸 +1'
          this.bannerMaxMs = this.bannerLifeMs = 2200
        }
        if (isTitan) {
          const boostEnabled = this._isProductionBoostEnabled()
          const prevProdStage = getProductionStage(this.titanCount, boostEnabled, this.difficultyId)
          this.titanCount += 1
          const nextProdStage = getProductionStage(this.titanCount, boostEnabled, this.difficultyId)
          const prodUpgraded =
            nextProdStage && nextProdStage.stage !== prevProdStage?.stage ? nextProdStage : null
          if (prodUpgraded) {
            this._syncBoardShipRadii()
            if (this.currentTier < prodUpgraded.minTier) {
              this.currentTier = this._pickDropTier()
              this.aimX = this.clampXForTier(this.aimX, this.currentTier)
            }
            if (this.nextTier < prodUpgraded.minTier) {
              this.nextTier = this._pickDropTier()
            }
          }
          const verCfg = getGameVersion(this.versionId)
          const lanceFull =
            verCfg.features.enableTitanWeapons && this.lanceCharges >= GAME_CONFIG.MAX_LANCE_CHARGES
          if (verCfg.features.enableTitanWeapons) {
            this.lanceCharges = Math.min(GAME_CONFIG.MAX_LANCE_CHARGES, this.lanceCharges + 1)
          }
          const shakeEnabled =
            verCfg.features.enableGtfo && getDifficultyMode(this.difficultyId).allowShake
          const shakeFull = shakeEnabled && this.shakeCharges >= GAME_CONFIG.MAX_SHAKE_CHARGES
          if (shakeEnabled) {
            this.shakeCharges = Math.min(GAME_CONFIG.MAX_SHAKE_CHARGES, this.shakeCharges + 1)
          }
          this._spawnTitanCelebration(spawned.position.x, spawned.position.y, lanceFull, prodUpgraded, shakeFull)
          this.callbacks.onTitanForged?.({
            titanCount: this.titanCount,
            score: this.score,
            lanceCharges: this.lanceCharges,
            shakeCharges: this.shakeCharges,
          })
        } else {
          this._spawnMergeEffects(spawned.position.x, spawned.position.y, newTier, newShip.score)
        }

        this.callbacks.onMerge?.({
          newTier,
          scoreDelta: newShip.score,
          combo: this._comboCount,
          isTitan,
        })
        if (this.fleetFull) return this.triggerGameOver()
      }
    }

    if (stateMutated) {
      this._emitStateChange()
    }
  }

  _triggerDoomsdayClash(x, y, bodyA = null, bodyB = null) {
    const titanShip = getShipConfig(TITAN_TIER)
    const bonus = titanShip.score * GAME_CONFIG.TITAN_CLASH_MULTIPLIER
    this.score += bonus
    this.doomsdayCount += 1

    const shipA = bodyA
      ? { x: bodyA.position.x, y: bodyA.position.y, angle: bodyA.angle || 0 }
      : { x: x - 36, y, angle: 0 }
    const shipB = bodyB
      ? { x: bodyB.position.x, y: bodyB.position.y, angle: bodyB.angle || 0 }
      : { x: x + 36, y, angle: Math.PI }

    this.titanFusions.push({
      x,
      y,
      shipA,
      shipB,
      life: 0,
      maxLife: TITAN_FUSION_DURATION_MS,
      detonated: false,
    })

    // 末日武器冲击波轻推周围舰船
    for (const other of this.shipBodies.values()) {
      const dx = other.position.x - x
      const dy = other.position.y - y
      const dist = Math.max(40, Math.hypot(dx, dy))
      const forceMag = Math.min(0.06, 12 / (dist * dist))
      Body.applyForce(other, other.position, {
        x: (dx / dist) * forceMag,
        y: (dy / dist) * forceMag - 0.008,
      })
    }

    this.flashColor = '#fef08a'
    this.flashAlpha = 0.55
    this.shakeIntensity = 12
    this.bannerText = `末日武器超载！+${formatIsk(bonus, { compact: true })}`
    this.bannerMaxMs = 2800
    this.bannerLifeMs = 2800

    for (let i = 0; i < 3; i++) {
      this.shockwaves.push({
        x,
        y,
        radius: 26 + i * 22,
        maxRadius: 280 + i * 65,
        color: i === 1 ? '#38bdf8' : '#facc15',
        lineWidth: 5 - i,
        life: 0,
        maxLife: 760 + i * 160,
      })
    }

    this._spawnFireworkBurst(x, y, 42, ['#fef08a', '#facc15', '#fb923c', '#38bdf8', '#ffffff'])
    this.floatingTexts.push({
      x,
      y: Math.max(120, y - 20),
      vy: -0.055,
      text: `末日武器双倍 +${formatIsk(bonus, { compact: true, withUnit: false })}`,
      color: '#fef08a',
      scale: 1.32,
      life: 0,
      maxLife: 2200,
    })

    this.callbacks.onDoomsday?.({
      scoreDelta: bonus,
      titanCount: this.titanCount,
    })
  }

  _spawnMergeEffects(x, y, tier, scoreDelta) {
    const ship = getShipConfig(tier)
    const particleCount = Math.min(28, 9 + tier * 2)

    this.shockwaves.push({
      x,
      y,
      radius: ship.radius * 0.45,
      maxRadius: ship.radius * 1.9,
      color: ship.shield.rim,
      lineWidth: tier >= 7 ? 3.5 : 2.2,
      life: 0,
      maxLife: 340 + tier * 24,
    })

    for (let i = 0; i < particleCount; i++) {
      const ang = (Math.PI * 2 * i) / particleCount + (this.rng() - 0.5) * 0.4
      const speed = 0.08 + this.rng() * (0.14 + tier * 0.015)
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * speed,
        vy: Math.sin(ang) * speed,
        size: 1.8 + this.rng() * (2.2 + tier * 0.25),
        color: i % 3 === 0 ? '#ffffff' : ship.shield.rim,
        alpha: 1,
        life: 0,
        maxLife: 360 + this.rng() * 260,
        gravity: 0.00018,
      })
    }

    this.floatingTexts.push({
      x,
      y: Math.max(84, y - ship.radius * 0.45),
      vy: -0.048,
      text: `+${formatIsk(scoreDelta, { compact: true, withUnit: false })}`,
      color: tier >= 8 ? '#fde047' : ship.shield.rim,
      scale: tier >= 7 ? 1.12 : 0.96,
      life: 0,
      maxLife: 920,
    })

    if (tier >= 7) {
      this.shakeIntensity = Math.max(this.shakeIntensity, 3 + (tier - 6) * 1.8)
    }
  }

  _spawnTitanCelebration(x, y, lanceFull = false, prodUpgraded = null, shakeFull = false) {
    const titanShip = getShipConfig(TITAN_TIER)
    const verCfg = getGameVersion(this.versionId)
    this.flashColor = '#facc15'
    this.flashAlpha = 0.84
    this.shakeIntensity = 13
    const lancePart = lanceFull
      ? `末日已满（${GAME_CONFIG.MAX_LANCE_CHARGES}/${GAME_CONFIG.MAX_LANCE_CHARGES}）`
      : '末日 +1'
    const shakePart = shakeFull
      ? `振荡已满（${GAME_CONFIG.MAX_SHAKE_CHARGES}/${GAME_CONFIG.MAX_SHAKE_CHARGES}）`
      : '振荡 +1'
    this.bannerText = prodUpgraded
      ? `🏭 ${prodUpgraded.stageName} · 起投升级 ${prodUpgraded.label}`
      : verCfg.features.enableTitanWeapons
        ? `👑 第 ${this.titanCount} 艘泰坦 · ${lancePart} · ${shakePart}`
        : `👑 泰坦装配完成！已合出第 ${this.titanCount} 艘泰坦`
    this.bannerMaxMs = prodUpgraded ? 3400 : 2800
    this.bannerLifeMs = this.bannerMaxMs

    for (let i = 0; i < 3; i++) {
      this.shockwaves.push({
        x,
        y,
        radius: titanShip.radius * (0.45 + i * 0.22),
        maxRadius: titanShip.radius * (2.5 + i * 0.55),
        color: i === 2 ? '#ffffff' : '#facc15',
        lineWidth: 4.5 - i,
        life: 0,
        maxLife: 720 + i * 160,
      })
    }

    // 中心爆发 + 顶部礼花烟花
    const colors = ['#fef08a', '#facc15', '#f59e0b', '#38bdf8', '#ffffff']
    this._spawnFireworkBurst(x, y, 56, colors)
    this._spawnFireworkBurst(GAME_CONFIG.WORLD_WIDTH * 0.24, 150, 26, colors)
    this._spawnFireworkBurst(GAME_CONFIG.WORLD_WIDTH * 0.76, 150, 26, colors)

    this.floatingTexts.push({
      x,
      y: Math.max(118, y - titanShip.radius * 0.5),
      vy: -0.052,
      text: `👑 泰坦 +${formatIsk(titanShip.score, { compact: true, withUnit: false })}`,
      color: '#fef08a',
      scale: 1.35,
      life: 0,
      maxLife: 1950,
    })
  }

  _spawnFireworkBurst(x, y, count, palette) {
    for (let i = 0; i < count; i++) {
      const ang = this.rng() * Math.PI * 2
      const speed = 0.08 + this.rng() * 0.36
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * speed,
        vy: Math.sin(ang) * speed - 0.06,
        size: 2.2 + this.rng() * 3.8,
        color: palette[Math.floor(this.rng() * palette.length)],
        alpha: 1,
        life: 0,
        maxLife: 700 + this.rng() * 680,
        gravity: 0.00028,
      })
    }
  }

  _evaluateDangerAndTiDi(dt) {
    const dangerY = GAME_CONFIG.DANGER_LINE_Y
    const warningY = dangerY + GAME_CONFIG.DANGER_WARNING_MARGIN

    let hasWarning = false
    let hasBreach = false
    this.breachingBodyIds.clear()

    // 引力震荡或长枪末日演出豁免期内不判定警戒线预警/越线报警
    const inGrace = this.shakeGraceMs > 0 || this.lanceGraceMs > 0
    if (!inGrace) {
      for (const body of this.shipBodies.values()) {
        const age = this.elapsedMs - (body.plugin.createdAtMs || 0)
        const physAge = body.plugin.physicsAgeMs ?? age
        // 正在快速向下坠落的舰船不计入警戒线越线（避免同一点高频连投时空中下落触发误报）
        if (!body.isStatic && body.velocity.y > 0.85) continue

        const minCollideAge = body.plugin.isFromMerge ? 380 : 580
        // 子弹时间下：已落地碰撞的舰船仍按真实时间快速参与临界判定；刚投放仍在空中缓降的舰船按物理时长豁免，避免空中误报
        const settled =
          physAge >= GAME_CONFIG.DROP_GRACE_MS ||
          (body.plugin.hasCollided && age >= minCollideAge)
        if (!settled) continue

        const radius = body.circleRadius || getShipConfig(body.plugin.shipTier).radius
        const topEdge = body.position.y - radius

        if (topEdge < dangerY) {
          hasBreach = true
          hasWarning = true
          this.breachingBodyIds.add(body.id)
        } else if (topEdge <= warningY) {
          hasWarning = true
        }
      }
    }

    const prevStatus = this.dangerStatus
    if (inGrace) {
      this.dangerStatus = 'safe'
      this.dangerElapsedMs = 0
    } else if (hasBreach) {
      this.dangerStatus = 'breach'
      if (!this.carrierAim) this.dangerElapsedMs += dt
    } else if (hasWarning) {
      this.dangerStatus = 'warning'
      this.dangerElapsedMs = Math.max(0, this.dangerElapsedMs - dt * 1.4)
    } else {
      this.dangerStatus = 'safe'
      this.dangerElapsedMs = Math.max(0, this.dangerElapsedMs - dt * 2.2)
    }

    // 渐进式时间膨胀（TiDi）判定：按当前版本阈值
    const shipCount = this.shipBodies.size
    const verCfg = getGameVersion(this.versionId)
    const nextTiDi = computeTiDiState(shipCount, this.dangerStatus, verCfg.features.tidiMaxShipCount)

    const prevTiDiActive = this.tidiActive
    const prevTiDiPercent = this.tidiPercent
    this.tidiActive = nextTiDi.active
    this.tidiPercent = nextTiDi.percent
    this.tidiTargetTimeScale = nextTiDi.timeScale
    this.tidiReason = nextTiDi.reason

    // 平滑过渡物理时间流速（避免切档时突兀顿挫，dt=0 如续盘瞬间则直接对齐）
    if (dt === 0) {
      this.matterEngine.timing.timeScale = nextTiDi.timeScale
    } else {
      const currentScale = this.matterEngine.timing.timeScale
      const blend = Math.min(1, dt / 180)
      const nextScale = currentScale + (nextTiDi.timeScale - currentScale) * blend
      this.matterEngine.timing.timeScale =
        Math.abs(nextScale - nextTiDi.timeScale) < 0.005
          ? nextTiDi.timeScale
          : Math.round(nextScale * 1000) / 1000
    }

    const progress = Math.min(1, this.dangerElapsedMs / GAME_CONFIG.GAME_OVER_DELAY_MS)
    if (this.dangerStatus !== 'safe' || prevStatus !== this.dangerStatus) {
      this.callbacks.onDangerTick?.({
        status: this.dangerStatus,
        elapsedMs: this.dangerElapsedMs,
        progress,
      })
    }

    if (
      prevTiDiActive !== this.tidiActive ||
      prevTiDiPercent !== this.tidiPercent ||
      prevStatus !== this.dangerStatus
    ) {
      this._emitStateChange()
    }

    if (this.dangerElapsedMs >= GAME_CONFIG.GAME_OVER_DELAY_MS) {
      this.triggerGameOver()
    }
  }

  get fleetFull() {
    return this.versionId === '2.0' && this.titanCount >= TITAN_FLEET_LIMIT
  }

  /** 战败后通过复制挑战链接触发本局唯一一次复活（清理顶部拥堵常规船、旗舰按吨位沉底重排、其余常规船虫洞重置，并给予 3.5s 警报豁免） */
  revive() {
    if (!this.isGameOver || this.fleetFull || this.reviveUsed) return false
    this.reviveUsed = true
    this.isGameOver = false
    this.isAiming = false
    this.dangerStatus = 'safe'
    this.dangerElapsedMs = 0
    this.breachingBodyIds.clear()
    this.cooldownRemainingMs = 0
    this.shakeGraceMs = Math.max(this.shakeGraceMs, 3500)
    this._lastMotionAtMs = this.elapsedMs

    const W = GAME_CONFIG.WORLD_WIDTH
    const H = GAME_CONFIG.WORLD_HEIGHT
    const clearLineY = GAME_CONFIG.DANGER_LINE_Y + 115
    let clearedCount = 0
    for (const body of [...this.shipBodies.values()]) {
      const tier = body.plugin.shipTier || 0
      const r = body.circleRadius || getShipConfig(tier).radius
      const topEdge = body.position.y - r
      if (tier < CAPITAL_MIN_TIER && topEdge <= clearLineY) {
        World.remove(this.matterEngine.world, body)
        this.shipBodies.delete(body.id)
        clearedCount += 1
        this._spawnFireworkBurst(body.position.x, body.position.y, 12, ['#34d399', '#38bdf8', '#fef08a'])
      }
    }

    // 1. 旗舰（Lv.8～10）按吨位从大到小（泰坦 → 大航 → 小旗舰）从容器底部向上紧凑落位
    const capitals = []
    const subcaps = []
    /** @type {Array<{ x: number, y: number, r: number }>} */
    const occupied = []

    for (const body of this.shipBodies.values()) {
      const tier = body.plugin.shipTier || 0
      const r = body.circleRadius || getShipConfig(tier).radius
      if (tier >= CAPITAL_MIN_TIER) {
        capitals.push(body)
      } else if (body.isStatic) {
        occupied.push({ x: body.position.x, y: body.position.y, r })
      } else {
        subcaps.push(body)
      }
    }

    capitals.sort((a, b) => {
      const tierDiff = (b.plugin.shipTier || 0) - (a.plugin.shipTier || 0)
      if (tierDiff !== 0) return tierDiff
      return a.position.x - b.position.x
    })

    for (const cap of capitals) {
      const tier = cap.plugin.shipTier || CAPITAL_MIN_TIER
      const r = cap.circleRadius || getShipConfig(tier).radius
      const minX = r + 6
      const maxX = Math.max(minX, W - r - 6)
      const bottomY = H - r - 4
      const topLimitY = Math.min(bottomY, GAME_CONFIG.DANGER_LINE_Y + r + 12)
      const origX = cap.position.x

      let bestX = Math.max(minX, Math.min(maxX, origX))
      let bestY = bottomY
      let foundClear = false
      let bestFallbackScore = -Infinity

      for (let cy = bottomY; cy >= topLimitY; cy -= 14) {
        let rowBestX = null
        let rowBestDist = Infinity
        for (let cx = minX; cx <= maxX; cx += 14) {
          let minClear = Infinity
          for (const occ of occupied) {
            const d = Math.hypot(cx - occ.x, cy - occ.y) - (r + occ.r + 2)
            if (d < minClear) minClear = d
          }
          if (minClear >= 0) {
            const distOrig = Math.abs(cx - origX)
            if (distOrig < rowBestDist) {
              rowBestDist = distOrig
              rowBestX = cx
            }
          } else {
            const fallbackScore = cy * 2 + minClear * 6
            if (fallbackScore > bestFallbackScore) {
              bestFallbackScore = fallbackScore
              bestX = cx
              bestY = cy
            }
          }
        }
        if (rowBestX !== null) {
          bestX = rowBestX
          bestY = cy
          foundClear = true
          break
        }
      }

      if (!foundClear) {
        bestX = Math.max(minX, Math.min(maxX, bestX))
        bestY = Math.max(topLimitY, Math.min(bottomY, bestY))
      }

      occupied.push({ x: bestX, y: bestY, r })
      if (!cap.isStatic) {
        settleSpin(cap, false)
        Body.setPosition(cap, { x: bestX, y: bestY })
        Body.setVelocity(cap, { x: 0, y: 0 })
        Body.setAngularVelocity(cap, 0)
      }
      this.shockwaves.push({
        x: bestX,
        y: bestY,
        radius: r * 0.65,
        maxRadius: r * 1.6,
        color: '#facc15',
        lineWidth: 3,
        life: 0,
        maxLife: 540,
      })
    }

    // 2. 其余常规舰船（Lv.0～7）使用引力传输力场振荡器虫洞逻辑重置到旗舰上方空位
    for (const body of subcaps) {
      const tier = body.plugin.shipTier || 0
      const r = body.circleRadius || getShipConfig(tier).radius
      const oldX = body.position.x
      const oldY = body.position.y

      const minX = r + 14
      const maxX = Math.max(minX + 1, W - r - 14)
      const minY = Math.min(H - r - 24, GAME_CONFIG.DANGER_LINE_Y + r + 26)
      const maxY = Math.max(minY + 1, H - r - 18)

      let bestX = oldX
      let bestY = oldY
      let bestScore = -Infinity

      for (let attempt = 0; attempt < 16; attempt++) {
        const cx = minX + this.rng() * (maxX - minX)
        const cy = minY + this.rng() * (maxY - minY)
        let minClearance = Infinity
        for (const occ of occupied) {
          const d = Math.hypot(cx - occ.x, cy - occ.y) - (r + occ.r + 3)
          if (d < minClearance) minClearance = d
        }
        const travelDist = Math.hypot(cx - oldX, cy - oldY)
        const score = (minClearance >= 0 ? 1000 : minClearance * 4) + Math.min(240, travelDist)
        if (score > bestScore) {
          bestScore = score
          bestX = cx
          bestY = cy
        }
        if (minClearance >= 4 && travelDist >= 70) break
      }

      occupied.push({ x: bestX, y: bestY, r })
      settleSpin(body, false)
      Body.setPosition(body, { x: bestX, y: bestY })

      const sizeFactor = Math.max(0.7, 1.12 - tier * 0.05)
      const centerPullX = ((W / 2 - bestX) / (W / 2)) * 3.6
      const vx = (this.rng() - 0.5) * 10 * sizeFactor + centerPullX
      const vy = -(2.8 + this.rng() * 4.2) * sizeFactor
      Body.setVelocity(body, {
        x: Math.max(-10, Math.min(10, vx)),
        y: Math.max(-9, Math.min(-1.5, vy)),
      })
      Body.setAngularVelocity(body, (this.rng() - 0.5) * 0.35)

      this.wormholeBeams.push({
        x1: oldX,
        y1: oldY,
        x2: bestX,
        y2: bestY,
        color: '#38bdf8',
        life: 0,
        maxLife: 540,
      })
    }

    this.flashColor = '#34d399'
    this.flashAlpha = 0.65
    this.shakeIntensity = 8
    this.shockwaves.push({
      x: W / 2,
      y: GAME_CONFIG.DANGER_LINE_Y + 24,
      radius: 20,
      maxRadius: 340,
      color: '#34d399',
      lineWidth: 4,
      life: 0,
      maxLife: 680,
    })
    this.reviveClearedCount = clearedCount
    this.bannerText =
      capitals.length > 0
        ? '克隆体复苏！旗舰沉底重排 · 常规船虫洞重置'
        : clearedCount > 0
          ? `克隆体复苏！已清理顶部 ${clearedCount} 艘舰船（仅限 1 次）`
          : '克隆体复苏！3.5 秒警戒豁免已激活（仅限 1 次）'
    this.bannerMaxMs = this.bannerLifeMs = 2400

    this._evaluateDangerAndTiDi(0)
    this._emitStateChange()
    return true
  }

  /** 判定 Game Over（也可以由调试或极端情况主动调用） */
  triggerGameOver() {
    if (this.isGameOver) return
    this.isGameOver = true
    this.isAiming = false
    this.flashColor = this.fleetFull ? '#facc15' : '#ef4444'
    this.flashAlpha = 0.55
    this.shakeIntensity = 12
    if (this.fleetFull) {
      this.bannerText = `满编 ${TITAN_FLEET_LIMIT} 艘泰坦舰队集结完毕！`
      this.bannerMaxMs = 3000
      this.bannerLifeMs = 3000
      this.victoryFireworksMs = 3000
      this._victoryFireworkAccMs = 0
      // 满编瞬间先在画面中上空连放两朵金色礼花，随后 3 秒冻结期内持续绽放烟花
      this._launchVictoryFirework(GAME_CONFIG.WORLD_WIDTH * 0.34, GAME_CONFIG.WORLD_HEIGHT * 0.3)
      this._launchVictoryFirework(GAME_CONFIG.WORLD_WIDTH * 0.66, GAME_CONFIG.WORLD_HEIGHT * 0.26)
    }
    this._emitStateChange()
    this.callbacks.onGameOver?.(this.getSummary())
  }

  _updateEffects(dt) {
    // 进入武器瞄准时立即显示真实位置，避免点选到动画中的虚影。
    if (this.blackHole) {
      // 瞄准时临时隐藏黑洞以显示真实船位，取消瞄准后恢复黑洞动画；续盘黑洞保持隐藏不重播吸入。
      this.blackHole.hidden = Boolean(this.blackHole.fromSave || this.carrierAim || this.isLanceAiming)
      this.blackHole.life += dt
      if (this.blackHole.life >= this.blackHole.maxLife) {
        this.blackHole = null
        this._emitStateChange()
      }
    }
    for (let i = this.titanFusions.length - 1; i >= 0; i--) {
      const f = this.titanFusions[i]
      f.life += dt
      if (!f.detonated && f.life >= TITAN_FUSION_DETONATE_MS) {
        f.detonated = true
        this.flashColor = '#fef08a'
        this.flashAlpha = Math.max(this.flashAlpha, 0.92)
        this.shakeIntensity = Math.max(this.shakeIntensity, 20)
        this._spawnFireworkBurst(f.x, f.y, 64, ['#ffffff', '#fef08a', '#facc15', '#fb923c', '#38bdf8'])
      }
      if (f.life >= f.maxLife) {
        this.titanFusions.splice(i, 1)
      }
    }
    for (let i = this.cynoStrikes.length - 1; i >= 0; i--) {
      const c = this.cynoStrikes[i]
      c.life += dt
      if (!c.detonated && c.life >= CYNO_STRIKE_DETONATE_MS) {
        c.detonated = true
        this.shakeIntensity = Math.max(this.shakeIntensity, c.hasCapital ? 12 : 6)
        this.flashColor = '#fb923c'
        this.flashAlpha = Math.max(this.flashAlpha, c.hasCapital ? 0.45 : 0.22)
        for (const t of c.targets) {
          this._spawnFireworkBurst(
            t.x,
            t.y,
            c.hasCapital ? 42 : 22,
            ['#ffffff', '#fde047', '#fb923c', '#38bdf8']
          )
        }
        this.callbacks.onWeaponKill?.()
      }
      if (c.life >= c.maxLife) {
        this.cynoStrikes.splice(i, 1)
      }
    }
    if (this.flashAlpha > 0) {
      this.flashAlpha = Math.max(0, this.flashAlpha - dt * 0.0014)
    }
    if (this.shakeIntensity > 0) {
      this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 0.025)
    }
    if (this.bannerLifeMs > 0) {
      this.bannerLifeMs = Math.max(0, this.bannerLifeMs - dt)
    }
    if (this.victoryFireworksMs > 0) {
      this.victoryFireworksMs = Math.max(0, this.victoryFireworksMs - dt)
      this._victoryFireworkAccMs += dt
      while (this._victoryFireworkAccMs >= 260 && this.victoryFireworksMs > 0) {
        this._victoryFireworkAccMs -= 260
        const fx = 56 + Math.random() * (GAME_CONFIG.WORLD_WIDTH - 112)
        const fy = 86 + Math.random() * (GAME_CONFIG.WORLD_HEIGHT * 0.56)
        this._launchVictoryFirework(fx, fy)
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i]
      p.life += dt
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1)
        continue
      }
      p.vy += (p.gravity || 0) * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.alpha = 1 - p.life / p.maxLife
    }

    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const s = this.shockwaves[i]
      s.life += dt
      if (s.life >= s.maxLife) {
        this.shockwaves.splice(i, 1)
        continue
      }
      const t = s.life / s.maxLife
      s.radius = s.radius + (s.maxRadius - s.radius) * Math.min(1, dt * 0.012 + t * 0.06)
    }

    for (let i = this.wormholeBeams.length - 1; i >= 0; i--) {
      const b = this.wormholeBeams[i]
      b.life += dt
      if (b.life >= b.maxLife) {
        this.wormholeBeams.splice(i, 1)
      }
    }

    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i]
      ft.life += dt
      if (ft.life >= ft.maxLife) {
        this.floatingTexts.splice(i, 1)
        continue
      }
      ft.y += ft.vy * dt
    }
  }

  _launchVictoryFirework(x, y) {
    const palettes = [
      ['#ffffff', '#fef08a', '#facc15', '#fb923c'],
      ['#ffffff', '#bae6fd', '#38bdf8', '#818cf8'],
      ['#ffffff', '#fbcfe8', '#f472b6', '#fb7185'],
      ['#ffffff', '#a7f3d0', '#34d399', '#facc15'],
      ['#ffffff', '#e9d5ff', '#c084fc', '#38bdf8'],
    ]
    const colors = palettes[Math.floor(Math.random() * palettes.length)]
    this._spawnFireworkBurst(x, y, 42, colors)
    this.shockwaves.push({
      x,
      y,
      radius: 10,
      maxRadius: 88 + Math.random() * 34,
      color: colors[2],
      lineWidth: 2.6,
      life: 0,
      maxLife: 620,
    })
  }

  /**
   * 泰坦引力潮汐牵引：仅在激活「引力传输力场振荡器」期间对场上 ≥2 艘泰坦施加向心潮汐拉力，
   * 平时不施加被动引力，确保双泰坦可从容并存以切换末日发射位或发动连射。
   */
  _applyTitanMutualGravity() {
    if (!(this.shakeGraceMs > 0 && Boolean(this.blackHole))) return
    /** @type {Matter.Body[]} */
    const titans = []
    for (const body of this.shipBodies.values()) {
      if (!body.isStatic && body.plugin.shipTier >= TITAN_TIER) {
        titans.push(body)
      }
    }
    if (titans.length < 2) return

    const accel = 0.0011
    const yScale = 0.4

    for (let i = 0; i < titans.length; i++) {
      const a = titans[i]
      settleSpin(a, false)
      for (let j = i + 1; j < titans.length; j++) {
        const b = titans[j]
        const dx = b.position.x - a.position.x
        const dy = b.position.y - a.position.y
        const dist = Math.hypot(dx, dy)
        if (dist < 1) continue
        const nx = dx / dist
        const ny = (dy / dist) * yScale
        Body.applyForce(a, a.position, {
          x: a.mass * accel * nx,
          y: a.mass * accel * ny,
        })
        Body.applyForce(b, b.position, {
          x: -b.mass * accel * nx,
          y: -b.mass * accel * ny,
        })
      }
    }
  }

  /** 获取当前运行状态快照（供 HUD 同步） */
  getSnapshot() {
    let subcapCount = 0
    let titanOnBoardCount = 0
    for (const body of this.shipBodies.values()) {
      const tier = body.plugin.shipTier || 0
      if (!body.isStatic && tier < CAPITAL_MIN_TIER) {
        subcapCount += 1
      } else if (!body.isStatic && tier >= TITAN_TIER) {
        titanOnBoardCount += 1
      }
    }
    const verCfg = getGameVersion(this.versionId)
    const allowShake = Boolean(
      verCfg.features.enableGtfo && getDifficultyMode(this.difficultyId).allowShake
    )
    const enableTitanWeapons = Boolean(verCfg.features.enableTitanWeapons)
    return {
      versionId: verCfg.id,
      versionTag: verCfg.tag,
      versionShortTag: verCfg.shortTag,
      isLegacyVersion: verCfg.isLegacy,
      difficultyId: this.difficultyId,
      score: this.score,
      titanCount: this.titanCount,
      doomsdayCount: this.doomsdayCount,
      maxTier: this.maxTier,
      currentTier: this.currentTier,
      nextTier: this.nextTier,
      shipCount: this.shipBodies.size,
      subcapCount,
      dangerStatus: this.dangerStatus,
      dangerProgress: Math.min(1, this.dangerElapsedMs / GAME_CONFIG.GAME_OVER_DELAY_MS),
      tidiActive: this.tidiActive,
      tidiPercent: this.tidiPercent,
      tidiReason: this.tidiReason,
      timeScale: this.matterEngine?.timing?.timeScale ?? 1,
      targetTimeScale: this.tidiTargetTimeScale,
      allowShake,
      shakeCharges: allowShake ? this.shakeCharges : 0,
      shakeCooldownMs: this.shakeCooldownMs,
      shakeGraceMs: this.shakeGraceMs,
      shakeActive: Boolean(this.blackHole),
      shakeReady:
        allowShake &&
        this.shakeCharges > 0 &&
        this.shakeCooldownMs <= 0 &&
        !this.blackHole &&
        (subcapCount > 0 || titanOnBoardCount >= 2) &&
        !this.isGameOver,
      lanceCharges: enableTitanWeapons ? this.lanceCharges : 0,
      hasTitanOnBoard: Boolean(this.findLanceOriginTitan()),
      strikeCharges: this.strikeCharges,
      carrierCharges: this.carrierCharges,
      carrierCooldown: this.carrierCooldown,
      carrierEnabled: this.carrierEnabled,
      isLanceAiming: enableTitanWeapons && this.isLanceAiming,
      lanceAimWeapon: this.lanceAimWeapon,
      lanceActive: Boolean(this.activeLance || this.singleShots.length),
      activeWeaponType: this.activeLance?.weaponType || null,
      lanceReady:
        enableTitanWeapons &&
        this.lanceCharges > 0 &&
        Boolean(this.findLanceOriginTitan()) &&
        !this.activeLance && !this.singleShots.length &&
        !this.isGameOver,
      productionStage: getProductionStage(
        this.titanCount,
        this._isProductionBoostEnabled(),
        this.difficultyId,
      ),
      isGameOver: this.isGameOver,
      reviveUsed: this.reviveUsed,
      canRevive: this.isGameOver && !this.fleetFull && !this.reviveUsed,
    }
  }

  /** 获取结算战报摘要 */
  getSummary() {
    const highestShip = getShipConfig(this.maxTier)
    const verCfg = getGameVersion(this.versionId)
    return {
      versionId: verCfg.id,
      versionTag: verCfg.tag,
      difficultyId: this.difficultyId,
      score: this.score,
      titanCount: this.titanCount,
      doomsdayCount: this.doomsdayCount,
      maxTier: this.maxTier,
      fleetFull: this.fleetFull,
      reviveUsed: this.reviveUsed,
      isCheatRun: this.isCheatRun,
      maxShipName: highestShip.name,
      runId: this.runId,
      dropCount: this.dropCount,
      mergeCount: this.mergeCount,
      durationMs: Math.round(this.elapsedMs),
    }
  }

  /**
   * 导出当前局中完整快照（用于 localStorage 自动存盘 / 断点续玩）
   * 若尚未投放任何舰船、场上无船或已结束，则返回 null。
   */
  exportSaveState() {
    if (this.isGameOver || this.dropCount <= 0 || (!this.reviveUsed && this.shipBodies.size === 0)) {
      return null
    }
    const round2 = (n) => Math.round(n * 100) / 100
    const ships = []
    const ids = [...this.shipBodies.keys()]
    const lance = this.activeLance
    for (const body of this.shipBodies.values()) {
      ships.push({
        tier: body.plugin.shipTier,
        bombHit: this.carrierAction?.damaged?.has(body),
        hp: typeof body.plugin.hp === 'number' ? Math.round(body.plugin.hp) : undefined,
        x: round2(body.position.x),
        y: round2(body.position.y),
        angle: round2(body.angle),
        vx: round2(body.velocity.x),
        vy: round2(body.velocity.y),
      })
    }
    return {
      version: 1,
      runId: this.runId,
      shakeGraceMs: this.shakeGraceMs,
      versionId: this.versionId,
      difficultyId: this.difficultyId,
      score: Math.round(this.score),
      titanCount: this.titanCount,
      doomsdayCount: this.doomsdayCount,
      dropCount: this.dropCount,
      mergeCount: this.mergeCount,
      maxTier: this.maxTier,
      currentTier: this.currentTier,
      nextTier: this.nextTier,
      aimX: round2(this.aimX),
      elapsedMs: Math.round(this.elapsedMs),
      shakeCooldownMs: Math.round(this.shakeCooldownMs),
      transportRemainingMs: this.blackHole ? this.blackHole.maxLife - this.blackHole.life : 0,
      shakeCharges: this.shakeCharges,
      isCheatRun: this.isCheatRun,
      strikeCharges: this.strikeCharges,
      carrierCharges: this.carrierCharges,
      carrierCooldown: this.carrierCooldown,
      carrierAction: this.carrierAction && { ...this.carrierAction, damaged: undefined },
      lanceCharges: this.lanceCharges,
      singleShots: this.singleShots.map(shot => ({
        ...shot, from: { ...shot.from }, to: { ...shot.to },
        originId: ids.indexOf(shot.originId), targetId: ids.indexOf(shot.targetId),
      })),
      activeLance: lance && { ...lance, originBodyId: ids.indexOf(lance.originBodyId),
        hitBodyIds: [...lance.hitBodyIds].map(id => ids.indexOf(id)) },
      lanceGraceMs: this.lanceGraceMs,
      reviveUsed: this.reviveUsed,
      ships,
      savedAt: new Date().toISOString(),
    }
  }

  /**
   * 从已存盘快照无损恢复对局（遇到损坏/过期结构时返回 false 并自动维持干净新局）
   * @param {any} state
   * @returns {boolean}
   */
  importSaveState(state) {
    if (!state || typeof state !== 'object' || state.version !== 1) return false
    if (!Array.isArray(state.ships) || (!state.reviveUsed && state.ships.length === 0) || state.ships.length > 90) {
      return false
    }

    const diffMode = getDifficultyMode(state.difficultyId)
    const validShips = []
    for (const item of state.ships) {
      if (!item || typeof item !== 'object') return false
      const tier = Math.floor(Number(item.tier))
      const x = Number(item.x)
      const y = Number(item.y)
      if (
        !Number.isInteger(tier) ||
        tier < 0 ||
        tier >= SHIPS.length ||
        !Number.isFinite(x) ||
        !Number.isFinite(y)
      ) {
        return false
      }
      validShips.push({
        bombHit: item.bombHit === true,
        tier,
        hp: Number.isFinite(Number(item.hp)) ? Number(item.hp) : undefined,
        x,
        y,
        angle: Number.isFinite(Number(item.angle)) ? Number(item.angle) : 0,
        vx: Number.isFinite(Number(item.vx)) ? Number(item.vx) : 0,
        vy: Number.isFinite(Number(item.vy)) ? Number(item.vy) : 0,
      })
    }

    // 先重置物理世界到对应难度与版本
    const verId = getGameVersion(state.versionId || this.versionId).id
    this.reset(diffMode.id, verId)
    if (typeof state.runId === 'string' && state.runId.length > 0 && state.runId.length <= 80) {
      this.runId = state.runId
    }
    this.shakeGraceMs = Math.max(0, Math.min(3500, Number(state.shakeGraceMs) || 0))
    const remaining = state.transportRemainingMs
    if (this.carrierEnabled && Number.isFinite(remaining) && remaining > 0 && remaining <= TRANSPORT_MS) {
      // 船位已经完成重排，续盘只恢复剩余计时，不重播吸入或再次移动舰船。
      this.blackHole = { hidden: true, fromSave: true, life: TRANSPORT_MS - remaining, maxLife: TRANSPORT_MS,
        arrivals: [], newDrops: new Set(), x: 0, y: 0, originId: null }
    }

    this.score = Math.max(0, Math.round(Number(state.score) || 0))
    this.titanCount = Math.max(0, Math.floor(Number(state.titanCount) || 0))
    this.doomsdayCount = Math.max(0, Math.floor(Number(state.doomsdayCount) || 0))
    this.dropCount = Math.max(1, Math.floor(Number(state.dropCount) || validShips.length))
    this.mergeCount = Math.max(0, Math.floor(Number(state.mergeCount) || 0))
    this.elapsedMs = Math.max(0, Math.round(Number(state.elapsedMs) || 0))

    const prodStage = getProductionStage(
      this.titanCount,
      this._isProductionBoostEnabled(),
      this.difficultyId,
    )
    const minDrop = prodStage ? prodStage.minTier : diffMode.minDropTier
    const maxDrop = prodStage ? prodStage.maxTier : diffMode.maxDropTier
    const clampDropTier = (rawTier) => {
      const t = Math.floor(Number(rawTier))
      if (Number.isInteger(t) && t >= minDrop && t <= maxDrop) {
        return t
      }
      return this._pickDropTier()
    }
    this.currentTier = clampDropTier(state.currentTier)
    this.nextTier = clampDropTier(state.nextTier)
    this.aimX = this.clampXForTier(
      Number.isFinite(Number(state.aimX)) ? Number(state.aimX) : GAME_CONFIG.WORLD_WIDTH / 2,
      this.currentTier
    )

    let highestTier = Math.max(diffMode.minDropTier, Math.min(SHIPS.length - 1, Math.floor(Number(state.maxTier) || 0)))
    const damaged = new Set()
    for (const s of validShips) {
      const body = this.spawnShipBody(s.tier, s.x, s.y, { isFromMerge: true, hp: s.hp })
      if (s.bombHit) damaged.add(body)
      Body.setAngle(body, s.angle)
      // 恢复时轻度衰减初速度，避免棋盘瞬间弹跳
      Body.setVelocity(body, {
        x: Math.max(-4, Math.min(4, s.vx * 0.25)),
        y: Math.max(-4, Math.min(4, s.vy * 0.25)),
      })
      body.plugin.createdAtMs = this.elapsedMs - GAME_CONFIG.DROP_GRACE_MS
      body.plugin.physicsAgeMs = GAME_CONFIG.DROP_GRACE_MS
      body.plugin.hasCollided = true
      if (s.tier > highestTier) highestTier = s.tier
    }

    this.maxTier = highestTier
    this.cooldownRemainingMs = 0
    this.shakeCooldownMs = 0
    if (typeof state.shakeCharges === 'number' && Number.isFinite(state.shakeCharges)) {
      this.shakeCharges = Math.min(
        GAME_CONFIG.MAX_SHAKE_CHARGES,
        Math.max(0, Math.floor(state.shakeCharges)),
      )
    }
    if (this.carrierEnabled) {
      this.strikeCharges = Number.isSafeInteger(state.strikeCharges)
        ? Math.min(GAME_CONFIG.MAX_STRIKE_CHARGES, Math.max(0, state.strikeCharges))
        : 0
      this.carrierCharges = Math.min(
        GAME_CONFIG.MAX_CARRIER_CHARGES,
        Math.max(0, Math.floor(Number(state.carrierCharges) || 0)),
      )
      const action = state.carrierAction
      if (action && action.kind === 'bomb' &&
          [action.x, action.y, action.origin?.x, action.origin?.y, action.elapsed].every(Number.isFinite) &&
          action.elapsed >= 0 && action.elapsed < weapons[action.kind].duration &&
          Number.isInteger(action.impacts) && action.impacts >= 0 && action.impacts <= 6) {
        const remainingBurst = Number.isInteger(action.remainingBurst)
          ? Math.max(0, Math.min(GAME_CONFIG.MAX_CARRIER_CHARGES - 1, action.remainingBurst))
          : 0
        this.carrierAction = { ...action, remainingBurst, damaged }
      }
      this.carrierCooldown = Math.min(5000, Math.max(0, Number(state.carrierCooldown) || 0))
    }
    this.lanceCharges = Math.min(
      GAME_CONFIG.MAX_LANCE_CHARGES,
      Math.max(0, Math.floor(Number(state.lanceCharges) || 0)),
    )
    this.reviveUsed = Boolean(state.reviveUsed)
    this.isCheatRun = Boolean(state.isCheatRun)
    // Matter 在续盘时分配新 ID，按存档中的舰船顺序重建未结算的命中关系。
    if (getGameVersion(this.versionId).features.enableTitanWeapons) {
      const bodies = [...this.shipBodies.values()]
      const shots = Array.isArray(state.singleShots) ? state.singleShots : [state.singleShot]
      const lance = state.activeLance
      for (const shot of shots.slice(0, GAME_CONFIG.MAX_LANCE_CHARGES)) {
        const target = bodies[shot?.targetId]
        if (!target || target.plugin.shipTier < CAPITAL_MIN_TIER ||
            ![shot.age, shot.from?.x, shot.from?.y].every(Number.isFinite) ||
            shot.age >= SINGLE_DURATION || shot.age < -(GAME_CONFIG.MAX_LANCE_CHARGES - 1) * SINGLE_BURST_INTERVAL_MS) continue
        this.singleShots.push({ ...shot, from: { ...shot.from }, to: { ...target.position },
          radius: target.circleRadius, originId: bodies[shot.originId]?.id, targetId: target.id })
      }
      let graceLimit = this.singleShots.length
        ? SINGLE_DURATION - this.singleShots[this.singleShots.length - 1].age : 600
      if (!this.singleShots.length && lance && ['lance','boson','reaper'].includes(lance.weaponType) &&
          Array.isArray(lance.hitBodyIds) && lance.elapsedMs >= 0 && lance.elapsedMs < lanceTiming(lance.weaponType).totalMs &&
          [lance.x,lance.y,lance.elapsedMs,lance.angle,lance.sweepStartAngle,lance.sweepEndAngle,lance.currentAngle].every(Number.isFinite)) {
        const remainingBurst = lance.weaponType !== 'lance' && Number.isInteger(lance.remainingBurst)
          ? Math.max(0, Math.min(GAME_CONFIG.MAX_LANCE_CHARGES - 1, lance.remainingBurst)) : 0
        graceLimit = lanceTiming(lance.weaponType).totalMs * (1 + remainingBurst) - lance.elapsedMs + 600
        this.activeLance = { ...lance, remainingBurst, originBodyId: bodies[lance.originBodyId]?.id,
          hitBodyIds: new Set(lance.hitBodyIds.map(i => bodies[i]?.id).filter(Number.isInteger)) }
      }
      this.lanceGraceMs = Math.min(graceLimit, Math.max(0, Number(state.lanceGraceMs) || 0))
    }
    // 续盘瞬间清零越线累计计时，留给玩家完整的反应时间
    this.dangerElapsedMs = 0
    if (this.fleetFull) {
      this.titanCount = TITAN_FLEET_LIMIT
      this.triggerGameOver()
      return true
    }
    this._evaluateDangerAndTiDi(0)
    this._emitStateChange()
    return true
  }

  /** 作弊模式：手动跳转本局泰坦波次（0～255），自动同步对应产能跃升阶段与待投槽 */
  applyCheatWave(targetTitans) {
    if (this.isGameOver) return false
    const clamped = Math.max(0, Math.min(TITAN_FLEET_LIMIT - 1, Math.floor(Number(targetTitans) || 0)))
    this.isCheatRun = true
    this.titanCount = clamped
    if (clamped > 0) {
      this.maxTier = Math.max(this.maxTier, TITAN_TIER)
    }
    this._syncBoardShipRadii()
    this.currentTier = this._pickDropTier()
    this.nextTier = this._pickDropTier()
    this.aimX = this.clampXForTier(this.aimX, this.currentTier)
    const stage = getProductionStage(
      this.titanCount,
      this._isProductionBoostEnabled(),
      this.difficultyId,
    )
    this.bannerText = stage
      ? `🔧 波次 ${clamped} · ${stage.stageName} Lv.${stage.minTier}～${stage.maxTier}`
      : `🔧 波次已设为 ${clamped} 艘泰坦`
    this.bannerMaxMs = this.bannerLifeMs = 2400
    this._emitStateChange()
    return true
  }

  /** 作弊模式：一键补满全部主动技能充能并清空冷却 */
  cheatRefillSkills() {
    if (this.isGameOver) return false
    this.isCheatRun = true
    const verCfg = getGameVersion(this.versionId)
    if (this.carrierEnabled) {
      this.strikeCharges = GAME_CONFIG.MAX_STRIKE_CHARGES
      this.carrierCharges = GAME_CONFIG.MAX_CARRIER_CHARGES
      this.carrierCooldown = 0
    }
    if (verCfg.features.enableTitanWeapons) {
      this.lanceCharges = GAME_CONFIG.MAX_LANCE_CHARGES
    }
    if (verCfg.features.enableGtfo && getDifficultyMode(this.difficultyId).allowShake) {
      this.shakeCharges = GAME_CONFIG.MAX_SHAKE_CHARGES
      this.shakeCooldownMs = 0
    }
    this.bannerText = '🔧 作弊模式 · 全部技能充能已补满'
    this.bannerMaxMs = this.bannerLifeMs = 1800
    this._emitStateChange()
    return true
  }

  /** 作弊模式：在安全区空投指定等级舰船（用于快速体验合成/双泰坦/满编） */
  cheatSpawnShip(tier, x = GAME_CONFIG.WORLD_WIDTH / 2, y = GAME_CONFIG.DANGER_LINE_Y + 120) {
    if (this.isGameOver) return null
    const safeTier = Math.max(0, Math.min(SHIPS.length - 1, Math.floor(Number(tier) || 0)))
    this.isCheatRun = true
    this.dropCount = Math.max(1, this.dropCount + 1)
    this.maxTier = Math.max(this.maxTier, safeTier)
    const body = this.spawnShipBody(safeTier, x, y, { isFromMerge: true })
    this._lastMotionAtMs = this.elapsedMs
    this._emitStateChange()
    return body
  }

  _emitStateChange() {
    this.callbacks.onStateChange?.(this.getSnapshot())
  }
}
