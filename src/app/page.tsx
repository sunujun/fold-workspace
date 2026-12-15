import Workspace from '@/components/Workspace'
import { readBoard } from '@/server/store'

export const dynamic = 'force-dynamic'

type Query = Record<string, string | string[] | undefined>

export default async function Home({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams
  const route = new URLSearchParams()
  for (const key of ['p', 'task', 'as', 'view']) {
    const value = query[key]
    const first = Array.isArray(value) ? value[0] : value
    if (first) route.set(key, first)
  }
  return <Workspace initial={readBoard()} route={route.toString()} />
}
