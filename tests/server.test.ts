import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Action, Board } from '../src/lib/model'
import { GET, POST } from '../src/app/api/board/route'
import { GET as events } from '../src/app/api/events/route'

let dir: string
const requests: AbortController[] = []
beforeEach(() => {
  dir = mkdtempSync(join('tests', '.fold-board-'))
  vi.stubEnv('FOLD_DATA_DIR', dir)
})
afterEach(() => {
  for (const request of requests.splice(0)) request.abort()
  vi.useRealTimers()
  vi.unstubAllEnvs()
  rmSync(dir, { recursive: true, force: true })
})

async function read(): Promise<Board> {
  const response = await GET(new Request('http://localhost/api/board'))
  expect(response.status).toBe(200)
  expect(response.headers.get('Cache-Control')).toContain('no-store')
  return response.json()
}
function post(body: string) {
  return POST(
    new Request('http://localhost/api/board', {
      method: 'POST',
      body,
      headers: { 'Content-Type': 'application/json' },
    }),
  )
}
function write(actor: string, action: Action) {
  return post(JSON.stringify({ actor, action }))
}

it('persists the winning update and rejects a simultaneous stale write with a useful error', async () => {
  const initial = await read()
  const { id, version } = initial.tasks[0]
  const responses = await Promise.all(
    ['첫 번째', '두 번째'].map((title) => write('u1', { type: 'update', id, version, fields: { title } })),
  )
  expect(responses.map((r) => r.status).sort()).toEqual([200, 409])
  const winner: Board = await responses.find((r) => r.status === 200)!.json()
  const rejected = await responses.find((r) => r.status === 409)!.json()
  expect(rejected.error).toMatch(/[가-힣]/)
  expect(winner.tasks[0].version).toBe(version + 1)
  expect(winner.revision).toBe(initial.revision + 1)
  vi.resetModules()
  const reopened = await import('../src/app/api/board/route')
  expect(await (await reopened.GET(new Request('http://localhost/api/board'))).json()).toEqual(winner)
})

it('preserves changes from other editors on independent tasks', async () => {
  const initial = await read()
  const [one, two] = initial.tasks
  const results = await Promise.all(
    [one, two].map((task, i) =>
      write(i ? 'u2' : 'u1', {
        type: 'update',
        id: task.id,
        version: task.version,
        fields: { title: '수정' + i },
      }),
    ),
  )
  expect(results.map((r) => r.status)).toEqual([200, 200])
  const after = await read()
  expect(after.tasks.slice(0, 2).map((t) => t.title)).toEqual(['수정0', '수정1'])
  expect(after.revision).toBe(initial.revision + 2)
})

it('rejects malformed JSON, unauthorized writers, and invalid payloads without saving partial changes', async () => {
  const initial = await read()
  const { id } = initial.tasks[0]
  const comment: Action = { type: 'comment', id, text: '검토' }
  for (const [response, expected] of [
    [await post('{bad'), 400],
    [await post('null'), 400],
    [await post('{}'), 400],
    [await write('u1', { ...comment, text: '' }), 400],
    [await write('unknown', comment), 403],
    [await write('u5', comment), 403],
  ] as const) {
    expect(response.status).toBe(expected)
    expect((await response.json()).error).toMatch(/[가-힣]/)
  }
  expect(await read()).toEqual(initial)
})

function open(actor: string, client: string) {
  const abort = new AbortController()
  requests.push(abort)
  const request = new Request(`http://localhost/api/events?actor=${actor}&client=${client}`, {
    signal: abort.signal,
  })
  return { abort, response: events(request) }
}
async function stream(actor: string, client: string) {
  const { abort, response } = open(actor, client)
  const result = await response
  expect(result.headers.get('Content-Type')).toContain('text/event-stream')
  const reader = result.body!.getReader()
  async function chunk() {
    const { value } = await reader.read()
    return new TextDecoder().decode(value)
  }
  async function next() {
    const message = await chunk()
    expect(message).toMatch(/^data: .+\n\n$/)
    return JSON.parse(message.slice(6))
  }
  return { abort, reader, chunk, next }
}

