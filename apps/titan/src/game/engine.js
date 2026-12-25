/**
 * 《合成大泰坦》核心物理与规则引擎（基于 Matter.js）
 *
 * 负责：
 * - 圆形力场刚体物理碰撞、弹跳与堆叠
 * - 11 级舰船合成链路、泰坦诞生特效事件、双泰坦末日武器超载爆炸
 * - 投放冷却（0.5s）、低结构警报与 2.5s 越线 Game Over 判定
 * - EVE 特色 10% 时间膨胀（TiDi）彩蛋（>18 艘或濒临警戒线时降速至 timeScale = 0.75）
 * - 视觉特效数据队列（粒子、冲击波、飘字、金闪、震屏）
 *
 * 注：本模块保持与 DOM 渲染解耦，便于在 Vitest 中直接进行确定性物理与规则回归测试。
 */
import Matter from 'matter-js'
import {
  DEFAULT_DIFFICULTY_ID,
  GAME_CONFIG,
  SHIPS,
  TITAN_TIER,
  computeTiDiState,
  getDifficultyMode,
  getShipConfig,
  pickRandomDropTier,
} from '../config/ships.js'
import { formatIsk } from '../utils/format.js'

const { Engine, World, Bodies, Body, Events } = Matter

const FIXED_STEP_MS = 1000 / 60
const WALL_THICKNESS = 80

export class TitanDropEngine {
  /**
   * @param {{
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

    this.matterEngine = null
    /** @type {Matter.Body[]} */
    this.walls = []
    /** @type {Map<number, Matter.Body>} */
    this.shipBodies = new Map()
    /** @type {Array<[Matter.Body, Matter.Body]>} */
    this._pendingMergePairs = []

