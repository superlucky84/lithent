# Lithent 2.0 (#216) — 릴리스 수동 확인 체크리스트

요구사항은 [REQUIREMENTS.md](./REQUIREMENTS.md), 설계와 결정 목록은 [DESIGN.md](./DESIGN.md), 단계별 진행은 [IMPLEMENT.md](./IMPLEMENT.md)에 있다.

> **안내 (2027-01-01 Phase 9–10 통합 검증 기준)**: 각 항목에 최신 자동/브라우저(Playwright Chrome) 검증 결과를 기록했다. 최종 릴리스 사람 수동 승인 및 외부 환경 항목(`M-3` 실 GitHub `--pr` 발행, `M-8` 외부 `js-framework-benchmark` 실측)은 명시적으로 미체크(`[ ]`)로 유지한다.

- [ ] **M-1 `@lithent/fp` 0-annotation TS 추론 및 듀얼 코어 상호운용** (`RQ-1`, `RQ-2`, `DC-1`, `DC-2`, `DC-3`)

  1. 6–15단계 컴포넌트 파이프라인(`component`, `withState`, `withDerived`, `withActions`, `withEffect`, `withCache`, `render`, `@lithent/fp/behaviors`)을 수동 파라미터 타입 애너테이션 없이 작성하고 `tsc --noEmit`이 0오류로 통과하는지 확인한다.
  2. 중복 컨텍스트 키·예약 키(`renew`, `props`, `children`, `scope`, `actions`)·중복 액션 키를 넣었을 때 컴파일 타임 오류가 발생하는지 확인한다.
  3. 기존 `mount`/`lmount` 컴포넌트 및 무상태 함수 컴포넌트와 섞어 렌더링하고 `lithent` 기본 코어와 `lithent-concurrent` 모두에서 동일하게 동작하는지 확인한다.

  - _자동 검증 (2027-01-01)_: `pnpm test:fp` base/concurrent 각 7파일 29/29(`dogfooding.test.tsx`, `types.test.tsx` 15+ 스텝 + 12 `@ts-expect-error`, `interop.test.tsx` 포함) 및 `tsc --noEmit` 0오류 통과.

- [ ] **M-2 Pillar A — `withGuard`, 통합 Agent 브리지 및 `state-ref/draft` 승인 UI** (`RQ-3`, `RQ-4`, `DC-6`, `DC-7`, `DC-15`)

  1. `withStore(..., { agentDraft: true })`와 `defineAction({ writes: [...] })`, `withInspection`, `draftReview`, 그리고 일반 `withStore(..., { agent })` 읽기 노출(`DC-15`)을 연결한 화면을 브라우저에서 연다.
  2. 사람 UI 클릭은 확인 없이 즉시 라이브 상태를 갱신하고, `AgentBridge.callTool()`(또는 WebMCP)은 드래프트 제안으로 열려 인라인 필드 diff와 `Apply` / `Partial Apply` / `Discard` 컨트롤을 표시하는지 확인한다.
  3. `writes` 범위를 벗어난 수정이나 `SideEffect`/예외 발생 시 라이브 상태가 오염되지 않고 드래프트가 자동 폐기되는지 확인한다.
  4. 제안 대기 중 사람이 같은 필드를 수정했을 때 충돌 마커가 표시되고 해당 필드 승인이 차단되는지, `Partial Apply` 실패 시 기존 대기 제안 전체가 보존되는지 확인한다.

  - _자동/브라우저 검증 (2027-01-01)_: `packages/fp/src/tests/{agent,draft,dogfooding}.test.tsx` 듀얼 코어 통과(`DC-15` 일반 `withStore(..., { agent })` + `{ agentDraft: false }` 방어 + `Partial Apply` 실패 복구 포함), `e2e/fp.spec.ts` base/concurrent Chrome 2/2 통과.

