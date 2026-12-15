// Compare production builds using the same Chromium driver and a disposable SQLite workspace.
import { chromium } from '@playwright/test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as wait } from 'node:timers/promises'

const runs = Number(process.env.FOLD_RUNS || 5)
if (!Number.isSafeInteger(runs) || runs < 1 || runs % 2 === 0)
  throw new Error('FOLD_RUNS must be a positive odd integer')
const dir = await mkdtemp(join(tmpdir(), 'fold-metrics-'))
const root = process.env.FOLD_BENCH_ROOT || process.cwd()
const server = createServer()
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const port = server.address().port
await new Promise((resolve) => server.close(resolve))
const host = 'http://127.0.0.1:' + port
const next = spawn(
  process.execPath,
  ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', String(port)],
  {
    cwd: root,
    env: { ...process.env, FOLD_DATA_DIR: dir, TZ: 'Asia/Seoul', NEXT_TELEMETRY_DISABLED: '1' },
    stdio: ['ignore', 'ignore', 'inherit'],
  },
)
const median = (values) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)]
let browser

async function sample(width, height, shaped) {
  const context = await browser.newContext({
    viewport: { width, height },
    locale: 'ko-KR',
    timezoneId: 'Asia/Seoul',
    hasTouch: width < 500,
    isMobile: width < 500,
  })
  try {
    const page = await context.newPage()
    if (shaped) {
      // Apply this only to the disposable Chromium test page.
      const driver = await context.newCDPSession(page)
      await driver.send('Network.enable')
      await driver.send('Network.emulateNetworkConditions', {
        offline: false,
        latency: 80,
        downloadThroughput: 500000,
        uploadThroughput: 125000,
      })
    }
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.addInitScript(() => {
      window.blocked = 0
      const observer = new MutationObserver(() => {
        if (document.querySelector('.connection.live')) {
          window.liveAt = performance.now()
          observer.disconnect()
        }
      })
      observer.observe(document, { subtree: true, attributes: true, attributeFilter: ['class'] })
      document.addEventListener(
        'DOMContentLoaded',
        () =>
          document.fonts.ready.then(() => {
            window.fontReady = performance.now()
          }),
        { once: true },
      )

      new PerformanceObserver((list) => {
        for (const task of list.getEntries()) window.blocked += Math.max(0, task.duration - 50)
      }).observe({ type: 'longtask', buffered: true })
    })
    const response = await page.goto(host, { waitUntil: 'domcontentloaded', timeout: 60000 })
    if (!response.ok()) throw Error('HTTP ' + response.status())
    await page.waitForFunction(() => !!document.querySelector('.connection.live'), undefined, {
      timeout: 60000,
    })
    await page.waitForLoadState('load')
    const stats = await page.evaluate(async () => {
      const frame = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
      await frame()
      const nav = performance.getEntriesByType('navigation')[0]
      const ready = window.liveAt ?? performance.now()
      await document.fonts.ready
      await frame()
      const metrics = {
        decodedHtmlBytes: nav.decodedBodySize,
        htmlBytes: nav.encodedBodySize,
        fcpMs: performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? -1,
        liveMs: ready,
        loadMs: nav.loadEventEnd,
        fontsReadyMs: window.fontReady ?? performance.now(),
        resourcesBytes:
          performance.getEntriesByType('resource').reduce((n, e) => n + e.encodedBodySize, 0) +
          nav.encodedBodySize,
        blockingMs: window.blocked,
        cards: document.querySelectorAll('.taskCard').length,
        dom: document.getElementsByTagName('*').length,
        scriptBytes: performance
          .getEntriesByType('resource')
          .filter((e) => e.name.includes('.js'))
          .reduce((n, e) => n + e.encodedBodySize, 0),
        fontsBytes: performance
          .getEntriesByType('resource')
          .filter((e) => e.name.includes('.woff'))
          .reduce((n, e) => n + e.encodedBodySize, 0),
      }
      const trigger = document.querySelector('button[aria-label="필터"]')
      const start = performance.now()
      trigger.click()
      await frame()
      if (!document.querySelector('.filterPopover')) throw Error('Filter failed to open')
      return { ...metrics, filterMs: performance.now() - start }
    })
    if (errors.length) throw Error(errors.join('\n'))
    return stats
  } finally {
    await context.close()
  }
}

try {
  for (let attempt = 0; ; attempt++) {
    if (next.exitCode !== null || attempt > 150) throw Error('Local benchmark server failed to start')
    try {
      if ((await fetch(host + '/api/board')).ok) break
    } catch {}
    await wait(80)
  }
  browser = await chromium.launch()
  const db = new DatabaseSync(join(dir, 'board.sqlite'))
  const initial = JSON.parse(db.prepare('SELECT board FROM workspace WHERE id=1').get().board)
  const source = initial.tasks.filter((t) => t.projectId === 'orbit')
  try {
    for (const [name, width, height, count] of [
      ['desktop', 1440, 900, source.length],
      ['mobile', 390, 844, source.length],
      ['mobile-4Mbps', 390, 844, source.length],
      ['large', 1440, 900, 1000],
    ]) {
      if (count !== source.length) {
        const tasks = Array.from({ length: count }, (_, i) => ({
          ...source[i % source.length],
          id: 'batch-' + i,
          code: 'ORB-' + (i + 1),
          title: source[i % source.length].title + ' ' + (i + 1),
        }))
        db.prepare('UPDATE workspace SET board=? WHERE id=1').run(JSON.stringify({ ...initial, tasks }))
      }
      await fetch(host).then((r) => r.arrayBuffer())
      const samples = []
      for (let run = 0; run < runs; run++) samples.push(await sample(width, height, name === 'mobile-4Mbps'))
      const middle = Object.fromEntries(
        Object.keys(samples[0]).map((k) => [k, Math.round(median(samples.map((s) => s[k])))]),
      )
      console.log(JSON.stringify({ name, width, height, count, runs, median: middle, samples }))
    }
  } finally {
    db.close()
  }
} finally {
  await browser?.close()
  if (next.exitCode === null) {
    const closed = once(next, 'exit')
    next.kill('SIGTERM')
    await closed
  }
  await rm(dir, { recursive: true, force: true })
}
