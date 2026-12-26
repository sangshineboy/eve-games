/**
 * 《合成大泰坦》（eve-titan-drop）核心配置、11 级舰船合成链路与五大阵营皮肤
 *
 * 舰船图像加载策略（参考黑话本 eve-lingo 双图床自动回退机制）：
 * 1. 若某舰船配置了自定义 `imageUrl`，优先加载 `imageUrl`
 * 2. 否则按当前选中阵营皮肤的 `typeId`，依次尝试：
 *    - 国服网易官方高清 3D 渲染图：`https://image.evepc.163.com/Render/{typeId}_256.png`（国内访问极快，支持 CORS）
 *    - 欧服 CCP 官方高清 3D 渲染图：`https://images.evetech.net/types/{typeId}/render?size=256`（全球稳定，支持 CORS）
 *    - 国服 64px 兜底图标：`https://image.evepc.163.com/Type/{typeId}_64.png`
 * 3. 若处于离线/无网状态，自动无缝回退到内置 Canvas 矢量飞船剪影。
 */

import { getEveRenderUrls } from '@eve-games/shared'

export const GAME_CONFIG = {
  /** 游戏物理容器逻辑宽度（固定坐标系，画布渲染时按比例自适应屏幕） */
  WORLD_WIDTH: 420,
  /** 游戏物理容器逻辑高度 */
  WORLD_HEIGHT: 620,
  /** 顶部投放槽 Y 坐标 */
  SPAWN_Y: 48,
  /** 低结构红色警戒线 Y 坐标 */
  DANGER_LINE_Y: 112,
  /** 距离警戒线多少像素内触发“濒临警戒”预警（呼吸闪烁 + TiDi） */
  DANGER_WARNING_MARGIN: 34,
  /** 超过警戒线停留多久判定 Game Over（毫秒） */
  GAME_OVER_DELAY_MS: 2500,
  /** 投放冷却时间（毫秒），防止连点鬼畜同时保持后期流畅节奏 */
  DROP_COOLDOWN_MS: 250,
  /** 投放后保护期（毫秒），避免刚落下经过警戒线时误触发警报 */
  DROP_GRACE_MS: 950,
  /** 随机投放的最大舰船索引（0~4 对应 Lv.0 逃生舱 ~ Lv.4 驱逐舰） */
  MAX_DROP_TIER: 4,
  /** 开始触发 TiDi（90%）的场上舰船数量阈值 */
  TIDI_START_SHIP_COUNT: 20,
  /** 降至最低 TiDi（10%）的场上舰船数量阈值（20~50 艘平滑降至 10% 子弹时间） */
  TIDI_MAX_SHIP_COUNT: 50,
  /** TiDi 90% 时的物理时间流速 */
  TIDI_MAX_TIME_SCALE: 0.92,
  /** TiDi 10% 时的物理时间流速（肉眼可见的缓慢子弹时间，同时保持 0.25s 冷却与即时瞄准不卡手感） */
  TIDI_MIN_TIME_SCALE: 0.32,
  /** 引力震荡冷却时间（毫秒） */
  SHAKE_COOLDOWN_MS: 12000,
  /** 引力震荡期间的警戒线警报豁免与顶部力场封顶时长（毫秒） */
  SHAKE_GRACE_MS: 3200,
  /** 泰坦长枪末日武器充能时间（毫秒） */
  LANCE_CHARGE_MS: 620,
  /** 泰坦长枪末日武器持续齐射时间（毫秒） */
  LANCE_FIRE_MS: 1100,
  /** 泰坦长枪末日武器熄灭消散时间（毫秒） */
  LANCE_FADE_MS: 320,
  /** 泰坦长枪光束毁伤半宽（像素） */
  LANCE_HALF_WIDTH: 34,
  /** 长枪末日武器伤害：对常规小船高伤秒杀，对旗舰伤害较低 */
  LANCE_SUBCAP_DAMAGE: 300,
  LANCE_CAPITAL_DAMAGE: 150,
  /** 玻色力场发生器（Boson）充能 / 持续 / 消散时长（毫秒） */
  BOSON_CHARGE_MS: 620,
  BOSON_FIRE_MS: 1250,
  BOSON_FADE_MS: 320,
  /** 玻色力场扇形锥体半张角（弧度，25° 即全角 50°）与有效射程 */
  BOSON_HALF_ANGLE: (25 * Math.PI) / 180,
  BOSON_RANGE: 440,
  /** 玻色力场伤害：小旗舰 2 发（300）、大航 4 发（225）、泰坦 8 发（175），小船低伤（35） */
  BOSON_SUBCAP_DAMAGE: 35,
  BOSON_CAPITAL_DAMAGE: 300,
  BOSON_SUPERCARRIER_DAMAGE: 225,
  BOSON_TITAN_DAMAGE: 175,
  /** 扫射末日（Reaper 扇形横扫长枪）充能 / 横扫 / 消散时长（毫秒） */
  REAPER_CHARGE_MS: 520,
  REAPER_SWEEP_MS: 1350,
  REAPER_FADE_MS: 300,
  /** 扫射末日扇形半张角（50°，即总横扫扇面 100°）与单束光枪半宽 */
  REAPER_HALF_ANGLE: (50 * Math.PI) / 180,
  REAPER_BEAM_HALF_WIDTH: 22,
  /** 扫射末日单次横扫伤害（低伤大范围，专用于批量清理 Lv.0~Lv.3 小船） */
  REAPER_DAMAGE: 90,
  /** 主动技能最大充能上限（鼓励玩家及时释放技能，避免无脑囤积） */
  MAX_STRIKE_CHARGES: 10,
  MAX_CARRIER_CHARGES: 4,
  MAX_LANCE_CHARGES: 4,
  MAX_SHAKE_CHARGES: 10,
  /** 两个泰坦相撞触发“末日武器超载”终极爆炸时的加分倍率 */
  TITAN_CLASH_MULTIPLIER: 2,
  /** 顶部「返回游戏大厅」跳转路径（子路径部署 /titan/ 时自动回到大厅根目录 /） */
  MAIN_SITE_URL: '../',
  /** 默认海报底部域名水印（线上部署时会自动读取当前访问域名与路径） */
  DEFAULT_WATERMARK: 'games.eve梗指南.top/titan',
}

