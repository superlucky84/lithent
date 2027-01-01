# Lithent 2.0 (#216) — 릴리스 수동 확인 체크리스트

요구사항은 [REQUIREMENTS.md](./REQUIREMENTS.md), 설계와 결정 목록은 [DESIGN.md](./DESIGN.md), 단계별 진행은 [IMPLEMENT.md](./IMPLEMENT.md)에 있다.

> **안내 (2026-12-31 복구 기준)**: Phase 1–4 PR(`#221`, `#228`, `#229`, `#230`)의 자동/브라우저 검증 이력을 각 항목에 참고로 적었다. 2.0 통합 릴리스 관점의 수동 승인은 아직 미완료이므로 모든 항목은 미체크(`[ ]`)로 유지한다.

- [ ] **M-1 `@lithent/fp` 0-annotation TS 추론 및 듀얼 코어 상호운용** (`RQ-1`, `RQ-2`, `DC-1`, `DC-2`, `DC-3`)
  1. 6–15단계 컴포넌트 파이프라인(`component`, `withState`, `withDerived`, `withActions`, `withEffect`, `withCache`, `render`, `@lithent/fp/behaviors`)을 수동 파라미터 타입 애너테이션 없이 작성하고 `tsc --noEmit`이 0오류로 통과하는지 확인한다.
  2. 중복 컨텍스트 키·예약 키(`renew`, `props`, `children`, `scope`, `actions`)·중복 액션 키를 넣었을 때 컴파일 타임 오류가 발생하는지 확인한다.
  3. 기존 `mount`/`lmount` 컴포넌트 및 무상태 함수 컴포넌트와 섞어 렌더링하고 `lithent` 기본 코어와 `lithent-concurrent` 모두에서 동일하게 동작하는지 확인한다.
  - _과거 PR 이력 (`#221`, 2026-12-26)_: `pnpm test:fp` base/concurrent 각 17개, 15+ 스텝 0-annotation + 12개 `@ts-expect-error` 통과.

- [ ] **M-2 Pillar A — `withGuard`, 통합 Agent 브리지 및 `state-ref/draft` 승인 UI** (`RQ-3`, `RQ-4`, `DC-6`, `DC-7`, `DC-15`)
  1. `withStore(..., { agentDraft: true })`와 `defineAction({ writes: [...] })`, `withInspection`, `draftReview`, 그리고 일반 `withStore(..., { agent })` 읽기 노출(`DC-15`)을 연결한 화면을 브라우저에서 연다.
  2. 사람 UI 클릭은 확인 없이 즉시 라이브 상태를 갱신하고, `AgentBridge.callTool()`(또는 WebMCP)은 드래프트 제안으로 열려 인라인 필드 diff와 `Apply` / `Partial Apply` / `Discard` 컨트롤을 표시하는지 확인한다.
  3. `writes` 범위를 벗어난 수정이나 `SideEffect`/예외 발생 시 라이브 상태가 오염되지 않고 드래프트가 자동 폐기되는지 확인한다.
  4. 제안 대기 중 사람이 같은 필드를 수정했을 때 충돌 마커가 표시되고 해당 필드 승인이 차단되는지, 리렌더 후 체크박스 선택이 유지되는지 확인한다.
  - _과거 PR 이력 (`#228`, 2026-12-26)_: FP 스위트 각 24개 및 `e2e/fp.spec.ts` Chromium 2개 프로젝트 통과.

- [ ] **M-3 Pillar B — SSR 라우터 파이프라인, DB-Backed `/views/:id` 및 Source Promotion** (`RQ-5`, `DC-4`)
  1. `packages/router/examples/live-views`에서 `node seed.mjs && node server.mjs`를 실행하고 `/views/orders`와 `/summary`를 연다.
  2. `/views/orders`에서 **Add order** 실행 후 서버를 재시작해도 SQLite 카운터가 유지되고 `/summary`와 동일 값을 읽는지, `grants` 제거 시 접근이 차단되는지 확인한다.
  3. `node promote.mjs orders overview orders.js.txt`로 검토된 Live 소스를 SSR 라우트로 승격한 뒤 `tsc --noEmit`과 `vite build`가 통과하고 클라이언트 번들에 SQLite/서버 코드가 없는지 확인한다.
  4. 테스트 브랜치에서 `promote.mjs ... --pr` 경로가 새 라우트 파일만 커밋하고 PR을 여는지(또는 dry-run/테스트 리포로) 실검증한다.
  - _과거 PR 이력 (`#229`, 2026-12-26)_: `views.test.mjs` 5개 및 `views.spec.mjs` 3개 브라우저 잡 통과. 단, `--pr` 실제 GitHub 발행 경로는 미실행.

