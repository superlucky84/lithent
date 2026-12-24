# IMPLEMENT — `ax-demo`

[요구사항](./REQUIREMENTS.md) · [설계](./DESIGN.md) · [수동 검증](./MANUAL_TEST_CHECKLIST.md)

- 상태: **설계 중** (2026-12-24). 구현 단계는 설계 결정(DC-1–DC-5)이 끝난 뒤 나눈다.

## Phase 0 — 확인 실험과 초안: done

Refs: RQ-1, RQ-2, DC-1, DC-2

- [x] 스크롤, 가림, 막힌 이동을 작은 앱에서 재현하고 axtape 도구의 결과를 어댑터 유무로 비교했다(설계 1장).
- [x] 요구사항과 설계 초안을 썼다.

Files:

- `docs/ax-demo/REQUIREMENTS.md` (added)
- `docs/ax-demo/DESIGN.md` (added)
- `docs/ax-demo/IMPLEMENT.md` (added)
- `docs/ax-demo/MANUAL_TEST_CHECKLIST.md` (added)

## Current Handoff

- **완료**: Phase 0. DC-1(실제 AI로 측정)과 DC-2(고친 파일을 앱 밖에 둠), DC-3(axtape `scrollMap()` 수정), DC-4(`lithent/live` 패널은 다음 PR)를 정했다. axtape 수정은 `feat/race-replay`에 푸시했고 PR과 발행이 남았다.
- **다음 순서**: DC-5를 정하고 구현 단계를 나눈다. axtape의 PR과 발행은 앱을 만들다 나오는 다른 수정과 모아 측정 전에 승인받는다.
- **막힌 것**: DC-5의 답.
- **브랜치**: `claude/inspiring-mayer-aalttk` (`main` `3819f41`에서 시작).