/**
 * 11 级舰船基础配置（物理半径、估值、投放权重与护盾渐变色系）
 * 护盾色系随等级从深蓝 → 冰青 → 靛紫 → 琥珀金渐变
 */
export const SHIPS = [
  {
    tier: 0,
    level: 0,
    id: 'capsule',
    name: '逃生舱（蛋）',
    shortName: '逃生舱',
    englishName: 'Capsule',
    shipClass: 'POD',
    hullCode: 'POD-00',
    radius: 14,
    maxHp: 40,
    score: 1_000,
    dropWeight: 20,
    emoji: '🥚',
    flavor: '吉他门口的高危脆皮，谨防高套脑插惨案',
    /** 预留自定义贴图覆盖地址；留空时自动使用当前阵营皮肤的官方 EVE 渲染图 */
    imageUrl: '',
    shield: {
      core: '#0c2344',
      mid: '#1e4e8c',
      rim: '#60a5fa',
      glow: 'rgba(96, 165, 250, 0.78)',
      hull: '#dbeafe',
      accent: '#93c5fd',
    },
  },
  {
    tier: 1,
    level: 1,
    id: 'corvette',
    name: '新手船',
    shortName: '新手船',
    englishName: 'Corvette',
    shipClass: 'CORV',
    hullCode: 'CRV-01',
    radius: 19,
    maxHp: 50,
    score: 10_000,
    dropWeight: 22,
    emoji: '🔹',
    flavor: '空间站免费发放，附赠一门民用激光炮',
    imageUrl: '',
    shield: {
      core: '#0a2b4c',
      mid: '#0284c7',
      rim: '#38bdf8',
      glow: 'rgba(56, 189, 248, 0.8)',
      hull: '#e0f2fe',
      accent: '#7dd3fc',
    },
  },
  {
    tier: 2,
    level: 2,
    id: 'shuttle',
    name: '穿梭机',
    shortName: '穿梭机',
    englishName: 'Shuttle',
    shipClass: 'SHT',
    hullCode: 'SHT-02',
    radius: 24,
    maxHp: 60,
    score: 20_000,
    dropWeight: 22,
    emoji: '🛸',
    flavor: '秒跳 1.5 秒，高安跑图赶路必备座驾',
    imageUrl: '',
    shield: {
      core: '#073042',
      mid: '#0891b2',
      rim: '#22d3ee',
      glow: 'rgba(34, 211, 238, 0.82)',
      hull: '#cffafe',
      accent: '#67e8f9',
    },
  },
  {
    tier: 3,
    level: 3,
    id: 'frigate',
    name: '护卫舰',
    shortName: '护卫舰',
    englishName: 'Frigate',
    shipClass: 'FRIG',
    hullCode: 'FRG-03',
    radius: 30,
    maxHp: 80,
    score: 500_000,
    dropWeight: 20,
    emoji: '🚀',
    flavor: '高速环绕截击，小船队的灵魂与先锋',
    imageUrl: '',
    shield: {
      core: '#05343c',
      mid: '#0d9488',
      rim: '#2dd4bf',
      glow: 'rgba(45, 212, 191, 0.84)',
      hull: '#ccfbf1',
      accent: '#5eead4',
    },
  },
  {
    tier: 4,
    level: 4,
    id: 'destroyer',
    name: '驱逐舰',
    shortName: '驱逐舰',
    englishName: 'Destroyer',
    shipClass: 'DEST',
    hullCode: 'DST-04',
    radius: 36,
    maxHp: 100,
    score: 1_000_000,
    dropWeight: 16,
    emoji: '⚡',
    flavor: '吉他强拆党最爱，8 门高槽齐射教做人',
    imageUrl: '',
    shield: {
      core: '#0e2954',
      mid: '#2563eb',
      rim: '#38f2d8',
      glow: 'rgba(56, 242, 216, 0.84)',
      hull: '#dbeafe',
      accent: '#5eead4',
    },
  },
  {
    tier: 5,
    level: 5,
    id: 'cruiser',
    name: '巡洋舰',
    shortName: '巡洋舰',
    englishName: 'Cruiser',
    shipClass: 'CRU',
    hullCode: 'CRS-05',
    radius: 44,
    maxHp: 140,
    score: 10_000_000,
    dropWeight: 0,
    emoji: '💠',
    flavor: '制式会战中坚力量，火力与机动的黄金平衡',
    imageUrl: '',
    shield: {
      core: '#1d1b57',
      mid: '#4f46e5',
      rim: '#818cf8',
      glow: 'rgba(129, 140, 248, 0.86)',
      hull: '#e0e7ff',
      accent: '#a5b4fc',
    },
  },
  {
    tier: 6,
    level: 6,
    id: 'battlecruiser',
    name: '战列巡洋舰',
    shortName: '战巡',
    englishName: 'Battlecruiser',
    shipClass: 'BC',
    hullCode: 'BCR-06',
    radius: 52,
    maxHp: 180,
    score: 50_000_000,
    dropWeight: 0,
    emoji: '🔷',
    flavor: '披着重甲的锋利獠牙，团战推进利器',
    imageUrl: '',
    shield: {
      core: '#271554',
      mid: '#7c3aed',
      rim: '#a78bfa',
      glow: 'rgba(167, 139, 250, 0.88)',
      hull: '#ede9fe',
      accent: '#c4b5fd',
    },
  },
  {
    tier: 7,
    level: 7,
    id: 'battleship',
    name: '战列舰',
    shortName: '战列舰',
    englishName: 'Battleship',
    shipClass: 'BS',
    hullCode: 'BSL-07',
    radius: 61,
    maxHp: 240,
    score: 200_000_000,
    dropWeight: 0,
    emoji: '🛡️',
    flavor: '巨炮即真理，重型主力舰队的钢铁脊梁',
    imageUrl: '',
    shield: {
      core: '#351153',
      mid: '#9333ea',
      rim: '#d946ef',
      glow: 'rgba(217, 70, 239, 0.88)',
      hull: '#fae8ff',
      accent: '#f0abfc',
    },
  },
  {
    tier: 8,
    level: 8,
    id: 'capital',
    name: '航母 / 无畏舰',
    shortName: '小旗舰',
    englishName: 'Carrier / Dreadnought',
    shipClass: 'CAP',
    hullCode: 'CAP-08',
    radius: 71,
    maxHp: 600,
    score: 2_000_000_000,
    dropWeight: 0,
    emoji: '⚓',
    flavor: '点亮诱导即可进场，旗舰级战略威慑',
    imageUrl: '',
    shield: {
      core: '#421445',
      mid: '#c026d3',
      rim: '#f472b6',
      glow: 'rgba(244, 114, 182, 0.9)',
      hull: '#fce7f3',
      accent: '#fbbf24',
    },
  },
  {
    tier: 9,
    level: 9,
    id: 'supercarrier',
    name: '超级航母（大航）',
    shortName: '大航',
    englishName: 'Supercarrier',
    shipClass: 'SUPER',
    hullCode: 'SUP-09',
    radius: 82,
    maxHp: 900,
    score: 40_000_000_000,
    dropWeight: 0,
    emoji: '🌟',
    flavor: '铁骑舰载机遮天蔽日，联盟核心资产',
    imageUrl: '',
    shield: {
      core: '#472108',
      mid: '#d97706',
      rim: '#fbbf24',
      glow: 'rgba(251, 191, 36, 0.94)',
      hull: '#fef3c7',
      accent: '#fde68a',
    },
  },
  {
    tier: 10,
    level: 10,
    id: 'titan',
    name: '泰坦',
    shortName: '泰坦',
    englishName: 'Titan',
    shipClass: 'TITAN',
    hullCode: 'TTN-10',
    radius: 94,
    maxHp: 1400,
    score: 120_000_000_000,
    dropWeight: 0,
    emoji: '👑',
    flavor: '新伊甸终极神兵，末日武器已就绪',
    imageUrl: '',
    shield: {
      core: '#4d2b05',
      mid: '#f59e0b',
      rim: '#fef08a',
      glow: 'rgba(250, 204, 21, 1)',
      hull: '#fffbeb',
      accent: '#ffffff',
    },
  },
]

