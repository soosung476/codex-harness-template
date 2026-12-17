export class InputError extends Error {}

const record = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const text = (v) => typeof v === 'string' && v.trim().length > 0
function requireInput(ok, message) {
  if (!ok) throw new InputError(message)
}

function keys(value, allowed, where) {
  requireInput(
    record(value) && Object.keys(value).every((k) => allowed.includes(k)),
    `${where} 형식이나 필드 이름을 확인하세요.`,
  )
}

export function parseSpec(value) {
  keys(value, ['title', 'goal', 'requirements', 'out_of_scope', 'acceptance_criteria', 'max_fix'], '스펙')
  const {
    title,
    goal = '',
    requirements = [],
    out_of_scope = [],
    acceptance_criteria: ac,
    max_fix = 2,
  } = value
  requireInput(text(title) && typeof goal === 'string', '제목과 목적을 확인하세요.')
  for (const list of [requirements, out_of_scope, ac]) {
    requireInput(Array.isArray(list) && list.every(text), '목록에는 내용이 있는 문자열만 허용합니다.')
  }
  requireInput(ac.length > 0 && ac.length <= 50, '수락 기준은 1~50개가 필요합니다.')
  requireInput(Number.isInteger(max_fix) && max_fix >= 0 && max_fix <= 3, 'max_fix는 0~3의 정수입니다.')
  const used = new Set()
  const criteria = ac.map((item) => {
    const body = item.trim()
    const match = /^AC-(\d+)\s*:\s*([\s\S]*)$/i.exec(body)
    if (!match) {
      requireInput(!/^AC-\d+/i.test(body), 'AC 번호 다음에는 콜론과 내용을 적으세요.')
      return { body }
    }
    const n = Number(match[1])
    requireInput(
      Number.isSafeInteger(n) && n > 0 && text(match[2]) && !used.has(n),
      'AC 번호 중복, 빈 내용 또는 잘못된 번호가 있습니다.',
    )
    used.add(n)
    return { body: match[2].trim(), id: `AC-${n}` }
  })
  let next = 1
  for (const item of criteria) {
    if (item.id) continue
    while (used.has(next)) next++
    item.id = `AC-${next++}`
  }
  return { title: title.trim(), goal, requirements, out_of_scope, criteria, max_fix }
}

export function parseConfig(value) {
  keys(value, ['checks', 'roles', 'timeout_seconds'], '검증 설정')
  const { checks, roles = {}, timeout_seconds = 900 } = value
  requireInput(Array.isArray(checks) && checks.length, '.codex/verify.json에 필수 검증을 등록하세요.')
  const ids = new Set()
  for (const check of checks) {
    keys(check, ['id', 'argv'], '검증 항목')
    const { id, argv } = check
    requireInput(
      text(id) && /^[a-zA-Z][\w.-]{0,63}$/.test(id) && !ids.has(id),
      '검증 ID 형식 또는 중복을 확인하세요.',
    )
    ids.add(id)
    requireInput(
      Array.isArray(argv) && argv.length && argv.every((a) => text(a) && !a.includes('\0')),
      'argv는 실행 파일과 인수의 배열입니다.',
    )
  }
  keys(roles, ['developer', 'reviewer', 'fixer'], '역할')
  for (const options of Object.values(roles)) {
    keys(options, ['model', 'effort'], '역할 옵션')
    requireInput(
      options.model === undefined || (text(options.model) && !options.model.startsWith('-')),
      '모델 이름을 확인하세요.',
    )
    requireInput(
      options.effort === undefined || ['minimal', 'low', 'medium', 'high', 'xhigh'].includes(options.effort),
      'effort를 확인하세요.',
    )
  }
  requireInput(
    Number.isInteger(timeout_seconds) && timeout_seconds >= 1 && timeout_seconds <= 7200,
    '제한 시간은 1~7200초입니다.',
  )
  return { checks, roles, timeout_seconds }
}

const str = { type: 'string' }
const choice = (...values) => ({ type: 'string', enum: values })
const obj = (properties) => ({
  type: 'object',
  additionalProperties: false,
  properties,
  required: Object.keys(properties),
})
const keyed = (ids, schema) => obj(Object.fromEntries(ids.map((id) => [id, schema])))

export function schemaFor(role, spec, prior) {
  const acIds = spec.criteria.map((c) => c.id)
  const priorIds = prior.map((f) => f.id)
  if (role !== 'reviewer') {
    return obj({
      status: choice('DONE', 'BLOCKED'),
      summary: str,
      ...(role === 'developer' ? { proofs: keyed(acIds, str) } : {}),
      ...(priorIds.length
        ? { actions: keyed(priorIds, obj({ action: choice('FIXED', 'DISPUTED', 'NOT_FIXED'), detail: str })) }
        : {}),
    })
  }
  return obj({
    summary: str,
    ac: keyed(acIds, obj({ status: choice('MET', 'NOT_MET'), evidence: str })),
    ...(priorIds.length
      ? { prior: keyed(priorIds, obj({ status: choice('RESOLVED', 'UNRESOLVED'), evidence: str })) }
      : {}),
    findings: {
      type: 'array',
      items: obj({
        severity: choice('blocker', 'major', 'minor', 'nit'),
        location: str,
        problem: str,
        evidence: str,
        expected: str,
      }),
    },
  })
}

// Revalidate the exact subset emitted above, including nonblank evidence.
export function validate(schema, value, path = 'report') {
  if (schema.type === 'object' && record(value)) {
    if (
      Object.keys(value).length === schema.required.length &&
      schema.required.every((k) => Object.hasOwn(value, k))
    ) {
      for (const key of schema.required) validate(schema.properties[key], value[key], `${path}.${key}`)
      return
    }
  } else if (schema.type === 'array' && Array.isArray(value)) {
    value.forEach((v, i) => validate(schema.items, v, `${path}[${i}]`))
    return
  } else if (schema.type === 'string' && text(value) && (!schema.enum || schema.enum.includes(value))) {
    return
  }
  throw new Error(`구조화 응답 오류 (${path}). 필수 항목과 근거를 확인하세요.`)
}

export function verdict(spec, checks, review, prior, round) {
  const additions = review.findings.map((f, i) => ({ ...f, id: `R${round}-${i + 1}` }))
  const blocking = (f) => f.severity === 'blocker' || f.severity === 'major'
  const pending = prior.filter((f) => review.prior[f.id].status !== 'RESOLVED')
  const open = [...pending, ...additions.filter(blocking)]
  const unmet = spec.criteria.filter((c) => review.ac[c.id].status !== 'MET').map((c) => c.id)
  const failed = checks.filter((c) => c.exit_code !== 0).map((c) => c.id)
  if (!checks.length) throw new Error('검증 결과가 없습니다.')
  return {
    pass: !open.length && !unmet.length && !failed.length,
    open,
    unmet,
    failed,
    advisories: additions.filter((f) => !blocking(f)),
    history: [...prior, ...additions.filter(blocking)],
  }
}
