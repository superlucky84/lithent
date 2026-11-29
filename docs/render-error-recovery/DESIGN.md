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

- [x] **DC-1 방식은 O1e.** (사용자, 2026-11-29 — 설계자 추천 채택. 시험 전에 "용량과 성능이 우선"이라 O1과 O3를 모두 시험해 비교하기로 했다)
  근거: V1~V4를 모두 고치고 두 코어 전체 테스트가 통과하는 유일한 형태이고, concurrent와 같은 방식이다. O3는 정리를 미루려면 자식 비우기도
  미뤄야 해서 O1보다 작아질 수 없고 오류 뒤 자식 상태를 잃는다. O1d(+91B)는 diff 도중의 `renew()`를 놓친다. 비용: base +102B(§5),
  컴포넌트마다 `nv` 필드 하나(1만 행 컴포넌트 +0.2MB heap). 구현: `experiments/render-error-recovery/option-o1e.patch`. 버린 대안: O1·O1c·O1d·O3.
- [ ] **DC-4 크기 예산과 홍보 문구** — `TBD`. O1e는 base 4,876B로 guard 4,800B를 76B 넘고, "~4.8KB" 문구가 맞는 상한(4,849B)도
  27B 넘는다(4,876B는 반올림하면 ~4.9KB). 선택지: (a) guard를 올리고 문구를 "~4.9KB"로, (b) 다른 곳에서 27B 이상을 줄여 "~4.8KB" 유지
  (후보: [../router/DESIGN.md](../router/DESIGN.md) DC-19의 "자리 만들기 조사" — portal −41B·custom element −73B 상한, 각각 별도 설계),
  (c) 수정을 미룬다.
- [ ] **DC-2 성능 측정 범위** — `TBD`. 로컬 선별만 할지, Mac 공식 러너까지 할지(bundle-size에서는 둘 다 했다).
- [ ] **DC-3 릴리스 단위** — `TBD`. 라우터 작업과 같은 브랜치에 있다. 코어 수정만 먼저 PR·`lithent` 패치로 낼지, 함께 낼지.

## 5. Phase 1 결과 (2026-11-29)

회귀 테스트 `core-renderErrorRecovery.test.tsx`(V1~V4): 고치기 전 base에서 V2·V4 실패, concurrent에서 4개 통과(음성 대조).
크기는 `scripts/size-report.js`(base brotli, 기준 4,774B). 패치·테스트·재현 스크립트는
[../../experiments/render-error-recovery/](../../experiments/render-error-recovery/README.md).

| 변형 | 내용 | base | V1~V4 | 기존 테스트 |
|---|---|---|---|---|
| 기준 | — | 4,774B | V2·V4 실패 | 통과 |
| O1 (처음) | 원래 트리 변경(정리 실행·목록 행 삭제·`il`·자식 비우기)을 커밋 때로, 실패하면 그린 컴포넌트의 `vd`를 기록에서 되돌림 | 4,930B (+156) | 통과 | base 통과 |
| O1c | 드문 작업(정리·행 삭제)은 클로저 목록, `vd`는 되돌리는 대신 커밋 때 바꿈 | 4,882B (+108) | 통과 | base 통과 |
| O1d | O1c + `catch` 없이 `finally`에서 버림 | 4,865B (+91) | 통과 | **helper 1개 실패**: diff 도중 context 소비자가 부른 `renew()`가 옛 노드를 붙잡아 건너뛰어짐 |
| O1d + 다시 그릴 때 `vd` 읽기 | | 4,869B (+95) | — | **base 3개 실패**: "부모가 먼저 그리면 자식의 옛 예약은 건너뜀" 규칙이 깨짐 |
| **O1e** | O1d + diff 중 새 출력을 `nv`에 두고 커밋 때 `vd`로, 예약은 `nv \|\| vd`를 붙잡음, 실패하면 그 출력을 교체됨으로 표시 | **4,876B (+102)** | **통과** | **`test:dual` 전부 통과** (base 515, concurrent 394 + 8, 위성 두 코어) |
| O3 최소판 | 정리·행 삭제만 미루고, 실패한 컴포넌트는 다음에 하위를 새로 만듦 | 4,852B (+78) | 3개 실패 | 40개 실패 |

