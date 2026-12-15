export const statuses = ['todo', 'doing', 'review', 'done'] as const
export type Status = (typeof statuses)[number]
export type Priority = 'urgent' | 'high' | 'medium' | 'low' | 'none'
export type Role = 'owner' | 'editor' | 'viewer'
export type Member = { id: string; name: string; avatar: string; job: string }
export type Comment = { id: string; author: string; text: string; at: string }
export type Check = { id: string; text: string; done: boolean }
export type Project = { id: string; name: string; color: string; prefix: string; roles: Record<string, Role> }
export type Task = {
  id: string
  projectId: string
  code: string
  title: string
  description: string
  status: Status
  priority: Priority
  label: string
  assignee: string
  start: string
  due: string
  cover: string
  checks: Check[]
  comments: Comment[]
  version: number
}
export type Activity = {
  id: string
  actor: string
  projectId: string
  taskId: string
  text: string
  at: string
}
export type Board = {
  revision: number
  members: Member[]
  projects: Project[]
  tasks: Task[]
  activity: Activity[]
}
export type TaskFields = Omit<Task, 'id' | 'projectId' | 'code' | 'comments' | 'version'>
export type Action =
  | { type: 'create'; projectId: string; id: string; fields: TaskFields }
  | { type: 'update'; id: string; version: number; fields: Partial<TaskFields> }
  | { type: 'move'; id: string; version: number; status: Status; beforeId: string | null }
  | { type: 'remove'; id: string; version: number }
  | { type: 'comment'; id: string; text: string }
  | { type: 'project'; id: string; name: string; color: string; prefix: string }
  | { type: 'rename'; projectId: string; name: string; color: string }
  | { type: 'role'; projectId: string; memberId: string; role: 'viewer' | 'editor' }