/**
 * 五大可切换阵营皮肤（全部 TypeID 与舰名均已通过 EVE 官方 ESI 接口逐一核验）
 */
export const FACTION_SKINS = [
  {
    id: 'classic',
    name: '星海经典',
    shortName: '经典',
    subtitle: '新伊甸人气明星舰队',
    accent: '#38bdf8',
    ships: [
      { typeId: 670, hullName: '太空舱', hullShort: '太空舱', hullEn: 'Capsule' },
      { typeId: 601, hullName: '伊毕斯号', hullShort: '伊毕斯', hullEn: 'Ibis' },
      { typeId: 672, hullName: '加达里穿梭机', hullShort: '穿梭机', hullEn: 'Caldari Shuttle' },
      { typeId: 33468, hullName: '阿斯特罗级', hullShort: '阿斯特罗', hullEn: 'Astero' },
      { typeId: 16240, hullName: '促进级', hullShort: '促进级', hullEn: 'Catalyst' },
      { typeId: 621, hullName: '狞獾级', hullShort: '狞獾级', hullEn: 'Caracal' },
      { typeId: 24698, hullName: '幼龙级', hullShort: '幼龙级', hullEn: 'Drake' },
      { typeId: 17918, hullName: '响尾蛇级', hullShort: '响尾蛇', hullEn: 'Rattlesnake' },
      { typeId: 19722, hullName: '纳迦法级', hullShort: '纳迦法', hullEn: 'Naglfar' },
      { typeId: 22852, hullName: '冥府级', hullShort: '冥府级', hullEn: 'Hel' },
      { typeId: 11567, hullName: '神使级', hullShort: '神使级', hullEn: 'Avatar' },
    ],
  },
  {
    id: 'amarr',
    name: '艾玛帝国',
    shortName: '艾玛',
    subtitle: '神圣黄金激光舰队 · 神使级',
    accent: '#facc15',
    ships: [
      { typeId: 670, hullName: '太空舱', hullShort: '太空舱', hullEn: 'Capsule' },
      { typeId: 596, hullName: '帝国号', hullShort: '帝国号', hullEn: 'Impairor' },
      { typeId: 11134, hullName: '艾玛穿梭机', hullShort: '艾玛穿梭', hullEn: 'Amarr Shuttle' },
      { typeId: 597, hullName: '惩罚者级', hullShort: '惩罚者', hullEn: 'Punisher' },
      { typeId: 16236, hullName: '强制者级', hullShort: '强制者', hullEn: 'Coercer' },
      { typeId: 2006, hullName: '启示级', hullShort: '启示级', hullEn: 'Omen' },
      { typeId: 24696, hullName: '先驱者级', hullShort: '先驱者', hullEn: 'Harbinger' },
      { typeId: 24692, hullName: '地狱天使级', hullShort: '地狱天使', hullEn: 'Abaddon' },
      { typeId: 23757, hullName: '执政官级', hullShort: '执政官', hullEn: 'Archon' },
      { typeId: 23919, hullName: '万古级', hullShort: '万古级', hullEn: 'Aeon' },
      { typeId: 11567, hullName: '神使级', hullShort: '神使级', hullEn: 'Avatar' },
    ],
  },
  {
    id: 'caldari',
    name: '加达里合众国',
    shortName: '加达里',
    subtitle: '钢铁盾抗导弹军团 · 勒维亚坦级',
    accent: '#60a5fa',
    ships: [
      { typeId: 670, hullName: '太空舱', hullShort: '太空舱', hullEn: 'Capsule' },
      { typeId: 601, hullName: '伊毕斯号', hullShort: '伊毕斯', hullEn: 'Ibis' },
      { typeId: 672, hullName: '加达里穿梭机', hullShort: 'C族穿梭', hullEn: 'Caldari Shuttle' },
      { typeId: 603, hullName: '小鹰级', hullShort: '小鹰级', hullEn: 'Merlin' },
      { typeId: 16238, hullName: '海燕级', hullShort: '海燕级', hullEn: 'Cormorant' },
      { typeId: 621, hullName: '狞獾级', hullShort: '狞獾级', hullEn: 'Caracal' },
      { typeId: 24698, hullName: '幼龙级', hullShort: '幼龙级', hullEn: 'Drake' },
      { typeId: 638, hullName: '乌鸦级', hullShort: '乌鸦级', hullEn: 'Raven' },
      { typeId: 23915, hullName: '奇美拉级', hullShort: '奇美拉', hullEn: 'Chimera' },
      { typeId: 23917, hullName: '飞龙级', hullShort: '飞龙级', hullEn: 'Wyvern' },
      { typeId: 3764, hullName: '勒维亚坦级', hullShort: '勒维亚坦', hullEn: 'Leviathan' },
    ],
  },
  {
    id: 'gallente',
    name: '盖伦特联邦',
    shortName: '盖伦特',
    subtitle: '无人机与疾速炮联邦 · 俄洛巴斯级',
    accent: '#34d399',
    ships: [
      { typeId: 670, hullName: '太空舱', hullShort: '太空舱', hullEn: 'Capsule' },
      { typeId: 606, hullName: '维拉托尔号', hullShort: '维拉托尔', hullEn: 'Velator' },
      { typeId: 11129, hullName: '盖伦特穿梭机', hullShort: 'G族穿梭', hullEn: 'Gallente Shuttle' },
      { typeId: 593, hullName: '特里斯坦级', hullShort: '特里斯坦', hullEn: 'Tristan' },
      { typeId: 16240, hullName: '促进级', hullShort: '促进级', hullEn: 'Catalyst' },
      { typeId: 626, hullName: '狂怒者级', hullShort: '狂怒者', hullEn: 'Vexor' },
      { typeId: 24700, hullName: '弥洱米顿级', hullShort: '弥洱米顿', hullEn: 'Myrmidon' },
      { typeId: 641, hullName: '万王宝座级', hullShort: '万王宝座', hullEn: 'Megathron' },
      { typeId: 23911, hullName: '绝念级', hullShort: '绝念级', hullEn: 'Thanatos' },
      { typeId: 23913, hullName: '夜神级', hullShort: '夜神级', hullEn: 'Nyx' },
      { typeId: 671, hullName: '俄洛巴斯级', hullShort: '俄洛巴斯', hullEn: 'Erebus' },
    ],
  },
  {
    id: 'minmatar',
    name: '米玛塔尔共和国',
    shortName: '米玛塔尔',
    subtitle: '高速射弹风暴舰队 · 拉格纳洛克级',
    accent: '#fb923c',
    ships: [
      { typeId: 670, hullName: '太空舱', hullShort: '太空舱', hullEn: 'Capsule' },
      { typeId: 588, hullName: '死神号', hullShort: '死神号', hullEn: 'Reaper' },
      { typeId: 11132, hullName: '米玛塔尔穿梭机', hullShort: 'M族穿梭', hullEn: 'Minmatar Shuttle' },
      { typeId: 587, hullName: '裂谷级', hullShort: '裂谷级', hullEn: 'Rifter' },
      { typeId: 16242, hullName: '长尾鲛级', hullShort: '长尾鲛', hullEn: 'Thrasher' },
      { typeId: 622, hullName: '刺客级', hullShort: '刺客级', hullEn: 'Stabber' },
      { typeId: 24702, hullName: '暴风级', hullShort: '暴风级', hullEn: 'Hurricane' },
      { typeId: 639, hullName: '狂暴级', hullShort: '狂暴级', hullEn: 'Tempest' },
      { typeId: 24483, hullName: '尼铎格尔级', hullShort: '尼铎格尔', hullEn: 'Nidhoggur' },
      { typeId: 22852, hullName: '冥府级', hullShort: '冥府级', hullEn: 'Hel' },
      { typeId: 23773, hullName: '拉格纳洛克级', hullShort: '拉格纳洛克', hullEn: 'Ragnarok' },
    ],
  },
]

