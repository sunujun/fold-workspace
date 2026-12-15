// @vitest-environment jsdom
import { it, expect, vi, afterEach } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { seed } from '../src/lib/seed'
import Kanban from '../src/components/Kanban'
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})
it('allows an editor to open any card and add work straight into a lane', () => {
  const b = seed(),
    open = vi.fn(),
    add = vi.fn()
  render(
    <Kanban
      tasks={b.tasks.slice(0, 14)}
      members={b.members}
      onOpen={open}
      onAdd={add}
      onMove={() => {}}
      canEdit
      manual
    />,
  )
  fireEvent.click(screen.getByText(b.tasks[0].title))
  expect(open).toHaveBeenCalledWith(b.tasks[0])
  fireEvent.click(screen.getByRole('button', { name: '진행 중에 작업 추가' }))
  expect(add).toHaveBeenCalledWith('doing')
})
it('does not offer task creation to viewers', () => {
  const b = seed()
  render(
    <Kanban
      tasks={[]}
      members={b.members}
      onOpen={() => {}}
      onAdd={() => {}}
      onMove={() => {}}
      canEdit={false}
      manual
    />,
  )
  expect(screen.queryByRole('button', { name: /작업 추가/ })).toBeNull()
})

it('renders a window of a large column while retaining its full count', async () => {
  // jsdom reports zero layout height even for a full card. Give the virtualizer a real row measurement.
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(155)
  const board = seed()
  const tasks = Array.from({ length: 450 }, (_, i) => ({
    ...board.tasks[0],
    id: 'long-' + i,
    title: '작업 항목 ' + i,
  }))
  render(
    <Kanban
      tasks={tasks}
      members={board.members}
      onOpen={vi.fn()}
      onAdd={vi.fn()}
      onMove={vi.fn()}
      canEdit
      manual
    />,
  )
  expect(screen.getByText('450')).toBeTruthy()
  expect(await screen.findByText('작업 항목 0')).toBeTruthy()
  expect(document.querySelectorAll('[data-task]').length).toBeLessThan(40)
})
