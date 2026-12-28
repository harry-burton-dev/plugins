// What the panel knows of a run. It reads the review pack that the process writes, and makes records in the form that `import` checks.
// Nothing here decides what waits, what comes next or whether an answer stands: the process says so.

import type { Draft, Rec } from '../types'

export type Item = {
  id: string; record: string; stage: string; target: string; digest: string; decisions: string[]; 'reason for': string[]
  details: Record<string, unknown>; group: string; title: string; show: any; answer: { Decision: string; 'Record ID'?: string } | null; then: string
}
export type Row = { screen: string; file: string; title: string; waiting: number; answered: number }
export type Index = { next: { command: string; why: string }; run: string; made: string; stage: string; screens: Row[] }
export type Event = { at: string; stage: string; kind: string; text: string; source?: string; done?: number; total?: number }
export type Stage = { name: string; codes: string[] }
export type Choices = { faults: string[]; tables: { code: string; name: string }[]; duties: string[] }
export type Pack = { index: Index; items: Record<string, Item[]>; choices: Choices | null; feed: Event[]; stages: Stage[] }

export const BY = 'panel' // the ID that `import --who panel=NAME` turns into the person's name
export const CATEGORIES = ['Accepted risk', 'Known limit of the source', 'Will be fixed later', 'False alarm'] // the review page's list
export const STANDS: [string, string][] = [['a', 'Statement A'], ['b', 'Statement B'], ['both', 'Both, each in its own case'], ['outside', 'Neither: a ruling from outside']]
const ELSEWHERE: Record<string, string[]> = { 'Parse verdict': ['Edit'], 'Piles approval': ['Change'] } // these need the source page or the whole map in view

export const tidy = (s: unknown) => String(s ?? '').split(/\s+/).filter(Boolean).join(' ')
export const isCase = (i: Item) => i.record === 'Queue ruling' && i.target.startsWith('case/')
export const waits = (i: Item) => i.answer === null && !(i.decisions.length === 1 && i.decisions[0] === 'Refuse')
export const offered = (i: Item) => i.decisions.filter(d => !ELSEWHERE[i.record]?.includes(d))
export const elsewhere = (i: Item) => i.decisions.filter(d => ELSEWHERE[i.record]?.includes(d))
export const waitingOn = (p: Pack, file: string) => (p.items[file] ?? []).filter(waits)

export function readFeed(text: string): Event[] {
  return text.split('\n').filter(l => l.startsWith('{') && l.endsWith('}')).map(l => JSON.parse(l) as Event)
}

export function readStages(described: string): Stage[] {
  return JSON.parse(described).stages.map((s: any) => ({ name: s.name, codes: s['code names'] }))
}

// Two labels of the review pack that the definition's code names leave out, by the code name that they stand for.
const LABELS: Record<string, string> = { 'Extraction, calibrating': 'Calibration', 'Extraction, read': 'Extraction' }

/** The designed stage that the process's own name for its work belongs to, or -1. */
export const stageOf = (stages: Stage[], code: string) => stages.findIndex(s => s.codes.includes(LABELS[code] ?? code))

/** Where the run is: the stage of its last event that names one, or of the pack where none does. */
export const now = (p: Pack) => stageOf(p.stages, p.feed.findLast(x => stageOf(p.stages, x.stage) >= 0)?.stage ?? p.index.stage)

/** Whether an answer has been followed by another on the same thing. Taking the old one back would wipe out the new one. */
export const isOvertaken = (p: Pack, r: Rec) => Object.values(p.items).flat().some(i => i.record === r.Kind && i.target === r.Target && i.answer !== null && i.answer['Record ID'] !== r['Record ID'])

