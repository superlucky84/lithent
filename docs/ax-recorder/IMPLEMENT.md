# IMPLEMENT — `ax-recorder`

[요구사항](./REQUIREMENTS.md) · [설계](./DESIGN.md) · [수동 검증](./MANUAL_TEST_CHECKLIST.md)

axtape를 먼저 고쳐 발행하고(1–3단계), 그 버전으로 Lithent 쪽을 만든다(4–7단계). axtape에서 바꾼 파일은 axtape의 `docs/IMPLEMENT.md`에 적고 여기서는 링크만 한다.

## Phase 0 — 요구사항과 설계: done

Refs: RQ-1, RQ-2, RQ-3, RQ-4, RQ-5, RQ-6, DC-1, DC-2, DC-3, DC-4, DC-5, DC-6, DC-7, DC-8

- [x] 배포된 `@axtape/core` 0.3.1과 `@lithent/router` 0.6.0으로 확인 실험을 하고 결정 여덟 가지를 정했다.

Files:

- `docs/ax-recorder/DESIGN.md` (added)
- `docs/ax-recorder/IMPLEMENT.md` (added)
- `docs/ax-recorder/MANUAL_TEST_CHECKLIST.md` (added)
- `docs/ax-recorder/REQUIREMENTS.md` (added)

## Phase 1 — axtape: 테이프에 시작 시각과 시작 주소: done

Refs: RQ-1, RQ-2, RQ-5, DC-4, DC-8

axtape `docs/IMPLEMENT.md`의 Phase 17이 정본이다(브랜치 `feat/race-replay`).

- [x] axtape `docs/`에 요구사항(`RQ-25`–`RQ-27`), 결정(`DC-16`–`DC-18`), 단계(17–19)를 더했다.
- [x] 녹화기와 개발용 관찰기가 `startedAt`, `startUrl`을 내보내고, 밀려난 이벤트가 있으면 `droppedEvents`를 더한다.
- [x] 녹화기 크기는 2,548 B로 한도 2,560 B 안이다. 한도는 올리지 않았다.
- **확인**: axtape 단위 82개, 브라우저 14개 통과. 핵심 줄 11개를 하나씩 되돌리면 모두 테스트가 실패한다.

Files:

- `docs/ax-recorder/DESIGN.md` (modified)
- `docs/ax-recorder/IMPLEMENT.md` (modified)

## Phase 2 — axtape: 경쟁 상태 재생과 판정: done

Refs: RQ-2, DC-1, DC-5, DC-8, M-1, M-2

axtape `docs/IMPLEMENT.md`의 Phase 18이 정본이다.

- [x] `startUrl`에서 시작하고, 클릭 사이의 시간과 응답의 지연·순서를 설계 6장대로 맞춘다.
- [x] `--expect '<선택자>=<글자>'`와 `REPLAYED` 판정, `--json` 출력, 도움말을 더했다.
- [x] 내보내는 Playwright 테스트에 응답 지연과 기대값을 넣는다.
- [x] 해시 라우터의 화면(`#/users/1`)을 테이프에 남기고 거기서 재생을 시작한다.

Files:

- `docs/ax-recorder/IMPLEMENT.md` (modified)

## Phase 3 — axtape: 테스트 강화와 0.4.0 발행: 완료

Refs: RQ-2, RQ-4, DC-1, DC-5

axtape `docs/IMPLEMENT.md`의 Phase 19가 정본이다.

