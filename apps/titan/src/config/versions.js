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
    summary: '合成大航派出重型铁骑，合成泰坦解锁四种末日武器。每艘舰船都有独立血量。',
    highlights: [
      '每合成一艘小旗舰获得 1 次定点击毁：消耗 1 次可击毁战列及以下舰船，瞄准旗舰可发动无畏炸弹直接秒杀（满血 5 / 10 / 20 次，按旗舰当前血量百分比动态递减）。',
      '铁骑轰炸每合成一艘大航充能 1 次，最多存 4 次，冷却 5 秒。合成泰坦后仍可使用剩余次数。',
      '3 架重型铁骑投下 6 枚导弹，秒杀范围内 Lv.0～5（巡洋及以下）舰船，对 Lv.6 战巡与 Lv.7 战列造成 150 点重创（打残）。轰炸不计分。',
      '引力传输力场振荡器可重新分布常规舰船，旗舰免疫。简单版初始 5 次，中等版 3 次。每合成一艘泰坦补充 1 次。',
      '每艘泰坦还提供 1 发共享末日充能。单体末日随阵营呈现金色主炮、导弹群、多炮齐射或青绿聚能束，可指定旗舰，满血小旗舰、大航、泰坦分别需要 1、2、4 发。长枪可直线贯穿小船，玻色力场在 50° 扇区内对小旗舰需 2 发、大航需 4 发（泰坦免疫），收割者横扫 100° 范围内的小船。',
      '从 Lv.0 太空舱到 Lv.10 泰坦，11 级舰船各有 40～1400 点血量，受损时显示血条。长枪特效随五大阵营变色。',
      '同屏舰船从 20 艘增至 50 艘时，TiDi 逐步降至 10%。升级空间音效，支持自动存盘和断点续玩。',
      '对照 EVE 256 人舰队上限，单局合出第 256 艘泰坦即达成「满编泰坦舰队」胜利通关并弹出专属祝贺战报。',
      '点击舰队估值查看最近三局和各难度历史最高战绩。页脚新增站点说明，结算页可关注作者的 B 站动态。',
    ],
    features: { enableCarrier: true, enableGtfo: true, enableTitanWeapons: true, enableShipHp: true, tidiMaxShipCount: 50 },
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
      '纯粹合成规则：关闭引力传输力场振荡器、单体/长枪/玻色/收割者末日与舰船血量，原汁原味经典物理堆叠手感。',
      '保留核心特色：11 级官方 EVE 舰船（Lv.0 太空舱 ～ Lv.10 泰坦）、五大阵营皮肤、双泰坦相撞终极爆炸与经典低结构警报。',
      '同步渐进式 TiDi：与 v2.1 保持一致（20～50 艘平滑降至 10% 子弹时间，越线临界同样触发子弹时间）。',
      '独立存盘隔离：怀旧版与 v2.1 局中存档互不覆盖，可随时切换回来继续。',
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
