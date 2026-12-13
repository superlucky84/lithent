# IMPLEMENT — 쿠키와 세션 (#172)

[라우터 문서](../router/README.md) · [요구사항](./REQUIREMENTS.md) · [설계](./DESIGN.md) · [수동 검증](./MANUAL_TEST_CHECKLIST.md)

기준 커밋 `4b9b1def`. 2026-12-12의 검사 결과는 [공통 검증 M-29](../router/MANUAL_TEST_CHECKLIST.md#release-checks)에 정리했다.

## Phase 1 — 서명 쿠키: done

Refs: RQ-40, DC-49, M-27

- [x] `@lithent/router/server`에서 `createCookie`를 제공한다. HMAC 서명, 변조, 이름 변경, 이전 키 검증과 새 키로 재서명을 확인했다.
- [x] 리뷰에서 발견한 최종 쿠키 속성 검사(W-2)를 보완했다. 브라우저 훅과 함께 두 코어에서 집중 검사 각 10건을 통과했고 재검토 결과는 APPROVE였다.
- 빌드한 서버 모듈을 ESM·CommonJS로 불러와 실제 middleware의 키 교체를 확인했다. strict Node16·NodeNext 소비자 검사도 통과했다.

Files:
- `docs/router-cookie-session/DESIGN.md` (added)
- `docs/router-cookie-session/IMPLEMENT.md` (added)
- `docs/router-cookie-session/MANUAL_TEST_CHECKLIST.md` (added)
- `docs/router-cookie-session/REQUIREMENTS.md` (added)
- `packages/router/README.md` (modified)
- `packages/router/src/cookie.ts` (added)
- `packages/router/src/server.tsx` (modified)
- `packages/router/src/tests/cookie.test.ts` (added)

## Phase 2 — 쿠키 세션: done

Refs: RQ-40, DC-50, M-27

- [x] 쿠키 왕복을 기반으로 `createCookieSessionStorage`를 구현했다. flash 소비·재저장, 파기 시 만료, 4096바이트 경계를 검증했다.
- 모의 HTTPS에서 저장·소비·삭제를 확인했다. ESM·CommonJS 실행과 strict Node16·NodeNext 검사, 빌드·타입·ESLint·Prettier가 통과했다.

Files:
- `packages/router/README.md` (modified)
- `packages/router/src/server.tsx` (modified)
- `packages/router/src/session.ts` (added)
- `packages/router/src/tests/session.test.ts` (added)

## Phase 3 — Test Hardening: done

Refs: RQ-40, DC-49, DC-50, M-27

- [x] 2026-12-13. `pnpm test:router`로 기준을 확인하고 쿠키 서명 검증 생략과 소비한 flash 재사용 변이 2건을 추가했다. 두 코어에서 모두 검출했다. [전체 결과](../router/MANUAL_TEST_CHECKLIST.md#release-checks)

Files:
- `docs/router-cookie-session/IMPLEMENT.md` (modified)
- `packages/router/scripts/check-mutations.mjs` (modified)

## Phase 4 — Integration Test: done

Refs: RQ-40, DC-49, DC-50, M-27, RQ-42, DC-52, M-29

- [x] 2026-12-13. Phase 3의 두 코어 변이 검사 통과 후 `verify:release` 소비자 검사를 확장했다. 설치한 서버 진입점에서 서명 키 교체, 이전 키로 새 서명을 읽을 수 없는지, 일반 값 보존과 flash 소비 후 재저장, 만료 헤더를 두 모듈 형식으로 확인했다. 브라우저 진입점에 서버 API가 노출되지 않고 클라이언트 번들에도 서버 모듈이 포함되지 않았다. [공통 검증 M-29](../router/MANUAL_TEST_CHECKLIST.md#release-checks)

Files:
- `CHANGELOG.md` (modified)
- `docs/router-cookie-session/IMPLEMENT.md` (modified)
- `docs/router/DESIGN.md` (modified)
- `docs/router/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/router/README.md` (modified)
- `packages/router/README.md` (modified)
- `scripts/verify-release.mjs` (modified)

## Phase 5 — PR #192 후속 리뷰: done

Refs: RQ-40, DC-49, M-27, RQ-42, DC-52, M-29

- [x] [PR #192 후속 리뷰](https://github.com/superlucky84/lithent/pull/192#issuecomment-7666772975). 쿠키 직렬화 시 expires에 null, 문자열, 무효한 Date 또는 Date를 흉내 낸 객체가 들어오면 TypeError(Invalid cookie expiry)를 반환하는지 검사한다.

Files:
- `docs/router-cookie-session/IMPLEMENT.md` (modified)
- `docs/router/MANUAL_TEST_CHECKLIST.md` (modified)
- `packages/router/src/cookie.ts` (modified)
- `packages/router/src/tests/cookie.test.ts` (modified)

## Handoff

- 기준 커밋 `b2673c8` (PR [#192](https://github.com/superlucky84/lithent/pull/192) 병합). Phase 1~5 완료 및 `@lithent/router@0.4.0` 발행 완료(2026-12-13, Validate `49077490189`). 공통 검증은 [M-29](../router/MANUAL_TEST_CHECKLIST.md#release-checks), 전체 후속 안내는 [docs/router/IMPLEMENT.md](../router/IMPLEMENT.md)에 있다.