- [ ] **M-3 Pillar B — SSR 라우터 파이프라인, DB-Backed `/views/:id` 및 Source Promotion** (`RQ-5`, `DC-4`)

  1. `packages/router/examples/live-views`에서 `node seed.mjs && node server.mjs`를 실행하고 `/views/orders`와 `/summary`를 연다.
  2. `/views/orders`에서 **Add order** 실행 후 서버를 재시작해도 SQLite 카운터가 유지되고 `/summary`와 동일 값을 읽는지, `grants` 제거 시 접근이 차단되는지 확인한다.
  3. `node promote.mjs orders overview orders.js.txt`로 검토된 Live 소스를 SSR 라우트로 승격한 뒤 `tsc --noEmit`과 `vite build`가 통과하고 클라이언트 번들에 SQLite/서버 코드가 없는지 확인한다.
  4. 테스트 브랜치에서 `promote.mjs ... --pr` 경로가 새 라우트 파일만 커밋하고 PR을 여는지(또는 dry-run/테스트 리포로) 실검증한다.

  - _자동 검증 (2027-01-01)_: `packages/router/examples/live-views/views.test.mjs` 전체 통과(SQLite 격리, `*.scoped.css` 승격·롤백, 자유 변수 추출·심볼 매니페스트 일치, `--pr` 모의 경계 테스트 포함), `packages/router/src/tests/split-route.test.ts` 14/14(`@lithent/router/fp` 서버 파이프라인 무유출 포함). **미실행(수동)**: 실제 GitHub 원격 `--pr` 발행.

- [ ] **M-4 Pillar C — 레거시 공용 WebMCP 브리지, `<lithent-element>` 위젯 및 `axtape` 어댑터** (`RQ-6`, `DC-5`)

  1. `packages/fp/examples/legacy` 또는 `createLithent/legacy-bridge`를 Vite로 실행하고 레거시 호스트 뷰와 Lithent Custom Element 위젯이 같은 `state-ref` 스토어를 공유하는지 확인한다.
  2. 확인 다이얼로그 취소 → 미실행, 승인 → 모든 뷰 갱신을 확인한다.
  3. `state-ref/draft` diff를 열어 **Discard**와 **Apply**가 레거시 호스트·Lithent 뷰에 일관 반영되는지 확인한다.
  4. 위젯을 DOM에서 제거·재부착하거나 다른 `Document`로 옮겼을 때 공용 브리지 도구/상태/대기 다이얼로그가 누수 없이 정리되는지 확인한다.
  5. **Prepare prompt** → JSON 선택(`{"name":"legacyAdd"}`) → **Preview adapter** 흐름에서 허용 목록 외 액션이 거부되고 미리보기 텍스트가 자동 실행되지 않는지 확인한다.

  - _자동/브라우저 검증 (2027-01-01)_: `e2e/templates.spec.ts` `legacy-bridge` Chrome 통과, `e2e/element.spec.ts` 듀얼 코어 24/24(React 호스트 포함) 통과, `element` 단위 테스트 듀얼 코어 통과.

- [ ] **M-5 Pillar D — 자동 스코프 CSS, Light DOM 0B 런타임, Shadow DOM 및 `lithent/live` 이식성** (`RQ-7`, `RQ-8`, `DC-8`, `DC-9`, `DC-10`, `DC-11`, `DC-14`)

  1. `tokens.css` + Layer 2 `ui/` 컴포넌트 + Layer 3 `*.scoped.css`(`DC-8`)로 구성된 라우트(다중 컴포넌트 `.tsx` 파일 및 `innerHTML` + `:global(...)` 포함, `DC-10`, `DC-11`)를 `@lithent/router` SSR로 빌드한다.
  2. `:where([data-l-<hash>])` 스코프 스타일(`DC-9`)이 자식 커스텀 컴포넌트로 새지 않고 일반 `.css` 전역 스타일과 충돌하지 않으며, SSR 첫 응답에 FOUC가 없고 운영 브라우저 번들에 스타일 JS 런타임이 0B인지 확인한다.
  3. 동일 스타일 컴포넌트를 `lithent/element` Shadow DOM 위젯으로 마운트했을 때 `adoptedStyleSheets`에 자동 채택되어 스타일이 깨지지 않는지 확인한다.
  4. `lithent/live`의 `{ code, styles }` 위젯을 SSR 라우트로 승격할 때 스타일 재작성 없이 동일하게 렌더링되는지 확인한다.

  - _자동/브라우저 검증 (2027-01-01)_: `scoped-css.test.ts` + `phase7-design-system.test.ts`(0B Light DOM 프로덕션 빌드 회귀 포함) 75/75, `scoped-css-router.test.ts` 듀얼 코어 통과, `e2e/templates.spec.ts`(`express` SSR + `basic` SPA) 및 `e2e/widget-template.spec.ts`(strict CSP Shadow DOM `adoptedStyleSheets`) Chrome 통과.

