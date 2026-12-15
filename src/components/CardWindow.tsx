'use client'
import { useCallback, useRef, type ReactNode } from 'react'
import { useVirtualizer, defaultRangeExtractor } from '@tanstack/react-virtual'
import type { Task } from '@/lib/model'

// Each column has independent item heights but all four share the board's scroll container.
export default function CardWindow({
  tasks,
  render,
  active,
}: {
  tasks: Task[]
  render: (task: Task) => ReactNode
  active?: Task
}) {
  const host = useRef<HTMLDivElement>(null)
  const moving = active ? tasks.findIndex((t) => t.id === active.id) : -1
  const itemKey = useCallback((i: number) => tasks[i].id, [tasks])
  const virtual = useVirtualizer<HTMLDivElement, HTMLDivElement>({
    count: tasks.length,
    getScrollElement: () => host.current?.closest<HTMLDivElement>('.workArea.board') ?? null,
    getItemKey: itemKey,
    estimateSize: (i) => 128 + (tasks[i].checks.length ? 27 : 0) + (tasks[i].cover ? 112 : 0),
    scrollMargin: 68,
    gap: 11,
    overscan: 5,
    initialRect: { width: 270, height: 800 },
    rangeExtractor: useCallback(
      (range: Parameters<typeof defaultRangeExtractor>[0]) => {
        const visible = defaultRangeExtractor(range)
        // The drag source must stay mounted when auto-scrolling past the viewport.
        if (moving >= 0 && !visible.includes(moving)) return [...visible, moving].sort((a, b) => a - b)
        return visible
      },
      [moving],
    ),
  })
  return (
    <div className="cardWindow" ref={host} style={{ height: virtual.getTotalSize() }}>
      {virtual.getVirtualItems().map((item) => (
        <div
          key={item.key}
          className="windowItem"
          ref={virtual.measureElement}
          data-index={item.index}
          style={{ transform: 'translateY(' + (item.start - virtual.options.scrollMargin) + 'px)' }}
        >
          {render(tasks[item.index])}
        </div>
      ))}
    </div>
  )
}
