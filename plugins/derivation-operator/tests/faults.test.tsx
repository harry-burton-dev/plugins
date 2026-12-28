import { expect, test } from 'claude-code/testing'

import { NOW, item, world, PANE, openRun, session, has, shows } from './world'

test('a double press makes one record', async ($: any, on: any) => {
  const w = world(on, [item(1), item(2)])
  await openRun($)
  const ui = await $.ui.mount(PANE())
  await ui.input({ key: 'name', text: 'A Person' })
  let release = () => {}
  w.hold = new Promise<void>(r => { release = r })
  const first = ui.press({ key: 'decide-No conflict' })
  const second = ui.press({ key: 'decide-No conflict' }).catch(() => undefined) // the button may be gone already
  for (let n = 0; n < 50; n++) await ui.find({ type: 'Text' })
  release()
  await first
  await second
  expect(w.sent.map(r => r.Target)).toEqual(['conflict/1'])
  await ui.unmount()
})

test('what was typed for an item that has gone never ends up in the record of the next one', async ($: any, on: any) => {
  const w = world(on, [item(1), item(2)])
  await session($)
  await openRun($)
  const ui = await $.ui.mount(PANE())
  await ui.input({ key: 'name', text: 'A Person' })
  await ui.press({ key: 'decide-Real conflict' })
  await ui.press({ key: 'stands-a' })
  await ui.input({ key: 'type-reason', text: 'Only true of the first pair.', kind: 'change' })
  w.items = [{ ...item(1), answer: { 'Record ID': 'other', Decision: 'No conflict', At: new Date(NOW).toISOString() } }, item(2)] // answered on the review page meanwhile
  w.write()
  await w.clock.advance(4000)
  await w.clock.settle()
  expect(await shows(ui, /1 waiting for you/)).toBe(true)
  if (await has(ui, 'decide-Real conflict')) await ui.press({ key: 'decide-Real conflict' })
  if (await has(ui, 'stands-b')) await ui.press({ key: 'stands-b' })
  if (await has(ui, 'record')) await ui.press({ key: 'record' })
  expect(w.sent.filter(r => r.Target === 'conflict/2' && JSON.stringify(r).includes('Only true of the first pair.'))).toEqual([])
  await ui.unmount()
})

test('after a failed import the same answer can be sent again, and nothing of it reaches the next item', async ($: any, on: any) => {
  const w = world(on, [item(1), item(2)], n => n === 1 ? 'records.jsonl does not match its digest' : undefined)
  await openRun($)
  const ui = await $.ui.mount(PANE())
  await ui.input({ key: 'name', text: 'A Person' })
  await ui.press({ key: 'decide-Real conflict' })
  await ui.press({ key: 'stands-both' })
  await ui.input({ key: 'type-ruling', text: 'One by day and one by night.', kind: 'change' })
  await ui.input({ key: 'type-reason', text: 'They differ by hour.', kind: 'change' })
  await ui.press({ key: 'record' })
  expect(await shows(ui, /Not recorded.*does not match its digest/)).toBe(true)
  await ui.press({ key: 'record' })
  expect(w.sent.length).toBe(2)
  expect(w.sent[1]).toMatchObject({ Target: 'conflict/1', Reason: 'They differ by hour.' })
  expect(w.sent[1].Details.Ruling).toBe('One by day and one by night.')
  await ui.press({ key: 'decide-No conflict' })
  expect(w.sent[2]).toMatchObject({ Target: 'conflict/2', Decision: 'No conflict', Reason: '' })
  expect(w.sent[2].Details).toEqual({ Pair: ['A', 'B'] })
  await ui.unmount()
})

test('a half-written review file is read again once it is whole', async ($: any, on: any) => {
  const w = world(on, [item(1), item(2)])
  const cut = () => { w.files['/run/review/conflicts.json'] = w.files['/run/review/conflicts.json']!.slice(0, 40) }
  const whole = w.files['/run/review/conflicts.json']!
  cut()
  await session($)
  await openRun($)
  const ui = await $.ui.mount(PANE())
  expect(await shows(ui, /could not be read/)).toBe(true)
  w.files['/run/review/conflicts.json'] = whole
  await w.clock.advance(4000)
  await w.clock.settle()
  expect(await shows(ui, /2 waiting for you/)).toBe(true)
  // and again with a reading already on screen: it stays until the new one is whole
  w.items = [item(1), item(2), item(3)]
  w.write()
  const next = w.files['/run/review/conflicts.json']!
  cut()
  await w.clock.advance(4000)
  await w.clock.settle()
  expect(await shows(ui, /2 waiting for you/)).toBe(true)
  w.files['/run/review/conflicts.json'] = next
  await w.clock.advance(4000)
  await w.clock.settle()
  expect(await shows(ui, /3 waiting for you/)).toBe(true)
  await ui.unmount()
})

