# DESIGN — `@lithent/router` 0.4.0 후속: 메모리 세션, 템플릿 상향, 문서·스킬 동기화

- 관련 문서: [라우터 문서 허브](../router/README.md) · [요구사항](./REQUIREMENTS.md) · [구현](./IMPLEMENT.md) · [수동 검증](./MANUAL_TEST_CHECKLIST.md)
- 표기: `[x]`는 확정된 결정, `[ ]`와 `TBD`는 사용자 확인 대기 중인 설계 제안이다.

## 1. 결정 체크리스트 (Confirmed Decisions)

- [x] **DC-1 (확정 — 사용자, 2026-12-13, `RQ-1`·`M-1`) `createMemorySessionStorage` API, 격리, TTL 및 메모리 상한 정책**
  - **확정안**:
    - 시그니처: `createMemorySessionStorage(options?: { cookie?: Cookie | (CookieOptions & { name?: string }); maxEntries?: number }): SessionStorage` (`@lithent/router/server`에서 내보냄; 기존 `CookieSessionStorage`는 `SessionStorage`의 별칭으로 호환 유지).
    - `cookie`를 생략하면 기본 `{ name: '__session', httpOnly: true }`로 쿠키를 생성한다. 쿠키 값은 **세션 ID 문자열**만 저장하므로 4096B 세션 본문 제한을 받지 않으며(쿠키 직렬화 자체는 `createCookie` 규칙과 보안 접두사 검사를 그대로 따름), 서명 키(`secrets`)를 지정하면 위조된 ID 파싱을 원천 차단한다.
    - `Session` 인터페이스에 `readonly id: string`을 추가한다(`createCookieSessionStorage` 세션은 `''`, `createMemorySessionStorage`의 신규 미커밋 세션은 `''`, 커밋된 세션은 발급된 ID).
    - ID 생성: `crypto.randomUUID()` 우선, 미지원 환경 대비 `crypto.getRandomValues(new Uint8Array(16))` base64url 폴백.
    - **세션 고정(fixation) 방지**: `getSession(header)`에서 저장소에 없거나 만료된 ID가 들어오면 해당 ID를 이어 쓰지 않고 `id: ''`인 새 빈 세션을 반환한다(`commitSession` 시점에 새 랜덤 ID 발급).
    - **요청별 스냅샷 격리**: 메모리 저장소는 `{ values, flashes, expiresAt }`의 깊은 복사본(JSON 직렬화 가능 스냅샷; 기존 쿠키 세션과 동일한 JSON 데이터 계약)을 읽고 써서, `commitSession`을 호출하지 않은 요청 중 변경이 메모리 저장소에 즉시 누출되지 않게 한다.
    - **TTL 만료 및 RFC 6265 헤더 정렬 (2026-12-13 리뷰 보완 반영)**: `commitSession(session, options?)`의 `options.maxAge` / `options.expires` 또는 쿠키 기본 옵션(옵션 객체뿐 아니라 미리 생성한 `Cookie` 인스턴스의 기본값 포함 — 패키지 내부 `WeakMap`으로 전파, `/server` 비노출)으로 만료 시각(`expiresAt`)을 계산한다(`maxAge <= 0` 또는 과거 `expires`이면 즉시 만료 취급). `commitSession`에 `expires`만 명시 전달하면 기본 `maxAge`를 `Set-Cookie`에서 제거해 RFC 6265 `Max-Age` 우선순위 충돌을 막고(역방향도 동일), `{ maxAge: undefined }`·`{ expires: undefined }`로 명시 해제하면 세션 쿠키와 무만료 메모리 TTL이 일치한다. `getSession` 읽기 시 만료된 엔트리를 삭제하고 빈 세션을 돌려주며, 유효 히트 시 LRU 순서를 갱신한다. `destroySession(session, options?)`는 메모리에서 즉시 삭제하고 `maxAge: 0, expires: new Date(0)` 만료 쿠키를 반환한다.
    - **메모리 상한(`maxEntries`) 및 직렬화 원자성**: 기본 `1000` (양의 정수 또는 `Infinity`; 잘못된 값은 `RangeError`). `commitSession`은 페이로드 깊은 복사(`clonePayload`)와 `cookie.serialize`를 메모리 변경 전에 먼저 완료해 직렬화 오류(예: `BigInt`, 순환 참조, 쿠키 접두사 위반) 시 저장소가 오염되지 않게 한다. 쓰기 전 만료된 엔트리를 먼저 정리(`sweep`)하고, 여전히 상한에 도달하면 가장 오래된 엔트리(Map 읽기/갱신 순 LRU)를 제거한다.
    - **단일 프로세스 제약**: 서버 메모리 저장소는 단일 프로세스·개발·테스트·소규모 단일 인스턴스 전용이며 프로세스 재시작 시 초기화됨을 README·가이드에 명시한다.
  - **버린 대안**: `maxEntries` 무제한 기본값(장기 실행 서버에서 OOM 위험), `Session.id` 생략(React Router 7 API 및 디버깅/테스트 확인 불편).

