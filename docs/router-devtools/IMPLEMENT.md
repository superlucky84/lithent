# IMPLEMENT — Router Devtools (#172)

[라우터 문서](../router/README.md) · [요구사항](./REQUIREMENTS.md) · [설계](./DESIGN.md) · [수동 검증](./MANUAL_TEST_CHECKLIST.md)

기준 커밋 `4b9b1def`. 2026-12-12의 검사 결과는 [공통 검증 M-29](../router/MANUAL_TEST_CHECKLIST.md#release-checks)에 정리했다.

## Phase 1 — 개발 패널: done

Refs: RQ-41, DC-51, M-28

- [x] `@lithent/router/devtools` 진입점을 추가했다. 매치·데이터·캐시·활동 조회, 라우트별 무효화, isolated 구독 분리와 정리를 확인했다.
- 구현 전 모듈이 없어 신규 검사가 실패했다. 구현 후 두 코어에서 패널 검사 각 6건을 통과했다. Chromium으로 개발·프로덕션 동작을 확인했고 빌드·타입·ESLint·Prettier, ESM·CJS 실행, strict Node16·NodeNext 검사도 통과했다.
- 패널 추가 전후 일반 앱은 압축 전 25,250B로 같았고 구문 트리의 식별자 이름만 달랐다. Brotli는 9,473B에서 9,450B가 됐다. 미사용과 `import.meta.env.DEV` 조건의 정적·동적 import 세 빌드의 SHA-256이 일치했다.

Files:
- `docs/router-devtools/DESIGN.md` (added)
- `docs/router-devtools/IMPLEMENT.md` (added)
- `docs/router-devtools/MANUAL_TEST_CHECKLIST.md` (added)
- `docs/router-devtools/REQUIREMENTS.md` (added)
- `packages/router/README.md` (modified)
- `packages/router/package.json` (modified)
- `packages/router/src/blocker.ts` (modified)
- `packages/router/src/components.tsx` (modified)
- `packages/router/src/devtools.tsx` (added)
- `packages/router/src/fetcher.ts` (modified)
- `packages/router/src/router.ts` (modified)
- `packages/router/src/tests/devtools.test.tsx` (added)
- `packages/router/vite.config.ts` (modified)

## Phase 2 — 리뷰 보완: done

Refs: RQ-41, DC-51, M-28

2026-12-13. 두 코어에서 리뷰 지적 두 건을 회귀 테스트 세 건으로 재현했다. 수정 전에는 기존 6건만 통과했고 수정 후 9건 모두 통과했다.

- [x] C-1. [미리보기](../../packages/router/src/devtools.tsx)의 항목 제한을 데이터별로 적용한다. 첫 요청이 120개 항목을 반환해도 다른 fetcher의 키와 상태, 큰 loaderData와 함께 받은 actionData를 표시한다.
- [x] W-1. 패널을 닫고 라우터를 폐기한 뒤 이전 열기 요청이 새 라우터에 전달되던 문제를 수정했다. 열기 전에 폐기 상태를 확인하고 열림 상태를 초기화한다. 닫힌 상태에서는 구독이나 타이머를 추가하지 않는다.
- Chromium에서 두 코어의 큰 응답, 두 번째 fetcher의 로딩과 완료, 폐기 후 교체를 확인했다. 빌드·타입·ESLint·Prettier 통과. 일반 앱 Brotli 9,450B.

Files:
- `docs/router-devtools/DESIGN.md` (modified)
- `docs/router-devtools/IMPLEMENT.md` (modified)
- `docs/router-devtools/MANUAL_TEST_CHECKLIST.md` (modified)
- `packages/router/src/devtools.tsx` (modified)
- `packages/router/src/tests/devtools.test.tsx` (modified)

## Phase 3 — Test Hardening: done

Refs: RQ-41, DC-51, M-28

- [x] 2026-12-13. `pnpm test:router`로 기준을 확인하고 미리보기 제한 공유, 폐기된 버튼의 열기 요청 수락, 구독 해제 누락과 타이머 정리 누락 변이 4건을 추가했다. 두 코어에서 모두 검출했다. [전체 결과](../router/MANUAL_TEST_CHECKLIST.md#release-checks)

- 첫 변이 검사에서 버튼을 누를 때 폐기 여부를 확인하지 않아도 다음 렌더링이 열림 상태를 초기화해 검사가 통과했다. 라우터 교체를 예약한 직후, 이전 버튼이 남아 있을 때 클릭하는 테스트를 추가했다. 이 테스트는 두 코어에서 정상 코드로 통과했고 해당 확인을 제거하면 실패했다.

Files:
- `docs/router-devtools/IMPLEMENT.md` (modified)
- `docs/router-devtools/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/router/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/router/README.md` (modified)
- `packages/router/scripts/check-mutations.mjs` (modified)
- `packages/router/src/tests/devtools.test.tsx` (modified)

## Phase 4 — Integration Test: done

Refs: RQ-41, DC-51, M-28, RQ-42, DC-52, M-29

- [x] 2026-12-13. Phase 3의 두 코어 변이 검사 통과 후 `verify:release` 소비자 검사를 확장했다. 설치한 `@lithent/router/devtools`의 실행·타입과 SSR 비표시를 검증했다. 두 코어의 Chromium에서 개발 중 패널 열기와 캐시 조회, 프로덕션 비표시, C-1과 W-1 회귀를 확인했다. DEV 조건의 정적·동적 import 모두 추가 비용 0B다. [공통 검증 M-29](../router/MANUAL_TEST_CHECKLIST.md#release-checks)

Files:
- `CHANGELOG.md` (modified)
- `docs/router-devtools/IMPLEMENT.md` (modified)
- `docs/router/DESIGN.md` (modified)
- `docs/router/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/router/README.md` (modified)
- `packages/router/README.md` (modified)
- `scripts/verify-release.mjs` (modified)

## Phase 5 — 종합 리뷰 보완: done

Refs: RQ-41, DC-51, M-28, RQ-42, DC-52, M-29

- [x] 부분 재검증과 hydration에서 건너뛴 loader 오류를 보존하고 blocker의 검색 조건과 해시를 표시한다. 두 코어의 회귀 테스트와 크기를 확인한다.

- 수정 전 실패한 사례와 수정 후 검증 기록은 [M-29](../router/MANUAL_TEST_CHECKLIST.md#release-checks)에 정리했다.

Files:
- `docs/router-devtools/DESIGN.md` (modified)
- `docs/router-devtools/IMPLEMENT.md` (modified)
- `docs/router-devtools/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/router/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/router/README.md` (modified)
- `packages/router/scripts/check-mutations.mjs` (modified)
- `packages/router/src/router.ts` (modified)
- `packages/router/src/blocker.ts` (modified)
- `packages/router/src/tests/devtools.test.tsx` (modified)

## Phase 6 — PR #192 후속 리뷰: done

Refs: RQ-41, DC-51, M-28, RQ-42, DC-52, M-29

- [x] [PR #192 후속 리뷰](https://github.com/superlucky84/lithent/pull/192#issuecomment-7666772975). 부분 재검증과 SSR hydration에서 오류 경계별로 실패한 라우트 ID를 errorSources에 보존한다. 출처가 없는 이전 형식은 경계 소유 라우트의 오류로 처리한다. 자식의 실패는 유지하고 복구된 부모의 오류는 다시 표시하지 않는다. Routes에서 경계 오류와 Date·Error·Map·Set을 확인한다. 순환 참조와 접근자도 검사한다.

Files:
- `docs/router-devtools/IMPLEMENT.md` (modified)
- `docs/router/MANUAL_TEST_CHECKLIST.md` (modified)
- `packages/router/README.md` (modified)
- `packages/router/scripts/check-mutations.mjs` (modified)
- `packages/router/src/router.ts` (modified)
- `packages/router/src/server.tsx` (modified)
- `packages/router/src/devtools.tsx` (modified)
- `packages/router/src/tests/server.test.tsx` (modified)
- `packages/router/src/tests/devtools.test.tsx` (modified)

## Handoff

- 기준 커밋 `b2673c8` (PR [#192](https://github.com/superlucky84/lithent/pull/192) 병합). Phase 1~6 완료 및 `@lithent/router@0.4.0` 발행 완료(2026-12-13, Validate `49077490189`). 공통 검증은 [M-29](../router/MANUAL_TEST_CHECKLIST.md#release-checks), 전체 후속 안내는 [docs/router/IMPLEMENT.md](../router/IMPLEMENT.md)에 있다.
