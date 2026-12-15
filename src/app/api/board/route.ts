import { broadcast } from '@/server/events'
import { withRoom } from '@/server/rooms'
import { readBoardJSON, writeBoard } from '@/server/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const headers = { 'Cache-Control': 'no-store', 'Content-Type': 'application/json' }

export function GET(request: Request) {
  return withRoom(request, (room) => new Response(readBoardJSON(room), { headers }))
}

export async function POST(request: Request) {
  const payload = await request.json().catch(() => null)
  if (!payload || typeof payload.actor !== 'string' || !payload.action)
    return Response.json({ error: '멤버와 작업 내용을 확인해 주세요.' }, { status: 400 })
  return withRoom(request, (room) => {
    const board = writeBoard(payload.actor, payload.action, room)
    broadcast(board.revision, room)
    return Response.json(board, { headers })
  })
}
