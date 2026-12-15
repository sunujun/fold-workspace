// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { EditorView } from '@codemirror/view'
import * as Y from 'yjs'
import NotesView from '@/components/NotesView'
import type { Project } from '@/lib/model'

const project: Project = {
  id: 'orbit',
  name: 'Orbit',
  prefix: 'ORB',
  color: 'blue',
  roles: { u1: 'owner', u2: 'viewer' },
}

class Stream extends EventTarget {
  static current: Stream
  onmessage: ((event: MessageEvent) => void) | null = null
  onerror: (() => void) | null = null
  closed = false
  constructor(readonly url: string) {
    super()
    Stream.current = this
  }
  close() {
    this.closed = true
  }
  receive(doc: Y.Doc) {
    const update = Buffer.from(Y.encodeStateAsUpdate(doc)).toString('base64')
    act(() => this.onmessage?.(new MessageEvent('message', { data: JSON.stringify({ update }) })))
  }
}

function remote(markdown = '기획안') {
  const doc = new Y.Doc()
  doc.getText('content').insert(0, markdown)
  Stream.current.receive(doc)
  return doc
}

function editor() {
  return EditorView.findFromDOM(screen.getByRole('textbox', { name: '프로젝트 노트 편집' }))!
}

const save = vi.fn<typeof fetch>()

beforeEach(() => {
  vi.stubGlobal('EventSource', Stream)
  vi.stubGlobal('fetch', save)
  save.mockReset().mockImplementation(async () => Response.json({ ok: true }))
  // jsdom has no layout engine. CodeMirror measures caret geometry after a paint.
  if (!Range.prototype.getClientRects)
    Object.defineProperty(Range.prototype, 'getClientRects', { value: () => [] })
  if (!Range.prototype.getBoundingClientRect)
    Object.defineProperty(Range.prototype, 'getBoundingClientRect', { value: () => new DOMRect() })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  sessionStorage.clear()
})

