// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { Task } from '@/lib/model'
import { ListView, TimelineView } from '@/components/Views'

const design: Task = {
  id: 'one',
  code: 'FO-2',
  projectId: 'p',
  title: '시안 제작',
  description: '',
  status: 'doing',
  priority: 'high',
  label: '디자인',
  assignee: 'me',
  start: '2026-12-14',
  due: '2026-12-16',
  cover: '',
  checks: [],
  comments: [],
  version: 1,
}

const review: Task = {
  ...design,
  id: 'two',
  code: 'FO-10',
  title: '검토 요청',
  assignee: '',
  status: 'todo',
  priority: 'urgent',
  start: '',
  due: '2026-12-23',
}

function properties(tasks = [design, review]) {
  return {
    tasks,
    members: [{ id: 'me', name: '김수현', job: '디자이너', avatar: '/avatar.webp' }],
    onOpen: vi.fn(),
    onAdd: vi.fn(),
    onMove: vi.fn(),
    canEdit: true,
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 16, 0, 30))
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('작업 목록', () => {
  it('열 제목을 눌러 우선순위를 양방향으로 정렬하고 정렬된 작업을 연다', () => {
    const props = properties()
    render(<ListView {...props} />)
    const priority = screen.getByRole('button', { name: '우선순위' })
    fireEvent.click(priority)
    const first = () => within(screen.getAllByRole('row')[1])
    fireEvent.click(first().getByRole('button', { name: /검토 요청/ }))
    expect(props.onOpen).toHaveBeenCalledWith(review)
    fireEvent.click(priority)
    expect(first().getByText('시안 제작')).toBeTruthy()
    expect(props.tasks[0]).toBe(design)
  })

  it('상태를 변경할 때 상세 화면이 열리지 않는다', () => {
    const props = properties()
    render(<ListView {...props} />)
    const select = screen.getByRole('combobox', { name: /시안 제작/ })
    fireEvent.click(select)
    fireEvent.change(select, { target: { value: 'review' } })
    expect(props.onMove).toHaveBeenCalledWith(design, 'review')
    expect(props.onOpen).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '작업 추가' }))
    expect(props.onAdd).toHaveBeenCalledWith('todo')
  })

  it('읽기 전용인 경우 편집 도구 없이 작업 상세만 열 수 있다', () => {
    const props = properties()
    render(<ListView {...props} canEdit={false} />)
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(screen.queryByRole('button', { name: '작업 추가' })).toBeNull()
    fireEvent.click(screen.getByText('시안 제작'))
    expect(props.onOpen).toHaveBeenCalledWith(design)
  })

  it('긴 목록은 보이는 행 주변만 렌더링한다', () => {
    const tasks = Array.from({ length: 1500 }, (_, index) => ({
      ...design,
      id: String(index),
      title: '시안 ' + index,
    }))
    render(<ListView {...properties(tasks)} />)
    expect(screen.getByText('시안 0')).toBeTruthy()
    expect(screen.getAllByRole('row').length).toBeLessThan(100)
    expect(screen.queryByText('시안 1499')).toBeNull()
  })
})

describe('타임라인', () => {
  it('로컬 날짜를 기준으로 18일을 표시하고 일주일씩 이동한 뒤 오늘로 돌아온다', () => {
    render(<TimelineView {...properties()} />)
    const days = () => Array.from(document.querySelectorAll('time')).map((day) => day.dateTime)
    expect(days()).toHaveLength(18)
    expect(days()[0]).toBe('2026-12-11')
    expect(days()[17]).toBe('2026-12-28')
    expect(document.querySelector('time[aria-current="date"]')?.getAttribute('datetime')).toBe('2026-12-16')
    fireEvent.click(screen.getByRole('button', { name: '다음 주' }))
    expect(days()[17]).toBe('2027-01-04')
    expect(document.querySelector('time[aria-current="date"]')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '오늘' }))
    expect(days()[0]).toBe('2026-12-11')
    fireEvent.click(screen.getByRole('button', { name: '이전 주' }))
    expect(days()[0]).toBe('2026-12-04')
  })

  it('시작일부터 마감일까지 표시하며 마감일만 있으면 하루로 표시한다', () => {
    const props = properties()
    render(<TimelineView {...props} />)
    const bar = screen.getByRole('button', { name: /시안 제작.*12월 14일.*12월 16일/ })
    fireEvent.click(bar)
    expect(props.onOpen).toHaveBeenCalledWith(design)
    const due = screen.getByRole('button', { name: /검토 요청.*12월 23일/ })
    fireEvent.click(due)
    expect(props.onOpen).toHaveBeenLastCalledWith(review)
  })

  it('기간 밖 작업은 날짜로 이동한 뒤 상세 화면을 열 수 있다', () => {
    const props = properties([{ ...design, start: '2027-02-14', due: '2027-02-16' }])
    render(<TimelineView {...props} />)
    fireEvent.click(screen.getByRole('button', { name: /시안 제작 일정으로 이동/ }))
    expect(props.onOpen).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: /시안 제작.*2월 14일.*2월 16일/ }))
    expect(props.onOpen).toHaveBeenCalledWith(props.tasks[0])
  })

  it('일정이 없는 작업도 제목으로 열 수 있고 읽기 전용에서는 추가 버튼이 없다', () => {
    const props = properties([{ ...design, start: '', due: '' }])
    render(<TimelineView {...props} canEdit={false} />)
    expect(screen.getByText('일정 미정')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '작업 추가' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /시안 제작/ }))
    expect(props.onOpen).toHaveBeenCalledWith(props.tasks[0])
  })
})
