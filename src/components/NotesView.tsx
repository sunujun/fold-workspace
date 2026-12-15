'use client'

import { memo, useDeferredValue, useEffect, useRef, useState } from 'react'
import { EditorState } from '@codemirror/state'
import { EditorView, keymap, placeholder } from '@codemirror/view'
import { defaultKeymap } from '@codemirror/commands'
import { markdown } from '@codemirror/lang-markdown'
import { defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { yCollab, ySyncAnnotation, yUndoManagerKeymap } from 'y-codemirror.next'
import * as Y from 'yjs'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {
  Bold,
  CloudCheck,
  CloudOff,
  CodeXml,
  Columns2,
  Eye,
  Heading2,
  Italic,
  Link2,
  List,
  ListChecks,
  LoaderCircle,
  PenLine,
  Quote,
  RefreshCw,
} from 'lucide-react'
import type { Project } from '@/lib/model'
import styles from './NotesView.module.css'

type Props = {
  project: Project
  actor: string
  canEdit: boolean
  room?: string
  compact?: boolean
  onBoardEvent?: (event: MessageEvent<string> | null) => void
}
type SaveState = 'saved' | 'sending' | 'error'
type Connection = 'connecting' | 'connected' | 'offline'
type Mode = 'edit' | 'split' | 'preview'

function decode(value: string) {
  return Uint8Array.from(atob(value), (c) => c.charCodeAt(0))
}

function encode(bytes: Uint8Array) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(binary)
}

