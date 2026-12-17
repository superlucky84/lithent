# IMPLEMENT — 공식 라우터 (`@lithent/router`)

- 관련 문서: [README.md](./README.md) · [REQUIREMENTS.md](./REQUIREMENTS.md) → [DESIGN.md](./DESIGN.md) → [MANUAL_TEST_CHECKLIST.md](./MANUAL_TEST_CHECKLIST.md)
- 실행 환경 메모: Node 22 컨테이너에서는 `pnpm_config_runtime_on_fail=ignore`를 붙여 pnpm을 실행한다(`REQUIREMENTS.md` §4). 두 코어 실행은 `LITHENT_CORE=concurrent`.

## 마일스톤 및 기능별 구현 요약

완료·배포된 각 마일스톤의 Phase별 상세 기록(`Refs:`·`Files:` 원문 포함)은 아래 문서에서 관리한다.

| 버전 | 범위 | Phase | 상세 구현 문서 | 상태 |
|---|---|---|---|---|
| `0.1.0` | 초기 코어·SSR·Vite·`flatRoutes`·템플릿·0.1.0 발행 | Phase 0~12 | [history/0.1-core/IMPLEMENT.md](./history/0.1-core/IMPLEMENT.md) | done (`@lithent/router@0.1.0`, 2026-12-03) |
| `0.2.0` | `#149`~`#155` 멀티 라우터·`meta`/`links`·`serverLoaders`·TanStack·`action` | Phase 13~20 | [history/0.2-data-actions/IMPLEMENT.md](./history/0.2-data-actions/IMPLEMENT.md) | done (`@lithent/router@0.2.0`, 2026-12-07) |
| `0.3.0` | `#160`~`#163`·`<Scripts />` Fetcher·`+types`·미들웨어·SSG·VT·Hash | Phase 21~28 | [history/0.3-framework-features/IMPLEMENT.md](./history/0.3-framework-features/IMPLEMENT.md) | done (`@lithent/router@0.3.0`, 2026-12-11) |
| `0.4.0` | `#169` 리소스·헤더, `#170` `href`, PR #192 리뷰 | Phase 29~35 | [history/0.4-resources-href/IMPLEMENT.md](./history/0.4-resources-href/IMPLEMENT.md) | done (`@lithent/router@0.4.0`, 2026-12-13) |
| `0.4.0` | `#171` 초기 로딩과 브라우저 훅 | Phase 1~5 | [router-hydration-hooks/IMPLEMENT.md](../router-hydration-hooks/IMPLEMENT.md) | done (`@lithent/router@0.4.0`, 2026-12-13) |
| `0.4.0` | `#172` 쿠키와 세션 | Phase 1~5 | [router-cookie-session/IMPLEMENT.md](../router-cookie-session/IMPLEMENT.md) | done (`@lithent/router@0.4.0`, 2026-12-13) |
| `0.4.0` | `#172` Router Devtools | Phase 1~6 | [router-devtools/IMPLEMENT.md](../router-devtools/IMPLEMENT.md) | done (`@lithent/router@0.4.0`, 2026-12-13) |
| `0.5.0` | 메모리 세션(`#172` 후속), 템플릿 `^0.4.0`, 가이드·스킬 동기화 | Phase 0~7 | [router-0.4-followup/IMPLEMENT.md](../router-0.4-followup/IMPLEMENT.md) | done (`@lithent/router@0.5.0`, 2026-12-13) |

## 주제별·마일스톤별 문서 분리

Refs: RQ-42, DC-52, M-29