/**
 * 游戏双档难度模式配置（采用方案 1 经典西瓜半径体系）
 * - easy（简单版）：Lv.1 新手船起投，配载「末日武器 · 引力传输力场振荡器」（初始 5 次，12 秒冷却，合泰坦 +1 次）
 * - normal（中等版 · 默认）：Lv.0 太空舱起投，配载「末日武器 · 引力传输力场振荡器」（初始 3 次，18 秒冷却，合泰坦 +1 次）
 */
export const DIFFICULTY_MODES = [
  {
    id: 'easy',
    name: '简单版',
    shortName: '简单',
    description: 'Lv.1 新手船起投 · 引力振荡器初始 5 次（12 秒冷却 · 合泰坦 +1）',
    accent: '#34d399',
    allowShake: true,
    initialShakeCharges: 5,
    shakeCooldownMs: 12000,
    minDropTier: 1,
    maxDropTier: 4,
    dropWeights: {
      1: 24,
      2: 26,
      3: 26,
      4: 24,
    },
  },
  {
    id: 'normal',
    name: '中等版',
    shortName: '中等',
    description: 'Lv.0 太空舱起投 · 引力振荡器初始 3 次（18 秒冷却 · 合泰坦 +1）',
    accent: '#38bdf8',
    allowShake: true,
    initialShakeCharges: 3,
    shakeCooldownMs: 18000,
    minDropTier: 0,
    maxDropTier: 4,
    dropWeights: {
      0: 20,
      1: 22,
      2: 22,
      3: 20,
      4: 16,
    },
  },
]

