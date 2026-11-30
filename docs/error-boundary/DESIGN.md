# DESIGN — Render 오류 경계 hook + base 코어 용량 정리

- 작성일: 2026-11-29
- 관련 문서: [REQUIREMENTS.md](./REQUIREMENTS.md) → [IMPLEMENT.md](./IMPLEMENT.md) → [MANUAL_TEST_CHECKLIST.md](./MANUAL_TEST_CHECKLIST.md)

## 1. 아키텍처 개요

코어에는 **오류 경계 상태 머신을 두지 않고** 3-모드 저수준 hook `onRenderError`와 `errParent` 추적만 둔다(+82B). React식 `<ErrorBoundary>`의 실패 기록·경계 탐색·재시도·`reset()` 로직 전체는 `lithent/helper`로 분리한다(코어 0B, 미사용 시 tree-shake). 동시에 base 코어 내부의 단일 호출·중복 디스패치를 정리(−160B)해 기능 제거 없이 최종 base UMD brotli를 **~4,797B** 수준(1.26.2 4,880B보다 작음)으로 유지한다.

```mermaid
flowchart TD
  subgraph Core["코어 (lithent / lithent-concurrent)"]
    MN["makeNode(): 첫 빌드 .resolve() catch"] -->|"Mode 1: hook(error)"| H["renderErrorHook"]
    RW["replaceWDom() / guardPass(): diff 롤백 후 catch"] -->|"Mode 2: hook(error, startWDom, errParent)"| H
    FL["render() / replaceWDom 커밋 직전 / SSR renderToString()"] -->|"Mode 3: hook()"| H
    DF["diff: top-down parentGetter + errParent 기록 (try/catch 없음)"] -.-> RW
  end

  subgraph Helper["lithent/helper (코어 0B)"]
    H --> REG["경계 레지스트리 (WeakMap<CompKey, BoundaryEntry>) + failed[]"]
    REG --> EB["<ErrorBoundary fallback onError>{children}</ErrorBoundary>"]
    REG -.-> RT["@lithent/router Outlet (같은 경계 합성)"]
  end
```

---

## 2. 코어 3-모드 hook 계약 (`onRenderError`)

### 2.1 시그니처 및 export (DC-2 확정)

```ts
export type RenderErrorHook = (
  error?: unknown,
  wDom?: WDom,
  parent?: () => WDom | undefined
) => WDom | void;

export function onRenderError(
  handler?: RenderErrorHook
): RenderErrorHook | undefined {
  return arguments.length ? (renderErrorHook = handler) : renderErrorHook;
}
```

- **단일 export**: 인자를 넘기면 등록(`onRenderError(fn)`) 또는 해제(`onRenderError(undefined)`), 인자 없이 부르면 현재 등록된 hook을 반환(`onRenderError()`). SSR(`lithent/ssr`)이 별도 export 없이 `onRenderError()?.()`로 flush할 수 있다.
- **저수준 공개 API**: 일반 앱 코드가 직접 쓰는 API가 아니라 `lithent/helper`의 `<ErrorBoundary>` 및 `@lithent/router` 같은 라이브러리 통합용 프리미티브로 문서화한다.

### 2.2 3가지 호출 모드

| 모드 | 호출 위치 | 인자 | hook 미등록 시 | hook 등록 시 동작 |
|---|---|---|---|---|
| **Mode 1** (첫 빌드 실패) | `makeNode` (`.resolve()` `catch`) | `(error)` (`arguments.length === 1`, `wDom === undefined`) | 즉시 `throw error` (1.26.2와 100% 동일) | `node = hook(error) as WDom`으로 placeholder를 받아 `node.rs = componetMakeResolver`를 붙여 반환 |
| **Mode 2** (갱신 실패) | `replaceWDom` `finally` 롤백 **뒤** (concurrent: `startPass` / `runPass` 빌드 구간 `catch`, `commit()` 바깥) | `(error, originalWDom, errParent)` (`wDom` 항상 truthy) | 즉시 `throw error` | 롤백이 끝난 깨끗한 트리 위에서 hook이 경계를 찾아 상태 갱신 후 상위 컴포넌트 재실행; 경계 없으면 `throw error` |
| **Mode 3** (미수거 flush) | `render()` 진입, `replaceWDom`/`runPass` 커밋 직전, SSR `renderToString()`·`hydration()` 진입 | `()` (`arguments.length === 0`) | 아무것도 안 함 | 미수거 `failed`가 남아 있으면 꺼내어 `throw err` (Mode 2 안에서 던져지면 해당 placeholder가 `startWDom` 트리 안일 때만 부모 체인으로 경계 탐색, 트리 밖 orphan이면 즉시 재전파) |

