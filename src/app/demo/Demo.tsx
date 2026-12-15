'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  ArrowLeft,
  ArrowRight,
  ArrowLeftRight,
  Bell,
  BookOpenText,
  CheckCheck,
  ChevronDown,
  Clock3,
  CreditCard,
  FileText,
  List,
  PanelsTopLeft,
  RotateCcw,
  ShieldCheck,
  SquareCheck,
  Zap,
} from 'lucide-react'
import { useWorkspace } from '@/lib/sync'
import { statuses, type Board, type Status, type Task, type Member } from '@/lib/model'
import { labelStyle, statusNames } from '@/lib/meta'
import Logo from '@/components/Logo'
import { StatusGlyph } from '@/components/Kanban'
import styles from './demo.module.css'

const Notes = dynamic(() => import('@/components/NotesView'), {
  ssr: false,
  loading: () => <div className="noData">문서 불러오는 중…</div>,
})
const ids = ['orbit-20', 'orbit-24', 'orbit-16', 'orbit-13']
type Change = { actor: string; task: Task; status: Status; start: number }
type Delivery = Change & { receiver: string; ms: number }
type PaneProps = {
  room: string
  initial: Board
  member: Member
  detail: boolean
  selected: string
  select: (id: string) => void
  busy: boolean
  begin: (change: Change) => void
  observe: (member: Member, board: Board) => void
  fail: (message: string) => void
}

function MemberHeader({
  member,
  detail,
  notes,
  connected,
}: {
  member: Member
  detail: boolean
  notes?: boolean
  connected?: boolean
}) {
  const Icon = notes ? FileText : detail ? SquareCheck : List
  return (
    <header className={styles.person}>
      <span className="avatarWrap">
        <img className="avatar" src={member.avatar} alt="" />
        {connected && <i aria-label="온라인" />}
      </span>
      <div>
        <strong>{member.name}</strong>
        <small>{member.job}</small>
      </div>
      <span className={styles.kind}>
        <Icon size={15} />
        {notes ? '공동 문서' : detail ? '작업 상세' : '작업 목록'}
      </span>
    </header>
  )
}

function TaskArt({ task }: { task: Task }) {
  if (task.cover) return <img className={styles.art} src={task.cover} alt="" draggable={false} />
  const Icon = task.id === 'orbit-24' ? Bell : CreditCard
  return (
    <div aria-hidden className={styles.art + ' ' + styles.illustration} data-id={task.id}>
      <span>
        <Icon size={48} strokeWidth={1.8} />
      </span>
    </div>
  )
}

