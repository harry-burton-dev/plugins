import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Draft, Last, Open, Rec } from '../types'
import {
  asksMore, BY, CATEGORIES, cut, elsewhere, evidence, isCase, isOvertaken, lacking, now, offered, outcome, question, readFeed, readStages,
  record, STANDS, suggested, takeBack, waitingOn, warnings,
} from './run'
import type { Item, Pack, Stage } from './run'

const PANE = 'derivation-operator'
const QUIET = 60_000 // a working process writes to its feed every 20 seconds
const TITLE = 'Derivation run'
const EVERY = 4000

const open = atom({ plugin: 'derivation-operator', key: 'open' } as const, null as Open | null, { shape: 'open-1' })
const tick = atom({ plugin: 'derivation-operator', key: 'tick' } as const, 0)
const place = atom({ plugin: 'derivation-operator', key: 'place' } as const, { file: '', id: '' }, { shape: 'place-1' })
const draft = atom({ plugin: 'derivation-operator', key: 'draft' } as const, {} as Draft, { shape: 'draft-1' })
const later = atom({ plugin: 'derivation-operator', key: 'later' } as const, [] as string[], { shape: 'later-1' })
const last = atom({ plugin: 'derivation-operator', key: 'last' } as const, null as Last | null, { shape: 'last-2' })
const note = atom({ plugin: 'derivation-operator', key: 'note' } as const, '')
const name = atom({ plugin: 'derivation-operator', key: 'name' } as const, '')
const saving = atom({ plugin: 'derivation-operator', key: 'saving' } as const, false)

const ICON: Record<string, string> = {
  Accept: '✓', Furniture: '▤', Gap: '□', Yes: '✓', No: '✕', Add: '+', Withdraw: '−', Lock: '●', Good: '✓', 'Not good': '✕', Confirm: '✓', Approve: '✓', Refuse: '✕',
  OK: '✓', Fix: '✎', Reject: '✕', Mark: '✓', 'Leave out': '⊘', 'Holds nothing': '○', 'Holds a finding': '●',
  'Of the system': '◎', 'Of a kind the system is': '◌', 'A party it deals with': '⇄', 'A level above': '↑', Outside: '⊘',
  'Real conflict': '≠', 'Different scope': '◫', 'Different party': '⇄', 'Different time': '◷', 'No conflict': '=',
  'Keep as advisory': '◇', 'Accept as not verifiable': '~', 'Set aside': '⊘',
}
// Said more plainly than the decision's own name, which is what is recorded.
const SAID: Record<string, string> = { Furniture: 'A header or footer', Gap: 'It cannot be read' }
const LINE: Record<string, string> = { Blocker: '✕', Warning: '!', Pass: '✓', Tracked: '○', 'Not measured': '–' }

// The run as last read. It is on disk, so a reload only reads it again.
let pack: Pack | null = null
let stages: Stage[] = []
let seen = ''
let page: { path: string; png: string } | null = null
// What is being typed. It is kept out of the state so that no redraw gets in the way of the typing.
let typed: Draft = {}
let isSending = false

const strip = (names: string[], at: number) => {
  const dots = names.map((s, i) => {
    const x = 34 + i * 68, on = i === at
    const line = i ? `<line x1="${x - 60}" y1="12" x2="${x - 8}" y2="12" stroke="#9ca3af" stroke-width="2"/>` : ''
    return `${line}<circle cx="${x}" cy="12" r="7" fill="${i < at ? '#6b7280' : on ? '#2563eb' : 'none'}" stroke="${on ? '#2563eb' : '#8b919c'}" stroke-width="2"/><text x="${x}" y="36" font-family="sans-serif" font-size="11" font-weight="${on ? 700 : 400}" text-anchor="middle" fill="${on ? '#3b82f6' : '#8b919c'}">${s}</text>`
  })
  const w = names.length * 68
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} 42" width="${w}" height="42">${dots.join('')}</svg>`
}

const clock = (at: string) => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' })

