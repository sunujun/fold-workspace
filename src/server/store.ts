import type { Action, Board } from '@/lib/model'
import { applyAction } from '@/lib/reducer'
import { seed } from '@/lib/seed'
import { transaction } from './rooms'
export { isDemoRoom } from './rooms'

// The read, version check, and write run in a single transaction for both storage modes.
function access(room?: string, change?: (board: Board) => Board): Board {
  return transaction(room, 'board.sqlite', (db) => {
    db.exec(
      'CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY CHECK (id = 1), board TEXT NOT NULL)',
    )
    const row = db.prepare('SELECT board FROM workspace WHERE id = 1').get()
    const current: Board = row ? JSON.parse(row.board as string) : structuredClone(seed())
    const next = change ? change(current) : current
    if (!row || change)
      db.prepare('INSERT OR REPLACE INTO workspace (id, board) VALUES (1, ?)').run(JSON.stringify(next))
    return next
  })
}

export function readBoard(room?: string) {
  return access(room)
}

export function writeBoard(actor: string, action: Action, room?: string) {
  return access(room, (board) => applyAction(board, actor, action, new Date().toISOString()))
}
