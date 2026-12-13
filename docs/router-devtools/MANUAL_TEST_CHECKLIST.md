# MANUAL TEST CHECKLIST — Router Devtools (#172)

[라우터 문서](../router/README.md) · [요구사항](./REQUIREMENTS.md) · [설계](./DESIGN.md) · [구현](./IMPLEMENT.md)

| ID | 확인 | 통과 기준 | 시점 | 결과 |
|---|---|---|---|---|
| M-28 | 개발 패널 | 두 라우터에서 매치·검색·loader/action·fetcher·blocker·이동을 비교한다. 캐시 잔여 시간이 줄고 선택한 라우트만 무효화된다. 닫기·라우터 교체·패널 제거 뒤 이전 구독과 타이머가 남지 않는다. 순환 데이터·SSR도 확인한다 | 병합 전 | 통과(2026-12-13). 두 코어 Chromium에서 검색·매치·데이터, TTL 감소, 무효화, fetcher·blocker, 라우터 교체와 프로덕션 비표시를 확인했다. 구독·타이머 정리, 순환 데이터, actionData와 SSR은 자동 테스트로 확인했다 |

## 리뷰 후 재검증

2026-12-13에 두 코어에서 자동 테스트와 빌드된 패널의 Chromium 검증을 통과했다.

- [x] C-1. 첫 fetcher가 120개 항목을 반환한 뒤 두 번째 fetcher를 지연한다. 두 번째 키와 loading 상태가 보이고, 큰 loaderData 옆의 actionData도 읽을 수 있어야 한다.
- [x] W-1. 패널을 닫고 라우터를 폐기한다. 남은 버튼을 눌러도 새 라우터가 자동으로 열리지 않아야 한다. 닫힌 동안 구독과 타이머는 0개여야 한다. 라우터 교체를 예약한 뒤 부모가 다시 그려지기 전에 이전 버튼을 누르는 경우도 두 코어의 Chromium에서 확인했다.

두 코어의 전체 테스트 수와 설치 결과는 [공통 검증 M-29](../router/MANUAL_TEST_CHECKLIST.md#release-checks)에서 확인한다.

## Phase 5 종합 리뷰 보완

부모만 무효화하거나 hydration으로 부모만 갱신할 때 건너뛴 자식 loader의 오류를 유지한다([공통 설계 §7.5](../router/DESIGN.md#error-sources)). 자식의 경계와 부모로 전파된 경계를 모두 검사하고 자식 재시도 성공 후 오류가 해제되는지 확인한다. blocker 목적지에 검색 조건과 해시를 포함한다.

## Phase 6 PR #192 후속 리뷰 보완

- 통과(2026-12-13, `e707a9b` → `b2673c8`). `errorSources` 기반 SSR 오류 출처 전달, 부모 복구, 해시 이동 후 자식 오류 유지와 Routes 탭 경계 오류 표시, `Date`·`Error`·`Map`·`Set`·순환 참조·접근자 미리보기를 두 코어 자동 테스트(`server.test.tsx`, `devtools.test.tsx`)와 설치 패키지에서 확인했다.