const python = ($: EngineInterface, o: Open, args: string[]) => $.process.run(['python3', '-m', 'source_derivation', ...args], { cwd: o.code, timeoutMs: 120_000 })

/** Read the run again where its files have moved on. */
const refresh = async ($: EngineInterface) => {
  const o = await read($, open)
  if (!o) return
  const say = async (text: string) => { if ((await read($, note)) !== text) await update($, note, () => text) }
  try {
    if (!stages.length) {
      const got = await python($, o, ['describe'])
      if (got.exitCode !== 0) return void await say(`The process could not be run from ${o.code}.`)
      stages = readStages(got.stdout)
    }
    if (!(await $.fs.exists(`${o.work}/review/index.json`))) return void await say('This run has no review pack yet. The process writes one with its review command.')
    const index = await $.fs.read(`${o.work}/review/index.json`)
    const feed = (await $.fs.exists(`${o.work}/feed.jsonl`)) ? await $.fs.read(`${o.work}/feed.jsonl`) : ''
    const mark = `${o.work}|${index}|${feed.length}`
    if (pack && mark === seen) return void await say('')
    const next: Pack = { index: JSON.parse(index), items: {}, choices: null, feed: readFeed(feed), stages }
    for (const r of next.index.screens) {
      const s = JSON.parse(await $.fs.read(`${o.work}/review/${r.file}`))
      next.items[r.file] = [...s.items, ...(s.locks ?? [])]
      next.choices = s['finding choices'] ?? next.choices
    }
    pack = next
    seen = mark
    await say('')
    await update($, tick, n => n + 1)
  } catch {
    // A file can be half written while the process works. What was read before stays, and the next look tries again.
    if (!pack) await say('The run could not be read. Trying again.')
  }
}

const clear = async ($: EngineInterface) => { typed = {}; await update($, draft, () => ({})) }