/** What a decision still needs before it can be recorded, in words, or "" where one press is enough. */
export function lacking(i: Item, d: Draft): string {
  const x = d.decision ?? ''
  if (isCase(i) && !tidy(d.rule)) return 'Word the rule for this kind of case.'
  if (i.record === 'Gate approval' && x === 'Approve' && warnings(i).some(w => !d.warnings?.[w.id]?.Category || !tidy(d.warnings[w.id]!.Sentence))) return 'Give each warning a category and a sentence.'
  if (x === 'Real conflict' && !d.stands) return 'Say what stands.'
  if (x === 'Real conflict' && ['both', 'outside'].includes(d.stands!) && !tidy(d.ruling)) return 'Write the ruling.'
  if (i.record === 'Finding verdict' && x !== 'OK' && !d.fault) return 'Say what is wrong with it.'
  if (i.record === 'Finding verdict' && x === 'Fix' && d.entry !== undefined && !tidy(d.entry)) return 'The finding cannot be empty. To drop it, reject it.'
  if (i.record === 'Finding verdict' && x === 'Fix' && !Object.keys(corrected(i, d)).length) return 'Correct something first.'
  if (i.show.set === 'terms' && x === 'No' && !d.terms?.length) return 'Tick the terms that are wrong.'
  if (i['reason for'].includes(x) && !tidy(d.reason)) return 'Give a reason.'
  return ''
}

/** Whether a decision opens a form first, whatever the draft holds. */
export const asksMore = (i: Item, decision: string) => lacking(i, { decision }) !== ''

export const warnings = (i: Item): { id: string; text: string }[] => (i.show.lines ?? []).filter((l: any) => l.state === 'Warning')

function corrected(i: Item, d: Draft) {
  const f = i.show.finding, out: Record<string, string> = {}
  if (tidy(d.entry) && tidy(d.entry) !== tidy(f.statement)) out['Corrected entry'] = tidy(d.entry)
  if (d.conditions !== undefined && tidy(d.conditions) !== tidy(f.conditions)) out['Corrected conditions'] = tidy(d.conditions) || 'None'
  if (d.table && d.table !== f.table) out['Corrected table'] = d.table
  if (d.duty && d.duty !== (f.duty || 'None')) out['Corrected duty'] = d.duty
  return out
}

function extra(i: Item, d: Draft): Record<string, unknown> {
  const x = d.decision
  if (i.record === 'Name group') return { 'Agreed name': i.show.agreed, Variants: i.show.variants.map((v: any) => ({ Name: v.name, Ticked: d.ticks?.[v.name] ?? v.ticked })) }
  if (i.record === 'Piles approval') return { Piles: Object.fromEntries(i.show.sections.map((s: any) => [s.section, s.proposed])) }
  if (i.record === 'Gate approval') return { Warnings: x === 'Approve' ? Object.fromEntries(warnings(i).map(w => [w.id, { Category: d.warnings![w.id]!.Category, Sentence: tidy(d.warnings![w.id]!.Sentence) }])) : {} }
  if (i.record === 'Parse verdict' && x === 'Accept') return { Accepts: (i as any).accepts?.[0] ?? 'as parsed' }
  if (isCase(i)) return { Rule: tidy(d.rule), Preview: [], 'Preview note': 'No preview was shown in the panel.' }
  if (x === 'Real conflict') return { 'What stands': d.stands, ...(['both', 'outside'].includes(d.stands!) ? { Ruling: tidy(d.ruling) } : {}) }
  if (i.record === 'Finding verdict' && x !== 'OK') return { Fault: d.fault, ...(x === 'Fix' ? corrected(i, d) : {}) }
  if (i.show.set === 'terms' && x === 'No') return { Span: d.terms }
  return {}
}

const newId = (at: number) => `p-${at.toString(36)}-${Array.from({ length: 10 }, () => Math.floor(Math.random() * 16).toString(16)).join('')}`

/** The record of a decision on an item, as it was shown. */
export function record(run: string, i: Item, d: Draft, at: number): Rec {
  return {
    'Record ID': newId(at), Kind: i.record, Run: run, Stage: i.stage, Target: i.target, 'Seen digest': i.digest,
    Decision: d.decision!, Details: { ...i.details, ...extra(i, d) }, Reason: tidy(d.reason), By: BY, At: new Date(at).toISOString(), Replaces: '',
  }
}

/** The record that only takes another one back, as the review page makes it. */
export function takeBack(r: Rec, at: number): Rec {
  const decision = r.Target.startsWith('case/') || r.Kind === 'Rule' ? 'Withdraw' : r.Kind === 'Gate approval' ? 'Refuse' : r.Decision
  return {
    ...r, 'Record ID': newId(at), Decision: decision, Details: { ...r.Details, Undone: r['Record ID'] }, Reason: 'Taken back in the panel',
    At: new Date(Math.max(at, Date.parse(r.At) + 1)).toISOString(), Replaces: r['Record ID'], 'Seen digest': r.Target.startsWith('case/') ? r['Seen digest'] : 'undone',
  }
}

