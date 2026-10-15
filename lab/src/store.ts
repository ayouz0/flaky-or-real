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

