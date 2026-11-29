# REQUIREMENTS — Render 오류 경계 hook + base 코어 용량 정리

- 브랜치: `feat/error-boundary-hook` / 기준 커밋 `58db772` (`main`, `lithent` 1.26.2)
- 작성일: 2026-11-29
- 상태: **Phase 0~6 구현·검증 완료 (DC-1~DC-6 확정, PR 생성 완료)**. 결정은 [DESIGN.md](./DESIGN.md) §5, 진행은 [IMPLEMENT.md](./IMPLEMENT.md).
- 관련 문서: [DESIGN.md](./DESIGN.md) → [IMPLEMENT.md](./IMPLEMENT.md) → [MANUAL_TEST_CHECKLIST.md](./MANUAL_TEST_CHECKLIST.md)
- 선행 작업: [../render-error-recovery/](../render-error-recovery/REQUIREMENTS.md) (`lithent` 1.26.2, 실패한 갱신 롤백·회복), [../bundle-size/](../bundle-size/REQUIREMENTS.md) (base 4,800B → 1.26.2에서 4,900B).
- 문서 위치: `docs/error-boundary/` — 코어(`src/`, `lithentConcurrent/src/`), `helper/src/`, `ssr/src/`에 걸친 render 오류 경계 지원과 base 코어 용량 정리를 함께 다루는 단일 작업 폴더다. 이 저장소는 작업 단위로 `docs/<feature>/`를 둔다(`bundle-size`, `render-error-recovery` 등).
- 코드 범위:
  - 코어(base): `src/utils/universalRef.ts`, `src/diff.ts`, `src/wDom.ts`, `src/render.ts`, `src/hook/internal/unmount.ts`, `src/hook/updateCallback.ts`, `src/index.ts`, `src/tests/`
  - 코어(concurrent, DC-1 확정): `lithentConcurrent/src/diff.ts`, `lithentConcurrent/src/wDom.ts`, `lithentConcurrent/src/render.ts`, `lithentConcurrent/src/index.ts`, `lithentConcurrent/src/tests/`
  - 헬퍼(DC-1 확정): `helper/src/component/errorBoundary.tsx`, `helper/src/index.ts`, `helper/src/tests/`
  - SSR(DC-1 확정): `ssr/src/renderToString.ts`, `ssr/src/hydration.ts`, `ssr/src/tests/`
  - 크기·릴리스 게이트: `scripts/size-report.js` (DC-4(a) 4,900B/`~4.9KB` 유지)

## 1. 배경 및 확정된 사용자 의도

- 배경: 공식 라우터(`@lithent/router`, 별도 브랜치 `claude/laughing-cray-axwyfr`) 설계 중 render 오류를 오류 화면으로 그리는 방식과 일반 React식 ErrorBoundary 지원 여부를 검토했다.
- 기존 실험 결과:
  - 코어에 `catchError` 상태 머신을 직접 넣는 방식(기존 안 A)은 base UMD brotli **5,147B (+267B)**로 5KB를 넘고, `diff.ts` 노드별 `try/catch`가 추가되며, 경계 없는 앱에서도 `h()` 예외 시점이 바뀐다.
  - 함수 children(`{() => <Child />}`)으로 제한하는 방식(A-lite)은 일반 JSX children을 첫 렌더에서 못 잡아 "피해서 써야 하는 API"가 생긴다.
- 확정된 방향 (사용자, 2026-11-29):
  1. `main`(`58db772`)에서 새 브랜치로 분리해 작업한다.
  2. 코어에는 **3-모드 최소 오류 hook(`onRenderError`)**을 두고, React처럼 일반 JSX children(`<ErrorBoundary><Child /></ErrorBoundary>`)으로 동작하는 오류 경계를 지원한다.
  3. **base 코어 내부 정리(−160B 실측)**를 함께 적용해 기능 제거·API 변경 없이 base 코어 brotli 용량을 5KB 이내(목표 4,800B 부근, 기존 4,900B guard 안)로 유지한다. concurrent 코어 용량 정리는 범위 밖이다.
  4. `doc-driven-designer-v1` 규칙으로 문서를 먼저 합의하고 단계별로 적용한다.

## 2. 요구사항

