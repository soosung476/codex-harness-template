# Codex Harness Template

[![CI](https://github.com/soosung476/codex-harness-template/actions/workflows/ci.yml/badge.svg)](https://github.com/soosung476/codex-harness-template/actions/workflows/ci.yml)
![Node.js 22+](https://img.shields.io/badge/Node.js-22%2B-317647)
![npm dependencies 0](https://img.shields.io/badge/npm_dependencies-0-315b87)

Codex CLI로 기능을 구현하고 별도 세션에서 검수하는 팀용 개발 템플릿입니다. 평소에는 Codex와 직접 작업하고, 수락 기준이 있는 작업에서만 `dev`를 실행합니다. Node.js 실행기가 테스트 종료 코드와 검수 결과를 함께 확인합니다.

| | Track 1 · 기본 | Track 2 · 요청 시 |
|---|---|---|
| 적합한 작업 | 조사, 리뷰, 간단한 수정 | 기능 구현, 복잡한 버그 수정, 회귀 위험이 큰 변경 |
| 실행 | 메인 세션에서 직접 작업 | 개발 → 필수 검증 → 검수 → 필요 시 수정 |
| 결과 | 변경 내용과 검증 보고 | 검증 종료 코드, AC별 근거, 권고 이력, PR 요약 |

## 1. 기존 프로젝트에 설치

macOS 또는 Linux, Node.js 22 이상, Git, [Codex CLI](https://developers.openai.com/codex/cli/)가 필요합니다. 프로젝트 루트에서 아래 명령을 실행합니다. 팀에서는 담당자 한 명이 설치한 파일을 검토하고 커밋하면 됩니다.

```bash
codex --version
codex login status
npx github:soosung476/codex-harness-template --dry-run
npx github:soosung476/codex-harness-template
```

최초 로그인은 `codex login`으로 진행합니다. **API 키를 프로젝트에 넣을 필요가 없습니다.** 로그인 상태는 Codex가 관리합니다. 프로젝트 안에 `CODEX_HOME`을 두지 마세요.

| 설치 파일 | 용도 |
|---|---|
| `AGENTS.md` | 트랙 선택과 작업 규약 |
| `.codex/PROJECT.md` | 팀이 작성하는 기술 스택, 테스트 위치, 주의사항 |
| `.codex/config.toml` | 일반 세션의 기본 샌드박스와 승인 설정 |
| `.codex/verify.json` | 필수 검증 명령, 역할별 선택 설정 |
| `.codex/harness/*.mjs` | 실행기, 판정 로직, Codex CLI 연결 |

기존 파일은 기본적으로 보존합니다. 설치 로그에 `[보존]`이 있으면 기존 규약에 필요한 내용을 병합하세요. 설치기는 `.gitignore`에 개인 설정과 로컬 파일 제외 규칙도 추가합니다. 이미 추적되는 파일에는 적용되지 않습니다.

## 2. 팀의 필수 검증 등록

`.codex/PROJECT.md`를 작성하고 `.codex/verify.json`의 빈 `checks`를 팀의 실제 CI 명령으로 채우세요. 다음은 npm 프로젝트 예시입니다.

```json
{
  "checks": [
    { "id": "test", "argv": ["npm", "test"] },
    { "id": "lint", "argv": ["npm", "run", "lint"] }
  ],
  "roles": {
    "reviewer": { "effort": "high" }
  },
  "timeout_seconds": 900
}
```

- 검사 ID는 영문자로 시작하며 고유해야 합니다. 검증이 비어 있으면 실행을 거부합니다.
- `argv` 첫 항목은 실행 파일, 나머지는 개별 인수입니다. 셸 파이프와 변수 확장은 처리하지 않습니다. 자동 수정, 워치 모드, 대화형 명령은 피하세요.
- `developer`, `reviewer`, `fixer`에 선택적으로 `model`과 `effort`를 지정할 수 있습니다. 설치된 CLI 및 계정에서 지원하는 값을 선택하세요. 생략하면 CLI 기본값을 사용합니다.
- 시간 제한은 단계 및 검증 명령 각각에 적용합니다. 기본 900초, 허용 범위 1~7200초입니다.
- 설치와 팀 설정을 검토하고 커밋한 다음, 깨끗한 작업 브랜치에서 실행하세요. 생성되는 빌드 결과와 캐시도 필요한 만큼 Git에서 제외하세요.

## 3. 작업 실행

Codex에 다음처럼 요청할 수 있습니다.

> Track 2로 이름 검증을 구현해 줘. 공백만 입력하면 거부하고, 정상적인 이름은 기존대로 저장되어야 해.

터미널에서는 프로젝트 루트에 `.harness-local/task.json`을 준비합니다. 설치 후 `mkdir -p .harness-local`로 로컬 폴더를 만들 수 있습니다. [예시 파일](examples/task.json)도 참고하세요.

```json
{
  "title": "이름 입력 검증",
  "acceptance_criteria": [
    "AC-1: 공백만 입력하면 거부한다.",
    "AC-2: 정상적인 이름을 저장한다."
  ],
  "max_fix": 2
}
```

```bash
node .codex/harness/dev.mjs --dry-run --spec .harness-local/task.json
node .codex/harness/dev.mjs --spec .harness-local/task.json
```

`--spec`을 생략하면 표준 입력에서 JSON을 읽습니다. `--dry-run`은 스펙, Git 상태와 검증 설정을 확인하며 모델과 검증 명령은 실행하지 않습니다. Codex 안에서 하위 CLI의 네트워크나 파일 접근이 제한될 때는 터미널에서 실행하세요.

필수 입력은 `title`과 `acceptance_criteria`(1~50개)입니다. AC 번호는 생략할 수 있고 중복은 거부합니다. `goal`은 문자열, `requirements`와 `out_of_scope`는 문자열 배열입니다. `max_fix`는 0~3이며 기본 2입니다. 작업 스펙에 검증 명령을 넣으면 거부합니다.

## 판정과 수정 흐름

```mermaid
flowchart TD
    A[스펙과 Git 상태 확인] --> B[Developer · 구현]
    B --> C[Node.js · 등록된 명령 전부 실행]
    C --> D[Reviewer · 읽기 전용 검수]
    D --> E{종료 코드와 검수 결과 확인}
    E -->|충족| P[PASSED · PR 요약]
    E -->|미충족, 수정 기회 있음| F[Fixer · 수정 및 회귀 테스트]
    F --> C
    E -->|수정 횟수 소진| X[FAILED]
```

각 역할은 [codex exec](https://learn.chatgpt.com/docs/non-interactive-mode)의 별도 `--ephemeral` 세션에서 실행됩니다. 개발·수정에는 `workspace-write`, 검수에는 `read-only`를 지정합니다. 기본 최대 호출 수는 6회입니다.

**통과 조건**

1. 등록한 모든 명령의 실제 종료 코드가 0입니다. 기존 실패도 예외 없이 차단합니다.
2. 모든 수락 기준이 `MET`이고 근거가 비어 있지 않습니다.
3. 새로운 `blocker`와 `major`가 없고, 이전 차단 지적은 이미 해결됐던 항목까지 전부 `RESOLVED`입니다.
4. 검증과 검수 동안 Git이 보는 변경 파일의 내용 및 모드가 유지됩니다. 검증 명령이 만드는 캐시·리포트 파일은 `.gitignore`에 등록하세요. 바뀐 경로는 중단 사유에 표시됩니다.

`minor`와 `nit`은 라운드별 이력으로 남습니다. 이력에 포함된 권고는 이미 해결됐을 수 있습니다. 수정자가 `DISPUTED`로 이의를 제기해도 검수자가 확인해야 통과합니다. 처리하지 못한 지적은 `NOT_FIXED`로 보고합니다.

### 결과 읽기

진행 정보는 stderr, 결과 JSON은 stdout에 출력합니다. `rounds`에는 검증 결과와 검수 내역, `trail`에는 역할별 시간과 CLI가 제공한 토큰 수가 기록됩니다. 사용량이 없으면 `null`입니다. 검증 로그와 모델 이벤트 원문은 출력하지 않습니다. 실패한 명령은 ID를 확인해 필요한 경우 로컬에서 재현하세요.

| 상태 | 종료 코드 | 의미 |
|---|---:|---|
| `READY` | 0 | 사전 점검 통과 |
| `PASSED` | 0 | 모든 조건 충족, `pr_summary` 제공 |
| `FAILED` | 1 | 검증 실패 또는 미해결 지적이 남음 |
| `ERROR` | 2 | 입력, 설정 또는 작업 트리 상태 확인 필요 |
| `BLOCKED` | 3 | 작성자가 작업을 진행하지 못함 |
| `ABORTED` | 4 | CLI 오류, 빈 근거, 시간 초과, 보호 파일 변경 등 |

중단된 실행이 남긴 파일은 유지합니다. `git status`와 diff를 확인하세요. 실행기는 커밋, 푸시, PR 생성, 자동 복구를 수행하지 않습니다.

## 신뢰 범위와 운영

- **신뢰하는 저장소에서만 실행하세요.** Node.js가 팀 명령을 호스트에서 직접 실행합니다. 프로젝트 스크립트와 테스트에는 변경된 코드가 포함될 수 있습니다. 외부 PR은 격리된 환경에서 검증하세요.
- 자식 프로세스에는 경로와 홈 등 제한한 환경 변수만 전달합니다. 사용자 홈, Git 설정, 인증 파일, 프로젝트 MCP와 로컬 서비스까지 격리하지는 않습니다. `--ignore-user-config`를 사용하므로 사용자 설정에만 등록한 모델 제공자나 프록시는 별도 검토가 필요합니다. `OPENAI_API_KEY`·`CODEX_API_KEY` 같은 키 환경 변수도 전달하지 않으므로 `codex login`으로 저장된 인증을 사용하세요.
- Git 추적 파일과 무시되지 않은 새 파일을 검사합니다. 무시 파일과 저장소 밖의 변경에는 한계가 있습니다. `.codex`, `.agents`, `AGENTS.md`, CI 워크플로와 일부 민감 파일의 변경을 발견하면 중단합니다. 이런 파일의 유지보수는 직접 진행하세요.
- 테스트 종료 코드와 근거 기재 여부를 확인합니다. 근거의 진실성과 테스트 품질은 별도 리뷰가 필요합니다. 조직의 CI와 브랜치 보호를 유지하세요.
- 스펙, 테스트 데이터, 프롬프트에 비밀을 포함하지 마세요. 모델이 작성한 요약과 파일명에도 민감 정보가 섞일 수 있습니다. 결과를 외부에 공유하기 전에 검토하세요.

## 업데이트와 기여

```bash
npx github:soosung476/codex-harness-template --update --dry-run
npx github:soosung476/codex-harness-template --update
```

`--update`는 기존 엔진 파일을 갱신하고 팀 파일은 보존합니다. 없는 파일은 생성합니다. `--force`는 팀 설정까지 덮어쓰므로 변경 내역을 먼저 확인하세요. `--dir PATH`(또는 `--dir=PATH`)와 `--no-gitignore`도 지원합니다. 검토한 버전에 고정하려면 GitHub 주소 뒤에 `#커밋해시`를 붙입니다.

템플릿 자체를 개발할 때는 `npm test`로 테스트하고 `npm run dev -- --dry-run --spec examples/task.json`으로 설정을 확인합니다. 테스트는 임시 Git 저장소와 모의 Codex CLI를 사용합니다. 실제 모델 호출이나 API 키는 필요하지 않습니다.
