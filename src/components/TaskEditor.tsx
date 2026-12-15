'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  AlignLeft,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  CircleEllipsis,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleDot,
  ListChecks,
  LockKeyhole,
  MessageSquare,
  Minus,
  Plus,
  SignalHigh,
  SignalLow,
  SignalMedium,
  Tag,
  Trash2,
  UserRound,
  X,
} from 'lucide-react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { initialFields, labels, labelStyle, priorityNames, statusNames } from '../lib/meta'
import type { Action, Board, Member, Priority, Project, Status, Task, TaskFields } from '../lib/model'
import styles from './TaskEditor.module.css'

type Confirmation = 'discard' | Extract<Action, { type: 'remove' }>

type Props = {
  board: Board
  project: Project
  actor: string
  task?: Task
  initialStatus: Status
  onClose: () => void
  onSave: (action: Action) => Promise<void>
}

const fieldNames: Record<keyof TaskFields, string> = {
  title: '제목',
  description: '설명',
  status: '상태',
  priority: '우선순위',
  label: '라벨',
  assignee: '담당자',
  start: '시작일',
  due: '마감일',
  cover: '커버',
  checks: '체크리스트',
}
const statusIcons = { todo: CircleDashed, doing: CircleDot, review: CircleEllipsis, done: CircleCheck }
const priorityIcons = {
  urgent: CircleAlert,
  high: SignalHigh,
  medium: SignalMedium,
  low: SignalLow,
  none: Minus,
}
const commentTime = new Intl.DateTimeFormat('ko-KR', {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})
const emptyDraft = { values: {} as Partial<TaskFields>, originals: {} as Partial<TaskFields> }

function Avatar({ member }: { member?: Member }) {
  return member ? (
    <img className={styles.avatar} src={member.avatar} alt="" />
  ) : (
    <UserRound size={16} className={styles.muted} />
  )
}