export const DEFAULT_DIFFICULTY_ID = 'normal'
export const DEFAULT_FACTION_ID = 'classic'
export const TITAN_FLEET_LIMIT = 256
export const TITAN_TIER = SHIPS.length - 1
/** 旗舰起始等级索引（Lv.9 小旗舰 / Lv.10 大航 / Lv.11 泰坦），质量过大免疫虫洞传输 */
export const CAPITAL_MIN_TIER = 8

/**
 * 五大阵营对应的泰坦长枪末日武器配置（不同种族对应不同伤害属性与专属光束色系）
 * 官方图标 TypeID 40631（“神圣命运”电磁长枪）
 */
export const FACTION_LANCE_WEAPONS = {
  classic: {
    name: '「神圣命运」电磁长枪',
    shortName: '电磁长枪',
    damageType: 'EM',
    iconTypeId: 40631,
    core: '#ffffff',
    primary: '#facc15',
    outer: '#f59e0b',
    glow: 'rgba(250, 204, 21, 0.92)',
    guide: '#60a5fa',
    guideFill: 'rgba(96, 165, 250, 0.14)',
    sparks: ['#ffffff', '#fef08a', '#facc15', '#f59e0b', '#fbbf24'],
  },
  amarr: {
    name: '「神圣命运」电磁长枪',
    shortName: '电磁长枪',
    damageType: 'EM',
    iconTypeId: 40631,
    core: '#ffffff',
    primary: '#facc15',
    outer: '#d97706',
    glow: 'rgba(250, 204, 21, 0.94)',
    guide: '#60a5fa',
    guideFill: 'rgba(96, 165, 250, 0.15)',
    sparks: ['#ffffff', '#fef08a', '#facc15', '#f59e0b', '#fde047'],
  },
  caldari: {
    name: '「冰霜之触」动能长枪',
    shortName: '动能长枪',
    damageType: 'KIN',
    iconTypeId: 40631,
    core: '#ffffff',
    primary: '#38bdf8',
    outer: '#0284c7',
    glow: 'rgba(56, 189, 248, 0.94)',
    guide: '#7dd3fc',
    guideFill: 'rgba(56, 189, 248, 0.16)',
    sparks: ['#ffffff', '#e0f2fe', '#7dd3fc', '#38bdf8', '#0284c7'],
  },
  gallente: {
    name: '「极光之矛」热能长枪',
    shortName: '热能长枪',
    damageType: 'THM',
    iconTypeId: 40631,
    core: '#ffffff',
    primary: '#34d399',
    outer: '#059669',
    glow: 'rgba(52, 211, 153, 0.94)',
    guide: '#6ee7b7',
    guideFill: 'rgba(52, 211, 153, 0.16)',
    sparks: ['#ffffff', '#d1fae5', '#6ee7b7', '#34d399', '#10b981'],
  },
  minmatar: {
    name: '「诸神黄昏」爆炸长枪',
    shortName: '爆炸长枪',
    damageType: 'EXP',
    iconTypeId: 40631,
    core: '#ffffff',
    primary: '#fb923c',
    outer: '#dc2626',
    glow: 'rgba(251, 146, 60, 0.94)',
    guide: '#fdba74',
    guideFill: 'rgba(251, 146, 60, 0.16)',
    sparks: ['#ffffff', '#ffedd5', '#fdba74', '#fb923c', '#ef4444'],
  },
}

