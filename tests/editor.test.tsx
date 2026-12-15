// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import TaskEditor from '../src/components/TaskEditor'
import type { Action, Board, Project, Task } from '../src/lib/model'

// jsdom has the dialog element but does not put it in the browser's top layer.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
})
afterEach(cleanup)

const project: Project = {
  id: 'web',
  prefix: 'WEB',
  name: '웹사이트',
  color: '#456',
  roles: { a: 'owner', b: 'viewer' },
}
const task: Task = {
  id: 'one',
  code: 'WEB-1',
  projectId: project.id,
  title: '이미지 고르기',
  description: '**새 이미지**',
  label: '',
  status: 'review',
  priority: 'medium',
  start: '',
  due: '',
  cover: '/covers/icons.svg',
  assignee: 'a',
  checks: [{ id: 'c', text: '출처 확인', done: false }],
  comments: [],
  version: 3,
}
const board: Board = {
  members: [
    { id: 'a', name: '정우', job: '디자인', avatar: '/a.jpg' },
    { id: 'b', name: '지연', job: '편집', avatar: '/b.jpg' },
  ],
  projects: [project],
  tasks: [task],
  revision: 4,
  activity: [],
}

function openEditor(existing: Task | undefined, actor = 'a') {
  const actions: Action[] = []
  const props = {
    board,
    project,
    actor,
    task: existing,
    initialStatus: 'doing' as const,
    onClose: vi.fn(),
    onSave: async (action: Action) => {
      actions.push(action)
    },
  }
  const view = render(<TaskEditor {...props} />)
  return {
    ...props,
    actions,
    setActor: (next: string) => view.rerender(<TaskEditor {...props} actor={next} />),
    refresh: (changes: Partial<Task>) => {
      const updated = { ...task, ...changes }
      view.rerender(<TaskEditor {...props} board={{ ...board, tasks: [updated] }} task={updated} />)
    },
  }
}
function change(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}
function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }))
}

