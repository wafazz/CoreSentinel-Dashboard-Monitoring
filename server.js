const http = require('http')
const fs = require('fs')
const fsp = require('fs/promises')
const path = require('path')

const { PORT, PUBLIC_DIR, SENTINEL, SENTINEL_DIR, isDir } = require('./lib/config')
const { PROVIDERS } = require('./lib/providers')
const { scanAll, scanSentinel, refreshFile, getScanInfo } = require('./lib/scanner')
const { snapshot } = require('./lib/state')

const clients = new Set()
let pushTimer = null

function broadcast() {
  if (!clients.size) return
  const payload = 'data: ' + JSON.stringify(snapshot()) + '\n\n'
  for (const res of clients) {
    try {
      res.write(payload)
    } catch (err) {
      clients.delete(res)
    }
  }
}

function schedulePush() {
  if (pushTimer) return
  pushTimer = setTimeout(() => {
    pushTimer = null
    broadcast()
  }, 400)
}

const dirty = new Set()
let workTimer = null

function queueWork(file) {
  if (file) dirty.add(file)
  if (workTimer) return
  workTimer = setTimeout(async () => {
    workTimer = null
    const batch = [...dirty]
    dirty.clear()
    if (!batch.length) await scanAll()
    else {
      for (const f of batch) await refreshFile(f)
    }
    schedulePush()
  }, 350)
}

function watchAll() {
  // Watch Claude
  const claudeRoot = PROVIDERS.claude.roots[0]
  if (isDir(claudeRoot)) {
    try {
      fs.watch(claudeRoot, { recursive: true }, (_ev, rel) => {
        if (!rel) return queueWork(null)
        const parts = rel.split(path.sep)
        if (parts.length >= 2 && parts[1].endsWith('.jsonl')) {
          return queueWork(path.join(claudeRoot, parts[0], parts[1]))
        }
        queueWork(null)
      })
    } catch (err) {
      console.warn('Claude watcher error', err)
    }
  }

  // Watch Antigravity / Gemini Brain
  const geminiBrain = PROVIDERS.antigravity.roots[0]
  if (isDir(geminiBrain)) {
    try {
      fs.watch(geminiBrain, { recursive: true }, (_ev, rel) => {
        if (!rel) return queueWork(null)
        if (rel.endsWith('transcript.jsonl')) {
          return queueWork(path.join(geminiBrain, rel))
        }
        queueWork(null)
      })
    } catch (err) {
      console.warn('Gemini watcher error', err)
    }
  }

  // Watch CoreSentinel
  if (SENTINEL.ok) {
    try {
      fs.watch(SENTINEL_DIR, { recursive: true }, () => {
        clearTimeout(watchAll._m)
        watchAll._m = setTimeout(async () => {
          await scanSentinel()
          schedulePush()
        }, 800)
      })
    } catch (err) {
      console.warn('CoreSentinel watcher error', err)
    }
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.json': 'application/json'
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost')

  if (url.pathname === '/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive'
    })
    res.write('retry: 2000\n\n')
    res.write('data: ' + JSON.stringify(snapshot()) + '\n\n')
    clients.add(res)
    const ping = setInterval(() => {
      try {
        res.write(': ping\n\n')
      } catch (err) {
        clearInterval(ping)
      }
    }, 25000)
    req.on('close', () => {
      clearInterval(ping)
      clients.delete(res)
    })
    return
  }

  if (url.pathname === '/api/state') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    return res.end(JSON.stringify(snapshot()))
  }

  if (url.pathname === '/api/rescan') {
    await scanAll()
    await scanSentinel()
    broadcast()
    res.writeHead(200, { 'Content-Type': 'application/json' })
    return res.end(JSON.stringify({ ok: true, scan: getScanInfo() }))
  }

  const rel = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '')
  const file = path.join(PUBLIC_DIR, rel)
  if (!file.startsWith(PUBLIC_DIR)) {
    res.writeHead(403)
    return res.end('forbidden')
  }
  try {
    const body = await fsp.readFile(file)
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' })
    res.end(body)
  } catch (err) {
    res.writeHead(404)
    res.end('not found')
  }
})

function reportSentinel() {
  if (SENTINEL.ok) {
    console.log(`CoreSentinel  → ${SENTINEL_DIR} (${SENTINEL.source})`)
    if (!isDir(path.join(SENTINEL_DIR, 'Projects'))) {
      console.log('              ⚠ no Projects/ subfolder — the progress panel will stay empty')
    }
    return
  }
  if (SENTINEL_DIR) {
    console.log(`CoreSentinel  → ⚠ not found: ${SENTINEL_DIR} (from ${SENTINEL.source})`)
  } else {
    console.log('CoreSentinel  → ⚠ not configured — session monitoring still works')
  }
}

async function main() {
  process.stdout.write('Scanning all active AI sources across CoreSentinel...\n')
  await scanAll()
  await scanSentinel()
  const scanInfo = getScanInfo()
  const provSummary = Object.entries(scanInfo.providers).map(([k, v]) => `${k}: ${v}`).join(', ')
  console.log(`✓ Scanned ${scanInfo.files} sessions across providers (${provSummary}) in ${scanInfo.ms}ms`)
  reportSentinel()
  watchAll()
  setInterval(schedulePush, 5000)
  server.listen(PORT, () => {
    console.log(`\n🛡️  CoreSentinel Multi-AI Dashboard → http://localhost:${PORT}`)
  })
}

main()
