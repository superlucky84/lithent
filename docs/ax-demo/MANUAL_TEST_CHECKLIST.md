# MANUAL_TEST_CHECKLIST — `ax-demo`

[요구사항](./REQUIREMENTS.md) · [설계](./DESIGN.md) · [구현 계획](./IMPLEMENT.md)

- 상태: **아직 하지 않음**.

- [ ] **M-1 (Send to Agent 이어받기, RQ-4)**: `showcase/ax-demo/README.md`의 "Try it"대로 앱을 저장소 밖에 복사해 켜고 AI 에이전트를 연결한다. 에이전트에게 테이프를 기다리라고 말한다. 사람이 계정 화면에서 이름을 고친 뒤 메뉴를 누르고, 아무 일도 없으면 axtape 버튼의 "Send to Agent"를 누른다.
  - 통과: 에이전트가 스크린샷 없이 막힌 이동과 `useBlocker`를 원인으로 말하고, 고친 뒤 같은 탭에서 확인 창이 뜬다.
  - 이미 확인한 것(2026-12-24): 복사한 앱에서 `connect`가 만든 설정의 MCP 서버를 켜고 버튼을 누르면, 기다리던 쪽에 막힌 이동이 담긴 테이프가 온다. 남은 것은 실제 에이전트가 그것으로 고치는 일이다.
