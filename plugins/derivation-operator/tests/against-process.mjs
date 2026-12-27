// Checks the panel's reading and its records against the process itself, on copies of its invented sample runs.
//   python3 tests/play.py <e2e-derivation> <points>   then   node tests/against-process.mjs <e2e-derivation> <points>
// Any other finished run can be put beside them as <points>/<a name>/<the run's own name>. Each is only copied.
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, relative } from 'node:path'
import assert from 'node:assert/strict'
import { asksMore, elsewhere, isCase, lacking, now, offered, outcome, readFeed, readStages, record, takeBack, waitingOn, waits, warnings } from '../hooks/run.ts'

const [code, points] = process.argv.slice(2)
const run = args => spawnSync('python3', ['-m', 'source_derivation', ...args], { cwd: code, encoding: 'utf8' })
const json = f => JSON.parse(readFileSync(f, 'utf8'))
const files = d => new Map(readdirSync(d, { recursive: true }).map(f => join(d, f)).filter(f => statSync(f).isFile()).map(f => [relative(d, f), createHash('sha1').update(readFileSync(f)).digest('hex')]))
const sha = text => createHash('sha256').update(text).update('\0').digest('hex').slice(0, 12) // as the process digests
const stages = readStages(run(['describe']).stdout)
const scratch = mkdtempSync(join(tmpdir(), 'operator-'))
let copies = 0
const copy = from => { const to = join(scratch, String(++copies), basename(from)); cpSync(from, to, { recursive: true }); return to }

function load(work) {
  const index = json(join(work, 'review/index.json')), items = {}
  let choices = null, feed = []
  for (const r of index.screens) { const s = json(join(work, 'review', r.file)); items[r.file] = [...s.items, ...(s.locks ?? [])]; choices = s['finding choices'] ?? choices }
  try { feed = readFeed(readFileSync(join(work, 'feed.jsonl'), 'utf8')) } catch {}
  return { index, items, choices, feed, stages }
}
const send = (work, r) => {
  const file = join(scratch, 'answer.json'); writeFileSync(file, JSON.stringify([r]))
  const x = run(['import', work, file, '--who', 'panel=A Person']); return outcome(x.status, x.stdout, x.stderr)
}
const find = (work, i) => Object.values(load(work).items).flat().find(x => x.record === i.record && x.target === i.target)

// A full draft for any decision, as a person would fill the form in.
function filled(i, decision, choices) {
  return {
    decision, reason: 'Because the source says so.', rule: 'Such words are marked.', fault: choices?.faults[0], entry: 'The keeper must always ring the bell.',
    stands: 'both', ruling: 'Each holds in its own weather.', terms: i.show.terms?.slice(0, 1).map(t => t.name),
    warnings: Object.fromEntries(warnings(i).map(w => [w.id, { Category: 'Accepted risk', Sentence: 'It is known.' }])),
  }
}

const done = new Set(), ALLOWED = /^(records\.jsonl|records\.sha256|not-taken\.json|review\/|gates\.csv|feed\.jsonl)/
try {
  for (const point of readdirSync(points).sort()) {
    const from = join(points, point, readdirSync(join(points, point))[0]), work = copy(from), printed = run(['review', work])
    assert.equal(printed.status, 0, printed.stderr)
    const p = load(work), asked = i => waits(i) || i.record === 'Gate approval' && i.decisions.length > 1 // a gate that was decided can be decided again
    // reading: every figure is the process's own
    for (const r of p.index.screens) assert.equal(waitingOn(p, r.file).length, r.waiting, `${point} ${r.file}`)
    assert.ok(now(p) >= 0, `${point}: the stage "${p.index.stage}" is one of the designed ones`)
    console.log(`point ${point}: ${p.stages[now(p)].name}, ${p.index.screens.map(r => `${r.title} ${r.waiting}`).join(', ')}`)

    for (const i of Object.values(p.items).flat().filter(asked)) {
      assert.deepEqual([...offered(i), ...elsewhere(i)].sort(), [...i.decisions].sort())
      for (const decision of offered(i)) {
        const kind = `${i.record}${i.target.startsWith('case/') ? ' on a kind of case' : ''}${i.show.set === 'terms' ? ' on terms' : ''}${i.record === 'Gate approval' ? ` ${i.target.split('/')[0]}` : ''}: ${decision}`
        if (done.has(kind)) continue
        done.add(kind)
        const d = asksMore(i, decision) ? filled(i, decision, p.choices) : { decision }
        assert.equal(lacking(i, d), '', kind)
        const one = copy(work), before = files(one), r = record(p.index.run, i, d, Date.now())
        // out of date: refused, and nothing recorded
        const gone = isCase(i) ? { Target: `case/${i.show.lens}/${sha('gone')}`, 'Seen digest': sha('gone'), Details: { ...r.Details, Items: ['gone'] } } : { 'Seen digest': '000000000000' }
        const old = send(one, { ...r, ...gone })
        assert.equal(old.ok, false, `${kind}, out of date`)
        assert.match(old.text, /has changed since you saw it/, `${kind}, out of date`)
        assert.deepEqual(find(one, i).answer, i.answer)
        // as shown: taken, under the person's name, and nothing else changed
        const got = send(one, r)
        assert.equal(got.ok, true, `${kind}: ${got.text}`)
        const line = readFileSync(join(one, 'records.jsonl'), 'utf8').trim().split('\n').map(JSON.parse).find(x => x['Record ID'] === r['Record ID'])
        assert.equal(line.By, 'A Person'); assert.equal(line.Decision, decision)
        const after = files(one), moved = [...new Set([...before.keys(), ...after.keys()])].filter(f => before.get(f) !== after.get(f))
        assert.deepEqual(moved.filter(f => !ALLOWED.test(f)), [], `${kind} changed other files`)
        // taken back: asked again
        const undone = send(one, takeBack(r, Date.now()))
        assert.equal(undone.ok, true, `${kind}, taken back: ${undone.text}`)
        const again = find(one, i)
        assert.ok(again && again.answer === null, `${kind} is asked again`)
        console.log(`  ✓ ${kind}`)
        rmSync(join(one, '..'), { recursive: true })
      }
    }
  }
  // kinds that the played run never reaches: their form alone, by the process's own check
  const pack = join(code, 'review-page/sample/tidewell/review'), forms = []
  for (const f of ['names.json', 'map-SRC-1.json', 'wording.json']) for (const i of json(join(pack, f)).items) for (const decision of offered(i)) {
    const kind = `${i.record}: ${decision}`; if (done.has(kind)) continue; done.add(kind)
    forms.push([kind, { ...record('tidewell', i, filled(i, decision, null), Date.now()) }])
  }
  const said = JSON.parse(execFileSync('python3', ['-c', 'import json,sys\nfrom source_derivation.core import records\nprint(json.dumps([records.faults(r) for _,r in json.load(sys.stdin)]))'], { cwd: code, input: JSON.stringify(forms), encoding: 'utf8' }))
  forms.forEach(([kind], n) => { assert.deepEqual(said[n], [], kind); console.log(`  ✓ ${kind} (form only)`) })
  console.log(`${done.size} kinds of decision checked`)
} finally { rmSync(scratch, { recursive: true, force: true }) }
