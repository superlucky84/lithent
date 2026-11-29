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
  구현 형태는 **O1g**(2026-11-29, 사용자가 replace1k 원인 조사를 고른 결과): 동작은 O1e와 같고, 미룬 작업을 화살표 함수 대신 `bind`로 넣어
  공식 러너의 replace1k 하락(+2%)을 없앤다. base +106B(4,880B). 패치 `option-o1g.patch`, 근거 §5.2.
- [x] **DC-4 크기 예산과 홍보 문구는 (a): guard 4,900B, 문구 "~4.9KB".** (사용자, 2026-11-29 — 설계자 추천 채택)
  근거: 공식 러너에서 O1g의 비용은 가중 전체로 보이지 않고(§5.2), (b)는 별도 설계가 둘 필요하며, (c)는 base가 영영 멈추는 버그를 남긴다.
  guard 여유는 20B. 고친 곳: `scripts/size-report.js`, README·MANUAL·package.json·`skills/lithent/SKILL.md`·`lithentDocs/index.html`·
  `docs/adoption/VERSIONING.md`·`docs/repo-polish/social-preview.html`.
  검토 당시 기록: O1g는 base 4,880B로 guard 4,800B를 80B 넘고, "~4.8KB" 문구가 맞는 상한(4,849B)도
  31B 넘는다(4,880B는 반올림하면 ~4.9KB). 선택지: (a) guard를 올리고 문구를 "~4.9KB"로, (b) 다른 곳에서 31B 이상을 줄여 "~4.8KB" 유지
  (후보: 라우터 설계(브랜치 `claude/laughing-cray-axwyfr`의 `docs/router/DESIGN.md`) DC-19의 "자리 만들기 조사" — portal −41B·custom element −73B 상한, 각각 별도 설계),
  (c) 수정을 미룬다.
- [x] **DC-2 성능 측정 범위는 로컬 선별과 Mac 공식 러너 둘 다.** (사용자, 2026-11-29 — 공식 러너 측정을 위해 로컬 Mac으로 옮겨 맡겼다)
  결과: §5.1(O1e, replace1k +2%), §5.2(O1g, 가중 전체 +0.07%, replace1k 하락 없음).
