// @vitest-environment jsdom
import { expect, test } from 'vitest'
import { mount } from '../web/ui.ts'
import { fakeApi, sleep } from './helpers.ts'

const setup = async (latencyMs: number, titles: string[] = []) => {
  const api = fakeApi(undefined, latencyMs)
  for (const title of titles) await api.store.create({ title })
  const root = document.body.appendChild(document.createElement('main'))
  await mount(root, api, 20)
  return { api, root, status: () => root.querySelector('[role=status]')!.textContent }
}
const click = (root: HTMLElement, label: string) => root.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!.click()
const submit = (root: HTMLElement, title: string) => {
  root.querySelector<HTMLInputElement>('[name=title]')!.value = title
  root.querySelector('form')!.requestSubmit()
}

test('a double click on vote counts twice', async () => {
  const ui = await setup(10, ['Movie pick'])
  click(ui.root, '+0 Movie pick')
  click(ui.root, '+0 Movie pick')
  await sleep(90)
  expect(ui.api.store.get(1).votes).toBe(2)
  expect(ui.root.querySelector('li button')!.textContent).toBe('+2')
})