- [ ] **M-6 Pillar D — Design System Manifest, `ax-dx` CSS 가드레일 및 `layoutAudit` 역매핑** (`RQ-9`, `DC-11`, `DC-12`, `DC-13`, `DC-14`)

  1. `lithent-router routes --json` 및 Dev MCP `lithent_get_design_system` 출력에 `tokens.css` 변수와 `ui/` 컴포넌트(`<Stack>`, `<Row>`, `<Grid>` 포함, `DC-12`) prop 메타데이터가 포함되고, Layer 2 파일 변경 시 영향 라우트가 정확히 역조회되는지 확인한다.
  2. 전역 셀렉터 누수(일반 `.css` 및 단독 bare `:global(...)`, `DC-11`)·하드코딩 색상·정적 클래스 불일치를 넣었을 때 `tokens.css` 존재 앱에서 기본 `'warn'` 보고, `'error'` 옵트인 시 빌드 차단, `/* lithent-css-ignore */` 해제, `tokens.css` 미존재 앱 및 동적 클래스 표현식 파일에서 오탐 0(`DC-13`)을 확인한다.
  3. 개발 서버에서 의도적 레이아웃 오버플로를 만든 뒤 `@axtape/core` `layoutAudit`가 원인 `.scoped.css` 파일 경로로 역매핑하는지, 운영 빌드에는 역매핑 테이블이 0B인지 확인한다.

  - _자동 검증 (2027-01-01)_: `createLithent/express`에서 `lithent-router routes --json` Design System Manifest 출력 확인, `design-system-routes.test.ts`·`axtape.test.tsx`(운영 DCE 0B 번들 포함) 듀얼 코어 통과, `@lithent/lithent-vite` 6파일 75/75 통과.

- [ ] **M-7 Dogfooding, `create-lithent` 템플릿 및 2.0 통합 문서/스킬** (`RQ-10`, `DC-7`, `DC-12`, `DC-14`)

  1. 저장소 밖 임시 폴더에서 `create-lithent`의 SSR / SPA / Widget / Legacy Bridge 템플릿(2.0 Pipeline + 3-Layer `tokens.css`/`ui/`/`*.scoped.css`)을 생성해 설치·타입검사·빌드·개발 서버 실행이 경고 없이 통과하는지 확인한다.
  2. 2.0 통합 문서, `lithent-agent-addon.md`, `skills/lithent/SKILL.md`가 Core-6 Golden Path, UI vs 서버 비동기 경계, 표준 Behavior 계약, 3-Layer 스타일링 계약을 일관되게 안내하는지 검토한다.

  - _자동/브라우저 검증 (2027-01-01 ~ 2027-01-02)_: `create-lithent` CLI 4/4, 5개 템플릿 타입검사·빌드 0오류, `scripts/check-scaffold.mjs --check` base+concurrent 통과, `e2e/templates.spec.ts` 6/6 + `e2e/widget-template.spec.ts` 2/2 + `e2e/release-docs.spec.ts` 2/2 통과, `pnpm build:docs` 및 `scripts/build-skills.js` 0오류. **2.0.0 npm 발행 후 최종 확인 (2027-01-02)**: 7개 패키지 발행 완료 후 저장소 밖 `node scripts/check-templates-fresh.mjs` 5/5 템플릿(`basic`, `express`, `widget`, `legacy-bridge`, `agent-app`) fresh `npm install` (`lithent@2.0.0` 등)·빌드·운영 SSR 서버(200/404)·위젯 크기 예산(11.97 KB / 13.00 KB) 전부 통과.

- [ ] **M-8 코어 번들 예산, `js-framework-benchmark` 0 회귀 및 릴리스 검증** (`RQ-2`, `RQ-11`, `DC-14`)
  1. `lithent` 기본 코어(~5KB Brotli)와 `lithent-concurrent` 코어 크기가 1.x 기준 예산 이내이고 불필요한 런타임 의존성이 추가되지 않았는지 확인한다.
  2. `js-framework-benchmark` 결과가 1.x 기준선 대비 회귀가 없는지 확인한다.
  3. `scripts/verify-release.mjs` 및 듀얼 코어 전체 CI 스위트가 Pillar A–D 포함 모두 통과하는지 확인한다.
  - _자동 검증 (2027-01-01)_: `git diff bfa2a85 -- src/ lithentConcurrent/src/` 변경 **0줄**, `scripts/size-report.js` 9/9 통과(`lithent` 4894/4900B, `lithent-concurrent` 6983/9000B, `lithent/element` 1000/1000B, `@lithent/router` 9451/9500B), 전체 듀얼 코어·툴체인 테스트 통과, `scripts/verify-release.mjs` **ALL PASS**. **미실행(외부)**: 외부 `js-framework-benchmark` 저장소 실측(코어 변경 0줄로 회귀 가능성 없음).
