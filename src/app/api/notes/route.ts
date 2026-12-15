import { editNote, openNote } from '@/server/notes'
import { withRoom } from '@/server/rooms'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export function GET(request: Request) {
  const query = new URL(request.url).searchParams
  return withRoom(request, (room) => {
    return new Response(
      openNote(
        query.get('actor'),
        query.get('project'),
        request.signal,
        room,
        query.get('client') ?? undefined,
      ),
      {
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          'X-Accel-Buffering': 'no',
        },
      },
    )
  })
}

export async function POST(request: Request) {
  if (Number(request.headers.get('Content-Length')) > 704000)
    return Response.json({ error: '노트 변경 데이터가 너무 큽니다.' }, { status: 400 })
  const payload = await request.json().catch(() => null)
  return withRoom(request, (room) => {
    editNote(payload?.actor, payload?.project, payload?.update, room)
    return Response.json({ ok: true })
  })
}