- [x] **DC-2 (확정 — 사용자, 2026-12-13, `RQ-2`·`M-2`) `createLithent` 템플릿(`basic`, `express`) `^0.4.0` 상향 범위**
  - **확정안**: `createLithent/basic/package.json`과 `createLithent/express/package.json`의 `@lithent/router`를 `^0.3.0` → `^0.4.0`으로 상향하고, 템플릿 앱 코드는 기존 단순성과 E2E 안정성을 유지한다. 미발행 API(`createMemorySessionStorage`)는 템플릿에 넣지 않는다(`DC-17`).
  - **버린 대안**: `basic`/`express` 템플릿 코드에 `HydrateFallback` 또는 `RouterDevtools`까지 직접 포함(템플릿 복잡도·스캐폴드 테스트 변경 범위 확대).

- [x] **DC-3 (확정 — 사용자, 2026-12-13, `RQ-3`·`M-3`) `lithentDocs` 라우터 가이드 3종 및 에이전트 스킬 동기화 배치**
  - **확정안**: 기존 3개 가이드 페이지 구조와 EN/KO 쌍을 유지하며 각 주제에 맞게 `0.4.0` + 메모리 세션 내용을 배치한다:
    1. `lithentDocs/src/pages/Router.tsx` (EN/KO): `HydrateFallback` & `fallbackElement`, `useRevalidator()`, `useBeforeUnload()`, `<RouterDevtools />` (`@lithent/router/devtools`) 섹션 추가.
    2. `lithentDocs/src/pages/RouterFiles.tsx` (EN/KO): `+register.d.ts` 기반 타입 안전 `href()` 섹션 추가.
    3. `lithentDocs/src/pages/RouterSsr.tsx` (EN/KO): 리소스 라우트(`reloadDocument`, 문서 요청에서 `Response.json()` 대신 `data()` 사용), 문서 `headers()`, 쿠키·세션 헬퍼(`createCookie`, `createCookieSessionStorage`, `createMemorySessionStorage`) 섹션 추가.
    4. `skills/lithent/reference/router.md` 및 `packages/router/README.md`: 위 전체 API와 규칙·제약 동기화.
  - **버린 대안**: `0.4.0` 전용 신규 가이드 페이지 4번째 추가(사이드바·라우팅 구조 확대, 기존 3페이지 체계 분산).

- [x] **DC-4 (확정 — 사용자, 2026-12-13 개정, `RQ-4`·`M-4`) 패키지 버전 및 `@lithent/router` `0.5.0` 릴리스 준비**
  - **확정안 (2026-12-13 개정)**: 초기에는 버전 상향을 분리했으나, 리뷰 보완 후 사용자 요청에 따라 이 브랜치에 **`@lithent/router` `0.4.0 → 0.5.0` 릴리스 준비**(`packages/router/package.json`, `CHANGELOG.md`, `RELEASING.md`, `verify:release`, `plan-release`, `verify-plan-consumers`)까지 포함한다. `createLithent/{basic,express}`는 아직 `0.5.0`이 npm에 발행되지 않았으므로 `^0.4.0`을 유지하고(`DC-17`), 실제 npm 발행은 PR 병합 후 `main` 수동 Validate 실행에서 수행한다.
  - **버린 대안**: 버전 상향을 별도 후속 PR로 분리(초기안), 발행 전 템플릿을 `^0.5.0`으로 선반영(`DC-17` 위반).

## 2. 아키텍처 및 상세 설계 (`createMemorySessionStorage`)

### 2.1 모듈 배치 (`packages/router/src/cookie.ts` · `session.ts` · `server.tsx`)

- `packages/router/src/cookie.ts`는 `createCookie`로 만든 `Cookie` 인스턴스의 기본 `maxAge`/`expires`를 패키지 내부 `WeakMap`(`getCookieDefaults`)에 기록한다(`/server` 공개 API에는 노출하지 않음).
- `createSession(payload, id = '')` 내부 헬퍼를 `createCookieSessionStorage`와 `createMemorySessionStorage`가 공유한다.
  - `Session`은 기존 메서드(`has`, `get`, `set`, `flash`, `unset`, `data`)에 `readonly id: string`을 제공한다.
  - `createCookieSessionStorage`는 기존 동작을 100% 유지한다(`id: ''`, 4096B `Set-Cookie` 상한 유지).