- `arguments.length`로 Mode 1·Mode 3을 구분하므로 사용자 코드가 `throw undefined`나 `throw null`을 던져도 오판하지 않는다.

### 2.3 `diff.ts`의 top-down `parentGetter`와 `errParent` (base)

- 기존 [`src/diff.ts`](../../src/diff.ts)는 자식 diff 호출부 3곳(`remakeChildrenForAdd`, `remakeChildrenForUpdate`, `diffLoopChildren`)이 `makeNewWDomTree` 반환 **뒤에** `child.getParent = getParent`를 붙였다.
- 변경: `makeNewWDomTree(newWDom, originalWDom, parentGetter)`가 `parentGetter`를 받아 [`remakeNewWDom`](../../src/diff.ts)에서 **자식 diff 전에** `remakeWDom.getParent = parentGetter`를 붙이고, 컴포넌트 실행 직전에 `errParent = parentGetter` 1줄만 대입한다.
- 효과:
  1. `diff.ts`에 `try/catch`가 전혀 없다(노드별 예외 프레임·mark 비용 0).
  2. 실패 시점에 `errParent()`는 예외를 던진 컴포넌트의 **직계 부모**를 가리키며, 새 노드의 `getParent()` 체인이 `replaceWDom`의 `originalWDom.getParent`까지 끊김 없이 이어져 있다.
  3. 예외를 던진 경계 컴포넌트 자신의 render 오류는 `errParent()`가 경계 **바깥 부모**이므로 자동으로 자기 자신을 건너뛰고 바깥 경계로 올라간다(React 규칙과 일치).
  4. `replaceWDom`의 중복 `newWDomTree.getParent = getParent`와 자식 diff 3곳의 `child.getParent = getParent`가 1곳으로 줄어든다.

### 2.4 `lithent-concurrent` 대칭 구조 (DC-1 확정)

- [`lithentConcurrent/src/diff.ts`](../../lithentConcurrent/src/diff.ts)의 `beginWork(newWDom, originalWDom, parent)`는 이미 명시적 fiber 스택의 `parent?: Frame`을 가진다.
  - `const parentGetter = parent ? parent.getParent : originalWDom?.getParent; errParent = parentGetter;`를 `generalize(...)` 직전에 기록하고, `wip !== originalWDom`일 때 `renderGate.reparent`를 보존하며 `wip.getParent = parentGetter`를 연결한다(`attachToParent`의 중복 쓰기 제거).
- [`lithentConcurrent/src/wDom.ts`](../../lithentConcurrent/src/wDom.ts):
  - `makeNode`의 `.resolve()`를 base와 같은 Mode 1 `try/catch`로 감싼다.
  - `replaceWDom`의 `startPass(...)`와 `runPass(pass)` 내부의 **빌드 + Mode 3 flush 구간까지만** `try/catch`로 감싸 실패 시 `renderErrorHook(error, originalWDom, errParent)`를 부른다. **`commit(pass.effects, newWDomTree)`는 `try/catch` 바깥에 두어** `mountCallback` 등 커밋 단계 예외가 Mode 2로 잡히지 않도록 base 코어와 일치시킨다. (`withBuildContext`의 `finally`가 `needDiffRef`·`buildTrace`·`buildEffects`를 정리하며, `upS`는 `runUpdateCallback` 진입의 `comp.upS.value = 0`으로 정합을 유지하고, `resumePass`에서 `originalWDom.il`로 폐기될 때만 `restoreHookState`를 호출한다.)
  - `commit` 직전에 `renderErrorHook && renderErrorHook()`로 Mode 3 flush한다.
- [`lithentConcurrent/src/render.ts`](../../lithentConcurrent/src/render.ts): `render()` 진입에 `renderErrorHook && renderErrorHook()`.

