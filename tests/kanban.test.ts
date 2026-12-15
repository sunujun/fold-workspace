import { expect, it } from 'vitest'
import { seed } from '../src/lib/seed'
import {
  labels,
  statusNames,
  priorityNames,
  filterTasks,
  arrange,
  initialFields,
  smartSearch,
  filterDefault,
} from '../src/lib/meta'

it('opens an immediately usable project with assignments, comments and related tasks', () => {
  const b = seed(),
    p = b.projects[0]
  expect(p.name).toBe('Orbit 앱 리뉴얼')
  const tasks = b.tasks.filter((t) => t.projectId === p.id)
  expect(new Set(tasks.map((t) => t.status)).size).toBe(4)
  expect(new Set(b.tasks.map((t) => t.id)).size).toBe(b.tasks.length)
  expect(tasks.some((t) => t.comments.length)).toBe(true)
  for (const t of tasks) {
    expect(labels).toContain(t.label)
    expect(statusNames[t.status]).toBeTruthy()
    expect(priorityNames[t.priority]).toBeTruthy()
    expect(t.due >= t.start).toBe(true)
  }
})
it('combines user, priority and label filters without mutating board order', () => {
  const b = seed(),
    t = b.tasks[0],
    orig = b.tasks.map((t) => t.id)
  const filtered = filterTasks(b.tasks, {
    ...filterDefault,
    assignee: t.assignee,
    label: t.label,
    priority: t.priority,
  })
  expect(filtered).toContain(t)
  expect(
    filtered.every((v) => v.label === t.label && v.assignee === t.assignee && v.priority === t.priority),
  ).toBe(true)
  arrange(b.tasks, 'due')
  expect(b.tasks.map((t) => t.id)).toEqual(orig)
  expect(initialFields('doing').status).toBe('doing')
})
it('finds task identifiers and assigned teammates across projects', () => {
  const board = seed(),
    t = board.tasks[0]
  expect(smartSearch(board, ' ' + t.code.toLowerCase() + ' ')).toContain(t)
  expect(smartSearch(board, board.members.find((m) => m.id === t.assignee)!.name)).toContain(t)
  expect(smartSearch(board, '무관한검색어123')).toEqual([])
})
