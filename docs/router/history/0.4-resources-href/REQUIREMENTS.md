# REQUIREMENTS — 0.4.0 리소스 라우트·문서 헤더·타입 안전한 href (#169·#170)

[라우터 문서](../../README.md) · [설계](./DESIGN.md) · [구현](./IMPLEMENT.md) · [수동 검증](./MANUAL_TEST_CHECKLIST.md)

- 마일스톤: `@lithent/router` 0.4.0 (PR [#192](https://github.com/superlucky84/lithent/pull/192), 커밋 `b2673c8`, 2026-12-13 발행 완료)
- 같은 0.4.0 릴리스의 `#171·#172` 기능별 문서는 [초기 로딩과 브라우저 훅](../../../router-hydration-hooks/REQUIREMENTS.md), [쿠키와 세션](../../../router-cookie-session/REQUIREMENTS.md), [Router Devtools](../../../router-devtools/REQUIREMENTS.md)에 있다.
- 공통 제약은 [docs/router/REQUIREMENTS.md](../../REQUIREMENTS.md)에서 확인한다.

## 요구사항 (RQ-34 ~ RQ-37)

| ID | 요구사항 | 설계와 검증 |
|---|---|---|
| RQ-34 | #169 리소스 라우트와 문서 헤더. UI 없는 모듈의 GET/HEAD loader, 변경 요청 action 및 명시적으로 반환한 Response를 스트림 그대로 전달한다. 라우트 headers()로 문서 응답을 구성하고 기존 middleware·redirect·데이터 요청 계약을 유지한다. Link/Form의 reloadDocument, 서버 전용 분할, Route.HeadersArgs 포함 | DC-42, M-20 |
| RQ-35 | #170 타입 안전한 href(). routes.ts·flatRoutes()의 전체 경로와 필수·선택·splat 매개변수를 +types로 검사하고 URI를 인코딩한다. 타입 생성 없는 앱과 기존 문자열 API를 유지한다. 두 이슈 모두 코어 변경·의존성 추가·데이터 이전 없이 구현하며 서버 로직과 미사용 href는 클라이언트 0B, ROUTER_TYPICAL ≤ 9,500B | DC-43, M-21 |
| RQ-36 | #169·170 리뷰 보완. 서버 전용 재수출 차단(C-1), 부모 오류·POST 응답 우선순위(C-2·3), 오류 시 쿠키·캐시 분리와 수정 가능한 middleware 헤더(C-4~6), 경로 왕복·초기 오류 헤더·네이티브 폼 메서드(W-1~3)를 보장한다 | DC-44, DC-45, M-22, M-23 |
| RQ-37 | PR #192 후속. 오류 경계 재실행 중 부모 redirect에도 action 쿠키를 보존하고, middleware redirect와 SSG가 버리는 스트림을 취소한다. 서버 전용 분할은 이름이 있는 namespace 재수출을 구별한다 | DC-46, M-24 |
