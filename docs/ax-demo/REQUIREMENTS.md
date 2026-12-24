# REQUIREMENTS — `ax-demo` (axtape와 Lithent 연동을 보여 주는 데모 앱)

[설계](./DESIGN.md) · [구현 계획](./IMPLEMENT.md) · [수동 검증](./MANUAL_TEST_CHECKLIST.md)

- 이슈: [#184](https://github.com/superlucky84/lithent/issues/184) (로드맵 [#186](https://github.com/superlucky84/lithent/issues/186) Track 1)
- 상태: **구현 중** (2026-12-24)
- 문서 위치: `docs/ax-demo/`. 관련 코드: `showcase/ax-demo/`(새로 만듦), `e2e/`.
- 선행 작업: [ax-runtime](../ax-runtime/DESIGN.md)(#182, 개발용 어댑터), [vite-agent-mcp](../vite-agent-mcp/DESIGN.md)(#179), [ax-recorder](../ax-recorder/DESIGN.md)(#183, 운영 녹화와 재생).

## 1. 목표

AI 에이전트가 스크린샷과 `sleep`으로 버그를 찾을 때와 axtape·Lithent 연동을 쓸 때의 차이를, 누구나 다시 해 볼 수 있는 작은 쇼핑몰 앱으로 보여 준다. 만들면서 #182, #179, #183의 기능을 실제 앱에서 써 보고 모자란 점을 찾는다.

axtape에는 이미 React 결제 화면 데모가 있다. 이 데모는 **Lithent 연동이 더해 주는 것**을 보여 준다.

## 2. 요구사항

이슈 #184의 2026-12-21 개정 범위를 옮긴 것이다.

- **RQ-1 (화면 위치와 가림)**: 목록에서 상세로 갔다가 뒤로 오면 스크롤 위치가 어긋나고, 장바구니의 결제 버튼이 고정된 요소에 가려진다. axtape로 어긋난 거리와 가린 요소를 찾는다.
- **RQ-2 (조용히 막힌 이동)**: `useBlocker`가 이동을 막았는데 확인 창이 뜨지 않아 링크가 죽은 것처럼 보인다. Lithent 어댑터의 차단 기록으로 원인을 찾는다.
- **RQ-3 (운영에서 난 경쟁 상태)**: 응답이 뒤바뀌어 도착해 화면이 틀린다. 운영 빌드에서 만든 테이프를 `npx @axtape/core repro`로 로컬에서 재현하고, 고친 뒤 다시 돌려 `FIXED`를 확인한다.
- **RQ-4 (사람과 AI의 이어받기)**: 사람이 버그를 만난 탭에서 axtape의 "Send to Agent"를 누르면 AI가 이어받는다. `lithent/live` 자가 수정 패널을 함께 보여 준다.
- **RQ-5 (전후 비교)**: 스크린샷과 `sleep`만 쓸 때, axtape만 쓸 때, axtape와 Lithent 어댑터를 쓸 때의 도구 호출 수, 걸린 시간, 성공률을 비교한다.
- **RQ-6 (혼자 돌아감)**: 데모와 자동 테스트는 인터넷과 API 키 없이 돈다. 가짜 서버의 응답과 지연은 늘 같다.
- **RQ-7 (배포된 패키지로 확인)**: 로드맵의 공통 규칙대로 실제 브라우저에서, `lithent`와 `lithent-concurrent` 두 코어로 확인한다.

## 3. 비목표

- axtape의 React 데모를 다시 만드는 일.
- 다른 프레임워크와의 비교.
- 데모만을 위한 코어 변경. 데모를 만들다 찾은 문제는 해당 패키지에서 따로 고친다.
