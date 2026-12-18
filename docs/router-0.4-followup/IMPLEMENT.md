# IMPLEMENT — `@lithent/router` 0.4.0 후속: 메모리 세션, 템플릿 상향, 문서·스킬 동기화

- 브랜치: `feat/router-memory-session-0.4-followup` / 기준 커밋: `b021a21`
- 관련 문서: [라우터 문서 허브](../router/README.md) · [REQUIREMENTS.md](./REQUIREMENTS.md) → [DESIGN.md](./DESIGN.md) → [MANUAL_TEST_CHECKLIST.md](./MANUAL_TEST_CHECKLIST.md)

| Phase | 내용 | 상태 |
|---|---|---|
| 0 | 문서 작성 (`REQUIREMENTS`, `DESIGN`, `IMPLEMENT`, `MANUAL_TEST_CHECKLIST`) 및 결정 체크리스트 정리 | done |
| 1 | `createMemorySessionStorage` 구현 및 단위 테스트 (`@lithent/router/server`) | done |
| 2 | `createLithent` 템플릿(`basic`, `express`) `@lithent/router ^0.4.0` 상향 | done |
| 3 | `lithentDocs` 가이드(EN/KO), `skills/lithent/reference/router.md`, `packages/router/README.md` 0.4.0 동기화 | done |
| 4 | Test Hardening (변이 검사 추가, 경계값·보안·만료·eviction 강화) | done |
| 5 | Integration Test (두 코어 전체 테스트, `verify:release`, `pnpm size`, `check:scaffold`, 문서·스킬 빌드) | done |
| 6 | 리뷰 보완 (`doc-driven-reviewer-v1` 피드백 반영: 사전 생성 `Cookie` TTL 전파, RFC 6265 헤더 정렬, read-LRU, 테스트·변이·문서 보강) | done |
| 7 | `@lithent/router` `0.5.0` 릴리스 준비 (`package.json`, `CHANGELOG.md`, `RELEASING.md`, `verify:release`, `plan-release`, `verify-plan-consumers`) | done |

## Phase 0 — 문서 작성: done

Refs: RQ-1, RQ-2, RQ-3, RQ-4, DC-1, DC-2, DC-3, DC-4, M-1, M-2, M-3, M-4

- [x] `main`(`b021a21`)에서 피처 브랜치 `feat/router-memory-session-0.4-followup`을 생성했다.
- [x] 기존 코드(`session.ts`, `cookie.ts`, `server.tsx`), `createLithent/{basic,express}/package.json`, `lithentDocs/src/pages/Router*.tsx`, `skills/lithent/reference/router.md`를 점검했다.
- [x] `docs/router-0.4-followup/` 4개 정본 문서 초안과 `DC-1`~`DC-4` 결정 체크리스트를 작성하고 [docs/router/README.md](../router/README.md)에 연결했다.

Files:
- `docs/router-0.4-followup/DESIGN.md` (added)
- `docs/router-0.4-followup/IMPLEMENT.md` (added)
- `docs/router-0.4-followup/MANUAL_TEST_CHECKLIST.md` (added)
- `docs/router-0.4-followup/REQUIREMENTS.md` (added)
- `docs/router/README.md` (modified)

## Phase 1 — `createMemorySessionStorage` 구현: done

Refs: RQ-1, RQ-4, DC-1, M-1

- **진입 기준**: `DC-1` 확정(2026-12-13), 기준 `pnpm test:router` 두 코어 각 32파일 327건 통과.
- **작업 체크리스트**:
  - [x] `packages/router/src/session.ts`에 `Session.id`와 `createMemorySessionStorage` 구현(ID 발급, 스냅샷 격리, TTL 만료, `maxEntries` LRU eviction, 세션 고정 방지, `destroySession` 즉시 삭제).
  - [x] `packages/router/src/server.tsx`에서 `createMemorySessionStorage`, `SessionStorage`, `MemorySessionStorageOptions` 내보내기(브라우저 진입점 `index.ts` 무변경).
  - [x] `packages/router/src/tests/session.test.ts`에 두 코어 단위 테스트 추가(구현 전 5건 실패 → 구현 후 기본·concurrent 코어 각 7/7 통과).
- **검증**: `vitest run src/tests/session.test.ts` 두 코어 각 7/7 통과, `pnpm --filter @lithent/router typecheck` 통과, `pnpm build:router` 통과, `pnpm size` `ROUTER_TYPICAL` 9,489 / 9,500B(+0B).