// Only unacknowledged operations are retained, scoped to the tab, actor, project and room.
function noteSession(
  { project, actor, canEdit, room }: { project: string; actor: string; canEdit: boolean; room?: string },
  onReady: (doc: Y.Doc) => void,
  onConnection: (value: Connection) => void,
  onSave: (value: SaveState) => void,
  onError: (description: string) => void,
  onBoardEvent?: Props['onBoardEvent'],
) {
  const doc = new Y.Doc()
  const params = new URLSearchParams({ actor, project })
  if (room) params.set('room', room)
  const saveUrl = room ? '/api/notes?' + new URLSearchParams({ room }) : '/api/notes'
  const key = 'fold:notes:' + params
  const subscription = new URLSearchParams(params)
  if (onBoardEvent) subscription.set('client', crypto.randomUUID())
  const queue: Uint8Array[] = []
  const batchDelay = 180
  let stream: EventSource | null = null
  let loaded = false
  let disposed = false
  let connected = false
  let inFlightCount = 0
  let attempt = 0
  let encoded: string | undefined
  let draftTimer: ReturnType<typeof setTimeout> | undefined
  let reconnectDelay = 1000
  let retryDelay = 1500
  let saveTimer: ReturnType<typeof setTimeout> | undefined
  let connectTimer: ReturnType<typeof setTimeout>

  function store(update: string | null) {
    try {
      if (update) sessionStorage.setItem(key, update)
      else sessionStorage.removeItem(key)
    } catch {
      // The in-memory queue also works with browser storage disabled.
    }
  }

  function savedDraft() {
    try {
      return sessionStorage.getItem(key)
    } catch {
      return null
    }
  }

  // Save the first edit immediately, then share a single encoding across storage and POST.
  function checkpoint() {
    clearTimeout(draftTimer)
    draftTimer = undefined
    if (!queue.length) return
    if (!encoded) {
      encoded = encode(queue.length === 1 ? queue[0] : Y.mergeUpdates(queue))
      store(encoded)
    }
    return encoded
  }

  async function flush(leaving = false) {
    clearTimeout(saveTimer)
    saveTimer = undefined
    const update = checkpoint()
    if (!update || (inFlightCount && (!leaving || queue.length === inFlightCount))) return
    // On navigation we cannot wait for the first POST to settle. Yjs accepts duplicate
    // operations, so the final request can carry the whole unacknowledged batch.
    const request = ++attempt
    const count = queue.length
    inFlightCount = count
    const body = JSON.stringify({ actor, project, update })
    let retryable = true
    let message = '저장하지 못했습니다.'
    if (!disposed) onSave('sending')
    try {
      const response = await fetch(saveUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        keepalive: body.length < 60_000,
        signal: AbortSignal.timeout(15_000),
      })
      retryable = response.status >= 500 || response.status === 429
      const result = await response.json()
      if (request !== attempt) return
      if (!response.ok || !result.ok) {
        if (response.status === 400 && queue.length > count) {
          inFlightCount = 0
          return void flush()
        }
        message = result.error || message
        throw new Error(message)
      }
    } catch {
      if (request !== attempt) return
      inFlightCount = 0
      if (!disposed) {
        onError(message)
        onSave('error')
        if (retryable) {
          saveTimer = setTimeout(flush, retryDelay)
          retryDelay = Math.min(30000, retryDelay * 2)
        }
      }
      return
    }
    inFlightCount = 0
    retryDelay = 1500
    queue.splice(0, count)
    encoded = undefined
    if (queue.length) return void flush()
    // A replacement editor may already own this key after navigation.
    if (!disposed || savedDraft() === update) store(null)
    if (!disposed) onSave('saved')
  }

  function enqueue(bytes: Uint8Array) {
    queue.push(bytes)
    encoded = undefined
    if (queue.length === 1) checkpoint()
    else if (!draftTimer) draftTimer = setTimeout(checkpoint, batchDelay)
    if (!inFlightCount && !saveTimer) {
      onSave('sending')
      saveTimer = setTimeout(flush, batchDelay)
    }
  }

  function disconnect() {
    stream?.close()
    stream = null
    connected = false
    onBoardEvent?.(null)
    onConnection('offline')
    clearTimeout(connectTimer)
    connectTimer = setTimeout(connect, reconnectDelay)
    reconnectDelay = Math.min(30000, reconnectDelay * 2)
  }

  function connect() {
    clearTimeout(connectTimer)
    stream?.close()
    onConnection('connecting')
    const source = new EventSource('/api/notes?' + subscription)
    stream = source
    if (onBoardEvent) {
      source.addEventListener('board', (event) => {
        if (!disposed && source === stream) onBoardEvent(event)
      })
    }
    source.onerror = () => {
      if (!disposed && source === stream) disconnect()
    }
    source.onmessage = (event) => {
      if (disposed || source !== stream) return
      try {
        const { update } = JSON.parse(event.data)
        Y.applyUpdate(doc, decode(update), 'remote')
      } catch {
        disconnect()
        return
      }
      if (!connected) {
        connected = true
        reconnectDelay = 1000
        onConnection('connected')
      }
      if (!loaded) {
        loaded = true
        const draft = canEdit && savedDraft()
        if (draft) {
          try {
            const bytes = decode(draft)
            Y.applyUpdate(doc, bytes, 'remote')
            enqueue(bytes)
          } catch {
            store(null)
          }
        }
        onReady(doc)
      }
    }
  }

  if (canEdit)
    doc.on('update', (bytes, origin) => {
      if (origin !== 'remote') enqueue(bytes)
    })
  connect()
  const retry = () => {
    if (!connected) connect()
    void flush()
  }
  const leave = () => void flush(true)
  window.addEventListener('online', retry)
  window.addEventListener('pagehide', leave)
  return {
    retry,
    close() {
      disposed = true
      stream?.close()
      onBoardEvent?.(null)
      clearTimeout(connectTimer)
      window.removeEventListener('online', retry)
      window.removeEventListener('pagehide', leave)
      leave()
      doc.destroy()
    },
  }
}

const tools = [
  { name: '제목', icon: Heading2, prefix: '## ', sample: '제목' },
  { name: '굵게', icon: Bold, prefix: '**', suffix: '**', sample: '굵은 글씨' },
  { name: '기울임', icon: Italic, prefix: '*', suffix: '*', sample: '기울임' },
  { name: '목록', icon: List, prefix: '- ', sample: '항목' },
  { name: '체크리스트', icon: ListChecks, prefix: '- [ ] ', sample: '할 일' },
  { name: '인용', icon: Quote, prefix: '> ', sample: '인용문' },
  { name: '코드', icon: CodeXml, prefix: '`', suffix: '`', sample: '코드' },
  { name: '링크', icon: Link2, prefix: '[', suffix: '](https://)', sample: '링크' },
]