describe('프로젝트 노트', () => {
  it('읽기 권한이면 원격 변경을 마크다운으로만 보여주고 편집 요청을 보내지 않는다', () => {
    render(<NotesView project={project} actor="u2" canEdit={false} />)
    const doc = remote('# 팀 기록\n\n- [x] 확정')
    expect(screen.getByRole('heading', { name: '팀 기록' })).toBeTruthy()
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(true)
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.queryByRole('button', { name: '굵게' })).toBeNull()
    doc.getText('content').insert(2, '새 ')
    Stream.current.receive(doc)
    expect(screen.getByRole('heading', { name: '새 팀 기록' })).toBeTruthy()
    expect(save).not.toHaveBeenCalled()
  })

  it('원격 삽입 이후에도 선택한 글자를 유지하고 굵게 표시한 내용을 전송한다', async () => {
    render(<NotesView project={project} actor="u1" canEdit />)
    const doc = remote()
    const view = editor()
    act(() => view.dispatch({ selection: { anchor: 0, head: 3 } }))
    doc.getText('content').insert(0, '새 ')
    Stream.current.receive(doc)
    expect(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to)).toBe('기획안')
    fireEvent.click(screen.getByRole('button', { name: '굵게' }))
    expect(view.state.doc.toString()).toBe('새 **기획안**')
    expect(screen.getByText('기획안', { selector: 'strong' })).toBeTruthy()
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
    const [endpoint, request] = save.mock.calls[0]
    expect(endpoint).toBe('/api/notes')
    const payload = JSON.parse(String(request?.body))
    expect(payload).toMatchObject({ actor: 'u1', project: 'orbit' })
    Y.applyUpdate(doc, Buffer.from(payload.update, 'base64'))
    expect(doc.getText('content').toString()).toBe('새 **기획안**')
  })

  it('저장 오류가 발생하면 작성 내용을 잃지 않고 다시 저장한다', async () => {
    save.mockRejectedValueOnce(new Error('네트워크 오류'))
    render(<NotesView project={project} actor="u1" canEdit />)
    const doc = remote()
    act(() => editor().dispatch({ changes: { from: 3, insert: ' 초안' } }))
    fireEvent.click(await screen.findByRole('button', { name: '다시 시도' }))
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2))
    const payload = JSON.parse(String(save.mock.calls[1][1]?.body))
    Y.applyUpdate(doc, Buffer.from(payload.update, 'base64'))
    expect(doc.getText('content').toString()).toBe('기획안 초안')
    expect(editor().state.doc.toString()).toBe('기획안 초안')
  })

  it('연결이 끊긴 뒤 새 스냅샷을 받아도 편집 중인 글과 합쳐진다', () => {
    render(<NotesView project={project} actor="u1" canEdit />)
    const doc = remote()
    const stream = Stream.current
    act(() => stream.onerror?.())
    act(() => editor().dispatch({ changes: { from: 3, insert: ' 수정' } }))
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }))
    expect(stream.closed).toBe(true)
    doc.getText('content').insert(0, '팀 ')
    Stream.current.receive(doc)
    expect(editor().state.doc.toString()).toBe('팀 기획안 수정')
  })

  it('프로젝트 전환 시 이전 문서와 연결을 닫고 새 노트만 보여준다', () => {
    const { rerender } = render(<NotesView project={project} actor="u1" canEdit />)
    remote('# 이전 회의')
    const first = Stream.current
    rerender(<NotesView project={{ ...project, id: 'app' }} actor="u1" canEdit />)
    expect(first.closed).toBe(true)
    expect(Stream.current.url).toContain('project=app')
    expect(screen.queryByText('이전 회의')).toBeNull()
    remote('# 새 회의')
    expect(editor().state.doc.toString()).toBe('# 새 회의')
  })

  it('첫 요청 중에 쓴 내용도 다음 요청으로 보내고, 전송한 변경만 지운다', async () => {
    let accept!: (result: Response) => void
    save.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          accept = resolve
        }),
    )
    render(<NotesView project={project} actor="u1" canEdit />)
    const doc = remote()
    act(() => editor().dispatch({ changes: { from: 3, insert: ' 검토' } }))
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
    act(() => editor().dispatch({ changes: { from: 6, insert: ' 완료' } }))
    expect(sessionStorage.length).toBe(1)
    await act(async () => accept(Response.json({ ok: true })))
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2))
    for (const [, request] of save.mock.calls) {
      Y.applyUpdate(doc, Buffer.from(JSON.parse(String(request?.body)).update, 'base64'))
    }
    expect(doc.getText('content').toString()).toBe('기획안 검토 완료')
    expect(sessionStorage.length).toBe(0)
  })

  it('저장에 실패하고 노트를 닫아도 같은 멤버가 다시 열면 작성한 내용이 복원된다', async () => {
    save.mockRejectedValue(new Error('오프라인'))
    const { unmount } = render(<NotesView project={project} actor="u1" canEdit />)
    const doc = remote()
    act(() => editor().dispatch({ changes: { from: 3, insert: ' 초안' } }))
    await screen.findByRole('button', { name: '다시 시도' })
    unmount()
    expect(sessionStorage.length).toBe(1)
    const other = render(<NotesView project={project} actor="u3" canEdit />)
    Stream.current.receive(doc)
    expect(editor().state.doc.toString()).toBe('기획안')
    other.unmount()
    render(<NotesView project={project} actor="u1" canEdit />)
    Stream.current.receive(doc)
    expect(editor().state.doc.toString()).toBe('기획안 초안')
  })

  it('선택 영역에서 굵게를 두 번 누르면 원래 텍스트로 돌아간다', () => {
    render(<NotesView project={project} actor="u1" canEdit />)
    remote()
    act(() => editor().dispatch({ selection: { anchor: 0, head: 3 } }))
    const bold = screen.getByRole('button', { name: '굵게' })
    fireEvent.click(bold)
    fireEvent.click(bold)
    expect(editor().state.doc.toString()).toBe('기획안')
  })

  it('노트의 최대 길이를 초과한 편집은 적용되지 않는다', () => {
    render(<NotesView project={project} actor="u1" canEdit />)
    remote()
    act(() => editor().dispatch({ changes: { from: 3, insert: '가'.repeat(50_000) } }))
    expect(editor().state.doc.toString()).toBe('기획안')
    expect(screen.getByRole('alert').textContent).toContain('50,000')
  })

  it('전송 중에 탭을 닫아도 이어서 저장한 작업이 임시 저장소에 남지 않는다', async () => {
    let accept!: (result: Response) => void
    save.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          accept = resolve
        }),
    )
    const { unmount } = render(<NotesView project={project} actor="u1" canEdit />)
    const doc = remote()
    act(() => editor().dispatch({ changes: { from: 3, insert: ' 검토' } }))
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
    act(() => editor().dispatch({ changes: { from: 6, insert: ' 완료' } }))
    unmount()
    await act(async () => accept(Response.json({ ok: true })))
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2))
    for (const [, request] of save.mock.calls) {
      Y.applyUpdate(doc, Buffer.from(JSON.parse(String(request?.body)).update, 'base64'))
    }
    expect(doc.getText('content').toString()).toBe('기획안 검토 완료')
    expect(sessionStorage.length).toBe(0)
  })
})