describe('작업 상세 창', () => {
  it('creates an assigned task in the chosen column with Markdown and checked items', async () => {
    const { actions, onClose } = openEditor(undefined)
    expect(document.activeElement).toBe(screen.getByLabelText('작업 제목'))
    change('작업 제목', '  메인 화면 정리  ')
    change('담당자', 'a')
    change('라벨', '기획')
    change('우선순위', 'high')
    change('시작일', '2026-12-12')
    change('마감일', '2026-12-14')
    change('작업 설명', '**최종** 기획안')
    click('미리보기')
    expect(screen.getByText('최종').tagName).toBe('STRONG')
    change('체크리스트 항목 추가', '레이아웃 검토')
    fireEvent.keyDown(screen.getByLabelText('체크리스트 항목 추가'), { key: 'Enter' })
    fireEvent.click(screen.getByRole('checkbox', { name: '레이아웃 검토' }))
    click('작업 만들기')
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(actions).toEqual([
      {
        type: 'create',
        projectId: 'web',
        id: expect.any(String),
        fields: {
          title: '메인 화면 정리',
          description: '**최종** 기획안',
          status: 'doing',
          priority: 'high',
          assignee: 'a',
          start: '2026-12-12',
          due: '2026-12-14',
          label: '기획',
          cover: '',
          checks: [{ id: expect.any(String), text: '레이아웃 검토', done: true }],
        },
      },
    ])
  })

  it('preserves local edits across comments and saves only changed fields against the latest version', async () => {
    const { actions, refresh, onClose } = openEditor(task)
    change('작업 제목', '표지 검토')
    change('댓글', '  우선 확인 부탁드려요  ')
    click('댓글 등록')
    await waitFor(() => expect((screen.getByLabelText('댓글') as HTMLTextAreaElement).value).toBe(''))
    expect(onClose).not.toHaveBeenCalled()
    refresh({
      status: 'done',
      version: 4,
      comments: [{ id: 'n', author: 'b', text: '선택했어요', at: '2026-12-01T04:00:00Z' }],
    })
    expect(screen.getByText('선택했어요')).toBeTruthy()
    expect((screen.getByLabelText('상태') as HTMLSelectElement).value).toBe('done')
    expect((screen.getByLabelText('작업 제목') as HTMLTextAreaElement).value).toBe('표지 검토')
    click('변경사항 저장')
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(actions).toEqual([
      { type: 'comment', id: 'one', text: '우선 확인 부탁드려요' },
      { type: 'update', id: 'one', version: 4, fields: { title: '표지 검토' } },
    ])
  })

  it('requires a decision before overwriting a teammate’s edit to the same field', async () => {
    const { refresh, actions, onClose } = openEditor(task)
    change('작업 제목', '내 제목')
    refresh({ title: '동료의 제목', version: 4 })
    expect(screen.getByRole('alert').textContent).toContain('제목')
    click('변경사항 저장')
    expect(actions).toHaveLength(0)
    click('내 변경 유지')
    click('변경사항 저장')
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(actions).toEqual([{ type: 'update', id: 'one', version: 4, fields: { title: '내 제목' } }])
  })

  it('can accept only the conflicting fields without dropping other local changes', async () => {
    const { refresh, actions, onClose } = openEditor(task)
    change('작업 제목', '내 제목')
    change('우선순위', 'urgent')
    refresh({ title: '동료의 제목', version: 4 })
    click('최신 내용 반영')
    expect((screen.getByLabelText('작업 제목') as HTMLTextAreaElement).value).toBe('동료의 제목')
    click('변경사항 저장')
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(actions).toEqual([{ type: 'update', id: 'one', version: 4, fields: { priority: 'urgent' } }])
  })

  it('keeps a draft open after a failed request', async () => {
    const onClose = vi.fn()
    render(
      <TaskEditor
        board={board}
        actor="a"
        task={task}
        project={project}
        initialStatus="todo"
        onClose={onClose}
        onSave={async () => {
          throw new Error('잠시 후 다시 저장해 주세요.')
        }}
      />,
    )
    change('작업 제목', '저장할 내용')
    click('변경사항 저장')
    expect((await screen.findByRole('alert')).textContent).toContain('잠시 후 다시 저장해 주세요.')
    expect((screen.getByLabelText('작업 제목') as HTMLTextAreaElement).value).toBe('저장할 내용')
    expect(onClose).not.toHaveBeenCalled()
  })

  it('blocks invalid date ranges and confirms discarding a draft on Escape', () => {
    const { actions, onClose } = openEditor(task)
    change('시작일', '2026-12-17')
    change('마감일', '2026-12-16')
    click('변경사항 저장')
    expect(screen.getByRole('alert').textContent).toContain('마감일')
    expect(actions).toHaveLength(0)
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }))
    expect(onClose).not.toHaveBeenCalled()
    click('저장하지 않고 닫기')
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('requires confirmation before deleting a task', async () => {
    const { actions, onClose } = openEditor(task)
    click('작업 삭제')
    expect(actions).toHaveLength(0)
    click('삭제')
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(actions).toEqual([{ type: 'remove', id: 'one', version: 3 }])
  })

  it('requires fresh confirmation if a teammate changes the task before deletion', async () => {
    const { actions, refresh, onClose } = openEditor(task)
    click('작업 삭제')
    refresh({ title: '동료가 고른 이미지', version: 4 })
    click('삭제')

    expect(actions).toHaveLength(0)
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toContain('다시 삭제')
    expect((screen.getByLabelText('작업 제목') as HTMLTextAreaElement).value).toBe('동료가 고른 이미지')

    click('작업 삭제')
    click('삭제')
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(actions).toEqual([{ type: 'remove', id: 'one', version: 4 }])
  })

  it('allows a user who lost editing rights to close a dirty draft safely', () => {
    const { setActor, onClose, actions } = openEditor(task)
    change('작업 제목', '임시 작업')
    setActor('b')
    expect(screen.queryByRole('textbox')).toBeNull()
    click('닫기')
    click('저장하지 않고 닫기')
    expect(onClose).toHaveBeenCalledOnce()
    expect(actions).toHaveLength(0)
  })

  it('keeps unsent comment text after saving other changes', async () => {
    const { actions, onClose } = openEditor(task)
    change('댓글', '내 초안')
    change('상태', 'todo')
    click('변경사항 저장')
    await waitFor(() =>
      expect((screen.getByRole('button', { name: '변경사항 저장' }) as HTMLButtonElement).disabled).toBe(
        true,
      ),
    )
    expect((screen.getByLabelText('댓글') as HTMLTextAreaElement).value).toBe('내 초안')
    expect(onClose).not.toHaveBeenCalled()
    expect(actions).toEqual([{ type: 'update', id: 'one', version: 3, fields: { status: 'todo' } }])
  })

  it('offers viewers a read-only preview including cover and checklist', () => {
    const { onClose } = openEditor(task, 'b')
    expect(screen.getByText('이미지 고르기')).toBeTruthy()
    expect(screen.getByText('새 이미지').tagName).toBe('STRONG')
    expect(document.querySelector('img[src="/covers/icons.svg"]')).toBeTruthy()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect((screen.getByRole('checkbox', { name: '출처 확인' }) as HTMLInputElement).disabled).toBe(true)
    expect(screen.queryByRole('button', { name: '작업 삭제' })).toBeNull()
    expect(screen.queryByRole('button', { name: '변경사항 저장' })).toBeNull()
    fireEvent.click(screen.getByRole('dialog'))
    expect(onClose).toHaveBeenCalledOnce()
  })
})
