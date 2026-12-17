import test from 'node:test'
import assert from 'node:assert/strict'
import { parseSpec, parseConfig, schemaFor, validate, verdict } from '../.codex/harness/contract.mjs'

const task = { title: '입력 검증', acceptance_criteria: ['기본값', 'AC-1: 빈 값'] }
const spec = parseSpec(task)
const ac = {
  'AC-1': { status: 'MET', evidence: 'test empty' },
  'AC-2': { status: 'MET', evidence: 'test default' },
}
const report = { ac, summary: '확인', findings: [] }
const review = schemaFor('reviewer', spec, [])

test('explicit IDs are reserved before assigning new ones', () => {
  assert.deepEqual(
    spec.criteria.map((c) => c.id),
    ['AC-2', 'AC-1'],
  )
})
test('invalid and duplicate criteria fail before execution', () => {
  for (const input of [[], [null], [{}], [' '], ['AC-1:'], ['AC-1: A', 'ac-01: B\nC'], 'x']) {
    assert.throws(() => parseSpec({ ...task, acceptance_criteria: input }))
  }
})
test('reject injected commands and invalid fix limits', () => {
  assert.throws(() => parseSpec({ ...task, verify_commands: ['anything'] }))
  for (const max_fix of [4, -1, '1', 1.5]) assert.throws(() => parseSpec({ ...task, max_fix }))
})
test('checks must be named, unique and nonempty', () => {
  const cmd = { id: 'test', argv: ['node', '--test'] }
  for (const checks of [[], [cmd, cmd], [{ id: 'X', argv: [] }], [{ id: 'X', argv: 'node' }]]) {
    assert.throws(() => parseConfig({ checks }))
  }
  assert.deepEqual(parseConfig({ checks: [cmd] }).checks, [cmd])
})
test('blank evidence and unregistered keys fail validation', () => {
  validate(review, report)
  for (const invalid of [
    {},
    { ...ac, other: ac['AC-1'] },
    { ...ac, 'AC-2': { status: 'MET', evidence: '  ' } },
  ]) {
    assert.throws(() => validate(review, { ...report, ac: invalid }))
  }
  assert.throws(() => validate(review, { ...report, verdict: 'PASS' }))
})
test('prior findings require evidence and regressions block', () => {
  const prior = [{ id: 'R1-1', severity: 'major' }]
  const schema = schemaFor('reviewer', spec, prior)
  const r = { ...report, prior: { 'R1-1': { status: 'RESOLVED', evidence: 'line 7' } } }
  assert.throws(() => validate(schema, report))
  validate(schema, r)
  const checks = [{ id: 'test', exit_code: 0 }]
  const ev = verdict(spec, checks, r, prior, 2)
  assert.equal(ev.pass, true)
  r.prior['R1-1'].status = 'UNRESOLVED'
  assert.equal(verdict(spec, checks, r, ev.history, 3).pass, false)
  r.prior['R1-1'].evidence = ''
  assert.throws(() => validate(schema, r))
})
test('missing AC proof of success blocks even without findings', () => {
  const r = structuredClone(report)
  r.ac['AC-1'].status = 'NOT_MET'
  assert.equal(verdict(spec, [{ id: 'tests', exit_code: 0 }], r, [], 1).pass, false)
})
test('argv with NUL is an input error, minimal effort is accepted', () => {
  assert.throws(() => parseConfig({ checks: [{ id: 'X', argv: ['node', 'a\0b'] }] }))
  parseConfig({ checks: [{ id: 'X', argv: ['node'] }], roles: { reviewer: { effort: 'minimal' } } })
})
test('fixer can report an unaddressed finding honestly', () => {
  const schema = schemaFor('fixer', spec, [{ id: 'R1-1' }])
  validate(schema, {
    status: 'BLOCKED',
    summary: '환경 문제',
    actions: { 'R1-1': { action: 'NOT_FIXED', detail: '재현 환경 없음' } },
  })
})
