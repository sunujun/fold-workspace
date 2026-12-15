import { randomUUID } from 'node:crypto'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as Y from 'yjs'
import type { Action, Board } from '../src/lib/model'
import { GET as board, POST as save } from '../src/app/api/board/route'
import { GET as events } from '../src/app/api/events/route'
import { GET as notes, POST as edit } from '../src/app/api/notes/route'
import { readBoard } from '../src/server/store'

let dir: string
const requests: AbortController[] = []
beforeEach(() => {
  dir = mkdtempSync(join('tests', '.fold-rooms-'))
  vi.stubEnv('FOLD_DATA_DIR', dir)
})
afterEach(() => {
  for (const request of requests.splice(0)) request.abort()
  vi.useRealTimers()
  vi.unstubAllEnvs()
  rmSync(dir, { recursive: true, force: true })
})

function request(path: string, room?: string, data?: unknown) {
  const url = new URL('/api/' + path, 'http://localhost')
  if (room !== undefined) url.searchParams.append('room', room)
  const controller = new AbortController()
  requests.push(controller)
  return new Request(url, {
    signal: controller.signal,
    ...(data === undefined ? {} : { method: 'POST', body: JSON.stringify(data) }),
  })
}

async function read(room?: string): Promise<Board> {
  const result = board(request('board', room))
  expect(result.status).toBe(200)
  return result.json()
}
function write(room: string | undefined, action: Action, actor = 'u1') {
  return save(request('board', room, { actor, action }))
}
const comment: Action = { type: 'comment', id: 'orbit-24', text: '실습방에서만 보여야 합니다.' }
function reader(response: Response) {
  expect(response.status).toBe(200)
  const reader = response.body!.getReader()
  return {
    cancel: () => reader.cancel(),
    async next() {
      const data = new TextDecoder().decode((await reader.read()).value)
      expect(data).toMatch(/^data: .+\n\n$/)
      return JSON.parse(data.slice(6))
    },
  }
}
function presence(actor: string, room?: string) {
  return reader(events(request('events?actor=' + actor + '&client=tab', room)))
}
function note(room?: string) {
  return reader(notes(request('notes?project=orbit&actor=u5', room)))
}
function textUpdate(text: string) {
  const doc = new Y.Doc()
  doc.getText('content').insert(0, text)
  return Buffer.from(Y.encodeStateAsUpdate(doc)).toString('base64')
}
function sendNote(room: string | undefined, update: string, actor = 'u2') {
  return edit(request('notes', room, { actor, project: 'orbit', update }))
}
function markdown(update: string) {
  const doc = new Y.Doc()
  Y.applyUpdate(doc, Buffer.from(update, 'base64'))
  return doc.getText('content').toString()
}

it.each(['', 'other', '00000000-0000-1000-8000-000000000000', '00000000-0000-4000-0000-000000000000'])(
  'rejects room %j on every route without touching the local store',
  async (room) => {
    const responses = [
      board(request('board', room)),
      await write(room, comment),
      events(request('events?actor=u1&client=tab', room)),
      notes(request('notes?actor=u1&project=orbit', room)),
      await sendNote(room, textUpdate('잘못된 방')),
    ]
    expect(responses.map((r) => r.status)).toEqual([400, 400, 400, 400, 400])
    expect(readdirSync(dir)).toEqual([])
  },
)

it('rejects duplicate room parameters rather than selecting an unintended room', () => {
  expect(board(request('board?room=' + randomUUID(), randomUUID())).status).toBe(400)
})

it('shares edits between API and page bundles without changing another room or the local database', async () => {
  const a = randomUUID(),
    b = randomUUID()
  const original = await read(a)
  const task = original.tasks[0]
  const patch: Action = { type: 'update', id: task.id, version: task.version, fields: { title: 'A 전용' } }
  expect((await write(a, patch)).status).toBe(200)
  expect((await write(a, patch)).status).toBe(409)
  expect((await read(a)).tasks[0].title).toBe('A 전용')
  vi.resetModules()
  const page = await import('../src/server/store')
  expect(page.readBoard(a).tasks[0].title).toBe('A 전용')
  expect((await read(b)).tasks[0].title).toBe(task.title)
  expect(readdirSync(dir)).toEqual([])
  expect((await read()).tasks[0].title).toBe(task.title)
  expect((await write(undefined, comment)).status).toBe(200)
  expect((await read(a)).tasks[0].comments).toEqual(task.comments)
  expect((await read(b)).revision).toBe(original.revision)
})

