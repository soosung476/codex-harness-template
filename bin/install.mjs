#!/usr/bin/env node
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = realpathSync(fileURLToPath(new URL('../', import.meta.url)))
const engine = ['contract', 'runtime', 'dev'].map((name) => `.codex/harness/${name}.mjs`)
const team = {
  'AGENTS.md': 'AGENTS.md',
  '.codex/config.toml': '.codex/config.toml',
  '.codex/PROJECT.md': 'templates/PROJECT.md',
  '.codex/verify.json': 'templates/verify.json',
}
const ignore = [
  '.harness-local/',
  '.env',
  '.env.*',
  '*.pem',
  '*.key',
  '.codex/auth.json',
  '.codex/*.local.*',
  '.codex/sessions/',
  '.codex/history.jsonl',
]

function install(args) {
  if (args.includes('--help')) {
    console.log('codex-harness-template [--dir PATH | --dir=PATH] [--update | --force] [--dry-run] [--no-gitignore]')
    return
  }
  let dir = process.cwd()
  const options = new Set()
  while (args.length) {
    const arg = args.shift()
    if (arg.startsWith('--dir=') && arg.length > 6) dir = arg.slice(6)
    else if (arg === '--dir' && args[0] && !args[0].startsWith('-')) dir = args.shift()
    else if (['--update', '--force', '--dry-run', '--no-gitignore'].includes(arg)) options.add(arg)
    else throw new Error('옵션 오류. --help로 사용법을 확인하세요.')
  }
  if (options.has('--update') && options.has('--force'))
    throw new Error('--update와 --force 중 하나만 지정하세요.')
  const target = realpathSync(dir)
  const dry = options.has('--dry-run')
  if (target === root || !lstatSync(target).isDirectory())
    throw new Error('별도의 프로젝트 디렉터리를 지정하세요.')
  const planned = [...engine, ...Object.keys(team)]
  const useIgnore = !options.has('--no-gitignore')
  for (const name of ['.codex', '.codex/harness', ...planned, ...(useIgnore ? ['.gitignore'] : [])]) {
    const stat = lstatSync(join(target, name), { throwIfNoEntry: false })
    const directory = name === '.codex' || name === '.codex/harness'
    if (stat && !(directory ? stat.isDirectory() : stat.isFile() && stat.nlink === 1)) {
      throw new Error(`설치 대상의 링크 또는 파일 형식을 확인하세요. ${name}`)
    }
  }
  for (const name of planned) {
    const src = join(root, team[name] ?? name)
    const dest = join(target, name)
    const exists = existsSync(dest)
    const overwrite = options.has('--force') || (options.has('--update') && engine.includes(name))
    const action = !exists
      ? '생성'
      : readFileSync(src).equals(readFileSync(dest))
        ? '동일'
        : overwrite
          ? '갱신'
          : '보존'
    console.log(`[${action}] ${name}`)
    if (!dry && ['생성', '갱신'].includes(action)) {
      mkdirSync(dirname(dest), { recursive: true })
      copyFileSync(src, dest)
    }
  }
  if (useIgnore) {
    const dest = join(target, '.gitignore')
    const old = existsSync(dest) ? readFileSync(dest, 'utf8') : ''
    const missing = ignore.filter((x) => !old.split(/\r?\n/).includes(x))
    if (missing.length) {
      console.log('[추가] .gitignore')
      if (!dry)
        appendFileSync(
          dest,
          `${old && !old.endsWith('\n') ? '\n' : ''}# Codex local data\n${missing.join('\n')}\n`,
        )
    }
  }
  console.log(
    dry
      ? '미리보기 완료'
      : 'PROJECT.md와 verify.json을 채우고 보존된 기존 지침을 병합한 뒤 커밋하세요. verify.json의 checks가 비어 있으면 dev 워크플로가 ERROR로 실행을 거부합니다.',
  )
}

try {
  install(process.argv.slice(2))
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
