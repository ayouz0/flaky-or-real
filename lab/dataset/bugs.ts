// Single-line bugs. Each is applied to its own copy of the app; `find` must occur exactly once
// in `file` and the replacement must not change the line count.
export type Bug = { name: string; file: string; find: string; replace: string }

const S = 'src/store.ts', V = 'src/server.ts', A = 'src/auth.ts', C = 'web/api.ts', U = 'web/ui.ts'