it('scopes presence, reconnects and revision messages even when client IDs are identical', async () => {
  const a = randomUUID(),
    b = randomUUID()
  const first = presence('u1', a),
    other = presence('u2', b),
    home = presence('u3')
  const initial = await first.next()
  expect(initial.online).toEqual(['u1'])
  expect((await other.next()).online).toEqual(['u2'])
  expect((await home.next()).online).toEqual(['u3'])
  const teammate = reader(events(request('events?actor=u4&client=peer', a)))
  expect((await teammate.next()).online).toEqual(['u1', 'u4'])
  expect((await first.next()).online).toEqual(['u1', 'u4'])
  expect((await write(a, comment)).status).toBe(200)
  expect(await first.next()).toEqual({ revision: initial.revision + 1, online: ['u1', 'u4'] })
  await teammate.cancel()
  expect((await first.next()).online).toEqual(['u1'])
  for (const [id, observer, actor] of [
    [b, other, 'u2'],
    [undefined, home, 'u3'],
  ] as const) {
    const joining = reader(events(request('events?actor=u5&client=second', id)))
    await joining.next()
    expect(await observer.next()).toEqual({ revision: initial.revision, online: [actor, 'u5'] })
  }
})

it('isolates live note updates, reconnect snapshots, and permissions for identical project IDs', async () => {
  const a = randomUUID(),
    b = randomUUID()
  const viewers = [note(a), note(b), note()]
  for (const viewer of viewers) await viewer.next()
  const revoke: Action = { type: 'role', projectId: 'orbit', memberId: 'u2', role: 'viewer' }
  expect((await write(a, revoke)).status).toBe(200)
  expect((await write(a, comment, 'u2')).status).toBe(403)
  expect((await write(b, comment, 'u2')).status).toBe(200)
  expect((await sendNote(a, textUpdate('거부'))).status).toBe(403)
  const ids = [a, b, undefined]
  const labels = ['방A전용', '방B전용', '기본전용']
  for (const [index, id] of ids.entries()) {
    expect((await sendNote(id, textUpdate(labels[index]), index === 0 ? 'u1' : 'u2')).status).toBe(200)
  }
  for (const [index, id] of ids.entries()) {
    expect(markdown((await viewers[index].next()).update)).toBe(labels[index])
    const restored = markdown((await note(id).next()).update)
    expect(labels.filter((label) => restored.includes(label))).toEqual([labels[index]])
  }
})

it('keeps rooms with live streams and expires board and notes together after disconnection and inactivity', async () => {
  vi.useFakeTimers()
  const room = randomUUID()
  const initial = await read(room)
  const live = note(room)
  await live.next()
  await write(room, comment)
  await sendNote(room, textUpdate('임시내용'))
  vi.setSystemTime(Date.now() + 3 * 60 * 60 * 1000)
  expect(readBoard(room).revision).toBe(initial.revision + 1)
  await live.cancel()
  vi.setSystemTime(Date.now() + 3 * 60 * 60 * 1000)
  expect(readBoard(room).revision).toBe(initial.revision)
  expect(markdown((await note(room).next()).update)).not.toContain('임시내용')
  expect(readdirSync(dir)).toEqual([])
})

it('refuses excess rooms instead of evicting a recent room, then reclaims idle rooms', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(Date.now() + 24 * 3600000)
  const kept = randomUUID()
  expect((await write(kept, comment)).status).toBe(200)
  for (let i = 1; i < 64; i++) expect(board(request('board', randomUUID())).status).toBe(200)
  const additional = randomUUID()
  expect(board(request('board', additional)).status).toBe(503)
  expect((await read(kept)).tasks[0].comments.at(-1)?.text).toBe(comment.text)
  vi.setSystemTime(Date.now() + 3 * 3600000)
  expect(board(request('board', additional)).status).toBe(200)
  expect(readdirSync(dir)).toEqual([])
})

it('does not expose shared seed objects across server-rendered room snapshots', () => {
  const first = readBoard(randomUUID())
  const second = readBoard(randomUUID())
  expect(first.projects[0].roles).not.toBe(second.projects[0].roles)
  expect(first.members[0]).not.toBe(second.members[0])
})
