# DESIGN — 초기 로딩과 브라우저 훅 (#171)

[라우터 문서](../router/README.md) · [요구사항](./REQUIREMENTS.md) · [구현](./IMPLEMENT.md) · [수동 검증](./MANUAL_TEST_CHECKLIST.md)

## 재검증과 페이지 이탈

- [x] DC-47 (M-25) `useRevalidator()`와 `createRouterHooks(router).useRevalidator()`는 같은 라우터의 훅 호출 상태를 공유한다.
  - `revalidate(): Promise<void>`는 인자 없이 `router.invalidate()`를 호출해 캐시를 비우고 shouldRevalidate의 거부를 무시한다. 가장 최근 호출만 상태를 결정한다. 실패하거나 라우터가 이동을 끝내 idle로 복귀하면 이전 loader가 취소 신호를 무시해도 loading을 해제한다. 반환 Promise는 원래 invalidate의 완료와 오류를 전달한다.
  - 일반 이동이나 직접 invalidate는 훅 호출로 집계하지 않는다. 이 구분으로 라우터 본체에 새 상태를 추가하지 않는다.
  - `useBeforeUnload(callback, { capture? })`는 mountCallback에서 같은 capture로 등록·해제하고 SSR에서는 window를 읽지 않는다. 경고 여부는 콜백이 정한다. 같은 콜백을 여러 곳에서 사용해도 각 마운트의 이벤트 리스너는 독립적으로 정리한다.

## 초기 로딩

- [x] DC-48 (M-26) [공통 설계](../router/DESIGN.md)의 DC-21에서 정한 첫 대기 지점에서 렌더를 멈추되 초기 매치 중 가장 깊은 HydrateFallback을 선택한다.
  - 대기 지점 위의 준비된 부모는 유지하고 상위 fallback만 있으면 그 소유 위치에서 교체한다. 데이터가 없는 컴포넌트는 건너뛴다. 루트 Layout은 한 번만 감싸고 오류 경계를 우선한다.
  - lazy 모듈이 도착하면 loader 완료 전에도 다시 선택한다. Vite HMR 목록에 등록하고 serverLoaders 분할에서 보존한다.
  - 기준 커밋의 `RouterProviderProps`에 없던 `fallbackElement`를 선택 prop으로 추가했다. 라우트 fallback이 없을 때만 적용하고 미지정 시 기존 빈 화면을 유지한다. 선택 결과는 Provider별로 해당 Outlet까지 전달하며 기본값의 타입은 MiddleStateWDom이다. fallback 내부의 Outlet은 자식을 그리지 않는다.
  - SPA의 `clientMiddleware`도 대기 지점이므로 자식 loader가 있더라도 부모 middleware가 끝나기 전에 본문을 새로 표시하지 않는다. 상위 대기 지점에서 하위 fallback을 표시할 때에도 상대 경로는 해당 fallback을 선언한 라우트 기준이다. 일반 이동과 재검증에서는 초기 표시를 반복하지 않는다.

## Phase 5 종합 리뷰 보완

lazy 모듈의 동기·비동기 validateSearch 결과와 오류를 적용한 뒤 부모를 그린다. loader가 없어도 clientMiddleware 대기 중에는 모듈의 HydrateFallback을 사용한다.
