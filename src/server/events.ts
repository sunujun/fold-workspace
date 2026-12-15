import { workspace } from './rooms'
import { eventStream, type SendEvent } from './stream'

const encoder = new TextEncoder()
export function broadcast(revision: number, room?: string) {
  const presence = workspace(room)
  presence.revision = revision
  const online = [...new Set(Array.from(presence.clients.values(), (client) => client.actor))]
  const message = `data: ${JSON.stringify({ revision, online })}\n\n`
  for (const client of presence.clients.values()) client.send(message)
}

// A note editor can register its existing stream here instead of using a second HTTP connection.
export function listenBoard(
  actor: string,
  clientId: string,
  revision: number,
  room: string | undefined,
  send: SendEvent,
  close: () => void,
  named = false,
) {
  const presence = workspace(room)
  let previous = ''
  const client = {
    actor,
    send(data: string) {
      if (previous === data) return
      previous = data
      send(encoder.encode(named ? 'event: board\n' + data : data), undefined, 'board')
    },
    close,
  }
  const replaced = presence.clients.get(clientId)
  presence.clients.set(clientId, client)
  replaced?.close()
  broadcast(revision, room)
  return () => {
    if (presence.clients.get(clientId) !== client) return
    presence.lastUsed = Date.now()
    presence.clients.delete(clientId)
    broadcast(presence.revision, room)
  }
}

export function subscribe(
  actor: string,
  clientId: string,
  revision: number,
  signal: AbortSignal,
  room?: string,
) {
  return eventStream(signal, (send, close) => listenBoard(actor, clientId, revision, room, send, close))
}