/**
 * 玻色力场发生器（Bosonic Field Generator）配置（通用泰坦末日武器，官方图标 TypeID 40633）
 * 冰蓝时空扭曲扇形波前，专克旗舰（Lv.9~Lv.11），对小船伤害极低
 */
export const BOSON_WEAPON_CONFIG = {
  name: '玻色力场发生器',
  shortName: '玻色力场',
  damageType: 'BOSON',
  iconTypeId: 40633,
  core: '#ffffff',
  primary: '#38bdf8',
  outer: '#1d4ed8',
  accent: '#818cf8',
  glow: 'rgba(56, 189, 248, 0.92)',
  guide: '#60a5fa',
  guideFill: 'rgba(56, 189, 248, 0.14)',
  sparks: ['#ffffff', '#e0f2fe', '#7dd3fc', '#38bdf8', '#818cf8'],
}

/**
 * 获取指定阵营对应的长枪末日武器配置
 * @param {string} [factionId]
 */
export function getFactionLanceConfig(factionId = DEFAULT_FACTION_ID) {
  return FACTION_LANCE_WEAPONS[factionId] || FACTION_LANCE_WEAPONS.classic
}

const FACTION_REAPER_NAMES = {
  classic: '「神圣收割」电磁收割者',
  amarr: '「神圣收割」电磁收割者',
  caldari: '「极寒收割」动能收割者',
  gallente: '「断头台」热能收割者',
  minmatar: '「裂空收割」爆炸收割者',
}

/**
 * 获取指定阵营对应的收割者末日武器（Reaper 扇形横扫光束）配置
 * 官方图标 TypeID 40632（“神圣收割”电磁收割者）
 * @param {string} [factionId]
 */
export function getFactionReaperConfig(factionId = DEFAULT_FACTION_ID) {
  const base = getFactionLanceConfig(factionId)
  return {
    ...base,
    name: FACTION_REAPER_NAMES[factionId] || FACTION_REAPER_NAMES.classic,
    shortName: '收割者',
    iconTypeId: 40632,
  }
}

