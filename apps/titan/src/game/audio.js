/**
 * 纯 Web Audio API 程序化音效合成器（零外部音频文件依赖）
 *
 * v2 音频管线架构：
 * - 母带级动态限幅（DynamicsCompressor）+ 轻度深空反射延迟（spaceSend），防多音叠加削波且更有空间感
 * - 缓存白噪 / 粉红噪声 Buffer，零运行时 GC 抖动
 *
 * 覆盖音效：
 * 1. 跃迁投放（playDrop）：跃迁隧道滤波气流 + 双振子降频滑音 + 船体质量落锁低频（随舰船吨位变化）
 * 2. 阶梯合成（playMerge）：利底亚科幻泛音阶梯 + 战列/旗舰级厚重跃迁号角
 * 3. 低结构警报（playLowStructureAlarm）：护盾预警声纳 + 越线倒计时动态加速双脉冲警报与船体应力共振
 * 4. 泰坦诞生 & 双泰坦末日武器充能/齐射（playDoomsdayCharge / playTitanFanfare / playDoomsdayExplosion）：
 *    涡轮电容充能爬升 + 50ms 真空吸气停顿 + 末日光束轰击 + 泰坦铜管交响
 * 5. 简单版引力震荡（playGravityShake）与 Game Over 船体失压殉爆（playGameOver）
 */

const MUTE_STORAGE_KEY = 'eve_titan_drop_muted_v1'

// 科幻感利底亚调式频率阶梯（Hz），让连续合成越听越爽
const MERGE_SCALE_HZ = [
  293.66, // D4  Lv.2 新手船
  329.63, // E4  Lv.3 穿梭机
  369.99, // F#4 Lv.4 护卫舰
  440.0,  // A4  Lv.5 驱逐舰
  493.88, // B4  Lv.6 巡洋舰
  587.33, // D5  Lv.7 战巡
  659.25, // E5  Lv.8 战列舰
  739.99, // F#5 Lv.9 小旗舰
  880.0,  // A5  Lv.10 大航
  1174.66, // D6 Lv.11 泰坦
]

export class SoundEngine {
  /**
   * @param {{ AudioContextCtor?: typeof AudioContext, storage?: Storage }} [options]
   */
  constructor(options = {}) {
    this._AudioContextCtor = options.AudioContextCtor || null
    this._storage = options.storage || null

    /** @type {AudioContext | null} */
    this.ctx = null
    this.muted = this._loadBoolPref(MUTE_STORAGE_KEY, false)
    this._lastAlarmAt = 0

    // 总线节点（随 AudioContext 延迟初始化）
    /** @type {GainNode | null} */
    this._masterGain = null
    /** @type {DynamicsCompressorNode | null} */
    this._compressor = null
    /** @type {GainNode | null} */
    this._sfxBus = null
    /** @type {GainNode | null} */
    this._spaceSend = null
    /** @type {AudioBuffer | null} */
    this._whiteNoiseBuf = null
    /** @type {AudioBuffer | null} */
    this._pinkNoiseBuf = null
  }

  _getStorage() {
    if (this._storage) return this._storage
    try {
      return typeof localStorage !== 'undefined' ? localStorage : null
    } catch {
      return null
    }
  }

  _loadBoolPref(key, fallback) {
    try {
      const store = this._getStorage()
      if (!store) return fallback
      const raw = store.getItem(key)
      if (raw === '1') return true
      if (raw === '0') return false
      return fallback
    } catch {
      return fallback
    }
  }

  _saveBoolPref(key, value) {
    try {
      const store = this._getStorage()
      store?.setItem(key, value ? '1' : '0')
    } catch {
      // 隐私模式下忽略存储异常
    }
  }

  /**
   * 在首次用户交互时唤醒 AudioContext（兼容 iOS/QQ 手机端自动播放限制）
   */
  unlock() {
    const AudioCtx =
      this._AudioContextCtor ||
      (typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext))
    if (!AudioCtx) return

    if (!this.ctx) {
      this.ctx = new AudioCtx()
      this._initBuses(this.ctx)
    }