- [x] **DC-3 코어 수정만 먼저 `lithent` 1.26.2(패치)로 낸다.** (사용자, 2026-11-29 — "코어 수정만 일단 내보내고 싶어") 라우터 작업과
  섞인 브랜치(`claude/laughing-cray-axwyfr`) 대신 main에서 만든 `fix/render-error-recovery`에 코어 수정과 이 문서·측정 기록만 옮겨 PR한다
  (사용자가 새 브랜치를 골랐다). 라우터 문서로 가는 링크는 그 브랜치 이름을 적은 문구로 바꿨다. 동작·공개 API가 같아 패치 버전이다.
  `lithent-concurrent`는 0.2.8 유지(동작 같음, 공유 타입에 선택 필드 하나). Phase 3 보강 테스트는 릴리스 뒤로 미룬다.
  버전: 브랜치를 만들 때 쓴 main(`72222f3`) 뒤로 1.26.1(빈 JSX 자식 슬롯 수정, PR #140)이 2026-11-27에 `ead8b2e`에서 발행돼 있어서,
  최신 main 위로 옮기고 1.26.2로 했다.
  발행: 2026-11-29 main `58db772`(PR #142)에서 1.26.2 — [RELEASING](../../RELEASING.md) "lithent 1.26.2 릴리스".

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

### 5.1 Mac 공식 러너 (DC-2, 2026-11-29)

`experiments/memo-free-rows/official-*` (README "Official runner on macOS"), 등재 앱 `a`로 `base=a:HEAD`(a52e545) 대 `o1e=a:WORKTREE`
(`option-o1e.patch`를 적용한 작업 트리, staging의 `worktree.patch`가 패치와 같음). Apple M4 10코어 24GB, AC 전원, Chrome 158.0.8127.38,
Node v24.22.1. gate(keyed 검사·DOM/폰트 9시나리오) 통과 뒤 CPU 4회차(07:31~08:03 UTC)·메모리 2회차(08:03~08:16), 홀수 회차는 준비 순서,
짝수 회차는 반대 순서. trace 1,160개 감사. 측정 뒤 `git checkout -- src`. 번들(brotli, 패키지 ESM 설정, 압축 전 빌드): 코어 5,295 → 5,408B,
앱 5,804 → 5,918B.

- **가중 전체 −0.23% (95% [−1.12%, +0.60%])**, script +1.26% ([−0.25%, +2.58%]), active +0.31% ([−0.14%, +0.76%]).
  +1% 이하일 확률: 전체 99.7%, script 37.8%, active 99.9%. 회차별 가중 전체 +0.76 / +0.85 / −0.52 / −1.47%.
- 항목별 전체 (기준 → O1e ms, 95% 구간):

  | 항목 | 기준 | O1e | 전체 | JS | 회차 1~4 | 95% |
  |---|---|---|---|---|---|---|
  | run1k | 23.243 | 23.090 | −0.66% | +1.60% | −1.45 / +0.36 / +0.14 / −0.65 | [−1.27, +0.27] |
  | **replace1k** | **24.880** | **25.383** | **+2.02%** | **+9.74%** | **+1.89 / +1.15 / +1.77 / +2.92** | **[+1.47, +2.71]** |
  | update10th ×16 | 13.559 | 13.485 | −0.55% | +2.04% | +0.26 / +1.16 / −0.36 / −2.46 | [−2.11, +1.44] |
  | select | 4.547 | 4.559 | +0.26% | +0.36% | +4.32 / −0.64 / +0.07 / −4.05 | [−2.75, +3.52] |
  | swap | 14.517 | 14.566 | +0.34% | −3.29% | −1.42 / +0.63 / −0.12 / +0.19 | [−1.48, +2.20] |
  | remove-one | 10.887 | 10.796 | −0.84% | −3.53% | +0.14 / −1.66 / −0.84 / −0.13 | [−1.82, +0.34] |
  | create10k | 254.974 | 254.532 | −0.17% | −0.22% | +0.89 / −0.67 / −0.02 / −0.68 | [−0.56, +0.29] |
  | create1k-after1k ×2 | 27.015 | 26.973 | −0.16% | −0.02% | +0.24 / +0.55 / −0.93 / +0.64 | [−0.73, +0.70] |
  | clear ×8 | 10.509 | 10.204 | −2.90% | −0.14% | +3.76 / +7.36 / −4.75 / −11.27 | [−9.89, +5.01] |

- **replace1k만 네 회차 모두 느리다**: script 6.97 → 7.65ms(+0.68ms), 페인트 17.26 → 17.21ms로 같다. 늘어난 script 중 약 0.3ms는
  minor GC다(클릭 안 minor GC 합 중앙값 0.64 → 0.94ms). 클릭 한 번에 scavenge가 기준은 대개 2번(60표본 중 54), O1e는 대개 3번(53)이고,
  한 번에 약 0.32ms다. 나머지 약 0.4ms는 JS 실행이다. replace에서 O1e가 더 하는 일은 커밋 목록 항목 몇 개(짝 없는 행 삭제 클로저
  하나, `Table` 정보 하나)뿐이고 삭제·DOM 작업 순서도 같아서, 코드만 봐서는 원인을 찾지 못했다(실험이 필요하다). 컨테이너 반복 측정
  (JIT가 달궈진 상태)의 replace는 −1% / +1%로 차이가 없었다. → 원인과 수정은 §5.2.
- 메모리 (기준 → O1e MB, 회차 1 / 2): ready 0.644 → 0.634, run 3.529 → 3.457, update5 3.573 → 3.619 (+1.3%),
  run-clear 0.830 → 0.882 (+6.3%, +10.96 / +1.70%: 두 앱 모두 표본이 약 0.80~0.93MB 사이에서 갈린다, 차이 0.05MB),
  run-10k 27.916 → 27.935 (+0.07%). 등재 앱은 행마다 컴포넌트가 없어 `nv` 몫이 보이지 않는다(컨테이너 측정과 같음).
- 자료: staging `lithent-benchmark-staging/o1e-20261129`(이 Mac, 저장소 밖)의 `official-results.json`, `weighted-ci.txt`,
  `replace1k-minor-gc.txt`. 세 staging(§5.2 포함)의 증거 압축본·manifest·요약 JSON은
  [../benchmark/RENDER_ERROR_RECOVERY_OFFICIAL_RESULTS.md](../benchmark/RENDER_ERROR_RECOVERY_OFFICIAL_RESULTS.md).

### 5.2 replace1k 원인과 O1g (2026-11-29)

- **원인**: O1e는 `remakeNewWDom` 안에서 `ops.push(() => runUnmountQueueFromWDom(originalWDom))`, `diffLoopChildren` 안에서
  `ops.push(() => typeDeleteUnused(unused, originalWDom))`처럼 함수 인자를 붙잡는 화살표 함수를 만든다. 인자를 클로저가 붙잡으면 V8은
  그 분기를 타지 않는 호출에서도 함수에 들어갈 때마다 그 인자를 담을 context 객체를 만든다. `remakeNewWDom`은 다시 그리는 노드마다
  불리므로 할당이 늘어, replace1k에서 클릭당 scavenge가 2번에서 3번이 된다. 기준의 `remakeNewWDom`에는 클로저가 없었다.
- **O1g** = O1e + 두 곳을 `runUnmountQueueFromWDom.bind(0, originalWDom)`, `typeDeleteUnused.bind(0, unused, originalWDom)`으로.
  동작은 같고(미룬 작업을 실제로 넣을 때만 함수 객체가 생긴다), base **4,880B (+106B, O1e +4B)**. V1~V4를 `src/tests`에 넣고
  `test:dual` 전부 통과(base 515, concurrent 394 + 8, 위성 두 코어). 패치: `experiments/render-error-recovery/option-o1g.patch`.
- **진단** (공식 러너, replace1k·run1k만, 2회차 × 15표본, staging `o1e-bind-20261129`): replace1k 전체 기준 24.649 → O1e 25.332ms
  (+2.77%, script +9.91%, scavenge 대개 3번) → **O1g 24.727ms (+0.31%, script +0.91%, scavenge 대개 2번, 기준과 같음)**.
- **O1g 공식 러너 전체** (§5.1과 같은 조건, 08:31~09:16 UTC, staging `o1g-20261129`, trace 1,160개 감사, 번들 brotli 앱 5,924B):
  - **가중 전체 +0.07% (95% [−0.98%, +1.08%])**, script +1.49% ([+0.54%, +2.40%]), active +0.21% ([−0.25%, +0.69%]).
    +1% 이하일 확률: 전체 96.2%, script 15.2%, active 99.9%. 회차별 가중 전체 −0.10 / +0.08 / +1.00 / −0.40%.
  - **replace1k +0.17% ([−0.63, +0.86])**, scavenge 대개 2번(60표본 중 52, 기준 56). 하락이 사라졌다.
  - 구간이 0을 벗어난 항목: run1k +0.53% ([−0.00, +1.09]), create1k-after1k +0.93% ([+0.37, +1.66]) — 둘 다 O1e 측정에서는
    −0.66%·−0.16%였고, O1g는 이 경로에서 O1e보다 할당이 적다. 늘어난 몫도 create1k-after1k는 대부분 페인트(19.83 → 20.05ms, script
    6.12 → 6.21ms)다. 세션 사이 흔들림으로 본다. select +3.07% ([−0.08, +6.35])는 script가 오히려 −2.9%(1.807 → 1.754ms)이고
    main-thread active는 +0.3%라 JS 밖의 차이다(O1e 측정에서는 +0.26%).
  - 남은 비용: 가중 script +1.5%는 0을 벗어난다. 1천 행 동작마다 약 0.1ms(run1k script 5.39 → 5.49ms)로, 커밋 때까지 원래 노드를 모아
    두는 목록(`retired`)과 커밋 반복의 몫으로 본다. 공식 지표인 전체 시간에는 드러나지 않는다.
  - 메모리 (기준 → O1g MB): ready 0.641 → 0.647, run 3.485 → 3.500, update5 3.549 → 3.597 (+1.35%), run-clear 0.886 → 0.847
    (−4.35%, 이번엔 반대 방향 — §5.1과 같은 잡음), run-10k 27.935 → 27.972 (+0.13%).