| ID | 요구사항 | 검증 |
|---|---|---|
| RQ-1 | 코어에 3-모드 오류 hook(`onRenderError`)을 제공한다: ① 첫 빌드 컴포넌트 throw 가로채기(hook 등록 시에만), ② 갱신(`replaceWDom`/pass) 실패 롤백 후 `(error, startWDom, errParent)` 전달, ③ 미수거 첫 빌드 오류 flush(`render()`, `replaceWDom` 커밋 직전, SSR `renderToString()`). | 코어 단위 테스트 (두 코어) |
| RQ-2 | hook이 등록되지 않은 앱(`ErrorBoundary` 미사용)에서는 첫 빌드(`h()`)·갱신·SSR 모두 1.26.2와 동작이 100% 같다(예외 지연 없음, 성능 영향 없음). | 기존 전체 테스트 + 미등록 회귀 테스트 |
| RQ-3 | `diff.ts` 핫패스에 노드별 `try/catch`를 추가하지 않는다. 갱신 오류는 `replaceWDom`(concurrent는 pass) 단위로 한 번만 잡고 1.26.2 롤백 후 hook으로 넘긴다. | 코드 대조 + 성능 측정 |
| RQ-4 | React식 `<ErrorBoundary fallback={...} onError?={...}>{children}</ErrorBoundary>`(일반 JSX children)가 다음 모든 경우를 처리한다: 첫 렌더(render·setup 오류 및 이후 `reset()`), 부모 갱신 중 자식 오류(부모 형제 갱신 반영 + 교체 자식 cleanup 1회 + `reset()`), 자식 자기 renew 오류, 갱신 중 새 자식 setup/하위 오류(유지 형제 effect 보존), 업데이트 중 동적 마운트된 `<ErrorBoundary>`, 중첩 경계(자신 render 오류·fallback 오류·fallback 자식 오류는 바깥 경계로), keyed 목록 행 오류, 형제 경계 동시 실패, SSR `renderToString` 및 `hydration`, 경계 없을 때 기존 오류 전파. | `<ErrorBoundary>` 단위·통합 테스트 (두 코어 + SSR) |
| RQ-5 | `<ErrorBoundary>`와 `@lithent/router` 같은 외부 경계 소비자가 같은 `onRenderError` hook·경계 레지스트리 위에서 중복 API 없이 공존·합성할 수 있다. | 설계 계약 검증 + 중첩 합성 테스트 |
| RQ-6 | base 코어 용량 정리(−160B 수준)는 공개 API(`src/index.ts` 기존 export), `WDom` 객체 형태(`createWDom`·`createCompWDom` 필드/순서), `makeParentGetter`·`remakeChildren` 클로저 스코프 정책, 기존 기능(hydration·portal·custom elements·keyed LIS·bulk removal)을 하나도 제거·파손하지 않는다. | `pnpm test:dual`, export·AST/스코프 대조 |
| RQ-7 | 크기: base 코어 UMD brotli가 **5,000B 이내**를 유지하며, 정리 + 3-모드 hook 합산으로 기존 guard **4,900B 이하**(~4,800B 수준)를 달성한다. 최종 guard와 문구는 DC-4에서 확정한다. | `node scripts/size-report.js` |
| RQ-8 | 성능·메모리: base 코어 정리와 3-모드 hook 적용 후 정상 경로에서 측정 가능한 성능 하락과 retained-tree heap 증가가 없다. | 로컬 `experiments/memo-free-rows` 선별 + 필요 시 Mac 공식 러너 (DC-5) |
| RQ-9 | (DC-3 확정) 갱신 실패 뒤 다음 갱신에서 `updateCallback`의 의존성 인덱스(`upS`)가 0으로 돌아가지 않아 콜백이 1회 건너뛰어지는 기존 버그(두 코어)를 함께 수정하고 회귀 테스트를 둔다. | `updateCallback` 실패-재시도 회귀 테스트 (두 코어) |

## 3. 비목표

- 코어에 `catchError` 상태 머신이나 `<ErrorBoundary>` 컴포넌트를 직접 내장하는 것 (base 5,134B~5,147B로 5KB 초과).
- 함수 children(`{() => <Child />}`) 전용 API (피해서 써야 하는 규칙이 생김).
- base 코어에서 기존 기능(hydration·portal·custom elements)을 제거하거나 분리하는 작업.
- `lithent-concurrent` 전용 파일의 용량 축소 작업 (3-모드 hook 대칭 지원만 필요 시 포함, DC-1).
- 이벤트 핸들러·타이머·`mountCallback` 등 렌더 밖 오류를 `ErrorBoundary`가 잡는 것 (React와 동일하게 비대상).
- `@lithent/router` 구현 자체 (라우터 브랜치에서 이 릴리스를 소비한다).

## 4. 제약·가정

- 개발 환경(컨테이너): Node 22.23.5 (저장소 `devEngines`는 24.22.1) — pnpm 실행 시 `pnpm_config_runtime_on_fail=ignore`, 도구 실행은 `./node_modules/.bin/...`.
- 공유 모듈 주의: `src/utils/universalRef.ts`, `src/utils/predicator.ts`, `src/hook/internal/unmount.ts`, `src/hook/updateCallback.ts` 등은 `lithentConcurrent`가 alias로 공유한다. base 정리로 쓰지 않게 된 export라도 concurrent·SSR이 쓰면 유지해야 한다(base 번들에서는 Rolldown tree-shaking으로 제거됨).
- 패키지 `sideEffects: false`: `lithent/helper`의 `<ErrorBoundary>`가 hook을 자동 등록할 때, 미사용 앱에서는 tree-shake되고 사용 앱에서는 첫 JSX 평가 전에 hook이 등록되도록 `/*#__PURE__*/` 패턴으로 묶어야 한다.
- 선호 규칙: 결정은 한 번에 하나씩 확인한다.
