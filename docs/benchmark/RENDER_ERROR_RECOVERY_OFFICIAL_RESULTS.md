# base 코어 render 오류 회복 — Mac 공식 러너 (2026-11-29)

설계와 해석: [../render-error-recovery/DESIGN.md](../render-error-recovery/DESIGN.md) §5.1·§5.2.
요약 수치: [render-error-recovery-official-20261129-results.json](./render-error-recovery-official-20261129-results.json).
원자료(trace 2,500개, 회차별 결과, 번들과 소스, 진단 스크립트): [render-error-recovery-official-20261129-evidence.tar.gz](https://github.com/superlucky84/lithent/releases/download/benchmark-evidence/render-error-recovery-official-20261129-evidence.tar.gz)
(SHA-256 `e99f85795ee329ba6497b3c060fe88dbc19a1a3fff5c1ed5a7269ad472a09415`, 119,854,461B,
[manifest](./render-error-recovery-official-20261129-evidence-manifest.json)).

## 조건

- `experiments/memo-free-rows/official-*` (README "Official runner on macOS"), 등재 앱 `a`, 기준 `a52e545`.
- Apple M4 10코어 24GB, AC 전원, Chrome 158.0.8127.38, Node v24.22.1, js-framework-benchmark `f75f497`.
- 한 번의 수집: gate(keyed 검사·DOM/폰트 9시나리오) → CPU 4회차(앱·항목당 15표본, select 25) → 메모리 2회차(3표본).
  홀수 회차는 준비 순서, 짝수 회차는 반대 순서. 구간은 회차 안 재표본 bootstrap이라 세션 사이 흔들림은 담지 않는다.

## 결과

| 수집 | 가중 전체 | 가중 script | replace1k 전체 | 클릭당 minor GC (replace1k) |
|---|---|---|---|---|
| O1e 대 기준 | −0.23% [−1.12, +0.60] | +1.26% [−0.25, +2.58] | **+2.02% [+1.47, +2.71]** | 기준 대개 2번, O1e 대개 3번 |
| 진단: replace1k·run1k만, 2회차 | — | — | O1e +2.77%, **O1g +0.31%** | O1e 대개 3번, O1g 대개 2번 |
| **O1g 대 기준** | **+0.07% [−0.98, +1.08]** | +1.49% [+0.54, +2.40] | **+0.17% [−0.63, +0.86]** | 둘 다 대개 2번 |

- O1e의 replace1k 하락 원인: `remakeNewWDom`의 인자를 붙잡는 화살표 함수 때문에 V8이 호출마다 context를 할당했다.
  O1g는 그 두 곳을 `bind`로 바꾼 것이다(동작 같음, base brotli 4,880B).
- O1g에서 구간이 0을 벗어난 run1k(+0.53%)·create1k-after1k(+0.93%)는 O1e 수집에서 −0.66%·−0.16%였고, create1k-after1k는 늘어난 몫이
  대부분 페인트다. 가중 script +1.5%(1천 행 동작마다 약 0.1ms)는 남은 비용이며 공식 지표인 전체 시간에는 드러나지 않는다.
- 메모리는 두 수집 모두 run-10k ±0.2% 이내. run-clear(0.8~0.9MB)는 두 수집에서 방향이 반대(+6.3%, −4.4%)인 잡음이다.
