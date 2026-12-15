'use client'
import { useState, useEffect, useEffectEvent, useMemo, useRef } from 'react'
import dynamic from 'next/dynamic'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { create } from 'zustand'
import {
  PanelLeft,
  Search,
  Layers,
  CheckCircle2,
  Bell,
  Users,
  Plus,
  ChevronsUpDown,
  ChevronRight,
  Moon,
  Sun,
  Keyboard,
  Star,
  Settings2,
  Columns3,
  List,
  ChartGantt,
  FileText,
  SlidersHorizontal,
  ArrowUpDown,
  Check,
  X,
  UserRoundPlus,
  Globe2,
  Orbit,
  Box,
  Folder,
  CloudOff,
  PanelsTopLeft,
  Undo2,
  ChevronDown,
} from 'lucide-react'
import type { Action, Board, Status, Task, Project } from '@/lib/model'
import {
  arrange,
  filterDefault,
  filterTasks,
  labels,
  priorityNames,
  statusNames,
  type Filters,
  type SortMode,
} from '@/lib/meta'
import { useWorkspace } from '@/lib/sync'
import Kanban from './Kanban'
import Logo from './Logo'
import { Dialogs, type Panel } from './Dialogs'

const TaskEditor = dynamic(() => import('./TaskEditor'), {
  loading: () => <div className="waiting">편집기 여는 중…</div>,
})
const ListView = dynamic(() => import('./Views').then((m) => m.ListView))
const TimelineView = dynamic(() => import('./Views').then((m) => m.TimelineView))
const NotesView = dynamic(() => import('./NotesView'), {
  ssr: false,
  loading: () => <div className="noData">문서 불러오는 중…</div>,
})
const views = [
  ['board', '보드', Columns3],
  ['list', '목록', List],
  ['timeline', '타임라인', ChartGantt],
  ['notes', '문서', FileText],
] as const
type View = (typeof views)[number][0]
type Editor = { task?: Task; status: Status }
type Pop = 'filter' | 'sort' | null
type Notice = { text: string; undo?: () => void; id: number }
const sortNames = { manual: '직접 정렬', due: '마감일 빠른 순', priority: '우선순위 높은 순' }
const usePrefs = create<{
  theme: 'light' | 'dark'
  compact: boolean
  stars: string[]
  set: (o: Partial<Pick<ReturnType<typeof defaults>, 'theme' | 'compact' | 'stars'>>) => void
}>((set) => ({ ...defaults(), set }))
function defaults() {
  return { theme: 'light' as 'light' | 'dark', compact: false, stars: [] as string[] }
}
function ProjectSymbol({ id, color }: { id: string; color: string }) {
  const Icon = id === 'orbit' ? Orbit : id === 'prism' ? Box : id === 'studio' ? Globe2 : Folder
  return (
    <span className="pSymbol" style={{ color }}>
      <Icon size={17} strokeWidth={2.1} />
    </span>
  )
}
type WorkspaceProps = { initial: Board; route: string }