Files:
- `docs/router-0.4-followup/DESIGN.md` (modified)
- `docs/router-0.4-followup/IMPLEMENT.md` (modified)
- `docs/router-0.4-followup/REQUIREMENTS.md` (modified)
- `packages/router/src/server.tsx` (modified)
- `packages/router/src/session.ts` (modified)
- `packages/router/src/tests/session.test.ts` (modified)

## Phase 2 — `createLithent` 템플릿 `@lithent/router ^0.4.0` 상향: done

Refs: RQ-2, DC-2, M-2

- **진입 기준**: `DC-2` 확정(2026-12-13), `@lithent/router@0.4.0` npm 발행 완료 확인.
- **작업 체크리스트**:
  - [x] `createLithent/basic/package.json` 및 `createLithent/express/package.json`의 `@lithent/router`를 `^0.3.0` → `^0.4.0`으로 상향하고 `pnpm-lock.yaml`을 동기화했다.
- **검증**: `boilerplate-spa-lithent` `type-check`·`build` 통과, `boilerplate-ssr-lithent` `type-check`(`lithent-router typegen && tsc --noEmit`) 통과, `node scripts/check-scaffold.mjs --check` 기본·concurrent 두 코어 모두 통과(코어 격리·SSR 200/404·XSS 이스케이프 확인).

Files:
- `createLithent/basic/package.json` (modified)
- `createLithent/express/package.json` (modified)
- `docs/router-0.4-followup/IMPLEMENT.md` (modified)
- `pnpm-lock.yaml` (modified)

## Phase 3 — `lithentDocs` 가이드, 스킬, 패키지 README 동기화: done

Refs: RQ-3, DC-3, M-3

- **진입 기준**: `DC-3` 확정 및 Phase 1 API 시그니처 확정.
- **작업 체크리스트**:
  - [x] `lithentDocs/src/pages/Router.tsx` (EN/KO): `HydrateFallback`·`fallbackElement`, `useRevalidator`, `useBeforeUnload`, `<RouterDevtools />` 추가 및 라우트 export·차이점 목록 최신화.
  - [x] `lithentDocs/src/pages/RouterFiles.tsx` (EN/KO): `HydrateFallback`·`headers` HMR/분할 설명 보강 및 `+register.d.ts` 기반 타입 안전 `href()` 섹션·예제 추가.
  - [x] `lithentDocs/src/pages/RouterSsr.tsx` (EN/KO): 리소스 라우트·`reloadDocument`·문서 `headers()` 섹션과 웹 표준 쿠키·세션(`createCookie`, `createCookieSessionStorage`, `createMemorySessionStorage`) 섹션 추가.
  - [x] `skills/lithent/reference/router.md` 및 `packages/router/README.md`(`Memory sessions` 절·진입점 표) 동기화.
- **검증**: `pnpm build:docs` 통과(222 모듈), `pnpm build:skills` 통과(`skills/`·`lithent-agent-addon.md` 1.29.0 생성).

Files:
- `docs/router-0.4-followup/IMPLEMENT.md` (modified)
- `lithentDocs/src/pages/Router.tsx` (modified)
- `lithentDocs/src/pages/RouterFiles.tsx` (modified)
- `lithentDocs/src/pages/RouterSsr.tsx` (modified)
- `packages/router/README.md` (modified)
- `skills/lithent/reference/router.md` (modified)

## Phase 4 — Test Hardening: done

Refs: RQ-1, RQ-4, DC-1, M-1, M-4

- **진입 기준**: Phase 1~3 완료.
- **작업 체크리스트**:
  - [x] `packages/router/scripts/check-mutations.mjs`에 `createMemorySessionStorage` 핵심 규칙 변이 5건(`memory-session-expiry`, `memory-session-fixation`, `memory-session-destroy`, `memory-session-clone`, `memory-session-evict`)을 추가했다(전체 67건 치환 대상 이상 0건).
  - [x] `packages/router/src/tests/session.test.ts`에 경계값 회귀 테스트를 보강했다(`maxEntries` `0`/`-5`/`1.5`/`NaN` `RangeError`, `Infinity` 허용, 비문자열 쿠키 거부, 만료 우선 sweep 후 eviction, 직렬화 오류 시 저장소 불변성, `maxAge <= 0` 즉시 삭제, 동일 요청 내 `commitSession` → `destroySession`).
