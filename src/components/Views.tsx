'use client'

import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  ArrowDown,
  ArrowUp,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleEllipsis,
  Minus,
  Plus,
  SignalHigh,
  SignalLow,
  SignalMedium,
  UserRound,
} from 'lucide-react'
import { dateAt, labelStyle, priorityNames, statusNames } from '@/lib/meta'
import { statuses, type Member, type Status, type Task } from '@/lib/model'
import styles from './Views.module.css'

type ViewProps = {
  tasks: Task[]
  members: Member[]
  onOpen: (task: Task) => void
  onAdd: (status: Status) => void
  onMove: (task: Task, status: Status) => void
  canEdit: boolean
}

const statusIcons = { todo: CircleDashed, doing: CircleDot, review: CircleEllipsis, done: CircleCheck }
const priorityIcons = {
  urgent: CircleAlert,
  high: SignalHigh,
  medium: SignalMedium,
  low: SignalLow,
  none: Minus,
}
const priorities = Object.keys(priorityNames)

function StatusIcon({ status }: { status: Status }) {
  const Icon = statusIcons[status]
  return <Icon className={styles[status]} size={15} aria-hidden />
}

function AddTask({ onAdd }: Pick<ViewProps, 'onAdd'>) {
  return (
    <button type="button" className={styles.add} onClick={() => onAdd('todo')}>
      <Plus size={15} aria-hidden />
      작업 추가
    </button>
  )
}

function shortDate(iso: string) {
  const [, month, day] = iso.split('-')
  return Number(month) + '월 ' + Number(day) + '일'
}

const rowHeight = 50

// A pair of spacer rows lets the table keep its native layout and sticky headers.
function useTaskRows(tasks: Task[]) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const virtual = useVirtualizer({
    count: tasks.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowHeight,
    overscan: 8,
    enabled: tasks.length > 80,
  })
  const rows = virtual.getVirtualItems()
  const start = rows[0]?.index ?? 0
  const end = rows.length ? rows[rows.length - 1].index + 1 : Math.min(tasks.length, 80)
  return {
    scrollRef,
    start,
    visible: tasks.slice(start, end),
    before: start * rowHeight,
    after: (tasks.length - end) * rowHeight,
  }
}

function Spacer({ height, columns }: { height: number; columns: number }) {
  return height ? (
    <tr aria-hidden>
      <td colSpan={columns} style={{ height, padding: 0, border: 0 }} />
    </tr>
  ) : null
}

const columns = [
  ['title', '작업명'],
  ['status', '상태'],
  ['assignee', '담당자'],
  ['due', '마감일'],
  ['priority', '우선순위'],
  ['label', '라벨'],
] as const
type Column = (typeof columns)[number][0]
type Order = { key: Column; direction: 'ascending' | 'descending' }

function sorted(tasks: Task[], order: Order | null, members: Map<string, Member>) {
  if (!order) return tasks
  const { key, direction } = order
  function value(task: Task) {
    if (key === 'assignee') return members.get(task.assignee)?.name ?? ''
    if (key === 'status') return statuses.indexOf(task.status)
    if (key === 'priority') return priorities.indexOf(task.priority)
    return task[key]
  }
  const collator = new Intl.Collator('ko', { numeric: true })
  return [...tasks].sort((a, b) => {
    const left = value(a)
    const right = value(b)
    if (left === '' || right === '') return Number(left === '') - Number(right === '')
    return collator.compare(String(left), String(right)) * (direction === 'ascending' ? 1 : -1)
  })
}