/** Send one record through the process's own import, and say what it said. */
const send = async ($: EngineInterface, r: Rec, title: string): Promise<boolean> => {
  if (isSending) return false
  isSending = true // set at once, so that a second press finds it
  try {
    const o = await read($, open), who = await read($, name)
    if (!o || !who) return false
    await update($, saving, () => true)
    const file = `${o.work}/review/panel-answer.json`, records = `${o.work}/records.jsonl`, isBack = r.Replaces !== ''
    let said: { ok: boolean; text: string }
    try {
      await $.fs.write(file, JSON.stringify([r]))
      const got = await python($, o, ['import', o.work, file, '--who', `${BY}=${who}`])
      said = outcome(got.stdout, got.stderr)
    } catch (e) {
      said = { ok: false, text: `Not recorded. ${e instanceof Error ? e.message : 'The process could not be run.'}` }
    }
    // The run's own record decides, since an import can keep an answer and then fail at a later step.
    if (!said.ok && (await $.fs.exists(records)) && (await $.fs.read(records)).includes(r['Record ID'])) said = { ok: true, text: '' }
    // The import clears the review folder, so the file is most often gone by now.
    try { if (await $.fs.exists(file)) await $.fs.remove(file) } catch { /* it holds nothing that is not recorded or shown */ }
    const back = isBack ? (await read($, last))?.record : undefined
    await update($, last, () => ({ ...said, title, isBack, record: isBack ? (said.ok ? undefined : back) : said.ok ? r : undefined }))
    await refresh($)
    return said.ok
  } finally {
    isSending = false
    await update($, saving, () => false)
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.tool.register({
      name: 'open_run',
      description: 'Open the panel beside the chat on one source derivation run, so the person can see where it is and answer what waits. It only shows the run and starts nothing. Answers are the person\'s own presses: never import or approve anything in their name.',
      inputSchema: {
        type: 'object',
        properties: {
          work: { type: 'string', description: 'Absolute path of the run\'s work folder' },
          code: { type: 'string', description: 'Absolute path of the folder that holds the source_derivation package' },
        },
        required: ['work', 'code'],
      },
    })
    await $.command.register({ name: 'derivation-run', description: 'Open the derivation run panel' })
    const who = await $.store.get('name')
    if (typeof who === 'string') await update($, name, () => who)
    $.clock.every(EVERY, () => { void refresh($) })
    if (await read($, open)) {
      await refresh($)
      void $.ui.open({ id: PANE, title: TITLE })
    }
    return next(e)
  })

  // In a cloud session the app comes and goes, and a panel opened while it was away was drawn nowhere.
  on('session.attach', async ($, e, next) => {
    const got = await next(e)
    if (await read($, open)) void $.ui.open({ id: PANE, title: TITLE })
    return got
  })

  on('command.run', { command: 'derivation-run' }, async $ => {
    const r = await $.ui.open({ id: PANE, title: TITLE })
    return { text: r.isPlaced ? 'Panel opened.' : `No panel here: ${r.reason}` }
  })

  on('tool.run', { tool: /^mcp__derivation-operator__open_run$/ }, async ($, e) => {
    const { work, code } = e as unknown as Open
    pack = null; stages = []; seen = ''; page = null
    await update($, open, () => ({ work: work.replace(/\/+$/, ''), code }))
    await update($, place, () => ({ file: '', id: '' }))
    await update($, later, () => [])
    await update($, last, () => null)
    await clear($)
    await refresh($)
    const r = await $.ui.open({ id: PANE, title: TITLE })
    const now_ = pack as Pack | null
    return { result: [r.isPlaced ? 'The panel is open.' : `The run is loaded. The panel opens when the app is next here (${r.reason}).`, await read($, note), now_ ? `${now_.index.screens.reduce((n, s) => n + s.waiting, 0)} waiting.` : ''].filter(Boolean).join(' ') }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Input, Select, Progress } = $.ui.resolve(e)
    const [o, , at, kept, put, done, words, who, busy] = [
      await read($, open), await read($, tick), await read($, place), await read($, draft), await read($, later),
      await read($, last), await read($, note), await read($, name), await read($, saving),
    ]
    if (!o) return <Text dimColor>No run is open. Ask Claude to open one.</Text>
    if (!pack) return <Text dimColor>{words || 'Reading the run.'}</Text>
    const p = pack, { Svg, Image } = e.surface === 'terminal' ? { Svg: undefined, Image: undefined } : $.ui.resolve(e)

    const rows = p.index.screens.filter(s => s.waiting > 0)
    const file = rows.some(r => r.file === at.file) ? at.file : (rows[0]?.file ?? '')
    const all = waitingOn(p, file), list = [...all.filter(i => !put.includes(i.id)), ...all.filter(i => put.includes(i.id))]
    const i = list.find(x => x.id === at.id) ?? list[0]
    // What was begun on one item is never carried to another, even where the list moves under it.
    const isOwn = (x: Draft) => x.item === i?.id && x.digest === i?.digest
    const d: Draft = isOwn(kept) ? kept : {}
    if (!isOwn(typed)) typed = { item: i?.id, digest: i?.digest }
    const total = rows.reduce((n, r) => n + r.waiting, 0)
    const stage = now(p), event = p.feed.at(-1), blocked = p.index.screens.flatMap(s => p.items[s.file] ?? []).filter(x => x.answer === null && x.decisions.join() === 'Refuse')

    const isLive = !!event && event.kind === 'progress' && (await $.clock.now()) - Date.parse(event.at) < QUIET

    const goTo = (f: string, id = '') => async () => { await clear($); await update($, place, () => ({ file: f, id })) }
    const change = async (fn: (x: Draft) => Draft) => { await update($, draft, x => ({ ...fn(isOwn(x) ? x : {}), item: i?.id, digest: i?.digest })) }
    const set = (more: Draft) => async () => { await change(x => ({ ...x, ...more })) }
    const full = async (): Promise<Draft> => {
      const y = await read($, draft), x = isOwn(y) ? y : {}
      return { ...x, ...(isOwn(typed) ? typed : {}), warnings: Object.fromEntries(Object.keys({ ...x.warnings, ...typed.warnings }).map(k => [k, { ...x.warnings?.[k], ...(isOwn(typed) ? typed.warnings?.[k] : {}) }])) }
    }
    const save = async (item: Item, x: Draft) => {
      const ok = await send($, record(p.index.run, item, x, await $.clock.now()), `${x.decision}: ${item.title}`)
      if (ok) await clear($)
    }
    const decide = (item: Item, decision: string) => async () => {
      const x = { ...(await full()), decision }
      if (asksMore(item, decision)) return void await change(y => ({ ...y, decision }))
      await save(item, x)
    }
    const type = (key: keyof Draft, label: string, value: string, rows_ = 2) => (
      <Input key={`type-${key}`} label={label} rows={rows_} value={(typed[key] as string | undefined) ?? value} onInput={(t: string) => { typed = { ...typed, [key]: t } }} onSubmit={(t: string) => { typed = { ...typed, [key]: t } }} />
    )

    const form = (item: Item) => {
      const x = d.decision ?? '', why = suggested(item, x), f = item.show.finding
      return (
        <Box flexDirection="column" gap={1} borderStyle="round" paddingX={1}>
          <Text bold>{ICON[x] ?? '•'} {x}</Text>
          {x === 'Real conflict' && (
            <Box flexDirection="column" gap={1}>
              <Text>What stands?</Text>
              <Box flexDirection="row" flexWrap="wrap" gap={1}>
                {STANDS.map(([k, t]) => <Button key={`stands-${k}`} variant={d.stands === k ? 'primary' : 'secondary'} onPress={set({ stands: k })}>{t}</Button>)}
              </Box>
              {['both', 'outside'].includes(d.stands ?? '') && type('ruling', d.stands === 'both' ? 'When does each one hold?' : 'What is the ruling, and whose is it?', '')}
            </Box>
          )}
          {f && p.choices && (
            <Box flexDirection="column" gap={1}>
              <Select key="fault" label="What is wrong" value={d.fault ?? ''} options={[{ value: '', label: 'Choose' }, ...p.choices.faults.map(v => ({ value: v }))]} onSelect={(v: string) => { void set({ fault: v })() }} />
              {x === 'Fix' && type('entry', 'The finding, corrected', f.statement, 3)}
              {x === 'Fix' && type('conditions', 'Its conditions', f.conditions ?? '', 1)}
              {x === 'Fix' && <Select key="duty" label="Its duty" value={d.duty ?? (f.duty || 'None')} options={p.choices.duties.map(v => ({ value: v }))} onSelect={(v: string) => { void set({ duty: v })() }} />}
              {x === 'Fix' && <Select key="table" label="Its table" value={d.table ?? f.table} options={p.choices.tables.map(t => ({ value: t.code, label: t.name }))} onSelect={(v: string) => { void set({ table: v })() }} />}
            </Box>
          )}
          {item.show.set === 'terms' && (item.show.terms ?? []).map((t: any) => (
            <Button key={`term-${t.name}`} variant={d.terms?.includes(t.name) ? 'primary' : 'secondary'} onPress={set({ terms: d.terms?.includes(t.name) ? d.terms.filter(n => n !== t.name) : [...(d.terms ?? []), t.name] })}>{`${d.terms?.includes(t.name) ? '✕ wrong' : '○'} ${t.name}`}</Button>
          ))}
          {isCase(item) && type('rule', 'The rule for this kind of case, in one line', '')}
          {item.record === 'Gate approval' && warnings(item).map(w => (
            <Box flexDirection="column">
              <Text>! {w.text}</Text>
              <Select key={`category-${w.id}`} label="Why it is acceptable" value={d.warnings?.[w.id]?.Category ?? ''} options={[{ value: '', label: 'Choose' }, ...CATEGORIES.map(v => ({ value: v }))]} onSelect={(v: string) => { void change(y => ({ ...y, warnings: { ...y.warnings, [w.id]: { ...y.warnings?.[w.id], Category: v } } })) }} />
              <Input key={`sentence-${w.id}`} label="In a sentence" value={typed.warnings?.[w.id]?.Sentence ?? ''} onInput={(t: string) => { typed = { ...typed, warnings: { ...typed.warnings, [w.id]: { Sentence: t } } } }} onSubmit={() => {}} />
            </Box>
          ))}
          {item['reason for'].includes(x) && type('reason', 'Why', '')}
          {why !== '' && item['reason for'].includes(x) && <Button key="use-reason" onPress={async () => { typed = { ...typed, reason: why }; await change(y => ({ ...y, reason: why })) }}>{`Use the process's own reason: ${why}`}</Button>}
          <Box flexDirection="row" gap={1}>
            <Button key="record" variant="primary" onPress={async () => {
              const y = await full(), missing = lacking(item, y)
              if (missing) return void await update($, last, () => ({ ok: false, text: missing, title: '', isBack: false }))
              await save(item, y)
            }}>Record it</Button>
            <Button key="cancel" onPress={async () => { await clear($); await update($, last, () => null) }}>Back</Button>
          </Box>
        </Box>
      )
    }

    const card = async (item: Item) => {
      const path = item.show.image ? `${o.work}/${item.show.image}` : ''
      if (Image && path && page?.path !== path) {
        try { page = { path, png: (await $.fs.read(path, { as: 'bytes' })).base64 } } catch { page = null }
      }
      const n = all.indexOf(item) + 1, s = item.show
      return (
        <Box flexDirection="column" gap={1}>
          <Text dimColor>{item.group} · {n} of {all.length}</Text>
          <Text bold>{question(item)}</Text>
          {question(item) !== item.title && item.record !== 'Conflict ruling' && !evidence(item).some(v => v.words.includes(item.title)) && <Text>{item.title}</Text>}
          {s.why && <Text dimColor>{s.why}</Text>}
          {evidence(item).slice(0, 6).map(v => (
            <Box flexDirection="column" borderStyle="round" paddingX={1}>
              {v.label && <Text dimColor>{v.label}</Text>}
              <Text>{cut(v.words, v.marks).map(x => x.isMarked ? <Text bold underline>{x.text}</Text> : x.text)}</Text>
              {v.where && <Text dimColor>{v.where}</Text>}
            </Box>
          ))}
          {evidence(item).length > 6 && <Text dimColor>and {evidence(item).length - 6} more like these</Text>}
          {Image && page?.path === path && path !== '' && <Image source={{ png: page.png }} columns={Math.min(44, e.props.bodyColumns)} rows={28} alt={`Page ${s.page} of the source`} />}
          {s.agent && <Text>Claude's reading: {s.agent.kind}. {s.agent.why}</Text>}
          {s.set === 'terms' && !d.decision && (s.terms ?? []).map((t: any) => <Text>{t.term}: {t.meaning}</Text>)}
          {(s.lines ?? []).map((l: any) => <Text>{LINE[l.state] ?? '•'} {l.text}</Text>)}
          {(s.sections ?? []).map((x: any) => <Text>{x.proposed}: {x.path.join(', ')}. {x.why}</Text>)}
          {(s.variants ?? []).map((v: any) => {
            const isOn = d.ticks?.[v.name] ?? v.ticked
            return <Button key={`variant-${v.name}`} variant={isOn ? 'primary' : 'secondary'} onPress={set({ ticks: { ...d.ticks, [v.name]: !isOn } })}>{`${isOn ? '✓' : '○'} ${v.name} (${v.count})`}</Button>
          })}
          {d.decision ? form(item) : (
            <Box flexDirection="row" flexWrap="wrap" gap={1}>
              {offered(item).map(x => <Button key={`decide-${x}`} onPress={decide(item, x)}>{`${ICON[x] ?? '•'} ${SAID[x] ?? x}`}</Button>)}
            </Box>
          )}
          {elsewhere(item).length > 0 && <Text dimColor>To {item.record === 'Parse verdict' ? 'correct the text' : 'change the piles'}, use the review page.</Text>}
          <Box flexDirection="row" gap={1}>
            {all.length > 1 && <Button key="later" onPress={async () => {
              await update($, later, x => [...x.filter(y => y !== item.id), item.id])
              await goTo(file, list[(list.indexOf(item) + 1) % list.length]!.id)()
            }}>↷ Later</Button>}
            <Button key="ask" onPress={async () => { void $.prompt.submit({ text: `I am not sure about this one in the run, so please explain it with its evidence. Don't record anything.\n${item.record}, ${item.target}: ${item.title}` }) }}>? Ask Claude</Button>
          </Box>
        </Box>
      )
    }

    return (
      <Box flexDirection="column" gap={1}>
        <Text dimColor>{p.index.run}</Text>
        {Svg ? <Svg source={strip(p.stages.map(s => s.name), stage)} alt={`Stage: ${p.stages[stage]?.name ?? p.index.stage}`} /> : <Text bold>{p.stages[stage]?.name ?? p.index.stage}</Text>}
        {event && !isLive && <Text dimColor>Not working now. Last heard from at {clock(event.at)}.</Text>}
        {event && isLive && event.total ? <Progress label={event.text} value={event.done ?? 0} max={event.total} valueText={`${event.done ?? 0} of ${event.total}`} /> : null}
        <Box flexDirection="column">
          {p.feed.filter(x => x.kind !== 'progress').slice(-4).reverse().map(x => <Text dimColor>{clock(x.at)} {x.kind === 'stopped' ? 'Stopped: ' : ''}{x.text}</Text>)}
        </Box>
        {words !== '' && <Text>{words}</Text>}

        {done && (
          <Box flexDirection="column">
            <Text>{!done.ok ? `! ${done.text}${done.isBack ? ' Your answer still stands.' : ''}` : done.isBack ? `↶ Taken back. ${done.title}` : `✓ Recorded. ${done.title}`}</Text>
            {done.record && !isOvertaken(p, done.record) && <Button key="undo" onPress={async () => {
              const r = done.record!
              await refresh($)
              if (pack && !isOvertaken(pack, r)) await send($, takeBack(r, await $.clock.now()), done.title)
            }}>↶ Take it back</Button>}
          </Box>
        )}

        {total === 0 ? (
          <Box flexDirection="column">
            <Text bold>Nothing needs you</Text>
            <Text>{p.index.next.why}</Text>
          </Box>
        ) : (
          <Box flexDirection="column" gap={1}>
            <Text bold>{total} waiting for you</Text>
            <Box flexDirection="row" flexWrap="wrap" gap={1}>
              {rows.map(r => <Button key={`screen-${r.file}`} variant={r.file === file ? 'primary' : 'secondary'} onPress={goTo(r.file)}>{`${r.title} ${r.waiting}`}</Button>)}
            </Box>
          </Box>
        )}
        {blocked.map(g => <Text dimColor>✕ {g.title} cannot be approved yet: {(g.show.lines ?? []).filter((l: any) => l.state === 'Blocker').length} things stand in the way.</Text>)}

        {total > 0 && who === '' && (
          <Box flexDirection="column">
            <Text>Whose answers are these? The name goes on every record.</Text>
            <Input key="name" label="Your name" submitLabel="keep" onSubmit={(t: string) => {
              const v = t.split(/\s+/).filter(Boolean).join(' ')
              if (v) void (async () => { await $.store.set('name', v); await update($, name, () => v) })()
            }} />
          </Box>
        )}
        {busy ? <Text dimColor>Recording.</Text> : i && who !== '' ? await card(i) : null}
        {who !== '' && total > 0 && <Text dimColor>Answers are recorded as {who}.</Text>}
      </Box>
    )
  })
}