- **검증**: `session.test.ts` 두 코어 각 8/8 통과, `session.ts` 대상 변이 6건(`session-consume-flash` + 신규 5건) 기본·concurrent 두 코어 모두 6/6 검출.

Files:
- `docs/router-0.4-followup/IMPLEMENT.md` (modified)
- `packages/router/scripts/check-mutations.mjs` (modified)
- `packages/router/src/tests/session.test.ts` (modified)

## Phase 5 — Integration Test: done

Refs: RQ-1, RQ-2, RQ-3, RQ-4, DC-1, DC-2, DC-3, DC-4, M-1, M-2, M-3, M-4

- **진입 기준**: Phase 4 완료 및 `DC-4` 확정.
- **작업 체크리스트**:
  - [x] `scripts/verify-release.mjs`의 ESM/CJS 소비자 실행 검증과 Node16/NodeNext strict 타입 검증에 `createMemorySessionStorage`, `SessionStorage`, `Session.id`, 브라우저 진입점 미노출(`@ts-expect-error`)을 추가했다.
  - [x] 전체 검증 통과: `pnpm build:router`, `pnpm test:router` 기본·concurrent 각 32파일 332건, `pnpm size`(`ROUTER_TYPICAL` 9,489 / 9,500B +0B, base 4,859B, concurrent 6,997B), `pnpm verify:release` 9개 패키지 ALL PASS, 변경 코드 ESLint·Prettier 통과, `src/`·`lithentConcurrent/src/` diff 0줄 확인.
  - [x] `MANUAL_TEST_CHECKLIST.md`, `docs/router/README.md`, `docs/router-cookie-session/REQUIREMENTS.md`와 Handoff를 동기화했다.

Files:
- `docs/router-0.4-followup/IMPLEMENT.md` (modified)
- `docs/router-0.4-followup/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/router-cookie-session/REQUIREMENTS.md` (modified)
- `docs/router/README.md` (modified)
- `scripts/verify-release.mjs` (modified)

## Phase 6 — 리뷰 보완: done

Refs: RQ-1, RQ-2, RQ-3, RQ-4, DC-1, DC-3, M-1, M-2, M-3, M-4

- **진입 기준**: `doc-driven-reviewer-v1` 리뷰 결과(`REQUEST_CHANGES`: Critical 1, Warning 6, Suggestion 4) 및 사용자 권장안 승인(2026-12-13).
- **작업 체크리스트**:
  - [x] `packages/router/src/cookie.ts`에 패키지 내부 `WeakMap`(`getCookieDefaults`, `/server` 비노출)을 추가하고, `packages/router/src/session.ts`에서 사전 생성 `Cookie` 인스턴스의 기본 `maxAge`/`expires`를 메모리 세션 TTL로 전파했다.
  - [x] `packages/router/src/session.ts`에서 `commitSession`의 RFC 6265 `Max-Age`/`Expires` 오버라이드 우선순위를 정렬(`expires` 명시 시 기본 `maxAge` 제거, 역방향 동일, `{ maxAge: undefined }` 해제 일치), `getSession` 읽기 히트 시 LRU 갱신, `clonePayload`·`cookie.serialize` 선실행으로 오류 원자성을 확보했다.
  - [x] `packages/router/src/tests/session.test.ts`에 RFC 6265 `Set-Cookie` 헤더 검증, 사전 생성 `Cookie` 기본 TTL 전파, 실제 구 키 재서명 회전, 비자명 만료 우선 sweep·read-LRU, `BigInt` 비직렬화 원자성, `crypto.getRandomValues` 폴백 테스트를 보강했다.
  - [x] `packages/router/scripts/check-mutations.mjs`에 변이 3건(`memory-session-sweep`, `memory-session-expires-override`, `memory-session-cookie-defaults`)을 추가했다(총 70건 대상 이상 0건, `session.ts` 9건 두 코어 각 9/9 검출).
  - [x] `lithentDocs/src/pages/RouterSsr.tsx` EN/KO 문구 정합 및 `createCookie` 예제 보강, `scripts/verify-release.mjs` 브라우저 런타임 미노출 검사 추가, `boilerplate-ssr-lithent build` 통과 확인.
