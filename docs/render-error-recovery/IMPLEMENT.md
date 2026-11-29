# IMPLEMENT — 컴포넌트 오류 뒤 회복 (base 코어)

- 관련 문서: [REQUIREMENTS.md](./REQUIREMENTS.md) → [DESIGN.md](./DESIGN.md) → [MANUAL_TEST_CHECKLIST.md](./MANUAL_TEST_CHECKLIST.md)
- 실행 환경 메모: pnpm은 `pnpm_config_runtime_on_fail=ignore`, 저장소 안의 `npx`는 `EBADDEVENGINES`로 멈추므로 `./node_modules/.bin/…`를 쓴다.

| Phase | 내용 | 상태 |
|---|---|---|
| 0 | 문서 작성 | in progress |
| 1 | 재현 테스트와 방식 시험(크기·정확성·성능 측정) | todo |
| 2 | 선택한 방식 구현 | todo |
| 3 | Test Hardening | todo |
| 4 | 성능·heap 확인 | todo |
| 5 | Integration Test | todo |
| 6 | 릴리스 | todo |

## Phase 0 — 문서 작성: in progress

Refs: RQ-1, RQ-2, RQ-3, RQ-4, RQ-5, RQ-6, RQ-7, DC-1, DC-2, DC-3

- [x] 출발 상태 확인(V1~V4, 두 코어, Node + jsdom·Chromium), 원인 위치 확인(`draw()`의 `vd`, `remakeNewWDom`의 `il`·자식 비우기·정리 실행)
- [x] 문서 4개
- [ ] DC-1 시험 순서 확인(사용자)

완료 기준: 사용자가 Phase 1 시험 순서를 확인한다.

## Phase 1 — 재현 테스트와 방식 시험: todo

Refs: RQ-1, RQ-2, RQ-3, RQ-6, RQ-7, DC-1

진입 기준: Phase 0 완료.

- [ ] V1~V4 회귀 테스트를 `src/tests`에 추가(지금 base에서 V2·V4 실패, concurrent에서 통과 — 음성 대조)
- [ ] O1 시험 구현 → 크기, 두 코어 테스트, 간단한 성능 비교. 결과에 따라 O2·O3 시험
- [ ] 결과를 DESIGN에 적고 DC-1을 사용자와 정한다

완료 기준: DC-1 확정.

## Phase 2 — 선택한 방식 구현: todo

Refs: RQ-1, RQ-2, RQ-3, RQ-4, DC-1

진입 기준: Phase 1 완료.

- [ ] 구현, V1~V4 테스트 통과(두 코어), `pnpm test:dual` 통과

완료 기준: RQ-1~RQ-4 테스트 통과.

## Phase 3 — Test Hardening: todo

Refs: RQ-1, RQ-2, RQ-3, RQ-7

진입 기준: Phase 2 완료.

- [ ] throw 위치 넓히기: keyed 목록 행, Fragment, portal, 깊은 중첩, `lmount`, 같은 갱신에서 여러 컴포넌트 throw, 연속 실패
- [ ] 음성 대조: 고친 부분을 되돌리면 테스트가 실패하는지

완료 기준: 음성 대조가 모두 검출된다.

## Phase 4 — 성능·heap 확인: todo

Refs: RQ-5, RQ-6, DC-2

진입 기준: Phase 3 완료, DC-2 확정.

- [ ] 크기(`pnpm size`), 로컬 성능 선별, (DC-2에 따라) Mac 공식 러너, 큰 목록 갱신 heap

완료 기준: 하락 없음 또는 사용자가 수용.

## Phase 5 — Integration Test: todo

Refs: RQ-1, RQ-2, RQ-3, RQ-4, RQ-5, RQ-6, RQ-7

진입 기준: Phase 4 완료.

- [ ] `pnpm build`, `pnpm test:dual`, `pnpm test:e2e`(세 브라우저는 CI), `pnpm verify:release`, MANUAL M-1~M-2

## Phase 6 — 릴리스: todo

Refs: RQ-4, DC-3

진입 기준: Phase 5 완료, DC-3 확정.

- [ ] `lithent` 패치 버전, CHANGELOG, PR(DC-3)

## Handoff

- 완료: Phase 0 문서 초안. 재현 스크립트는 scratch(`/tmp/claude-0/-home-user-lithent/18052cb2-1991-52f5-aa50-580a0613ef55/scratchpad/error-probe/`)에만 있다.
- 다음: 사용자와 DC-1 시험 순서 확인 → Phase 1.
- 기준 커밋: `f2df612`