    this.reset(this.difficultyId)
  }

  /** 切换难度模式并重置对局 */
  setDifficulty(difficultyId) {
    this.difficultyId = getDifficultyMode(difficultyId).id
    this.reset(this.difficultyId)
  }

  /** 重置一整局游戏状态 */
  reset(difficultyId = this.difficultyId) {
    this.difficultyId = getDifficultyMode(difficultyId).id
    const diffMode = getDifficultyMode(this.difficultyId)
    if (this.matterEngine) {
      Events.off(this.matterEngine)
      World.clear(this.matterEngine.world, false)
      Engine.clear(this.matterEngine)
    }

    this.matterEngine = Engine.create({
      gravity: { x: 0, y: 1.55, scale: 0.001 },
      positionIterations: 8,
      velocityIterations: 6,
      constraintIterations: 2,
    })
    this.matterEngine.timing.timeScale = 1

    const W = GAME_CONFIG.WORLD_WIDTH
    const H = GAME_CONFIG.WORLD_HEIGHT
    const T = WALL_THICKNESS
    const wallOpts = {
      isStatic: true,
      restitution: 0.14,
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
    this.dropCount = 0
    this.mergeCount = 0
    this.maxTier = diffMode.minDropTier

    // 投放与瞄准状态
    this.currentTier = pickRandomDropTier(this.rng, this.difficultyId)
    this.nextTier = pickRandomDropTier(this.rng, this.difficultyId)
    this.aimX = W / 2
    this.isAiming = false
    this.cooldownRemainingMs = 0
    this.shakeCooldownMs = 0
    this.shakeCount = 0
    this._shakeDirection = 1

    // 连击与计时器
    this.elapsedMs = 0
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

    // 视觉特效池
    /** @type {Array<{ x: number, y: number, vx: number, vy: number, size: number, color: string, alpha: number, life: number, maxLife: number, gravity?: number }>} */
    this.particles = []
    /** @type {Array<{ x: number, y: number, radius: number, maxRadius: number, color: string, lineWidth: number, life: number, maxLife: number }>} */
    this.shockwaves = []
    /** @type {Array<{ x: number, y: number, vy: number, text: string, color: string, scale: number, life: number, maxLife: number }>} */
    this.floatingTexts = []
    this.flashAlpha = 0
    this.flashColor = '#facc15'
    this.shakeIntensity = 0
    this.bannerText = ''
    this.bannerLifeMs = 0
    this.bannerMaxMs = 2200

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

        if (tierA !== undefined) bodyA.plugin.hasCollided = true
        if (tierB !== undefined) bodyB.plugin.hasCollided = true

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
    const clampedX = this.clampXForTier(x, tier)
    const clampedY = Math.max(
      ship.radius + 4,
      Math.min(GAME_CONFIG.WORLD_HEIGHT - ship.radius - 2, y)
    )

    const body = Bodies.circle(clampedX, clampedY, ship.radius, {
      restitution: 0.18,
      friction: 0.34,
      frictionStatic: 0.5,
      frictionAir: 0.008,
      density: 0.0016 + tier * 0.00018,
      slop: 0.02,
      label: `ship-${ship.id}`,
      plugin: {
        shipTier: tier,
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

  /** 将 X 坐标安全限制在物理容器两侧护盾边界内 */
  clampXForTier(x, tier = this.currentTier) {
    const ship = getShipConfig(tier)
    const margin = ship.radius + 4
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
    if (this.isGameOver || this.cooldownRemainingMs > 0) {
      return null
    }

    if (typeof overrideX === 'number' && Number.isFinite(overrideX)) {
      this.aimX = this.clampXForTier(overrideX, this.currentTier)
    } else {
      this.aimX = this.clampXForTier(this.aimX, this.currentTier)
    }

    const tier = this.currentTier
    const ship = getShipConfig(tier)
    const spawnY = Math.max(GAME_CONFIG.SPAWN_Y, ship.radius + 6)
    const body = this.spawnShipBody(tier, this.aimX, spawnY, { isFromMerge: false })

    // 给予极轻微的随机角速度，让圆球下落堆叠更有自然手感
    Body.setAngularVelocity(body, (this.rng() - 0.5) * 0.03)

    this.dropCount += 1
    this.cooldownRemainingMs = GAME_CONFIG.DROP_COOLDOWN_MS

    // 投放时增加基础舰体估值（逃生舱 100 万起步，高阶投放对应微幅提升）
    this.score += Math.round(ship.score * 0.25)

    this.currentTier = this.nextTier
    this.nextTier = pickRandomDropTier(this.rng, this.difficultyId)
    this.aimX = this.clampXForTier(this.aimX, this.currentTier)

    this.callbacks.onDrop?.(tier)
    this._emitStateChange()
    return body
  }

  /**
   * 计算当前瞄准垂直激光线的预测落点 Y（供渲染器绘制精准辅助线）
   */
  computeDropPreviewY() {
    const ship = getShipConfig(this.currentTier)
    const r = ship.radius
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
   * 简单版专属「摇一摇」：对星域内所有舰船施加受控的引力波震荡，帮助卡缝小船弹起促成连消
   * - 仅允许 `allowShake: true` 的难度且冷却结束、场上有船时触发
   * - 按舰船高度与等级智能限幅，防止顶部舰船被直接甩飞出界
   * @returns {boolean} 是否成功触发
   */
  triggerShake() {
    const diffMode = getDifficultyMode(this.difficultyId)
    if (
      !diffMode.allowShake ||
      this.isGameOver ||
      this.shakeCooldownMs > 0 ||
      this.shipBodies.size === 0
    ) {
      return false
    }

    const dir = this._shakeDirection
    this._shakeDirection = -dir

    for (const body of this.shipBodies.values()) {
      if (body.isStatic) continue
      const tier = body.plugin.shipTier || 0
      // 小船更容易被抖出缝隙，旗舰稳重微晃；靠近警戒线的船大幅抑制向上速度防误爆
      const sizeFactor = Math.max(0.45, 1.15 - tier * 0.065)
      const nearTopDamp =
        body.position.y < GAME_CONFIG.DANGER_LINE_Y + 95 ? 0.35 : 1.0
      const vx = dir * (2.6 + this.rng() * 2.2) * sizeFactor + (this.rng() - 0.5) * 1.4
      const vy = -(3.4 + this.rng() * 2.2) * sizeFactor * nearTopDamp

      Body.setVelocity(body, {
        x: Math.max(-7, Math.min(7, body.velocity.x * 0.4 + vx)),
        y: Math.max(-6.8, Math.min(4, body.velocity.y * 0.3 + vy)),
      })
      Body.setAngularVelocity(body, dir * (0.06 + this.rng() * 0.08))
    }

    // 摇一摇时略微缓解越线计时，避免抖动瞬间误判爆蛋
    this.dangerElapsedMs = Math.max(0, this.dangerElapsedMs - 450)
    this.shakeCooldownMs = GAME_CONFIG.SHAKE_COOLDOWN_MS
    this.shakeCount += 1

    // 视觉引力波特效 + 震屏反馈
    this.shakeIntensity = Math.max(this.shakeIntensity, 10)
    this.shockwaves.push({
      x: GAME_CONFIG.WORLD_WIDTH / 2,
      y: GAME_CONFIG.WORLD_HEIGHT * 0.68,
      radius: 28,
      maxRadius: 290,
      color: '#34d399',
      lineWidth: 3.5,
      life: 0,
      maxLife: 480,
    })
    this.floatingTexts.push({
      x: GAME_CONFIG.WORLD_WIDTH / 2,
      y: GAME_CONFIG.DANGER_LINE_Y + 56,
      vy: -0.04,
      text: '📳 引力震荡！',
      color: '#6ee7b7',
      scale: 1.08,
      life: 0,
      maxLife: 880,
    })

    this.callbacks.onShake?.({ shakeCount: this.shakeCount })
    this._emitStateChange()
    return true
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

    // 固定步长物理迭代，确保 60Hz / 120Hz / 144Hz 屏幕物理手感完全一致
    this._accumulatorMs += dt
    let steps = 0
    while (this._accumulatorMs >= FIXED_STEP_MS && steps < 4) {
      Engine.update(this.matterEngine, FIXED_STEP_MS)
      const physDt = FIXED_STEP_MS * (this.matterEngine.timing.timeScale ?? 1)
      for (const body of this.shipBodies.values()) {
        body.plugin.physicsAgeMs = (body.plugin.physicsAgeMs || 0) + physDt
      }
      this._processPendingMerges()
      this._accumulatorMs -= FIXED_STEP_MS
      steps += 1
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
        // 两个泰坦相撞：触发终极末日武器超载爆炸 + 双倍加分 + 释放空间！
        this._triggerDoomsdayClash(mx, my)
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

        if (isTitan) {
          this.titanCount += 1
          this._spawnTitanCelebration(spawned.position.x, spawned.position.y)
          this.callbacks.onTitanForged?.({
            titanCount: this.titanCount,
            score: this.score,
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
      }
    }

    if (stateMutated) {
      this._emitStateChange()
    }
  }

  _triggerDoomsdayClash(x, y) {
    const titanShip = getShipConfig(TITAN_TIER)
    const bonus = titanShip.score * GAME_CONFIG.TITAN_CLASH_MULTIPLIER
    this.score += bonus
    this.doomsdayCount += 1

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
    this.flashAlpha = 0.92
    this.shakeIntensity = 16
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

    this._spawnFireworkBurst(x, y, 72, ['#fef08a', '#facc15', '#fb923c', '#38bdf8', '#ffffff'])
    this.floatingTexts.push({
      x,
      y: Math.max(120, y - 20),
      vy: -0.055,
      text: `末日武器双倍 +${formatIsk(bonus, { compact: true, withUnit: false })}`,
      color: '#fef08a',
      scale: 1.32,
      life: 0,
      maxLife: 1900,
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

  _spawnTitanCelebration(x, y) {
    const titanShip = getShipConfig(TITAN_TIER)
    this.flashColor = '#facc15'
    this.flashAlpha = 0.84
    this.shakeIntensity = 13
    this.bannerText = `泰坦装配完成！已合出第 ${this.titanCount} 艘泰坦`
    this.bannerMaxMs = 2800
    this.bannerLifeMs = 2800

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

    for (const body of this.shipBodies.values()) {
      const age = this.elapsedMs - (body.plugin.createdAtMs || 0)
      const physAge = body.plugin.physicsAgeMs ?? age
      // 子弹时间下：已落地碰撞的舰船仍按真实时间快速参与临界判定；刚投放仍在空中缓降的舰船按物理时长豁免，避免空中误报
      const settled =
        physAge >= GAME_CONFIG.DROP_GRACE_MS ||
        (body.plugin.hasCollided && age >= 380)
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

    const prevStatus = this.dangerStatus
    if (hasBreach) {
      this.dangerStatus = 'breach'
      this.dangerElapsedMs += dt
    } else if (hasWarning) {
      this.dangerStatus = 'warning'
      this.dangerElapsedMs = Math.max(0, this.dangerElapsedMs - dt * 1.4)
    } else {
      this.dangerStatus = 'safe'
      this.dangerElapsedMs = Math.max(0, this.dangerElapsedMs - dt * 2.2)
    }

    // 渐进式时间膨胀（TiDi）判定：10 艘起从 90% 逐步降至 30 艘 10%（越线临界同样进入 10% 子弹时间）
    const shipCount = this.shipBodies.size
    const nextTiDi = computeTiDiState(shipCount, this.dangerStatus)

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

  /** 判定 Game Over（也可以由调试或极端情况主动调用） */
  triggerGameOver() {
    if (this.isGameOver) return
    this.isGameOver = true
    this.isAiming = false
    this.flashColor = '#ef4444'
    this.flashAlpha = 0.55
    this.shakeIntensity = 12
    this._emitStateChange()
    this.callbacks.onGameOver?.(this.getSummary())
  }

  _updateEffects(dt) {
    if (this.flashAlpha > 0) {
      this.flashAlpha = Math.max(0, this.flashAlpha - dt * 0.0014)
    }
    if (this.shakeIntensity > 0) {
      this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 0.025)
    }
    if (this.bannerLifeMs > 0) {
      this.bannerLifeMs = Math.max(0, this.bannerLifeMs - dt)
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

  /** 获取当前运行状态快照（供 HUD 同步） */
  getSnapshot() {
    return {
      difficultyId: this.difficultyId,
      score: this.score,
      titanCount: this.titanCount,
      doomsdayCount: this.doomsdayCount,
      maxTier: this.maxTier,
      currentTier: this.currentTier,
      nextTier: this.nextTier,
      shipCount: this.shipBodies.size,
      dangerStatus: this.dangerStatus,
      dangerProgress: Math.min(1, this.dangerElapsedMs / GAME_CONFIG.GAME_OVER_DELAY_MS),
      tidiActive: this.tidiActive,
      tidiPercent: this.tidiPercent,
      tidiReason: this.tidiReason,
      timeScale: this.matterEngine?.timing?.timeScale ?? 1,
      targetTimeScale: this.tidiTargetTimeScale,
      allowShake: Boolean(getDifficultyMode(this.difficultyId).allowShake),
      shakeCooldownMs: this.shakeCooldownMs,
      shakeReady:
        Boolean(getDifficultyMode(this.difficultyId).allowShake) &&
        this.shakeCooldownMs <= 0 &&
        this.shipBodies.size > 0 &&
        !this.isGameOver,
      isGameOver: this.isGameOver,
    }
  }

  /** 获取结算战报摘要 */
  getSummary() {
    const highestShip = getShipConfig(this.maxTier)
    return {
      difficultyId: this.difficultyId,
      score: this.score,
      titanCount: this.titanCount,
      doomsdayCount: this.doomsdayCount,
      maxTier: this.maxTier,
      maxShipName: highestShip.name,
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
    if (this.isGameOver || this.dropCount <= 0 || this.shipBodies.size === 0) {
      return null
    }
    const round2 = (n) => Math.round(n * 100) / 100
    const ships = []
    for (const body of this.shipBodies.values()) {
      ships.push({
        tier: body.plugin.shipTier,
        x: round2(body.position.x),
        y: round2(body.position.y),
        angle: round2(body.angle),
        vx: round2(body.velocity.x),
        vy: round2(body.velocity.y),
      })
    }
    return {
      version: 1,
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
    if (!Array.isArray(state.ships) || state.ships.length === 0 || state.ships.length > 90) {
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
        tier,
        x,
        y,
        angle: Number.isFinite(Number(item.angle)) ? Number(item.angle) : 0,
        vx: Number.isFinite(Number(item.vx)) ? Number(item.vx) : 0,
        vy: Number.isFinite(Number(item.vy)) ? Number(item.vy) : 0,
      })
    }

    // 先重置物理世界到对应难度
    this.reset(diffMode.id)

    this.score = Math.max(0, Math.round(Number(state.score) || 0))
    this.titanCount = Math.max(0, Math.floor(Number(state.titanCount) || 0))
    this.doomsdayCount = Math.max(0, Math.floor(Number(state.doomsdayCount) || 0))
    this.dropCount = Math.max(1, Math.floor(Number(state.dropCount) || validShips.length))
    this.mergeCount = Math.max(0, Math.floor(Number(state.mergeCount) || 0))
    this.elapsedMs = Math.max(0, Math.round(Number(state.elapsedMs) || 0))

    const clampDropTier = (rawTier) => {
      const t = Math.floor(Number(rawTier))
      if (Number.isInteger(t) && t >= diffMode.minDropTier && t <= diffMode.maxDropTier) {
        return t
      }
      return pickRandomDropTier(this.rng, diffMode.id)
    }
    this.currentTier = clampDropTier(state.currentTier)
    this.nextTier = clampDropTier(state.nextTier)
    this.aimX = this.clampXForTier(
      Number.isFinite(Number(state.aimX)) ? Number(state.aimX) : GAME_CONFIG.WORLD_WIDTH / 2,
      this.currentTier
    )

    let highestTier = Math.max(diffMode.minDropTier, Math.min(SHIPS.length - 1, Math.floor(Number(state.maxTier) || 0)))
    for (const s of validShips) {
      const body = this.spawnShipBody(s.tier, s.x, s.y, { isFromMerge: true })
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
    this.shakeCooldownMs = Math.max(
      0,
      Math.min(GAME_CONFIG.SHAKE_COOLDOWN_MS, Math.round(Number(state.shakeCooldownMs) || 0))
    )
    // 续盘瞬间清零越线累计计时，留给玩家完整的反应时间
    this.dangerElapsedMs = 0
    this._evaluateDangerAndTiDi(0)
    this._emitStateChange()
    return true
  }

  _emitStateChange() {
    this.callbacks.onStateChange?.(this.getSnapshot())
  }
}
