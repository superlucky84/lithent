# `@lithent/router` 문서 안내

`@lithent/router`의 doc-driven 문서는 **공통 기준 허브(`docs/router/`)**, **마일스톤별 완료 이력(`docs/router/history/`)**, **기능별 문서(`docs/router-*/`)**로 나뉘어 관리된다. 소스와 테스트에서 참조하는 `RQ`·`DC`·`M` 번호와 `DESIGN.md` §1~§16 구조는 그대로 유지한다.

- **현재 상태 (2026-12-13)**: `@lithent/router@0.5.0` 배포 완료 (PR [#194](https://github.com/superlucky84/lithent/pull/194) 병합 커밋 `f52423c`, Validate `49096406896`, 태그 `@lithent/router@0.5.0`, [GitHub Release](https://github.com/superlucky84/lithent/releases/tag/%40lithent/router%400.5.0)).
- **공통 기준 문서**: [공통 요구사항](./REQUIREMENTS.md) · [공통 설계](./DESIGN.md) · [구현 요약 및 Handoff](./IMPLEMENT.md) · [공통 검증 M-29](./MANUAL_TEST_CHECKLIST.md#release-checks)

## 진행 중 기능별 문서

| 작업 | 요구사항 | 설계 | 구현 | 수동 검증 | 상태 |
|---|---|---|---|---|---|
| `#176` Router ↔ Agent 연결 (`lithent/agent`·WebMCP, `agent-app` 템플릿) | [RQ-43~49](../router-agent/REQUIREMENTS.md) | [DC-53~59](../router-agent/DESIGN.md) | [Phase 0~9](../router-agent/IMPLEMENT.md) | [M-30~35](../router-agent/MANUAL_TEST_CHECKLIST.md) | 설계 중 |

## 0.5.0 기능별 문서 (`0.4.0` 후속, 완료·배포됨)

| 작업 | 요구사항 | 설계 | 구현 | 수동 검증 | 상태 |
|---|---|---|---|---|---|
| 메모리 세션(`#172` 후속), 템플릿 `^0.4.0`, 가이드·스킬 동기화 | [RQ-1~4](../router-0.4-followup/REQUIREMENTS.md) | [DC-1~4](../router-0.4-followup/DESIGN.md) | [Phase 0~7](../router-0.4-followup/IMPLEMENT.md) | [M-1~4](../router-0.4-followup/MANUAL_TEST_CHECKLIST.md) | 완료 (`0.5.0`) |

## 0.4.0 기능별 문서 (`#171`·`#172`, 완료·배포됨)

| 작업 | 요구사항 | 설계 | 구현 | 수동 검증 | 상태 |
|---|---|---|---|---|---|
| `#171` 초기 로딩과 브라우저 훅 | [RQ-38·39](../router-hydration-hooks/REQUIREMENTS.md) | [DC-47·48](../router-hydration-hooks/DESIGN.md) | [Phase 1~5](../router-hydration-hooks/IMPLEMENT.md) | [M-25·26](../router-hydration-hooks/MANUAL_TEST_CHECKLIST.md) | 완료 (`0.4.0`) |
| `#172` 쿠키와 세션 | [RQ-40](../router-cookie-session/REQUIREMENTS.md) | [DC-49·50](../router-cookie-session/DESIGN.md) | [Phase 1~5](../router-cookie-session/IMPLEMENT.md) | [M-27](../router-cookie-session/MANUAL_TEST_CHECKLIST.md) | 완료 (`0.4.0`) |
| `#172` Router Devtools | [RQ-41](../router-devtools/REQUIREMENTS.md) | [DC-51](../router-devtools/DESIGN.md) | [Phase 1~6](../router-devtools/IMPLEMENT.md) | [M-28](../router-devtools/MANUAL_TEST_CHECKLIST.md) | 완료 (`0.4.0`) |

세 작업은 2026-12-12 `feat/router-resource-routes-typed-href`의 `4b9b1def`에서 시작했고, 2026-12-13 PR #192(`b2673c8`)로 병합되어 `@lithent/router@0.4.0`으로 발행됐다. 설치 패키지 실행·타입, 두 코어 브라우저 동작, 번들 크기(9,489 / 9,500B)와 PR #192 후속 리뷰 검증은 [공통 검증 M-29](./MANUAL_TEST_CHECKLIST.md#release-checks)에 기록했다.

## 마일스톤별 완료 이력 (`history/`)

| 버전 | 범위 | 요구사항 | 설계 | 구현 | 수동 검증 |
|---|---|---|---|---|---|
| `0.1.0` | 초기 코어·SSR·Vite·`flatRoutes`·템플릿 | [RQ-1~18](./history/0.1-core/REQUIREMENTS.md) | [스파이크·측정](./history/0.1-core/DESIGN.md) ([DC-1~27](./DESIGN.md)) | [Phase 0~12](./history/0.1-core/IMPLEMENT.md) | [M-1~9](./history/0.1-core/MANUAL_TEST_CHECKLIST.md) |
| `0.2.0` | `#149~#155` 멀티 라우터·`meta`/`links`·`serverLoaders`·TanStack·`action` | [RQ-19~25](./history/0.2-data-actions/REQUIREMENTS.md) | [DC-28~35](./history/0.2-data-actions/DESIGN.md) | [Phase 13~20](./history/0.2-data-actions/IMPLEMENT.md) | [M-10~13](./history/0.2-data-actions/MANUAL_TEST_CHECKLIST.md) |
| `0.3.0` | `#160~#163`·`<Scripts />` Fetcher·`+types`·미들웨어·SSG·VT·Hash | [RQ-26~33](./history/0.3-framework-features/REQUIREMENTS.md) | [DC-36~41](./history/0.3-framework-features/DESIGN.md) | [Phase 21~28](./history/0.3-framework-features/IMPLEMENT.md) | [M-14~19](./history/0.3-framework-features/MANUAL_TEST_CHECKLIST.md) |
| `0.4.0` | `#169` 리소스·헤더, `#170` `href`, PR #192 리뷰 | [RQ-34~37](./history/0.4-resources-href/REQUIREMENTS.md) | [DC-42~46](./history/0.4-resources-href/DESIGN.md) | [Phase 29~35](./history/0.4-resources-href/IMPLEMENT.md) | [M-20~24](./history/0.4-resources-href/MANUAL_TEST_CHECKLIST.md) |

## 이전 단계 번호 (`#171`·`#172` 분리 기록)

2026-12-13에 `#171`·`#172` 문서를 기능별 폴더로 분리했고, 이후 기존 Phase 0~35도 마일스톤별 `history/` 폴더로 정리했다.

| 이전 번호 | 초기 로딩과 훅 | 쿠키와 세션 | Devtools |
|---|---|---|---|
| 36·36a | 1 브라우저 훅과 리뷰 보완 | 1 서명 쿠키와 리뷰 보완 | — |
| 37 | 2 초기 로딩 | 2 쿠키 세션 | — |
| 37a | 2 초기 로딩 리뷰 보완 | — | — |
| 38 | — | — | 1 패널 구현 |
| 38a 제안 | — | — | 2 리뷰 보완 |
| 39 계획 | 3 변이 검사 | 3 변이 검사 | 3 변이 검사 |
| 40 계획 | 4 통합 검증 | 4 통합 검증 | 4 통합 검증 |

이전 단계의 전체 테스트 수와 번들 크기는 해당 시점에 함께 빌드한 라우터 패키지의 결과다. 기능별 개수로 합산하지 않는다.
