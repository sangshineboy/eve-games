/**
 * 《合成大泰坦》版本注册表、更新日志与怀旧版特性开关
 *
 * 约定：
 * - 每次发布大版本改动时在此追加版本记录；
 * - 历史版本通过 `features` 开关保留真实可游玩的怀旧规则，方便玩家随时切回喜爱的经典版本。
 */

export const CURRENT_VERSION_ID = '2.1'

export const GAME_VERSIONS = [
  {
    id: '2.1', tag: 'v2.1', shortTag: 'v2.1',
    title: 'v2.1 · 超级航母武器版', badgeLabel: '当前最新',
    releaseDate: '2026-12-26', isCurrent: true, isLegacy: false,
    summary: '合成大航解锁铁骑轰炸，保留 v2.0 的投放和难度参数。',
    highlights: [
      '每艘大航提供 1 次轰炸充能，上限 3 次，冷却 5 秒。合成泰坦后仍可使用。',
      '点击舰队估值查看本机最近三局和各难度历史最高战绩。',
      '铁骑轰炸派出 3 架重型铁骑投下 6 枚炸弹，清除 Lv.0～3，驱逐舰受到 50 点伤害，轰炸不计分。',
    ],
    features: { enableCarrier: true, enableGtfo: true, enableTitanWeapons: true, enableShipHp: true, tidiMaxShipCount: 50 },
  },
  {
    id: '2.0',
    tag: 'v2.0',
    shortTag: 'v2.0',
    title: 'v2.0 · 末日军械版',
    badgeLabel: '末日军械',
    releaseDate: '2026-12-26',
    isCurrent: false,
    isLegacy: false,
    summary: '实装四大泰坦末日武器与舰船血量系统，等级正式规范为 Lv.0 太空舱 ～ Lv.10 泰坦。',
    highlights: [
      '四大泰坦超级武器：简单/中等版分别配载 5 次/3 次「引力传输力场振荡器」（虫洞随机移动常规船、旗舰免疫，合泰坦 +1 次）；合出泰坦同步攒 1 发充能，可任选发射「长枪」（反小船·五大阵营配色）、「玻色力场」（50° 扇形反旗舰）或「收割者」（100° 横扫清小船）。',
      '舰船血量与克制机制：11 级舰船拥有独立血量（Lv.0 40 HP ～ Lv.10 1400 HP），受损实时显示护盾/结构血条。',
      '等级编号规范：太空舱起算 Lv.0，泰坦为 Lv.10。',
      'TiDi 与体验打磨：在场 20～50 艘平滑降至 10% 子弹时间；升级 v2 空间音效、局中自动存盘断点续玩、站群标准页脚与结算页 B 站引流。',
    ],
    features: {
      enableGtfo: true,
      enableTitanWeapons: true,
      enableShipHp: true,
      tidiMaxShipCount: 50,
    },
  },
  {
    id: '1.0',
    tag: 'v1.0 怀旧版',
    shortTag: 'v1.0',
    title: 'v1.0 · 初代经典怀旧版',
    badgeLabel: '怀旧服',
    releaseDate: '2026-12-25',
    isCurrent: false,
    isLegacy: true,
    summary: '回归初代纯粹物理合成玩法：无主动末日武器、无血量系统，凭落点与堆叠硬核手搓泰坦。',
    highlights: [
      '纯粹合成规则：关闭引力传输力场振荡器、长枪/玻色/收割者末日与舰船血量，原汁原味经典物理堆叠手感。',
      '保留核心特色：11 级官方 EVE 舰船（Lv.0 太空舱 ～ Lv.10 泰坦）、五大阵营皮肤、双泰坦相撞终极爆炸与经典低结构警报。',
      '同步渐进式 TiDi：与 v2.0 保持一致（20～50 艘平滑降至 10% 子弹时间，越线临界同样触发子弹时间）。',
      '独立存盘隔离：怀旧版与 v2.0 局中存档互不覆盖，可随时切换回来继续。',
    ],
    features: {
      enableGtfo: false,
      enableTitanWeapons: false,
      enableShipHp: false,
      tidiMaxShipCount: 50,
    },
  },
]

/**
 * 获取版本配置（无效版本号自动回退到当前最新版本）
 * @param {string} [versionId]
 */
export function getGameVersion(versionId = CURRENT_VERSION_ID) {
  return GAME_VERSIONS.find((v) => v.id === versionId) || GAME_VERSIONS[0]
}
