import * as Y from 'yjs'
import type { Project } from '@/lib/model'
import { readBoardAccess } from './store'
import { eventStream } from './stream'
import { listenBoard } from './events'
import { transaction, workspace, WorkspaceError as NoteError } from './rooms'
export { NoteError }

function access(actor: unknown, id: unknown, write: boolean, room?: string) {
  if (!actor || typeof actor !== 'string' || !id || typeof id !== 'string')
    throw new NoteError(400, '프로젝트와 멤버를 선택해 주세요.')
  const board = readBoardAccess(room)
  if (!board.members.some((member) => member.id === actor))
    throw new NoteError(403, '워크스페이스 멤버를 확인해 주세요.')
  const project = board.projects.find((p) => p.id === id)
  if (!project) throw new NoteError(404, '프로젝트를 찾을 수 없습니다.')
  if (write && !['owner', 'editor'].includes(project.roles[actor]))
    throw new NoteError(403, '이 프로젝트의 노트를 편집할 권한이 없습니다.')
  return { project, revision: board.revision, actor }
}

function initialNote(project: Project) {
  const goals = new Map([
    ['orbit', '처음 앱을 열고 홈 화면에 도착할 때까지 막히는 구간을 찾습니다.'],
    ['prism', '버튼과 입력창의 색상, 간격, 오류 표시 방식을 통일합니다.'],
    ['studio', '모바일에서도 브랜드 이야기와 주요 기능이 한눈에 보이도록 첫 화면을 구성합니다.'],
  ])
  return `# ${project.name} 회의 노트

## 이번 주 목표

${goals.get(project.id) ?? '이번 주에 완성할 결과물과 담당자를 함께 정합니다.'}

## 다음 회의 전까지

- [x] 프로젝트 보드에 이번 주 업무 등록하기
- [ ] 시안에 대한 팀 의견 모으기
- [ ] 우선순위와 담당자 확인하기

## 결정 사항

수정할 부분은 해당 업무에 댓글로 남기고, 회의에서 정한 내용은 이곳에 기록합니다.
`
}

function decode(update: unknown) {
  const max = 512 * 1024
  if (typeof update !== 'string' || !update || update.length > Math.ceil(max / 3) * 4)
    throw new NoteError(400, '노트 변경 내용은 한 번에 512KB까지 보낼 수 있어요.')
  const bytes = Buffer.from(update, 'base64')
  if (bytes.length > max || bytes.toString('base64') !== update)
    throw new NoteError(400, '노트 변경 데이터가 올바르지 않습니다.')
  return bytes
}

// Rebuild from the latest durable state under the SQLite lock. Keeping the Yjs state (not
// just the Markdown) preserves identities, deletions and out-of-order edits on reconnect.
function snapshot(project: Project, room?: string, update?: Uint8Array): Uint8Array {
  return transaction(room, 'notes.sqlite', update ? 'write' : 'read', (db) => {
    const doc = new Y.Doc()
    try {
      db.exec('CREATE TABLE IF NOT EXISTS notes (project TEXT PRIMARY KEY, state BLOB NOT NULL)')
      const row = db.prepare('SELECT state FROM notes WHERE project = ?').get(project.id)
      if (row && !update) return row.state as Uint8Array
      const text = doc.getText('content')
      if (row) Y.applyUpdate(doc, row.state as Uint8Array)
      else text.insert(0, initialNote(project))
      if (update) {
        try {
          Y.applyUpdate(doc, update)
        } catch {
          throw new NoteError(400, '노트 변경 데이터를 읽을 수 없습니다.')
        }
        if (text.length > 50000) throw new NoteError(400, '노트는 50,000자까지 저장할 수 있어요.')
        if (
          doc.share.size !== 1 ||
          Object.keys(text.getAttributes()).length ||
          text
            .toDelta()
            .some(
              (part: { insert: unknown; attributes?: unknown }) =>
                typeof part.insert !== 'string' || part.attributes,
            )
        )
          throw new NoteError(400, '노트에는 마크다운 텍스트만 입력할 수 있어요.')
      }
      const state = Y.encodeStateAsUpdate(doc)
      if (state.length > 2 * 1024 * 1024) throw new NoteError(400, '노트 저장 용량을 초과했습니다.')
      if (update || !row)
        db.prepare('INSERT OR REPLACE INTO notes (project, state) VALUES (?, ?)').run(project.id, state)
      return state
    } finally {
      doc.destroy()
    }
  })
}

const encoder = new TextEncoder()
function message(bytes: Uint8Array) {
  const update = Buffer.from(bytes).toString('base64')
  return encoder.encode(`data: ${JSON.stringify({ update })}\n\n`)
}

export function editNote(actor: unknown, id: unknown, payload: unknown, room?: string) {
  const { project } = access(actor, id, true, room)
  const bytes = decode(payload)
  const state = snapshot(project, room, bytes)
  const listeners = workspace(room).streams.get(project.id)
  if (!listeners) return
  const data = message(bytes)
  let encoded: Uint8Array | undefined
  const latest = () => (encoded ??= message(state))
  for (const send of listeners) send(data, latest)
}

export function openNote(
  actor: string | null,
  id: string | null,
  signal: AbortSignal,
  room?: string,
  client?: string,
) {
  if (client !== undefined && (!client || client.length > 128))
    throw new NoteError(400, '접속 정보를 확인해 주세요.')
  const { project, revision, actor: member } = access(actor, id, false, room)
  const initial = message(snapshot(project, room))
  const state = workspace(room)
  const { streams } = state
  return eventStream(signal, (send, close) => {
    const listeners = streams.get(project.id) ?? new Set()
    streams.set(project.id, listeners)
    listeners.add(send)
    send(initial)
    const leaveBoard = client ? listenBoard(member, client, revision, room, send, close, true) : undefined
    return () => {
      leaveBoard?.()
      state.lastUsed = Date.now()
      listeners.delete(send)
      if (!listeners.size) streams.delete(project.id)
    }
  })
}