---

## 3. `lithent/helper`의 `<ErrorBoundary>` 설계 (DC-1 확정)

### 3.1 공개 API

```tsx
export type ErrorBoundaryProps = {
  fallback: (error: unknown, reset: () => void) => MiddleStateWDom;
  onError?: (error: unknown) => void;
};

export const ErrorBoundary: ReturnType<typeof mount<ErrorBoundaryProps>>;
```

- 사용 예:
  ```tsx
  <ErrorBoundary
    fallback={(error, reset) => <button onClick={reset}>Retry: {String(error)}</button>}
    onError={error => report(error)}
  >
    <Widget />
  </ErrorBoundary>
  ```
- 일반 JSX children을 그대로 받는다(함수 children 강제 없음).
- 외부 값(예: 라우트) 변경 시 경계를 새로 마운트해 초기화하려면 Lithent의 keyed 리스트 규칙(`type === 'l'`)에 따라 배열로 감싼 `[<ErrorBoundary key={route} ...>{view}</ErrorBoundary>]` 패턴을 사용한다.
- `@lithent/router` 통합: 라우터의 `Outlet`이 `<ErrorBoundary>`를 쓰면(추가 DOM 노드 0) 라우트 경계와 페이지 내부 `<ErrorBoundary>`가 하나의 `onRenderError` 체인에서 자연스럽게 중첩 합성된다.

### 3.2 내부 동작 규칙

1. **`sideEffects: false` 호환 hook 설치**:
   - `function createErrorBoundary()` 선언과 `export const ErrorBoundary = /*#__PURE__*/ createErrorBoundary()`로 구성한다(Vite 8 / `oxc-minify`가 화살표 함수를 인라인하며 `/*#__PURE__*/`을 제거하는 문제를 함수 선언으로 방지).
   - 앱이 `ErrorBoundary`를 import하지 않으면 tree-shake되어 `renderErrorHook`이 `undefined`로 남는다(RQ-2).
   - 앱이 `ErrorBoundary`를 사용하면 모듈 평가 시점에 hook이 등록되어 첫 JSX `<ErrorBoundary><Bad /></ErrorBoundary>`에서 `h(Bad)`가 실행되기 전에 Mode 1이 활성화된다.
   - `ErrorBoundary` setup에서도 멱등하게 `installErrorBoundaryHook()`을 호출해 테스트의 `onRenderError(undefined)` 정리 뒤에도 안전하다.
2. **첫 렌더 / SSR / hydration (Mode 1 + 수거)**:
   - Mode 1은 빈 `Fragment({})`를 placeholder로 만들어 `failed.push([placeholder, error])` 후 반환한다. 코어가 `placeholder.rs = componetMakeResolver`를 붙여 둔다.
   - `ErrorBoundary` render는 `phase === 'ok'`일 때 `failed`를 정순 스캔해 `getParent()` 체인이 자기 `children` 항목에 닿는 실패를 모두 수거하고 첫 번째 오류를 채택한다.
   - 수거 시 `placeholder`를 부모(또는 `children`) 배열에서 `placeholder.rs`로 되돌려 둔다 → 첫 렌더 실패 후 `reset()`을 부르면 `<Bad />`가 새로 마운트된다.
   - `phase = 'fallback'`으로 전환한 뒤 `onError?.(error)`(1회 보장) 및 `props.fallback(error, reset)`을 반환한다. fallback이 throw하거나 fallback 안 자식이 throw하면 `phase === 'fallback'`이라 자기 자신이 수거하지 않고 바깥 경계(또는 Mode 3)로 올라간다.
3. **업데이트 중 동적 마운트된 `<ErrorBoundary>`**:
   - 업데이트 diff 중(`needDiffRef === true`) 새로 만들어진 `<ErrorBoundary><Outer /></ErrorBoundary>`는 `children`에 아직 풀리지 않은 resolver가 들어 있다.
   - 첫 render(`isFirst === true`)에 한해 `children` 안의 resolver를 `try/catch`로 직접 풀고(`resolveInChildren`), 풀린 컴포넌트 내부에서 `needDiffRef === false`로 발생한 Mode 1 실패도 직후 `claimFirstBuildError(children)`로 한 번 더 수거한다. 실패 시 이미 풀린 형제 서브트리 전체를 재귀 정리(`disposeSubtree`)·원복한 뒤 그 패스에서 즉시 fallback을 그린다.
   - 이미 마운트된(`mounted === true`) 뒤의 업데이트에서는 resolver를 건드리지 않아 기존 자식 인스턴스를 그대로 유지한다.
