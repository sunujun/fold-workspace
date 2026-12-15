'use client'
import { useRef, useMemo, useEffect, useState, type ReactNode } from 'react'
import { Check, Search, X, Link2, ExternalLink, ArrowRight, ClipboardList, FolderPlus } from 'lucide-react'
import type { Action, Board, Project, Task } from '@/lib/model'
import { smartSearch, statusNames } from '@/lib/meta'
import { StatusGlyph } from './Kanban'

export type Panel =
  'search' | 'share' | 'members' | 'me' | 'activity' | 'profile' | 'create' | 'settings' | 'help' | 'projects'
type DialogProps = {
  kind: Panel
  board: Board
  project: Project
  actor: string
  online: string[]
  close: () => void
  open: (t: Task) => void
  save: (a: Action) => Promise<void>
  choose: (id: string) => void
  changeMember: (id: string) => void
  panel: (p: Panel) => void
}
const panelTitles = {
  search: '통합 검색',
  share: '프로젝트 공유',
  members: '프로젝트 멤버',
  me: '내 작업',
  activity: '활동 기록',
  profile: '데모 멤버 전환',
  create: '새 프로젝트',
  settings: '프로젝트 설정',
  help: '키보드 단축키',
  projects: '전체 프로젝트',
}
function Modal({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dlg = ref.current!
    dlg.showModal()
    dlg.querySelector<HTMLInputElement>('input[data-focus]')?.focus()
    return () => dlg.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className="modal"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onMouseDown={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="modalBody">
        <header>
          <h2>{title}</h2>
          <button className="mini" aria-label="닫기" onClick={close}>
            <X size={19} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}
export const roleNames = { owner: '소유자', editor: '편집자', viewer: '읽기 전용' }
const projectColors = ['#6157e9', '#3478ef', '#22ad89', '#ee9354', '#e95283', '#7b8295']
export function Dialogs({
  kind,
  board,
  project,
  actor,
  online,
  close,
  open,
  save,
  choose,
  changeMember,
  panel,
}: DialogProps) {
  const [text, setText] = useState('')
  const [idx, setIdx] = useState(0)
  const [limit, setLimit] = useState(80)
  const [name, setName] = useState(kind === 'create' ? '' : project.name)
  const [prefix, setPrefix] = useState('')
  const [color, setColor] = useState(kind === 'create' ? projectColors[0] : project.color)
  const [error, showError] = useState('')
  const [busy, setBusy] = useState(false)
  const [copied, copy] = useState(false)
  const [all, showAll] = useState(false)
  const isOwner = project.roles[actor] === 'owner'
  const tasks = useMemo(
    () =>
      kind === 'me'
        ? board.tasks.filter((t) => t.assignee === actor && (all || t.status !== 'done'))
        : kind === 'search'
          ? smartSearch(board, text)
          : [],
    [kind, actor, all, board, text],
  )
  const shown = tasks.slice(0, limit)
  const current = Math.min(idx, Math.max(0, shown.length - 1))
  const linked =
    typeof window === 'undefined' ? '' : window.location.origin + '/?p=' + encodeURIComponent(project.id)
  const other =
    board.members.find((m) => m.id !== actor && project.roles[m.id] === 'editor') ??
    board.members.find((m) => m.id !== actor)
  async function perform(a: Action) {
    setBusy(true)
    showError('')
    try {
      await save(a)
      if (a.type === 'project') choose(a.id)
      if (a.type !== 'role') close()
    } catch (e) {
      showError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    if (kind === 'search') document.getElementById('result-' + current)?.scrollIntoView({ block: 'nearest' })
  }, [current, kind, text])
  return (
    <Modal title={panelTitles[kind]} close={close}>
      {kind === 'search' && (
        <div className="textInput searchField">
          <Search size={18} />
          <input
            aria-label="작업 검색"
            data-focus
            placeholder="작업 이름, 설명, 담당자 또는 ID 검색"
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              setIdx(0)
              setLimit(80)
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || !shown.length) return
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault()
                const next = (current + tasks.length + (e.key === 'ArrowDown' ? 1 : -1)) % tasks.length
                if (next >= limit) setLimit(80 * (Math.floor(next / 80) + 1))
                setIdx(next)
              }
              if (e.key === 'Enter' && shown[current]) open(shown[current])
            }}
          />
          <kbd>esc</kbd>
        </div>
      )}
      {kind === 'me' && (
        <label className="optionLine">
          <input type="checkbox" checked={all} onChange={(e) => showAll(e.target.checked)} />
          완료한 작업 포함
        </label>
      )}
      {(kind === 'me' || kind === 'search') && (
        <>
          <div className="resultsHead">
            {kind === 'me' ? '나에게 배정된 작업' : text ? '검색 결과' : '모든 작업'} · {tasks.length}
          </div>
          <div className="results">
            {shown.map((t, i) => (
              <button
                key={t.id}
                id={'result-' + i}
                className={'rowAction ' + (kind === 'search' && i === current ? 'activeResult' : '')}
                onClick={() => open(t)}
              >
                <StatusGlyph status={t.status} />
                <span className="rowText">
                  <strong>{t.title}</strong>
                  <small>
                    {board.projects.find((p) => p.id === t.projectId)?.name} · {t.code}
                  </small>
                </span>
                <small>{statusNames[t.status]}</small>
              </button>
            ))}
            {!shown.length && (
              <div className="noData">
                <ClipboardList />
                {kind === 'me' ? '배정된 작업이 없어요.' : '일치하는 작업이 없어요.'}
              </div>
            )}
            {tasks.length > shown.length && (
              <button className="rowAction" onClick={() => setLimit((l) => l + 80)}>
                작업 더 보기 · {tasks.length - shown.length}개 남음
              </button>
            )}
          </div>
        </>
      )}
      {kind === 'projects' && (
        <div className="results">
          {board.projects.map((p) => (
            <button key={p.id} className="rowAction" onClick={() => choose(p.id)}>
              <span className="projectBox" style={{ background: p.color }} />
              {p.name}
              <small>{board.tasks.filter((t) => t.projectId === p.id).length}개 작업</small>
              {p.id === project.id && <Check size={16} />}
            </button>
          ))}
          <button className="rowAction" onClick={() => panel('create')}>
            <FolderPlus size={18} />
            프로젝트 만들기
          </button>
        </div>
      )}
      {kind === 'activity' && (
        <div className="results">
          {board.activity.map((a) => {
            const t = board.tasks.find((x) => x.id === a.taskId),
              m = board.members.find((x) => x.id === a.actor)
            return (
              <button key={a.id} className="rowAction" disabled={!t} onClick={() => t && open(t)}>
                <img src={m?.avatar} className="avatar" alt="" />
                <span className="rowText">
                  <span>
                    <b>{m?.name}</b> · {a.text}
                  </span>
                  <small>
                    {board.projects.find((x) => x.id === a.projectId)?.name} ·{' '}
                    {new Date(a.at).toLocaleString('ko-KR', {
                      month: 'long',
                      day: 'numeric',
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                  </small>
                </span>
                {t && <ArrowRight size={16} />}
              </button>
            )
          })}
        </div>
      )}
      {kind === 'share' && (
        <>
          <p className="mutedText">이 컴퓨터에서 다른 브라우저 창을 열어 실시간 협업을 체험해 보세요.</p>
          <div className="shareLink">
            <input
              readOnly
              value={linked}
              aria-label="프로젝트 주소"
              onFocus={(e) => e.currentTarget.select()}
            />
            <button
              className="primary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(linked)
                  copy(true)
                } catch {
                  showError('주소를 선택해 직접 복사해 주세요.')
                }
              }}
            >
              {copied ? <Check size={16} /> : <Link2 size={16} />}
              {copied ? '복사 완료' : '링크 복사'}
            </button>
          </div>
          {other && (
            <a className="openAnother" href={linked + '&as=' + other.id} target="_blank" rel="noreferrer">
              <ExternalLink size={16} />
              {other.name}님으로 새 창에서 열기
            </a>
          )}
          <div className="resultsHead">프로젝트 멤버 · {board.members.length}</div>
        </>
      )}
      {kind === 'profile' && (
        <p className="mutedText">
          현재 탭에서 사용할 데모 멤버를 선택하세요. 담당 작업과 프로젝트 권한이 달라집니다.
        </p>
      )}
      {['share', 'profile', 'members'].includes(kind) && (
        <div className="results members">
          {board.members.map((m) => {
            const role = project.roles[m.id]
            const who = (
              <>
                <span className="avatarWrap">
                  <img className="avatar" src={m.avatar} alt="" />
                  {online.includes(m.id) && <i aria-label="온라인" />}
                </span>
                <span className="rowText">
                  <strong>
                    {m.name}
                    {m.id === actor ? ' (나)' : ''}
                  </strong>
                  <small>{m.job}</small>
                </span>
              </>
            )
            return kind === 'profile' ? (
              <button key={m.id} className="rowAction" onClick={() => changeMember(m.id)}>
                {who}
                <small>{roleNames[role]}</small>
                {actor === m.id && <Check size={16} />}
              </button>
            ) : (
              <div key={m.id} className="rowAction">
                {who}
                {role === 'owner' || !isOwner ? (
                  <small>{roleNames[role]}</small>
                ) : (
                  <select
                    aria-label={m.name + ' 권한'}
                    value={role}
                    disabled={busy}
                    onChange={(e) =>
                      void perform({
                        type: 'role',
                        projectId: project.id,
                        memberId: m.id,
                        role: e.target.value as 'viewer' | 'editor',
                      })
                    }
                  >
                    <option value="editor">편집자</option>
                    <option value="viewer">읽기 전용</option>
                  </select>
                )}
              </div>
            )
          })}
        </div>
      )}
      {(kind === 'create' || kind === 'settings') && (
        <form
          className="projectForm"
          onSubmit={(e) => {
            e.preventDefault()
            if (!name.trim()) {
              showError('프로젝트 이름을 입력해 주세요.')
              return
            }
            void perform(
              kind === 'create'
                ? {
                    type: 'project',
                    id: crypto.randomUUID(),
                    name,
                    color,
                    prefix: prefix || 'FP' + (board.projects.length + 1),
                  }
                : { type: 'rename', projectId: project.id, name, color },
            )
          }}
        >
          <label>
            프로젝트 이름
            <input
              data-focus
              className="textInput"
              value={name}
              disabled={kind === 'settings' && !isOwner}
              maxLength={80}
              onChange={(e) => setName(e.target.value)}
              placeholder="예) 모바일 서비스 출시"
            />
          </label>
          {kind === 'create' && (
            <label>
              작업 ID 접두어
              <input
                className="textInput"
                value={prefix}
                maxLength={12}
                onChange={(e) => setPrefix(e.target.value.toUpperCase())}
                placeholder={'FP' + (board.projects.length + 1)}
              />
            </label>
          )}
          <div>프로젝트 색상</div>
          <div className="swatches">
            {projectColors.map((c, i) => (
              <button
                key={c}
                type="button"
                disabled={kind === 'settings' && !isOwner}
                aria-label={'색상 ' + (i + 1)}
                aria-pressed={color === c}
                style={{ background: c }}
                onClick={() => setColor(c)}
              >
                {color === c && <Check size={15} />}
              </button>
            ))}
          </div>
          {kind === 'settings' && !isOwner ? (
            <p className="mutedText">프로젝트 소유자만 이름과 색상을 바꿀 수 있어요.</p>
          ) : (
            <button type="submit" className="primary" disabled={busy}>
              {kind === 'create' ? '프로젝트 만들기' : '변경사항 저장'}
            </button>
          )}
        </form>
      )}
      {kind === 'help' && (
        <div className="shortcuts">
          {[
            ['통합 검색', '⌘ / Ctrl + K'],
            ['새 작업 만들기', 'C'],
            ['보드 · 목록 · 타임라인 · 문서', '1 – 4'],
            ['선택한 카드의 상태 변경', 'Alt + ← / →'],
            ['창 닫기', 'Esc'],
            ['단축키 안내', '?'],
          ].map(([text, key]) => (
            <div key={text}>
              {text}
              <kbd>{key}</kbd>
            </div>
          ))}
          <p className="mutedText">휴대폰에서는 작업 카드를 길게 눌러 다른 열로 옮길 수 있습니다.</p>
        </div>
      )}
      {error && (
        <p role="alert" className="errorText">
          {error}
        </p>
      )}
    </Modal>
  )
}