function Choice({
  label,
  value,
  options,
  disabled,
  children,
  onChange,
}: {
  label: string
  value: string
  options: Record<string, string>
  disabled: boolean
  children: ReactNode
  onChange: (value: string) => void
}) {
  return (
    <div className={styles.field}>
      <span>{label}</span>
      <div className={styles.choice}>
        {children}
        {!disabled && (
          <>
            <ChevronDown className={styles.chevron} size={13} />
            <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
              {Object.entries(options).map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </select>
          </>
        )}
      </div>
    </div>
  )
}

function same(a: unknown, b: unknown) {
  return a === b || (Array.isArray(a) && Array.isArray(b) && JSON.stringify(a) === JSON.stringify(b))
}

export default function TaskEditor({ board, project, actor, task, initialStatus, onClose, onSave }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useRef<HTMLTextAreaElement>(null)
  const [draft, setDraft] = useState(emptyDraft)
  const [newCheck, setNewCheck] = useState('')
  const [comment, setComment] = useState('')
  const [preview, setPreview] = useState(!!task?.description)
  const [prompt, setConfirm] = useState<Confirmation | null>(null)
  const [error, setError] = useState('')
  const [pending, setPending] = useState<Action['type'] | null>(null)
  const role = project.roles[actor]
  const editable = role === 'editor' || role === 'owner'
  const confirm = editable || prompt === 'discard' ? prompt : null
  const creating = !task

  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    if (creating) title.current?.focus()
    return () => node.close()
  }, [creating])

  // Untouched fields always follow the live board. Each edited field remembers what the user saw.
  const source = task ?? initialFields(initialStatus)
  const fields: TaskFields = { ...source, ...draft.values }
  const changed = (Object.keys(draft.values) as (keyof TaskFields)[]).filter(
    (key) => !same(fields[key], source[key]),
  )
  const conflicts = changed.filter((key) => !same(source[key], draft.originals[key]))
  const hasChanges = !!(changed.length || newCheck.trim())
  const members = new Map(board.members.map((member) => [member.id, member]))
  const assignee = members.get(fields.assignee)
  const StatusIcon = statusIcons[fields.status]
  const PriorityIcon = priorityIcons[fields.priority]
  const checked = fields.checks.filter((check) => check.done).length

  function edit<K extends keyof TaskFields>(key: K, value: TaskFields[K]) {
    setError('')
    setDraft((previous) => {
      const values = { ...previous.values }
      const originals = { ...previous.originals }
      if (same(value, source[key])) {
        delete values[key]
        delete originals[key]
      } else {
        originals[key] ??= source[key]
        values[key] = value
      }
      return { values, originals }
    })
  }

  function resolveConflicts(keepLocal: boolean) {
    const values = { ...draft.values }
    const originals = { ...draft.originals }
    for (const key of conflicts) {
      if (keepLocal) Object.assign(originals, { [key]: source[key] })
      else {
        delete values[key]
        delete originals[key]
      }
    }
    setError('')
    setDraft({ values, originals })
  }

  function close() {
    if (pending) return
    if (confirm) setConfirm(null)
    else if (hasChanges || comment.trim()) setConfirm('discard')
    else onClose()
  }

  async function send(action: Action) {
    if (pending || !editable) return
    setPending(action.type)
    setError('')
    setConfirm(null)
    try {
      await onSave(action)
      if (action.type === 'comment') {
        setComment('')
      } else if (action.type === 'update' && comment.trim()) {
        // Leave an unsent comment in place after saving the task.
        setDraft(emptyDraft)
        setNewCheck('')
      } else onClose()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '저장하지 못했습니다. 다시 시도해 주세요.')
    } finally {
      setPending(null)
    }
  }

  function withNewCheck() {
    return [...fields.checks, { id: crypto.randomUUID(), text: newCheck.trim(), done: false }]
  }

  function addCheck() {
    if (!newCheck.trim()) return
    edit('checks', withNewCheck())
    setNewCheck('')
  }

  function save() {
    if (!editable || pending || conflicts.length) return
    if (!fields.title.trim()) {
      setError('작업 제목을 입력해 주세요.')
      title.current?.focus()
      return
    }
    if (fields.start && fields.due && fields.start > fields.due) {
      setError('마감일은 시작일과 같거나 더 늦어야 합니다.')
      return
    }
    const next = { ...fields, title: fields.title.trim() }
    if (newCheck.trim()) next.checks = withNewCheck()
    if (!task) {
      void send({ type: 'create', id: crypto.randomUUID(), projectId: project.id, fields: next })
    } else if (hasChanges) {
      const patch: Partial<TaskFields> = Object.fromEntries(changed.map((key) => [key, next[key]]))
      if (newCheck.trim()) patch.checks = next.checks
      void send({ type: 'update', id: task.id, version: task.version, fields: patch })
    }
  }

  function postComment() {
    if (task && comment.trim()) void send({ type: 'comment', id: task.id, text: comment.trim() })
  }

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-label={task ? '작업 상세' : '새 작업'}
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) close()
      }}
    >
      <div className={styles.frame}>
        <header className={styles.header}>
          <span className={styles.projectDot} style={{ background: project.color }} />
          <span className={styles.project}>{project.name}</span>
          <ChevronRight size={13} />
          <span>{task?.code ?? '새 작업'}</span>
          <div className={styles.spacer} />
          {!editable && (
            <span className={styles.readOnly}>
              <LockKeyhole size={13} />
              읽기 전용
            </span>
          )}
          {task && editable && (
            <button
              type="button"
              aria-label="작업 삭제"
              title="작업 삭제"
              className={styles.delete}
              disabled={!!pending || !!confirm}
              onClick={() => setConfirm({ type: 'remove', id: task.id, version: task.version })}
            >
              <Trash2 size={16} />
            </button>
          )}
          <button
            type="button"
            className={styles.icon}
            aria-label="닫기"
            disabled={!!pending}
            onClick={close}
          >
            <X size={19} />
          </button>
        </header>

        <div className={styles.content} inert={!!confirm || !!pending}>
          {fields.cover && <img className={styles.cover} src={fields.cover} alt="" />}
          {editable ? (
            <textarea
              ref={title}
              className={styles.title}
              rows={1}
              maxLength={200}
              aria-label="작업 제목"
              placeholder="작업 제목을 입력하세요"
              value={fields.title}
              onChange={(event) => edit('title', event.target.value.replace(/[\r\n]+/g, ' '))}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                  event.preventDefault()
                  if (event.metaKey || event.ctrlKey) save()
                  else event.currentTarget.blur()
                }
              }}
            />
          ) : (
            <h2 className={styles.title}>{fields.title}</h2>
          )}

          <div className={styles.metadata}>
            <Choice
              label="상태"
              value={fields.status}
              options={statusNames}
              disabled={!editable}
              onChange={(value) => edit('status', value as Status)}
            >
              <StatusIcon className={styles[fields.status]} size={16} strokeWidth={2.4} />
              {statusNames[fields.status]}
            </Choice>
            <Choice
              label="우선순위"
              value={fields.priority}
              options={priorityNames}
              disabled={!editable}
              onChange={(value) => edit('priority', value as Priority)}
            >
              <PriorityIcon className={styles[fields.priority]} size={17} strokeWidth={2.5} />
              {priorityNames[fields.priority]}
            </Choice>
            <Choice
              label="담당자"
              value={fields.assignee}
              disabled={!editable}
              options={{
                '': '미지정',
                ...Object.fromEntries(board.members.map((member) => [member.id, member.name])),
              }}
              onChange={(value) => edit('assignee', value)}
            >
              <Avatar member={assignee} />
              {assignee?.name ?? '미지정'}
            </Choice>
            <Choice
              label="라벨"
              value={fields.label}
              disabled={!editable}
              options={{
                '': '없음',
                ...Object.fromEntries(
                  [...labels, fields.label].filter(Boolean).map((label) => [label, label]),
                ),
              }}
              onChange={(value) => edit('label', value)}
            >
              {fields.label ? (
                <span className={styles.label} style={labelStyle(fields.label)}>
                  {fields.label}
                </span>
              ) : (
                <>
                  <Tag size={15} className={styles.muted} />
                  없음
                </>
              )}
            </Choice>
            {(['start', 'due'] as const).map((key) => (
              <label key={key} className={styles.field}>
                <span>{fieldNames[key]}</span>
                {editable ? (
                  <input
                    className={styles.date}
                    type="date"
                    aria-label={fieldNames[key]}
                    value={fields[key]}
                    onChange={(event) => edit(key, event.target.value)}
                  />
                ) : (
                  <span className={styles.date}>{fields[key] || '미지정'}</span>
                )}
              </label>
            ))}
          </div>

          <section className={styles.section}>
            <div className={styles.sectionTitle}>
              <AlignLeft size={17} />
              <h3>설명</h3>
              {editable && (
                <div className={styles.tabs}>
                  <button type="button" aria-pressed={!preview} onClick={() => setPreview(false)}>
                    편집
                  </button>
                  <button type="button" aria-pressed={preview} onClick={() => setPreview(true)}>
                    미리보기
                  </button>
                </div>
              )}
            </div>
            {editable && !preview ? (
              <textarea
                className={styles.description}
                aria-label="작업 설명"
                maxLength={20000}
                rows={4}
                placeholder="작업 내용을 작성하세요. 마크다운을 사용할 수 있어요."
                value={fields.description}
                onChange={(event) => edit('description', event.target.value)}
              />
            ) : (
              <div className={styles.markdown}>
                {fields.description ? (
                  <Markdown
                    remarkPlugins={[remarkGfm]}
                    skipHtml
                    components={{
                      a: (props) => (
                        <a href={props.href} target="_blank" rel="noreferrer">
                          {props.children}
                        </a>
                      ),
                    }}
                  >
                    {fields.description}
                  </Markdown>
                ) : (
                  <span className={styles.muted}>등록된 설명이 없습니다.</span>
                )}
              </div>
            )}
          </section>

          <section className={styles.section}>
            <div className={styles.sectionTitle}>
              <ListChecks size={17} />
              <h3>체크리스트</h3>
              <span className={styles.count}>
                {checked}/{fields.checks.length}
              </span>
              {!!fields.checks.length && (
                <progress
                  className={styles.progress}
                  aria-label="체크리스트 진행률"
                  value={checked}
                  max={fields.checks.length}
                />
              )}
            </div>
            {fields.checks.map((check) => (
              <div key={check.id} className={styles.check}>
                <label>
                  <input
                    type="checkbox"
                    checked={check.done}
                    disabled={!editable}
                    onChange={() =>
                      edit(
                        'checks',
                        fields.checks.map((item) =>
                          item.id === check.id ? { ...item, done: !item.done } : item,
                        ),
                      )
                    }
                  />
                  <span>{check.text}</span>
                </label>
                {editable && (
                  <button
                    type="button"
                    className={styles.delete}
                    aria-label={check.text + ' 삭제'}
                    onClick={() =>
                      edit(
                        'checks',
                        fields.checks.filter((item) => item.id !== check.id),
                      )
                    }
                  >
                    <X size={15} />
                  </button>
                )}
              </div>
            ))}
            {editable ? (
              <div className={styles.newCheck}>
                <Plus size={16} />
                <input
                  aria-label="체크리스트 항목 추가"
                  value={newCheck}
                  maxLength={500}
                  placeholder="항목 추가"
                  onChange={(event) => setNewCheck(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                      event.preventDefault()
                      addCheck()
                    }
                  }}
                />
                {newCheck.trim() && (
                  <button type="button" onClick={addCheck}>
                    추가
                  </button>
                )}
              </div>
            ) : (
              !fields.checks.length && <p className={styles.muted}>등록된 항목이 없습니다.</p>
            )}
          </section>

          {task && (
            <section className={styles.section}>
              <div className={styles.sectionTitle}>
                <MessageSquare size={16} />
                <h3>댓글</h3>
                <span className={styles.count}>{task.comments.length}</span>
              </div>
              {task.comments.map((entry) => {
                const author = members.get(entry.author)
                return (
                  <article key={entry.id} className={styles.comment}>
                    <Avatar member={author} />
                    <div>
                      <strong>{author?.name ?? '알 수 없는 멤버'}</strong>
                      <time dateTime={entry.at}>{commentTime.format(new Date(entry.at))}</time>
                      <p>{entry.text}</p>
                    </div>
                  </article>
                )
              })}
              {editable ? (
                <div className={styles.commentBox}>
                  <Avatar member={members.get(actor)} />
                  <div>
                    <textarea
                      rows={1}
                      maxLength={4000}
                      aria-label="댓글"
                      placeholder="댓글을 남겨 보세요"
                      value={comment}
                      onChange={(event) => setComment(event.target.value)}
                      onKeyDown={(event) => {
                        if (
                          event.key === 'Enter' &&
                          (event.ctrlKey || event.metaKey) &&
                          !event.nativeEvent.isComposing
                        ) {
                          event.preventDefault()
                          postComment()
                        }
                      }}
                    />
                    <button
                      type="button"
                      aria-label="댓글 등록"
                      title="댓글 등록 (⌘/Ctrl + Enter)"
                      disabled={!comment.trim() || !!pending}
                      onClick={postComment}
                    >
                      <ArrowUp size={16} strokeWidth={2.4} />
                    </button>
                  </div>
                </div>
              ) : (
                !task.comments.length && <p className={styles.muted}>아직 댓글이 없습니다.</p>
              )}
            </section>
          )}
        </div>
        {editable && !confirm && !!conflicts.length && (
          <div className={styles.conflict} role="alert">
            <span>다른 멤버도 {conflicts.map((key) => fieldNames[key]).join(', ')} 항목을 수정했습니다.</span>
            <div>
              <button type="button" onClick={() => resolveConflicts(false)}>
                최신 내용 반영
              </button>
              <button type="button" onClick={() => resolveConflicts(true)}>
                내 변경 유지
              </button>
            </div>
          </div>
        )}
        {error && !confirm && (
          <div role="alert" className={styles.error}>
            {error}
          </div>
        )}
        {(editable || confirm === 'discard') && (
          <footer className={styles.footer}>
            {confirm ? (
              <>
                <span role="alert">
                  {confirm === 'discard' ? '저장하지 않은 내용이 있습니다.' : '이 작업을 삭제할까요?'}
                </span>
                <button type="button" className={styles.secondary} autoFocus onClick={() => setConfirm(null)}>
                  {confirm === 'discard' ? '계속 편집' : '취소'}
                </button>
                <button
                  type="button"
                  className={styles.danger}
                  onClick={() => {
                    if (confirm === 'discard') return onClose()
                    if (task?.id !== confirm.id || task.version !== confirm.version) {
                      setConfirm(null)
                      setError('다른 멤버가 작업을 수정했습니다. 변경 내용을 확인한 뒤 다시 삭제해 주세요.')
                      return
                    }
                    void send(confirm)
                  }}
                >
                  {confirm === 'discard' ? '저장하지 않고 닫기' : '삭제'}
                </button>
              </>
            ) : (
              <>
                <button type="button" className={styles.secondary} disabled={!!pending} onClick={close}>
                  취소
                </button>
                <button
                  type="button"
                  className={styles.primary}
                  onClick={save}
                  disabled={!!pending || !!conflicts.length || (!!task && !hasChanges)}
                >
                  {pending === 'create' || pending === 'update'
                    ? '저장 중…'
                    : task
                      ? '변경사항 저장'
                      : '작업 만들기'}
                </button>
              </>
            )}
          </footer>
        )}
      </div>
    </dialog>
  )
}