- [ ] **M-4 Pillar C — 레거시 공용 WebMCP 브리지, `<lithent-element>` 위젯 및 `axtape` 어댑터** (`RQ-6`, `DC-5`)
  1. `packages/fp/examples/legacy`를 Vite로 실행하고 React·Vue 호스트 뷰와 Lithent Custom Element 위젯이 같은 `state-ref` 카운터를 공유하는지 확인한다.
  2. **Call legacy add** 실행 시 확인 다이얼로그 취소 → 미실행, 승인 → 세 뷰 모두 갱신을 확인한다.
  3. **Propose one more**로 `state-ref/draft` diff를 열어 **Discard**와 **Apply**가 React·Vue·Lithent 뷰에 일관 반영되는지 확인한다.
  4. 위젯을 DOM에서 제거·재부착하거나 다른 `Document`로 옮겼을 때 공용 브리지 도구/상태/대기 다이얼로그가 누수 없이 정리되는지 확인한다.
  5. **Prepare prompt** → JSON 선택(`{"name":"legacyAdd"}`) → **Preview adapter** 흐름에서 허용 목록 외 액션이 거부되고 미리보기 텍스트가 자동 실행되지 않는지 확인한다.
  - _과거 PR 이력 (`#230`, 2026-12-27)_: `element/src/tests/agent.test.ts` 및 `cart.spec.mjs` 브라우저 CI 매트릭스 통과, 기준 위젯 9.03 KB Brotli.

- [ ] **M-5 Pillar D — 자동 스코프 CSS, Light DOM 0B 런타임, Shadow DOM 및 `lithent/live` 이식성** (`RQ-7`, `RQ-8`, `DC-8`, `DC-9`, `DC-10`, `DC-11`, `DC-14`)
  1. `tokens.css` + Layer 2 `ui/` 컴포넌트 + Layer 3 `*.scoped.css`(`DC-8`)로 구성된 라우트(다중 컴포넌트 `.tsx` 파일 및 `innerHTML` + `:global(...)` 포함, `DC-10`, `DC-11`)를 `@lithent/router` SSR로 빌드한다.
  2. `:where([data-l-<hash>])` 스코프 스타일(`DC-9`)이 자식 커스텀 컴포넌트로 새지 않고 일반 `.css` 전역 스타일과 충돌하지 않으며, SSR 첫 응답에 FOUC가 없고 운영 브라우저 번들에 스타일 JS 런타임이 0B인지 확인한다.
  3. 동일 스타일 컴포넌트를 `lithent/element` Shadow DOM 위젯으로 마운트했을 때 `adoptedStyleSheets`에 자동 채택되어 스타일이 깨지지 않는지 확인한다.
  4. `lithent/live`의 `{ code, styles }` 위젯을 SSR 라우트로 승격할 때 스타일 재작성 없이 동일하게 렌더링되는지 확인한다.

- [ ] **M-6 Pillar D — Design System Manifest, `ax-dx` CSS 가드레일 및 `layoutAudit` 역매핑** (`RQ-9`, `DC-11`, `DC-12`, `DC-13`, `DC-14`)
  1. `lithent-router routes --json` 및 Dev MCP `lithent_get_design_system` 출력에 `tokens.css` 변수와 `ui/` 컴포넌트(`<Stack>`, `<Row>`, `<Grid>` 포함, `DC-12`) prop 메타데이터가 포함되고, Layer 2 파일 변경 시 영향 라우트가 정확히 역조회되는지 확인한다.
  2. 전역 셀렉터 누수(일반 `.css` 및 단독 bare `:global(...)`, `DC-11`)·하드코딩 색상·정적 클래스 불일치를 넣었을 때 `tokens.css` 존재 앱에서 기본 `'warn'` 보고, `'error'` 옵트인 시 빌드 차단, `/* lithent-css-ignore */` 해제, `tokens.css` 미존재 앱 및 동적 클래스 표현식 파일에서 오탐 0(`DC-13`)을 확인한다.
  3. 개발 서버에서 의도적 레이아웃 오버플로를 만든 뒤 `@axtape/core` `layoutAudit`가 원인 `.scoped.css` 파일 경로로 역매핑하는지, 운영 빌드에는 역매핑 테이블이 0B인지 확인한다.

- [ ] **M-7 Dogfooding, `create-lithent` 템플릿 및 2.0 통합 문서/스킬** (`RQ-10`, `DC-7`, `DC-12`, `DC-14`)
  1. 저장소 밖 임시 폴더에서 `create-lithent`의 SSR / SPA / Widget / Legacy Bridge 템플릿(2.0 Pipeline + 3-Layer `tokens.css`/`ui/`/`*.scoped.css`)을 생성해 설치·타입검사·빌드·개발 서버 실행이 경고 없이 통과하는지 확인한다.
  2. 2.0 통합 문서, `lithent-agent-addon.md`, `skills/lithent/SKILL.md`가 Core-6 Golden Path, UI vs 서버 비동기 경계, 표준 Behavior 계약, 3-Layer 스타일링 계약을 일관되게 안내하는지 검토한다.

- [ ] **M-8 코어 번들 예산, `js-framework-benchmark` 0 회귀 및 릴리스 검증** (`RQ-2`, `RQ-11`, `DC-14`)
  1. `lithent` 기본 코어(~5KB Brotli)와 `lithent-concurrent` 코어 크기가 1.x 기준 예산 이내이고 불필요한 런타임 의존성이 추가되지 않았는지 확인한다.
  2. `js-framework-benchmark` 결과가 1.x 기준선 대비 회귀가 없는지 확인한다.
  3. `scripts/verify-release.mjs` 및 듀얼 코어 전체 CI 스위트가 Pillar A–D 포함 모두 통과하는지 확인한다.