- O1의 부분별 크기: 정리·행 삭제 미루기 틀 +76B, `il`·자식 비우기 미루기 +12B, `vd` 되돌리기 +68B.
- **O3는 O1보다 작아질 수 없다**: 정리를 커밋 때로 미루면 그때는 이미 자식이 비워져 있어(diff 도중 자식 비우기) 하위 컴포넌트의
  정리가 실행되지 않는다(실패 40개의 원인). 정리를 미루려면 자식 비우기도 미뤄야 하고, 그것이 O1이다. 게다가 O3는 오류 뒤 자식 상태를 잃는다.
- 함께 고쳐진 것: key가 있는 목록의 짝 없는 행은 원래 diff 도중에 **실제 DOM까지 지웠다**(`typeDeleteUnused`). 실패한 갱신이 행 일부를
  지운 채 남을 수 있었다. O1 계열은 이것도 커밋 때로 미룬다.
- 동작 차이 (O1 계열, concurrent와 같아짐): 교체·삭제되는 컴포넌트의 정리가 diff 도중이 아니라 diff가 끝난 뒤(DOM 반영 직전)에 실행된다.
  같은 갱신에서 새로 생긴 컴포넌트의 setup보다 늦다. 기존 테스트는 이 순서에 기대지 않았다(모두 통과).
- 성능 (로컬 Chromium, 이 컨테이너, 10표본, 잡음이 크다 — 같은 앱도 항목별 ±15%): O1의 가중 script 비 a-cache 0.934 · r-row 1.013,
  total 0.919 · 1.047, GC 뒤 heap 같음(차이 0.002MB). 몇 % 단위 판단은 Mac 공식 러너가 필요하다(DC-2). O1e 측정은 아래에 덧붙인다.
- O1e 성능 (같은 조건): 가중 script 비 a-cache 1.001 · r-row 1.002, total 0.977 · 0.971 — 차이가 보이지 않는다. GC 뒤 heap은
  a-cache 같음, **행마다 컴포넌트가 있는 r-row는 1만 행에서 23.02 → 23.23MB(+0.2MB, +0.9%)** — 컴포넌트 정보마다 `nv` 필드가 하나
  늘어난 몫(1만 × 약 16B)이다. Mac 공식 러너 확인은 DC-2.
- 반복 측정(`experiments/memo-free-rows/loop.mjs`, 한 페이지에서 동작 40회 반복, JIT가 달궈진 상태, 이 컨테이너) 세 세션, 기준 대비 O1e
  (낮을수록 좋음, 1차 3페이지 / 2차 앱 순서 반대 5페이지 / 3차 5페이지):

  | 동작 | r-row (행마다 컴포넌트) | a-cache (등재 앱) |
  |---|---|---|
  | create | +16% / +5% / +6% | −1% / +4% / −4% |
  | clear | +9% / +6% / −1% | +8% / +4% / 0% |
  | replace | −3% / — / 0% | −1% / — / +1% |
  | append | −12% / −5% / −2% | +31% / +11% / +7% |
  | select | +4% / — / +15% | +4% / — / −6% |
  | update | +15% / +8% / +4% | −8% / −1% / +6% |
  | swap | −6% / — / +12% | +10% / — / −1% |
  | remove | +7% / — / −5% | −12% / — / +1% |

  - 같은 기준 앱도 세션마다 흔들린다(예: base-a-cache append 9.17 / 9.94 / 10.30ms, ±6%). 두 배 같은 큰 하락은 어디에도 없다. 다만 몇 항목
    (r-row create·update, a-cache append)은 세 번 모두 느린 쪽이어서, **몇 % 수준의 하락은 배제할 수 없다.** 판단은 Mac 공식 러너로 한다(DC-2).
  - 시험 O1f: 컴포넌트 정보 객체에 `nv` 칸을 처음부터 두어(객체 모양 고정, +4B, 4,880B) 나중에 덧붙이는 비용을 없애 봤지만, 3차 세션에서
    O1e보다 뚜렷이 낫지 않았다(r-row update 6.78 vs 7.07ms, a-cache update 1.41 vs 1.23ms). O1e를 유지하고, 공식 러너 결과에 따라 다시 본다.