/**
 * 根据当前场上舰船数量与警戒状态计算渐进式 EVE TiDi 状态（90% -> 10%）
 * - < 20 艘且安全：100%（未触发，timeScale = 1.0）
 * - 20 艘起从 90% 开始，随在场舰船增多平滑降低，在场满 50 艘达到 10%
 * - 濒临警戒线（warning）最高不超过 30%；舰船越线临界（breach）依然直接触发 10% 子弹时间
 * - 物理流速从 0.92 平滑降至 0.32：10% 时肉眼明显缓慢，但不影响瞄准、0.25s 投放冷却与越线临界判定
 *
 * @param {number} shipCount
 * @param {'safe' | 'warning' | 'breach'} [dangerStatus='safe']
 */
export function computeTiDiState(
  shipCount,
  dangerStatus = 'safe',
  maxShipCount = GAME_CONFIG.TIDI_MAX_SHIP_COUNT
) {
  const safeCount = Math.max(0, Math.floor(Number(shipCount) || 0))
  let percent = 100

  if (safeCount >= GAME_CONFIG.TIDI_START_SHIP_COUNT) {
    const span = Math.max(1, maxShipCount - GAME_CONFIG.TIDI_START_SHIP_COUNT)
    const progress = Math.min(1, (safeCount - GAME_CONFIG.TIDI_START_SHIP_COUNT) / span)
    percent = Math.max(10, Math.round(90 - progress * 80))
  }

  let reason = percent < 100 ? `同屏 ${safeCount} 艘舰船拥堵` : ''

  if (dangerStatus === 'breach') {
    percent = 10
    reason = '越线临界 · 子弹时间救场'
  } else if (dangerStatus === 'warning') {
    if (percent > 30) {
      percent = 30
      reason = '船体濒临警戒线'
    }
  }

  const active = percent < 100
  if (!active) {
    return { active: false, percent: 100, timeScale: 1, reason: '' }
  }

  // 将 90%..10% 线性映射至 0.92..0.32（保留 2 位小数）
  const ratio = (90 - percent) / 80
  const rawScale =
    GAME_CONFIG.TIDI_MAX_TIME_SCALE -
    ratio * (GAME_CONFIG.TIDI_MAX_TIME_SCALE - GAME_CONFIG.TIDI_MIN_TIME_SCALE)
  const timeScale = Math.round(rawScale * 100) / 100

  return { active: true, percent, timeScale, reason }
}

/**
 * 获取难度模式配置（无效 ID 自动回退为中等版）
 * @param {string} [difficultyId]
 */
export function getDifficultyMode(difficultyId = DEFAULT_DIFFICULTY_ID) {
  return DIFFICULTY_MODES.find((d) => d.id === difficultyId) || DIFFICULTY_MODES[1]
}

/**
 * 获取阵营皮肤配置（无效 ID 时自动回退为星海经典）
 * @param {string} [factionId]
 */
export function getFactionSkin(factionId = DEFAULT_FACTION_ID) {
  return FACTION_SKINS.find((f) => f.id === factionId) || FACTION_SKINS[0]
}

/**
 * 构建单个舰船的多源官方渲染图回退列表（复用 @eve-games/shared 双图床机制）
 * @param {number} typeId
 * @param {string} [customImageUrl]
 * @returns {string[]}
 */
export function getShipImageUrls(typeId, customImageUrl = '') {
  return getEveRenderUrls(typeId, customImageUrl, { size: 256 })
}

/**
 * v2.0 泰坦工业产能跃升（简单版：爽打满编节奏；中等版：硬核运营节奏；v1.0 怀旧版不启用）
 */
export const TITAN_PRODUCTION_TIERS = [
  {
    stage: 1,
    stageName: '产能 I 级',
    minTitans: 10,
    minTier: 2,
    maxTier: 5,
    radiusScale: 0.9,
    label: '穿梭～巡洋（Lv.2～5）',
    dropWeights: { 2: 24, 3: 26, 4: 26, 5: 24 },
  },
  {
    stage: 2,
    stageName: '产能 II 级',
    minTitans: 30,
    minTier: 3,
    maxTier: 6,
    radiusScale: 0.82,
    label: '护卫～战巡（Lv.3～6）',
    dropWeights: { 3: 24, 4: 26, 5: 26, 6: 24 },
  },
  {
    stage: 3,
    stageName: '产能 III 级',
    minTitans: 80,
    minTier: 4,
    maxTier: 7,
    radiusScale: 0.74,
    label: '驱逐～战列（Lv.4～7）',
    dropWeights: { 4: 24, 5: 26, 6: 26, 7: 24 },
  },
  {
    stage: 4,
    stageName: '产能 IV 级',
    minTitans: 160,
    minTier: 5,
    maxTier: 7,
    radiusScale: 0.68,
    label: '巡洋～战列（Lv.5～7）',
    dropWeights: { 5: 25, 6: 35, 7: 40 },
  },
]

