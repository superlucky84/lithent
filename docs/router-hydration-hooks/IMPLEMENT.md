# IMPLEMENT — 초기 로딩과 브라우저 훅 (#171)

[라우터 문서](../router/README.md) · [요구사항](./REQUIREMENTS.md) · [설계](./DESIGN.md) · [수동 검증](./MANUAL_TEST_CHECKLIST.md)

기준 커밋 `4b9b1def`. 2026-12-12의 검사 결과는 [공통 검증 M-29](../router/MANUAL_TEST_CHECKLIST.md#release-checks)에 정리했다.

## Phase 1 — 브라우저 훅: done

Refs: RQ-38, DC-47, M-25

- [x] `useRevalidator`, 바인딩 버전과 `useBeforeUnload`를 구현하고 공개 진입점의 타입과 SSR 동작을 확인했다.
- [x] 리뷰 후 동일 콜백의 독립 해제(C-1), 이동 완료 뒤 재검증 표시(W-1), 역순 완료(S-1)를 확인했다. Chromium에서 두 코어의 마운트·해제와 라우터별 상태를 확인했다.
- 쿠키와 함께 실행한 신규 검사 6건은 구현 전 실패했다. 리뷰 보완 전에는 3건이 실패했고 역순 완료는 통과했다. 보완 후 두 코어에서 집중 테스트 각 10건, 빌드·타입·ESLint·Prettier가 통과했다. 재검토 결과는 APPROVE였다.
- 일반 앱은 기준과 동일한 압축 전 24,642B였다.

Files:
- `docs/router-hydration-hooks/DESIGN.md` (added)
- `docs/router-hydration-hooks/IMPLEMENT.md` (added)
- `docs/router-hydration-hooks/MANUAL_TEST_CHECKLIST.md` (added)
- `docs/router-hydration-hooks/REQUIREMENTS.md` (added)
- `packages/router/README.md` (modified)
- `packages/router/src/hooks.ts` (modified)
- `packages/router/src/index.ts` (modified)
- `packages/router/src/tests/revalidator.test.tsx` (added)

## Phase 2 — 초기 로딩: done

Refs: RQ-39, DC-48, M-26

- [x] 중첩 fallback, SPA, SSR hydration, lazy, HMR과 서버 모듈 분할을 확인했다. 세션과 함께 추가한 검사 8건은 구현 전 실패했다. fallback의 Outlet이 자식을 노출하는 경우와 loader 없는 lazy 페이지의 middleware 대기도 보완했다.
- [x] 리뷰에서 부모 middleware가 끝나기 전 본문 노출(C-1), 자식 fallback의 잘못된 상대 링크(W-1)를 재현했다. 수정 전 두 건 모두 실패했고 수정 후 두 코어의 집중 검사 7파일 각 68건이 통과했다.
- Chromium에서 부모 유지와 화면 전환을 확인했다. 빌드·타입·ESLint·Prettier도 통과했다. 리뷰 보완 전 초기 로딩만 적용한 빌드와 세션·훅 포함 빌드는 압축 전 25,159B로 같았다. Vite parseAst 비교에서 식별자 이름만 달랐고 Brotli는 각각 9,407B와 9,412B였다.

Files:
- `packages/router/README.md` (modified)
- `packages/router/src/components.tsx` (modified)
- `packages/router/src/context.ts` (modified)
- `packages/router/src/router.ts` (modified)
- `packages/router/src/tests/initial-fallback.test.tsx` (added)
- `packages/router/src/tests/split-route.test.ts` (modified)
- `packages/router/src/tests/vite.test.ts` (modified)
- `packages/router/src/vite.ts` (modified)

## Phase 3 — Test Hardening: done

Refs: RQ-38, RQ-39, DC-47, DC-48, M-25, M-26

- [x] 2026-12-13. `pnpm test:router`로 기준을 확인하고 재검증 완료 순서, beforeunload 해제, 하위 fallback의 상대 링크 기준과 부모 middleware 대기에 대한 변이 4건을 추가했다. 두 코어에서 모두 검출했다. [전체 결과](../router/MANUAL_TEST_CHECKLIST.md#release-checks)

Files:
- `docs/router-hydration-hooks/IMPLEMENT.md` (modified)
- `packages/router/scripts/check-mutations.mjs` (modified)

## Phase 4 — Integration Test: done

Refs: RQ-38, RQ-39, DC-47, DC-48, M-25, M-26, RQ-42, DC-52, M-29

- [x] 2026-12-13. Phase 3의 두 코어 변이 검사 통과 후 `verify:release` 소비자 검사를 확장했다. ESM·CommonJS에서 초기 fallback, 재검증 중 일반 훅과 바인딩 훅의 상태 공유, SSR에서의 이탈 훅을 확인했다. Chromium에서 provider → lazy fallback → 본문 전환과 기존 화면 유지를 확인했다. isolated 라우터는 지연 마운트 시에도 `createRouterHooks(router).useRevalidator()`를 사용해야 하므로 README에 명시했다. [공통 검증 M-29](../router/MANUAL_TEST_CHECKLIST.md#release-checks)

Files:
- `CHANGELOG.md` (modified)
- `docs/router-hydration-hooks/IMPLEMENT.md` (modified)
- `docs/router/DESIGN.md` (modified)
- `docs/router/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/router/README.md` (modified)
- `packages/router/README.md` (modified)
- `scripts/verify-release.mjs` (modified)

## Phase 5 — 종합 리뷰 보완: done

Refs: RQ-39, DC-48, M-26, RQ-42, DC-52, M-29

- [x] 검색 검증 후 준비된 부모만 표시하고 loader 없는 lazy middleware도 fallback을 다시 선택한다. 두 코어의 회귀 테스트와 크기를 확인한다.

- 수정 전 실패한 사례와 수정 후 검증 기록은 [M-29](../router/MANUAL_TEST_CHECKLIST.md#release-checks)에 정리했다.

Files:
- `docs/router-hydration-hooks/DESIGN.md` (modified)
- `docs/router-hydration-hooks/IMPLEMENT.md` (modified)
- `docs/router-hydration-hooks/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/router/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/router/README.md` (modified)
- `packages/router/scripts/check-mutations.mjs` (modified)
- `packages/router/src/components.tsx` (modified)
- `packages/router/src/router.ts` (modified)
- `packages/router/src/tests/initial-fallback.test.tsx` (modified)

## Handoff

- 기준 커밋 `b2673c8` (PR [#192](https://github.com/superlucky84/lithent/pull/192) 병합). Phase 1~5 완료 및 `@lithent/router@0.4.0` 발행 완료(2026-12-13, Validate `49077490189`). 공통 검증은 [M-29](../router/MANUAL_TEST_CHECKLIST.md#release-checks), 전체 후속 안내는 [docs/router/IMPLEMENT.md](../router/IMPLEMENT.md)에 있다.