- **검증**: ESLint·Prettier 통과, `pnpm build:router`·`pnpm build:docs`·`pnpm build:skills`·`boilerplate-ssr-lithent build` 통과, `pnpm test:router` 두 코어 각 32파일 332건, `session.ts` 변이 9건 두 코어 각 9/9 검출.

Files:
- `docs/router-0.4-followup/DESIGN.md` (modified)
- `docs/router-0.4-followup/IMPLEMENT.md` (modified)
- `docs/router-0.4-followup/MANUAL_TEST_CHECKLIST.md` (modified)
- `lithentDocs/src/pages/RouterSsr.tsx` (modified)
- `packages/router/scripts/check-mutations.mjs` (modified)
- `packages/router/src/cookie.ts` (modified)
- `packages/router/src/session.ts` (modified)
- `packages/router/src/tests/session.test.ts` (modified)
- `scripts/verify-release.mjs` (modified)

## Phase 7 — `@lithent/router` `0.5.0` 릴리스 준비: done

Refs: RQ-4, DC-4, M-2, M-4

- **진입 기준**: Phase 6 완료 및 `DC-4` 개정(사용자 요청: 이 브랜치에 `@lithent/router` `0.5.0` 릴리스 준비 포함, 2026-12-13).
- **작업 체크리스트**:
  - [x] `packages/router/package.json` 버전을 `0.4.0 → 0.5.0`으로 상향했다(`createLithent/{basic,express}`는 `DC-17`에 따라 발행된 `^0.4.0` 유지).
  - [x] `CHANGELOG.md`에 `### @lithent/router 0.5.0` 절을 추가하고, `RELEASING.md`에 `## @lithent/router 0.5.0 릴리스 준비` 절과 로컬 준비 검증 결과를 기록했다.
  - [x] `docs/router-0.4-followup/{REQUIREMENTS,DESIGN,IMPLEMENT,MANUAL_TEST_CHECKLIST}.md`와 `docs/router/{README,DESIGN,IMPLEMENT}.md`를 `0.5.0` 릴리스 준비 기준으로 동기화했다.
  - [x] `pnpm install --frozen-lockfile`, `pnpm test:router`(두 코어 32파일 332건), `pnpm size`(`ROUTER_TYPICAL` 9,489 / 9,500B +0B, 코어 diff 0줄), `node --test scripts/tests/*.test.mjs`(54/54), `pnpm verify:release --output-dir artifacts/release`(9개 패키지 ALL PASS, `@lithent/router@0.5.0`), `node scripts/plan-release.mjs --allow-dirty`(`Publish order (1): @lithent/router`), `node scripts/verify-plan-consumers.mjs --allow-dirty`(PASS), `node scripts/check-scaffold.mjs --check`(두 코어) 통과 후 임시 `artifacts/`·`.scaffold-check` 정리 완료.

Files:
- `CHANGELOG.md` (modified)
- `RELEASING.md` (modified)
- `docs/router-0.4-followup/DESIGN.md` (modified)
- `docs/router-0.4-followup/IMPLEMENT.md` (modified)
- `docs/router-0.4-followup/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/router-0.4-followup/REQUIREMENTS.md` (modified)
- `docs/router/DESIGN.md` (modified)
- `docs/router/IMPLEMENT.md` (modified)
- `docs/router/README.md` (modified)
- `packages/router/package.json` (modified)

## Handoff

- **완료 기준 커밋**: `f52423c` (`main`, PR [#194](https://github.com/superlucky84/lithent/pull/194) 병합).
- **발행 상태**: `@lithent/router@0.5.0` npm 발행, 태그 생성, [GitHub Release](https://github.com/superlucky84/lithent/releases/tag/%40lithent/router%400.5.0) 및 문서 배포 완료 (2026-12-13, push Validate `49092693366`, Deploy docs `49092693390`, 수동 발행 Validate `49096406896`).
- **완료**: Phase 0~7 전부 완료 (`createMemorySessionStorage` + 리뷰 보완, `createLithent` `^0.4.0` 상향, `lithentDocs` EN/KO·`skills/lithent/reference/router.md`·`packages/router/README.md` 동기화, Test Hardening·Integration Test, `@lithent/router@0.5.0` 발행).
- **다음 단계**: 없음. `createLithent/{basic,express}` 템플릿의 `^0.5.0` 상향은 2026-12-17 별도 후속 PR에서 완료했다.
- **블로커**: 없음.
