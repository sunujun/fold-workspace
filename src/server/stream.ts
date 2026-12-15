type Channel = 'board' | 'notes'
export type SendEvent = (event: Uint8Array, snapshot?: () => Uint8Array, channel?: Channel) => void

const heartbeat = new TextEncoder().encode(': keepalive\n\n')

// Queue one frame and one replaceable snapshot per channel. For a stream of deltas the
// snapshot must contain every committed edit, including those skipped under pressure.
export function eventStream(signal: AbortSignal, listen: (send: SendEvent, close: () => void) => () => void) {
  let cleanup: () => void
  const pending = new Map<Channel, () => Uint8Array>()
  let missed = 0
  return new ReadableStream<Uint8Array>({
    start(controller) {
      if (signal.aborted) {
        controller.close()
        return
      }
      let closed = false
      function close() {
        if (closed) return
        cleanup()
        controller.close()
      }
      const timer = setInterval(() => {
        if (controller.desiredSize) controller.enqueue(heartbeat)
        else if (++missed >= 3) close()
      }, 20_000)
      const unsubscribe = listen((event, snapshot, channel = 'notes') => {
        if (closed) return
        if (controller.desiredSize && !pending.size) controller.enqueue(event)
        else pending.set(channel, snapshot ?? (() => event))
      }, close)
      cleanup = () => {
        if (closed) return
        closed = true
        pending.clear()
        clearInterval(timer)
        signal.removeEventListener('abort', close)
        unsubscribe()
      }
      signal.addEventListener('abort', close, { once: true })
    },
    pull(controller) {
      missed = 0
      for (const [channel, snapshot] of pending) {
        pending.delete(channel)
        controller.enqueue(snapshot())
        break
      }
    },
    cancel() {
      cleanup()
    },
  })
}
