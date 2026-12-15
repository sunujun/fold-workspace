import { subscribe } from '@/server/events'
import { withRoom } from '@/server/rooms'
import { readBoardAccess } from '@/server/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const actor = params.get('actor')
  const client = params.get('client')
  if (!actor || !client || client.length > 128)
    return Response.json({ error: '멤버와 접속 정보를 확인해 주세요.' }, { status: 400 })
  return withRoom(request, (room) => {
    const board = readBoardAccess(room)
    if (!board.members.some((m) => m.id === actor))
      return Response.json({ error: '워크스페이스 멤버를 확인해 주세요.' }, { status: 403 })
    return new Response(subscribe(actor, client, board.revision, request.signal, room), {
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'X-Accel-Buffering': 'no',
      },
    })
  })
}