    if (this.ctx.state === 'suspended') {
      const p = this.ctx.resume()
      if (p && typeof p.catch === 'function') {
        p.catch(() => {})
      }
    }
  }

  /** 初始化母带总线：动态限幅 + 轻度深空反射延迟 */
  _initBuses(ctx) {
    const masterGain = ctx.createGain()
    masterGain.gain.setValueAtTime(0.92, ctx.currentTime)

    if (typeof ctx.createDynamicsCompressor === 'function') {
      const comp = ctx.createDynamicsCompressor()
      comp.threshold?.setValueAtTime?.(-14, ctx.currentTime)
      comp.knee?.setValueAtTime?.(16, ctx.currentTime)
      comp.ratio?.setValueAtTime?.(4.5, ctx.currentTime)
      comp.attack?.setValueAtTime?.(0.004, ctx.currentTime)
      comp.release?.setValueAtTime?.(0.16, ctx.currentTime)
      masterGain.connect(comp)
      comp.connect(ctx.destination)
      this._compressor = comp
    } else {
      masterGain.connect(ctx.destination)
    }

    const sfxBus = ctx.createGain()
    sfxBus.gain.setValueAtTime(1.0, ctx.currentTime)
    sfxBus.connect(masterGain)

    // 轻量深空舱体空间反射（单路低通反馈延迟，避免干涩蜂鸣）
    let spaceSend = null
    if (typeof ctx.createDelay === 'function') {
      spaceSend = ctx.createGain()
      spaceSend.gain.setValueAtTime(0.24, ctx.currentTime)
      const delay = ctx.createDelay(0.5)
      delay.delayTime.setValueAtTime(0.135, ctx.currentTime)
      const spaceLp = ctx.createBiquadFilter()
      spaceLp.type = 'lowpass'
      spaceLp.frequency.setValueAtTime(2100, ctx.currentTime)
      const feedback = ctx.createGain()
      feedback.gain.setValueAtTime(0.26, ctx.currentTime)

      spaceSend.connect(delay)
      delay.connect(spaceLp)
      spaceLp.connect(masterGain)
      spaceLp.connect(feedback)
      feedback.connect(delay)
    }

    this._masterGain = masterGain
    this._sfxBus = sfxBus
    this._spaceSend = spaceSend
  }

  /** 获取或懒创建缓存噪声 Buffer（支持 white / pink） */
  _getNoiseBuffer(ctx, kind = 'white') {
    if (kind === 'pink' && this._pinkNoiseBuf) return this._pinkNoiseBuf
    if (kind === 'white' && this._whiteNoiseBuf) return this._whiteNoiseBuf

    const sampleRate = ctx.sampleRate || 44100
    const durationSec = 2.0
    const length = Math.max(1024, Math.floor(sampleRate * durationSec))
    const buffer = ctx.createBuffer(1, length, sampleRate)
    const data = buffer.getChannelData(0)

    if (kind === 'pink') {
      let b0 = 0
      let b1 = 0
      let b2 = 0
      let b3 = 0
      let b4 = 0
      let b5 = 0
      let b6 = 0
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1
        b0 = 0.99886 * b0 + white * 0.0555179
        b1 = 0.99332 * b1 + white * 0.0750759
        b2 = 0.96900 * b2 + white * 0.1538520
        b3 = 0.86650 * b3 + white * 0.3104856
        b4 = 0.55000 * b4 + white * 0.5329522
        b5 = -0.7616 * b5 - white * 0.0168980
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11
        b6 = white * 0.115926
      }
      this._pinkNoiseBuf = buffer
    } else {
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1
      }
      this._whiteNoiseBuf = buffer
    }

    return buffer
  }

  _sfxOut(ctx) {
    return this._sfxBus || ctx.destination
  }

  /** 将节点按比例送入深空空间反射总线 */
  _sendToSpace(node, amount = 0.25) {
    if (!this.ctx || !this._spaceSend || amount <= 0) return
    const sendGain = this.ctx.createGain()
    sendGain.gain.setValueAtTime(amount, this.ctx.currentTime)
    node.connect(sendGain)
    sendGain.connect(this._spaceSend)
  }

  isMuted() {
    return this.muted
  }

  setMuted(nextMuted) {
    this.muted = Boolean(nextMuted)
    this._saveBoolPref(MUTE_STORAGE_KEY, this.muted)
    return this.muted
  }

  toggleMute() {
    const next = this.setMuted(!this.muted)
    if (!next) {
      this.unlock()
      this.playUiClick()
    }
    return next
  }

  _ensureReady() {
    if (this.muted) return null
    this.unlock()
    if (!this.ctx || this.ctx.state !== 'running') return null
    return this.ctx
  }

  /** 轻微 HUD 按钮反馈音（清脆控制台触感） */
  playUiClick() {
    const ctx = this._ensureReady()
    if (!ctx) return
    const now = ctx.currentTime
    const out = this._sfxOut(ctx)

    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(720, now)
    osc.frequency.exponentialRampToValueAtTime(1040, now + 0.04)
    gain.gain.setValueAtTime(0.055, now)
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.052)
    osc.connect(gain).connect(out)
    osc.start(now)
    osc.stop(now + 0.058)
  }

  /**
   * 跃迁投放音效 v2：
   * 1) 跃迁隧道粉红噪声带通下扫（Exiting Warp 空间压缩感）
   * 2) 双微失谐振子跃迁降频滑音（按舰船吨位从逃生舱到驱逐舰渐趋厚重）
   * 3) 磁轨释放瞬态咔哒 + 舰体质量低频落点
   * @param {number} tier 0..4
   */
  playDrop(tier = 0) {
    const ctx = this._ensureReady()
    if (!ctx) return
    const now = ctx.currentTime
    const out = this._sfxOut(ctx)
    const t = Math.max(0, Math.min(6, tier))

    // 1. 跃迁隧道气流扫频（Exiting Warp Whoosh）
    const whooshSrc = ctx.createBufferSource()
    whooshSrc.buffer = this._getNoiseBuffer(ctx, 'pink')
    const whooshBp = ctx.createBiquadFilter()
    whooshBp.type = 'bandpass'
    whooshBp.Q.setValueAtTime(2.6, now)
    whooshBp.frequency.setValueAtTime(2450 - t * 180, now)
    whooshBp.frequency.exponentialRampToValueAtTime(Math.max(220, 340 - t * 18), now + 0.16)

    const whooshGain = ctx.createGain()
    whooshGain.gain.setValueAtTime(0.001, now)
    whooshGain.gain.linearRampToValueAtTime(0.16, now + 0.015)
    whooshGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.17)

    whooshSrc.connect(whooshBp).connect(whooshGain).connect(out)
    this._sendToSpace(whooshGain, 0.22)
    whooshSrc.start(now, Math.random() * 1.1, 0.19)

    // 2. 跃迁引擎减速双振子滑音
    const startFreq = 540 - t * 44
    const endFreq = Math.max(76, 152 - t * 13)

    const coreA = ctx.createOscillator()
    const coreB = ctx.createOscillator()
    const coreBSubGain = ctx.createGain()
    const coreGain = ctx.createGain()

    coreA.type = 'sine'
    coreA.frequency.setValueAtTime(startFreq, now)
    coreA.frequency.exponentialRampToValueAtTime(endFreq, now + 0.135)

    coreB.type = 'triangle'
    coreB.frequency.setValueAtTime(startFreq * 1.005, now)
    coreB.frequency.exponentialRampToValueAtTime(endFreq * 0.995, now + 0.135)
    coreB.detune.setValueAtTime(7, now)
    coreBSubGain.gain.setValueAtTime(0.32, now)

    coreGain.gain.setValueAtTime(0.001, now)
    coreGain.gain.linearRampToValueAtTime(0.115, now + 0.014)
    coreGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.155)

    coreA.connect(coreGain)
    coreB.connect(coreBSubGain).connect(coreGain)
    coreGain.connect(out)
    this._sendToSpace(coreGain, 0.15)
    coreA.start(now)
    coreB.start(now)
    coreA.stop(now + 0.165)
    coreB.stop(now + 0.165)

    // 3. 磁轨锁定释放瞬态 + 船体质量低频冲击
    const rail = ctx.createOscillator()
    const railGain = ctx.createGain()
    rail.type = 'sine'
    rail.frequency.setValueAtTime(1560 - t * 85, now)
    rail.frequency.exponentialRampToValueAtTime(840, now + 0.025)
    railGain.gain.setValueAtTime(0.036, now)
    railGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.028)
    rail.connect(railGain).connect(out)
    rail.start(now)
    rail.stop(now + 0.032)

    const mass = ctx.createOscillator()
    const massGain = ctx.createGain()
    mass.type = 'sine'
    mass.frequency.setValueAtTime(106 - t * 6, now + 0.01)
    mass.frequency.exponentialRampToValueAtTime(46, now + 0.12)
    massGain.gain.setValueAtTime(0.001, now + 0.01)
    massGain.gain.linearRampToValueAtTime(0.065 + t * 0.014, now + 0.024)
    massGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.13)
    mass.connect(massGain).connect(out)
    mass.start(now + 0.01)
    mass.stop(now + 0.14)
  }

  /**
   * 合成音效（按新舰船等级与连击数递进的清脆能量泛音 + 战列/旗舰级厚重号角）
   * @param {number} newTier 新生成舰船索引 (1..10)
   * @param {number} combo 连击数
   */
  playMerge(newTier, combo = 1) {
    const ctx = this._ensureReady()
    if (!ctx) return
    const now = ctx.currentTime
    const out = this._sfxOut(ctx)
    const baseFreq = MERGE_SCALE_HZ[Math.min(MERGE_SCALE_HZ.length - 1, Math.max(0, newTier - 1))]
    const comboFactor = Math.min(1.25, 1 + (Math.max(1, combo) - 1) * 0.045)
    const freq = baseFreq * comboFactor

    // 主清脆音（三角波 + 纯五/八度能量泛音）
    const osc1 = ctx.createOscillator()
    const osc2 = ctx.createOscillator()
    const gain = ctx.createGain()

    osc1.type = 'triangle'
    osc1.frequency.setValueAtTime(freq, now)
    osc1.frequency.exponentialRampToValueAtTime(freq * 1.03, now + 0.085)

    osc2.type = 'sine'
    osc2.frequency.setValueAtTime(freq * 1.5, now)
    osc2.frequency.exponentialRampToValueAtTime(freq * 2.0, now + 0.16)

    const osc2Gain = ctx.createGain()
    osc2Gain.gain.setValueAtTime(0.36, now)

    const duration = 0.23 + newTier * 0.02
    gain.gain.setValueAtTime(0.001, now)
    gain.gain.linearRampToValueAtTime(0.15, now + 0.012)
    gain.gain.exponentialRampToValueAtTime(0.0008, now + duration)

    osc1.connect(gain)
    osc2.connect(osc2Gain).connect(gain)
    gain.connect(out)
    this._sendToSpace(gain, newTier >= 6 ? 0.3 : 0.14)

    osc1.start(now)
    osc2.start(now)
    osc1.stop(now + duration + 0.02)
    osc2.stop(now + duration + 0.02)

    // 战列舰及以上（Lv.8+）：附加厚重次低音引擎脉冲
    if (newTier >= 7) {
      const sub = ctx.createOscillator()
      const subGain = ctx.createGain()
      sub.type = 'sine'
      sub.frequency.setValueAtTime(128, now)
      sub.frequency.exponentialRampToValueAtTime(50, now + 0.3)
      subGain.gain.setValueAtTime(0.15, now)
      subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.32)
      sub.connect(subGain).connect(out)
      sub.start(now)
      sub.stop(now + 0.34)
    }

    // 旗舰级及以上（Lv.9 小旗舰 / Lv.10 大航）：叠加入场铜管五度共鸣，营造逼近泰坦的史诗感
    if (newTier >= 8) {
      const hornLp = ctx.createBiquadFilter()
      hornLp.type = 'lowpass'
      hornLp.frequency.setValueAtTime(520, now)
      hornLp.frequency.exponentialRampToValueAtTime(1950, now + 0.18)
      hornLp.frequency.exponentialRampToValueAtTime(720, now + 0.62)
      hornLp.connect(out)
      this._sendToSpace(hornLp, 0.35)

      const hornNotes = newTier >= 9 ? [146.83, 220.0, 293.66] : [146.83, 220.0]
      hornNotes.forEach((nFreq, idx) => {
        const osc = ctx.createOscillator()
        const g = ctx.createGain()
        osc.type = 'sawtooth'
        osc.frequency.setValueAtTime(nFreq, now)
        osc.detune.setValueAtTime((idx - 1) * 5, now)
        g.gain.setValueAtTime(0.001, now)
        g.gain.linearRampToValueAtTime(0.045, now + 0.06)
        g.gain.exponentialRampToValueAtTime(0.0008, now + 0.62)
        osc.connect(g).connect(hornLp)
        osc.start(now)
        osc.stop(now + 0.65)
      })
    }
  }

  /**
   * EVE 风格低结构警报 v2（内置动态节流与倒计时紧迫度递增）
   * - warning (critical=false)：冷峻舰桥声纳单脉冲提醒（~980ms 间隔）
   * - breach  (critical=true)：经典双脉冲“嘀-嘟”低结构告警，随 progress (0..1) 逐步加速（540ms → 260ms）
   *   并同步抬升音高、叠加船体受压低频脉冲
   * @param {boolean} critical 是否已越过红色警戒线进入 2.5s 爆蛋倒计时
   * @param {number} [progress] 越线进度 0..1
   * @returns {boolean} 本次是否实际触发了警报脉冲
   */
  playLowStructureAlarm(critical = false, progress = 0) {
    const ctx = this._ensureReady()
    if (!ctx) return false

    const p = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0))
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now()
    const intervalMs = critical ? Math.round(540 - p * 280) : 980
    if (nowMs - this._lastAlarmAt < intervalMs) return false
    this._lastAlarmAt = nowMs

    const now = ctx.currentTime
    const out = this._sfxOut(ctx)

    if (!critical) {
      // 护盾 / 逼近警戒线：冷峻舰桥声纳单脉冲 + 柔和金属回声
      const osc = ctx.createOscillator()
      const harm = ctx.createOscillator()
      const harmGain = ctx.createGain()
      const bp = ctx.createBiquadFilter()
      const gain = ctx.createGain()

      osc.type = 'sine'
      osc.frequency.setValueAtTime(980, now)
      osc.frequency.exponentialRampToValueAtTime(840, now + 0.13)

      harm.type = 'triangle'
      harm.frequency.setValueAtTime(1470, now)
      harmGain.gain.setValueAtTime(0.22, now)

      bp.type = 'bandpass'
      bp.frequency.setValueAtTime(1120, now)
      bp.Q.setValueAtTime(3.2, now)

      gain.gain.setValueAtTime(0.001, now)
      gain.gain.linearRampToValueAtTime(0.072, now + 0.012)
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.155)

      osc.connect(bp)
      harm.connect(harmGain).connect(bp)
      bp.connect(gain).connect(out)
      this._sendToSpace(gain, 0.28)

      osc.start(now)
      harm.start(now)
      osc.stop(now + 0.17)
      harm.stop(now + 0.17)
      return true
    }

    // 越线低结构危急警报：双脉冲递降四度蜂鸣 + 随倒计时加速升调 + 船体应力脉冲
    const secondPulseOffset = 0.115 - p * 0.024
    const pulseOffsets = [0, secondPulseOffset]
    const hiFreq = 1240 + p * 230
    const loFreq = 930 + p * 170

    for (const offset of pulseOffsets) {
      const t = now + offset
      const osc = ctx.createOscillator()
      const overtone = ctx.createOscillator()
      const overtoneGain = ctx.createGain()
      const filter = ctx.createBiquadFilter()
      const gain = ctx.createGain()

      osc.type = 'sawtooth'
      osc.frequency.setValueAtTime(hiFreq, t)
      osc.frequency.setValueAtTime(loFreq, t + 0.044)

      overtone.type = 'triangle'
      overtone.frequency.setValueAtTime(hiFreq * 1.5, t)
      overtone.frequency.setValueAtTime(loFreq * 1.5, t + 0.044)
      overtoneGain.gain.setValueAtTime(0.16, t)

      filter.type = 'bandpass'
      filter.frequency.setValueAtTime(hiFreq * 1.05, t)
      filter.Q.setValueAtTime(4.0, t)

      const peak = 0.105 + p * 0.035
      gain.gain.setValueAtTime(0.001, t)
      gain.gain.linearRampToValueAtTime(peak, t + 0.007)
      gain.gain.setValueAtTime(peak * 0.85, t + 0.046)
      gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.098)

      osc.connect(filter)
      overtone.connect(overtoneGain).connect(filter)
      filter.connect(gain).connect(out)
      this._sendToSpace(gain, 0.24)

      osc.start(t)
      overtone.start(t)
      osc.stop(t + 0.108)
      overtone.stop(t + 0.108)
    }

    // 船体应力低频脉动（模拟结构装甲承受极限压迫）
    const stress = ctx.createOscillator()
    const stressGain = ctx.createGain()
    stress.type = 'sine'
    stress.frequency.setValueAtTime(168 + p * 26, now)
    stress.frequency.exponentialRampToValueAtTime(104, now + 0.18)
    stressGain.gain.setValueAtTime(0.001, now)
    stressGain.gain.linearRampToValueAtTime(0.07 + p * 0.045, now + 0.016)
    stressGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.19)
    stress.connect(stressGain).connect(out)
    stress.start(now)
    stress.stop(now + 0.2)

    return true
  }

  /**
   * 泰坦末日武器电容充能爬升（可单独试听，也被泰坦合成与末日超载核心复用）
   * 包含：双反向锯齿/三角涡轮爬升 + FM 颤音加速 + 反应堆次低频升压 + 等离子电离嘶鸣 + 聚焦环加速脉冲
   * @param {number} [durationSec=0.56]
   * @param {number} [intensity=1.0]
   */
  playDoomsdayCharge(durationSec = 0.56, intensity = 1.0) {
    const ctx = this._ensureReady()
    if (!ctx) return
    this._scheduleDoomsdayCharge(ctx, ctx.currentTime, durationSec, intensity)
  }

  _scheduleDoomsdayCharge(ctx, startTime, durationSec, intensity = 1.0) {
    const out = this._sfxOut(ctx)
    const dur = Math.max(0.25, durationSec)
    const scale = Math.max(0.5, Math.min(1.5, intensity))
    const endTime = startTime + dur

    // 1. 双涡轮电容上行滑音（主锯齿 + 五度三角 + 加速颤音 LFO）
    const turbineBp = ctx.createBiquadFilter()
    turbineBp.type = 'bandpass'
    turbineBp.Q.setValueAtTime(3.6, startTime)
    turbineBp.frequency.setValueAtTime(280, startTime)
    turbineBp.frequency.exponentialRampToValueAtTime(3400 * Math.min(1.2, scale), endTime)

    const turbineGain = ctx.createGain()
    turbineGain.gain.setValueAtTime(0.001, startTime)
    turbineGain.gain.exponentialRampToValueAtTime(0.11 * scale, endTime - 0.03)
    turbineGain.gain.exponentialRampToValueAtTime(0.0008, endTime + 0.025)
    turbineBp.connect(turbineGain).connect(out)
    this._sendToSpace(turbineGain, 0.35)

    const oscA = ctx.createOscillator()
    const oscB = ctx.createOscillator()
    oscA.type = 'sawtooth'
    oscA.frequency.setValueAtTime(92, startTime)
    oscA.frequency.exponentialRampToValueAtTime(660 * (0.9 + 0.2 * scale), endTime)

    oscB.type = 'triangle'
    oscB.frequency.setValueAtTime(138, startTime)
    oscB.frequency.exponentialRampToValueAtTime(990 * (0.9 + 0.2 * scale), endTime)

    // 加速能量抖动 LFO（模拟超导线圈过载震颤）
    const vibLfo = ctx.createOscillator()
    const vibDepth = ctx.createGain()
    vibLfo.type = 'sine'
    vibLfo.frequency.setValueAtTime(11, startTime)
    vibLfo.frequency.exponentialRampToValueAtTime(28, endTime)
    vibDepth.gain.setValueAtTime(18, startTime)
    vibDepth.gain.linearRampToValueAtTime(52 * scale, endTime)
    vibLfo.connect(vibDepth)
    vibDepth.connect(oscA.frequency)
    vibDepth.connect(oscB.frequency)

    oscA.connect(turbineBp)
    oscB.connect(turbineBp)
    oscA.start(startTime)
    oscB.start(startTime)
    vibLfo.start(startTime)
    oscA.stop(endTime + 0.03)
    oscB.stop(endTime + 0.03)
    vibLfo.stop(endTime + 0.03)

    // 2. 反应堆深层隆隆升压
    const reactor = ctx.createOscillator()
    const reactorGain = ctx.createGain()
    reactor.type = 'sine'
    reactor.frequency.setValueAtTime(44, startTime)
    reactor.frequency.exponentialRampToValueAtTime(78, endTime)
    reactorGain.gain.setValueAtTime(0.001, startTime)
    reactorGain.gain.linearRampToValueAtTime(0.16 * scale, endTime - 0.02)
    reactorGain.gain.exponentialRampToValueAtTime(0.001, endTime + 0.02)
    reactor.connect(reactorGain).connect(out)
    reactor.start(startTime)
    reactor.stop(endTime + 0.03)

    // 3. 等离子电离噪声上升气流
    const hiss = ctx.createBufferSource()
    hiss.buffer = this._getNoiseBuffer(ctx, 'white')
    const hissBp = ctx.createBiquadFilter()
    hissBp.type = 'bandpass'
    hissBp.Q.setValueAtTime(2.3, startTime)
    hissBp.frequency.setValueAtTime(580, startTime)
    hissBp.frequency.exponentialRampToValueAtTime(4200, endTime)

    const hissGain = ctx.createGain()
    hissGain.gain.setValueAtTime(0.001, startTime)
    hissGain.gain.exponentialRampToValueAtTime(0.095 * scale, endTime - 0.02)
    hissGain.gain.exponentialRampToValueAtTime(0.0008, endTime + 0.02)
    hiss.connect(hissBp).connect(hissGain).connect(out)
    hiss.start(startTime, 0, dur + 0.04)

    // 4. 聚焦环加速锁定脉冲（6 次指数收紧的晶莹高频点）
    const tickRatios = [0.06, 0.26, 0.44, 0.6, 0.74, 0.86]
    tickRatios.forEach((ratio, i) => {
      const tt = startTime + dur * ratio
      const tick = ctx.createOscillator()
      const tickGain = ctx.createGain()
      tick.type = 'sine'
      tick.frequency.setValueAtTime(880 + i * 210, tt)
      tickGain.gain.setValueAtTime(0.001, tt)
      tickGain.gain.linearRampToValueAtTime(0.048 * scale, tt + 0.006)
      tickGain.gain.exponentialRampToValueAtTime(0.0008, tt + 0.045)
      tick.connect(tickGain).connect(out)
      this._sendToSpace(tickGain, 0.25)
      tick.start(tt)
      tick.stop(tt + 0.05)
    })
  }

  /**
   * 合成泰坦时的宏大能量交响 v2：
   * 末日核心 0.44s 预热充能 → 奇点引爆冲击 → 新伊甸史诗铜管和弦 + 金色利底亚琶音
   */
  playTitanFanfare() {
    const ctx = this._ensureReady()
    if (!ctx) return
    const now = ctx.currentTime
    const out = this._sfxOut(ctx)

    // Phase 1: 0.44s 泰坦末日核心点火预热
    const chargeDur = 0.44
    this._scheduleDoomsdayCharge(ctx, now, chargeDur, 0.85)

    // Phase 2: 0.46s 处奇点绽放 + 引力冲击波
    const dropAt = now + chargeDur + 0.02
    const sub = ctx.createOscillator()
    const subGain = ctx.createGain()
    sub.type = 'sine'
    sub.frequency.setValueAtTime(152, dropAt)
    sub.frequency.exponentialRampToValueAtTime(38, dropAt + 1.05)
    subGain.gain.setValueAtTime(0.001, dropAt)
    subGain.gain.linearRampToValueAtTime(0.25, dropAt + 0.04)
    subGain.gain.exponentialRampToValueAtTime(0.001, dropAt + 1.2)
    sub.connect(subGain).connect(out)
    sub.start(dropAt)
    sub.stop(dropAt + 1.25)

    // 2. 宏大科幻铜管和弦（D 大调史诗力量和弦，带低通呼吸开花）
    const chord = [146.83, 220.0, 293.66, 369.99, 440.0, 587.33]
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.setValueAtTime(420, dropAt)
    lp.frequency.exponentialRampToValueAtTime(3600, dropAt + 0.42)
    lp.frequency.exponentialRampToValueAtTime(1050, dropAt + 1.75)
    lp.connect(out)
    this._sendToSpace(lp, 0.42)

    chord.forEach((freq, i) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = i % 2 === 0 ? 'sawtooth' : 'triangle'
      osc.frequency.setValueAtTime(freq, dropAt)
      osc.detune.setValueAtTime((i - 2.5) * 5, dropAt)

      gain.gain.setValueAtTime(0.001, dropAt)
      gain.gain.linearRampToValueAtTime(0.052, dropAt + 0.14)
      gain.gain.exponentialRampToValueAtTime(0.0008, dropAt + 1.8)

      osc.connect(gain).connect(lp)
      osc.start(dropAt)
      osc.stop(dropAt + 1.85)
    })

    // 3. 高频金色粒子闪烁琶音
    const sparkle = [587.33, 739.99, 880.0, 1174.66, 1479.98, 1760.0]
    sparkle.forEach((freq, idx) => {
      const t = dropAt + 0.06 + idx * 0.072
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq, t)
      gain.gain.setValueAtTime(0.001, t)
      gain.gain.linearRampToValueAtTime(0.082, t + 0.018)
      gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.48)
      osc.connect(gain).connect(out)
      this._sendToSpace(gain, 0.45)
      osc.start(t)
      osc.stop(t + 0.52)
    })
  }

  /** 铁骑舰载机导弹齐射音效：挂架解锁瞬态 + 火箭点火嘶鸣扫频 + 尾焰推力音 */
  playFighterMissile(salvoIndex = 0) {
    const ctx = this._ensureReady()
    if (!ctx) return
    const now = ctx.currentTime
    const out = this._sfxOut(ctx)
    const pitchShift = 1 + ((salvoIndex % 3) - 1) * 0.06

    // 1. 挂架脱离金属瞬态
    const latch = ctx.createOscillator()
    const latchGain = ctx.createGain()
    latch.type = 'triangle'
    latch.frequency.setValueAtTime(1480 * pitchShift, now)
    latch.frequency.exponentialRampToValueAtTime(460 * pitchShift, now + 0.032)
    latchGain.gain.setValueAtTime(0.001, now)
    latchGain.gain.linearRampToValueAtTime(0.11, now + 0.004)
    latchGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.036)
    latch.connect(latchGain).connect(out)
    latch.start(now)
    latch.stop(now + 0.04)

    // 2. 导弹推进器点火喷射嘶鸣（高 Q 带通白噪从高频急速划过）
    const duration = 0.25
    const noise = ctx.createBufferSource()
    noise.buffer = this._getNoiseBuffer(ctx, 'white')
    const filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.Q.setValueAtTime(2.6, now)
    filter.frequency.setValueAtTime(2600 * pitchShift, now)
    filter.frequency.exponentialRampToValueAtTime(640 * pitchShift, now + duration)
    const noiseGain = ctx.createGain()
    noiseGain.gain.setValueAtTime(0.001, now)
    noiseGain.gain.linearRampToValueAtTime(0.22, now + 0.022)
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + duration)
    noise.connect(filter).connect(noiseGain).connect(out)
    this._sendToSpace(noiseGain, 0.22)
    noise.start(now, 0, duration)

    // 3. 导弹尾焰呼啸（低通滤波锯齿波下行滑音）
    const rocket = ctx.createOscillator()
    const rocketFilter = ctx.createBiquadFilter()
    const rocketGain = ctx.createGain()
    rocket.type = 'sawtooth'
    rocket.frequency.setValueAtTime(520 * pitchShift, now)
    rocket.frequency.exponentialRampToValueAtTime(165 * pitchShift, now + 0.21)
    rocketFilter.type = 'lowpass'
    rocketFilter.frequency.setValueAtTime(1600, now)
    rocketFilter.frequency.exponentialRampToValueAtTime(420, now + 0.21)
    rocketGain.gain.setValueAtTime(0.001, now)
    rocketGain.gain.linearRampToValueAtTime(0.085, now + 0.018)
    rocketGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.22)
    rocket.connect(rocketFilter).connect(rocketGain).connect(out)
    this._sendToSpace(rocketGain, 0.16)
    rocket.start(now)
    rocket.stop(now + 0.23)
  }

  /** 命中用短促金属撞击，击毁增加低频冲击与碎片余响。 */
  playWeaponImpact(destroyed = false) {
    const ctx = this._ensureReady()
    if (!ctx) return
    const now = ctx.currentTime
    const out = this._sfxOut(ctx)
    const duration = destroyed ? 0.86 : 0.19
    const noise = ctx.createBufferSource()
    noise.buffer = this._getNoiseBuffer(ctx, destroyed ? 'pink' : 'white')
    const filter = ctx.createBiquadFilter()
    filter.type = destroyed ? 'lowpass' : 'bandpass'
    filter.frequency.setValueAtTime(destroyed ? 3600 : 4600, now)
    filter.frequency.exponentialRampToValueAtTime(destroyed ? 110 : 800, now + duration)
    const burst = ctx.createGain()
    burst.gain.setValueAtTime(0.001, now)
    burst.gain.linearRampToValueAtTime(destroyed ? 0.36 : 0.22, now + 0.006)
    burst.gain.exponentialRampToValueAtTime(0.001, now + duration)
    noise.connect(filter).connect(burst).connect(out)
    this._sendToSpace(burst, destroyed ? 0.3 : 0.1)
    noise.start(now, 0, duration)

    const hit = ctx.createOscillator()
    const gain = ctx.createGain()
    hit.type = destroyed ? 'sine' : 'triangle'
    hit.frequency.setValueAtTime(destroyed ? 145 : 980, now)
    hit.frequency.exponentialRampToValueAtTime(destroyed ? 32 : 110, now + duration * 0.55)
    gain.gain.setValueAtTime(0.001, now)
    gain.gain.linearRampToValueAtTime(destroyed ? 0.25 : 0.14, now + 0.009)
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration)
    hit.connect(gain).connect(out)
    hit.start(now)
    hit.stop(now + duration)
  }

  /**
   * 双泰坦相撞触发末日武器满载充能 + 终极齐射大爆炸 v2：
   * 0.56s 末日武器超载涡轮充能 → 50ms 真空吸气停顿 → 构造级次低音轰击 + 双频段等离子撕裂 + 武器冷却余震
   */
  playDoomsdayExplosion() {
    const ctx = this._ensureReady()
    if (!ctx) return
    const now = ctx.currentTime
    const out = this._sfxOut(ctx)

    // Phase 1: 0.56s 末日武器极限充能
    const chargeDur = 0.56
    this._scheduleDoomsdayCharge(ctx, now, chargeDur, 1.25)

    // Phase 2: 50ms 真空吸气停顿（让下一刻的末日光束齐射爆发力翻倍）
    const blastAt = now + chargeDur + 0.05

    // 1. 构造级次低音冲击波
    const sub = ctx.createOscillator()
    const subGain = ctx.createGain()
    sub.type = 'sine'
    sub.frequency.setValueAtTime(138, blastAt)
    sub.frequency.exponentialRampToValueAtTime(28, blastAt + 1.4)
    subGain.gain.setValueAtTime(0.001, blastAt)
    subGain.gain.linearRampToValueAtTime(0.28, blastAt + 0.025)
    subGain.gain.exponentialRampToValueAtTime(0.001, blastAt + 1.5)
    sub.connect(subGain).connect(out)
    sub.start(blastAt)
    sub.stop(blastAt + 1.55)

    // 2. 双频段等离子光束撕裂噪声（低频爆炸冲击 + 高频光束灼烧）
    const noiseLow = ctx.createBufferSource()
    noiseLow.buffer = this._getNoiseBuffer(ctx, 'pink')
    const lpFilter = ctx.createBiquadFilter()
    lpFilter.type = 'lowpass'
    lpFilter.frequency.setValueAtTime(2800, blastAt)
    lpFilter.frequency.exponentialRampToValueAtTime(135, blastAt + 1.35)
    const lpGain = ctx.createGain()
    lpGain.gain.setValueAtTime(0.001, blastAt)
    lpGain.gain.linearRampToValueAtTime(0.28, blastAt + 0.02)
    lpGain.gain.exponentialRampToValueAtTime(0.0008, blastAt + 1.45)
    noiseLow.connect(lpFilter).connect(lpGain).connect(out)
    this._sendToSpace(lpGain, 0.36)
    noiseLow.start(blastAt, 0, 1.5)

    const noiseBeam = ctx.createBufferSource()
    noiseBeam.buffer = this._getNoiseBuffer(ctx, 'white')
    const beamBp = ctx.createBiquadFilter()
    beamBp.type = 'bandpass'
    beamBp.Q.setValueAtTime(2.4, blastAt)
    beamBp.frequency.setValueAtTime(3400, blastAt)
    beamBp.frequency.exponentialRampToValueAtTime(480, blastAt + 1.05)
    const beamGain = ctx.createGain()
    beamGain.gain.setValueAtTime(0.001, blastAt)
    beamGain.gain.linearRampToValueAtTime(0.16, blastAt + 0.015)
    beamGain.gain.exponentialRampToValueAtTime(0.0008, blastAt + 1.1)
    noiseBeam.connect(beamBp).connect(beamGain).connect(out)
    this._sendToSpace(beamGain, 0.4)
    noiseBeam.start(blastAt, 0.2, 1.15)

    // 3. 末日光束重型冷却和弦（带轻微降调冷却余韵）
    const beamChord = [73.42, 146.83, 220.0, 293.66, 587.33]
    const chordLp = ctx.createBiquadFilter()
    chordLp.type = 'lowpass'
    chordLp.frequency.setValueAtTime(3800, blastAt)
    chordLp.frequency.exponentialRampToValueAtTime(640, blastAt + 1.8)
    chordLp.connect(out)
    this._sendToSpace(chordLp, 0.45)

    beamChord.forEach((freq, i) => {
      const osc = ctx.createOscillator()
      const g = ctx.createGain()
      osc.type = i % 2 === 0 ? 'sawtooth' : 'triangle'
      osc.frequency.setValueAtTime(freq, blastAt)
      osc.detune.setValueAtTime((i - 2) * 8, blastAt)
      osc.detune.linearRampToValueAtTime((i - 2) * 8 - 28, blastAt + 1.75)
      g.gain.setValueAtTime(0.001, blastAt)
      g.gain.linearRampToValueAtTime(0.056, blastAt + 0.05)
      g.gain.exponentialRampToValueAtTime(0.0008, blastAt + 1.85)
      osc.connect(g).connect(chordLp)
      osc.start(blastAt)
      osc.stop(blastAt + 1.9)
    })

    // 4. 末日超载胜利余辉琶音
    const coda = [587.33, 880.0, 1174.66, 1479.98, 1760.0]
    coda.forEach((freq, idx) => {
      const t = blastAt + 0.14 + idx * 0.08
      const osc = ctx.createOscillator()
      const g = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq, t)
      g.gain.setValueAtTime(0.001, t)
      g.gain.linearRampToValueAtTime(0.075, t + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0008, t + 0.55)
      osc.connect(g).connect(out)
      this._sendToSpace(g, 0.5)
      osc.start(t)
      osc.stop(t + 0.6)
    })
  }

  /**
   * 引力震荡脉冲音效（低频涌动 + 清脆能量波纹）
   */
  playGravityShake() {
    const ctx = this._ensureReady()
    if (!ctx) return
    const now = ctx.currentTime
    const out = this._sfxOut(ctx)

    const sub = ctx.createOscillator()
    const subGain = ctx.createGain()
    sub.type = 'triangle'
    sub.frequency.setValueAtTime(115, now)
    sub.frequency.exponentialRampToValueAtTime(190, now + 0.09)
    sub.frequency.exponentialRampToValueAtTime(68, now + 0.34)
    subGain.gain.setValueAtTime(0.001, now)
    subGain.gain.linearRampToValueAtTime(0.18, now + 0.03)
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.36)
    sub.connect(subGain).connect(out)
    sub.start(now)
    sub.stop(now + 0.38)

    const shimmer = ctx.createOscillator()
    const shimGain = ctx.createGain()
    shimmer.type = 'sine'
    shimmer.frequency.setValueAtTime(360, now)
    shimmer.frequency.exponentialRampToValueAtTime(640, now + 0.16)
    shimGain.gain.setValueAtTime(0.001, now)
    shimGain.gain.linearRampToValueAtTime(0.075, now + 0.025)
    shimGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24)
    shimmer.connect(shimGain).connect(out)
    this._sendToSpace(shimGain, 0.28)
    shimmer.start(now)
    shimmer.stop(now + 0.26)
  }

  /**
   * Game Over 船体爆蛋/失压音效（失压降调警报 + 逃生舱泄压粉红噪声）
   */
  playGameOver() {
    const ctx = this._ensureReady()
    if (!ctx) return
    const now = ctx.currentTime
    const out = this._sfxOut(ctx)

    // 船体失压降调警报
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sawtooth'
    osc.frequency.setValueAtTime(340, now)
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.78)

    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.setValueAtTime(1500, now)
    lp.frequency.exponentialRampToValueAtTime(160, now + 0.78)

    gain.gain.setValueAtTime(0.16, now)
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.84)

    osc.connect(lp).connect(gain).connect(out)
    this._sendToSpace(gain, 0.32)
    osc.start(now)
    osc.stop(now + 0.86)

    // 逃生舱弹射泄压气流
    const vent = ctx.createBufferSource()
    vent.buffer = this._getNoiseBuffer(ctx, 'pink')
    const ventBp = ctx.createBiquadFilter()
    ventBp.type = 'bandpass'
    ventBp.Q.setValueAtTime(1.6, now)
    ventBp.frequency.setValueAtTime(1800, now)
    ventBp.frequency.exponentialRampToValueAtTime(280, now + 0.65)
    const ventGain = ctx.createGain()
    ventGain.gain.setValueAtTime(0.001, now)
    ventGain.gain.linearRampToValueAtTime(0.14, now + 0.03)
    ventGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.68)
    vent.connect(ventBp).connect(ventGain).connect(out)
    vent.start(now, 0.4, 0.72)
  }
}
