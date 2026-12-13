# @lithent/router 문서 안내

기능별 작업은 아래 표의 **구현**에서 시작한다. 각 폴더는 Phase 1부터 독립적으로 번호를 매기고, 소스와 테스트에서 참조하는 RQ·DC·M 번호는 유지한다.

| 작업 | 요구사항 | 설계 | 구현 | 수동 검증 |
|---|---|---|---|---|
| #171 초기 로딩과 브라우저 훅 | [RQ-38·39](../router-hydration-hooks/REQUIREMENTS.md) | [DC-47·48](../router-hydration-hooks/DESIGN.md) | [구현](../router-hydration-hooks/IMPLEMENT.md) | [M-25·26](../router-hydration-hooks/MANUAL_TEST_CHECKLIST.md) |
| #172 쿠키와 세션 | [RQ-40](../router-cookie-session/REQUIREMENTS.md) | [DC-49·50](../router-cookie-session/DESIGN.md) | [구현](../router-cookie-session/IMPLEMENT.md) | [M-27](../router-cookie-session/MANUAL_TEST_CHECKLIST.md) |
| #172 Router Devtools | [RQ-41](../router-devtools/REQUIREMENTS.md) | [DC-51](../router-devtools/DESIGN.md) | [구현](../router-devtools/IMPLEMENT.md) | [M-28](../router-devtools/MANUAL_TEST_CHECKLIST.md) |

[공통 요구사항](./REQUIREMENTS.md) · [라우터 설계](./DESIGN.md) · [기존 구현 이력](./IMPLEMENT.md) · [공통 검증](./MANUAL_TEST_CHECKLIST.md#release-checks)

세 작업은 2026-12-12에 `feat/router-resource-routes-typed-href`의 `4b9b1def`에서 시작했다.
2026-12-13에 세 기능 모두 Phase 4까지 완료했다. 설치한 패키지의 실행·타입, 두 코어의 브라우저 동작과 번들 크기는 [공통 검증 M-29](./MANUAL_TEST_CHECKLIST.md#release-checks)에 기록했다. 이후 초기 로딩과 훅, Devtools는 종합 리뷰 보완을 Phase 5로 진행했다. 쿠키와 세션은 Phase 4를 유지한다. 아직 패키지를 발행하지 않았다.

## 이전 단계 번호

2026-12-13에 #171·#172 문서를 분리했다. 기존 Phase 0~35는 그대로 두었다.
#162는 기존 Phase 24, #169·#170과 PR #192는 기존 Phase 29~35에서 찾을 수 있다.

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