4. **갱신 실패 처리 (Mode 2, 3-상태 `'ok' | 'catching' | 'fallback'`)**:
   - Mode 3 유래 오류(`pending` 일치)는 `hasAncestorKey(pending[0], startWDom.compKey)`가 참일 때만 `pending[0].getParent?.()`에서 탐색을 시작하며, 트리 밖 orphan 오류면 `errParent?.()`로 폴백하지 않고 즉시 재전파한다(`pending`은 다음 마이크로태스크에 자동 해제). 일반 diff 실패는 `errParent?.()`에서 시작한다.
   - `getParent()`를 타고 올라가며 `boundaries.get(node.compKey)`를 확인한다:
     - `'ok'`: `entry.setError(error)`로 `'catching'` 전환 후, 경계에서 위로 올라가 `startWDom.compKey`가 나오면 `startWDom.compKey`를, 아니면 경계의 `compKey`를 `componentUpdate(...)()`로 다시 그린다.
     - `'catching'`: 같은 flush 안에서 이미 fallback 교체가 예약된 경계의 다른 형제가 동시에 throw한 중복 오류이므로 바깥으로 누출하지 않고 흡수한다.
     - `'fallback'`: 이미 fallback 렌더에 진입한 경계이므로 건너뛰고 바깥 경계로 상승한다(무한 루프 방지).
   - 일치하는 경계가 없으면 `throw error`(1.26.2와 동일).
   - 결과: 부모가 갱신 중 자식이 실패하면 부모의 형제 변경(`<i>n=1</i>` 등)도 반영되고 실패한 자식만 fallback으로 교체된다. 형제 경계 2개가 동시에 실패해도 2회 재시도로 둘 다 fallback이 표시되며, `needsReport` 가드로 각 `onError`는 1회만 호출된다.

### 3.3 알려진 트레이드오프

- **재시도 패스**: 부모 갱신 중 자식 오류 시 `diff.ts` 중간 복구 대신 `replaceWDom` 롤백 후 1회 재시도한다. `mountCallback` 등 커밋 효과는 1회만 실행되지만, 경계 앞 형제의 순수 render 함수(및 같은 패스에서 새로 생성되려던 형제의 setup)는 오류 시 1회 더 실행된다. (React 18+의 순수 render 전제와 같다. 단, DC-3의 `upS` 수정이 함께 있어야 부모의 `updateCallback`이 건너뛰어지지 않는다.)
- **모듈 최상위 JSX**: `ErrorBoundary`를 사용하는 앱에서는 렌더 밖 모듈 최상위의 `const x = <Bad />`가 선언 줄이 아니라 다음 `render()`/`renderToString()`/`hydration()`/`replaceWDom` 시점에 throw한다. `ErrorBoundary`를 쓰지 않는 앱은 영향이 없다.

---

## 4. base 코어 용량 정리 설계 (−147B 최종 실측)

[../bundle-size/DESIGN.md](../bundle-size/DESIGN.md)의 계약(공개 API 불변, `createWDom`/`createCompWDom` 형태 불변, `makeParentGetter`/`remakeChildren` 독립 스코프 불변, 기능 제거 없음, concurrent 공유 export 유지)을 그대로 지킨다.

