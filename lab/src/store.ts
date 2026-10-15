export type Status = 'todo' | 'doing' | 'done'
export type Task = { id: number; title: string; priority: number; status: Status; tags: string[]; votes: number; createdAt: number }
export type Query = { status?: string; tag?: string; q?: string; sort?: string; page?: number; limit?: number }

export class HttpError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

export const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms))

// Storage with variable latency, like a real disk or database.
const DISK_MS = Number(process.env.DISK_MS ?? 24)
const readDisk = () => sleep(Math.random() * DISK_MS)
const writeDisk = () => sleep(Math.random() * DISK_MS / 4)

export class Store {
  tasks = new Map<number, Task>()
  events: string[] = []
  nextId = 1

  async create(input: Partial<Task>): Promise<Task> {
    const title = String(input.title ?? '').trim()
    if (!title) throw new HttpError(400, 'title is required')
    if (title.length > 80) throw new HttpError(400, 'title is too long')
    const priority = input.priority ?? 3
    if (!Number.isInteger(priority) || priority < 1 || priority > 5) throw new HttpError(400, 'priority must be 1-5')
    const task: Task = { id: this.nextId++, title, priority, status: input.status ?? 'todo', tags: input.tags ?? [], votes: 0, createdAt: Date.now() }
    this.tasks.set(task.id, task)
    this.emit(`created:${task.id}`)
    return { ...task }
  }

  get(id: number): Task {
    const task = this.tasks.get(id)
    if (!task) throw new HttpError(404, `task ${id} not found`)
    return { ...task }
  }

  list(query: Query = {}): Task[] {
    let out = [...this.tasks.values()]
    if (query.status) out = out.filter(t => t.status === query.status)
    if (query.tag) out = out.filter(t => t.tags.includes(query.tag!))
    if (query.q) out = out.filter(t => t.title.toLowerCase().includes(query.q!.toLowerCase()))
    if (query.sort === 'priority') out.sort((a, b) => b.priority - a.priority)
    if (query.sort === 'title') out.sort((a, b) => a.title.localeCompare(b.title))
    if (query.sort === 'votes') out.sort((a, b) => b.votes - a.votes)
    const limit = query.limit ?? 50
    const start = ((query.page ?? 1) - 1) * limit
    return out.slice(start, start + limit).map(t => ({ ...t }))
  }

  async update(id: number, patch: Partial<Task>): Promise<Task> {
    this.get(id)
    await readDisk()
    const next = { ...this.get(id), ...patch, id }
    this.tasks.set(id, next)
    this.emit(`updated:${id}`)
    return { ...next }
  }

  async vote(id: number): Promise<number> {
    await readDisk()
    const votes = this.get(id).votes
    await writeDisk()
    this.tasks.get(id)!.votes = votes + 1
    return votes + 1
  }

  async addTag(id: number, tag: string): Promise<string[]> {
    await readDisk()
    const tags = this.get(id).tags
    await writeDisk()
    this.tasks.get(id)!.tags = [...tags, tag]
    return [...tags, tag]
  }

  async remove(id: number): Promise<void> {
    this.get(id)
    await readDisk()
    this.tasks.delete(id)
    this.emit(`removed:${id}`)
  }

  stats() {
    const all = [...this.tasks.values()]
    const done = all.filter(t => t.status === 'done').length
    return { total: all.length, done, percent: all.length ? Math.round(done / all.length * 100) : 0 }
  }

  // Events are delivered in the background.
  private emit(event: string) {
    void readDisk().then(() => this.events.push(event))
  }
}
