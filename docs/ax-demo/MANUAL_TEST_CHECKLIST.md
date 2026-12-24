# MANUAL_TEST_CHECKLIST — `ax-demo`

[요구사항](./REQUIREMENTS.md) · [설계](./DESIGN.md) · [구현 계획](./IMPLEMENT.md)

- 상태: **아직 하지 않음**.

- [ ] **M-1 (Send to Agent 이어받기, RQ-4)**: 데모 앱을 개발 서버로 띄우고 AI 에이전트에 axtape MCP를 연결한다. 사람이 계정 화면에서 이름을 고친 뒤 메뉴를 누르고, 아무 일도 없으면 axtape 버튼의 "Send to Agent"를 누른다.
  - 통과: 에이전트가 스크린샷 없이 막힌 이동과 `useBlocker`를 원인으로 말하고, 고친 뒤 같은 탭에서 확인 창이 뜬다.
