import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as Y from 'yjs'
import { GET, POST } from '../src/app/api/notes/route'
import { writeBoard } from '../src/server/store'

let dir: string
const connections: AbortController[] = []
beforeEach(() => {
  dir = mkdtempSync(join('tests', '.fold-notes-'))
  vi.stubEnv('FOLD_DATA_DIR', dir)
})
afterEach(() => {
  for (const connection of connections.splice(0)) connection.abort()
  vi.useRealTimers()
  vi.unstubAllEnvs()
  rmSync(dir, { recursive: true, force: true })
})

function open(actor: string, project: string) {
  const abort = new AbortController()
  connections.push(abort)
  const url = `http://localhost/api/notes?actor=${actor}&project=${project}`
  return { abort, response: GET(new Request(url, { signal: abort.signal })) }
}
async function connect(actor = 'u1', project = 'orbit') {
  const { abort, response } = open(actor, project)
  const result = await response
  expect(result.status).toBe(200)
  expect(result.headers.get('content-type')).toContain('text/event-stream')
  const reader = result.body!.getReader()
  const doc = new Y.Doc()
  const content = doc.getText('content')
  async function next() {
    const message = new TextDecoder().decode((await reader.read()).value)
    expect(message).toMatch(/^data: .+\n\n$/)
    const { update } = JSON.parse(message.slice(6))
    Y.applyUpdate(doc, Buffer.from(update, 'base64'))
    return content.toString()
  }
  const initial = await next()
  return { initial, abort, doc, content, reader, next }
}

function capture(doc: Y.Doc, edit: () => void) {
  let update = ''
  doc.once('update', (bytes) => {
    update = Buffer.from(bytes).toString('base64')
  })
  doc.transact(edit)
  return update
}
function post(body: string) {
  return POST(
    new Request('http://localhost/api/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    }),
  )
}
function send(update: string, actor = 'u1', project = 'orbit') {
  return post(JSON.stringify({ actor, project, update }))
}

it('merges concurrent inserts and shows the same durable Markdown to editors and a viewer', async () => {
  const a = await connect()
  const b = await connect('u2')
  const viewer = await connect('u5')
  expect(a.initial).toMatch(/^# .*Orbit/)
  expect(a.initial).toMatch(/- \[ \] [가-힣]/)
  expect(b.initial).toBe(a.initial)
  const left = capture(a.doc, () => a.content.insert(0, '소개\n'))
  const right = capture(b.doc, () => b.content.insert(b.content.length, '\n검토 예정'))
  const responses = await Promise.all([send(left), send(right, 'u2')])
  for (const response of responses) expect(await response.json()).toEqual({ ok: true })
  const merged = `소개\n${a.initial}\n검토 예정`
  for (const client of [a, b, viewer]) {
    await client.next()
    expect(await client.next()).toBe(merged)
    client.abort.abort()
  }
  expect((await connect('u3')).initial).toBe(merged)
  expect((await connect('u1', 'prism')).initial).not.toContain('검토 예정')
})

it('retains out-of-order edits and treats a retried request as the same edit', async () => {
  const { doc, content, initial } = await connect()
  const first = capture(doc, () => content.insert(0, '첫'))
  const second = capture(doc, () => content.insert(1, '째'))
  for (const update of [second, first, first]) expect((await send(update)).status).toBe(200)
  expect((await connect()).initial).toBe('첫째' + initial)
})

it('persists deletion of all text without reseeding the note on reconnect', async () => {
  const { doc, content } = await connect()
  const clear = capture(doc, () => content.delete(0, content.length))
  expect((await send(clear)).status).toBe(200)
  expect((await connect()).initial).toBe('')
})

it('checks membership, project existence and the current role on each write', async () => {
  expect((await open('nobody', 'orbit').response).status).toBe(403)
  expect((await open('u1', 'missing').response).status).toBe(404)
  const { doc, content, initial } = await connect('u2')
  const update = capture(doc, () => content.insert(0, '승인 필요'))
  writeBoard('u1', { type: 'role', projectId: 'orbit', memberId: 'u2', role: 'viewer' })
  for (const actor of ['u2', 'u5', 'nobody']) {
    const response = await send(update, actor)
    expect(response.status).toBe(403)
    expect((await response.json()).error).toMatch(/[가-힣]/)
  }
  expect((await send(update, 'u1', 'missing')).status).toBe(404)
  expect((await connect()).initial).toBe(initial)
})

it('rejects invalid encodings, oversized content and unrelated Yjs types atomically', async () => {
  const { initial } = await connect()
  const other = new Y.Doc()
  const oversize = new Y.Doc()
  const embed = new Y.Doc()
  const invalid = [
    '',
    'not base64!',
    'AA==',
    'A'.repeat(700000),
    capture(other, () => other.getText('extra').insert(0, '임의 데이터')),
    capture(oversize, () => oversize.getText('content').insert(0, 'x'.repeat(50001))),
    capture(embed, () => embed.getText('content').insertEmbed(0, { URL: 'unexpected' })),
  ]
  expect((await post('{')).status).toBe(400)
  expect((await post('null')).status).toBe(400)
  for (const update of invalid) {
    const response = await send(update)
    expect(response.status).toBe(400)
    expect((await response.json()).error).toMatch(/[가-힣]/)
  }
  expect((await connect()).initial).toBe(initial)
})

it('cleans up heartbeat timers and subscriptions on abort or cancellation', async () => {
  vi.useFakeTimers()
  const first = await connect()
  const second = await connect()
  vi.advanceTimersByTime(20000)
  expect(new TextDecoder().decode((await first.reader.read()).value)).toMatch(/^:/)
  first.abort.abort()
  expect((await first.reader.read()).done).toBe(true)
  await second.reader.cancel()
  expect(vi.getTimerCount()).toBe(0)
  const update = capture(first.doc, () => first.content.insert(0, '다시 작성'))
  expect((await send(update)).status).toBe(200)
})

it('sends a compact catch-up snapshot to slow readers, retaining every incremental edit and deletion', async () => {
  const writer = await connect()
  const viewer = await connect('u5')
  for (let i = 0; i < 12; i++) {
    const update = capture(writer.doc, () => {
      writer.content.insert(0, '수정' + i)
      if (i % 2) writer.content.delete(writer.content.length - 1, 1)
    })
    expect((await send(update)).status).toBe(200)
    expect(await writer.next()).toBe(writer.content.toString())
  }
  await viewer.next()
  expect(await viewer.next()).toBe(writer.content.toString())
  expect((await connect()).initial).toBe(writer.content.toString())
})

it('releases abandoned note streams and still accepts edits after the reader disappears', async () => {
  vi.useFakeTimers()
  const abandoned = await connect()
  vi.advanceTimersByTime(120000)
  expect(vi.getTimerCount()).toBe(0)
  const update = capture(abandoned.doc, () => abandoned.content.insert(0, '이어 쓰기'))
  expect((await send(update)).status).toBe(200)
  expect((await connect()).initial).toContain('이어 쓰기')
})
