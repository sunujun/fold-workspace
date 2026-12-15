'use client'

import { memo, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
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
import type { Action, Board, Check, Member, Priority, Project, Status, Task, TaskFields } from '../lib/model'
import styles from './TaskEditor.module.css'

type Confirmation = 'discard' | Extract<Action, { type: 'remove' }>

type Props = {
  board: Board
  project: Project
  actor: string
  task?: Task
  deleted?: boolean
  onDirtyChange?: (dirty: boolean) => void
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
type ScalarFields = Omit<TaskFields, 'checks'>
const emptyDraft = { values: {} as Partial<ScalarFields>, originals: {} as Partial<ScalarFields> }
type CheckEdit = { original: Check | undefined; value: Check | undefined }

function sameCheck(a?: Check, b?: Check) {
  return a?.done === b?.done && a?.text === b?.text
}

// Check IDs are stable across snapshots. Preserve both people's additions and only
// ask for a decision when the same item was changed in incompatible ways.
function mergeChecks(source: Check[], edits: Map<string, CheckEdit>) {
  const items = new Map(source.map((item) => [item.id, item]))
  const conflicts: string[] = []
  let changed = false
  for (const [id, { original, value }] of edits) {
    const remote = items.get(id)
    if (sameCheck(remote, value)) continue
    changed = true
    if (!sameCheck(remote, original)) conflicts.push(id)
    if (value) items.set(id, value)
    else items.delete(id)
  }
  return { items: changed ? [...items.values()] : source, changed, conflicts }
}

function submitKey(event: KeyboardEvent) {
  // Some IMEs clear isComposing on the very keydown that commits the last syllable.
  return event.key === 'Enter' && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229
}

const DescriptionPreview = memo(function DescriptionPreview({ description }: { description: string }) {
  return (
    <div className={styles.markdown}>
      {description ? (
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
          {description}
        </Markdown>
      ) : (
        <span className={styles.muted}>등록된 설명이 없습니다.</span>
      )}
    </div>
  )
})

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

export default function TaskEditor({
  board,
  project,
  actor,
  task,
  deleted = false,
  onDirtyChange,
  initialStatus,
  onClose,
  onSave,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useRef<HTMLTextAreaElement>(null)
  const [draft, setDraft] = useState(emptyDraft)
  const [checkEdits, setCheckEdits] = useState(new Map<string, CheckEdit>())
  const [newCheck, setNewCheck] = useState('')
  const [comment, setComment] = useState('')
  const [preview, setPreview] = useState(!!task?.description)
  const [prompt, setConfirm] = useState<Confirmation | null>(null)
  const [error, setError] = useState('')
  const [pending, setPending] = useState<Action['type'] | null>(null)
  const role = project.roles[actor]
  const editable = role === 'editor' || role === 'owner'
  const writable = editable && !deleted
  const confirm = writable || prompt === 'discard' ? prompt : null
  const creating = !task

  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    if (creating) title.current?.focus()
    return () => node.close()
  }, [creating])

  // When the server has the same edit, retire our local copy. Never acknowledge an
  // optimistic snapshot that might still be rolled back after a failed request.
  useEffect(() => {
    if (!task || pending || error || deleted) return
    setDraft((previous) => {
      const matching = (Object.keys(previous.values) as (keyof ScalarFields)[]).filter(
        (key) => previous.values[key] === task[key],
      )
      if (!matching.length) return previous
      const values = { ...previous.values }
      const originals = { ...previous.originals }
      for (const key of matching) {
        delete values[key]
        delete originals[key]
      }
      return { values, originals }
    })
    setCheckEdits((previous) => {
      if (!previous.size) return previous
      const remote = new Map(task.checks.map((item) => [item.id, item]))
      const next = new Map(previous)
      for (const [id, change] of previous) {
        if (sameCheck(change.value, remote.get(id))) next.delete(id)
      }
      return next.size === previous.size ? previous : next
    })
  }, [task, pending, error, deleted])

  // Untouched fields always follow the live board. Each edited field remembers what the user saw.
  const defaults = useMemo(() => initialFields(initialStatus), [initialStatus])
  const source = task ?? defaults
  const checks = useMemo(() => mergeChecks(source.checks, checkEdits), [source.checks, checkEdits])
  const fields: TaskFields = { ...source, ...draft.values, checks: checks.items }
  const changed = (Object.keys(draft.values) as (keyof ScalarFields)[]).filter(
    (key) => fields[key] !== source[key],
  )
  const conflicts = changed.filter((key) => source[key] !== draft.originals[key])
  const conflictNames = conflicts.map((key) => fieldNames[key])
  if (checks.conflicts.length) conflictNames.push(fieldNames.checks)
  const hasChanges = !!(changed.length || checks.changed || newCheck.trim())
  const dirty = hasChanges || !!comment.trim() || !!pending
  useEffect(() => {
    onDirtyChange?.(dirty)
  }, [dirty, onDirtyChange])
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange])

  const members = new Map(board.members.map((member) => [member.id, member]))
  const assignee = members.get(fields.assignee)
  const StatusIcon = statusIcons[fields.status]
  const PriorityIcon = priorityIcons[fields.priority]
  const checked = fields.checks.filter((check) => check.done).length

  function edit<K extends keyof ScalarFields>(key: K, value: ScalarFields[K]) {
    setError('')
    setDraft((previous) => {
      const values = { ...previous.values }
      const originals = { ...previous.originals }
      if (value === source[key]) {
        delete values[key]
        delete originals[key]
      } else {
        originals[key] ??= source[key]
        values[key] = value
      }
      return { values, originals }
    })
  }

  function editCheck(id: string, value?: Check) {
    setError('')
    const remote = source.checks.find((item) => item.id === id)
    setCheckEdits((previous) => {
      const next = new Map(previous)
      if (sameCheck(remote, value)) next.delete(id)
      else next.set(id, { original: previous.has(id) ? previous.get(id)?.original : remote, value })
      return next
    })
  }

  function resolveConflicts(keepLocal: boolean) {
    if (checks.conflicts.length) {
      const next = new Map(checkEdits)
      const remote = new Map(source.checks.map((item) => [item.id, item]))
      for (const id of checks.conflicts) {
        if (keepLocal) next.set(id, { original: remote.get(id), value: next.get(id)?.value })
        else next.delete(id)
      }
      setCheckEdits(next)
    }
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
    if (pending || !writable) return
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
        setCheckEdits(new Map())
        setNewCheck('')
      } else onClose()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '저장하지 못했습니다. 다시 시도해 주세요.')
    } finally {
      setPending(null)
    }
  }

  function pendingCheck() {
    return { id: crypto.randomUUID(), text: newCheck.trim(), done: false }
  }

  function addCheck() {
    if (!writable || !newCheck.trim()) return
    const item = pendingCheck()
    editCheck(item.id, item)
    setNewCheck('')
  }

  function save() {
    if (!writable || pending || conflictNames.length) return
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
    if (newCheck.trim()) next.checks = [...fields.checks, pendingCheck()]
    if (!task) {
      void send({ type: 'create', id: crypto.randomUUID(), projectId: project.id, fields: next })
    } else if (hasChanges) {
      const patch: Partial<TaskFields> = Object.fromEntries(changed.map((key) => [key, next[key]]))
      if (checks.changed || newCheck.trim()) patch.checks = next.checks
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
              disabled={!writable || !!pending || !!confirm}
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
              readOnly={deleted}
              placeholder="작업 제목을 입력하세요"
              value={fields.title}
              onChange={(event) => edit('title', event.target.value.replace(/[\r\n]+/g, ' '))}
              onKeyDown={(event) => {
                if (submitKey(event)) {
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
              disabled={!writable}
              onChange={(value) => edit('status', value as Status)}
            >
              <StatusIcon className={styles[fields.status]} size={16} strokeWidth={2.4} />
              {statusNames[fields.status]}
            </Choice>
            <Choice
              label="우선순위"
              value={fields.priority}
              options={priorityNames}
              disabled={!writable}
              onChange={(value) => edit('priority', value as Priority)}
            >
              <PriorityIcon className={styles[fields.priority]} size={17} strokeWidth={2.5} />
              {priorityNames[fields.priority]}
            </Choice>
            <Choice
              label="담당자"
              value={fields.assignee}
              disabled={!writable}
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
              disabled={!writable}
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
                    disabled={deleted}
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
                readOnly={deleted}
                maxLength={20000}
                rows={4}
                placeholder="작업 내용을 작성하세요. 마크다운을 사용할 수 있어요."
                value={fields.description}
                onChange={(event) => edit('description', event.target.value)}
              />
            ) : (
              <DescriptionPreview description={fields.description} />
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
                    disabled={!writable}
                    onChange={() => editCheck(check.id, { ...check, done: !check.done })}
                  />
                  <span>{check.text}</span>
                </label>
                {editable && (
                  <button
                    type="button"
                    className={styles.delete}
                    aria-label={check.text + ' 삭제'}
                    disabled={deleted}
                    onClick={() => editCheck(check.id)}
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
                  readOnly={deleted}
                  value={newCheck}
                  maxLength={500}
                  placeholder="항목 추가"
                  onChange={(event) => setNewCheck(event.target.value)}
                  onKeyDown={(event) => {
                    if (submitKey(event)) {
                      event.preventDefault()
                      addCheck()
                    }
                  }}
                />
                {newCheck.trim() && (
                  <button type="button" disabled={deleted} onClick={addCheck}>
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
                      readOnly={deleted}
                      placeholder="댓글을 남겨 보세요"
                      value={comment}
                      onChange={(event) => setComment(event.target.value)}
                      onKeyDown={(event) => {
                        if (submitKey(event) && (event.ctrlKey || event.metaKey)) {
                          event.preventDefault()
                          postComment()
                        }
                      }}
                    />
                    <button
                      type="button"
                      aria-label="댓글 등록"
                      title="댓글 등록 (⌘/Ctrl + Enter)"
                      disabled={!writable || !comment.trim() || !!pending}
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
        {deleted && pending !== 'remove' && !confirm && (
          <div className={styles.error} role="alert">
            <strong>다른 멤버가 이 작업을 삭제했습니다.</strong> 창을 닫기 전에 필요한 내용을 복사해 주세요.
          </div>
        )}
        {writable && !confirm && !!conflictNames.length && (
          <div className={styles.conflict} role="alert">
            <span>다른 멤버도 {conflictNames.join(', ')} 항목을 수정했습니다.</span>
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
        {error && !deleted && !confirm && (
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
                  disabled={!writable || !!pending || !!conflictNames.length || (!!task && !hasChanges)}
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
