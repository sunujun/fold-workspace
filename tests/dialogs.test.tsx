// @vitest-environment jsdom
import { afterEach, beforeEach, it, expect, vi } from 'vitest'
import { cleanup, render, screen, fireEvent } from '@testing-library/react'
import { Dialogs } from '../src/components/Dialogs'
import { seed } from '../src/lib/seed'
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
  HTMLElement.prototype.scrollIntoView = vi.fn()
})
afterEach(cleanup)
for (const kind of ['me', 'search'] as const)
  it(kind + ' displays all matching assignments beyond the first 80', () => {
    const board = seed()
    board.tasks = Array.from({ length: 85 }, (_, i) => ({
      ...board.tasks[0],
      id: String(i),
      code: 'PO-' + i,
      title: '할당 항목 ' + i,
      assignee: 'u1',
    }))
    const open = vi.fn()
    render(
      <Dialogs
        board={board}
        kind={kind}
        project={board.projects[0]}
        actor="u1"
        online={[]}
        close={vi.fn()}
        open={open}
        save={vi.fn()}
        choose={vi.fn()}
        changeMember={vi.fn()}
        panel={vi.fn()}
      />,
    )
    expect(screen.queryByText('할당 항목 84')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /작업 더 보기/ }))
    fireEvent.click(screen.getByText('할당 항목 84'))
    expect(open).toHaveBeenCalledWith(board.tasks[84])
  })