function readRoute(board: Board, url: URLSearchParams) {
  const project = board.projects.find((p) => p.id === url.get('p'))
  const task = board.tasks.find((t) => t.id === url.get('task'))
  const member = board.members.find((m) => m.id === url.get('as'))
  return {
    actor: member?.id ?? board.members[0].id,
    projectId: task?.projectId ?? project?.id ?? board.projects[0].id,
    view: views.find(([id]) => url.get('view') === id)?.[0] ?? 'board',
    editor: task ? { status: task.status, task } : undefined,
  }
}
function WorkspaceShell({ initial, route }: WorkspaceProps) {
  const [start] = useState(() => readRoute(initial, new URLSearchParams(route)))
  const [actor, as] = useState(start.actor)
  const [projectId, select] = useState(start.projectId)
  const [view, setView] = useState<View>(start.view)
  const { board, save, connected, online, onBoardEvent } = useWorkspace(
    initial,
    actor,
    undefined,
    view === 'notes',
  )
  const [dirty, setDirty] = useState(false)
  const editingUrl = useRef<string>('')
  const [filters, setFilters] = useState<Filters>(filterDefault)
  const [sort, setSort] = useState<SortMode>('manual')
  const [dialog, panel] = useState<Panel | null>(null)
  const [editor, edit] = useState<Editor | undefined>(start.editor)
  const [pop, popup] = useState<Pop>(null)
  const [menu, mobileMenu] = useState(false)
  const [toast, setToast] = useState<Notice>()
  const { theme, compact, stars, set: setPrefs } = usePrefs()
  const [ready, markReady] = useState(false)
  const toolRef = useRef<HTMLDivElement>(null)
  const me = board.members.find((m) => m.id === actor) ?? board.members[0]
  const project = board.projects.find((p) => p.id === projectId) ?? board.projects[0]
  const canEdit = project.roles[actor] !== 'viewer'
  const projectTasks = useMemo(
    () => board.tasks.filter((t) => t.projectId === project.id),
    [board.tasks, project.id],
  )
  const tasks = useMemo(
    () => arrange(filterTasks(projectTasks, filters), sort),
    [projectTasks, filters, sort],
  )
  const total = projectTasks.length,
    complete = projectTasks.filter((t) => t.status === 'done').length
  const progress = total ? Math.round((complete / total) * 100) : 0
  const myTasks = board.tasks.filter((t) => t.assignee === actor && t.status !== 'done').length
  const filterCount = Object.values(filters).filter(Boolean).length
  const [seen, markSeen] = useState(0)
  const [section, setSection] = useState(true)
  function notice(text: string, undo?: () => void) {
    setToast({ text, undo, id: Date.now() })
  }
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(undefined), 4400)
    return () => clearTimeout(timer)
  }, [toast])
  function close() {
    panel(null)
    popup(null)
    mobileMenu(false)
  }
  function show(kind: Panel) {
    close()
    panel(kind)
    if (kind === 'activity') {
      markSeen(board.revision)
      try {
        localStorage.setItem('fold.seen', String(board.revision))
      } catch {
        // The unread marker can still be cleared for this session.
      }
    }
  }
  function updateURL(changes: Record<string, string>, replace = false) {
    const url = new URL(location.href)
    Object.entries(changes).forEach(([k, v]) => (v ? url.searchParams.set(k, v) : url.searchParams.delete(k)))
    if (replace) history.replaceState(null, '', url)
    else history.pushState(null, '', url)
  }
  function goProject(id: string) {
    select(id)
    setFilters(filterDefault)
    setSort('manual')
    setView('board')
    setSection(true)
    close()
    updateURL({ p: id, view: '', task: '' })
  }
  function goView(v: View) {
    setView(v)
    popup(null)
    updateURL({ view: v === 'board' ? '' : v })
  }
  function changeMember(id: string) {
    as(id)
    close()
    setFilters(filterDefault)
    updateURL({ as: id }, true)
  }
  function open(t: Task) {
    if (t.projectId !== project.id) {
      select(t.projectId)
      setFilters(filterDefault)
      setView('board')
    }
    close()
    edit({ status: t.status, task: t })
    updateURL({ p: t.projectId, task: t.id, view: t.projectId !== project.id ? '' : view }, true)
  }
  function dismiss() {
    setDirty(false)
    edit(undefined)
    updateURL({ task: '' }, true)
  }
  function add(s: Status) {
    if (!canEdit) return
    close()
    edit({ status: s })
  }
  useEffect(() => {
    if (!editor) return
    editingUrl.current = location.href
    if (!dirty) return
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [editor, dirty])
  const readLocation = useEffectEvent(() => {
    if (editor && dirty && !window.confirm('저장하지 않은 변경사항이 있어요. 저장하지 않고 이동할까요?')) {
      history.pushState(null, '', editingUrl.current)
      return
    }
    setDirty(false)
    const next = readRoute(board, new URL(location.href).searchParams)
    as(next.actor)
    select(next.projectId)
    setView(next.view)
    setFilters(filterDefault)
    close()
    edit(next.editor)
  })
  useEffect(() => {
    try {
      const pref = JSON.parse(localStorage.getItem('fold.prefs') || '{}')
      setPrefs({
        theme: pref.theme === 'dark' ? 'dark' : 'light',
        compact: !!pref.compact,
        stars: Array.isArray(pref.stars) ? pref.stars : [],
      })
      markSeen(Number(localStorage.getItem('fold.seen') ?? 0))
    } catch {}
    markReady(true)
    window.addEventListener('popstate', readLocation)
    return () => window.removeEventListener('popstate', readLocation)
  }, [setPrefs])
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    if (ready)
      try {
        localStorage.setItem('fold.prefs', JSON.stringify({ theme, compact, stars }))
      } catch {}
  }, [theme, compact, stars, ready])
  useEffect(() => {
    document.title = project.name + ' · Fold'
  }, [project.name])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.isComposing || editor) return
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        show('search')
        return
      }
      if (e.key === 'Escape') {
        popup(null)
        mobileMenu(false)
        return
      }
      if (
        dialog ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        (e.target as HTMLElement)?.closest('input,textarea,select,[contenteditable]')
      )
        return
      if (e.key.toLowerCase() === 'c' && canEdit) {
        e.preventDefault()
        add('todo')
      }
      if (e.key === '?') show('help')
      if (/^[1-4]$/.test(e.key)) goView(views[Number(e.key) - 1][0])
    }
    function outside(e: PointerEvent) {
      if (!toolRef.current?.contains(e.target as Node)) popup(null)
    }
    window.addEventListener('keydown', key)
    window.addEventListener('pointerdown', outside)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('pointerdown', outside)
    }
  })
  async function move(t: Task, s: Status, beforeId: string | null = null) {
    const lane = board.tasks.filter((x) => x.projectId === t.projectId && x.status === t.status)
    const next = lane[lane.findIndex((item) => item.id === t.id) + 1]?.id ?? null
    try {
      await save({ type: 'move', id: t.id, status: s, version: t.version, beforeId })
      notice(
        s === t.status ? '작업 순서를 변경했습니다.' : '‘' + statusNames[s] + '’ 열로 이동했습니다.',
        () => {
          setToast(undefined)
          save({ type: 'move', id: t.id, version: t.version + 1, status: t.status, beforeId: next }).catch(
            (e) => notice(e.message),
          )
        },
      )
    } catch (e) {
      notice((e as Error).message)
    }
  }
  async function onSave(a: Action) {
    await save(a)
    if (a.type === 'create') {
      setFilters(filterDefault)
      notice('작업을 추가했습니다.')
    } else if (a.type === 'remove') notice('작업을 삭제했습니다.')
    else if (a.type === 'update') notice('변경사항을 저장했습니다.')
  }
  const listed = (p: Project, star = false) => (
    <button
      className={'sideItem projectLink ' + (!star && project.id === p.id ? 'current' : '')}
      key={p.id}
      onClick={() => goProject(p.id)}
    >
      <ProjectSymbol id={p.id} color={p.color} />
      <span>{p.name}</span>
    </button>
  )
  const isStar = stars.includes(project.id)
  const viewProps = { tasks, members: board.members, onOpen: open, onAdd: add, onMove: move, canEdit }
  const activeTask = editor?.task ? board.tasks.find((t) => t.id === editor.task?.id) : undefined
  return (
    <div className={'appShell ' + (compact ? 'compact ' : '') + (menu ? 'menuOpen' : '')}>
      {menu && <button aria-label="메뉴 닫기" className="scrim" onClick={() => mobileMenu(false)} />}
      <aside className="sidebar">
        <div className="brand">
          <button className="wordmark" aria-label="Fold 홈" onClick={() => goProject(board.projects[0].id)}>
            <Logo />
            Fold
          </button>
          <button
            className="mini collapseSide"
            aria-label="사이드바 접기"
            onClick={() => setPrefs({ compact: true })}
          >
            <PanelLeft size={18} />
          </button>
          <button className="mini mobileOnly" onClick={() => mobileMenu(false)} aria-label="모바일 메뉴 닫기">
            <X size={19} />
          </button>
        </div>
        <button className="searchStart" onClick={() => show('search')} aria-label="검색">
          <Search size={15} />
          검색<kbd>⌘ K</kbd>
        </button>
        <nav aria-label="워크스페이스 메뉴">
          <button className="sideItem" onClick={() => show('me')}>
            <CheckCircle2 />내 작업<span className="sideCount">{myTasks}</span>
          </button>
          <button className="sideItem" onClick={() => show('activity')}>
            <Bell />
            활동 기록{seen < board.revision && <i className="unread" />}
          </button>
          <button className="sideItem" onClick={() => show('members')}>
            <Users />팀 멤버
          </button>
        </nav>
        <div className="sideDivider" />
        <div className="projectsList">
          {stars.length > 0 && (
            <>
              <div className="navHead">즐겨찾기</div>
              {board.projects.filter((p) => stars.includes(p.id)).map((p) => listed(p, true))}
              <div style={{ height: 16 }} />
            </>
          )}
          <div className="navHead">
            <button
              aria-label="프로젝트 목록 펼치기"
              aria-expanded={section}
              onClick={() => setSection(!section)}
            >
              프로젝트{section ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            </button>
            <button
              className="mini"
              title="새 프로젝트"
              aria-label="새 프로젝트"
              onClick={() => show('create')}
            >
              <Plus size={17} />
            </button>
          </div>
          {section && board.projects.map((p) => listed(p))}
        </div>
        <div className="sideBottom">
          <button
            className="sideItem"
            onClick={() => setPrefs({ theme: theme === 'dark' ? 'light' : 'dark' })}
          >
            {theme === 'dark' ? <Sun /> : <Moon />}
            {theme === 'dark' ? '라이트 모드' : '다크 모드'}
          </button>
          <button className="sideItem" onClick={() => show('help')}>
            <Keyboard />
            단축키 안내<kbd>?</kbd>
          </button>
          <button className="user" onClick={() => show('profile')} aria-label={'데모 멤버 전환, ' + me.name}>
            <span className="avatarWrap">
              <img fetchPriority="low" decoding="async" src={me.avatar} className="avatar" alt="" />
              {connected && <i />}
            </span>
            <span className="rowText">
              <strong>{me.name}</strong>
              <small>{me.job}</small>
            </span>
            <ChevronsUpDown size={16} />
          </button>
        </div>
      </aside>
      <main className="main">
        <header className="topbar">
          <button
            className="mini expandSide"
            aria-label="사이드바 열기"
            onClick={() => {
              if (window.matchMedia('(max-width: 900px)').matches) mobileMenu(true)
              else setPrefs({ compact: false })
            }}
          >
            <PanelLeft size={19} />
          </button>
          <div className="crumb">
            <button onClick={() => show('projects')}>
              <Layers size={16} />
              프로젝트
            </button>
            <ChevronRight size={14} />
            <strong>{project.name}</strong>
            <button
              className={'mini favorite ' + (isStar ? 'saved' : '')}
              title="즐겨찾기"
              aria-label="프로젝트 즐겨찾기"
              aria-pressed={isStar}
              onClick={() =>
                setPrefs({ stars: isStar ? stars.filter((s) => s !== project.id) : [...stars, project.id] })
              }
            >
              <Star size={16} fill={isStar ? 'currentColor' : 'none'} />
            </button>
          </div>
          <div className="topActions">
            <button className="mini mobileOnly" aria-label="통합 검색" onClick={() => show('search')}>
              <Search size={17} />
            </button>
            <span
              className={'connection ' + (connected ? 'live' : '')}
              title={'접속 중인 멤버 ' + online.length + '명'}
            >
              {connected ? <i /> : <CloudOff size={14} />}
              {connected ? '실시간 동기화' : '연결 중'}
            </span>
            <a
              className="demoLink"
              href="/demo"
              aria-label="협업 체험"
              title="두 멤버의 화면으로 실시간 협업 체험"
            >
              <PanelsTopLeft size={15} />
              <span>협업 체험</span>
            </a>
            <button className="memberStrip" onClick={() => show('members')} aria-label="프로젝트 멤버">
              {board.members.slice(0, 4).map((m) => (
                <img
                  fetchPriority="low"
                  decoding="async"
                  key={m.id}
                  src={m.avatar}
                  className="avatar"
                  alt={m.name}
                />
              ))}
              {board.members.length > 4 && <span>+{board.members.length - 4}</span>}
            </button>
            <button className="outline" onClick={() => show('share')}>
              <UserRoundPlus size={15} />
              공유
            </button>
          </div>
        </header>
        <section className="landscape">
          <div className="heroContent">
            <div className="projectTitle">
              <h1>{project.name}</h1>
              <button
                title="프로젝트 설정"
                aria-label="프로젝트 설정"
                className="mini"
                onClick={() => show('settings')}
              >
                <Settings2 size={18} />
              </button>
            </div>
            <div className="progressInfo">
              <span className="projectProgress">
                <i style={{ width: progress + '%' }} />
              </span>
              <b>{progress}%</b>
              <i className="separator" />
              <span>
                작업 {total}개 중 {complete}개 완료
              </span>
            </div>
          </div>
        </section>
        <div className="tools">
          <div className="tabs" role="navigation" aria-label="보기 전환">
            {views.map(([id, title, Icon]) => (
              <button
                key={id}
                onClick={() => goView(id)}
                className={view === id ? 'tab selected' : 'tab'}
                aria-current={view === id ? 'page' : undefined}
              >
                <Icon size={16} />
                {title}
              </button>
            ))}
          </div>
          {view !== 'notes' && (
            <div className="toolBtns" ref={toolRef}>
              <button
                className={'lightBtn ' + (pop === 'filter' || filterCount ? 'on' : '')}
                aria-label="필터"
                aria-expanded={pop === 'filter'}
                onClick={() => popup(pop === 'filter' ? null : 'filter')}
              >
                <SlidersHorizontal size={16} />
                <span>필터</span>
                {!!filterCount && <b>{filterCount}</b>}
              </button>
              {view === 'board' && (
                <button
                  className={'lightBtn ' + (pop === 'sort' || sort !== 'manual' ? 'on' : '')}
                  aria-label="정렬"
                  aria-expanded={pop === 'sort'}
                  onClick={() => popup(pop === 'sort' ? null : 'sort')}
                >
                  <ArrowUpDown size={15} />
                  <span>정렬</span>
                </button>
              )}
              {canEdit ? (
                <button className="primary newTask" onClick={() => add('todo')} aria-label="작업 추가">
                  <Plus size={17} />
                  <span>작업 추가</span>
                </button>
              ) : (
                <span className="viewer">읽기 전용</span>
              )}
              {pop === 'sort' && (
                <div className="popover sortPopover">
                  {Object.entries(sortNames).map(([id, txt]) => (
                    <button
                      key={id}
                      onClick={() => {
                        setSort(id as SortMode)
                        popup(null)
                      }}
                    >
                      {txt}
                      {id === sort && <Check size={16} />}
                    </button>
                  ))}
                </div>
              )}
              {pop === 'filter' && (
                <div className="popover filterPopover">
                  <header>
                    필터<button onClick={() => setFilters(filterDefault)}>초기화</button>
                  </header>
                  {(
                    [
                      ['assignee', '담당자', board.members.map((m) => [m.id, m.name])],
                      ['label', '라벨', labels.map((l) => [l, l])],
                      ['priority', '우선순위', Object.entries(priorityNames)],
                      ['status', '상태', Object.entries(statusNames)],
                    ] as [keyof Filters, string, string[][]][]
                  ).map(([key, title, values]) => (
                    <label key={key}>
                      {title}
                      <select
                        value={filters[key]}
                        onChange={(e) => setFilters({ ...filters, [key]: e.target.value })}
                      >
                        <option value="">전체</option>
                        {values.map(([id, txt]) => (
                          <option key={id} value={id}>
                            {txt}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                  <button className="primary" onClick={() => popup(null)}>
                    결과 {tasks.length}개 보기
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
        {view !== 'notes' && filterCount > 0 && (
          <div className="chips">
            {Object.entries(filters)
              .filter(([, v]) => v)
              .map(([key, v]) => (
                <button key={key} onClick={() => setFilters({ ...filters, [key]: '' })}>
                  {key === 'assignee'
                    ? board.members.find((m) => m.id === v)?.name
                    : key === 'priority'
                      ? priorityNames[v as keyof typeof priorityNames]
                      : key === 'status'
                        ? statusNames[v as Status]
                        : v}
                  <X size={13} />
                </button>
              ))}
            <button onClick={() => setFilters(filterDefault)}>필터 초기화</button>
          </div>
        )}
        <div className={'workArea ' + view} key={project.id + view}>
          {view === 'board' ? (
            <Kanban {...viewProps} manual={sort === 'manual'} />
          ) : view === 'list' ? (
            <ListView {...viewProps} />
          ) : view === 'timeline' ? (
            <TimelineView {...viewProps} />
          ) : (
            <NotesView
              key={actor}
              onBoardEvent={onBoardEvent}
              project={project}
              actor={actor}
              canEdit={canEdit}
            />
          )}
        </div>
      </main>
      {dialog && (
        <Dialogs
          key={dialog}
          kind={dialog}
          actor={actor}
          board={board}
          project={project}
          online={online}
          open={open}
          panel={show}
          close={close}
          save={onSave}
          choose={goProject}
          changeMember={changeMember}
        />
      )}
      {editor && (
        <TaskEditor
          key={editor.task?.id ?? 'new'}
          board={board}
          project={project}
          actor={actor}
          deleted={!!editor.task && !activeTask}
          onDirtyChange={setDirty}
          task={activeTask ?? editor.task}
          initialStatus={editor.status}
          onClose={dismiss}
          onSave={onSave}
        />
      )}
      {toast && (
        <div key={toast.id} role="status" className="notice">
          {toast.text}
          {toast.undo && (
            <button onClick={toast.undo}>
              <Undo2 size={15} />
              실행 취소
            </button>
          )}
          <button onClick={() => setToast(undefined)} aria-label="알림 닫기">
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  )
}
export default function Workspace(props: WorkspaceProps) {
  const [cache] = useState(() => new QueryClient())
  return (
    <QueryClientProvider client={cache}>
      <WorkspaceShell {...props} />
    </QueryClientProvider>
  )
}