// `import` ends by writing the review pack again, and that first deletes every review/*.json, the panel's answer file among them.
test('a recorded answer is said to be recorded when the process has cleared the review folder', async ($: any, on: any) => {
  const w = world(on, [item(1), item(2)])
  w.isRewritten = true
  await openRun($)
  const ui = await $.ui.mount(PANE())
  await ui.input({ key: 'name', text: 'A Person' })
  await ui.press({ key: 'decide-No conflict' })
  expect(w.sent.length).toBe(1)
  expect(await shows(ui, /Not recorded/)).toBe(false)
  expect(await shows(ui, /Recorded\./)).toBe(true)
  expect(await has(ui, 'undo')).toBe(true)
  await ui.unmount()
})

// In the process the record made last on a target stands, whatever it replaces. So a take back made now would undo a newer answer that the person has not seen.
test('taking back an answer does not wipe a later answer on the same item', async ($: any, on: any) => {
  const w = world(on, [item(1), item(2)])
  await session($)
  await openRun($)
  const ui = await $.ui.mount(PANE())
  await ui.input({ key: 'name', text: 'A Person' })
  await ui.press({ key: 'decide-No conflict' })
  const later = NOW + 2000
  w.items = w.items.map(i => i.target === 'conflict/1' ? { ...i, answer: { 'Record ID': 'other', Decision: 'Different scope', By: 'Another Person', At: new Date(later).toISOString() } } : i)
  w.write()
  await w.clock.advance(8000)
  await w.clock.settle()
  if (await has(ui, 'undo')) await ui.press({ key: 'undo' })
  expect(w.sent.slice(1).filter(r => r.Target === 'conflict/1' && Date.parse(r.At) > later)).toEqual([])
  await ui.unmount()
})

test('an answer can still be taken back after a take back that failed', async ($: any, on: any) => {
  const w = world(on, [item(1), item(2)], n => n === 2 ? 'The process could not start' : undefined)
  await openRun($)
  const ui = await $.ui.mount(PANE())
  await ui.input({ key: 'name', text: 'A Person' })
  await ui.press({ key: 'decide-No conflict' })
  await ui.press({ key: 'undo' })
  expect(await shows(ui, /1 waiting for you/)).toBe(true) // it still stands
  expect(await has(ui, 'undo')).toBe(true)
  await ui.press({ key: 'undo' })
  expect(w.sent.length).toBe(3)
  expect(w.sent[2].Replaces).toBe(w.sent[0]['Record ID'])
  expect(await shows(ui, /2 waiting for you/)).toBe(true)
  await ui.unmount()
})

test('a finding with no duty or conditions can be corrected on a terminal', async ($: any, on: any) => {
  const finding = item(1, {
    id: 'Finding verdict: finding/F1', record: 'Finding verdict', stage: 'Extraction', target: 'finding/F1', decisions: ['OK', 'Fix', 'Reject'], 'reason for': [], details: { Finding: 'F1' }, title: 'The bell is rung.',
    show: { question: 'Does the finding say what its source says?', items: [{ what: 'The bell is rung.', paragraph: 'At dusk the bell is rung.', source: 'S1', why: 'p.1' }], finding: { statement: 'The bell is rung.', quote: 'the bell is rung', marks: [], conditions: '', duty: '', table: 'T1' } },
  })
  const w = world(on, [finding])
  await openRun($)
  const ui = await $.ui.mount(PANE('terminal'))
  await ui.input({ key: 'name', text: 'A Person' })
  await ui.press({ key: 'decide-Fix' })
  await ui.select({ key: 'fault', value: 'Wrong meaning' })
  await ui.input({ key: 'type-conditions', text: 'At dusk', kind: 'change' })
  await ui.press({ key: 'record' })
  expect(w.sent.length).toBe(1)
  expect(w.sent[0].Details).toEqual({ Finding: 'F1', Fault: 'Wrong meaning', 'Corrected conditions': 'At dusk' })
  await ui.unmount()
})

test('open_run neither sets the name nor records, whatever it is given', async ($: any, on: any) => {
  const w = world(on, [item(1)])
  await openRun($, { name: 'Someone Else', who: 'Someone Else', decision: 'No conflict' })
  const ui = await $.ui.mount(PANE())
  expect(await shows(ui, /Whose answers are these/)).toBe(true)
  expect(await shows(ui, /Someone Else/)).toBe(false)
  expect(await has(ui, 'decide-No conflict')).toBe(false)
  expect(w.sent).toEqual([])
  expect(w.stored).toEqual([])
  await ui.unmount()
})
