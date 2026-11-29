# DESIGN — 컴포넌트 오류 뒤 회복 (base 코어)

- 작성일: 2026-11-29
- 관련 문서: [REQUIREMENTS.md](./REQUIREMENTS.md) → [IMPLEMENT.md](./IMPLEMENT.md) → [MANUAL_TEST_CHECKLIST.md](./MANUAL_TEST_CHECKLIST.md)

## 1. 원인 (확인된 것)

base 코어는 diff 도중에 **원래 트리와 컴포넌트 상태를 바로 바꾼다.** 끝까지 가야 DOM에 반영(`wDomUpdate`)하는데, 중간에
throw하면 반영은 건너뛰고 이미 바꾼 것은 그대로 남는다.

| diff 도중에 바뀌는 것 | 위치 | 실패 뒤 결과 |
|---|---|---|
| 컴포넌트의 현재 트리 `vd.value`를 새 wrapper로 | `src/wDom.ts` `makeCustomNode`의 `draw()` | 다음 `renew`가 **반쯤 만든 트리**와 비교한다. 그 안의 풀리지 않은 resolver에 `runUpdate`하면 `reRender`가 없어 `undefined` → `addReRenderTypeProperty`에서 `.type` 오류(V2) |
| 처리한 원래 노드에 `il = true`, 컴포넌트 노드는 `children = undefined` | `src/diff.ts` `remakeNewWDom` 끝 | 원래 트리로 되돌아가도 일부가 비어 있다 |
| 교체·삭제(`D`·`R`·`S`) 노드의 언마운트 정리 실행 | `src/diff.ts` `remakeNewWDom`의 `runUnmountQueueFromWDom` | 화면에 남은 컴포넌트가 이미 정리됨(V4) |

- 컴포넌트가 스스로 다시 그리다 throw(V1)하거나 부모 자신의 render가 throw(V3)하면, `draw()`가 `vd`를 바꾸기 전에 멈추므로 회복한다.
- 자식 노드를 비우는 것은 **일부러** diff 도중에 한다: "every row a list redraws keeps its old subtree reachable, for the GC to
  copy, until the whole redraw is done"(`src/diff.ts`). 큰 목록을 다시 그릴 때 이전 하위 트리를 일찍 놓아 GC 부담을 줄인다.

concurrent 코어는 같은 변경을 `effects`에 모아 **커밋할 때** 실행한다("Deferring this is what makes the WIP tree abandonable",
`lithentConcurrent/src/diff.ts`). 빌드 중 throw하면 effects가 실행되지 않아 원래 트리가 그대로다.

## 2. 선택지

- **O1. concurrent처럼 커밋 때로 미룬다.** diff 도중의 원래 트리 변경(`il`·자식 비우기·언마운트 정리)을 목록에 모았다가 diff가
  끝난 뒤 실행하고, 실패하면 버린다. `vd`도 실패하면 원래 트리로 되돌린다.
  - 장점: 두 코어의 의미가 같아진다. 원리적으로 맞다.
  - 비용: 바뀌는 노드마다 목록에 넣는 일(정상 경로). 이전 하위 트리를 놓는 시점이 diff 끝으로 늦어져 큰 목록 갱신의 heap이 늘 수 있다
    (위 GC 주석이 피하려던 것). 성능·heap 측정이 필요하다.
- **O2. 언마운트 정리만 미루고, 나머지는 실패했을 때만 처리한다.** 정리 실행은 교체·삭제 노드에서만 일어나므로 목록 비용이 작다(D2 해결).
  D1은 실패 경로에서 `vd`를 원래 트리로 되돌리는 것만으로는 부족하다: 이미 처리한 원래 노드의 자식이 비어 있어 다음 diff가 그
  부분을 "새로 추가"로 보고 DOM을 중복으로 만들 수 있다. 실패 경로에서 그 부분을 어떻게 살릴지 Phase 1에서 확인한다.
- **O3. 실패한 컴포넌트는 다음 갱신 때 하위 트리를 새로 만든다.** 정상 경로 비용이 없다. 대신 그 컴포넌트 아래 자식들의 상태가
  초기화되고(자식은 다시 마운트), 옛 DOM을 빠짐없이 지워야 한다 — 비워진 노드 때문에 옛 DOM을 찾는 방법이 필요하다.

## 3. 측정 계획

- 크기: `scripts/size-report.js`(base brotli), concurrent도 함께(공유 모듈이 바뀌면).
- 정확성: V1~V4 + 목록(keyed)·Fragment·portal·중첩 컴포넌트·`lmount` 안에서의 throw.
- 성능: 로컬 선별 후 Mac 공식 러너(bundle-size의 절차). heap: 큰 목록 갱신의 최대 heap(이전 측정 문서 `docs/benchmark/PARENT_MEMO_HEAP_RESULTS.md` 방식).

## 4. 결정

- [ ] **DC-1 방식** — `TBD`. Phase 1에서 O1을 먼저 시험 구현해 크기·정확성·성능을 재고, 비용이 크면 O2·O3를 시험한다(제안).
- [ ] **DC-2 성능 측정 범위** — `TBD`. 로컬 선별만 할지, Mac 공식 러너까지 할지(bundle-size에서는 둘 다 했다).
- [ ] **DC-3 릴리스 단위** — `TBD`. 라우터 작업과 같은 브랜치에 있다. 코어 수정만 먼저 PR·`lithent` 패치로 낼지, 함께 낼지.
