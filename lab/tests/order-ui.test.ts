// @vitest-environment jsdom
import { expect, onTestFinished, test } from 'vitest'
import { mount } from '../web/ui.ts'
import { fakeApi, sleep } from './helpers.ts'

// Shared client and document: some tests clean up after themselves, some forget.
const shared = fakeApi()
const mountInto = async (api: ReturnType<typeof fakeApi>, cleanUp = false) => {
  const root = document.body.appendChild(document.createElement('section'))
  if (cleanUp) onTestFinished(() => root.remove())
  await mount(root, api)
  return root
}

test('adding the first task shows one task', async () => {
  const root = await mountInto(shared, true)
  root.querySelector<HTMLInputElement>('[name=title]')!.value = 'Milk carton'
  root.querySelector('form')!.requestSubmit()
  await sleep(5)
  expect(root.querySelector('[role=status]')!.textContent).toBe('1 task')
})

test('a seeded idea can be voted on', async () => {
  await shared.store.create({ title: 'Seeded idea' })
  const root = await mountInto(shared, true)
  root.querySelector<HTMLButtonElement>('[aria-label="+0 Seeded idea"]')!.click()
  await sleep(40)
  expect(root.querySelector('[aria-label="+1 Seeded idea"]')).not.toBeNull()
})

test('the milk task can be marked done', async () => {
  const root = await mountInto(shared, true)
  const done = root.querySelector<HTMLButtonElement>('[aria-label="Done Milk carton"]')
  expect(done).not.toBeNull()
  done!.click()
  await sleep(40)
  expect(shared.store.list({ status: 'done' }).map(t => t.title)).toEqual(['Milk carton'])
})

test('the page lists two errands', async () => {
  const api = fakeApi()
  for (const title of ['Errand one', 'Errand two']) await api.store.create({ title })
  await mountInto(api)
  expect(document.querySelectorAll('li')).toHaveLength(2)
})

test('the page lists one chore', async () => {
  const api = fakeApi()
  await api.store.create({ title: 'Only chore' })
  await mountInto(api)
  expect(document.querySelectorAll('li')).toHaveLength(1)
})