- 2026-12-13 (PR #192): `#171`·`#172`의 요구사항, 설계, 구현 이력과 수동 검증을 기능별 폴더(`router-hydration-hooks`, `router-cookie-session`, `router-devtools`)로 분리했다. 이전 번호와 현재 위치는 [문서 안내](./README.md)에 있다.
- 2026-12-13 (0.4.0 발행 후 정리): 기존 `docs/router/`에 누적돼 있던 0.1.0~0.4.0 이력(Phase 0~35, `RQ-1`~`RQ-37`, `DC-28`~`DC-46`, `M-1`~`M-24`)을 `docs/router/history/` 아래 4개 마일스톤 폴더로 분리하고, 공통 허브(`docs/router/`)와 `#171`·`#172` 3개 폴더의 설계·체크리스트·Handoff를 `@lithent/router@0.4.0` 배포 완료(`b2673c8`) 기준으로 동기화했다.

Files:
- `RELEASING.md` (modified)
- `docs/router/DESIGN.md` (modified)
- `docs/router/IMPLEMENT.md` (modified)
- `docs/router/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/router/README.md` (modified)
- `docs/router/REQUIREMENTS.md` (modified)
- `docs/router/history/0.1-core/DESIGN.md` (added)
- `docs/router/history/0.1-core/IMPLEMENT.md` (added)
- `docs/router/history/0.1-core/MANUAL_TEST_CHECKLIST.md` (added)
- `docs/router/history/0.1-core/REQUIREMENTS.md` (added)
- `docs/router/history/0.2-data-actions/DESIGN.md` (added)
- `docs/router/history/0.2-data-actions/IMPLEMENT.md` (added)
- `docs/router/history/0.2-data-actions/MANUAL_TEST_CHECKLIST.md` (added)
- `docs/router/history/0.2-data-actions/REQUIREMENTS.md` (added)
- `docs/router/history/0.3-framework-features/DESIGN.md` (added)
- `docs/router/history/0.3-framework-features/IMPLEMENT.md` (added)
- `docs/router/history/0.3-framework-features/MANUAL_TEST_CHECKLIST.md` (added)
- `docs/router/history/0.3-framework-features/REQUIREMENTS.md` (added)
- `docs/router/history/0.4-resources-href/DESIGN.md` (added)
- `docs/router/history/0.4-resources-href/IMPLEMENT.md` (added)
- `docs/router/history/0.4-resources-href/MANUAL_TEST_CHECKLIST.md` (added)
- `docs/router/history/0.4-resources-href/REQUIREMENTS.md` (added)
- `docs/router-cookie-session/DESIGN.md` (modified)
- `docs/router-cookie-session/IMPLEMENT.md` (modified)
- `docs/router-cookie-session/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/router-devtools/DESIGN.md` (modified)
- `docs/router-devtools/IMPLEMENT.md` (modified)
- `docs/router-devtools/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/router-hydration-hooks/IMPLEMENT.md` (modified)

## Handoff

- **완료 기준 커밋**: `f52423c` (`main`, PR [#194](https://github.com/superlucky84/lithent/pull/194) 병합).
- **발행 상태**: `@lithent/router@0.5.0` npm 발행 및 [GitHub Release](https://github.com/superlucky84/lithent/releases/tag/%40lithent/router%400.5.0) 게시 완료 (2026-12-13, Validate `49096406896`, 태그 `@lithent/router@0.5.0`).
- **완료 범위**: `0.1.0`~`0.5.0` 전체(Phase 0~35, `#169`·`#170`, `#171` Phase 1~5, `#172` 쿠키·세션 Phase 1~5 및 Devtools Phase 1~6, `0.4.0` 후속 `router-0.4-followup` Phase 0~7).
- **남은 후속 작업**:
  1. ~~필요 시 `DC-17`에 따라 `createLithent/{basic,express}` 템플릿 의존성을 `@lithent/router ^0.5.0`으로 상향.~~ 완료(2026-12-17): 템플릿 코드는 그대로 두고 의존성 범위만 올렸다. npm에서 받은 0.5.0으로 두 템플릿의 설치·타입 검사·빌드를 확인했다.
  2. 후속 라우터 연계 작업(`#176 agent-router` 등)은 `docs/router/`에 누적하지 않고 별도 기능 폴더로 시작한다. `#176`은 [docs/router-agent](../router-agent/REQUIREMENTS.md)에서 진행한다(2026-12-17 설계 시작).
