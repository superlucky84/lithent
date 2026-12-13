# DESIGN — Router Devtools (#172)

[라우터 문서](../router/README.md) · [요구사항](./REQUIREMENTS.md) · [구현](./IMPLEMENT.md) · [수동 검증](./MANUAL_TEST_CHECKLIST.md)

- [x] DC-51 (M-28) `@lithent/router/devtools`의 RouterDevtools를 개발 모드에서만 불러온다. router prop을 우선하고 없으면 현재 라우터를 구독한다. 캐시의 실제 저장 시각과 staleTime을 사용하고 fetcher·blocker는 각 저장소에서 읽는다. 변경은 명시적인 invalidate 버튼으로 한정한다. 렌더할 때 스냅샷을 텍스트로 처리하고 순환 참조를 견디며 해제 시 구독·타이머를 정리한다. 앱 데이터를 외부에 전송하지 않는다.

## 구독과 상태 표시

- 패널은 닫힌 상태로 시작한다. 열려 있을 때만 `router.subscribe`로 이동을 추적하고, 라우터를 바꾸면 이전 구독을 해제한다. 라우터가 폐기되면 패널을 닫는다.
- 캐시와 활동 화면은 이동 이벤트 없이 바뀌는 값을 250ms마다 읽는다. 짧은 요청은 두 조회 사이에 끝날 수 있다. 관찰을 위해 blocker나 fetcher를 등록하지 않는다.
- 미리 읽은 URL과 현재 URL을 구분한다. 무효화 버튼은 같은 라우트 ID의 모든 URL에 적용되며 버튼 옆에 범위를 표시한다.
- 미리보기는 값의 깊이와 길이를 제한하고 접근자를 실행하지 않는다. 항목 수 제한은 라우트의 각 필드와 fetcher별 데이터에 독립적으로 적용한다. 키와 요청 상태는 이 제한에서 제외한다.
- 닫힌 패널은 폐기 여부를 주기적으로 조회하지 않는다. 열기 버튼을 누를 때 다시 확인하고 폐기된 라우터의 열기 요청을 버린다.

## 배포

개발·테스트 빌드에서만 캐시와 TTL 계산기를 내부에서 조회할 수 있다. 브라우저에 환경 정보가 없어도 라우터는 동작한다.
SSR에서는 패널을 그리지 않는다. README에는 개발 모드 분기 예제를 제공한다. 번들러가 DEV 분기의 정적 import까지 제거하도록 `sideEffects`에는 실행 부작용이 있는 CLI 경로만 명시한다.

## Phase 5 종합 리뷰 보완

- blocker 목적지에 검색 조건과 해시를 포함한다.
- 부모만 무효화하거나 hydration으로 부모만 갱신할 때 건너뛴 자식 loader의 오류를 유지하는 코어·SSR 계약은 [공통 설계 §7.5](../router/DESIGN.md#error-sources)에서 관리한다. 자식의 경계와 부모로 전파된 경계를 모두 검사하고 자식 재시도 성공 후 오류가 해제되는지 확인한다.

## Phase 6 PR #192 후속 리뷰 보완

- 코어·SSR의 `errorSources` 출처 보존([공통 설계 §7.5](../router/DESIGN.md#error-sources))에 맞춰 Devtools Routes 탭이 경계 오류를 표시한다.
- 미리보기 포맷터는 `Date`·`Error`·`Map`·`Set`을 안전하게 표현하며, 순환 참조와 접근자(getter)를 실행하지 않고 보호한다(`packages/router/src/devtools.tsx`).
