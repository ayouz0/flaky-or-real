import type { Task } from '../src/store.ts'
import type { Api } from './api.ts'

type UiApi = Pick<Api, 'list' | 'create' | 'update' | 'remove' | 'vote'>

export function mount(root: HTMLElement, api: UiApi, debounceMs = 150) {
  root.innerHTML = `
    <h1>Tasks</h1>
    <form><label>New task <input name="title" required maxlength="80"></label><button>Add</button></form>
    <label>Search <input name="q" type="search"></label>
    <p role="status"></p><ul></ul>`
  const $ = <T extends Element>(selector: string) => root.querySelector<T>(selector)!
  const status = $<HTMLElement>('[role=status]')
  const list = $<HTMLUListElement>('ul')
  const search = $<HTMLInputElement>('[name=q]')

  function render(tasks: Task[]) {
    list.replaceChildren(...tasks.map(task => {
      const li = document.createElement('li')
      li.className = task.status
      const title = document.createElement('span')
      title.textContent = task.title
      const button = (label: string, run: () => Promise<unknown>) => {
        const b = document.createElement('button')
        b.textContent = label
        b.setAttribute('aria-label', `${label} ${task.title}`)
        b.onclick = () => act(run)
        return b
      }
      li.append(title,
        button(`+${task.votes}`, () => api.vote(task.id)),
        button('Done', () => api.update(task.id, { status: 'done' })),
        button('Delete', () => api.remove(task.id)))
      return li
    }))
    status.textContent = tasks.length === 1 ? '1 task' : `${tasks.length} tasks`
  }

  async function refresh() {
    render(await api.list(search.value ? `?q=${encodeURIComponent(search.value)}` : ''))
  }
  async function act(run: () => Promise<unknown>) {
    try { await run(); await refresh() } catch (e) { status.textContent = `Error: ${(e as Error).message}` }
  }

  $<HTMLFormElement>('form').onsubmit = e => {
    e.preventDefault()
    const input = $<HTMLInputElement>('[name=title]')
    const title = input.value
    input.value = ''
    void act(() => api.create({ title }))
  }
  let timer: ReturnType<typeof setTimeout>
  search.oninput = () => {
    clearTimeout(timer)
    timer = setTimeout(() => act(async () => {}), debounceMs)
  }
  return act(async () => {})
}
