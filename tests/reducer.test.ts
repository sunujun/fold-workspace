import { describe, expect, it } from 'vitest'
import type { Action, Board, TaskFields } from '../src/lib/model'
import { applyAction } from '../src/lib/reducer'

const now = '2026-12-16T02:30:00.000Z'
const fields: TaskFields = {
  title: '시작 화면',
  description: '',
  status: 'todo',
  priority: 'medium',
  label: '디자인',
  assignee: 'editor',
  start: '',
  due: '',
  cover: '',
  checks: [],
}
function board(): Board {
  return {
    revision: 7,
    members: ['owner', 'editor', 'viewer'].map((id) => ({ id, name: id, avatar: '', job: '' })),
    projects: [
      {
        id: 'orbit',
        name: '오빗',
        prefix: 'ORB',
        color: '#4466cc',
        roles: { owner: 'owner', editor: 'editor', viewer: 'viewer' },
      },
    ],
    tasks: ['18', '2', '7', '8'].map((id, i) => ({
      ...fields,
      id,
      projectId: 'orbit',
      code: 'ORB-' + id,
      version: 2,
      comments: [],
      status: i % 2 ? 'todo' : 'doing',
    })),
    activity: [],
  }
}

const create: Action = { type: 'create', id: 'new', projectId: 'orbit', fields }
const update: Action = { type: 'update', id: '2', version: 2, fields: { title: '로그인 화면' } }
const move: Action = { type: 'move', id: '8', version: 2, status: 'doing', beforeId: '7' }
const comment: Action = { type: 'comment', id: '2', text: '  확인했어요!  ' }
const remove: Action = { type: 'remove', id: '2', version: 2 }
const project: Action = { type: 'project', id: 'lab', name: '연구', color: '#84d4c5', prefix: 'LAB' }
const rename: Action = { type: 'rename', projectId: 'orbit', name: '리뉴얼', color: '#aaccdd' }
const role: Action = { type: 'role', projectId: 'orbit', memberId: 'viewer', role: 'editor' }

