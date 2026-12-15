import { workspace } from './rooms'

export function broadcast(revision: number, room?: string) {
  const presence = workspace(room)
  presence.revision = revision
  const online = [...new Set(Array.from(presence.clients.values(), (client) => client.actor))]
  const message = `data: ${JSON.stringify({ revision, online })}\n\n`
  for (const client of presence.clients.values()) client.send(message)
}

export function subscribe(
  actor: string,
  clientId: string,
  revision: number,
  signal: AbortSignal,
  room?: string,
) {
  const presence = workspace(room)
  const encoder = new TextEncoder()
  let cancel: () => void
  return new ReadableStream<Uint8Array>({
    start(controller) {
      if (signal.aborted) {
        controller.close()
        return
      }
      let closed = false
      let previous = ''
      const keepalive = setInterval(() => controller.enqueue(encoder.encode(': keepalive\n\n')), 20_000)
      const client = {
        actor,
        send(data: string) {
          if (previous === data) return
          previous = data
          controller.enqueue(encoder.encode(data))
        },
        close() {
          if (closed) return
          cancel()
          controller.close()
        },
      }
      cancel = () => {
        closed = true
        clearInterval(keepalive)
        signal.removeEventListener('abort', client.close)
        if (presence.clients.get(clientId) === client) {
          presence.lastUsed = Date.now()
          presence.clients.delete(clientId)
          broadcast(presence.revision, room)
        }
      }
      signal.addEventListener('abort', client.close, { once: true })
      const replaced = presence.clients.get(clientId)
      presence.clients.set(clientId, client)
      replaced?.close()
      broadcast(revision, room)
    },
    cancel() {
      cancel()
    },
  })
}
