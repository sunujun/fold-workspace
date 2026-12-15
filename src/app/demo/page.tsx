import { randomUUID } from 'node:crypto'
import { redirect } from 'next/navigation'
import { readBoard, isDemoRoom } from '@/server/store'
import Demo from './Demo'
import { WorkspaceError } from '@/server/rooms'

export const dynamic = 'force-dynamic'
export const metadata = { title: '협업 체험 · Fold', robots: { index: false, follow: false } }

export default async function DemoPage({
  searchParams,
}: {
  searchParams: Promise<{ room?: string | string[]; mode?: string }>
}) {
  const { room, mode } = await searchParams
  if (!isDemoRoom(room)) redirect('/demo?room=' + randomUUID() + (mode === 'notes' ? '&mode=notes' : ''))
  let initial
  try {
    initial = readBoard(room)
  } catch (error) {
    if (!(error instanceof WorkspaceError) || error.status !== 503) throw error
    return (
      <main className="noData">
        <p>{error.message}</p>
        <a href="/">워크스페이스로 돌아가기</a>
      </main>
    )
  }
  return <Demo key={room} room={room} initial={initial} initialNotes={mode === 'notes'} />
}