- [x] 취소된 요청, 같은 경로의 동시 요청, 리다이렉트, 스트리밍 응답, 이동 중 새로고침을 테스트한다.
- [x] `README.md`, `llms.txt`, `skills/axtape/SKILL.md`, `CHANGELOG.md`와 버전(0.4.0)을 고쳤다.
- [x] 마지막에 한 번에 한 리뷰(2026-12-23)의 지적을 모두 고치고 테스트를 더했다(axtape `6e207e9`, `cba430b`).
- [x] PR [axtape#8](https://github.com/superlucky84/axtape/pull/8)과 [axtape#9](https://github.com/superlucky84/axtape/pull/9)를 병합하고 `v0.4.0` 태그로 발행했다. axtape#9는 `playwright-core`가 없으면 `npx @axtape/core`의 모든 명령이 실패하던 문제를 고쳤다.
- [x] npm에서 받은 0.4.0으로 Phase 7의 통합 테스트와 재생 실험을 다시 했다. 실험은 고치기 전 10번 모두 `REPRODUCED`, 고친 뒤 10번 모두 `FIXED`였다.
- **확인**: axtape 단위 118개, 브라우저 73개 통과. npm의 0.4.0으로 `e2e/ax-recorder.spec.ts`가 두 코어에서 8개 모두 통과한다.
- **완료 조건**: npm `latest`가 0.4.0이고 재생 실험이 통과한다.

## Phase 4 — lithent: `@lithent/router/recorder` 이벤트 녹화: done

Refs: RQ-1, RQ-4, RQ-5, RQ-6, DC-2, DC-3, DC-4, DC-7

- [x] 서브패스 진입점과 타입, 유한 링 버퍼, `captureTurnTrace`, `connect`, `clear`, `dispose`를 만들었다.
- [x] 이동, loader·action, fetcher, 차단, 스크롤, `agentAction`을 설계 5장대로 남긴다.
- [x] `pnpm size`에 한도(11,700 B)를 더하고, `pnpm verify:release`가 설치된 패키지의 진입점·타입·0 B를 본다.
- [x] `pnpm verify:release`의 0 B 검사를 고쳤다. 압축기는 같은 코드에도 다른 짧은 이름을 붙일 수 있어서, 이름을 그대로 둔 코드가 같은지와 압축한 크기가 같은지를 따로 본다.
- [x] `pnpm size`의 라우터 측정을 두 단계(묶기 → 압축)로 바꿨다. 같은 코드가 30 B쯤 다르게 재어지던 문제가 없어졌다(설계 DC-2).
- **확인**: 기본 라우터 번들 9,487 B(같은 방법으로 잰 `main`은 9,519 B), 두 코어는 그대로다.

Files:

- `packages/router/package.json` (modified)
- `packages/router/src/blocker.ts` (modified)
- `packages/router/src/components.tsx` (modified)
- `packages/router/src/fetcher.ts` (modified)
- `packages/router/src/recorder.ts` (added)
- `packages/router/src/router.ts` (modified)
- `packages/router/src/tests/recorder.test.tsx` (added)
- `packages/router/vite.config.ts` (modified)
- `scripts/size-report.js` (modified)
- `scripts/verify-release.mjs` (modified)

## Phase 5 — lithent: 에러 때 내보내기: done

Refs: RQ-3, DC-6, M-3

- [x] `onError`와 `capture`를 만들고 라우터의 두 에러 경로에 연결했다.
- [x] loader 에러, 그리기 에러, `ErrorBoundary`, 404, 503, 같은 에러가 두 번 알려지는 경우, `onError` 자체가 실패하는 경우를 테스트한다.

Files:

- `packages/router/src/recorder.ts` (modified)
- `packages/router/src/tests/recorder.test.tsx` (modified)

## Phase 6 — lithent: 테스트 강화: done

Refs: RQ-4, RQ-5, RQ-6, DC-3, DC-7

- [x] 표식 문자열을 데이터·폼·도구 인자·쿼리·에러 메시지에 넣고 테이프 어디에도 없는지 확인한다.
- [x] 버퍼 한도, 라우터 여러 개, 해시 라우터, 해제, `@lithent/router/axtape`와 함께 쓰는 경우, 서버에서 import하는 경우를 확인한다.
- [x] 구현의 핵심 줄 66개를 하나씩 되돌리면 모두 테스트가 실패한다.
- [x] 마지막에 한 번에 한 리뷰(2026-12-23)의 지적을 모두 고치고 테스트를 더했다: 긴 에러 메시지에 화면이 멈춤, 에러 메시지로 쿼리 값과 응답 내용이 남음, 녹화기의 예외가 앱으로 나감, 늦은 뷰 전환이 없던 이동을 남김, 버린 라우터를 붙잡음, 리다이렉트로 끝난 fetcher가 코어마다 다르게 기록됨, 같은 `FormData`의 두 제출이 하나로 합쳐짐.
- **확인**: 라우터 테스트가 두 코어에서 통과한다(새 테스트 49개).

Files:

- `packages/router/src/recorder.ts` (modified)
- `packages/router/src/tests/recorder-server.test.ts` (added)
- `packages/router/src/tests/recorder.test.tsx` (modified)

## Phase 7 — 통합 테스트, 문서, 버전: 완료

Refs: RQ-1, RQ-2, RQ-3, M-1, M-2, M-3, M-4

- [x] 실제 브라우저와 운영 빌드에서 라우터 loader와 fetcher의 경쟁 상태를 하나씩 녹화하고 `@axtape/core`로 재생한다. 에러 내보내기, 스크롤 복원, 개인정보도 본다(`e2e/ax-recorder.spec.ts`, 코어마다 4개).
- [x] 라우터 README, `skills/lithent/`, `CHANGELOG.md`, 라우터 버전(0.7.0)을 고쳤다.
- [x] npm의 `@axtape/core` `^0.4.0`을 루트 `devDependencies`에 더하고 통합 테스트를 다시 돌렸다(두 코어에서 8개 통과). pnpm은 새 버전을 하루 뒤에 받으므로 `minimumReleaseAgeExclude`에 `@axtape/core@0.4.0`을 넣었다.
- **완료 조건**: 수동 검증 M-1~M-4의 자동화할 수 있는 부분이 발행된 버전으로 통과한다.

Files:

- `CHANGELOG.md` (modified)
- `docs/ax-recorder/DESIGN.md` (modified)
- `docs/ax-recorder/IMPLEMENT.md` (modified)
- `docs/ax-recorder/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/ax-recorder/REQUIREMENTS.md` (modified)
- `e2e/ax-recorder.spec.ts` (added)
- `e2e/fixtures/ax-recorder/app.tsx` (added)
- `e2e/fixtures/ax-recorder/index.html` (added)
- `package.json` (modified)
- `packages/router/README.md` (modified)
- `packages/router/package.json` (modified)
- `pnpm-lock.yaml` (modified)
- `pnpm-workspace.yaml` (modified)
- `RELEASING.md` (modified)
- `skills/lithent/SKILL.md` (modified)
- `skills/lithent/reference/axtape.md` (modified)
- `skills/lithent/reference/router.md` (modified)

---

## Current Handoff

- **완료**: Phase 0~7. axtape 0.4.0은 2026-12-23에 발행했다.
- **정한 것**: 리뷰는 두 저장소의 구현이 모두 끝난 뒤 한 번에 했고 지적을 모두 고쳤다(2026-12-23). PR, 병합, 발행은 단계마다 사용자 승인을 받는다.
- **발행**: PR [#211](https://github.com/superlucky84/lithent/pull/211)을 병합하고 2026-12-24에 `@lithent/router` 0.7.0을 발행했다([RELEASING](../../RELEASING.md)). 이슈 #183을 닫고 로드맵 #186에 표시했다.
- **다음 순서**: 이 기능에 남은 일은 없다. 스킬 문서는 다음 `lithent` 발행에 함께 나간다.
- **막힌 것**: 없음.
- **브랜치**: `claude/inspiring-mayer-aalttk` (`main` `3e7dda0`에서 시작), axtape `feat/race-replay`.
