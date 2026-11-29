# IMPLEMENT — 컴포넌트 오류 뒤 회복 (base 코어)

- 관련 문서: [REQUIREMENTS.md](./REQUIREMENTS.md) → [DESIGN.md](./DESIGN.md) → [MANUAL_TEST_CHECKLIST.md](./MANUAL_TEST_CHECKLIST.md)
- 실행 환경 메모: pnpm은 `pnpm_config_runtime_on_fail=ignore`, 저장소 안의 `npx`는 `EBADDEVENGINES`로 멈추므로 `./node_modules/.bin/…`를 쓴다.

| Phase | 내용 | 상태 |
|---|---|---|
| 0 | 문서 작성 | done |
| 1 | 재현 테스트와 방식 시험(크기·정확성·성능 측정) | in progress (DC-4 결정 대기) |
| 2 | 선택한 방식 구현 | todo |
| 3 | Test Hardening | todo |
| 4 | 성능·heap 확인 | todo |
| 5 | Integration Test | todo |
| 6 | 릴리스 | todo |

## Phase 0 — 문서 작성: done

Refs: RQ-1, RQ-2, RQ-3, RQ-4, RQ-5, RQ-6, RQ-7, DC-1, DC-2, DC-3

- [x] 출발 상태 확인(V1~V4, 두 코어, Node + jsdom·Chromium), 원인 위치 확인(`draw()`의 `vd`, `remakeNewWDom`의 `il`·자식 비우기·정리 실행)
- [x] 문서 4개
- [x] 시험 순서 확인 (사용자, 2026-11-29): O1을 먼저 시험하고 O3도 시험해 비교한다 — "용량과 성능이 우선"

완료 기준: 사용자가 Phase 1 시험 순서를 확인한다. — 충족

Files:
- `docs/render-error-recovery/REQUIREMENTS.md` (added)
- `docs/render-error-recovery/DESIGN.md` (added)
- `docs/render-error-recovery/IMPLEMENT.md` (added)
- `docs/render-error-recovery/MANUAL_TEST_CHECKLIST.md` (added)
- `docs/router/REQUIREMENTS.md` (modified)

## Phase 1 — 재현 테스트와 방식 시험: in progress

Refs: RQ-1, RQ-2, RQ-3, RQ-5, RQ-6, RQ-7, DC-1, DC-4

진입 기준: Phase 0 완료.

- [x] V1~V4 회귀 테스트 작성 — 고치기 전 base에서 V2·V4 실패, concurrent에서 4개 통과(음성 대조). 방식이 정해질 때까지
  `experiments/render-error-recovery/`에 두고 `src/tests`에는 수정과 함께 넣는다(지금 넣으면 base 테스트가 실패한다)
- [x] O1 → O1c → O1d → O1e 시험(크기·두 코어 테스트), O3 최소판 시험. 결과 표와 이유는 DESIGN §5
- [x] O1 로컬 성능(잡음 큼): 큰 하락은 보이지 않음. O1e 로컬 성능은 DESIGN §5에 덧붙임
- [x] DC-1 확정 (사용자, 2026-11-29): O1e
- [ ] DC-4(크기 예산·문구)를 사용자와 정한다
- 코어(`src/`)는 시험 뒤 되돌렸다. 고르면 `experiments/render-error-recovery/option-o1e.patch`를 적용한다

완료 기준: DC-1·DC-4 확정.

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

- 완료: Phase 0. Phase 1 시험(O1~O1e, O3 최소판) — 추천 O1e(+102B, `test:dual` 통과). 패치·테스트·재현 스크립트는
  `experiments/render-error-recovery/`.
- DC-1 확정: O1e. 컨테이너 반복 측정 3세션은 DESIGN §5(큰 하락 없음, 몇 % 하락은 배제 못 함).
- 진행 중 (2026-11-29): 사용자가 로컬(Mac)에서 공식 러너로 기준 대 O1e를 측정한다(DC-2). 순서:
  `git apply experiments/render-error-recovery/option-o1e.patch` → `official-prepare.mjs $OUT <js-framework-benchmark> base=a:a050360 o1e=a:WORKTREE`
  → `official-run.mjs $OUT gate` → `official-run.mjs $OUT cpu-1 cpu-2 cpu-3 cpu-4 mem-1 mem-2` → `official-analyze.py $OUT`,
  `official-weighted-ci.py $OUT o1e:base` → `git checkout -- src`(패치 되돌리기). 절차는 `experiments/memo-free-rows/README.md` "Official runner on macOS".
- 다음: 측정 결과를 DESIGN §5에 기록 → DC-4(크기 예산·문구, 추천 A: guard 4,900B + "~4.9KB") → Phase 2(`option-o1e.patch` 적용,
  테스트를 `src/tests`로). O1e는 지금 guard(4,800B)를 넘어서 DC-4 없이 넣으면 `pnpm size`가 실패한다.
- 세션 간 컨텍스트: ctxbin 키 `lithent/claude/laughing-cray-axwyfr`.
- 기준 커밋: `a050360`