| ID | 파일 | 변경 | 실측 brotli (누적) | 비고 / 검증 |
|---|---|---|---|---|
| B-1 | `src/hook/internal/unmount.ts` | 내부 `recursiveRunUnmount`를 `runUnmountQueueFromWDom`에 합침 | −47B (B-2 합산, 4,833B) | 공유 모듈 — concurrent도 동일 이득 |
| B-2 | `src/diff.ts` | `checkSameWDomWithOriginal` 6-키 테이블·중복 길이 비교를 `isSameWDom` 직접 판별로 교체 (`predicator.ts` export는 concurrent용 유지) | ↑ | base에서 6개 함수+객체 tree-shake |
| B-3 | `src/render.ts` | `updateStyle`에서 `{ ...oldStyle }` 복제·`delete` 제거, `checkStyleData` 인라인(`predicator.ts` export 유지), 단일 호출 `wDomChildrenToDom`을 `wDomToDom`에 인라인 | −70B (4,810B) | `makeParentGetter(wDom)` 독립 스코프 유지, style 할당 제거 |
| B-4 | `src/diff.ts`, `src/wDom.ts`, `src/hook/internal/unmount.ts`, `src/render.ts` | base에서 `checkCustemComponentFunction` tree-shake(`'resolve' in` / `typeof tag === 'function'`), 단일 호출 `addReRenderTypeProperty`·`runUpdate`를 `remakeNewWDom`에 인라인, `unmount.ts`의 portal 이벤트 해제가 `render.ts`의 `updateEvent` 재사용 | −95B (4,785B) | `lithentConcurrent/src/render.ts`에 `export const updateEvent` 추가 |
| B-5 | `src/wDom.ts` | `reRender`가 클로저 `comp.upR` 직접 순회(`runUpdateCallback` export는 concurrent용 유지), 단일 호출 `syncAncestorComponentChildren` 인라인 (`makeCustomNode`는 Phase 5 heap 측정에서 인라인 시 `r-row` `run10k` +0.194MB 증가 확인 → 독립 함수 유지, +13B brotli로 heap 완전 해소) | −114B | Phase 5 실측 완료 (`run10k` `23.200 → 23.199 MB`) |
| B-6 | `src/diff.ts`, `src/render.ts` | 단일 호출 `diffLoopChildren`을 `remakeChildrenForUpdate`에, `getLisPositions`를 `updateChildren`에 인라인 (`remakeChildrenForAdd`/`ForUpdate` 분리는 성능상 유지) | −147B (최종 합산 4,813B) | Phase 5 `loop.mjs` 양방향 회귀 없음 확인 |

- **최종 합산 실측 (Phase 5, 2026-11-29)**: B-1~B-6(`makeCustomNode` 독립 유지) + 3-모드 hook + `upS` 수정 = **4,813B** (1.26.2 4,880B 대비 **−67B**, 4,900B guard 대비 87B 여유).

### 4.1 기존 `upS` 버그 수정 (DC-3 확정)

- 원인: [`src/hook/internal/useUpdate.ts`](../../src/hook/internal/useUpdate.ts)의 `useUpdated`가 diff 중 `comp.upS.value += 1`을 올리는데, `comp.upS.value = 0`은 커밋(`runUpdatedQueueFromWDom`) 때만 실행된다. diff가 throw해 롤백되면 다음 갱신에서 `upS`가 어긋나 `updateCallback`이 1회 건너뛰어진다.
- 수정: base `src/wDom.ts`의 `reRender`와 concurrent가 사용하는 공유 `src/hook/updateCallback.ts`의 `runUpdateCallback`에서 `comp.upR` 순회 직전에 `comp.upS.value = 0`을 초기화한다. Phase 2·4 양 코어 회귀 테스트 및 음성 대조(NC-4)로 검증 완료.

---

## 5. 결정 (Decision Checklist)

- [x] **DC-1 이 브랜치의 구현 범위는 (a): base + concurrent 3-모드 `onRenderError` hook + base 코어 −160B 정리 + `lithent/helper` `<ErrorBoundary>` + `lithent/ssr` `renderToString` flush 전부 포함.** (사용자, 2026-11-29 — 설계자 추천 채택)
  근거: `lithent/helper` `<ErrorBoundary>`와 `lithent/ssr` flush까지 함께 들어가야 React식 ErrorBoundary가 두 코어(`pnpm test:dual`)·SSR/hydration에서 end-to-end로 검증·완성된다. concurrent는 용량 정리 없이 3-모드 hook 대칭 지원만 추가한다. 버린 대안: (b) base 코어만 먼저 분리.
