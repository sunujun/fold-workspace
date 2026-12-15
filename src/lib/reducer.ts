import { statuses, type Action, type Board, type Project, type Task, type TaskFields } from './model'

export class BoardError extends Error {
  constructor(
    readonly status: 400 | 403 | 409,
    message: string,
  ) {
    super(message)
  }
}

function valid(condition: unknown, message = '요청 내용을 확인해 주세요.'): asserts condition {
  if (!condition) throw new BoardError(400, message)
}

function validId(id: string) {
  valid(typeof id === 'string' && /^[\w-]{1,100}$/.test(id), '올바른 ID가 필요합니다.')
}

function required(value: string, max: number, label: string) {
  valid(
    typeof value === 'string' && value.trim() && value.trim().length <= max,
    `${label}에 1~${max.toLocaleString('ko-KR')}자를 입력해 주세요.`,
  )
  return value.trim()
}

function projectInfo(action: Extract<Action, { type: 'project' | 'rename' }>) {
  const name = required(action.name, 80, '프로젝트 이름')
  valid(
    typeof action.color === 'string' && /^#[\da-f]{6}$/i.test(action.color),
    '프로젝트 색상을 확인해 주세요.',
  )
  return { name, color: action.color }
}

function editableProject(board: Board, actor: string, id: string, ownerOnly = false) {
  validId(id)
  const project = board.projects.find((p) => p.id === id)
  if (!project) throw new BoardError(409, '프로젝트를 찾을 수 없습니다. 새로고침해 주세요.')
  const role = project.roles[actor]
  if (role !== 'owner' && (ownerOnly || role !== 'editor')) {
    throw new BoardError(
      403,
      ownerOnly ? '소유자만 프로젝트 설정을 변경할 수 있어요.' : '이 프로젝트의 편집 권한이 없습니다.',
    )
  }
  return project
}

function validDate(date: string) {
  return (
    date === '' ||
    (typeof date === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(date) &&
      Number.isFinite(Date.parse(date)) &&
      new Date(date).toISOString().slice(0, 10) === date)
  )
}

const allowedFields: (keyof TaskFields)[] = [
  'title',
  'description',
  'status',
  'priority',
  'label',
  'assignee',
  'start',
  'due',
  'cover',
  'checks',
]

function taskFields(board: Board, patch: Partial<TaskFields>, previous?: Task): TaskFields {
  valid(patch && typeof patch === 'object' && !Array.isArray(patch))
  const keys = Object.keys(patch)
  valid(keys.length && keys.every((key) => allowedFields.includes(key as keyof TaskFields)))
  const fields = { ...previous, ...patch }
  const title = required(fields.title ?? '', 200, '업무 제목')
  const { description, status, priority, label, assignee, start, due, cover, checks } = fields
  valid(
    typeof description === 'string' && description.length <= 20000,
    '설명은 20,000자까지 작성할 수 있어요.',
  )
  valid(status && statuses.includes(status), '진행 상태를 확인해 주세요.')
  valid(
    priority && ['urgent', 'high', 'medium', 'low', 'none'].includes(priority),
    '우선순위를 확인해 주세요.',
  )
  valid(typeof label === 'string' && label.length <= 80, '라벨은 80자까지 입력해 주세요.')
  valid(
    assignee !== undefined && (assignee === '' || board.members.some((m) => m.id === assignee)),
    '담당자를 확인해 주세요.',
  )
  valid(
    start !== undefined && due !== undefined && validDate(start) && validDate(due),
    '날짜를 확인해 주세요.',
  )
  valid(!start || !due || start <= due, '마감일은 시작일보다 빠를 수 없어요.')
  valid(
    typeof cover === 'string' && (!cover || /^\/covers\/[\w-]+\.svg$/.test(cover)),
    '커버 이미지를 확인해 주세요.',
  )
  valid(Array.isArray(checks), '체크리스트를 확인해 주세요.')
  const ids = new Set<string>()
  const items = checks.map((item) => {
    valid(item && typeof item === 'object' && typeof item.done === 'boolean')
    validId(item.id)
    valid(!ids.has(item.id), '체크리스트 항목이 중복되었습니다.')
    ids.add(item.id)
    return { id: item.id, text: required(item.text, 500, '체크리스트 항목'), done: item.done }
  })
  return { title, description, status, priority, label, assignee, start, due, cover, checks: items }
}

function nextCode(tasks: Task[], project: Project) {
  const max = tasks.reduce(
    (highest, t) =>
      t.projectId === project.id ? Math.max(highest, Number(t.code.split('-').at(-1))) : highest,
    0,
  )
  return `${project.prefix}-${max + 1}`
}

const statusNames = { todo: '할 일', doing: '진행 중', review: '검토 중', done: '완료' }

