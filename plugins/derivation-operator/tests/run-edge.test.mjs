import assert from 'node:assert/strict'
import { test } from 'node:test'

import { lacking, now, outcome } from '../hooks/run.ts'

test('a record that was added is not said to be lost when the import fails afterwards', () => {
  // `import` prints this line once the records are written, and only then writes the review pack again, which can fail
  const said = outcome('1 added, 0 already there, 0 stale, 0 refused.\n', 'Traceback (most recent call last):\nOSError: No space left on device\n')
  assert.doesNotMatch(said.text, /not recorded/i)
})

test('the stage is known with no feed, and after a command that stopped before any stage', () => {
  const stages = [{ name: 'Structure', codes: ['Structure'] }, { name: 'Calibrate', codes: ['Calibration'] }, { name: 'Extract', codes: ['Extraction'] }]
  const pack = (stage, feed) => ({ index: { stage }, items: {}, choices: null, feed, stages })
  const event = (stage, kind) => ({ at: '2026-01-02T09:50:00+00:00', stage, kind, text: 'x' })
  assert.equal(now(pack('Extraction, read', [])), 2)
  assert.equal(now(pack('Extraction, calibrating', [])), 1)
  // `run` opens the feed with a blank stage, so a run that stops at once leaves an event with none
  assert.equal(now(pack('Extraction, read', [event('Extraction', 'finished'), event('', 'stopped')])), 2)
})

test('a finding whose text was cleared is not recorded as if it had been left alone', () => {
  const item = { record: 'Finding verdict', target: 'finding/F1', decisions: ['OK', 'Fix', 'Reject'], 'reason for': [], details: { Finding: 'F1' }, show: { finding: { statement: 'The bell is rung.', conditions: '', duty: '', table: 'T1' } } }
  const draft = { decision: 'Fix', fault: 'Wrong meaning', conditions: 'At dusk' }
  assert.equal(lacking(item, draft), '')
  assert.notEqual(lacking(item, { ...draft, entry: '  ' }), '')
})