function format(view: EditorView, tool: (typeof tools)[number]) {
  const { state } = view
  const { from, to } = state.selection.main
  const { prefix, suffix, sample } = tool
  const selected = state.sliceDoc(from, to)
  const unwrap =
    suffix === prefix &&
    from >= prefix.length &&
    state.sliceDoc(from - prefix.length, from) === prefix &&
    state.sliceDoc(to, to + prefix.length) === prefix
  if (unwrap) {
    const anchor = from - prefix.length
    view.dispatch({
      changes: [
        { from: anchor, to: from },
        { from: to, to: to + prefix.length },
      ],
      selection: { anchor, head: anchor + selected.length },
      scrollIntoView: true,
    })
  } else if (suffix) {
    const text = selected || sample
    const start = from + prefix.length
    const link = suffix.startsWith('](')
    const anchor = link ? start + text.length + 2 : start
    const head = link ? anchor + 'https://'.length : start + text.length
    view.dispatch({
      changes: { from, to, insert: prefix + text + suffix },
      selection: { anchor, head },
      scrollIntoView: true,
    })
  } else {
    const line = state.doc.lineAt(from)
    const last = state.doc.lineAt(to > from ? to - 1 : to)
    const lines = state.sliceDoc(line.from, last.to).split('\n')
    const remove = lines.every((text) => text.startsWith(prefix))
    const insert = lines.map((text) => (remove ? text.slice(prefix.length) : prefix + text)).join('\n')
    view.dispatch({
      changes: { from: line.from, to: last.to, insert },
      selection: { anchor: line.from + insert.length },
      scrollIntoView: true,
    })
  }
  view.focus()
  return true
}

const modes = [
  { id: 'edit', icon: PenLine, label: '편집' },
  { id: 'split', icon: Columns2, label: '분할 보기' },
  { id: 'preview', icon: Eye, label: '미리보기' },
] as const

const Preview = memo(function Preview({ markdown }: { markdown: string }) {
  return markdown ? (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      skipHtml
      components={{
        a: ({ href, children }) => (
          <a href={href} rel="noopener noreferrer" target="_blank">
            {children}
          </a>
        ),
      }}
    >
      {markdown}
    </ReactMarkdown>
  ) : (
    <p className={styles.placeholder}>아직 작성한 내용이 없습니다.</p>
  )
})

function LivePreview({ doc }: { doc: Y.Doc }) {
  const content = doc.getText('content')
  const [text, setText] = useState(() => content.toString())
  useEffect(() => {
    const refresh = () => setText(content.toString())
    content.observe(refresh)
    refresh()
    return () => content.unobserve(refresh)
  }, [content])
  const markdown = useDeferredValue(text)
  return <Preview markdown={markdown} />
}

export default function NotesView(props: Props) {
  return (
    <Note
      key={JSON.stringify([
        props.project.id,
        props.actor,
        props.canEdit,
        props.room,
        Boolean(props.onBoardEvent),
      ])}
      {...props}
    />
  )
}

