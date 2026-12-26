/**
 * @eve-games/shared - 星海漫游笔记 · 小游戏合集站群统一合规与友链配置
 * 对齐工作区 `share/standards/copy.md` 与 `share/standards/footer.md` 标准口径
 */

export const SITE_COMPLIANCE = {
  brandName: '星海漫游笔记',
  siteTitle: '星海漫游笔记 · 小游戏',
  domainDisplay: 'games.eve梗指南.top',
  siteUrl: 'https://games.xn--eve-0i3e503eduh.top/',
  mainSiteUrl: 'https://xn--eve-0i3e503eduh.top/',
  copyrightText: '© 2026 星海漫游笔记',
  icpNumber: '苏ICP备2026104062号-1',
  icpUrl: 'https://beian.miit.gov.cn/',
  publicSecurityNumber: '',
  githubRepoUrl: 'https://github.com/sangshineboy/eve-games',
  githubIssuesUrl: 'https://github.com/sangshineboy/eve-games/issues/new',
  contactEmail: 'sangshineboy@qq.com',
  qqGroupNumber: '684345223',
  qqGroupUrl: 'https://qm.qq.com/q/EPRc1bJbCU',
  aboutParagraphs: [
    '本站为「星海漫游笔记」系列下的纯前端太空科幻与新伊甸主题网页小游戏合集，完全免费、无广告、无账号系统，适合在桌面浏览器或手机 QQ 群内随时点开摸鱼游玩。',
    '本站与同系列词条笔记、实用工具索引、热门视频整理、经典故事整理、黑话本及趣味自测试卷板块互联，所有内容均以个人学习与社区文化娱乐交流为目的，不提供商业服务，与任何游戏开发商、发行商或官方机构无隶属或合作关系。',
  ],
  unofficialNotice:
    '本站为独立的个人非经营性学习与娱乐记录网站，与任何游戏开发商、发行商、版权方或相关官方机构均无关联，亦未受其赞助或背书。本站提及的所有商标、标识、名称及素材，其合法权利均归各自所有者所有。',
  eveIpNoticeZh:
    'EVE Online 及相关商标归 Fenris Creations 所有。本站为玩家独立创建和维护的非官方项目，与 Fenris Creations 无隶属关系，亦未获得其官方背书。',
  eveIpNoticeEn:
    'EVE Online and all related marks are the property of Fenris Creations. This is an independent fan project and is neither affiliated with nor endorsed by Fenris Creations.',
  eveContentTermsUrl:
    'https://support.eveonline.com/hc/en-us/articles/8563917741084-EVE-Online-Content-Creation-Terms-of-Use',
  privacyNotice:
    '本站为纯静态前端小游戏合集，不设账号注册，不主动收集个人身份信息。本站仅使用浏览器本地存储（LocalStorage）保存你的个人游戏最高战绩、难度与阵营皮肤偏好、静音设置及 30 分钟访问统计防刷新冷却标记，并通过同域 Cookie（eve_theme）在站群各子域名之间同步浅色/深色主题；此外包含不关联个人身份的基础匿名访问计数。你可随时在浏览器中清除这些本地数据。',
  friendLinks: [
    { label: '主站 · 梗指南', domain: 'eve梗指南.top', url: 'https://xn--eve-0i3e503eduh.top/' },
    { label: '工具箱', domain: 'tools.eve梗指南.top', url: 'https://tools.xn--eve-0i3e503eduh.top/' },
    { label: '视频榜', domain: 'videos.eve梗指南.top', url: 'https://videos.xn--eve-0i3e503eduh.top/' },
    { label: '故事集', domain: 'tieba.eve梗指南.top', url: 'https://tieba.xn--eve-0i3e503eduh.top/' },
    { label: '黑话本', domain: 'lingo.eve梗指南.top', url: 'https://lingo.xn--eve-0i3e503eduh.top/' },
    { label: '试卷集', domain: 'exams.eve梗指南.top', url: 'https://exams.xn--eve-0i3e503eduh.top/' },
  ],
}

/**
 * 《合成大泰坦》B 站宣传视频入口配置
 * 上传 B 站后，把视频链接填进下方 url（如 'https://www.bilibili.com/video/BVxxxxxxxxxx/'），
 * 游戏大厅卡片、游戏顶栏、图鉴/战术须知、结算弹窗与页脚将自动显示入口；留空时自动隐藏。
 */
export const TITAN_PROMO_VIDEO = {
  url: 'https://www.bilibili.com/video/BV1xXSJzGEvt/',
  title: '观看《合成大泰坦》B 站宣传片',
  shortLabel: '宣传片',
  subtitle: '1 分钟看懂 11 级旗舰合成、无畏炸弹与四种泰坦末日玩法',
}
