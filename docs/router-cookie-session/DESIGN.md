# DESIGN — 쿠키와 세션 (#172)

[라우터 문서](../router/README.md) · [요구사항](./REQUIREMENTS.md) · [구현](./IMPLEMENT.md) · [수동 검증](./MANUAL_TEST_CHECKLIST.md)

## 쿠키 서명과 키 교체

- [x] DC-49 (M-27) `@lithent/router/server`에서 `createCookie`를 내보낸다.
  - JSON의 UTF-8 바이트를 base64url로 옮긴다. `secrets`를 지정하면 이름과 값을 함께 HMAC-SHA-256으로 인증해 다른 쿠키로의 복사를 막는다. 첫 키로 서명하고 나머지도 검증한다. 누락·변조·잘못된 입력은 null, 잘못된 설정은 예외다.
  - 직렬화 직전의 최종 속성에서 `SameSite=None`과 `__Secure-`는 `Secure`를 요구한다. `__Host-`는 `Secure`, `Path=/` 및 `Domain` 생략을 요구한다.
  - 서명은 내용을 숨기지 않는다. Web Crypto와 웹 표준 인코더만 사용한다.

## 세션 수명과 flash

- [x] DC-50 (M-27) `createCookieSessionStorage({ cookie })`는 `getSession`, `commitSession`, `destroySession`을 제공한다.
  - `cookie`에는 `createCookie` 결과 또는 이름과 속성 설정을 전달한다. 설정으로 만들면 기본 이름은 `__session`이고 `HttpOnly`가 기본이다. 잘못된 쿠키는 빈 세션으로 취급한다.
  - 요청별 세션은 `has`, `get`, `set`, `flash`, `unset`을 제공한다. 같은 키에 두 값이 있으면 `get`은 flash를 먼저 한 번 반환하고 다음 읽기에는 일반 값을 반환한다. 소비 결과를 다시 저장해야 다음 요청에 반영된다. `unset`은 두 값을 모두 제거한다.
  - `Set-Cookie`가 4096바이트를 넘으면 저장을 거부한다. 민감한 값은 넣지 않고 권한 판정에는 서명 검증이 필요하다.
  - 세션을 파기할 때 기존 범위에 `Max-Age=0`과 과거 `Expires`를 지정한 만료 쿠키를 보낸다.

## Phase 5 PR #192 후속 리뷰 보완

- 쿠키 직렬화 시 `expires`에 `null`, 문자열, 무효한 `Date`(NaN), 또는 `Date`를 흉내 낸 객체가 전달되면 `TypeError('Invalid cookie expiry')`를 던진다(`DC-49`, `packages/router/src/cookie.ts`).