- [x] **DC-2 API 이름은 `onRenderError`, 등록 위치는 (a): 공유 `src/utils/universalRef.ts`.** (사용자, 2026-11-29 — 설계자 추천 채택)
  근거: `componentMap`·`compKeyRef`·`needDiffRef` 등 기존 코어 공유 상태와 같은 위치이며, base·concurrent의 `wDom.ts`·`render.ts`에서 중복 없이 참조하고 양쪽 `index.ts`에서 export한다. 0-인자 조회 / 1-인자 설정 겸용의 저수준 통합 API로 문서화한다. 버린 대안: (b) 각 코어 `wDom.ts`에 중복 배치.
- [x] **DC-3 기존 `upS` 버그(`updateCallback` 실패 뒤 건너뜀)는 (a): 이 작업(Phase 2)에서 두 코어 모두 함께 수정하고 회귀 테스트 추가.** (사용자, 2026-11-29 — 설계자 추천 채택)
  근거: `<ErrorBoundary>`가 부모 갱신 실패 뒤 롤백→재시도할 때 부모의 `updateCallback` 정확성에도 직결되며 수정량도 작다. 버린 대안: (b) 별도 패치 PR로 분리.
- [x] **DC-4 base 코어 크기 guard와 홍보 문구는 (a): guard 4,900B 유지, 문구 `~4.9KB` 유지.** (사용자, 2026-11-29 — 설계자 추천 채택)
  근거: 최종 base UMD brotli 실측이 4,813B(1.26.2 대비 −67B)로 4,900B guard 대비 87B 여유를 확보하며, 불필요한 문서 전반 문구 변경 없이 향후 소폭 패치 여유를 유지한다. 버린 대안: (b) guard 4,850B 하향 및 `~4.8KB` 복귀.
- [x] **DC-5 성능·heap 확인 범위는 (a): 컨테이너 로컬 `experiments/memo-free-rows` (`loop.mjs` 양방향 순서 + heap) 선별 후, 필요 시 Mac 공식 러너 확인.** (사용자, 2026-11-29 — 설계자 추천 채택)
  근거: 기존 `bundle-size` DC-3·`render-error-recovery` DC-2 절차와 동일하게 컨테이너에서 먼저 성능·heap 회귀 여부를 선별하고, 이상 징후나 최종 공식 수치 확인이 필요할 때 Mac 공식 러너로 확정한다. 버린 대안: (b) 컨테이너 로컬 확인만.
- [x] **DC-6 릴리스 버전 계획은 (a): `feat/error-boundary-hook` → `main` PR 먼저 생성·병합하고, `lithent` 1.27.0 / `lithent-concurrent` 0.3.0 버전 bump·CHANGELOG·발행은 병합 후 별도 릴리스 단계로 진행.** (사용자, 2026-11-29 — 설계자 추천 채택)
  근거: 기능/최적화 변경과 릴리스 패키징을 분리해 PR 리뷰를 명확히 하고, 필요 시 발행 전 로컬 Mac 공식 러너 확인을 거칠 수 있게 한다. 버린 대안: (b) 기능 PR에 버전 bump 포함, (c) 로컬 보류.

---

## 6. 결정 → 검증 연결

| 결정 | 검증 |
|---|---|
| DC-1 | `pnpm test:dual` (base + concurrent + helper + ssr) 및 `<ErrorBoundary>` 13+ 시나리오 테스트 (Phase 2·3·5) |
| DC-2 | `src/index.ts`·`lithentConcurrent/src/index.ts` export 대조, `onRenderError()` 0-인자 조회 및 미등록 시 무영향 테스트 (Phase 2) |
| DC-3 | `x: 1 → (throw) → 2 → 3` 시 `updateCallback`이 `[1, 2, 3]` 실행되는 회귀 테스트 + ErrorBoundary 부모 `updateCallback` 테스트 (Phase 2·3) |
| DC-4 | `node scripts/size-report.js` (Phase 1·2·4), 문구 일치 확인 (MANUAL M-4) |
| DC-5 | `experiments/memo-free-rows` (`loop.mjs` 순서 교대 2회 + retained-tree heap + `makeCustomNode` 클로저 확인) 및 Mac 공식 러너 (Phase 4) |
| DC-6 | `pnpm verify:release`, `pnpm release:plan`, MANUAL M-1~M-4 (Phase 5·6) |