- `packages/router/src/server.tsx`에서 `createMemorySessionStorage`와 타입 `SessionStorage`, `MemorySessionStorageOptions`를 내보낸다(`CookieSessionStorage`는 기존 타입 호환 유지).
- `packages/router/src/index.ts`(브라우저 진입점)에는 어떤 세션 코드도 노출하지 않아 `ROUTER_TYPICAL` 증가분은 **0B**다.

### 2.2 데이터 흐름 및 보안 경계

```text
getSession(cookieHeader)
  └─ cookie.parse(cookieHeader) → rawId (string 검증)
       ├─ 저장소에 있고 만료 전 → LRU 갱신(delete→set) → deep-clone(values, flashes) → createSession(clone, rawId)
       └─ 없거나/비문자열/만료됨 → (만료 시 delete) → createSession(empty, '')

commitSession(session, options?)
  ├─ effectiveMaxAge / effectiveExpires 및 serializeOptions 계산 (명시 override 시 상대 기본값 제거)
  ├─ 즉시 만료(maxAge <= 0 또는 과거 expires) → cookie.serialize(id, serializeOptions) 선검증 → store.delete(id)
  └─ 유효 → clonePayload(values, flashes) → id = (session.id && store.has(session.id)) ? session.id : generateId()
       ├─ cookie.serialize(id, serializeOptions) 선실행 (직렬화 실패 시 store 무변경)
       ├─ sweep(now) → maxEntries 초과 시 가장 오래된 엔트리 eviction (LRU)
       └─ store.set(id, { values: clone, flashes: clone, expiresAt }) 후 Set-Cookie 반환

destroySession(session, options?)
  ├─ session.id가 있으면 store.delete(session.id)
  └─ cookie.serialize(null, { ...options, maxAge: 0, expires: new Date(0) }) 반환
```

- **JSON 스냅샷 복사 및 원자성**: `clonePayload`가 `JSON.parse(JSON.stringify(...))`로 `values`·`flashes`를 복제하고 `cookie.serialize`까지 먼저 끝낸 뒤에만 `store`를 수정해, 직렬화 불가능한 값(`BigInt` 등)이나 쿠키 정책 오류가 나더라도 기존 메모리 엔트리가 손상되지 않는다. `__proto__`/`constructor` 키는 기존 `Object.entries` + `Map` 기반으로 안전하게 다룬다.
- **쿠키 기본 옵션의 `maxAge`/`expires` 추적**: `createMemorySessionStorage({ cookie })`에 옵션 객체(`CookieOptions & { name?: string }`)뿐 아니라 미리 생성한 `Cookie` 인스턴스가 전달되어도 `getCookieDefaults(cookie)`를 통해 기본 `maxAge`/`expires`를 이어받아 서버 메모리 TTL과 `Set-Cookie` 헤더가 어긋나지 않게 한다.

## 3. 결정 → 검증 매핑

| 결정 | 검증 |
|---|---|
| `DC-1` | `packages/router/src/tests/session.test.ts` (두 코어: 왕복·`flash` 일회 소비·스냅샷 격리·세션 고정 방지·TTL 만료·사전 생성 `Cookie` 기본 TTL 전파·RFC 6265 `Max-Age`/`Expires` 오버라이드 정렬·만료 우선 sweep·read/write LRU eviction·`destroySession`·실제 서명 쿠키 키 교체·직렬화 오류 원자성·`getRandomValues` 폴백·대용량 페이로드 > 4KB), 변이 검사(`check-mutations.mjs` `session.ts` 9건 두 코어), `verify:release` ESM/CJS·브라우저 런타임 미노출·Node16/NodeNext strict 타입 (`M-1`, `M-4`) |
| `DC-2` | `pnpm check:scaffold` (두 코어), 템플릿 `type-check`·`build` (`M-2`) |
| `DC-3` | `pnpm build:docs`, `pnpm build:skills`, EN/KO 쌍·코드 예제 일치 확인 (`M-3`) |
| `DC-4` | `pnpm size` (`ROUTER_TYPICAL` ≤ 9,500B, 코어 diff 0줄), `pnpm verify:release --output-dir artifacts/release`, `plan-release.mjs --allow-dirty` (`@lithent/router 0.5.0` 단독 후보), `verify-plan-consumers.mjs --allow-dirty`, CI 스크립트 테스트 54/54 (`M-4`) |
