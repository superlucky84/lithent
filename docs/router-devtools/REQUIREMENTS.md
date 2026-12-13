# REQUIREMENTS — Router Devtools (#172)

[라우터 문서](../router/README.md) · [설계](./DESIGN.md) · [구현](./IMPLEMENT.md) · [수동 검증](./MANUAL_TEST_CHECKLIST.md)

[#172](https://github.com/superlucky84/lithent/issues/172) · [공통 제약 RQ-42](../router/REQUIREMENTS.md)

개발 중인 브라우저에서 로컬 라우터만 관찰한다. 원격 디버깅과 앱 데이터 전송은 범위에서 제외한다.

| ID | 요구사항 | 설계와 검증 |
|---|---|---|
| RQ-41 | 개발용 선택 패널에서 매치·데이터·검색·캐시 잔여 시간·fetcher·내비게이션·blocker를 보고 라우트별 캐시를 무효화한다. isolated를 지원한다. 닫거나 제거하면 구독·타이머를 정리하고 SSR과 프로덕션에서는 패널을 표시하지 않는다 | DC-51, M-28 |