function TaskPane({
  initial,
  member,
  room,
  selected,
  select,
  detail,
  busy,
  begin,
  observe,
  fail,
}: PaneProps) {
  const { board, connected, save } = useWorkspace(initial, member.id, room)
  const tasks = ids.map((id) => board.tasks.find((t) => t.id === id)).filter((t): t is Task => !!t)
  const task = tasks.find((t) => t.id === selected) ?? tasks[0]
  useEffect(() => {
    observe(member, board)
  }, [member, board, observe])
  async function move(item: Task, status: Status) {
    if (busy || item.status === status) return
    select(item.id)
    begin({ actor: member.id, task: item, status, start: performance.now() })
    try {
      await save({ type: 'move', id: item.id, status, version: item.version, beforeId: null })
    } catch (e) {
      fail((e as Error).message)
    }
  }
  return (
    <>
      <MemberHeader member={member} detail={detail} connected={connected} />
      {!task ? (
        <div className="noData">체험 작업이 없습니다. 처음부터 다시 시작해 주세요.</div>
      ) : detail ? (
        <div className={styles.detail}>
          <TaskArt task={task} />
          <div className={styles.meta}>
            <span className="label" style={labelStyle(task.label)}>
              {task.label}
            </span>
            <span>{task.code}</span>
          </div>
          <h2>{task.title}</h2>
          <p>{task.description.split('\n')[0]}</p>
          <div role="group" aria-label="작업 상태" className={styles.steps}>
            {statuses.map((code) => (
              <button
                type="button"
                key={code}
                aria-pressed={task.status === code}
                disabled={busy}
                onClick={() => move(task, code)}
              >
                <StatusGlyph status={code} />
                {statusNames[code]}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className={styles.list}>
          <div className={styles.project}>
            <div>
              <span className={styles.orbit} />
              <b>Orbit 앱 리뉴얼</b>
            </div>
            <span>작업 {tasks.length}개</span>
          </div>
          {tasks.map((item) => (
            <div className={styles.row} data-selected={selected === item.id} key={item.id}>
              <button
                type="button"
                aria-label={item.title}
                aria-pressed={selected === item.id}
                className={styles.pick}
                onClick={() => select(item.id)}
              >
                <span>{item.code}</span>
                <strong>{item.title}</strong>
              </button>
              <label className={styles.change}>
                <StatusGlyph status={item.status} />
                <span>{statusNames[item.status]}</span>
                <ChevronDown size={14} />
                <select
                  value={item.status}
                  disabled={busy}
                  aria-label={item.title + ' 상태'}
                  onChange={(e) => move(item, e.target.value as Status)}
                >
                  {statuses.map((code) => (
                    <option value={code} key={code}>
                      {statusNames[code]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          ))}
        </div>
      )}
    </>
  )
}

// Each pane owns a separate cache. The other pane only learns about a move through the server.
function Participant({ notes, ...props }: PaneProps & { notes: boolean }) {
  const [cache] = useState(() => new QueryClient())
  const { member, detail, initial, room } = props
  return (
    <section className={styles.pane} aria-label={member.name + '의 화면'}>
      <QueryClientProvider client={cache}>
        {notes ? (
          <>
            <MemberHeader member={member} detail={detail} notes />
            <div className={styles.edit}>
              <Notes project={initial.projects[0]} actor={member.id} canEdit room={room} compact />
            </div>
          </>
        ) : (
          <TaskPane {...props} />
        )}
      </QueryClientProvider>
    </section>
  )
}

type DemoProps = { initial: Board; room: string; initialNotes: boolean }
export default function Demo({ initial, room, initialNotes }: DemoProps) {
  const [notes, setNotes] = useState(initialNotes)
  const [selected, select] = useState(ids[0])
  const [delivery, report] = useState<Delivery>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef<Change | null>(null)
  const fail = useCallback((message: string) => {
    pending.current = null
    setBusy(false)
    setError(message)
  }, [])
  useEffect(() => {
    try {
      const prefs = JSON.parse(localStorage.getItem('fold.prefs') ?? '{}')
      document.documentElement.dataset.theme = prefs.theme === 'dark' ? 'dark' : 'light'
    } catch {}
  }, [])
  useEffect(() => {
    if (!busy) return
    const timeout = setTimeout(
      () => fail('상대 화면의 응답이 늦어지고 있어요. 연결 상태를 확인해 주세요.'),
      13000,
    )
    return () => clearTimeout(timeout)
  }, [busy, fail])
  function begin(action: Change) {
    pending.current = action
    setBusy(true)
    setError('')
  }
  const observe = useCallback(
    (member: Member, board: Board) => {
      const op = pending.current
      if (!op || op.actor === member.id) return
      const updated = board.tasks.find((t) => t.id === op.task.id)
      if (!updated || updated.version <= op.task.version) return
      const event = board.activity.find((a) => a.taskId === op.task.id)
      if (
        event?.actor !== op.actor ||
        updated.version !== op.task.version + 1 ||
        updated.status !== op.status
      ) {
        fail('다른 변경 사항이 도착했습니다. 최신 상태를 확인해 주세요.')
        return
      }
      pending.current = null
      report({ ...op, receiver: member.name, ms: Math.round(performance.now() - op.start) })
      setBusy(false)
    },
    [fail],
  )
  function mode(next: boolean) {
    if (next === notes || busy) return
    const url = new URL(location.href)
    if (next) url.searchParams.set('mode', 'notes')
    else url.searchParams.delete('mode')
    window.history.replaceState(null, '', url)
    setNotes(next)
  }
  const props = { room, initial, notes, selected, select, busy, begin, observe, fail }
  const sender = initial.members.find((m) => m.id === delivery?.actor)
  return (
    <div className={styles.page}>
      <header className={styles.nav}>
        <div>
          <a href="/" className="wordmark" aria-label="Fold 홈">
            <Logo />
            Fold
          </a>
          <a href="/" className={styles.back} aria-label="워크스페이스로 돌아가기">
            <ArrowLeft size={15} />
            워크스페이스로 돌아가기
          </a>
        </div>
      </header>
      <main className={styles.main}>
        <div className={styles.title}>
          <h1>실시간 협업 체험</h1>
          <button
            type="button"
            onClick={() =>
              window.location.replace('/demo?room=' + crypto.randomUUID() + (notes ? '&mode=notes' : ''))
            }
          >
            <RotateCcw size={15} />
            처음부터
          </button>
        </div>
        <div className={styles.toolbar}>
          <div className={styles.tabs} role="group" aria-label="체험 방식">
            <button aria-pressed={!notes} disabled={busy} onClick={() => mode(false)}>
              <PanelsTopLeft size={16} />
              작업 동기화
            </button>
            <button aria-pressed={notes} disabled={busy} onClick={() => mode(true)}>
              <BookOpenText size={16} />
              공동 문서
            </button>
          </div>
          <p>
            {notes
              ? '어느 쪽이든 문장을 입력해 보세요. 두 사람이 쓴 내용이 한 문서에 합쳐져요.'
              : '한지우의 화면에서 작업 단계를 바꾸거나 김서윤의 목록에서 상태를 선택해 보세요.'}
          </p>
        </div>
        <div className={styles.grid}>
          <Participant {...props} member={initial.members[0]} detail />
          <div aria-hidden className={styles.bridge} data-busy={busy}>
            <ArrowLeftRight size={16} />
          </div>
          <Participant {...props} member={initial.members[1]} detail={false} />
        </div>
        {!notes && (
          <div role="status" className={styles.status} data-success={!!delivery && !busy && !error}>
            {error ? (
              <>
                <Clock3 size={17} />
                {error}
              </>
            ) : busy ? (
              <>
                <Clock3 size={17} />
                상대 화면에 변경 사항을 전달하고 있어요.
              </>
            ) : delivery ? (
              <>
                <CheckCheck size={19} />
                <div>
                  <strong>
                    {sender?.name} <ArrowRight size={14} /> {delivery.receiver}
                  </strong>
                  <span>
                    {delivery.task.title} · {statusNames[delivery.status]}
                  </span>
                </div>
                <b title="상태를 바꾼 시점부터 상대 화면에 변경이 반영된 직후까지의 경과 시간">
                  <Zap size={14} />
                  {delivery.ms} ms
                </b>
              </>
            ) : (
              <>
                <Zap size={17} />
                <span>작업을 바꾸면 상대 화면에 반영되기까지 걸린 시간이 여기에 표시돼요.</span>
              </>
            )}
          </div>
        )}
        <footer className={styles.foot}>
          <ShieldCheck size={15} />
          체험 공간에서 변경한 내용은 내 워크스페이스에 영향을 주지 않습니다.
        </footer>
      </main>
    </div>
  )
}