it('streams presence, committed revisions, and disconnections to other tabs', async () => {
  const initial = await read()
  const first = await stream('u1', 'a')
  expect(await first.next()).toEqual({ revision: initial.revision, online: ['u1'] })
  const second = await stream('u2', 'b')
  const both = { revision: initial.revision, online: ['u1', 'u2'] }
  expect(await second.next()).toEqual(both)
  expect(await first.next()).toEqual(both)
  const result = await write('u2', { type: 'comment', id: initial.tasks[0].id, text: '수정할게요.' })
  expect(result.status).toBe(200)
  const changed = { ...both, revision: initial.revision + 1 }
  expect(await first.next()).toEqual(changed)
  expect(await second.next()).toEqual(changed)
  second.abort.abort()
  expect(await first.next()).toEqual({ revision: changed.revision, online: ['u1'] })
  await first.reader.cancel()
  const third = await stream('u3', 'c')
  expect(await third.next()).toEqual({ revision: changed.revision, online: ['u3'] })
})

it('deduplicates multiple tabs and safely replaces a reconnecting client', async () => {
  const first = await stream('u1', 'a')
  await first.next()
  const sameMember = await stream('u1', 'b')
  expect((await sameMember.next()).online).toEqual(['u1'])
  const switched = await stream('u2', 'b')
  sameMember.abort.abort()
  expect((await switched.next()).online).toEqual(['u1', 'u2'])
  expect((await first.next()).online).toEqual(['u1', 'u2'])
  expect((await sameMember.reader.read()).done).toBe(true)
})

it('sends keepalives and stops the stream on disconnect', async () => {
  vi.useFakeTimers()
  const connection = await stream('u1', 'a')
  await connection.next()
  vi.advanceTimersByTime(25000)
  expect(await connection.chunk()).toMatch(/^:/)
  connection.abort.abort()
  expect((await connection.reader.read()).done).toBe(true)
  expect(vi.getTimerCount()).toBe(0)
})

it('requires a known member and tab identifier for presence', async () => {
  expect((await open('unknown', 'a').response).status).toBe(403)
  expect((await open('u1', '').response).status).toBe(400)
})

it('a stalled board reader can catch up to the current revision without replaying a whole burst', async () => {
  const slow = await stream('u1', 'slow')
  const start = await slow.next()
  const fast = await stream('u2', 'fast')
  await fast.next()
  for (let i = 0; i < 12; i++) {
    const response = await write('u1', { type: 'comment', id: 'orbit-24', text: '진행 ' + i })
    expect(response.status).toBe(200)
    expect((await fast.next()).revision).toBe(start.revision + i + 1)
  }
  await slow.next()
  expect(await slow.next()).toEqual({ revision: start.revision + 12, online: ['u1', 'u2'] })
})

it('drops abandoned event subscriptions without dropping actively drained peers', async () => {
  vi.useFakeTimers()
  const abandoned = await stream('u1', 'stale')
  await abandoned.next()
  vi.advanceTimersByTime(120000)
  const healthy = await stream('u2', 'healthy')
  expect((await healthy.next()).online).toEqual(['u2'])
  expect(vi.getTimerCount()).toBe(1)
  for (let i = 0; i < 6; i++) {
    vi.advanceTimersByTime(20000)
    expect(await healthy.chunk()).toMatch(/^:/)
  }
})

it('reads the last committed snapshot while another SQLite connection holds a reserved write lock', async () => {
  const initial = await read()
  const db = new DatabaseSync(join(dir, 'board.sqlite'))
  try {
    db.exec('BEGIN IMMEDIATE')
    db.prepare('UPDATE workspace SET board = ?').run(JSON.stringify({ ...initial, revision: 999 }))
    expect(await read()).toEqual(initial)
  } finally {
    db.close()
  }
}, 10000)

it('keeps a large activity history intact across reads, presence and subsequent writes', async () => {
  const data = await read()
  data.activity = Array.from({ length: 10_000 }, (_, i) => ({ ...data.activity[0], id: 'past-' + i }))
  const db = new DatabaseSync(join(dir, 'board.sqlite'))
  try {
    db.prepare('UPDATE workspace SET board = ?').run(JSON.stringify(data))
  } finally {
    db.close()
  }
  const viewer = await stream('u1', 'read-large')
  expect((await viewer.next()).revision).toBe(data.revision)
  await viewer.reader.cancel()
  expect((await read()).activity).toHaveLength(10000)
  await write('u1', { type: 'comment', id: data.tasks[0].id, text: '추가' })
  const saved = await read()
  expect(saved.activity).toHaveLength(10001)
  expect(saved.activity.at(-1)).toEqual(data.activity.at(-1))
})