function Note({ project, actor, canEdit, room, compact = false, onBoardEvent }: Props) {
  const [doc, setDoc] = useState<Y.Doc | null>(null)
  const [save, setSave] = useState<SaveState>('saved')
  const [error, setError] = useState('')
  const [limit, setLimit] = useState(false)
  const [connection, setConnection] = useState<Connection>('connecting')
  const [mode, setMode] = useState<Mode>('split')
  const [narrow, setNarrow] = useState(false)
  const root = useRef<HTMLElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const editor = useRef<EditorView | null>(null)
  const retry = useRef<() => void>(null)
  const boardListener = useRef(onBoardEvent)
  const watchBoard = Boolean(onBoardEvent)
  const editOnly = compact || (mode === 'split' && narrow)
  const current = canEdit ? (editOnly ? 'edit' : mode) : 'preview'

  useEffect(() => {
    boardListener.current = onBoardEvent
  }, [onBoardEvent])

  useEffect(() => {
    const session = noteSession(
      { project: project.id, actor, canEdit, room },
      setDoc,
      setConnection,
      setSave,
      setError,
      watchBoard ? (event) => boardListener.current?.(event) : undefined,
    )
    retry.current = session.retry
    return () => session.close()
  }, [project.id, actor, canEdit, room, watchBoard])

  useEffect(() => {
    if (compact || !root.current || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => setNarrow(entry.contentRect.width < 760))
    observer.observe(root.current)
    return () => observer.disconnect()
  }, [compact])

  useEffect(() => {
    if (!doc || !host.current || !canEdit) return
    const content = doc.getText('content')
    const undoManager = new Y.UndoManager(content)
    const view = new EditorView({
      parent: host.current,
      doc: content.toString(),
      extensions: [
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({
          'aria-label': '프로젝트 노트 편집',
          'aria-multiline': 'true',
          lang: 'ko',
        }),
        placeholder('회의 내용이나 팀에 공유할 내용을 작성하세요.'),
        EditorState.transactionFilter.of((transaction) => {
          if (!transaction.docChanged || transaction.annotation(ySyncAnnotation)) return transaction
          const tooLong =
            transaction.newDoc.length > 50_000 &&
            transaction.newDoc.length > transaction.startState.doc.length
          setLimit(tooLong)
          return tooLong ? [] : transaction
        }),
        markdown(),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        keymap.of([
          { key: 'Mod-b', run: (view) => format(view, tools[1]) },
          { key: 'Mod-i', run: (view) => format(view, tools[2]) },
          ...yUndoManagerKeymap,
          ...defaultKeymap,
        ]),
        yCollab(content, null, { undoManager }),
      ],
    })
    editor.current = view
    return () => {
      editor.current = null
      view.destroy()
      undoManager.destroy()
    }
  }, [doc, canEdit])

  useEffect(() => {
    editor.current?.requestMeasure()
  }, [current, compact])

  const offline = connection === 'offline'
  const failed = save === 'error'
  const busy = connection === 'connecting' || save === 'sending'
  const status = offline
    ? '연결 끊김'
    : failed
      ? error
      : connection === 'connecting'
        ? '연결 중'
        : save === 'sending'
          ? '저장 중'
          : canEdit
            ? '저장됨'
            : '읽기 전용'
  const Icon = failed || offline ? CloudOff : busy ? LoaderCircle : CloudCheck
  return (
    <section ref={root} className={styles.notes} data-compact={compact} aria-label={project.name + ' 노트'}>
      <div className={styles.toolbar}>
        {canEdit && current !== 'preview' && (
          <div className={styles.format} role="group" aria-label="마크다운 서식">
            {(compact ? tools.slice(0, 5) : tools).map((tool) => (
              <button
                type="button"
                key={tool.name}
                aria-label={tool.name}
                title={tool.name}
                disabled={!doc}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => editor.current && format(editor.current, tool)}
              >
                <tool.icon size={16} aria-hidden />
              </button>
            ))}
          </div>
        )}
        <div className={styles.actions}>
          <span role="status" className={styles.sync} data-error={failed || offline} title={status}>
            <Icon size={15} aria-hidden className={busy && !failed && !offline ? styles.spin : undefined} />
            <span>{status}</span>
          </span>
          {(offline || failed) && (
            <button type="button" className={styles.retry} onClick={() => retry.current?.()}>
              <RefreshCw size={13} aria-hidden />
              다시 시도
            </button>
          )}
          {canEdit && !compact && (
            <div className={styles.modes} role="group" aria-label="노트 보기 방식">
              {modes.map(({ id, icon: ModeIcon, label }) =>
                narrow && id === 'split' ? null : (
                  <button
                    key={id}
                    type="button"
                    title={label}
                    aria-label={label}
                    aria-pressed={id === current}
                    onClick={() => setMode(id)}
                  >
                    <ModeIcon size={15} aria-hidden />
                  </button>
                ),
              )}
            </div>
          )}
        </div>
      </div>
      {limit && (
        <div role="alert" className={styles.limit}>
          노트는 50,000자까지 입력할 수 있습니다.
        </div>
      )}
      {!doc && (
        <div className={styles.loading}>
          {offline ? '노트를 불러오지 못했습니다.' : '노트를 불러오는 중입니다.'}
        </div>
      )}
      {doc && (
        <div className={styles.body} data-mode={current}>
          {canEdit && <div ref={host} className={styles.editor} hidden={current === 'preview'} />}
          {current !== 'edit' && (
            <article className={styles.preview} aria-label="노트 미리보기" tabIndex={0}>
              <LivePreview doc={doc} />
            </article>
          )}
        </div>
      )}
    </section>
  )
}
