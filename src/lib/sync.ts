'use client'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { Board, Action } from './model'
import { applyAction } from './reducer'

export function useWorkspace(initial: Board, actor: string, room?: string, viaNotes = false) {
  const key = useMemo(() => ['board', room ?? 'workspace'], [room])
  const endpoint = room ? '/api/board?' + new URLSearchParams({ room }) : '/api/board'
  const cache = useQueryClient()
  const saving = useRef(false)
  const newest = useRef(initial.revision)
  const [online, setOnline] = useState<string[]>([])
  const [connected, setConnected] = useState(false)
  const { data: board } = useQuery<Board, Error, Board>({
    queryKey: key,
    initialData: initial,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: 2,
    queryFn: async ({ signal }) => {
      const r = await fetch(endpoint, { cache: 'no-store', signal })
      if (!r.ok) throw Error('작업을 불러오지 못했어요.')
      const next: Board = await r.json()
      const local = cache.getQueryData<Board>(key)
      return local && (saving.current || local.revision > next.revision) ? local : next
    },
  })
  const onBoardEvent = useCallback(
    (event: MessageEvent<string> | null) => {
      if (!event) {
        setConnected(false)
        setOnline([])
        return
      }
      const { revision, online } = JSON.parse(event.data)
      setConnected(true)
      setOnline(online)
      newest.current = revision
      if (!saving.current && revision > (cache.getQueryData<Board>(key)?.revision ?? -1))
        void cache.invalidateQueries({ queryKey: key })
    },
    [cache, key],
  )
  useEffect(() => {
    // A document stream also carries named board events. Do not reserve a second
    // HTTP/1.1 connection for every notes tab.
    if (viaNotes) return
    const client = crypto.randomUUID()
    const params = new URLSearchParams({ actor, client })
    if (room) params.set('room', room)
    const url = '/api/events?' + params
    let stream: EventSource
    let timer: ReturnType<typeof setTimeout> | undefined
    let delay = 1000
    let disposed = false
    const refresh = () => {
      if (!saving.current) void cache.invalidateQueries({ queryKey: key })
    }
    function connect() {
      clearTimeout(timer)
      stream?.close()
      const source = new EventSource(url)
      stream = source
      source.onmessage = (event) => {
        if (disposed || stream !== source) return
        delay = 1000
        onBoardEvent(event)
      }
      source.onerror = () => {
        if (disposed || stream !== source) return
        onBoardEvent(null)
        // A CONNECTING stream retries by itself. A terminal response needs a fresh EventSource.
        if (source.readyState === EventSource.CLOSED) {
          clearTimeout(timer)
          timer = setTimeout(connect, delay)
          delay = Math.min(30000, delay * 2)
        }
      }
    }
    function resume() {
      if (stream.readyState === EventSource.CLOSED) connect()
      refresh()
    }
    connect()
    window.addEventListener('online', resume)
    window.addEventListener('focus', resume)
    return () => {
      disposed = true
      clearTimeout(timer)
      stream.close()
      onBoardEvent(null)
      window.removeEventListener('online', resume)
      window.removeEventListener('focus', resume)
    }
  }, [actor, cache, key, room, viaNotes, onBoardEvent])
  async function save(action: Action) {
    if (saving.current) throw Error('앞선 작업을 저장 중입니다. 잠시 후 다시 시도해 주세요.')
    saving.current = true
    await cache.cancelQueries({ queryKey: key })
    const old = cache.getQueryData<Board>(key) ?? initial
    try {
      const optimistic = applyAction(old, actor, action, new Date().toISOString())
      cache.setQueryData(key, optimistic)
      const r = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ actor, action }),
        signal: AbortSignal.timeout(12000),
      })
      const result = await r.json()
      if (!r.ok) throw new Error(result.error ?? '변경 내용을 저장하지 못했어요.')
      cache.setQueryData(key, result)
    } catch (error) {
      cache.setQueryData(key, old)
      saving.current = false
      void cache.invalidateQueries({ queryKey: key })
      if (error instanceof TypeError || error instanceof DOMException)
        throw Error('저장하지 못했어요. 연결을 확인하고 다시 시도해 주세요.')
      throw error
    } finally {
      saving.current = false
      if (newest.current > (cache.getQueryData<Board>(key)?.revision ?? -1))
        void cache.invalidateQueries({ queryKey: key })
    }
  }
  return { board: board ?? initial, online, connected, save, onBoardEvent }
}