// The client can replay the same operation optimistically. IDs depend only on the board revision.
export function applyAction(board: Board, actor: string, action: Action, now: string): Board {
  valid(typeof actor === 'string' && actor && action && typeof action === 'object')
  if (!board.members.some((m) => m.id === actor))
    throw new BoardError(403, '워크스페이스 멤버를 확인해 주세요.')
  const revision = board.revision + 1
  const projects = [...board.projects]
  const tasks = [...board.tasks]
  function record(projectId: string, taskId: string, text: string): Board {
    const event = { id: `activity-${revision}`, actor, projectId, taskId, text, at: now }
    return { ...board, revision, projects, tasks, activity: [event, ...board.activity] }
  }

  switch (action.type) {
    case 'project': {
      validId(action.id)
      const info = projectInfo(action)
      valid(
        typeof action.prefix === 'string' && /^[a-z0-9]{1,12}$/i.test(action.prefix),
        '프로젝트 코드는 영문이나 숫자 1~12자로 입력해 주세요.',
      )
      const prefix = action.prefix.toUpperCase()
      if (projects.some((p) => p.id === action.id || p.prefix === prefix))
        throw new BoardError(409, '이미 사용 중인 프로젝트 코드입니다. 다른 코드를 입력해 주세요.')
      const roles = Object.fromEntries(
        board.members.map((m) => [m.id, m.id === actor ? 'owner' : 'editor'] as const),
      )
      projects.push({ id: action.id, prefix, roles, ...info })
      return record(action.id, '', `‘${info.name}’ 프로젝트를 만들었습니다.`)
    }
    case 'rename':
    case 'role': {
      const project = editableProject(board, actor, action.projectId, true)
      const index = projects.indexOf(project)
      if (action.type === 'rename') {
        const info = projectInfo(action)
        projects[index] = { ...project, ...info }
        return record(project.id, '', `‘${info.name}’ 프로젝트 설정을 변경했습니다.`)
      }
      const member = board.members.find((m) => m.id === action.memberId)
      valid(member && ['viewer', 'editor'].includes(action.role), '멤버와 권한을 확인해 주세요.')
      valid(project.roles[member.id] !== 'owner', '프로젝트 소유자의 권한은 변경할 수 없어요.')
      projects[index] = { ...project, roles: { ...project.roles, [member.id]: action.role } }
      return record(
        project.id,
        '',
        `${member.name}님의 권한을 ${action.role === 'viewer' ? '읽기 전용으로' : '편집자로'} 변경했습니다.`,
      )
    }
    case 'create': {
      const project = editableProject(board, actor, action.projectId)
      validId(action.id)
      if (tasks.some((t) => t.id === action.id)) throw new BoardError(409, '이미 등록된 업무입니다.')
      const task: Task = {
        id: action.id,
        projectId: project.id,
        code: nextCode(tasks, project),
        ...taskFields(board, action.fields),
        version: 1,
        comments: [],
      }
      const index = tasks.findIndex((t) => t.projectId === project.id && t.status === task.status)
      tasks.splice(index === -1 ? tasks.length : index, 0, task)
      return record(project.id, task.id, `‘${task.title}’ 업무를 추가했습니다.`)
    }
    case 'update':
    case 'move':
    case 'remove':
    case 'comment':
      break
    default:
      throw new BoardError(400, '지원하지 않는 작업입니다.')
  }

  validId(action.id)
  const index = tasks.findIndex((t) => t.id === action.id)
  const task = tasks[index]
  if (!task) throw new BoardError(409, '이미 삭제된 업무입니다. 보드를 새로고침해 주세요.')
  const { projectId, id, title } = task
  editableProject(board, actor, projectId)
  if (action.type === 'comment') {
    // Comment appends are independent of versioned field edits and never replace earlier comments.
    const text = required(action.text, 4000, '댓글')
    const comment = { id: `comment-${revision}`, author: actor, text, at: now }
    tasks[index] = { ...task, comments: [...task.comments, comment] }
    return record(projectId, id, `‘${title}’에 댓글을 남겼습니다.`)
  }

  valid(Number.isSafeInteger(action.version) && action.version >= 0, '업무 버전이 필요합니다.')
  if (action.version !== task.version) {
    throw new BoardError(
      409,
      '다른 멤버가 먼저 업무를 변경했습니다. 최신 내용을 확인한 뒤 다시 시도해 주세요.',
    )
  }
  const version = task.version + 1
  switch (action.type) {
    case 'remove':
      tasks.splice(index, 1)
      return record(projectId, id, `‘${title}’ 업무를 삭제했습니다.`)
    case 'update': {
      const fields = taskFields(board, action.fields, task)
      tasks[index] = { ...task, ...fields, version }
      return record(projectId, id, `‘${fields.title}’ 업무를 수정했습니다.`)
    }
    case 'move': {
      const { status, beforeId } = action
      valid(statuses.includes(status), '진행 상태를 확인해 주세요.')
      if (beforeId !== null) validId(beforeId)
      tasks.splice(index, 1)
      const inColumn = (t: Task) => t.projectId === projectId && t.status === status
      let position = tasks.length
      if (beforeId !== null) {
        position = tasks.findIndex((t) => t.id === beforeId && inColumn(t))
        if (position < 0) throw new BoardError(409, '업무 순서가 변경되었습니다. 위치를 다시 선택해 주세요.')
      } else {
        for (let i = tasks.length - 1; i >= 0; i--) {
          if (inColumn(tasks[i])) {
            position = i + 1
            break
          }
        }
      }
      tasks.splice(position, 0, { ...task, status, version })
      return record(
        projectId,
        id,
        status === task.status
          ? `‘${title}’ 업무의 순서를 변경했습니다.`
          : `‘${title}’ 업무를 ‘${statusNames[status]}’ 열로 옮겼습니다.`,
      )
    }
  }
}
