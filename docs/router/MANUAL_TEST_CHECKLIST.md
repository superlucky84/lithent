# MANUAL TEST CHECKLIST — 공식 라우터 (`@lithent/router`)

- 관련 문서: [README.md](./README.md) · [REQUIREMENTS.md](./REQUIREMENTS.md) → [DESIGN.md](./DESIGN.md) → [IMPLEMENT.md](./IMPLEMENT.md)
- 실행 스크립트: [manual-checks/](./manual-checks/README.md) — 템플릿을 사용자처럼 설치(tarball → `npm install`)하고 Chromium에서 확인한다. 발행 뒤 `M-8`도 `PUBLISHED=1`로 같은 스크립트를 쓴다.

## 수동 검증 색인 (`M-1` ~ `M-29`)

| 범위 | 버전 / 이슈 | 항목 요약 | 상세 문서 | 상태 |
|---|---|---|---|---|
| `M-1` ~ `M-9` | `0.1.0` | 이동 중 화면, 뒤로·앞으로·스크롤·링크, SSR·hydration, concurrent 코어, 개발 서버 HMR, `flatRoutes()`, 문서 사이트, 발행 뒤 `create-lithent`, render 오류 화면 + Phase 11 실행 기록 | [0.1-core/MANUAL_TEST_CHECKLIST.md](./history/0.1-core/MANUAL_TEST_CHECKLIST.md) | 통과 (`0.1.0`) |
| `M-10` ~ `M-13` | `0.2.0` (`#149`~`#155`) | 멀티 메모리 라우터 & `meta`/`links`, `serverLoaders`·`clientLoader`, TanStack 3종, `action`·`<Form>`·concurrent alias·`resetKeys` | [0.2-data-actions/MANUAL_TEST_CHECKLIST.md](./history/0.2-data-actions/MANUAL_TEST_CHECKLIST.md) | 통과 (`0.2.0`) |
| `M-14` ~ `M-19` | `0.3.0` (`#160`~`#163`, `<Scripts />`) | `useFetcher`, `+types`, `shouldRevalidate`·`useBlocker`, `middleware`·`context`, SSG·View Transitions·Hash History, `<Scripts />`·CSP `nonce` | [0.3-framework-features/MANUAL_TEST_CHECKLIST.md](./history/0.3-framework-features/MANUAL_TEST_CHECKLIST.md) | 통과 (`0.3.0`) |
| `M-20` ~ `M-24` | `0.4.0` (`#169`·`#170`, PR #192) | 리소스·문서 헤더, 타입 안전한 `href`, 서버/경로·폼 리뷰 회귀, PR #192 회귀 | [0.4-resources-href/MANUAL_TEST_CHECKLIST.md](./history/0.4-resources-href/MANUAL_TEST_CHECKLIST.md) | 통과 (`0.4.0`) |
| `M-25` ~ `M-26` | `0.4.0` (`#171`) | `useRevalidator`·`useBeforeUnload`, 중첩·lazy·middleware·`clientLoader.hydrate` `HydrateFallback` | [router-hydration-hooks/MANUAL_TEST_CHECKLIST.md](../router-hydration-hooks/MANUAL_TEST_CHECKLIST.md) | 통과 (`0.4.0`) |
| `M-27` | `0.4.0` (`#172`) | `createCookie` 서명·키 교체·보안 속성·만료일 검증, `createCookieSessionStorage`·`flash` | [router-cookie-session/MANUAL_TEST_CHECKLIST.md](../router-cookie-session/MANUAL_TEST_CHECKLIST.md) | 통과 (`0.4.0`) |
| `M-28` | `0.4.0` (`#172`) | `RouterDevtools` 패널, 캐시 TTL·무효화·미리보기·구독/타이머 정리·SSR/프로덕션 비표시 | [router-devtools/MANUAL_TEST_CHECKLIST.md](../router-devtools/MANUAL_TEST_CHECKLIST.md) | 통과 (`0.4.0`) |
| `M-29` | `0.4.0` 공통 | 두 코어 변이 검사, 설치 패키지 ESM/CJS·strict 타입, 브라우저 8조합, 번들 크기 | 아래 [#release-checks](#release-checks) | 통과 (`0.4.0` 배포 완료) |

<a id="release-checks"></a>

## #171·#172 공통 검증 (`0.4.0`)

| ID | 확인 | 통과 기준 | 시점 | 결과 |
|---|---|---|---|---|
| M-29 | 설치와 크기 | RQ-42·DC-52에 따라 두 코어에서 기능별 변이 검사를 통과하고, 설치한 패키지에서 ESM·CommonJS 실행과 strict Node16·NodeNext 타입을 확인한다. 미사용·DEV 조건의 추가 비용은 0B, 일반 앱은 Brotli 9,500B 이내다 | 병합 전 | 통과(2026-12-13). Phase 3 전체 변이, Phase 4 설치 검증, Phase 5 종합 리뷰 보완 및 PR #192 후속 리뷰 검증 완료(아래 상세 참조). PR #192 병합(`b2673c8`) 후 `@lithent/router@0.4.0` 발행 완료(Validate `49077490189`) |

2026-12-12에 Node 24.22.1과 pnpm 12.15.0으로 임시 사본을 검증했다. 개별 모듈을 두 형식으로 실행하고 두 strict 타입 검사를 통과했다.

| 함께 빌드한 시점 | 기본·concurrent 각각 | 일반 앱 Brotli |
|---|---|---|
| `4b9b1def` | 27파일 281건 | 9,237B |
| 훅과 서명 쿠키 | 29파일 287건 | 9,234B |
| 초기 로딩과 세션 | 31파일 303건 | 9,412B |
| 초기 로딩 리뷰 보완 | 집중 7파일 68건 | 9,473B |
| 개발 패널 | 32파일 311건 | 9,450B |

2026-12-13에 같은 도구 버전으로 Devtools 리뷰 보완 후 두 코어에서 `pnpm test:router`가 각각 32파일 314건 통과했다. Phase 3에서 라우터 교체 도중의 클릭 테스트를 추가한 뒤 각각 315건 통과했다. 빌드한 패키지에서 패널 미사용과 DEV 조건의 정적·동적 import를 대조했다. 세 번들 모두 압축 전 25,250B, Brotli 9,450B로 바이트 단위까지 일치했다.

각 코어의 임시 사본에서 `node scripts/check-mutations.mjs`를 실행했다. 변이 전 28개 대상 테스트 파일이 통과했고 기존 48건과 신규 10건을 모두 검출했다. 신규 항목은 훅·초기 로딩 4건, 쿠키·세션 2건, 개발 패널 4건이다.

- [x] [M-25·26](../router-hydration-hooks/MANUAL_TEST_CHECKLIST.md), [M-27](../router-cookie-session/MANUAL_TEST_CHECKLIST.md), [M-28](../router-devtools/MANUAL_TEST_CHECKLIST.md)의 후속 검증과 각 기능의 Phase 3 변이 결과를 확인한다.
- [x] 세 기능을 포함한 `verify:release` 소비자 검사를 실행한다. 설치한 패키지에서 진입점별 실행과 타입을 확인한다.
- [x] 브라우저·번들 크기를 재확인하고 README, 변경 기록과 수동 검증 결과를 동기화한다.

### Phase 4 설치 검증 (2026-12-13)

- `4b9b1def`에 미커밋 변경을 적용한 임시 사본에서 Node 24.22.1과 pnpm 12.15.0으로 `pnpm build:sequence`, `pnpm size`, `pnpm verify:release`를 통과했다. 로컬 압축 파일 9개를 별도 소비자에 설치했다. manifest는 `dirty: true`이며 발행하지 않았다.
- 라우터 런타임 진입점 7개의 ESM·CommonJS export와 실행을 확인했다. Node16·NodeNext 각각에서 두 형식의 선언을 `strict: true`, `skipLibCheck: false`로 검사했다. 기본 README 예제와 가상 모듈 외에 초기 표시, 훅, 패널, 쿠키, 세션 예제 5개도 별도로 타입 검사했다.
- 설치한 패키지를 Chromium에서 기본·concurrent, 일반·isolated, 개발·프로덕션의 8개 조합으로 검사했다. 초기 화면 전환, 재검증, 이탈 이벤트 정리, 패널 표시 조건 및 서버 모듈 분리를 확인했다. 패널의 큰 응답과 라우터 교체 시점 두 가지도 양쪽 코어에서 재검증했다.
- 일반 앱은 Brotli 9,450/9,500B다. 설치한 패키지의 프로덕션 빌드에서 DEV 조건의 정적·동적 패널 import가 모두 미사용 빌드와 일치했다. 검사 스크립트의 ESLint와 변경한 README·변경 기록·스크립트의 Prettier 검사도 통과했다.

### Phase 5 종합 리뷰 보완 (2026-12-13)

- 수정 전 집중 검사에서 7건이 실패했다. 검색 검증 동기·비동기, loader 없는 lazy middleware, SSR 오류 보존, 자식·부모 경계에서의 선택적 무효화, blocker 검색 조건·해시 표시를 확인했다.
- 두 코어에서 새 변이 3건과 기존 hydration 검사 1건을 먼저 검출했다. 이후 커밋 `b9781928`의 독립 사본 두 곳에서 기본·concurrent 코어별로 `node scripts/check-mutations.mjs`를 실행했다. 각 코어에서 변이 적용 전 대상 28파일 295건이 통과했고 전체 61개 변이를 모두 검출했다.
- 122회 실행 로그를 대조했다. 양쪽의 `resource-stream` 변이에서 일부 테스트가 시간 초과됐으며, 응답이 원래 Response와 일치하지 않는다는 단언도 실패했다. 검사 후 두 사본의 작업 트리가 깨끗함을 확인했다.
- 임시 사본에서 라우터 빌드와 타입 검사, 변경 소스 ESLint와 Prettier, 크기 검사 및 설치 패키지 9개의 배포 검증을 통과했다. 일반 앱은 Brotli 9,456/9,500B다. DEV 조건의 정적·동적 패널 import 비용은 0B다.
- 새로 설치한 패키지를 두 코어에서 jsdom으로 재검증했다. 자식 대기 중 부모 검색 조건 표시, middleware 대기 중 라우트 fallback 선택, 부모 hydration과 Devtools 무효화 후 자식 오류 유지를 확인했다.
- 전체 라우터 테스트는 기본·concurrent 코어 각각 32파일 321건을 통과했다.

### PR #192 후속 리뷰 검증 (2026-12-13)

- `b9781928` 이후 로컬 변경을 검사했다. 수정 전 실패한 4건을 포함해 기본·concurrent 코어에서 각각 32파일 327건이 통과했다. 변경 소스의 타입 검사, ESLint와 Prettier도 통과했다.
- 변이 62건의 치환 대상을 확인했다. 이번 변경에서 추가한 `error-source`와 수정한 `hydration-no-loader`를 두 코어에서 각각 검출했다. 나머지 60건은 이번에 다시 실행하지 않았다.
- 일반 앱은 Brotli 9,489/9,500B다. 로컬 패키지 9개의 설치 검증에서 DEV 조건의 정적·동적 import는 모두 추가 비용 0B였다. 설치한 ESM과 CommonJS에서 SSR 오류 출처 전달, 부모 복구, 해시 이동 후 자식 오류 유지, 쿠키 만료일 검증도 확인했다.
