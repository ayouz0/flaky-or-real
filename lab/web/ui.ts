import type { Task } from '../src/store.ts'
import type { Api } from './api.ts'

type UiApi = Pick<Api, 'list' | 'create' | 'update' | 'remove' | 'vote'>