describe('공동 편집 체험', () => {
  it('방의 이름을 구독과 저장 요청에 함께 보내고 재연결에도 유지한다', async () => {
    const room = '회의 & 팀/1'
    render(<NotesView project={project} actor="u1" canEdit room={room} />)
    const query = (url: string) => new URL(url, 'http://localhost').searchParams
    expect(Object.fromEntries(query(Stream.current.url))).toEqual({ actor: 'u1', project: 'orbit', room })
    const doc = remote()
    act(() => Stream.current.onerror?.())
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }))
    expect(query(Stream.current.url).get('room')).toBe(room)
    Stream.current.receive(doc)
    act(() => editor().dispatch({ changes: { from: 3, insert: ' 보완' } }))
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
    const [url, request] = save.mock.calls[0]
    expect(query(String(url)).get('room')).toBe(room)
    expect(request?.method).toBe('POST')
    const payload = JSON.parse(String(request?.body))
    expect(payload).toMatchObject({ actor: 'u1', project: 'orbit' })
    Y.applyUpdate(doc, Buffer.from(payload.update, 'base64'))
    expect(doc.getText('content').toString()).toBe('기획안 보완')
  })

  it('동일 멤버가 다른 방과 기본 노트를 열어도 전송 전 초안은 원래 방에서만 복원한다', () => {
    save.mockRejectedValue(new Error('오프라인'))
    const note = (room?: string) => <NotesView project={project} actor="u1" canEdit room={room} />
    const { rerender } = render(note('first'))
    const doc = remote()
    const first = Stream.current
    act(() => editor().dispatch({ changes: { from: 3, insert: ' 1안' } }))
    rerender(note('second'))
    expect(first.closed).toBe(true)
    Stream.current.receive(doc)
    expect(editor().state.doc.toString()).toBe('기획안')
    act(() => editor().dispatch({ changes: { from: 3, insert: ' 2안' } }))
    expect(sessionStorage.length).toBe(2)
    rerender(note())
    Stream.current.receive(doc)
    expect(editor().state.doc.toString()).toBe('기획안')
    rerender(note('first'))
    Stream.current.receive(doc)
    expect(editor().state.doc.toString()).toBe('기획안 1안')
    rerender(note('second'))
    Stream.current.receive(doc)
    expect(editor().state.doc.toString()).toBe('기획안 2안')
  })

  it('작은 패널 두 개에서 본문과 저장 상태를 표시하며 원격 편집이 포커스를 빼앗지 않는다', async () => {
    const first = render(<NotesView project={project} actor="u1" canEdit room="shared" compact />)
    const leftStream = Stream.current
    const doc = remote()
    const left = editor()
    const second = render(<NotesView project={project} actor="u3" canEdit room="shared" compact />)
    const rightStream = Stream.current
    rightStream.receive(doc)
    const right = EditorView.findFromDOM(within(second.container).getByRole('textbox'))!
    expect(screen.getAllByRole('textbox')).toHaveLength(2)
    expect(screen.getAllByRole('status').map((status) => status.textContent)).toEqual(['저장됨', '저장됨'])
    expect(screen.queryByRole('article')).toBeNull()
    expect(screen.queryByRole('button', { name: '분할 보기' })).toBeNull()
    expect(screen.queryByRole('button', { name: '미리보기' })).toBeNull()
    for (const name of ['제목', '굵게', '목록', '체크리스트']) {
      expect(screen.getAllByRole('button', { name })).toHaveLength(2)
    }
    fireEvent.click(within(first.container).getByRole('button', { name: '제목' }))
    expect(document.activeElement).toBe(left.contentDOM)
    expect(right.state.doc.toString()).toBe('기획안')
    act(() => right.focus())
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
    const fromLeft = JSON.parse(String(save.mock.calls[0][1]?.body))
    expect(fromLeft.actor).toBe('u1')
    Y.applyUpdate(doc, Buffer.from(fromLeft.update, 'base64'))
    rightStream.receive(doc)
    expect(right.state.doc.toString()).toBe('## 기획안')
    expect(document.activeElement).toBe(right.contentDOM)
    act(() => right.dispatch({ changes: { from: 6, insert: ' 초안' } }))
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2))
    const fromRight = JSON.parse(String(save.mock.calls[1][1]?.body))
    expect(fromRight.actor).toBe('u3')
    Y.applyUpdate(doc, Buffer.from(fromRight.update, 'base64'))
    leftStream.receive(doc)
    expect(left.state.doc.toString()).toBe('## 기획안 초안')
    expect(document.activeElement).toBe(right.contentDOM)
  })
})