/** 中等模式平衡版产能跃升（12/40/100 艘，最高驱逐～战列，缩放至 0.78，实战约 1～1.5 小时满编） */
export const NORMAL_PRODUCTION_TIERS = [
  {
    stage: 1,
    stageName: '产能 I 级',
    minTitans: 12,
    minTier: 2,
    maxTier: 5,
    radiusScale: 0.93,
    label: '穿梭～巡洋（Lv.2～5）',
    dropWeights: { 2: 24, 3: 26, 4: 26, 5: 24 },
  },
  {
    stage: 2,
    stageName: '产能 II 级',
    minTitans: 40,
    minTier: 3,
    maxTier: 6,
    radiusScale: 0.86,
    label: '护卫～战巡（Lv.3～6）',
    dropWeights: { 3: 24, 4: 26, 5: 26, 6: 24 },
  },
  {
    stage: 3,
    stageName: '产能 III 级',
    minTitans: 100,
    minTier: 4,
    maxTier: 7,
    radiusScale: 0.78,
    label: '驱逐～战列（Lv.4～7）',
    dropWeights: { 4: 24, 5: 26, 6: 26, 7: 24 },
  },
]

/**
 * 获取当前产能阶段对应的舰船缩放倍率（随后期高阶投放自动拉远视角，避免棋盘拥挤）
 * @param {number} titanCount
 * @param {boolean} [enabled=true]
 * @param {string} [difficultyId='easy']
 */
export function getProductionRadiusScale(titanCount = 0, enabled = true, difficultyId = 'easy') {
  const stage = getProductionStage(titanCount, enabled, difficultyId)
  return stage?.radiusScale ?? 1
}

/**
 * 获取当前泰坦数对应的产能跃升阶段（未达门槛或未启用时返回 null）
 * @param {number} titanCount
 * @param {boolean} [enabled=true]
 * @param {string} [difficultyId='easy']
 */
export function getProductionStage(titanCount = 0, enabled = true, difficultyId = 'easy') {
  if (!enabled) return null
  const tiers = difficultyId === 'normal' ? NORMAL_PRODUCTION_TIERS : TITAN_PRODUCTION_TIERS
  const count = Math.max(0, Math.floor(Number(titanCount) || 0))
  for (let i = tiers.length - 1; i >= 0; i--) {
    if (count >= tiers[i].minTitans) {
      return tiers[i]
    }
  }
  return null
}

/**
 * 按当前难度权重随机抽取下一艘可投放舰船（支持 v2.0 泰坦产能跃升）
 * - 简单版初始：Lv.1 新手船 ~ Lv.4 驱逐舰（10/30/80/160 艘阶梯升级）
 * - 中等版初始：Lv.0 太空舱 ~ Lv.4 驱逐舰（15/50/120 艘收紧升级）
 * @param {() => number} [rng=Math.random]
 * @param {string} [difficultyId=DEFAULT_DIFFICULTY_ID]
 * @param {{ titanCount?: number, enableProductionBoost?: boolean }} [options]
 * @returns {number} 舰船等级索引
 */
export function pickRandomDropTier(
  rng = Math.random,
  difficultyId = DEFAULT_DIFFICULTY_ID,
  options = {},
) {
  const mode = getDifficultyMode(difficultyId)
  const stage = getProductionStage(options.titanCount, Boolean(options.enableProductionBoost), mode.id)
  const weights = stage ? stage.dropWeights : mode.dropWeights
  const pool = Object.entries(weights)
    .map(([tierStr, weight]) => ({ tier: Number(tierStr), weight: Number(weight) || 0 }))
    .filter((entry) => entry.weight > 0)

  const totalWeight = pool.reduce((sum, entry) => sum + entry.weight, 0)
  if (totalWeight <= 0) return stage ? stage.minTier : mode.minDropTier

  const roll = rng() * totalWeight
  let acc = 0
  for (const entry of pool) {
    acc += entry.weight
    if (roll < acc) {
      return entry.tier
    }
  }
  return pool[0].tier
}

/**
 * 安全获取基础舰船配置（越界时自动钳制在有效范围）
 * @param {number} tier
 */
export function getShipConfig(tier) {
  const idx = Math.max(0, Math.min(SHIPS.length - 1, Math.floor(Number(tier) || 0)))
  return SHIPS[idx]
}

/**
 * 获取融合当前阵营皮肤信息后的完整舰船配置（含官方真实舰名、TypeID 与双图床回退链）
 * @param {number} tier
 * @param {string} [factionId]
 */
export function getFactionShipConfig(tier, factionId = DEFAULT_FACTION_ID) {
  const base = getShipConfig(tier)
  const skin = getFactionSkin(factionId)
  const skinShip = skin.ships[base.tier] || skin.ships[0]
  const imageUrls = getShipImageUrls(skinShip.typeId, base.imageUrl)
  return {
    ...base,
    factionId: skin.id,
    factionName: skin.name,
    typeId: skinShip.typeId,
    hullName: skinShip.hullName,
    hullShort: skinShip.hullShort,
    hullEn: skinShip.hullEn,
    imageUrls,
  }
}
