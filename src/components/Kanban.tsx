'use client'
import { useMemo, useState, type ReactNode } from 'react'
import dynamic from 'next/dynamic'
import {
  DndContext,
  MouseSensor,
  TouchSensor,
  DragOverlay,
  useSensor,
  useSensors,
  useDroppable,
  useDraggable,
  pointerWithin,
  rectIntersection,
  type CollisionDetection,
  type DragEndEvent,
} from '@dnd-kit/core'
import {
  Check,
  CalendarDays,
  MessageSquare,
  Plus,
  ChevronRight,
  ChevronDown,
  CheckSquare2,
  AlertCircle,
  ArrowUp,
  ArrowDown,
  Minus,
} from 'lucide-react'
import { type Member, type Status, type Task, statuses } from '@/lib/model'
import { dateAt, labelStyle, statusNames, priorityNames } from '@/lib/meta'

type Props = {
  tasks: Task[]
  members: Member[]
  onOpen: (t: Task) => void
  onAdd: (s: Status) => void
  onMove: (t: Task, s: Status, before?: string | null) => void
  canEdit: boolean
  manual: boolean
}
const detect: CollisionDetection = (args) => {
  const hits = pointerWithin(args)
  if (!hits.length) return rectIntersection(args)
  const exact = hits.find((h) => String(h.id).startsWith('target:'))
  return exact ? [exact] : hits
}
export function StatusGlyph({ status }: { status: Status }) {
  return (
    <span className={'statusIcon ' + status} aria-hidden>
      {status === 'done' && <Check size={11} strokeWidth={3.1} />}
    </span>
  )
}
function Lane({
  status,
  children,
  items,
  add,
}: {
  status: Status
  children: ReactNode
  items: number
  add?: () => void
}) {
  const { isOver, setNodeRef } = useDroppable({ id: 'lane:' + status })
  const [fold, toggle] = useState(false)
  return (
    <section
      aria-label={statusNames[status]}
      ref={setNodeRef}
      className={'lane ' + (isOver ? 'over ' : '') + (fold ? 'collapsed' : '')}
    >
      <div className="laneTop">
        <button className="laneTitle" onClick={() => toggle(!fold)} aria-expanded={!fold}>
          <StatusGlyph status={status} />
          {statusNames[status]}
          <span className="qty">{items}</span>
          {fold ? <ChevronRight size={14} /> : <ChevronDown size={14} className="collapseHint" />}
        </button>
        {add && (
          <button
            className="mini"
            onClick={add}
            title={statusNames[status] + '에 작업 추가'}
            aria-label={statusNames[status] + '에 작업 추가'}
          >
            <Plus size={18} />
          </button>
        )}
      </div>
      {!fold && (
        <div className="stack">
          {children}
          {add && (
            <button className="tailAdd" onClick={add}>
              <Plus size={15} />
              작업 추가
            </button>
          )}
          {!items && !add && <span className="emptyLane">등록된 작업이 없습니다.</span>}
        </div>
      )}
    </section>
  )
}
function CardContent({ t, member }: { t: Task; member?: Member }) {
  const count = t.checks.filter((item) => item.done).length
  const total = t.checks.length
  const done = t.status === 'done'
  const due = t.due.split('-').map(Number)
  const d = t.due === dateAt() ? '오늘' : t.due === dateAt(1) ? '내일' : due[1] + '월 ' + due[2] + '일'
  const Icon =
    t.priority === 'urgent'
      ? AlertCircle
      : t.priority === 'high'
        ? ArrowUp
        : t.priority === 'medium'
          ? Minus
          : ArrowDown
  return (
    <>
      {t.cover && (
        <img
          fetchPriority="low"
          decoding="async"
          src={t.cover}
          className="taskArt"
          alt=""
          draggable={false}
        />
      )}
      <div className="cardTop">
        {t.label && (
          <span className="label" style={labelStyle(t.label)}>
            {t.label}
          </span>
        )}
        {t.priority !== 'none' && (
          <span className={'priority ' + t.priority} title={'우선순위 ' + priorityNames[t.priority]}>
            <Icon size={15} strokeWidth={2.3} />
          </span>
        )}
      </div>
      <span className="taskTitle">{t.title}</span>
      {total > 0 && (
        <span className="checkBar">
          <span className={count === total ? 'bar complete' : 'bar'}>
            <span style={{ width: (100 * count) / total + '%' }} />
          </span>
          <span className="checkCount">
            <CheckSquare2 size={13} />
            {count}/{total}
          </span>
        </span>
      )}
      <span className="cardFoot">
        {t.due && (
          <span className={!done && t.due <= dateAt() ? 'dueToday' : ''}>
            <CalendarDays size={14} />
            {d}
          </span>
        )}
        {!!t.comments.length && (
          <span className="commentCount">
            <MessageSquare size={14} />
            {t.comments.length}
          </span>
        )}
        {member && (
          <img
            fetchPriority="low"
            decoding="async"
            className="avatar"
            src={member.avatar}
            alt={member.name}
            title={member.name}
            draggable={false}
          />
        )}
      </span>
    </>
  )
}
function Card({
  task,
  member,
  open,
  edit,
  dragging,
  move,
}: {
  task: Task
  member?: Member
  open: () => void
  edit: boolean
  dragging: boolean
  move: Props['onMove']
}) {
  const { setNodeRef, attributes, listeners, isDragging } = useDraggable({ id: task.id, disabled: !edit })
  const drop = useDroppable({ id: 'target:' + task.id, disabled: !edit })
  return (
    <div
      ref={drop.setNodeRef}
      className={'cardWrap ' + (drop.isOver && !isDragging && dragging ? 'target' : '')}
    >
      <button
        ref={setNodeRef}
        {...(edit ? attributes : {})}
        {...listeners}
        onClick={open}
        onKeyDown={(e) => {
          if (edit && e.altKey && ['ArrowRight', 'ArrowLeft'].includes(e.key)) {
            e.preventDefault()
            const s = statuses[statuses.indexOf(task.status) + (e.key === 'ArrowRight' ? 1 : -1)]
            if (s) move(task, s)
          }
        }}
        className={'taskCard ' + (isDragging ? 'ghost' : '')}
        data-task={task.code}
        aria-label={task.title}
      >
        <CardContent t={task} member={member} />
      </button>
    </div>
  )
}
const CardWindow = dynamic(() => import('./CardWindow'))

