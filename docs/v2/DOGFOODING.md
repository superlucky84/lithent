# Lithent 2.0 — Phase 8 Dogfooding Report (`RQ-10`, `DC-7`)

- **실행일**: 2027-01-01
- **대상 스위트**: [`packages/fp/src/tests/dogfooding.test.tsx`](../../packages/fp/src/tests/dogfooding.test.tsx) (기본 `lithent` 코어 + `lithent-concurrent` 듀얼 코어 통과) 및 `create-lithent` 2.0 템플릿 5종(`express`, `basic`, `widget`, `agent-app`, `legacy-bridge`)
- **관련 문서**: [REQUIREMENTS.md](./REQUIREMENTS.md) (`RQ-1`, `RQ-10`), [DESIGN.md](./DESIGN.md) (`DC-7`, `DC-12`), [IMPLEMENT.md](./IMPLEMENT.md) (Phase 8)

## 1. Dogfooding 대상 복합 페이지 3종

1. **Page 1 — Product Catalog Explorer**
   - 기능: 실시간 검색 + 디바운스(`withDebounce`) + 카테고리 필터(`withDerived`) + 페이지네이션(`withPagination`) + 비동기 원격 조회(`withLatestTask`, stale 응답 자동 폐기) + 오류 단락 가드(`withGuard`) + SSR(`renderToString`) + Layer 2 레이아웃 프리미티브(`<Stack>`, `<Row>`).
   - 비교 기준선: 동일 필터·페이지네이션 계약을 1.x `lmount` + `lstate` + `computed`로 나란히 구현해 동작 파리티와 코드 구조를 대조했다.
2. **Page 2 — Order Checkout & Review Form**
   - 기능: 다중 필드 폼 검증(`withDerived`) + 트랜잭션 드래프트 스토어(`withStore(..., { agentDraft: true })`) + 선언적 쓰기 경계(`defineAction({ writes })`) + `SideEffect` 검증 롤백 + `draftReview` 인라인 승인 UI + `withInspection` + `withKeyboardShortcut('Escape', ...)`.
3. **Page 3 — Workspace Ticket Triage Dashboard**
   - 기능: 검색 + 페이지네이션(`withPagination`) + 빠른 항목 전환 시 비동기 상세 로더(`withLatestTask`) + `agentDraft` 일괄 트리아지 제안/승인 + SSR(`renderToString`) + 3-Layer 레이아웃 구성.

## 2. 2.0 Pipeline (`@lithent/fp`) vs 1.x `lmount` 비교

| 평가 축 | 1.x `lmount` / `mount` | 2.0 `@lithent/fp` Pipeline | 관찰 결과 |
| --- | --- | --- | --- |
| **수직 가독성 (사람 검토)** | 상태·파생·핸들러·타이머·정리 로직이 mounter 본문 어디에나 자유롭게 섞임 | *State → Behaviors → Derived → Effects → Actions → Guard → Render* 순서로 위→아래 고정 | PR 리뷰 시 "이 컴포넌트가 무엇을 쓰고 어떤 부수효과를 내는가"를 상단 스텝만 훑어 즉시 파악 가능 |
| **AI 국소 편집 안정성** | `mount`/`lmount` 이중 모드 드리프트, `renew()` 누락, `mountCallback` 정리 누락 발생 여지 | 단일 `component(init => pipe(...))` 문법; 스텝 1개 삽입/교체로 국소 diff 유지 | 검색에 `withDebounce`·`withPagination` 추가 시 기존 렌더러/액션 스텝 수정이 최소화됨 |
| **컴파일 타임 안전성** | 로컬 변수/클로저 이름 충돌·비동기 취소 누락이 런타임 버그로 이어짐 | 중복 컨텍스트 키·예약 키·액션 키 중복을 제로 애너테이션 추론 단계에서 즉시 차단 | 10+ 스텝 파이프라인에서도 파라미터 타입 표기 없이 전 스텝 추론 유지 |
| **에이전트 통합 (Pillar A)** | UI 핸들러와 `agentAction`/`agentState` 이중 배선, 롤백 수동 작성 | `withStore(..., { agentDraft: true })` + `defineAction({ writes })` + `draftReview(c)` 단일 선언 | 범위 밖 필드(`internalAudit`) 쓰기 및 `SideEffect` 검증 실패 시 라이브 스토어 무오염 자동 롤백 |
| **스타일링 & SSR (Pillar D)** | 유틸리티 클래스 문자열 비대화 또는 수동 CSS 스코핑 | Layer 1 `tokens.css` → Layer 2 `<Stack>`/`<Row>`/`<Grid>` → Layer 3 `*.scoped.css` | SSR `renderToString` 출력에 FOUC 없는 결정론적 마크업 생성, Light DOM 스타일 런타임 0B |

## 3. `queue` 비동기 정책 필요 여부 재평가 (`DC-7`)

`DESIGN.md` `DC-7`과 `REQUIREMENTS.md` Non-Goals는 `@lithent/fp`에 RxJS-lite 식 다중 비동기 스케줄러(`latest` / `queue` / `parallel`)를 넣지 않고, Phase 8 dogfooding에서 `queue` 정책의 반복 수요가 실제로 증명될 때만 재검토하기로 했다.

3개 복합 페이지와 5개 템플릿(`express`, `basic`, `widget`, `agent-app`, `legacy-bridge`)을 구현·검증한 결과:

- **조회·검색·자동완성·상세 패널 전환**: 모두 최신 요청만 의미가 있으므로 `withLatestTask`가 정확히 부합한다(Page 1 검색, Page 3 빠른 티켓 전환).
- **단일 폼 제출·장바구니/주문 변경·에이전트 제안**:
  - 로컬 상태 변경은 동기 `state-ref` + `agentDraft` 단일 트랜잭션으로 직렬화된다(Page 2, Page 3).
  - 네트워크 제출은 `submitting` 상태 가드 또는 `@lithent/router` `<Form>` / `pipeAsyncSideEffect` 서버 파이프라인 경계에서 처리하는 편이 UI 의도(중복 클릭 방지·명시적 피드백)와 일치한다.
  - 반면 UI 계층에 암묵적 FIFO `queue`를 넣으면 사용자가 이미 취소/변경한 이전 클릭이 뒤늦게 실행되는 UX 혼선이 생긴다.

**결론**: `DC-7`을 유지한다. `@lithent/fp`에 `queue` 스케줄러를 추가하지 않으며, **UI 최신 우선(`withLatestTask`) vs 서버 순차 파이프라인(`pipeAsyncSideEffect` + `pipeWithDeps`)** 경계를 2.0 공식 가이드와 `SKILL.md`에 명문화한다.
