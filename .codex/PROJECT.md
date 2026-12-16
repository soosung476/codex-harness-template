# Codex Harness Template

- Node.js 22 이상, ESM, Git, Codex CLI. npm 외부 의존성 없음.
- `.codex/harness/`는 배포 엔진, `bin/install.mjs`는 설치기, `templates/`는 설치 대상 프로젝트용 기본값이다.
- `node --test`로 검증한다. 테스트는 임시 저장소와 모의 CLI를 사용하며 모델 호출과 API 키가 필요 없다.
- 이 저장소 자체에서 엔진과 설정을 편집하는 유지보수는 Track 1로 수행한다.
- 공개 예시 및 테스트에는 합성 데이터만 사용한다.
