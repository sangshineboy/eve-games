import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const ROOT_DIR = path.resolve(__dirname, '..')
const DIST_DIR = path.join(ROOT_DIR, 'dist')
const HOST = '127.0.0.1'
const PREFERRED_PORT = 4185
const PING_PATH = '/__eve-games-ping'
const PING_BODY = 'eve-games-ok'
const NO_OPEN = process.argv.includes('--no-open')

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
}

function openBrowser(url) {
  if (NO_OPEN) return
  if (process.platform === 'win32') {
    spawnSync('cmd.exe', ['/c', 'start', '', url], { windowsHide: true })
  } else if (process.platform === 'darwin') {
    spawnSync('open', [url])
  } else {
    spawnSync('xdg-open', [url])
  }
}

function ensureDistExists() {
  const indexHtml = path.join(DIST_DIR, 'index.html')
  if (fs.existsSync(indexHtml)) return true

  console.log('未检测到统一构建产物 dist/，正在自动执行首次构建...')
  const res =
    process.platform === 'win32'
      ? spawnSync('cmd.exe', ['/d', '/s', '/c', 'pnpm.cmd', 'build'], {
          cwd: ROOT_DIR,
          stdio: 'inherit',
          shell: false,
        })
      : spawnSync('pnpm', ['build'], {
          cwd: ROOT_DIR,
          stdio: 'inherit',
          shell: false,
        })
  if (res.status === 0 && fs.existsSync(indexHtml)) {
    return true
  }

  console.error('自动构建失败，请先在项目目录手动运行 pnpm build。')
  return false
}

function checkExistingServer(port) {
  return new Promise((resolve) => {
    const req = http.get(
      { host: HOST, port, path: PING_PATH, timeout: 600 },
      (res) => {
        let data = ''
        res.on('data', (chunk) => {
          data += chunk
        })
        res.on('end', () => {
          resolve(res.statusCode === 200 && data.trim() === PING_BODY)
        })
      }
    )
    req.on('error', () => resolve(false))
    req.on('timeout', () => {
      req.destroy()
      resolve(false)
    })
  })
}

function resolveRequest(urlPathname) {
  let decoded = '/'
  try {
    decoded = decodeURIComponent(urlPathname)
  } catch {
    return { kind: 'not-found' }
  }

  const normalizedDist = path.resolve(DIST_DIR)
  const relative = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '')
  const candidate = path.resolve(DIST_DIR, relative)
  if (
    candidate !== normalizedDist &&
    !candidate.startsWith(normalizedDist + path.sep)
  ) {
    return { kind: 'not-found' }
  }

  if (fs.existsSync(candidate)) {
    const stat = fs.statSync(candidate)
    if (stat.isFile()) {
      return { kind: 'file', filePath: candidate }
    }
    if (stat.isDirectory()) {
      const dirIndex = path.join(candidate, 'index.html')
      if (fs.existsSync(dirIndex) && fs.statSync(dirIndex).isFile()) {
        if (!urlPathname.endsWith('/')) {
          return { kind: 'redirect', locationPathname: `${urlPathname}/` }
        }
        return { kind: 'file', filePath: dirIndex }
      }
    }
  }

  return { kind: 'not-found' }
}

function createStaticServer() {
  return http.createServer((req, res) => {
    const rawUrl = req.url || '/'
    const queryIndex = rawUrl.indexOf('?')
    const pathname = queryIndex === -1 ? rawUrl : rawUrl.slice(0, queryIndex)
    const search = queryIndex === -1 ? '' : rawUrl.slice(queryIndex)

    if (pathname === PING_PATH) {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end(PING_BODY)
      return
    }

    const resolved = resolveRequest(pathname)
    if (resolved.kind === 'redirect') {
      res.writeHead(302, {
        Location: `${resolved.locationPathname}${search}`,
      })
      res.end()
      return
    }
    if (resolved.kind !== 'file') {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('Not Found')
      return
    }

    const filePath = resolved.filePath
    const ext = path.extname(filePath).toLowerCase()
    const contentType = MIME_TYPES[ext] || 'application/octet-stream'
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
    })
    fs.createReadStream(filePath).pipe(res)
  })
}

function listenOnPort(server, port) {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.off('listening', onListening)
      reject(err)
    }
    const onListening = () => {
      server.off('error', onError)
      const addr = server.address()
      resolve(typeof addr === 'object' && addr ? addr.port : port)
    }
    server.once('error', onError)
    server.once('listening', onListening)
    server.listen(port, HOST)
  })
}

async function main() {
  if (!ensureDistExists()) {
    process.exit(1)
  }

  if (await checkExistingServer(PREFERRED_PORT)) {
    const url = `http://${HOST}:${PREFERRED_PORT}/`
    console.log(`检测到 EVE 小游戏合集服务已在运行：${url}`)
    console.log('已为你复用现有服务并重新打开浏览器页面（本地战绩数据完整保留）。')
    openBrowser(url)
    return
  }

  const server = createStaticServer()
  let activePort = null

  for (let p = PREFERRED_PORT; p <= PREFERRED_PORT + 20; p++) {
    try {
      activePort = await listenOnPort(server, p)
      break
    } catch (err) {
      if (err && err.code === 'EADDRINUSE') {
        continue
      }
      throw err
    }
  }

  if (activePort === null) {
    activePort = await listenOnPort(server, 0)
  }

  const url = `http://${HOST}:${activePort}/`
  console.log('==================================================')
  console.log('  星海漫游笔记 · EVE 小游戏合集 本地服务已启动')
  console.log(`  游戏大厅：${url}`)
  console.log(`  合成大泰坦：http://${HOST}:${activePort}/titan/`)
  console.log('  提示：关闭本窗口或按 Ctrl+C 即可停止本地服务')
  console.log('==================================================')

  openBrowser(url)
}

main().catch((err) => {
  console.error('启动失败：', err)
  process.exit(1)
})
