# REQUIREMENTS — 쿠키와 세션 (#172)

[라우터 문서](../router/README.md) · [설계](./DESIGN.md) · [구현](./IMPLEMENT.md) · [수동 검증](./MANUAL_TEST_CHECKLIST.md)

[#172](https://github.com/superlucky84/lithent/issues/172) · [공통 제약 RQ-42](../router/REQUIREMENTS.md)

서버 진입점에서 웹 표준 API를 사용한다. 메모리 세션은 후속 작업([router-0.4-followup](../router-0.4-followup/REQUIREMENTS.md))으로 구현했다. 세션 암호화와 영구 서버 저장소는 범위에서 제외한다.

| ID | 요구사항 | 설계와 검증 |
|---|---|---|
| RQ-40 | 서버에서 Web Crypto 기반 선택적 서명·키 교체를 지원하는 쿠키와 일회성 flash를 지원하는 쿠키 세션을 제공한다. 보안 접두사·SameSite 속성의 잘못된 조합을 거부한다 | DC-49, DC-50, M-27 |