describe('applyAction', () => {
  it('creates at the head of a status with a fresh project code, revision and activity', () => {
    const original = board()
    const result = applyAction(original, 'editor', create, now)
    expect(result.tasks.filter((t) => t.status === 'todo').map((t) => t.id)).toEqual(['new', '2', '8'])
    expect(result.tasks.find((t) => t.id === 'new')).toEqual({
      ...fields,
      id: 'new',
      projectId: 'orbit',
      code: 'ORB-19',
      comments: [],
      version: 1,
    })
    expect(result.revision).toBe(8)
    expect(result.activity).toEqual([
      expect.objectContaining({
        actor: 'editor',
        projectId: 'orbit',
        taskId: 'new',
        at: now,
        text: expect.stringContaining(fields.title),
      }),
    ])
    expect(applyAction(original, 'editor', create, now)).toEqual(result)
    expect(original).toEqual(board())
  })

  it('patches only the chosen fields and preserves task order', () => {
    const original = board()
    const result = applyAction(original, 'editor', update, now)
    expect(result.tasks).toEqual(
      original.tasks.map((t) => (t.id === '2' ? { ...t, title: '로그인 화면', version: 3 } : t)),
    )
    expect(original).toEqual(board())
  })

  it('moves before the requested task or to the end of the destination status', () => {
    const first = applyAction(board(), 'editor', move, now)
    expect(first.tasks.filter((t) => t.status === 'doing').map((t) => t.id)).toEqual(['18', '8', '7'])
    const last = applyAction(first, 'editor', { ...move, version: 3, beforeId: null }, now)
    expect(last.tasks.filter((t) => t.status === 'doing').map((t) => t.id)).toEqual(['18', '7', '8'])
    expect(last.tasks.find((t) => t.id === '8')?.version).toBe(4)
    expect(last.activity).toHaveLength(2)
  })

  it('appends comments without clobbering a simultaneous field edit', () => {
    const first = applyAction(board(), 'owner', comment, now)
    const second = applyAction(first, 'editor', comment, now)
    const edited = applyAction(second, 'owner', update, now)
    const editedTask = edited.tasks.find((t) => t.id === '2')!
    expect(editedTask.title).toBe('로그인 화면')
    expect(editedTask.comments).toMatchObject([
      { author: 'owner', text: '확인했어요!', at: now },
      { author: 'editor', text: '확인했어요!', at: now },
    ])
    expect(editedTask.comments[0].id).not.toBe(editedTask.comments[1].id)
    expect(first.tasks[1].comments).toHaveLength(1)
    expect(edited.activity.map((a) => a.actor)).toEqual(['owner', 'editor', 'owner'])
    expect(new Set(edited.activity.map((a) => a.id)).size).toBe(3)
  })

  it('removes only the selected task and keeps its title in the activity feed', () => {
    const next = applyAction(board(), 'owner', remove, now)
    expect(next.tasks.map((t) => t.id)).toEqual(['18', '7', '8'])
    expect(next.activity[0].text).toContain('시작 화면')
  })

  it('assigns a single owner and makes the other members editors in a new project', () => {
    const next = applyAction(board(), 'viewer', project, now)
    expect(next.projects.find((p) => p.id === 'lab')).toMatchObject({
      name: '연구',
      prefix: 'LAB',
      roles: { owner: 'editor', editor: 'editor', viewer: 'owner' },
    })
    const created = applyAction(next, 'viewer', { ...create, projectId: 'lab' }, now)
    expect(created.tasks.find((t) => t.id === 'new')?.code).toBe('LAB-1')
  })

  it('lets the owner change project settings and grant access to a member', () => {
    const original = board()
    const renamed = applyAction(original, 'owner', rename, now)
    const next = applyAction(renamed, 'owner', role, now)
    expect(next.projects[0]).toMatchObject({ name: '리뉴얼', color: '#aaccdd', roles: { viewer: 'editor' } })
    expect(applyAction(next, 'viewer', update, now).tasks[1].title).toBe('로그인 화면')
    expect(original).toEqual(board())
  })

  it.each([create, update, move, comment, remove, rename, role])('denies $type to viewers', (action) => {
    expect(() => applyAction(board(), 'viewer', action, now)).toThrow(
      expect.objectContaining({ status: 403 }),
    )
  })

  it.each([rename, role])('reserves $type for owners', (action) => {
    expect(() => applyAction(board(), 'editor', action, now)).toThrow(
      expect.objectContaining({ status: 403 }),
    )
  })

  it('denies an unknown actor and prevents an owner from downgrading themselves', () => {
    expect(() => applyAction(board(), 'ghost', project, now)).toThrow(
      expect.objectContaining({ status: 403 }),
    )
    expect(() => applyAction(board(), 'owner', { ...role, memberId: 'owner' }, now)).toThrow()
  })

  it.each([move, update, remove])('rejects stale $type writes without changing the board', (action) => {
    const original = board()
    expect(() => applyAction(original, 'editor', { ...action, version: 1 }, now)).toThrow(
      expect.objectContaining({ status: 409, message: expect.stringMatching(/[가-힣]/) }),
    )
    expect(original).toEqual(board())
  })

  it.each([
    { ...create, id: '2' },
    { ...project, id: 'orbit' },
    { ...project, prefix: 'ORB' },
    { ...move, beforeId: '2' },
    { ...move, beforeId: 'absent' },
    { ...update, id: 'absent' },
  ])('rejects conflicting $type identifiers or drop targets', (action) => {
    expect(() => applyAction(board(), 'owner', action, now)).toThrow(expect.objectContaining({ status: 409 }))
  })

  it.each([
    null,
    {},
    { type: 'unknown' },
    { ...create, fields: { title: '불완전' } },
    { ...update, version: undefined },
    { ...update, fields: {} },
    { ...update, fields: { title: '   ' } },
    { ...update, fields: { projectId: 'lab' } },
    { ...update, fields: { version: 99 } },
    { ...update, fields: { comments: [] } },
    { ...update, fields: { assignee: 'ghost' } },
    { ...update, fields: { due: '2026-02-29' } },
    { ...update, fields: { start: '2026-12-02', due: '2026-12-01' } },
    { ...update, fields: { status: 'invalid' } },
    { ...update, fields: { priority: 'invalid' } },
    { ...update, fields: { checks: [{ id: 'x', text: '항목', done: 1 }] } },
    {
      ...update,
      fields: {
        checks: [
          { id: 'x', text: '항목', done: true },
          { id: 'x', text: '중복', done: false },
        ],
      },
    },
    { ...move, status: 'invalid' },
    { ...comment, text: '  ' },
    { ...project, name: '' },
    { ...role, role: 'owner' },
    { ...role, memberId: 'ghost' },
    { ...rename, color: 'bad' },
  ])('rejects malformed action %# without persisting arbitrary fields', (action) => {
    expect(() => applyAction(board(), 'owner', action as Action, now)).toThrow(
      expect.objectContaining({ status: 400 }),
    )
  })
})
