import type { CSSProperties } from 'react'
import type { Board, Task, Priority, Status, TaskFields } from './model'
export const statusNames: Record<Status, string> = {
  todo: '할 일',
  doing: '진행 중',
  review: '검토 중',
  done: '완료',
}
export const priorityNames: Record<Priority, string> = {
  urgent: '긴급',
  high: '높음',
  medium: '보통',
  low: '낮음',
  none: '없음',
}
const tones: Record<string, [string, string]> = {
  디자인: ['#7048c7', '#f0e9ff'],
  개발: ['#2763ca', '#e5efff'],
  기획: ['#af5c0d', '#ffefda'],
  리서치: ['#0f806e', '#dbf6ee'],
  마케팅: ['#bf4982', '#fce5f0'],
  QA: ['#087d96', '#ddf5fa'],
}
export const labels = Object.keys(tones)
export function labelStyle(label: string): CSSProperties {
  const [color, backgroundColor] = Object.hasOwn(tones, label) ? tones[label] : ['#666d7a', '#eceef3']
  return { color, backgroundColor }
}
export const filterDefault = { assignee: '', label: '', priority: '', status: '' }
export type Filters = typeof filterDefault
export function filterTasks(tasks: Task[], filters: Filters) {
  const fields = (Object.keys(filters) as (keyof Filters)[]).filter((key) => filters[key])
  return fields.length ? tasks.filter((t) => fields.every((key) => filters[key] === t[key])) : tasks
}
export type SortMode = 'manual' | 'due' | 'priority'
export function arrange(tasks: Task[], mode: SortMode) {
  if (mode === 'manual') return tasks
  const rank = Object.keys(priorityNames)
  return [...tasks].sort((a, b) =>
    mode === 'priority'
      ? rank.indexOf(a.priority) - rank.indexOf(b.priority)
      : (a.due || '9999').localeCompare(b.due || '9999'),
  )
}
export function smartSearch(board: Board, query: string) {
  if (!query.trim()) return board.tasks
  const q = query.trim().toLowerCase().split(/\s+/)
  const members = new Map(board.members.map((m) => [m.id, m.name]))
  const projects = new Map(board.projects.map((p) => [p.id, p.name]))
  return board.tasks.filter((t) => {
    const all = [
      t.title,
      t.description,
      t.code,
      t.label,
      members.get(t.assignee),
      projects.get(t.projectId),
      ...t.checks.map((c) => c.text),
      ...t.comments.map((c) => c.text),
    ]
      .join(' ')
      .toLowerCase()
    return q.every((x) => all.includes(x))
  })
}
export function initialFields(status: Status): TaskFields {
  return {
    title: '',
    description: '',
    status,
    priority: 'medium',
    label: labels[0],
    assignee: '',
    start: '',
    due: '',
    cover: '',
    checks: [],
  }
}
export function dateAt(offset = 0) {
  const date = new Date()
  date.setDate(date.getDate() + offset)
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
}
