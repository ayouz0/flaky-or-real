// @vitest-environment jsdom
import { expect, test } from 'vitest'
import { mount } from '../web/ui.ts'
import { fakeApi, sleep } from './helpers.ts'

const setup = async (latencyMs: number, titles: string[] = []) => {
  const api = fakeApi(undefined, latencyMs)
  for (const title of titles) await api.store.create({ title })
  const root = document.body.appendChild(document.createElement('main'))
  await mount(root, api)
  return { api, root, items: () => [...root.querySelectorAll('li span')].map(s => s.textContent), status: () => root.querySelector('[role=status]')!.textContent }
}
const type = (root: HTMLElement, name: string, value: string) => {
  const input = root.querySelector<HTMLInputElement>(`[name=${name}]`)!
  input.value = value
  input.dispatchEvent(new Event('input'))
}
const click = (root: HTMLElement, label: string) => root.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!.click()

test('search results appear after the debounce', async () => {
  const ui = await setup(20, ['Buy milk', 'Walk the dog', 'Call mom'])
  type(ui.root, 'q', 'milk')
  await sleep(165)
  expect(ui.items()).toEqual(['Buy milk'])
  expect(ui.status()).toBe('1 task')
})

