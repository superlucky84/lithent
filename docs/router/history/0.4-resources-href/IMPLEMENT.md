# IMPLEMENT — 0.4.0 리소스 라우트·문서 헤더·타입 안전한 href (Phase 29~35)

[라우터 문서](../../README.md) · [요구사항](./REQUIREMENTS.md) · [설계](./DESIGN.md) · [수동 검증](./MANUAL_TEST_CHECKLIST.md)

- 마일스톤: `@lithent/router` 0.4.0 (PR [#192](https://github.com/superlucky84/lithent/pull/192), 커밋 `b2673c8`, 2026-12-13 발행 완료, 태그 `@lithent/router@0.4.0`)
- 전체 구현 요약과 최신 Handoff는 [docs/router/IMPLEMENT.md](../../IMPLEMENT.md)에 있다.

| Phase | 내용 | 상태 |
|---|---|---|
| 29 | #169 리소스·문서 헤더와 #170 href | done |
| 30~31 | 변이 검사와 통합 검증 | done |
| 32~34 | #169·#170 리뷰 보완과 재검증 | done |
| 35 | PR #192 리뷰 반영 | done |

## Phase 29 — #169 리소스·문서 헤더와 #170 href: done

Refs: RQ-34, RQ-35, DC-42, DC-43, M-20, M-21

- 진입 기준은 0.3.0 계약과 기존 SSR·타입 생성 테스트 확인. 기준선은 pnpm build:sequence 후 라우터 테스트.
- [x] 서버 응답·오류 헤더·middleware, 분할·HMR, reloadDocument를 구현한다.
- [x] 경로 보강 선언과 href를 구현한다. 두 기능의 집중 테스트와 빌드 통과 시 종료한다.
- 기준선 0a4fc4e 라우터 254/254 통과. 변경 후 build:router·typecheck 및 resources/href/typegen 11/11 통과(Node 24.22.1, pnpm 12.15.0).

Files:
- `docs/router/DESIGN.md` (modified)
- `docs/router/IMPLEMENT.md` (modified)
- `docs/router/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/router/REQUIREMENTS.md` (modified)
- `packages/router/src/components.tsx` (modified)
- `packages/router/src/form.ts` (modified)
- `packages/router/src/href.ts` (added)
- `packages/router/src/index.ts` (modified)
- `packages/router/src/router.ts` (modified)
- `packages/router/src/server.tsx` (modified)
- `packages/router/src/split-route.ts` (modified)
- `packages/router/src/tests/href.test.ts` (added)
- `packages/router/src/tests/resources.test.tsx` (added)
- `packages/router/src/tests/typegen.test.ts` (modified)
- `packages/router/src/tests/vite.test.ts` (modified)
- `packages/router/src/typegen.ts` (modified)
- `packages/router/src/vite.ts` (modified)

## Phase 30 — Test Hardening: done

Refs: RQ-34, RQ-35, DC-42, DC-43, M-20, M-21

- 진입 기준은 Phase 29 집중 테스트 통과. 같은 테스트를 기준선으로 삼는다.
- [x] 스트림·오류·쿠키·경로 인코딩 회귀와 잘못된 호출의 컴파일 실패를 확인하고 변이 검출을 확인한다.
- 병렬 오류의 헤더를 도착 시점과 무관하게 경로 순서로 선택한다. error boundary·쿠키·요청 격리·정적/동적 경로·서버 전용 import 제거와 +register.d.ts 보호를 검사했다.
- `deed445`의 소스와 빌드 결과를 복사한 별도 작업 디렉터리에서 `node scripts/check-mutations.mjs`를 실행했다. 기본·concurrent 각각 기준선 23개 파일 통과, 40/40 검출. 신규 변이는 resource-stream, document-headers, strip-route-headers, href-encoding이다.

Files:
- `docs/router/DESIGN.md` (modified)
- `docs/router/IMPLEMENT.md` (modified)
- `packages/router/scripts/check-mutations.mjs` (modified)
- `packages/router/src/server.tsx` (modified)
- `packages/router/src/tests/href.test.ts` (modified)
- `packages/router/src/tests/resources.test.tsx` (modified)
- `packages/router/src/tests/split-route.test.ts` (modified)
- `packages/router/src/tests/typegen.test.ts` (modified)

## Phase 31 — Integration Test: done

Refs: RQ-34, RQ-35, DC-42, DC-43, M-20, M-21

- 진입 기준은 Phase 30 회귀 확인. 패키지 빌드와 타입 검사를 기준선으로 삼는다.
- [x] 양쪽 코어 테스트, SSR·Vite 클라이언트 분할, CLI, pnpm size, 배포 검증 결과를 기록하고 README와 수동 확인표를 동기화한다.
- 2026-12-12 Node 24.22.1 / pnpm 12.15.0. `pnpm build:sequence`, `pnpm build:router`, `pnpm --filter @lithent/router typecheck`, `pnpm test:router` 통과. 기본·concurrent 각 27파일 265건 통과. 격리 환경의 localhost·하위 프로세스 제한은 해당 권한이 있는 환경에서 재검증했다.
- M-20·21 통과. Chromium에서 두 코어의 실제 다운로드·폼 요청을 확인했다. `pnpm verify:release` 9개 패키지 ALL PASS. 설치된 라우터의 ESM/CJS 함수 호출·SSR과 Node16/NodeNext 선언을 검증했다. 배포하지 않았다.
- `pnpm size` 통과. 동일 조건에서 일반 앱은 Brotli 9,199B → 9,209B / 9,500B(+10B, 여유 291B). Link의 reloadDocument 분기는 포함되며 서버 전용 헤더 처리와 미사용 href 보간 코드는 제거된다. 두 코어 소스 변경 없음.

Files:
- `docs/router/IMPLEMENT.md` (modified)
- `docs/router/MANUAL_TEST_CHECKLIST.md` (modified)
- `packages/router/README.md` (modified)
- `scripts/verify-release.mjs` (modified)

## Phase 32 — #169·170 리뷰 회귀와 수정: done

Refs: RQ-34, RQ-35, RQ-36, DC-44, DC-45, M-22, M-23

- 진입 기준은 068f3e1의 C-1~6·W-1~3 재현이다. 기존 265건과 새 실패 테스트를 기준선으로 삼는다.
- [x] 서버 분할, 응답 판정과 헤더 상태를 분리하고 경로 왕복과 폼 계약을 수정한다. 집중 테스트와 타입 검사 통과 시 종료한다.
- 수정 전 신규 10건 실패·기존 79건 통과, 수정 후 basename 추가 포함 7파일 90건 통과. build:router·typecheck 통과. 경로 조합 5,184건에서 href와 matchRoutes의 값이 일치했다.

Files:
- `docs/router/DESIGN.md` (modified)
- `docs/router/IMPLEMENT.md` (modified)
- `docs/router/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/router/REQUIREMENTS.md` (modified)
- `packages/router/src/form.ts` (modified)
- `packages/router/src/href.ts` (modified)
- `packages/router/src/match.ts` (modified)
- `packages/router/src/router.ts` (modified)
- `packages/router/src/server.tsx` (modified)
- `packages/router/src/split-route.ts` (modified)
- `packages/router/src/tests/href.test.ts` (modified)
- `packages/router/src/tests/resources.test.tsx` (modified)
- `packages/router/src/tests/split-route.test.ts` (modified)
- `packages/router/src/tests/typegen.test.ts` (modified)

## Phase 33 — Test Hardening: done

Refs: RQ-36, DC-44, DC-45, M-22, M-23

- 진입 기준은 Phase 32 집중 테스트 통과다. 새 테스트에 대응하는 변이를 추가한다.
- [x] 깨끗한 사본에서 원본 테스트 통과 후 양쪽 코어의 변이 검출을 확인한다.
- 두 코어의 격리된 사본에서 각각 기준 테스트 23파일 통과 후 신규 8건을 포함해 48개 변이를 모두 검출했다.

Files:
- `docs/router/IMPLEMENT.md` (modified)
- `packages/router/scripts/check-mutations.mjs` (modified)

## Phase 34 — Integration Test: done

Refs: RQ-34, RQ-35, RQ-36, DC-44, DC-45, M-22, M-23

- 진입 기준은 회귀 테스트와 변이 정의 완료다. 패키지 빌드를 기준선으로 삼는다.
- [x] 양쪽 코어, 브라우저, 크기와 설치 검증을 마치고 문서·체크리스트에 결과를 기록한다.
- Node 24.22.1과 pnpm 12.15.0에서 build:router, typecheck, 변경 소스 ESLint·Prettier, pnpm test:router(기본·concurrent 각 27파일 276건) 통과. M-22·23 Chromium 검증 및 pnpm verify:release 9개 패키지 설치 검증 통과. 배포하지 않았다.
- pnpm size에서 일반 앱 Brotli 9,209B → 9,237B(+28B, 한도 9,500B). 미사용 href 보간과 서버 헤더 처리 코드는 제거된다. 기본 코어의 선택 기능 deferRender에 대한 기존 번들 경고(O-1)는 유지된다.

Files:
- `docs/router/DESIGN.md` (modified)
- `docs/router/IMPLEMENT.md` (modified)
- `docs/router/MANUAL_TEST_CHECKLIST.md` (modified)
- `packages/router/README.md` (modified)

## Phase 35 — PR #192 리뷰 반영: done

Refs: RQ-37, DC-46, M-24

- 진입 기준은 a05ac34의 리뷰 댓글이다. 누락된 쿠키, 남은 스트림과 namespace 분할을 테스트로 재현한다.
- [x] 서버·SSG·클라이언트 분할을 수정하고 두 코어에서 검증한다. SSR 응답 변경과 이전 방법을 CHANGELOG에 기록한다.
- 수정 전 새 회귀 5건 실패·기존 29건 통과, 수정 후 집중 테스트 34건 통과. 최종 pnpm test:router는 기본·concurrent 각 27파일 281건 통과. build:router, typecheck, 변경 소스 ESLint·Prettier와 pnpm size 통과. 일반 앱 Brotli는 9,237B로 유지했다.

Files:
- `CHANGELOG.md` (modified)
- `docs/router/DESIGN.md` (modified)
- `docs/router/IMPLEMENT.md` (modified)
- `docs/router/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/router/REQUIREMENTS.md` (modified)
- `packages/router/README.md` (modified)
- `packages/router/src/prerender.ts` (modified)
- `packages/router/src/response.ts` (added)
- `packages/router/src/server.tsx` (modified)
- `packages/router/src/split-route.ts` (modified)
- `packages/router/src/tests/prerender.test.ts` (modified)
- `packages/router/src/tests/resources.test.tsx` (modified)
- `packages/router/src/tests/split-route.test.ts` (modified)
