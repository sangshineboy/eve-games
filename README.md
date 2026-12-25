# 星海漫游笔记 · EVE 小游戏合集（`eve-games` Monorepo）

面向 `games.xn--eve-0i3e503eduh.top`（`games.eve梗指南.top`）构建的单仓多游戏纯静态前端 Monorepo（`pnpm workspace`），统一输出纯静态产物到根目录 `dist/`，可直接部署到任意静态 Web 服务或边缘 Pages 平台。

## 目录结构

```text
eve-games/
├─ package.json                        # 根脚本（pnpm build / test / dev:hub / dev:titan / serve:dist）
├─ pnpm-workspace.yaml                 # 工作区声明：packages/* + apps/*
├─ 启动EVE小游戏合集.bat                # Windows 一键双击本地启动器（固定端口 4185）
├─ scripts/
│  ├─ build-all.mjs                    # 自动构建大厅 -> dist/ 及全部 apps/<slug> -> dist/<slug>/
│  └─ serve-dist.mjs                   # 本地静态预览服务（支持 / 与 /<slug>/ 访问）
├─ packages/
│  └─ shared/                          # @eve-games/shared 跨游戏公共包
│     └─ src/
│        ├─ eveAssets.js               # EVE 官方国服 ⇄ 欧服双图床 Render/Icon 回退加载器
│        ├─ format.js                  # EVE ISK（万/亿/万亿）与 YC 纪年时间格式化
│        ├─ storage.js                 # 同域 localStorage 工具与大厅战绩墙摘要协议
│        ├─ share.js                   # URL-safe Base64 ?c=... 挑战编解码与剪贴板兼容复制
│        ├─ theme.js                   # 站群跨子域深浅色主题同步（eve_theme）
│        ├─ visitorCounts.js           # 站点访问统计与 30 分钟防刷新冷却
│        ├─ playCounts.js              # 全服开局数独立统计
│        └─ siteCompliance.js          # 站群统一备案、Fenris Creations 声明、联系方式与友链
├─ apps/
│  ├─ hub/                             # 游戏大厅首页（/）
│  │  └─ src/games.json                # 声明式小游戏注册表
│  └─ titan/                           # 《合成大泰坦》（/titan/）
└─ dist/                               # pnpm build 生成的统一静态产物
   ├─ index.html                       # 大厅首页（/）
   └─ titan/index.html                 # 《合成大泰坦》（/titan/）
```

## 快速开始

```bash
pnpm install
pnpm test        # 运行公共包与全部子游戏单测
pnpm build       # 一键构建大厅与所有子游戏并拼装至 dist/
pnpm serve:dist  # 启动本地预览（http://127.0.0.1:4185/）
```

Windows 用户也可直接双击根目录的 `启动EVE小游戏合集.bat`。

---

## 3 步新增一款小游戏

以后每做一款新小游戏（例如《新伊甸舰船辨识》，slug 为 `silhouette`），只需 3 步：

1. **新建应用目录 `apps/silhouette/`**
   - `package.json` 声明 `"@eve-games/shared": "workspace:*"` 并提供 `"build": "vite build"`；
   - `vite.config.js` 设置 `base: './'`（确保相对路径在 `/silhouette/` 子路径下运行正常）；
   - 游戏顶部放一个 `href="../"` 的「返回游戏大厅」链接。
2. **接入大厅战绩墙（可选，1 行代码）**
   - 在游戏结算时调用 `@eve-games/shared` 的 `saveGameHubSummary('silhouette', { headline: '最高连对 28 艘', totalPlays })`，大厅卡片就会自动展示本机战绩。
3. **在 `apps/hub/src/games.json` 登记或切换状态为 `"live"`**
   - 运行 `pnpm build`，`scripts/build-all.mjs` 会自动扫描 `apps/silhouette` 并输出到 `dist/silhouette/`。

## 静态托管

构建产物为纯静态文件（位于 `dist/`），所有资源均使用相对路径，可直接部署到 **Cloudflare Pages**、**Vercel**、**GitHub Pages** 或任意静态 Web 服务器（构建命令 `pnpm build`，输出目录 `dist`）。
