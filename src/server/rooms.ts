import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { BoardError } from '@/lib/reducer'
import type { SendEvent } from './stream'

type Connection = { actor: string; send: (data: string) => void; close: () => void }
type Workspace = {
  clients: Map<string, Connection>
  streams: Map<string, Set<SendEvent>>
  revision: number
  lastUsed: number
  db?: DatabaseSync
}
function createWorkspace(db?: DatabaseSync): Workspace {
  return { clients: new Map(), streams: new Map(), revision: 0, lastUsed: Date.now(), db }
}

// Next may bundle the page and each route separately. All share one process-local registry.
const host = globalThis as typeof globalThis & {
  foldWorkspaces?: { local: Workspace; rooms: Map<string, Workspace> }
}
const { local, rooms } = (host.foldWorkspaces ??= {
  local: createWorkspace(),
  rooms: new Map<string, Workspace>(),
})
const idleLimit = 2 * 60 * 60 * 1000
const maxRooms = 64

export class WorkspaceError extends Error {
  constructor(
    readonly status: 400 | 403 | 404 | 503,
    message: string,
  ) {
    super(message)
  }
}

export function isDemoRoom(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
  )
}

export function workspace(room?: string): Workspace {
  if (room === undefined) return local
  if (!isDemoRoom(room)) throw new WorkspaceError(400, '체험 공간 주소가 올바르지 않습니다.')
  const now = Date.now()
  for (const [key, state] of rooms) {
    if (!state.clients.size && !state.streams.size && now - state.lastUsed >= idleLimit) {
      state.db!.close()
      rooms.delete(key)
    }
  }
  const key = room.toLowerCase()
  let current = rooms.get(key)
  if (!current) {
    if (rooms.size >= maxRooms)
      throw new WorkspaceError(503, '체험 공간이 모두 사용 중입니다. 나중에 다시 시도해 주세요.')
    const db = new DatabaseSync(':memory:')
    db.exec('PRAGMA max_page_count = 2048')
    current = createWorkspace(db)
    rooms.set(key, current)
  }
  current.lastUsed = now
  return current
}

// Room IDs never enter a filesystem path. Only the normal workspace opens files.
export function transaction<T>(
  room: string | undefined,
  file: 'board.sqlite' | 'notes.sqlite',
  mode: 'read' | 'write',
  run: (db: DatabaseSync) => T,
): T {
  let { db } = workspace(room)
  if (!db) {
    const directory = process.env.FOLD_DATA_DIR || join(process.cwd(), '.data')
    mkdirSync(directory, { recursive: true })
    db = new DatabaseSync(join(directory, file))
  }
  try {
    db.exec('PRAGMA busy_timeout = 5000')
    db.exec(mode === 'write' ? 'BEGIN IMMEDIATE' : 'BEGIN')
    try {
      const result = run(db)
      db.exec('COMMIT')
      return result
    } catch (error) {
      // SQLite may already have rolled back the transaction when the room is full.
      try {
        db.exec('ROLLBACK')
      } catch {}
      if (room !== undefined && (error as { errcode?: number })?.errcode === 13)
        throw new WorkspaceError(400, '체험 공간의 저장 용량을 초과했습니다.')
      throw error
    }
  } finally {
    if (room === undefined) db.close()
  }
}

export function withRoom(request: Request, handle: (room: string | undefined) => Response) {
  const values = new URL(request.url).searchParams.getAll('room')
  if (values.length > 1 || (values.length === 1 && !isDemoRoom(values[0])))
    return Response.json({ error: '체험 공간 주소가 올바르지 않습니다.' }, { status: 400 })
  const room = values[0]?.toLowerCase()
  const fresh = room !== undefined && !rooms.has(room)
  let result: Response
  try {
    result = handle(room)
  } catch (error) {
    if (!(error instanceof WorkspaceError || error instanceof BoardError)) throw error
    result = Response.json({ error: error.message }, { status: error.status })
  }
  // The handlers above are synchronous. A failed first request cannot have other subscribers.
  if (fresh && !result.ok) {
    rooms.get(room)?.db?.close()
    rooms.delete(room)
  }
  return result
}
