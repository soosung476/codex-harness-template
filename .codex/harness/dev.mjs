import { readFileSync } from 'node:fs'
import { InputError, parseConfig, parseSpec, verdict } from './contract.mjs'
import { assertUnchanged, preflight, runChecks, runRole, snapshot } from './runtime.mjs'

const exitCodes = { PASSED: 0, READY: 0, FAILED: 1, ERROR: 2, BLOCKED: 3, ABORTED: 4 }
const clean = (s) => s.replace(/[\r\n]+/g, ' ').replaceAll('|', '\\|')
function prSummary(result, spec) {
  const final = result.rounds.at(-1)
  return [
    `## ${clean(spec.title)}`,
    '',
    ...result.work.map((w) => `- ${w.role} · ${clean(w.summary)}`),
    '',
    '### 최종 검증',
    ...final.checks.map((c) => `- ${c.id} · exit ${c.exit_code}`),
    '',
    '| 기준 | 판정 | 근거 |',
    '|---|---|---|',
    ...spec.criteria.map(({ id, body }) => {
      const { status, evidence } = final.review.ac[id]
      return `| ${id} ${clean(body)} | ${status} | ${clean(evidence)} |`
    }),
    ...(result.advisories.length
      ? [
          '',
          '### 이전 라운드 포함 권고 이력',
          ...result.advisories.map(
            (f) => `- ${f.id} (${f.severity}) ${clean(f.location)} · ${clean(f.problem)}`,
          ),
        ]
      : []),
  ].join('\n')
}

function load(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    throw new InputError('스펙 또는 .codex/verify.json을 읽지 못했습니다. JSON 형식을 확인하세요.')
  }
}

function main(args, out) {
  const dryRun = args.includes('--dry-run')
  const rest = args.filter((a) => a !== '--dry-run')
  if (rest.length && (rest.length !== 2 || rest[0] !== '--spec'))
    throw new InputError('--help로 사용법을 확인하세요.')
  if (!rest.length && process.stdin.isTTY)
    throw new InputError('표준 입력 또는 --spec으로 스펙을 제공하세요.')
  const spec = parseSpec(load(rest[1] ?? 0))
  const base = preflight()
  const config = parseConfig(load('.codex/verify.json'))
  out.title = spec.title
  out.check_ids = config.checks.map((c) => c.id)
  if (dryRun) return 'READY'

  let prior = []
  let open = []
  let feedback = {}
  for (let round = 1; round <= spec.max_fix + 1; round++) {
    const role = round === 1 ? 'developer' : 'fixer'
    const writer = runRole(role, config, spec, open, feedback, out.trail)
    out.work.push({ role, ...writer })
    const before = snapshot(base)
    out.changed_files = before.paths
    if (writer.status === 'BLOCKED') return 'BLOCKED'
    if (!before.paths.length) throw new Error('구현 변경이 없어 검증을 중단했습니다.')
    const entry = { round, checks: [] }
    out.rounds.push(entry)
    const checks = runChecks(config, base, before, entry.checks)
    if (checks.length !== out.check_ids.length || checks.some((c, i) => c.id !== out.check_ids[i])) {
      throw new Error('필수 검증 결과가 누락됐습니다.')
    }
    const review = runRole(
      'reviewer',
      config,
      spec,
      prior,
      { writer, changed_files: before.paths, results: checks },
      out.trail,
    )
    assertUnchanged(base, before)
    const ev = verdict(spec, checks, review, prior, round)
    Object.assign(entry, { review, open: ev.open.map((f) => f.id), unmet: ev.unmet, failed: ev.failed })
    out.advisories.push(...ev.advisories)
    if (ev.pass) {
      out.pr_summary = prSummary(out, spec)
      return 'PASSED'
    }
    prior = ev.history
    open = ev.open
    feedback = {
      checks_run: checks,
      unmet: ev.unmet,
      ac: review.ac,
      summary: review.summary,
      previous: review.prior ?? {},
      advisories: ev.advisories,
    }
  }
  return 'FAILED'
}

if (process.argv.includes('--help')) {
  console.log(
    'node .codex/harness/dev.mjs [--dry-run] [--spec task.json]\n스펙 파일을 생략하면 표준 입력을 사용합니다.',
  )
} else {
  const out = { work: [], rounds: [], advisories: [], trail: [] }
  try {
    out.status = main(process.argv.slice(2), out)
  } catch (error) {
    out.status = error instanceof InputError ? 'ERROR' : 'ABORTED'
    out.reason = error.message
  }
  process.exitCode = exitCodes[out.status]
  console.log(JSON.stringify(out, null, 2))
}
