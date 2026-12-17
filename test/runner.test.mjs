import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, symlinkSync } from 'node:fs'
import { join, delimiter } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

const install = fileURLToPath(new URL('../bin/install.mjs', import.meta.url))
const spec = { title: 'Sample', acceptance_criteria: ['the value equals 1'], max_fix: 1 }

function project(t) {
  const dir = mkdtempSync(join(tmpdir(), 'harness-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const cwd = join(dir, 'repo')
  mkdirSync(cwd)
  const path = (name) => join(cwd, name)
  const write = (name, s) => writeFileSync(path(name), s)
  const read = (name) => readFileSync(path(name), 'utf8')
  const setup = (...args) => execFileSync(process.execPath, [install, ...args], { cwd, stdio: 'pipe' })
  const git = (...args) => execFileSync('git', args, { cwd, stdio: 'pipe' })
  const commit = () => {
    git('add', '.')
    git(
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.invalid',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '-m',
      'fixture',
    )
  }
  const run = (args = [], data = spec) => {
    const r = spawnSync(process.execPath, ['.codex/harness/dev.mjs', ...args], {
      cwd,
      encoding: 'utf8',
      input: JSON.stringify(data),
      env: {
        ...process.env,
        PATH: dir + delimiter + process.env.PATH,
        HARNESS_SENTINEL: 'must stay private',
      },
    })
    assert.doesNotMatch(r.stdout + r.stderr, /internal-test-output|must stay private/)
    return { ...JSON.parse(r.stdout), code: r.status }
  }
  git('init', '-b', 'main')
  return { dir, path, write, read, setup, commit, run }
}

test('installer dry run, preservation, update and force', (t) => {
  const p = project(t)
  p.setup('--dry-run')
  assert(!existsSync(p.path('AGENTS.md')))
  p.setup()
  const old = p.read('.gitignore')
  p.write('AGENTS.md', 'team')
  p.write('.codex/harness/dev.mjs', 'engine')
  p.setup()
  assert.equal(p.read('.codex/harness/dev.mjs'), 'engine')
  p.setup('--update')
  assert.equal(p.read('AGENTS.md'), 'team')
  assert.notEqual(p.read('.codex/harness/dev.mjs'), 'engine')
  assert.equal(p.read('.gitignore'), old)
  p.setup('--force')
  assert.notEqual(p.read('AGENTS.md'), 'team')
})
test('installer refuses a symlink before writing', (t) => {
  const p = project(t)
  symlinkSync(p.dir, p.path('.codex'))
  assert.throws(() => p.setup('--force'))
  assert(!existsSync(p.path('AGENTS.md')))
})

const cli = `#!/usr/bin/env node
const fs = require('node:fs')
const assert = require('node:assert/strict')
const input = fs.readFileSync(0, 'utf8')
const role = input.split('\\n')[0].split('=')[1]
const mode = fs.readFileSync('mode','utf8')
const arg = flag => process.argv[process.argv.indexOf(flag)+1]
const reviewing = role === 'reviewer'
assert.equal(arg('--sandbox'),reviewing ? 'read-only':'workspace-write')
assert.equal(arg('-a'),'never')
assert(process.argv.includes('--ephemeral'))
assert.equal(process.env.HARNESS_SENTINEL,undefined)
const schema = JSON.parse(fs.readFileSync(arg('--output-schema')))
assert.equal(schema.additionalProperties,false)
assert.equal(arg('--model'),'fixture')
const corrected = fs.existsSync('value') && fs.readFileSync('value','utf8') === '1'
let response
if (reviewing) {
  const ac = { 'AC-1': {status:'MET',evidence:mode === 'blank' ? ' ' : 'value:1'} }
  const finding = { location:'value:1', problem:'wrong value', evidence:'zero', expected:'one' }
  const findings = mode === 'loop' && !corrected
    ? [{ ...finding,severity:'major' },{ ...finding,severity:'nit' }] : []
  response = { summary:'checked', ac, findings }
  if (schema.properties.prior) response.prior = { 'R1-1': { status:'RESOLVED', evidence:'value:1' } }
  if (mode === 'tamper') fs.writeFileSync('value','2')
} else if (role === 'developer') {
  response = { status:mode === 'blocked'?'BLOCKED':'DONE', summary:'initial', proofs:{ 'AC-1':'check value' } }
  if (mode !== 'blocked') fs.writeFileSync('value',mode === 'loop' || mode === 'fail' ? '0':'1')
  if (mode === 'config') fs.writeFileSync('.codex/verify.json','{}')
} else {
  fs.writeFileSync('value','1')
  response = { status:'DONE', summary:'fixed' }
  if (schema.properties.actions) response.actions = { 'R1-1': { action:'FIXED',detail:'changed value' } }
}
console.log(JSON.stringify({type:'turn.completed',usage:{input_tokens:9,output_tokens:2}}))
fs.writeFileSync(arg('--output-last-message'),JSON.stringify(response))
`

function fixture(t, mode) {
  const p = project(t)
  p.setup()
  writeFileSync(join(p.dir, 'codex'), cli, { mode: 0o755 })
  p.write('mode', mode)
  p.write(
    'check.cjs',
    `
    console.log('internal-test-output')
    const fs = require('node:fs')
    if (fs.readFileSync('mode', 'utf8') === 'artifact') fs.writeFileSync('report.out', 'x')
    if (process.env.HARNESS_SENTINEL) process.exit(8)
    if (require('node:fs').readFileSync('value','utf8') !== '1') process.exit(7)
  `,
  )
  const options = { model: 'fixture', effort: 'high' }
  p.write(
    '.codex/verify.json',
    JSON.stringify({
      checks: [
        { id: 'test', argv: [process.execPath, 'check.cjs'] },
        { id: 'syntax', argv: [process.execPath, '--check', 'check.cjs'] },
      ],
      roles: { developer: options, reviewer: options, fixer: options },
    }),
  )
  p.commit()
  return p
}

test('preflight refuses an empty check list', (t) => {
  const p = project(t)
  p.setup()
  p.commit()
  assert.equal(p.run().code, 2)
})
test('dry run and dirty tree never invoke Codex', (t) => {
  const p = fixture(t, 'ok')
  assert.equal(p.run(['--dry-run']).status, 'READY')
  p.write('untracked', 'prior work')
  assert.equal(p.run().status, 'ERROR')
  assert(!existsSync(p.path('value')))
})
test('independent checks, untracked paths, usage, PR summary', (t) => {
  const r = fixture(t, 'ok').run()
  assert.equal(r.status, 'PASSED')
  assert.equal(r.code, 0)
  assert.equal(r.rounds[0].checks.length, 2)
  assert.deepEqual(r.changed_files, ['value'])
  assert.equal(r.trail[0].usage.input_tokens, 9)
  assert.match(r.pr_summary, /AC-1/)
})
test('nonzero exit code overrides positive review', (t) => {
  const r = fixture(t, 'fail').run([], { ...spec, max_fix: 0 })
  assert.equal(r.code, 1)
  assert.equal(r.status, 'FAILED')
  assert.deepEqual(r.rounds[0].failed, ['test'])
  assert.equal(r.rounds[0].checks[0].exit_code, 7)
  assert.equal(r.rounds[0].checks[1].exit_code, 0)
})
test('fix loop rechecks prior finding and retains advisory history', (t) => {
  const r = fixture(t, 'loop').run()
  assert.equal(r.status, 'PASSED')
  assert.equal(r.rounds[1].review.prior['R1-1'].status, 'RESOLVED')
  assert.equal(r.advisories[0].id, 'R1-2')
  assert.deepEqual(
    r.trail.map((c) => c.role),
    ['developer', 'reviewer', 'fixer', 'reviewer'],
  )
})
for (const [mode, status] of [
  ['blocked', 'BLOCKED'],
  ['blank', 'ABORTED'],
  ['tamper', 'ABORTED'],
  ['config', 'ABORTED'],
]) {
  test(`${mode} ends in ${status}`, (t) => {
    const r = fixture(t, mode).run()
    assert.equal(r.status, status)
    assert.equal(r.pr_summary, undefined)
  })
}
test('check artifact aborts with its path and keeps finished results', (t) => {
  const r = fixture(t, 'artifact').run()
  assert.equal(r.status, 'ABORTED')
  assert.match(r.reason, /report\.out/)
  assert.deepEqual(
    r.rounds[0].checks.map((c) => c.id),
    ['test'],
  )
})
test('installer accepts --dir=PATH', (t) => {
  const p = project(t)
  execFileSync(process.execPath, [install, `--dir=${p.path('.')}`], { stdio: 'pipe' })
  assert(existsSync(p.path('AGENTS.md')))
})
