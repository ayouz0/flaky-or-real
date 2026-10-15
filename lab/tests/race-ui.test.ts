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

test('two quick submits both show up', async () => {
  const ui = await setup(20)
  submit(ui.root, 'Buy stamps')
  submit(ui.root, 'Post letter')
  await sleep(90)
  expect(ui.status()).toBe('2 tasks')
})

test('the latest search wins', async () => {
  const ui = await setup(60, ['Read novel', 'Read paper'])
  const search = ui.root.querySelector<HTMLInputElement>('[name=q]')!
  for (const q of ['novel', 'paper']) {
    search.value = q
    search.dispatchEvent(new Event('input'))
    await sleep(22)
  }
  await sleep(120)
  expect([...ui.root.querySelectorAll('li span')].map(s => s.textContent)).toEqual(['Read paper'])
})

test('done then delete leaves an empty list', async () => {
  const ui = await setup(15, ['Return books'])
  click(ui.root, 'Done Return books')
  click(ui.root, 'Delete Return books')
  await sleep(90)
  expect(ui.status()).toBe('0 tasks')
  expect(ui.root.textContent).not.toContain('Error')
})