export function ListView({ tasks, members, onOpen, onAdd, onMove, canEdit }: ViewProps) {
  const [order, setOrder] = useState<Order | null>(null)
  const byId = useMemo(() => new Map(members.map((member) => [member.id, member])), [members])
  const ordered = useMemo(() => sorted(tasks, order, byId), [tasks, order, byId])
  const { scrollRef, visible, start, before, after } = useTaskRows(ordered)
  const today = dateAt()

  function sortBy(key: Column) {
    setOrder((current) => {
      if (current?.key !== key) return { key, direction: 'ascending' }
      return current.direction === 'ascending' ? { key, direction: 'descending' } : null
    })
    if (scrollRef.current) scrollRef.current.scrollTop = 0
  }

  return (
    <div className={styles.viewport} ref={scrollRef} role="region" aria-label="작업 목록" tabIndex={0}>
      <table className={styles.list} aria-label="작업 목록" aria-rowcount={tasks.length + 1}>
        <colgroup>
          {columns.map(([key]) => (
            <col key={key} className={styles[key + 'Col']} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {columns.map(([key, name]) => {
              const direction = order?.key === key ? order.direction : undefined
              const SortIcon =
                direction === 'ascending' ? ArrowUp : direction === 'descending' ? ArrowDown : ChevronsUpDown
              return (
                <th key={key} scope="col" aria-sort={direction}>
                  <button type="button" className={styles.sort} onClick={() => sortBy(key)}>
                    {name}
                    <SortIcon size={13} aria-hidden />
                  </button>
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          <Spacer height={before} columns={columns.length} />
          {visible.map((task, index) => {
            const assignee = byId.get(task.assignee)
            const Priority = priorityIcons[task.priority]
            const late = task.due && task.status !== 'done' && task.due < today
            return (
              <tr
                className={styles.entry}
                key={task.id}
                aria-rowindex={start + index + 2}
                onClick={() => onOpen(task)}
              >
                <td>
                  <button className={styles.open} type="button" title={task.title}>
                    <span className={styles.code}>{task.code}</span>
                    <span className={styles.title}>{task.title}</span>
                  </button>
                </td>
                <td>
                  <span className={styles.status}>
                    <StatusIcon status={task.status} />
                    {statusNames[task.status]}
                    {canEdit && (
                      <>
                        <ChevronDown size={12} aria-hidden />
                        <select
                          value={task.status}
                          aria-label={task.title + ' 상태'}
                          onClick={(event) => event.stopPropagation()}
                          onChange={(event) => onMove(task, event.target.value as Status)}
                        >
                          {statuses.map((status) => (
                            <option key={status} value={status}>
                              {statusNames[status]}
                            </option>
                          ))}
                        </select>
                      </>
                    )}
                  </span>
                </td>
                <td>
                  <span className={styles.assignee}>
                    {assignee ? (
                      <img src={assignee.avatar} alt="" width={22} height={22} />
                    ) : (
                      <UserRound size={15} aria-hidden />
                    )}
                    <span>{assignee?.name ?? '미배정'}</span>
                  </span>
                </td>
                <td>
                  {task.due ? (
                    <time dateTime={task.due} title={task.due} className={late ? styles.overdue : styles.due}>
                      <CalendarDays size={14} aria-hidden />
                      {shortDate(task.due)}
                    </time>
                  ) : (
                    <span className={styles.muted}>—</span>
                  )}
                </td>
                <td>
                  <span className={styles.priority}>
                    <Priority size={16} className={styles[task.priority]} aria-hidden />
                    {priorityNames[task.priority]}
                  </span>
                </td>
                <td>
                  {task.label && (
                    <span className={styles.label} style={labelStyle(task.label)}>
                      {task.label}
                    </span>
                  )}
                </td>
              </tr>
            )
          })}
          <Spacer height={after} columns={columns.length} />
        </tbody>
      </table>
      {canEdit && <AddTask onAdd={onAdd} />}
    </div>
  )
}

const dayCount = 18
const leadDays = 5
const weekdays = ['일', '월', '화', '수', '목', '금', '토']

// ISO calendar days stay one day apart across daylight-saving time changes.
function dayNumber(iso: string) {
  return Date.parse(iso) / 86_400_000
}

function dateRange(first: string, last: string) {
  const to =
    first.slice(0, 4) !== last.slice(0, 4)
      ? last.slice(0, 4) + '년 ' + shortDate(last)
      : first.slice(5, 7) === last.slice(5, 7)
        ? Number(last.slice(-2)) + '일'
        : shortDate(last)
  return first.slice(0, 4) + '년 ' + shortDate(first) + ' – ' + to
}

function Schedule({
  task,
  first,
  onOpen,
  onJump,
}: Pick<ViewProps, 'onOpen'> & { task: Task; first: number; onJump: (day: number) => void }) {
  const start = task.start || task.due
  const end = task.due || task.start
  if (!start) return <span className={styles.unscheduled}>일정 미정</span>

  const left = dayNumber(start) - first
  const right = dayNumber(end) - first
  if (right < 0 || left >= dayCount) {
    const past = right < 0
    const closest = past ? end : start
    return (
      <button
        type="button"
        className={styles.jump}
        data-past={past}
        aria-label={task.title + ' 일정으로 이동, ' + shortDate(closest)}
        onClick={() => onJump(dayNumber(closest))}
      >
        {past && <ChevronLeft size={13} aria-hidden />}
        {shortDate(closest)}
        {!past && <ChevronRight size={13} aria-hidden />}
      </button>
    )
  }
  const firstColumn = Math.max(0, left)
  const lastColumn = Math.min(dayCount - 1, right)
  const summary =
    task.title + ', ' + (start === end ? shortDate(end) : shortDate(start) + ' – ' + shortDate(end))
  return (
    <button
      type="button"
      className={styles.bar}
      style={{ ...labelStyle(task.label), gridColumn: firstColumn + 1 + ' / ' + (lastColumn + 2) }}
      data-continues-before={left < 0}
      data-continues-after={right >= dayCount}
      title={summary}
      aria-label={summary}
      onClick={() => onOpen(task)}
    >
      {firstColumn !== lastColumn && <span>{task.title}</span>}
    </button>
  )
}

export function TimelineView({ tasks, members, canEdit, onOpen, onAdd }: ViewProps) {
  const { scrollRef, visible, start, before, after } = useTaskRows(tasks)
  const trackRef = useRef<HTMLDivElement>(null)
  const [offset, setOffset] = useState(0)
  const today = dateAt()
  const first = dayNumber(today) + offset - leadDays
  const days = Array.from({ length: dayCount }, (_, i) => {
    const iso = dateAt(i + offset - leadDays)
    const weekday = new Date(iso).getUTCDay()
    return { iso, weekday, weekend: weekday === 0 || weekday === 6 }
  })
  const byId = useMemo(() => new Map(members.map((member) => [member.id, member])), [members])

  function centerDay() {
    const viewport = scrollRef.current
    const track = trackRef.current
    if (!viewport || !track) return
    const width = track.clientWidth
    const available = viewport.clientWidth - (viewport.scrollWidth - width)
    viewport.scrollLeft = Math.max(0, ((leadDays + 0.5) * width) / dayCount - available / 2)
  }
  useLayoutEffect(centerDay, [offset, scrollRef])

  return (
    <section className={styles.timeline} aria-label="타임라인">
      <div className={styles.toolbar}>
        <div className={styles.range} aria-live="polite">
          {dateRange(days[0].iso, days[dayCount - 1].iso)}
        </div>
        <div className={styles.controls}>
          <button type="button" aria-label="이전 주" onClick={() => setOffset(offset - 7)}>
            <ChevronLeft size={16} aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => {
              setOffset(0)
              centerDay()
            }}
          >
            오늘
          </button>
          <button type="button" aria-label="다음 주" onClick={() => setOffset(offset + 7)}>
            <ChevronRight size={16} aria-hidden />
          </button>
        </div>
      </div>
      <div className={styles.viewport} ref={scrollRef} role="region" aria-label="작업 일정" tabIndex={0}>
        <table className={styles.chart} aria-label="작업 일정" aria-rowcount={tasks.length + 1}>
          <colgroup>
            <col className={styles.nameCol} />
            <col />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">
                작업명 <span className={styles.count}>{tasks.length}</span>
              </th>
              <th scope="col">
                <div className={styles.days} ref={trackRef}>
                  {days.map(({ iso, weekday, weekend }) => (
                    <time
                      dateTime={iso}
                      key={iso}
                      aria-current={iso === today ? 'date' : undefined}
                      data-weekend={weekend}
                      title={shortDate(iso)}
                    >
                      {weekdays[weekday]}
                      <b>{Number(iso.slice(-2))}</b>
                    </time>
                  ))}
                </div>
              </th>
            </tr>
          </thead>
          <tbody>
            <Spacer height={before} columns={2} />
            {visible.map((task, index) => {
              const owner = byId.get(task.assignee)
              return (
                <tr className={styles.chartEntry} key={task.id} aria-rowindex={start + index + 2}>
                  <th scope="row">
                    <button
                      type="button"
                      className={styles.open}
                      title={task.title}
                      onClick={() => onOpen(task)}
                    >
                      <StatusIcon status={task.status} />
                      <span className={styles.title}>{task.title}</span>
                      {owner && (
                        <img src={owner.avatar} width={21} height={21} alt={owner.name} title={owner.name} />
                      )}
                    </button>
                  </th>
                  <td>
                    <div className={styles.track}>
                      {days.map(
                        ({ iso, weekend }, i) =>
                          (weekend || iso === today) && (
                            <span
                              key={iso}
                              aria-hidden
                              data-current={iso === today}
                              data-weekend={weekend}
                              className={styles.shade}
                              style={{ gridColumn: i + 1 }}
                            />
                          ),
                      )}
                      <Schedule
                        first={first}
                        task={task}
                        onOpen={onOpen}
                        onJump={(day) => setOffset(day - dayNumber(today))}
                      />
                    </div>
                  </td>
                </tr>
              )
            })}
            <Spacer height={after} columns={2} />
          </tbody>
        </table>
        {canEdit && <AddTask onAdd={onAdd} />}
      </div>
    </section>
  )
}
