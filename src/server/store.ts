import type { DatabaseSync } from 'node:sqlite'
import type { Action, Board } from '@/lib/model'
import { applyAction } from '@/lib/reducer'
import { seed } from '@/lib/seed'
import { transaction } from './rooms'
export { isDemoRoom } from './rooms'

function access<T>(room: string | undefined, mode: 'read' | 'write', run: (db: DatabaseSync) => T) {
  return transaction(room, 'board.sqlite', mode, (db) => {
    db.exec(
      'CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY CHECK (id = 1), board TEXT NOT NULL)',
    )
    return run(db)
  })
}

function storedBoard(db: DatabaseSync): string {
  const row = db.prepare('SELECT board FROM workspace WHERE id = 1').get()
  if (row) return row.board as string
  const initial = JSON.stringify(seed())
  db.prepare('INSERT INTO workspace (id, board) VALUES (1, ?)').run(initial)
  return initial
}

// The endpoint can serve the committed JSON without materializing the entire activity log twice.
export function readBoardJSON(room?: string) {
  return access(room, 'read', (db) => {
    const row = db.prepare('SELECT CAST(board AS BLOB) AS bytes FROM workspace WHERE id = 1').get()
    return row ? (row.bytes as Uint8Array<ArrayBuffer>) : storedBoard(db)
  })
}

export function readBoard(room?: string): Board {
  return JSON.parse(access(room, 'read', storedBoard))
}

// Event connections and note permission checks only need these three fields.
export function readBoardAccess(room?: string): Pick<Board, 'revision' | 'members' | 'projects'> {
  return access(room, 'read', (db) => {
    const row = db
      .prepare(
        "SELECT json_extract(board, '$.revision', '$.members', '$.projects') AS meta FROM workspace WHERE id = 1",
      )
      .get()
    if (!row) return JSON.parse(storedBoard(db))
    const [revision, members, projects] = JSON.parse(row.meta as string)
    return { revision, members, projects }
  })
}

export function writeBoard(actor: string, action: Action, room?: string) {
  return access(room, 'write', (db) => {
    const board = applyAction(JSON.parse(storedBoard(db)), actor, action, new Date().toISOString())
    db.prepare('UPDATE workspace SET board = ? WHERE id = 1').run(JSON.stringify(board))
    return board
  })
}
