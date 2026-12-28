import { mock } from 'claude-code/testing'

// A small run in memory, with a stand-in for the process. `reply` says what each import answers, in turn; left out, the record is taken.
export const NOW = Date.parse('2026-01-02T10:00:00Z')
export const item = (n: number, more: object = {}): any => ({
  id: `Conflict ruling: conflict/${n}`, record: 'Conflict ruling', stage: 'Reconciliation', target: `conflict/${n}`, digest: `d${n}`, decisions: ['Real conflict', 'No conflict'], 'reason for': ['Real conflict'],
  details: { Pair: ['A', 'B'] }, group: 'Conflicts', title: `Pair ${n}`, answer: null, then: 'stage-a',
  show: { a: { statement: `The keeper must ring bell ${n}.`, source: 'S1', place: 'p.1' }, b: { statement: 'The bell is never rung.', source: 'S2', place: 'p.2' } }, ...more,
})
export function world(on: any, items: any[], reply: ((n: number) => string | undefined) = () => undefined) {
  const w = { items, files: {} as Record<string, string>, sent: [] as any[], stored: [] as any[], clock: mock.clock(on, { now: NOW }), made: 0, write: () => {}, isRewritten: false, hold: undefined as Promise<void> | undefined }
  w.write = () => {
    w.files['/run/review/conflicts.json'] = JSON.stringify({ items: w.items, 'finding choices': { faults: ['Wrong meaning'], tables: [{ code: 'T1', name: 'Duties' }], duties: ['must', 'None'] } })
    w.files['/run/review/index.json'] = JSON.stringify({
      next: { command: '', why: 'Nothing is left' }, run: 'run', made: String(++w.made), stage: 'Reconciliation',
      screens: [{ screen: 'conflicts', file: 'conflicts.json', title: 'Conflicts', waiting: w.items.filter(i => !i.answer).length, answered: 0 }],
    })
  }
  w.write()
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('command.register', () => ({ value: { command: 'x' } }))
  on('tool.register', () => ({ value: { tool: 'x' } }))
  on('store.get', () => ({ value: undefined }))
  on('store.set', (_: any, e: any) => { w.stored.push(e); return { value: undefined } })
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('fs.exists', (_: any, e: any) => ({ value: e.path in w.files }))
  on('fs.read', (_: any, e: any) => (e.path in w.files ? { value: w.files[e.path] } : { deny: 'fs.read failed: ENOENT' }))
  on('fs.write', (_: any, e: any) => { w.files[e.path] = e.text ?? e.content ?? e.data; return { value: undefined } })
  on('fs.remove', (_: any, e: any) => { // as the engine does it: a missing file is an error
    if (!(e.path in w.files)) return { deny: 'fs.remove failed: ENOENT' }
    delete w.files[e.path]
    return { value: undefined }
  })
  on('process.run', async (_: any, e: any) => {
    const done = (exitCode: number, stdout: string, stderr = '') => ({ value: { exitCode, stdout, stderr, isStdoutTruncated: false, isStderrTruncated: false } })
    if (e.argv[3] === 'describe') return done(0, JSON.stringify({ stages: [{ name: 'Reconcile', 'code names': ['Reconciliation'] }] }))
    const [r] = JSON.parse(w.files[e.argv[5]]!)
    w.sent.push(r)
    if (w.hold) await w.hold
    const fault = reply(w.sent.length)
    if (fault) return done(1, '', fault)
    w.items = w.items.map(i => i.target === r.Target ? { ...i, answer: r['Seen digest'] === 'undone' ? null : { 'Record ID': r['Record ID'], Decision: r.Decision, At: r.At } } : i)
    if (w.isRewritten) for (const f of Object.keys(w.files)) if (/^\/run\/review\/[^/]+\.json$/.test(f)) delete w.files[f]
    w.write()
    return done(0, '1 added, 0 already there, 0 stale, 0 refused.\n')
  })
  return w
}
export const PANE = (surface: 'desktop' | 'terminal' = 'desktop') => ({
  plugin: 'derivation-operator', component: 'Pane', requestId: 'derivation-operator', surface,
  props: { title: 'Derivation run', isFocused: false, bodyColumns: 47, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
}) as any
export const openRun = ($: any, more: object = {}) => $.tool.run({ tool: 'mcp__derivation-operator__open_run', work: '/run', code: '/code', tool_use_id: 't', ...more })
export const session = ($: any) => $.session.start({ cwd: '/x', surface: 'desktop', isInteractive: true })
export const shows = async (ui: any, words: RegExp) => (await ui.find({ type: 'Text', text: words })) !== undefined
export const has = async (ui: any, key: string) => (await ui.find({ key })) !== undefined
