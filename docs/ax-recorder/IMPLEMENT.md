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

## Phase 2 — axtape: 경쟁 상태 재생과 판정

Refs: RQ-2, DC-1, DC-5, DC-8, M-1, M-2

- **시작 조건**: Phase 1 완료.
- [ ] `startUrl`에서 시작하고, 클릭 사이의 시간과 응답의 지연·순서를 설계 6장대로 맞춘다.
- [ ] `--expect '<선택자>=<글자>'`와 `REPLAYED` 판정, `--json` 출력, 도움말을 더한다.
- [ ] 내보내는 Playwright 테스트에 응답 지연과 기대값을 넣는다.
- **기본 테스트**: 설계 2장의 검색 예제가 고치기 전에는 `REPRODUCED`, 고친 뒤에는 `FIXED`인지 각각 10번 반복한다. 로컬 서버가 기록보다 느린 경우, 요청이 나오지 않는 경우(`DIVERGED`), 이상 징후가 있는 기존 테이프의 판정이 그대로인지 확인한다.
- **완료 조건**: axtape `pnpm test` 통과, 내보낸 테스트를 실제로 실행해 같은 결과가 나온다.

## Phase 3 — axtape: 테스트 강화와 0.4.0 발행

Refs: RQ-2, RQ-4, DC-1, DC-5

- **시작 조건**: Phase 2 완료. 발행은 사용자 승인이 있어야 한다.
- [ ] 취소된 요청, 같은 경로의 동시 요청, 리다이렉트, 스트리밍 응답, 이동 중 새로고침을 테스트한다.
- [ ] `README.md`, `llms.txt`, `skills/axtape/SKILL.md`, `CHANGELOG.md`를 고친다.
- [ ] PR 병합 뒤 태그로 발행하고, npm에서 받은 버전으로 설계 2장의 실험을 다시 한다.
- **완료 조건**: npm `latest`가 0.4.0이고 재생 실험이 통과한다.

## Phase 4 — lithent: `@lithent/router/recorder` 이벤트 녹화

Refs: RQ-1, RQ-4, RQ-5, RQ-6, DC-2, DC-3, DC-4, DC-7

- **시작 조건**: Phase 1의 테이프 형식이 정해짐. axtape 발행을 기다리지 않아도 된다(어댑터는 axtape를 import하지 않는다).
- [ ] 서브패스 진입점과 타입, 유한 링 버퍼, `captureTurnTrace`, `dispose`를 만든다.
- [ ] 이동, loader·action, fetcher, 차단, 스크롤, `agentAction`을 설계 5장대로 남긴다.
- [ ] `pnpm size`에 이 진입점의 한도를 더한다. 한도는 첫 구현을 잰 뒤 정한다.
- **기본 테스트**: 이벤트마다 한 개 이상, `lazy` 라우트, 취소된 loader, 해제 뒤 원래 함수로 복구, 라우터 없는 앱. 두 코어에서 모두 돌린다.
- **완료 조건**: 라우터 테스트가 두 코어에서 통과하고, 기본 라우터 번들과 두 코어의 크기가 그대로다.

## Phase 5 — lithent: 에러 때 내보내기

Refs: RQ-3, DC-6, M-3

- **시작 조건**: Phase 4 완료.
- [ ] `onError`와 `capture`를 만들고 라우터의 두 에러 경로에 연결한다.
- **기본 테스트**: loader 에러, 그리기 에러, `ErrorBoundary`, 404, 503, 같은 에러가 두 번 알려지는 경우, `onError` 자체가 에러를 던지는 경우.
- **완료 조건**: 에러 화면이 녹화기가 없을 때와 똑같이 나온다.

## Phase 6 — lithent: 테스트 강화

Refs: RQ-4, RQ-5, RQ-6, DC-3, DC-7

- **시작 조건**: Phase 5 완료.
- [ ] 표식 문자열을 데이터·폼·도구 인자·쿼리·에러 메시지에 넣고 테이프 어디에도 없는지 확인한다.
- [ ] 버퍼 한도, 라우터 여러 개, 연결 순서와 반대로 해제, `@lithent/router/axtape`와 함께 쓰는 경우, 서버에서 import하는 경우를 확인한다.
- [ ] 구현의 핵심 줄을 하나씩 되돌려 테스트가 실패하는지 확인한다.
- **완료 조건**: 전체 테스트와 `pnpm size`, `pnpm verify:release` 통과.

## Phase 7 — 통합 테스트, 문서, 버전

Refs: RQ-1, RQ-2, RQ-3, M-1, M-2, M-3, M-4

- **시작 조건**: Phase 3과 Phase 6 완료.
- [ ] 실제 브라우저에서 라우터 loader와 fetcher의 경쟁 상태를 하나씩 녹화하고, 발행된 `@axtape/core`로 재생한다.
- [ ] 운영 빌드에서 녹화와 에러 내보내기를 확인한다.
- [ ] 라우터 README, `skills/lithent/`, `CHANGELOG.md`, 라우터 버전을 고친다.
- **완료 조건**: 수동 검증 M-1~M-4의 자동화할 수 있는 부분이 통과하고, 남는 항목이 목록에 적혀 있다.

---

## Current Handoff

- **완료**: Phase 0, Phase 1.
- **다음**: Phase 2 (axtape 저장소의 Phase 18, 브랜치 `feat/race-replay`).
- **막힌 것**: 없음.
- **브랜치**: `claude/inspiring-mayer-aalttk` (`main` `3e7dda0`에서 시작).
