# REQUIREMENTS — `ax-recorder` (Lithent 이벤트 녹화와 라우터 경쟁 상태 재생)

[설계](./DESIGN.md) · [구현 계획](./IMPLEMENT.md) · [수동 검증](./MANUAL_TEST_CHECKLIST.md)

- 이슈: [#183](https://github.com/superlucky84/lithent/issues/183) (로드맵 [#186](https://github.com/superlucky84/lithent/issues/186) Track 1)
- 상태: **구현 완료, 발행 전** (2026-12-23). 두 저장소의 코드와 테스트가 끝났고, 남은 일은 리뷰와 발행이다([구현 계획](./IMPLEMENT.md)의 Current Handoff).
- 문서 위치: `docs/ax-recorder/`. 관련 코드: `packages/router/`, [axtape](https://github.com/superlucky84/axtape)의 `recorder`·`repro`. 녹화기와 재생기의 계약은 axtape 저장소의 `docs/`가 정본이고, 여기에는 Lithent 쪽 계약과 두 저장소의 순서를 둔다.
- 선행 작업: [ax-runtime](../ax-runtime/DESIGN.md)(#182, 개발 전용 어댑터), [vite-agent-mcp](../vite-agent-mcp/DESIGN.md)(#179).

## 1. 목표

운영 환경에서 난 버그, 특히 응답이 뒤바뀌어 도착해서 생기는 경쟁 상태를 작은 테이프(JSON)로 남기고, 로컬에서 같은 순서로 다시 일으킨다.

## 2. 요구사항

이슈 #183의 2026-12-21 개정 범위를 옮긴 것이다.

- **RQ-1 (이벤트 녹화)**: `@axtape/core/recorder`가 만드는 테이프에 Lithent 이벤트를 담는다: 라우터 이동, `loader`·`action`·fetcher의 시작·끝·상태·도착 순서, `useBlocker` 차단, `ScrollRestoration` 위치, `agentAction` 호출.
- **RQ-2 (경쟁 상태 재생)**: `npx @axtape/core repro`가 기록된 지연과 순서로 응답을 돌려주어, Lithent의 loader·fetcher 경쟁 상태가 로컬에서 재현된다.
- **RQ-3 (에러 경계에서 저장)**: Lithent `ErrorBoundary`나 라우터 에러 경계가 에러를 잡으면 테이프를 내보낼 수 있다.
- **RQ-4 (개인정보)**: 버퍼에 넣기 전에 지운다. 운영 환경에서는 쓰기 전용이고, 외부에서 조작할 수 있는 창구를 만들지 않는다.
- **RQ-5 (크기)**: 쓰지 않으면 0 B. `lithent`·`lithent-concurrent` 코어는 바꾸지 않는다. 라우터 기본 번들은 한도 9,500 B 중 9,492 B를 쓰고 있어 사실상 늘릴 수 없었다(구현 뒤 크기와 측정 방법은 설계 DC-2).
- **RQ-6 (양쪽 코어)**: base와 concurrent 코어에서 같게 동작한다.

## 3. 비목표

- 별도 `lithent/recorder` 서브패스와 `lithent-repro` CLI(이슈에서 제외).
- 비트 단위로 같은 재현. 목표는 실제 버그의 80–90%다. `Date.now()`, `Math.random()`, 외부 위젯, WebSocket은 다루지 않는다.
- 응답 본문의 녹화. 테이프에는 본문이 없고, 재생할 때는 로컬 서버의 응답을 쓴다.
