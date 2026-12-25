/**
 * Monorepo 统一静态构建拼装脚本
 *
 * 构建规则：
 * 1. 构建 `apps/hub` 并输出至根目录 `dist/`（对应 https://games.xn--eve-0i3e503eduh.top/）
 * 2. 自动扫描 `apps/` 下其余每个小游戏子目录 `<slug>`，逐个构建并输出至 `dist/<slug>/`
 *    （例如 `apps/titan` -> `dist/titan/`）
 *
 * 以后新增小游戏时，只需新建 `apps/<slug>/` 并在 `apps/hub/src/games.json` 登记，无需改动本脚本。
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const ROOT_DIR = path.resolve(__dirname, '..')
const APPS_DIR = path.join(ROOT_DIR, 'apps')
const ROOT_DIST = path.join(ROOT_DIR, 'dist')

function runPnpm(args, cwd) {
  const res =
    process.platform === 'win32'
      ? spawnSync('cmd.exe', ['/d', '/s', '/c', 'pnpm.cmd', ...args], {
          cwd,
          stdio: 'inherit',
          shell: false,
        })
      : spawnSync('pnpm', args, {
          cwd,
          stdio: 'inherit',
          shell: false,
        })
  if (res.status !== 0) {
    throw new Error(`命令执行失败: pnpm ${args.join(' ')} (cwd: ${cwd}, code: ${res.status})`)
  }
}

function listAppSlugs() {
  return fs
    .readdirSync(APPS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .filter((name) => fs.existsSync(path.join(APPS_DIR, name, 'package.json')))
}

function main() {
  const slugs = listAppSlugs()
  if (!slugs.includes('hub')) {
    throw new Error('缺少必需的大厅应用目录 apps/hub')
  }

  const gameSlugs = slugs.filter((s) => s !== 'hub').sort()
  console.log(`发现大厅 apps/hub 及 ${gameSlugs.length} 款小游戏：${gameSlugs.join(', ')}`)

  // 清空根目录 dist/
  fs.rmSync(ROOT_DIST, { recursive: true, force: true })
  fs.mkdirSync(ROOT_DIST, { recursive: true })

  // 1. 构建大厅首页 -> dist/
  const hubDir = path.join(APPS_DIR, 'hub')
  console.log('\n[1] 构建游戏大厅 apps/hub -> dist/')
  runPnpm(['build'], hubDir)
  fs.cpSync(path.join(hubDir, 'dist'), ROOT_DIST, { recursive: true })

  // 2. 逐个构建子游戏 -> dist/<slug>/
  gameSlugs.forEach((slug, idx) => {
    const appDir = path.join(APPS_DIR, slug)
    const targetDir = path.join(ROOT_DIST, slug)
    console.log(`\n[${idx + 2}] 构建小游戏 apps/${slug} -> dist/${slug}/`)
    runPnpm(['build'], appDir)
    fs.cpSync(path.join(appDir, 'dist'), targetDir, { recursive: true })
  })

  console.log('\n==================================================')
  console.log(`统一构建完成！输出目录：${ROOT_DIST}`)
  console.log(`  - 游戏大厅：/ (dist/index.html)`)
  for (const slug of gameSlugs) {
    console.log(`  - 小游戏：  /${slug}/ (dist/${slug}/index.html)`)
  }
  console.log('==================================================')
}

main()
