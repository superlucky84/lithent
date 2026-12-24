# IMPLEMENT — `ax-demo`

[요구사항](./REQUIREMENTS.md) · [설계](./DESIGN.md) · [수동 검증](./MANUAL_TEST_CHECKLIST.md)

- 상태: **구현 중** (2026-12-24)

## Phase 0 — 확인 실험과 초안: done

Refs: RQ-1, RQ-2, DC-1, DC-2

- [x] 스크롤, 가림, 막힌 이동을 작은 앱에서 재현하고 axtape 도구의 결과를 어댑터 유무로 비교했다(설계 1장).
- [x] 요구사항과 설계 초안을 썼다.

Files:

- `docs/ax-demo/REQUIREMENTS.md` (added)
- `docs/ax-demo/DESIGN.md` (added)
- `docs/ax-demo/IMPLEMENT.md` (added)
- `docs/ax-demo/MANUAL_TEST_CHECKLIST.md` (added)

## Phase 1 — 버그 네 개가 있는 앱

Refs: RQ-1, RQ-2, RQ-3, RQ-6, DC-2

- 시작 조건: DC-1–DC-5가 정해졌다.
- [ ] `showcase/ax-demo/app/`: 목록, 상품, 장바구니, 계정 화면과 가짜 API(설계 3장).
- [ ] 개발 서버에 axtape와 Lithent 어댑터, 운영 빌드에 녹화기와 "Report a problem"을 붙인다.
- 기본 테스트: 타입 검사, 린트, 운영 빌드.
- 끝 조건: 네 버그를 브라우저에서 손으로 겪을 수 있다.

## Phase 2 — 고친 파일과 버그별 테스트

Refs: RQ-1, RQ-2, RQ-3, RQ-7, DC-2

- 시작 조건: Phase 1.
- [ ] `showcase/ax-demo/fixes/<버그>/`와, 고친 파일을 바꿔 끼우는 Vite 플러그인.
- [ ] 버그마다 테스트 하나. 측정의 성공 판정에도 이 테스트를 쓴다.
- 기본 테스트: 버그마다 고치기 전 실패, 고친 뒤 통과. 두 코어.
- 끝 조건: 고친 파일 하나는 자기 버그만 없앤다.

## Phase 3 — 도구와 재생

Refs: RQ-1, RQ-2, RQ-3, DC-1, DC-3

- 시작 조건: Phase 2.
- [ ] axtape 도구가 버그마다 원인을 알려 주는지, 어댑터가 있을 때와 없을 때를 나눠 확인한다.
- [ ] 운영 빌드에서 보낸 테이프가 `REPRODUCED`, 고친 뒤 `FIXED`가 된다.
- 끝 조건: 설계 1장의 표가 데모 앱에서 자동 테스트로 확인된다.

## Phase 4 — 측정 도구

Refs: RQ-5, DC-1, DC-2

- 시작 조건: Phase 3.
- [ ] 앱만 복사한 폴더에서 AI 에이전트를 세 가지 구성으로 돌리고, 도구 호출 수·시간·성공 여부를 남기는 스크립트.
- 기본 테스트: AI 대신 정해진 답을 내는 가짜 에이전트로 성공, 실패, 시간 초과를 확인한다.
- 끝 조건: AI 사용량 없이 전체 흐름이 돈다.

## Phase 5 — 측정

Refs: RQ-5, DC-1, DC-3

- 시작 조건: Phase 4. axtape의 수정이 npm에 발행됐고, 사용자가 예상 사용량을 보고 승인했다.
- [ ] 버그 네 개 × 구성 세 개 × 5번 이상. 모델·버전·날짜와 함께 `results.json`에 남긴다.
- 끝 조건: 빠진 실행이 없고, 실패한 실행도 그대로 실린다.

## Phase 6 — 결과 페이지와 안내

Refs: RQ-4, RQ-5, DC-4, DC-5, M-1

- 시작 조건: Phase 5.
- [ ] 결과 페이지를 만들고 문서 사이트와 함께 배포되게 한다.
- [ ] 로컬에서 데모를 해 보는 방법과 "Send to Agent" 이어받기를 README에 적는다.
- 기본 테스트: 페이지의 숫자가 결과 파일과 같다.

## Phase 7 — 테스트 보강

Refs: RQ-6, RQ-7, DC-1, DC-2

- [ ] 버그와 고친 파일의 핵심 줄을 하나씩 되돌려 테스트가 잡는지 본다.
- [ ] 느린 기계에서도 같은 결과가 나오는지 부하를 걸고 반복한다.
- [ ] 앱 소스에 버그를 알려 주는 표시가 없는지 본다.

## Phase 8 — 통합 테스트와 마무리

Refs: RQ-6, RQ-7, DC-4, M-1

- [ ] 세 브라우저의 CI에서 전체 테스트가 통과한다.
- [ ] 구현 전체를 한 번에 리뷰한다. #183에서 사용자가 정한 방식이다.
- [ ] PR. 생성과 병합은 사용자 승인을 받는다.

## Current Handoff

- **완료**: Phase 0, 설계 결정 DC-1–DC-5.
- **다음 순서**: Phase 1부터 차례로. axtape 수정은 `feat/race-replay`에 푸시했고, PR과 발행은 앱을 만들다 나오는 다른 수정과 모아 Phase 5 전에 승인받는다.
- **막힌 것**: 없음.
- **브랜치**: `claude/inspiring-mayer-aalttk` (`main` `3819f41`에서 시작).