/** What `import` said of one record. */
export function outcome(stdout: string, stderr: string): { ok: boolean; text: string } {
  const why = stdout.split('\n').find(l => /^ {2}(stale|refused): /.test(l))
  if (/^1 added/m.test(stdout)) return { ok: true, text: '' }
  if (why?.startsWith('  stale')) return { ok: false, text: 'Not recorded. It has changed since you saw it, so look at it again.' }
  const said = why?.replace(/^ {2}refused: .*?\): /, '') ?? (tidy(stderr.trim().split('\n').at(-1)) || 'no reason given')
  return { ok: false, text: `Not recorded. The process said: ${said}` }
}

export type Evidence = { label?: string; words: string; where?: string; marks?: [number, number][] }

/** What the item rests on, in the pack's own words. */
export function evidence(i: Item): Evidence[] {
  const s = i.show, place = (h?: string[]) => (h ?? []).join(', ')
  const at = (text: string, part: string): [number, number][] => { const n = text.indexOf(part); return n < 0 || part === text ? [] : [[Array.from(text.slice(0, n)).length, Array.from(text.slice(0, n + part.length)).length]] }
  if (s.a && s.b) return [s.a, s.b].map((x: any, n: number) => ({ label: `Statement ${'AB'[n]}`, words: x.statement, where: `${x.source}, ${x.place}` }))
  if (s.finding) return [{ label: 'The finding', words: s.finding.statement, where: [s.finding.duty, s.finding.conditions].filter(Boolean).join(', ') }, ...(s.items ?? []).map((x: any) => ({ label: 'The source', words: x.paragraph, where: `${x.source}, ${x.why}`, marks: s.finding.marks }))]
  if (s.items) return s.items.map((x: any) => ({ words: x.paragraph || x.what, where: x.why && x.why !== s.question ? `${x.source}, ${x.why}` : x.source, marks: at(x.paragraph ?? '', x.what) }))
  if (s.statement) return [{ label: 'The finding', words: s.statement }, { label: 'The source', words: s.paragraph || s.quote, where: place(s.headings), marks: at(s.paragraph ?? '', s.quote) }]
  if (s.rule) return (i.details.Preview as any[] ?? []).map(p => ({ label: `${p.before} becomes ${p.after}`, words: p.sentence, where: p.source }))
  if (s.of && s.mark) return [{ words: `You agreed with ${s.yes} of ${s.of} checked. The mark is ${s.mark}.` }]
  if (s.text !== undefined) return [{ label: 'What was read', words: s.corrected || s.text, where: `Page ${s.page}` }]
  return s.paragraph ? [{ words: s.paragraph, where: place(s.headings), marks: s.marks?.length ? s.marks : at(s.paragraph, i.title) }] : []
}

/** The words cut where the marked parts begin and end. Marks count characters as the process does, by code point. */
export function cut(words: string, marks: [number, number][] = []): { text: string; isMarked: boolean }[] {
  const a = Array.from(words), out: { text: string; isMarked: boolean }[] = []
  let from = 0
  for (const [start, end] of [...marks].sort((x, y) => x[0] - y[0])) {
    if (start > from) out.push({ text: a.slice(from, start).join(''), isMarked: false })
    if (end > Math.max(start, from)) out.push({ text: a.slice(Math.max(start, from), end).join(''), isMarked: true })
    from = Math.max(from, end)
  }
  if (from < a.length) out.push({ text: a.slice(from).join(''), isMarked: false })
  return out
}

const ASKED: Record<string, string> = { 'Conflict ruling': 'Do these two conflict?', 'Wording answer': 'Does the finding say what its source says?', Rule: 'Add this rule?' }

/** What is asked, in the pack's own words where it has them. */
export const question = (i: Item): string => i.show.question ?? i.show.flag ?? ASKED[i.record] ?? i.title

/** A reason the process already holds for this decision, for the person to take or leave. */
export const suggested = (i: Item, decision?: string): string => (i.show.agent?.kind === decision ? i.show.agent?.why ?? '' : '')