describe('연속 입력과 저장', () => {
  it('먼저 보낸 요청이 대기 중이어도 페이지를 떠날 때 마지막 입력까지 함께 전송한다', async () => {
    let finish!: (response: Response) => void
    save.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          finish = resolve
        }),
    )
    render(<NotesView actor="u1" project={project} canEdit room="shared" compact />)
    const doc = remote()
    const view = editor()
    act(() => view.dispatch({ changes: { from: 3, insert: ' 검토' } }))
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
    act(() => view.dispatch({ changes: { from: 6, insert: ' 완료' } }))
    act(() => {
      window.dispatchEvent(new Event('pagehide'))
    })
    // Browsers can discard this page without running any more response callbacks.
    const lastRequest = save.mock.calls.at(-1)!
    expect(lastRequest[0]).toBe('/api/notes?room=shared')
    expect(lastRequest[1]?.keepalive).toBe(true)
    const data = JSON.parse(String(lastRequest[1]?.body))
    Y.applyUpdate(doc, Buffer.from(data.update, 'base64'))
    expect(doc.getText('content').toString()).toBe('기획안 검토 완료')
    await act(async () => finish(Response.json({ error: '이전 요청 오류' }, { status: 503 })))
    expect(screen.getByRole('status').textContent).toBe('저장됨')
    expect(sessionStorage.length).toBe(0)
  })

  it('유효성 검사 응답이 오기 전에 내용을 고쳤다면 수정본을 자동으로 다시 저장한다', async () => {
    let finish!: (response: Response) => void
    save.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          finish = resolve
        }),
    )
    render(<NotesView actor="u1" project={project} canEdit />)
    const doc = remote()
    const view = editor()
    act(() => view.dispatch({ changes: { from: 3, insert: ' 너무 긴 초안' } }))
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
    act(() => view.dispatch({ changes: { from: 3, to: view.state.doc.length, insert: ' 수정본' } }))
    await act(async () => finish(Response.json({ error: '입력 한도를 초과했습니다.' }, { status: 400 })))
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2))
    const data = JSON.parse(String(save.mock.calls[1][1]?.body))
    Y.applyUpdate(doc, Buffer.from(data.update, 'base64'))
    expect(doc.getText('content').toString()).toBe('기획안 수정본')
    expect(sessionStorage.length).toBe(0)
    expect(screen.getByRole('status').textContent).toBe('저장됨')
  })

  it('편집 전용 패널은 연속 입력 시 초안 쓰기를 묶고 미리보기 문자열을 만들지 않는다', async () => {
    render(<NotesView actor="u1" project={project} canEdit compact />)
    const doc = remote()
    const view = editor()
    const store = vi.spyOn(Storage.prototype, 'setItem')
    const serialize = vi.spyOn(Y.Text.prototype as { toString: () => string }, 'toString')
    try {
      act(() => {
        for (let index = 0; index < 64; index++)
          view.dispatch({ changes: { from: view.state.doc.length, insert: '가' } })
      })
      await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
      const data = JSON.parse(String(save.mock.calls[0][1]?.body))
      Y.applyUpdate(doc, Buffer.from(data.update, 'base64'))
      expect(store.mock.calls.length).toBeLessThanOrEqual(2)
      expect(serialize).not.toHaveBeenCalled()
      expect(doc.getText('content').toString()).toBe('기획안' + '가'.repeat(64))
    } finally {
      store.mockRestore()
      serialize.mockRestore()
    }
  })
})

