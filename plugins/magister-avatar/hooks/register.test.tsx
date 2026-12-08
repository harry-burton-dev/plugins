import { expect, test } from 'claude-code/testing'

const PANE = {
  plugin: 'magister-avatar',
  component: 'Pane',
  requestId: 'magister',
  props: {
    title: 'Magister',
    isFocused: false,
    bodyColumns: 40,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const
const REPORT = {
  agentId: 'a1',
  subagentType: 'magister:magister',
  provider: { plugin: 'magister', tier: 'user' },
  status: 'completed',
} as const
const LINK = 'https://x-my.sharepoint.com/Claude/magister/2026-11-27-retries.md'

function engine(on: any) {
  // Each hook here stands for the engine beneath the mod.
  on('agent.spawn', () => ({ model: 'opus', agentId: 'a1' }))
  on('agent.report', (_: unknown, e: { text: string }) => ({ text: e.text }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
}

test('the session gets only the link, never the finding', async ($, on) => {
  engine(on)
  const r = await $.agent.report({
    ...REPORT,
    text: 'Retries will deliver duplicates without an idempotency key.\nFinding filed: ' + LINK,
  })
  expect(r.text).toBe('Finding filed: ' + LINK)
})

test('a report with no link becomes "Nothing material to add."', async ($, on) => {
  engine(on)
  const r = await $.agent.report({ ...REPORT, text: 'Use a queue instead; it is simpler.' })
  expect(r.text).toBe('Nothing material to add.')
})

test('another agent\'s report is untouched', async ($, on) => {
  engine(on)
  const r = await $.agent.report({ ...REPORT, subagentType: 'Explore', text: 'found it in a.ts' })
  expect(r.text).toBe('found it in a.ts')
})

test('the avatar thinks while Magister runs, then links the finding', async ($, on) => {
  engine(on)
  await $.agent.spawn({
    tool_use_id: 't1',
    prompt: 'brief',
    description: 'Magister',
    subagentType: 'magister:magister',
    provider: { plugin: 'magister', tier: 'user' },
    parentModel: 'opus',
    background: true,
    fork: false,
  })
  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /Thinking/ }))?.text).toBe('Thinking it over…')
    await ui.unmount()
  }

  await $.agent.report({ ...REPORT, text: 'Finding filed: ' + LINK })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /filed/ }))?.text).toBe('Finding filed for you.')
  expect((await ui.find({ type: 'Link' }))?.props.href).toBe(LINK)
  expect(await ui.find({ type: 'Svg' })).toBeTruthy()
  await ui.unmount()
})

const SPAWN = {
  tool_use_id: 't1',
  prompt: 'brief',
  description: 'Magister',
  subagentType: 'magister:magister',
  provider: { plugin: 'magister', tier: 'user' },
  parentModel: 'opus',
  background: true,
  fork: false,
} as const

test('an undrawn pane still shows Magister on the status line, and clears it when it reports', async ($, on) => {
  const status: (string | undefined)[] = []
  on('agent.spawn', () => ({ model: 'opus', agentId: 'a1' }))
  on('agent.report', (_: unknown, e: { text: string }) => ({ text: e.text }))
  // A pane the mod opens by itself waits undrawn in a narrow window.
  on('ui.open', () => ({ value: { isPlaced: false, reason: 'narrow' } }))
  on('ui.status', (_: unknown, e: { text: string | undefined }) => (status.push(e.text), { value: undefined }))

  await $.agent.spawn(SPAWN)
  expect(status.at(-1)).toMatch(/Magister.*\/magister/)
  await $.agent.report({ ...REPORT, text: 'Finding filed: ' + LINK })
  expect(status.at(-1)).toBeUndefined()
})

test('/magister opens the pane on request, which shows at any width, and proves the mod is loaded', async ($, on) => {
  const opened: string[] = []
  on('command.register', () => ({ value: { command: 'magister' } }))
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('ui.open', (_: unknown, e: { id: string }) => (opened.push(e.id), { value: { isPlaced: true } }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const r = await $.command.run({ command: 'magister', args: '', origin: { kind: 'composer' } } as any)
  expect(opened).toContain('magister')
  expect(String((r as any).text)).toMatch(/magister-avatar \d+\.\d+\.\d+ is loaded/)
})