export default function Kanban({ tasks, members, onOpen, onAdd, onMove, canEdit, manual }: Props) {
  const [active, activate] = useState<Task>()
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 7 } }),
  )
  const byMember = useMemo(() => new Map(members.map((m) => [m.id, m])), [members])
  const person = (task: Task) => byMember.get(task.assignee)
  const columns = useMemo(() => statuses.map((s) => tasks.filter((t) => t.status === s)), [tasks])
  const renderCard = (t: Task) => (
    <Card
      key={t.id}
      task={t}
      member={person(t)}
      edit={canEdit}
      move={onMove}
      open={() => onOpen(t)}
      dragging={!!active}
    />
  )
  function end(e: DragEndEvent) {
    activate(undefined)
    if (!active || !e.over) return
    const [kind, id] = String(e.over.id).split(':')
    const target = tasks.find((t) => t.id === id)
    if (target?.id === active.id) return
    const status = kind === 'lane' ? (id as Status) : target?.status
    if (!status || (!manual && status === active.status)) return
    const lane = tasks.filter((t) => t.status === status)
    let before = target?.id ?? null
    if (target && e.active.rect.current.translated) {
      const box = e.active.rect.current.translated
      if (box.top + box.height / 2 > e.over.rect.top + e.over.rect.height / 2)
        before = lane[lane.indexOf(target) + 1]?.id ?? null
    }
    if (
      before === active.id ||
      (status === active.status &&
        (lane[lane.findIndex((item) => item.id === active.id) + 1]?.id ?? null) === before)
    )
      return
    onMove(active, status, manual ? before : null)
  }
  return (
    <DndContext
      id="fold-tasks"
      sensors={sensors}
      collisionDetection={detect}
      onDragStart={(e) => activate(tasks.find((t) => t.id === e.active.id))}
      onDragCancel={() => activate(undefined)}
      onDragEnd={end}
    >
      <div className="boardGrid">
        {statuses.map((s, index) => {
          const list = columns[index]
          return (
            <Lane key={s} status={s} items={list.length} add={canEdit ? () => onAdd(s) : undefined}>
              {list.length > 40 ? (
                <CardWindow tasks={list} active={active} render={renderCard} />
              ) : (
                list.map(renderCard)
              )}
            </Lane>
          )
        })}
      </div>
      <DragOverlay dropAnimation={null}>
        {active && (
          <div className="taskCard lifted">
            <CardContent t={active} member={person(active)} />
          </div>
        )}
      </DragOverlay>
    </DndContext>
  )
}
