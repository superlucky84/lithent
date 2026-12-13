# MANUAL TEST CHECKLIST — 초기 로딩과 브라우저 훅 (#171)

[라우터 문서](../router/README.md) · [요구사항](./REQUIREMENTS.md) · [설계](./DESIGN.md) · [구현](./IMPLEMENT.md)

| ID | 확인 | 통과 기준 | 시점 | 결과 |
|---|---|---|---|---|
| M-25 | 훅 | 일반·isolated에서 지연 재검증을 겹쳐 호출한다. 같은 라우터만 loading → idle로 갱신되고 거부 규칙에도 최신 데이터가 보인다. 동일 콜백을 쓰는 한쪽을 제거해도 다른 쪽은 이탈을 감지한다. 이동 완료 후 취소된 재검증의 표시가 사라진다 | 병합 전 | 통과(2026-12-12). 두 코어에서 중복 호출 양방향·실패 회복·이동 취소와 공유 콜백의 독립 해제를 확인했다. Chromium에서 isolated·늦은 갱신과 합성 beforeunload의 취소·해제도 확인했다. 브라우저 자체 경고창은 판정하지 않는다 |
| M-26 | 초기 표시 | 부모·자식 loader를 지연하고 SPA, SSR hydrate, lazy, HMR을 확인한다. 가장 깊은 fallback과 루트 Layout이 한 번씩 보이고 완료 뒤 본문이 나온다. 라우트 지정이 없을 때만 provider 기본값이 보인다. fallback의 Outlet과 lazy middleware 대기 중에는 자식 loader 유무에 관계없이 본문을 노출하지 않는다. 자식 fallback의 상대 링크는 자식 경로에서 시작한다. 재검증 중에는 기존 화면을 유지한다 | 병합 전 | 통과(2026-12-12). 두 코어 Chromium에서 provider → lazy → 본문 전환, hydrationData와 clientLoader.hydrate의 중첩 선택, 부모 유지 확인. 오류 우선순위·Outlet 차단·middleware 대기·HMR 갱신과 serverLoaders 분할은 자동 테스트로 확인했다 |

두 코어의 전체 테스트 수와 설치 결과는 [공통 검증 M-29](../router/MANUAL_TEST_CHECKLIST.md#release-checks)에서 확인한다.

## Phase 5 종합 리뷰 보완

lazy 모듈의 동기·비동기 validateSearch 결과와 오류를 적용한 뒤 부모를 그린다. loader가 없어도 clientMiddleware 대기 중에는 모듈의 HydrateFallback을 사용한다.
