# REQUIREMENTS — 초기 로딩과 브라우저 훅 (#171)

[라우터 문서](../router/README.md) · [설계](./DESIGN.md) · [구현](./IMPLEMENT.md) · [수동 검증](./MANUAL_TEST_CHECKLIST.md)

[#171](https://github.com/superlucky84/lithent/issues/171) · [공통 제약 RQ-42](../router/REQUIREMENTS.md)

기존 앱은 설정을 바꾸지 않아도 된다. 재검증과 일반 이동을 구분하고, 초기 로딩 중 준비된 부모 화면을 유지한다.

| ID | 요구사항 | 설계와 검증 |
|---|---|---|
| RQ-38 | 설정 시 한 번 호출하는 useRevalidator와 바인딩 버전, SSR에서 안전한 useBeforeUnload를 제공한다. 기존 invalidate 동작과 두 코어를 유지한다 | DC-47, M-25 |
| RQ-39 | 초기 SPA·clientLoader.hydrate 대기 중 가장 깊은 매치의 HydrateFallback을 루트 Layout 안에 그린다. lazy·HMR·서버 분할을 지원한다 | DC-48, M-26 |
