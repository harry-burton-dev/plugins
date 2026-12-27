import { expect, test } from 'claude-code/testing'

import { cut } from '../hooks/run'

// A small run in memory, with a stand-in for the process that keeps what is imported.
const item = (n: number, more: object = {}) => ({
  id: `Conflict ruling: c${n}`, record: 'Conflict ruling', stage: 'Reconciliation', target: `conflict/${n}`, digest: `d${n}`, decisions: ['Real conflict', 'No conflict'], 'reason for': ['Real conflict'],
  details: { Pair: ['A', 'B'] }, group: 'Conflicts', title: `Pair ${n}`, answer: null, then: 'stage-a',
  show: { a: { statement: `The keeper must ring bell ${n}.`, source: 'S1', place: 'p.1' }, b: { statement: 'The bell is never rung.', source: 'S2', place: 'p.2' }, agent: { kind: 'Real conflict', why: 'Both cannot hold.' } }, ...more,
})
const gate = { ...item(9), id: 'gate', record: 'Gate approval', target: 'G3', title: 'Source claims', decisions: ['Refuse'], 'reason for': [], details: { Warnings: {} }, show: { lines: [{ id: 'x', state: 'Blocker', text: 'One is open', items: [] }] } }

function world(on: any, answer = '1 added, 0 already there, 0 stale, 0 refused.\n') {
  const files: Record<string, string> = {}, sent: any[] = [], opened: number[] = [], argv: string[][] = [], store: Record<string, unknown> = {}
  let items = [item(1), item(2)]
  const write = () => {
    files['/run/review/conflicts.json'] = JSON.stringify({ items })
    files['/run/review/gates.json'] = JSON.stringify({ items: [gate] })
    files['/run/review/index.json'] = JSON.stringify({
      next: { command: 'stage-a', why: 'Decisions have yet to be put in' }, run: 'w', made: String(items.length) + sent.length, stage: 'Reconciliation',
      screens: [{ screen: 'conflicts', file: 'conflicts.json', title: 'Conflicts', waiting: items.length, answered: 0 }, { screen: 'gates', file: 'gates.json', title: 'Gates', waiting: 0, answered: 0 }],
    })
  }
  write()
  files['/run/feed.jsonl'] = JSON.stringify({ at: '2026-01-02T09:50:00+00:00', stage: 'Reconciliation', kind: 'started', text: 'Reconciliation started' }) + '\n' + JSON.stringify({ at: '2026-01-02T09:51:00+00:00', stage: 'Reconciliation', kind: 'progress', text: 'Compare pairs', done: 3, total: 8 }) + '\n'
  on('command.register', () => ({ value: { command: 'x' } }))
  on('tool.register', () => ({ value: { tool: 'x' } }))
  on('clock.every', () => ({ value: {} }))
  on('clock.now', () => ({ value: 1767348000000 }))
  on('store.get', (_: any, e: any) => ({ value: store[e.key] }))
  on('store.set', (_: any, e: any) => { store[e.key] = e.value; return { value: undefined } })
  on('ui.open', () => { opened.push(1); return { value: { isPlaced: true } } })
  on('fs.exists', (_: any, e: any) => ({ value: e.path in files }))
  on('fs.read', (_: any, e: any) => ({ value: files[e.path] }))
  on('fs.write', (_: any, e: any) => { files[e.path] = e.content ?? e.text ?? e.data; return { value: undefined } })
  on('fs.remove', (_: any, e: any) => { delete files[e.path]; return { value: undefined } })
  on('process.run', (_: any, e: any) => {
    argv.push(e.argv)
    const done = (stdout: string) => ({ value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } })
    if (e.argv[3] === 'describe') return done(JSON.stringify({ stages: ['Pre', 'Structure', 'Calibrate', 'Extract', 'Reconcile'].map(name => ({ name, 'code names': name === 'Reconcile' ? ['Reconciliation'] : [name] })) }))
    const [r] = JSON.parse(files[e.argv[5]]!)
    sent.push(r)
    if (answer.startsWith('1 added')) items = r['Seen digest'] === 'undone' ? [item(1), item(2)] : items.filter(i => i.target !== r.Target)
    write()
    return done(answer)
  })
  return { files, sent, argv, opened }
}
const PANE = {
  plugin: 'derivation-operator', component: 'Pane', requestId: 'derivation-operator', surface: 'desktop',
  props: { title: 'Derivation run', isFocused: false, bodyColumns: 47, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
} as const
const start = async ($: any) => $.tool.run({ tool: 'mcp__derivation-operator__open_run', work: '/run', code: '/code', tool_use_id: 't' })

test('it shows where the run is and what waits, and asks for a name before any answer', async ($, on) => {
  const w = world(on)
  await start($)
  const ui = await $.ui.mount({ ...PANE })
  const has = async (words: RegExp) => expect((await ui.find({ type: 'Text', text: words })) !== undefined).toBe(true)
  await has(/2 waiting for you/)
  await has(/Reconciliation started/)
  await has(/Not working now. Last heard from at 09:51/)
  await has(/Source claims cannot be approved yet: 1 thing/)
  await has(/Whose answers are these/)
  expect((await ui.find({ key: 'decide-No conflict' })) === undefined).toBe(true)
  expect(w.sent.length).toBe(0)
  await ui.unmount()
})

test('one press records an answer, and it can be taken back', async ($, on) => {
  const w = world(on)
  await start($)
  const ui = await $.ui.mount({ ...PANE })
  await ui.input({ key: 'name', text: 'A  Person' })
  await ui.press({ key: 'decide-No conflict' })
  expect(w.sent.length).toBe(1)
  expect(w.sent[0].Decision).toBe('No conflict')
  expect(w.sent[0]['Seen digest']).toBe('d1')
  expect(w.argv.at(-1)!.slice(3)).toEqual(['import', '/run', '/run/review/panel-answer.json', '--who', 'panel=A Person'])
  expect('/run/review/panel-answer.json' in w.files).toBe(false)
  expect((await ui.find({ type: 'Text', text: /1 waiting for you/ })) !== undefined).toBe(true)
  await ui.press({ key: 'undo' })
  expect(w.sent[1].Replaces).toBe(w.sent[0]['Record ID'])
  expect((await ui.find({ type: 'Text', text: /2 waiting for you/ })) !== undefined).toBe(true)
  await ui.unmount()
})

test('a decision that needs more is not recorded until it has it', async ($, on) => {
  const w = world(on)
  await start($)
  const ui = await $.ui.mount({ ...PANE })
  await ui.input({ key: 'name', text: 'A Person' })
  await ui.press({ key: 'decide-Real conflict' })
  await ui.press({ key: 'record' })
  expect((await ui.find({ type: 'Text', text: /Say what stands/ })) !== undefined).toBe(true)
  await ui.press({ key: 'stands-a' })
  await ui.press({ key: 'use-reason' })
  await ui.press({ key: 'record' })
  expect(w.sent.length).toBe(1)
  expect(w.sent[0].Details['What stands']).toBe('a')
  expect(w.sent[0].Reason).toBe('Both cannot hold.')
  await ui.unmount()
})

test('an answer that the process turns down is said to be not recorded', async ($, on) => {
  world(on, '0 added, 0 already there, 1 stale, 0 refused.\n  stale: Conflict ruling, No conflict, on conflict/1 (p-1): what it was about has changed, or is not asked\n')
  await start($)
  const ui = await $.ui.mount({ ...PANE })
  await ui.input({ key: 'name', text: 'A Person' })
  await ui.press({ key: 'decide-No conflict' })
  expect((await ui.find({ type: 'Text', text: /Not recorded. It has changed/ })) !== undefined).toBe(true)
  expect((await ui.find({ key: 'undo' })) === undefined).toBe(true)
  await ui.unmount()
})

test('marked words are cut out by character, however wide', () => {
  expect(cut('a 🔔 bell rings', [[2, 8]])).toEqual([{ text: 'a ', isMarked: false }, { text: '🔔 bell', isMarked: true }, { text: ' rings', isMarked: false }])
})

test('the panel opens again when the app comes back', async ($, on) => {
  const w = world(on)
  on('session.attach', (_, e) => ({ clientId: e.clientId }))
  await $.session.attach({ surface: 'desktop', clientId: 'c' })
  expect(w.opened.length).toBe(0)
  await start($)
  await $.session.attach({ surface: 'desktop', clientId: 'c' })
  expect(w.opened.length).toBe(2)
})