describe('노트 연결의 보드 이벤트', () => {
  const getClient = (stream: Stream) => new URL(stream.url, 'http://localhost').searchParams.get('client')
  const board = () =>
    new MessageEvent('board', { data: JSON.stringify({ revision: 9, online: ['u1', 'u3'] }) })

  it('구독에만 클라이언트 ID를 붙이고 저장 주소와 본문, 초안 키는 그대로 사용한다', async () => {
    const listener = vi.fn()
    render(<NotesView project={project} actor="u1" room="shared" canEdit onBoardEvent={listener} />)
    expect(getClient(Stream.current)).toMatch(/^[0-9a-f-]{36}$/)
    remote()
    expect(listener).not.toHaveBeenCalled()
    act(() => editor().dispatch({ changes: { from: 3, insert: ' 수정' } }))
    expect(sessionStorage.key(0)).toBe('fold:notes:actor=u1&project=orbit&room=shared')
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
    const [url, request] = save.mock.calls[0]
    expect(url).toBe('/api/notes?room=shared')
    expect(JSON.parse(String(request?.body))).not.toHaveProperty('client')
  })

  it('이벤트 원본을 전달하고 이전 연결의 메시지를 차단하며 재연결하면 구독 ID를 유지한다', () => {
    const listener = vi.fn()
    const { unmount } = render(
      <NotesView project={project} actor="u2" canEdit={false} onBoardEvent={listener} />,
    )
    const first = Stream.current
    const event = board()
    first.dispatchEvent(event)
    expect(listener.mock.calls[0]?.[0]).toBe(event)
    act(() => first.onerror?.())
    expect(listener).toHaveBeenLastCalledWith(null)
    first.dispatchEvent(board())
    expect(listener).toHaveBeenCalledTimes(2)
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }))
    const current = Stream.current
    expect(getClient(current)).toBe(getClient(first))
    first.dispatchEvent(board())
    remote('# 현재 노트')
    expect(listener).toHaveBeenCalledTimes(2)
    const next = board()
    current.dispatchEvent(next)
    expect(listener.mock.calls[2]?.[0]).toBe(next)
    unmount()
    current.dispatchEvent(board())
    expect(listener).toHaveBeenCalledTimes(4)
    expect(listener).toHaveBeenLastCalledWith(null)
  })

  it('부모가 콜백만 갱신하면 편집기를 다시 연결하지 않고 최신 콜백에 전달한다', () => {
    const initial = vi.fn()
    const latest = vi.fn()
    const { rerender } = render(<NotesView project={project} actor="u1" canEdit onBoardEvent={initial} />)
    const original = Stream.current
    remote()
    const view = editor()
    rerender(<NotesView project={project} actor="u1" canEdit onBoardEvent={latest} />)
    expect(Stream.current).toBe(original)
    expect(editor()).toBe(view)
    const event = board()
    original.dispatchEvent(event)
    expect(initial).not.toHaveBeenCalled()
    expect(latest.mock.calls[0]?.[0]).toBe(event)
  })
})
