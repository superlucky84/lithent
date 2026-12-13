# REQUIREMENTS — `@lithent/router` 0.4.0 후속: 메모리 세션, 템플릿 상향, 문서·스킬 동기화

- 브랜치: `feat/router-memory-session-0.4-followup` / 기준 커밋: `b021a21` (`main`, `@lithent/router@0.4.0` 발행 완료 상태)
- 작성일: 2026-12-13
- 문서 위치: `docs/router-0.4-followup/`
- 관련 문서: [라우터 문서 허브](../router/README.md) · [쿠키와 세션](../router-cookie-session/REQUIREMENTS.md) · [DESIGN.md](./DESIGN.md) → [IMPLEMENT.md](./IMPLEMENT.md) → [MANUAL_TEST_CHECKLIST.md](./MANUAL_TEST_CHECKLIST.md)
- 코드 범위: `packages/router/src/{cookie.ts,session.ts,server.tsx,tests/session.test.ts}`, `packages/router/scripts/check-mutations.mjs`, `packages/router/{package.json,README.md}`, `scripts/verify-release.mjs`, `createLithent/{basic,express}/package.json`, `lithentDocs/src/pages/Router*.tsx`, `skills/lithent/reference/router.md`, `CHANGELOG.md`, `RELEASING.md`

> **상태 구분**: 이 문서의 요구사항(`RQ-1`~`RQ-4`)과 [DESIGN.md](./DESIGN.md)의 결정(`DC-1`~`DC-4`, `DC-4`는 2026-12-13 `@lithent/router 0.5.0` 릴리스 준비 포함으로 개정)은 사용자 확인으로 **확정**되었다. 구현 진행 상태는 [IMPLEMENT.md](./IMPLEMENT.md)에 기록한다.

## 1. 배경 및 목적

`@lithent/router@0.4.0` (PR #192)에서 리소스 라우트·문서 `headers()`(`#169`), 타입 안전한 `href()`(`#170`), `useRevalidator`·`useBeforeUnload`·`HydrateFallback`(`#171`), `createCookie`·`createCookieSessionStorage`·`RouterDevtools`(`#172`)가 발행되었다. 발행 후 남은 세 가지 후속 공백을 메우고 `@lithent/router` `0.5.0` 릴리스를 준비한다:

1. `#172`의 후속 후보로 보류해 둔 **인메모리 세션 저장소(`createMemorySessionStorage`)**를 `@lithent/router/server`에 추가한다([router-cookie-session/REQUIREMENTS.md](../router-cookie-session/REQUIREMENTS.md)).
2. `DC-17` 배포 순서에 따라 `0.4.0` 발행 이후로 미뤄 둔 **`createLithent` 템플릿(`basic`, `express`)의 `@lithent/router` 의존성을 `^0.4.0`으로 상향**한다.
3. `0.3.0` 시점에 머물러 있는 **`lithentDocs` 라우터 가이드 3종(EN/KO)과 `skills/lithent/reference/router.md`를 `0.4.0` + 메모리 세션 기준으로 동기화**한다.

## 2. 요구사항

| ID | 요구사항 | 설계와 검증 |
|---|---|---|
| `RQ-1` | `@lithent/router/server`에서 웹 표준 API(`crypto`, `Cookie`)만 사용하는 `createMemorySessionStorage`를 제공한다. 쿠키에는 세션 ID만 저장하고 세션 데이터(`values`·`flashes`)는 서버 메모리에 보관하며, 요청별 스냅샷 격리·TTL 만료·메모리 상한 정리·세션 고정(fixation) 방지·`destroySession` 즉시 삭제를 보장한다 | `DC-1`, `M-1` |
| `RQ-2` | `createLithent/basic`과 `createLithent/express`의 `@lithent/router` 의존성을 `^0.4.0`으로 상향하고, 두 코어(`lithent`, `lithent-concurrent`) 스캐폴드·빌드·E2E 검증을 통과한다 | `DC-2`, `M-2` |
| `RQ-3` | `lithentDocs` 라우터 가이드(`Router`, `RouterFiles`, `RouterSsr` EN/KO), `skills/lithent/reference/router.md`, `packages/router/README.md`에 `0.4.0` 신규 기능(`#169`~`#172`)과 `createMemorySessionStorage`를 정확히 반영한다 | `DC-3`, `M-3` |
| `RQ-4` | `lithent`·`lithent-concurrent` 코어(`src/`, `lithentConcurrent/src/`)는 0B 무변경을 유지하고, 외부 런타임 의존성을 추가하지 않으며, 브라우저 일반 앱(`ROUTER_TYPICAL`) 번들 크기(≤ 9,500B Brotli)에 0B 영향만 준다. 설치 패키지 ESM/CJS 실행, strict Node16/NodeNext 타입 검사, `@lithent/router` `0.5.0` 단독 릴리스 계획 검증을 통과한다 | `DC-1`, `DC-4`, `M-4` |

## 3. 비목표

- Redis·DB·파일 시스템 등 영구/분산 세션 저장소 구현.
- 쿠키 내용 암호화(기존 `createCookie` 서명·인증 모델 유지; 메모리 세션은 쿠키에 ID만 담아 본문 자체를 클라이언트에 보내지 않음).
- `lithent`·`lithent-concurrent` 코어 변경.
- 로컬 브랜치에서의 직접 npm 발행(이 브랜치에서는 `0.5.0` 릴리스 준비·검증까지 완료하며, 실제 발행은 PR 병합 후 `main` 수동 Validate에서 실행, `DC-4`).

## 4. 제약·가정

- `@lithent/router/server`는 Node 20+, Cloudflare Workers, Bun, Deno 등 웹 표준 환경에서 동작해야 하므로 Node 전용 모듈(`node:crypto` 등)을 사용하지 않는다(`globalThis.crypto`만 사용).
- `createLithent` 템플릿은 GitHub `main`에서 바로 배포되므로(`DC-17`), 템플릿이 참조하는 `@lithent/router ^0.4.0`은 이미 npm에 발행되어 있어야 한다(2026-12-13 발행 확인 완료). 템플릿 코드에는 아직 미발행된 `createMemorySessionStorage`를 직접 import하지 않는다.
- Node 22 컨테이너 환경에서는 `pnpm_config_runtime_on_fail=ignore`로 pnpm을 실행한다.

## 5. 이전(migration)

- 기존 `createCookieSessionStorage`, `createCookie`, `Session` 소비자는 호환을 깨지 않고 그대로 동작해야 한다.
- `Session`에 `id` 필드를 추가하더라도 기존 `has`/`get`/`set`/`flash`/`unset`/`data` 계약은 유지된다(`DC-1`).
