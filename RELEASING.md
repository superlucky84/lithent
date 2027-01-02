# 릴리스 절차

## Lithent 2.0.0 공동 릴리스 (`lithent` 2.0.0 / `@lithent/router` 0.12.0 / `@lithent/lithent-vite` 0.8.0 / `create-lithent` 0.7.0 / `lithent-concurrent` 0.3.4 / `@lithent/lithent-mdx` 0.3.1 + `@lithent/fp` 0.1.0 등록)

Lithent 2.0 로드맵([#216](https://github.com/superlucky84/lithent/issues/216), [#226](https://github.com/superlucky84/lithent/issues/226), [docs/v2](./docs/v2/REQUIREMENTS.md))의 Pillar A–D 전체 구현(PR `#221`·`#228`·`#229`·`#230`·`#231`)을 배포한다. 변경 내용은 [CHANGELOG](./CHANGELOG.md#2027-01-02)에 있다.

| 패키지                  | 이전 → 배포 버전                     | 비고                                                                                                                                                                                                                                                |
| ----------------------- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lithent`               | 1.31.2 → **2.0.0**                   | `lithent/agent/shared`, `lithent/element/scoped`, `lithent/live/runtime/fp`, `defineElement` `agent` 옵션, 2.0 통합 스킬·애드온 (코어 `src/` 0B 무변경, 4,894 / 4,900B)                                                                             |
| `@lithent/router`       | 0.11.0 → **0.12.0**                  | `./fp`, `requestPipeline`, Design System Manifest·Layer 2 역조회, `./axtape` `layoutAudit` 역매핑, `*.scoped.css` 분할, `peerDependencies.lithent: "^1.30.0 \|\| ^2.0.0"`                                                                           |
| `@lithent/lithent-vite` | 0.7.0 → **0.8.0**                    | `*.scoped.css` 자동 스코핑(Light DOM 0B / Shadow DOM `adoptedStyleSheets`), Design System Manifest·`lithent_get_design_system`, `ax-dx` CSS 가드레일, 개발 전용 역매핑, `SERVER_VERSION = 0.8.0`, `peerDependencies.lithent: "^1.25.0 \|\| ^2.0.0"` |
| `create-lithent`        | 0.6.0 → **0.7.0**                    | `--template legacy-bridge` 추가 및 2.0 Pipeline + 3-Layer CSS 템플릿 갱신                                                                                                                                                                           |
| `lithent-concurrent`    | 0.3.3 → **0.3.4**                    | `peerDependencies.lithent: "^1.25.0 \|\| ^2.0.0"` 호환 패치 (코어 0B 무변경)                                                                                                                                                                        |
| `@lithent/lithent-mdx`  | 0.3.0 → **0.3.1**                    | `peerDependencies.lithent: "^1.21.3 \|\| ^2.0.0"` 호환 패치 (런타임 0B 무변경)                                                                                                                                                                      |
| `@lithent/fp`           | 신규 (`0.1.0`, `bootstrap-baseline`) | `.github/release-policy.json`에 `baseline: "0.1.0"` 등록 및 `verify-release.mjs` 10개 패키지 검증 포함 (`peerDependencies.lithent: "^1.30.0 \|\| ^2.0.0"`). 아래 **새 패키지 첫 발행** 절차로 0.1.0 발행                                            |

- **순서**: `lithent@2.0.0`이 먼저 발행되고, 이를 peer로 갖는 나머지 후보들이 의존 순서대로 자동 발행된다(`scripts/release-plan.mjs`).
- **`@lithent/fp` 첫 발행 절차 (아래 "새 패키지의 첫 발행" 준수)**:
  1. 이 PR 병합 후 관리자가 npm에 자리 표시 `0.0.0`을 한 번 수동 발행한다:
     ```sh
     node scripts/npm-placeholder.mjs @lithent/fp /tmp/fp-placeholder
     cd /tmp/fp-placeholder
     npm publish --access public
     npm deprecate @lithent/fp@0.0.0 "Placeholder. Install 0.1.0 or later."
     ```
  2. npmjs.com의 `@lithent/fp` Settings → Trusted publishing에 `superlucky84` / `lithent` / `ci.yml` / environment `npm` (직접 publish 허용)을 설정한다.
  3. 후속 PR에서 `.github/release-policy.json`의 `@lithent/fp` `baseline`을 `"0.1.0"` → `"0.0.0"`으로 내린 뒤 `main`에서 `Validate`를 수동 실행해 `@lithent/fp@0.1.0`을 발행한다(6개 기존 패키지 발행과 함께 진행해도 된다).
- **템플릿 상향**: 2.0 템플릿(`express`/`basic`/`widget`/`legacy-bridge`/`agent-app`)과 `showcase/ax-demo/app`이 `lithent@2.0.0`(`lithent/agent/shared`, `lithent/element/scoped`) 및 `@lithent/lithent-vite@0.8.0`(`*.scoped.css`)에 직접 의존하므로 이 PR에서 의존성 범위를 함께 상향(`lithent ^2.0.0`, `@lithent/router ^0.12.0`, `@lithent/lithent-vite ^0.8.0`, `@lithent/lithent-mdx ^0.3.1`, `@lithent/fp ^0.1.0`)해 워크스페이스 링크를 유지한다. 모든 패키지 npm 발행 확인 직후 `scripts/check-templates-fresh.mjs`로 새 설치 빌드를 검증한다([MANUAL_TEST_CHECKLIST.md](./docs/v2/MANUAL_TEST_CHECKLIST.md) `M-7`).

**발행 기록 (2027-01-02)**: PR [#232](https://github.com/superlucky84/lithent/pull/232)(merge commit `2ed9277`, Deploy docs [53241333634](https://github.com/superlucky84/lithent/actions/runs/53241333634)) 병합 뒤 관리자가 `@lithent/fp@0.0.0` 자리 표시 발행과 npm Trusted Publisher 설정을 완료했고, 이어서 baseline을 `0.0.0`으로 내린 PR [#233](https://github.com/superlucky84/lithent/pull/233)(merge commit `24413bc`)의 push Validate run [53303040035](https://github.com/superlucky84/lithent/actions/runs/53303040035) 통과 뒤 `main`에서 수동 실행한 Validate run [53303068690](https://github.com/superlucky84/lithent/actions/runs/53303068690)으로 7개 패키지를 발행했다. 1차 시도에서 기존 6개 패키지(`lithent` 2.0.0, `lithent-concurrent` 0.3.4, `create-lithent` 0.7.0, `@lithent/lithent-mdx` 0.3.1, `@lithent/lithent-vite` 0.8.0, `@lithent/router` 0.12.0)가 발행·태그 기록되고 Deploy docs [53308987591](https://github.com/superlucky84/lithent/actions/runs/53308987591)이 통과했으며, `@lithent/fp@0.1.0`의 일시 `ENEEDAUTH` 뒤 같은 run의 실패 job 재실행(attempt 2)으로 `@lithent/fp@0.1.0` 발행·태그 기록과 Deploy docs [53312358827](https://github.com/superlucky84/lithent/actions/runs/53312358827)까지 완료했다.

- **발행 확인**: npm `latest`는 `lithent` 2.0.0, `lithent-concurrent` 0.3.4, `create-lithent` 0.7.0, `@lithent/lithent-mdx` 0.3.1, `@lithent/lithent-vite` 0.8.0, `@lithent/router` 0.12.0, `@lithent/fp` 0.1.0이며 7개 모두 SLSA v1 provenance(`https://slsa.dev/provenance/v1`)가 있다. 7개 Git 태그(`lithent@2.0.0`, `lithent-concurrent@0.3.4`, `create-lithent@0.7.0`, `@lithent/lithent-mdx@0.3.1`, `@lithent/lithent-vite@0.8.0`, `@lithent/router@0.12.0`, `@lithent/fp@0.1.0`) 모두 `24413bc`를 가리킨다. 저장소 밖에서 5개 템플릿(`basic`, `express`, `widget`, `legacy-bridge`, `agent-app`)을 npm 최신 패키지로 새로 설치·빌드하고 `express`·`agent-app` 운영 SSR 서버 응답(200/404)과 `widget` 크기 예산(11.97 KB / 13.00 KB)을 확인했다(`node scripts/check-templates-fresh.mjs`, `M-7`).

## @lithent/router 0.11.0 / lithent 1.31.2 릴리스

화면마다 받는 JS와 CSS의 크기에 한도를 두는 `screenSize()`(#188)를 배포한다. 변경 내용은 [CHANGELOG](./CHANGELOG.md#2026-12-25), 설계는 [ax-dx](./docs/ax-dx/DESIGN.md)의 DC-6, DC-9, DC-10에 있다.

- **`@lithent/router` 0.10.0 → 0.11.0**: `./vite`에 `screenSize()`가 생겨 minor를 올린다. 브라우저로 가는 파일은 0.10.0과 같다. `peerDependencies`도 그대로다.
- **`lithent` 1.31.1 → 1.31.2**: 번들 스킬만 바뀌었다.
- **순서**: 두 패키지는 서로의 새 버전이 없어도 동작한다. 어느 것이 먼저 나가도 된다.
- **템플릿**: `^0.10.0`은 0.11.0을 받지 않는다. 발행을 확인한 뒤 후속 PR에서 `^0.11.0`으로 올린다.

**발행 기록 (2026-12-26)**: PR [#224](https://github.com/superlucky84/lithent/pull/224)를 merge commit `f298e5f`로 병합하고 push Validate run [51876537323](https://github.com/superlucky84/lithent/actions/runs/51876537323)과 Deploy docs run [51876537397](https://github.com/superlucky84/lithent/actions/runs/51876537397) 통과 뒤, `main`에서 수동 실행한 Validate run [51878221861](https://github.com/superlucky84/lithent/actions/runs/51878221861)이 첫 시도에 두 패키지를 발행했다.

- **발행 확인**: npm `latest`는 `lithent` 1.31.2, `@lithent/router` 0.11.0이고 둘 다 SLSA v1 provenance가 있다. 태그 둘은 `f298e5f`를 가리킨다. 저장소 밖의 앱 네 개에 npm 패키지를 설치해, 빌드가 말한 화면 크기가 Chromium이 받은 크기와 같고 한도를 넘으면 빌드가 멈추는 것을 확인했다(M-8). 범위를 올린 템플릿 넷도 새로 설치해 빌드했다(`scripts/check-templates-fresh.mjs`).

## @lithent/router 0.10.0 / @lithent/lithent-vite 0.7.0 / lithent 1.31.1 릴리스

주소에서 파일을, 파일에서 화면을 찾는 `lithent-router routes` 명령과 MCP 도구(#188)를 배포한다. 변경 내용은 [CHANGELOG](./CHANGELOG.md#2026-12-25), 설계는 [ax-dx](./docs/ax-dx/DESIGN.md)의 DC-4와 DC-5에 있다.

- **`@lithent/router` 0.9.0 → 0.10.0**: 명령 `lithent-router routes`와 `./vite`의 `describeRoutes()`가 생겨 minor를 올린다. 브라우저로 가는 파일은 0.9.0과 같다. `peerDependencies`도 그대로다.
- **`@lithent/lithent-vite` 0.6.2 → 0.7.0**: MCP 도구 `lithent_get_routes`가 생겼다. 앱에 설치된 `@lithent/router`가 0.10 이상일 때만 보인다.
- **`lithent` 1.31.0 → 1.31.1**: 번들 스킬만 바뀌었다.
- **순서**: 세 패키지는 서로의 새 버전이 없어도 동작한다. 어느 것이 먼저 나가도 된다.
- **템플릿**: `^0.9.0`은 0.10.0을, `^0.6.0`은 0.7.0을 받지 않는다. 발행을 확인한 뒤 후속 PR에서 `@lithent/router`를 `^0.10.0`으로, `@lithent/lithent-vite`를 `^0.7.0`으로 올린다.

**발행 기록 (2026-12-25)**: PR [#222](https://github.com/superlucky84/lithent/pull/222)를 merge commit `4b11de1`로 병합하고 push Validate run [51811343104](https://github.com/superlucky84/lithent/actions/runs/51811343104)과 Deploy docs run [51811343135](https://github.com/superlucky84/lithent/actions/runs/51811343135) 통과 뒤, `main`에서 수동 실행한 Validate run [51817790906](https://github.com/superlucky84/lithent/actions/runs/51817790906)이 첫 시도에 세 패키지를 발행했다. push Validate의 Firefox 작업은 첫 시도에 저장소를 내려받다 35분 동안 멈춰 취소됐고, 그 작업만 다시 돌려 통과했다.

- **발행 확인**: npm `latest`는 `lithent` 1.31.1, `@lithent/lithent-vite` 0.7.0, `@lithent/router` 0.10.0이고 셋 다 SLSA v1 provenance가 있다. 태그 셋은 `4b11de1`을 가리킨다. 저장소 밖의 앱 다섯 개에 npm 패키지를 설치해, 명령의 답이 실제 빌드의 모듈 관계와 같고 MCP 도구가 같은 답을 주는 것을 확인했다(M-6). 범위를 올린 템플릿 넷도 새로 설치해 빌드했다(`scripts/check-templates-fresh.mjs`).

## @lithent/router 0.9.0 / lithent 1.31.0 릴리스

라우트에서 난 오류의 원인을 콘솔과 서버 로그에 적고(#188), 운영에서 예상하지 못한 오류의 메시지를 가려 배포한다. 변경 내용은 [CHANGELOG](./CHANGELOG.md#2026-12-25), 설계는 [ax-dx](./docs/ax-dx/DESIGN.md)의 DC-3과 DC-8에 있다.

- **`@lithent/router` 0.8.0 → 0.9.0**: `createStaticHandler`에 `onError`가 생겼다. 운영 서버의 HTML에 나오던 오류 메시지가 "Unexpected Server Error"로 바뀌므로 minor를 올린다. 운영에서 브라우저로 가는 크기는 0.8.0과 거의 같다(기본 구성 9,444B → 9,451B, 모두 내보내면 17,143B → 16,936B). `peerDependencies`는 그대로다.
- **`lithent` 1.30.1 → 1.31.0**: `lithent/ssr`이 개발 중에 다르게 그린 글자, 속성, 남은 요소를 알린다. 코어의 코드는 그대로이고, `hydration`의 운영 크기도 같다. 번들 스킬의 새 내용이 함께 나간다.
- **순서**: 두 패키지는 서로의 새 버전이 필요 없다. 어느 것이 먼저 나가도 된다.
- **템플릿**: 오류 페이지가 `throw data('…')`의 글을 보여 주도록 이 PR에서 함께 고쳤다. 0.8.0에서도 그대로 동작한다. `^0.8.0`은 0.9.0을 받지 않으므로, 발행을 확인한 뒤 후속 PR에서 `@lithent/router`를 `^0.9.0`으로 올린다.

**발행 기록 (2026-12-25)**: PR [#219](https://github.com/superlucky84/lithent/pull/219)를 merge commit `3eefa9f`로 병합하고 push Validate run [51779448377](https://github.com/superlucky84/lithent/actions/runs/51779448377)과 Deploy docs run [51779448404](https://github.com/superlucky84/lithent/actions/runs/51779448404) 통과 뒤, `main`에서 수동 실행한 Validate run [51781169265](https://github.com/superlucky84/lithent/actions/runs/51781169265)가 첫 시도에 `lithent`, `@lithent/router` 순서로 발행했다.

- **발행 확인**: npm `latest`는 `lithent` 1.31.0, `@lithent/router` 0.9.0이고 둘 다 SLSA v1 provenance가 있다. 태그 둘은 `3eefa9f`를 가리킨다. 저장소 밖의 `agent-app`에 npm 패키지를 설치해, 개발 콘솔에 나오는 원인과 운영에서 가려지는 메시지를 확인했다(M-4). 범위를 올린 템플릿 넷도 새로 설치해 빌드했다(`scripts/check-templates-fresh.mjs`).

## @lithent/router 0.8.0 / @lithent/lithent-vite 0.6.2 릴리스

서버 전용 파일이 브라우저로 가는 것을 막고(#188), 앱이 설정한 `onwarn`을 되살려 배포한다. 변경 내용은 [CHANGELOG](./CHANGELOG.md#2026-12-25), 설계는 [ax-dx](./docs/ax-dx/DESIGN.md)에 있다.

- **`@lithent/router` 0.7.2 → 0.8.0**: `.server` 이름의 파일을 브라우저 코드에서 쓰고 있던 앱과, 라우트 파일에 그 이름을 쓴 앱은 빌드가 멈추므로 minor를 올린다. 바뀐 것은 Vite 플러그인(`./vite`)뿐이라 브라우저로 가는 코드는 그대로다. `peerDependencies`도 그대로다.
- **`@lithent/lithent-vite` 0.6.1 → 0.6.2**: 빌드 경고만 달라진다.
- **템플릿**: `^0.7.0`은 0.8.0을 받지 않는다. 발행을 확인한 뒤 후속 PR에서 `basic`, `express`, `agent-app`의 `@lithent/router`를 `^0.8.0`으로 올린다. `create-lithent`는 main의 템플릿을 내려받으므로 발행하지 않는다. `agent-app`의 데이터 파일 이름은 이미 `tasks.server.ts`로 바꿨고, 0.7.x에서도 그대로 동작한다.
- **`lithent` 무변경**: 코어는 바뀌지 않았다. 번들 스킬에 더한 규칙은 다음 `lithent` 발행에 함께 나간다.

**발행 기록 (2026-12-25)**: PR [#217](https://github.com/superlucky84/lithent/pull/217)을 merge commit `5613930`으로 병합하고 push Validate run [51728559436](https://github.com/superlucky84/lithent/actions/runs/51728559436)과 Deploy docs run [51728559356](https://github.com/superlucky84/lithent/actions/runs/51728559356) 통과 뒤, `main`에서 수동 실행한 Validate run [51733568764](https://github.com/superlucky84/lithent/actions/runs/51733568764)이 첫 시도에 두 패키지를 발행했다.

- **발행 확인**: npm `latest`는 `@lithent/router` 0.8.0, `@lithent/lithent-vite` 0.6.2이고 둘 다 SLSA v1 provenance가 있다. 태그 둘은 `5613930`을 가리킨다. 저장소 밖에 만든 `agent-app`에 npm 패키지를 설치해, 서버 파일을 가져온 화면과 `.server` 이름의 라우트 파일에서 빌드가 멈추고 맞는 앱은 통과하는 것을 확인했다. 범위를 올린 템플릿 넷도 새로 설치해 빌드했다(`scripts/check-templates-fresh.mjs`).

## @lithent/router 0.7.2 릴리스

AI에게 넘기는 테이프에서 다시 그리기의 시각이 다른 사건과 어긋나던 것(#184)을 고쳐 배포한다. 변경 내용은 [CHANGELOG](./CHANGELOG.md#2026-12-24)에 있다.

- **범위**: `@lithent/router` 0.7.1 → 0.7.2만 발행한다. 공개 API와 `peerDependencies`는 그대로라 patch다. 개발용 하위 경로 `./axtape`만 바뀌어 운영 번들은 그대로다.
- **`@axtape/core`**: 시작 시각은 지금까지 발행된 모든 버전(0.1.0–0.5.0)의 `__AXTAPE__.observer.startTime`에 있어, axtape를 함께 올리지 않아도 된다.
- **`lithent` 무변경**: 코어는 바뀌지 않았다. 번들 스킬에서 고친 내용은 다음 `lithent` 발행에 함께 나간다.

**발행 기록 (2026-12-25)**: PR [#214](https://github.com/superlucky84/lithent/pull/214)을 merge commit `ae3c9c2`로 병합하고 push Validate run [51694273474](https://github.com/superlucky84/lithent/actions/runs/51694273474)과 Deploy docs run [51694273422](https://github.com/superlucky84/lithent/actions/runs/51694273422) 통과 뒤, `main`에서 수동 실행한 Validate run [51696580539](https://github.com/superlucky84/lithent/actions/runs/51696580539)이 첫 시도에 `@lithent/router@0.7.2`를 발행했다.

- **발행 확인**: npm `latest`는 0.7.2이고 SLSA v1 provenance가 있다. 태그는 `ae3c9c2`를 가리킨다. 저장소 밖에 복사한 데모 앱에 npm 패키지를 설치해 `scroll` 버그를 버전마다 세 번 기록했다. 0.7.2는 매번 응답 다음에 다시 그리기가 오고, 0.7.1은 매번 앞섰다. `window`가 없는 Node에서도 ESM·CJS 모두 동작한다.

## lithent 1.30.1 / lithent-concurrent 0.3.3 / @lithent/hmr-parser 0.3.1 / @lithent/lithent-vite 0.6.1 / @lithent/router 0.7.1 릴리스

데모 쇼핑몰(#184)을 만들며 찾은 버그를 고쳐 배포한다. 변경 내용은 [CHANGELOG](./CHANGELOG.md#2026-12-24), 설계는 [ax-demo DC-6](./docs/ax-demo/DESIGN.md)에 있다.

| 패키지                  | 이전 → 배포 버전 | 내용                                                                          |
| ----------------------- | ---------------- | ----------------------------------------------------------------------------- |
| `lithent`               | 1.30.0 → 1.30.1  | 사라졌거나 `undefined`가 된 속성을 되돌린다. `lithent/ssr`도 같다             |
| `lithent-concurrent`    | 0.3.2 → 0.3.3    | 위와 같은 코드(`src/utils/updateProps.ts`)를 쓴다                             |
| `@lithent/hmr-parser`   | 0.3.0 → 0.3.1    | 개발 중에 컴포넌트가 내보내기 이름을 갖는다                                   |
| `@lithent/lithent-vite` | 0.6.0 → 0.6.1    | 기능은 그대로다. 발행하면 `@lithent/hmr-parser`의 버전이 고정되어 같이 올린다 |
| `@lithent/router`       | 0.7.0 → 0.7.1    | `./axtape`가 다시 그린 이유와 라우터 컴포넌트의 이름을 바르게 적는다          |

- **패치인 이유**: 공개 API와 `peerDependencies`는 그대로다. 다시 그릴 때 글자 `"undefined"`가 남던 자리만 처음 그릴 때와 같아진다. `null`과 `false`는 바뀌지 않는다.
- **`@lithent/lithent-mdx` 제외**: `@lithent/hmr-parser`는 테스트용 `devDependencies`라 배포물이 바뀌지 않는다.
- **템플릿**: 지금 범위(`^1.30.0`, `^0.6.0`, `^0.7.0`)가 새 버전을 받는다.

**발행 기록 (2026-12-24)**: PR [#213](https://github.com/superlucky84/lithent/pull/213)을 merge commit `0d7f135`로 병합하고 push Validate run [51594680012](https://github.com/superlucky84/lithent/actions/runs/51594680012) 통과 뒤, `main`에서 수동 실행한 Validate run [51597127513](https://github.com/superlucky84/lithent/actions/runs/51597127513)이 첫 시도에 다섯 패키지를 발행했다. 태그 5개는 `0d7f135`를 가리키고, docs dispatch(run [51602238285](https://github.com/superlucky84/lithent/actions/runs/51602238285))도 통과했다. [GitHub Release](https://github.com/superlucky84/lithent/releases/tag/lithent%401.30.1) 다섯 개는 사용자가 게시했고, 제목·본문·태그·링크와 `latest`(`lithent@1.30.1`)를 확인했다.

- **발행 확인**: npm `latest`는 위 표의 버전이고 모두 SLSA v1 provenance가 있다. 새 프로젝트에 설치한 두 코어에서 `undefined`가 된 `aria-current`와 `className`이 지워지고, `value`가 없어진 입력칸이 친 글자를 지킨다. 1.30.0은 둘 다 틀렸다. 데모 앱을 저장소 밖에 복사해 npm 패키지로 돌리면 테이프에 컴포넌트와 함수의 이름이 나온다. 전에는 모두 `Anonymous`였다.

## @lithent/router 0.7.0 릴리스

라우터와 에이전트의 사건을 운영 환경에서 기록하는 `@lithent/router/recorder`(#183)를 배포한다. 변경 내용은 [CHANGELOG](./CHANGELOG.md#2026-12-24), 설계는 [ax-recorder](./docs/ax-recorder/DESIGN.md)에 있다.

- **범위**: `@lithent/router` 0.6.0 → 0.7.0만 발행한다. 새 하위 경로가 하나 늘고 기존 공개 API와 `peerDependencies`는 그대로라 minor를 올린다.
- **`@axtape/core`**: 라우터는 이 패키지를 import하지 않는다. 앱이 `@axtape/core/recorder`를 직접 설치해 쓰고, 재생에는 0.4.0 이상이 필요하다. 저장소에서는 통합 테스트용 `devDependencies`다.
- **`lithent` 무변경**: 코어는 바뀌지 않았다. 번들 스킬에 더한 내용은 다음 `lithent` 발행에 함께 나간다.
- **크기**: 기본 9,487 / 9,500B, `agent` 3,487 / 3,500B, 녹화기를 더한 앱 11,522 / 11,700B(brotli). 라우터 크기는 이제 번들한 뒤 압축해서 잰다.
- **템플릿**: `^0.6.0`은 0.7.0을 받지 않으므로, 발행을 확인한 뒤 후속 PR에서 `basic`, `express`, `agent-app`의 `@lithent/router`를 `^0.7.0`으로 올렸다.

**발행 기록 (2026-12-24)**: PR [#211](https://github.com/superlucky84/lithent/pull/211)을 merge commit `e31acf5`로 병합하고 push Validate run [51466608782](https://github.com/superlucky84/lithent/actions/runs/51466608782) 통과 뒤, `main`에서 수동 실행한 Validate run [51469571128](https://github.com/superlucky84/lithent/actions/runs/51469571128)으로 `@lithent/router@0.7.0`을 발행했다.

- **발행 확인**: npm `latest`는 0.7.0이고 SLSA v1 provenance가 있다. 태그 `@lithent/router@0.7.0`은 `e31acf5`를 가리킨다. 빈 프로젝트에 설치해 `npm audit signatures`와 `@lithent/router/recorder`의 ESM·CJS import를 확인했다.
- **템플릿 확인**: `check-templates-fresh`로 `basic`, `express`, `agent-app`을 npm에서 새로 설치해 빌드와 운영 서버 응답을 확인했다.

## lithent 1.30.0 / @lithent/router 0.6.0 / create-lithent 0.6.0 / @lithent/lithent-vite 0.6.0 릴리스

2026-12-23 사용자 요청으로 에이전트 연동 기능을 함께 배포한다. 변경 내용은 [CHANGELOG](./CHANGELOG.md#2026-12-23)의 2026-12-23 절에 기록한다.

| 패키지                  | 이전 → 배포 버전 | 내용                                                                                            | 설계                                               |
| ----------------------- | ---------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `lithent`               | 1.29.1 → 1.30.0  | `lithent/agent`의 `registerAgentTool`·`registerAgentState`, 번들 스킬 갱신                      | [agent-router](./docs/agent-router/DESIGN.md)      |
| `@lithent/router`       | 0.5.0 → 0.6.0    | 새 하위 경로 `./agent`(#176)·`./axtape`(#182), `peerDependencies.lithent` `^1.28.0` → `^1.30.0` | 위 문서, [ax-runtime](./docs/ax-runtime/DESIGN.md) |
| `create-lithent`        | 0.5.0 → 0.6.0    | `agent-app` 템플릿(#176)                                                                        | [agent-router](./docs/agent-router/DESIGN.md)      |
| `@lithent/lithent-vite` | 0.5.0 → 0.6.0    | 개발 서버 MCP 브릿지와 `lithent-agent-mcp` CLI(#179)                                            | [vite-agent-mcp](./docs/vite-agent-mcp/DESIGN.md)  |

- **공동 릴리스 이유**: `@lithent/router/agent`가 `lithent/agent`의 새 함수에 의존하고, `agent-app` 템플릿은 `lithent ^1.30.0`과 `@lithent/router ^0.6.0`을 쓴다. 발행 전에는 이 템플릿의 의존성을 npm에서 설치할 수 없다.
- **`create-lithent`를 함께 올린 이유**: #176에서 CLI에 `agent-app`을 추가했지만 버전은 그대로였다. npm의 0.5.0은 `--template agent-app`을 모르는데 README는 이 명령을 안내한다. 새 템플릿 추가라 minor를 올린다(0.5.0의 `widget` 선례).
- **코어 무변경**: `src/`와 `lithentConcurrent/`는 1.29.1 / 0.3.2 이후 바뀌지 않아 `lithent-concurrent`는 발행하지 않는다.
- **템플릿 상향(DC-17)**: 발행 확인 뒤 같은 날 후속 PR에서 네 템플릿의 `@lithent/lithent-vite`를 `^0.6.0`으로, basic·express의 `@lithent/router`를 `^0.6.0`과 `lithent`를 `^1.30.0`으로 올렸다. 새 설치 정기 검사(`check-templates-fresh`)에 빠져 있던 `agent-app`도 넣었다.

**발행 기록 (2026-12-23)**: PR [#208](https://github.com/superlucky84/lithent/pull/208)을 merge commit `678870b`로 병합하고 push Validate run [51313202777](https://github.com/superlucky84/lithent/actions/runs/51313202777) 통과 뒤, `main`에서 수동 실행한 Validate run [51318617749](https://github.com/superlucky84/lithent/actions/runs/51318617749)이 첫 시도에 Quality·Chromium·Firefox·WebKit·CI·Publish·Record tags 전부를 통과했다. 네 패키지를 OIDC·provenance로 발행하고 태그 4개를 `678870b`에 만들었으며, docs dispatch(run [51323474164](https://github.com/superlucky84/lithent/actions/runs/51323474164))도 통과했다.

- **발행 확인**: npm `latest`는 `lithent` 1.30.0, `@lithent/router` 0.6.0, `create-lithent` 0.6.0, `@lithent/lithent-vite` 0.6.0이고 모두 SLSA v1 provenance가 있다. `npx create-lithent@latest`로 만든 `agent-app`에서 설치, `npm audit signatures`, 타입 검사, 빌드가 통과했고 Chromium에서 승인한 도구가 한 번 실행됐다. 발행된 `lithent-agent-mcp` CLI로 `timeoutMs: 1000`을 주고 5초 넘게 지나 승인해도 `TIMEOUT` 없이 결과가 왔다.
- **남은 확인**: `agent-app`의 실제 LLM API 키 확인([agent-router](./docs/agent-router/MANUAL_TEST_CHECKLIST.md) `M-8`)은 출하 전 사람이 하기로 한 항목인데, 하지 않은 채 발행했다. 템플릿은 `main`에서 내려받으므로 문제가 나오면 다시 발행하지 않고 고칠 수 있다.
- **GitHub Release**: 같은 날 [lithent 1.30.0](https://github.com/superlucky84/lithent/releases/tag/lithent%401.30.0)(최신 표시), [@lithent/router 0.6.0](https://github.com/superlucky84/lithent/releases/tag/%40lithent/router%400.6.0), [@lithent/lithent-vite 0.6.0](https://github.com/superlucky84/lithent/releases/tag/%40lithent/lithent-vite%400.6.0), [create-lithent 0.6.0](https://github.com/superlucky84/lithent/releases/tag/create-lithent%400.6.0)을 게시했다.

## lithent 1.29.1 / lithent-concurrent 0.3.2 릴리스

2026-12-16 사용자 요청으로 `h()`의 컴포넌트 props 타입 수정을 배포한다. 수정 자체는 이슈 [#124](https://github.com/superlucky84/lithent/issues/124)의 hydration 테스트 작업 중 발견해 PR [#198](https://github.com/superlucky84/lithent/pull/198)로 병합했고, 이 릴리스 PR은 그 뒤 찾은 호환성 보완(`as any`·`as never` 캐스트와 props 인자 없는 함수 컴포넌트가 다시 아무 props나 받도록 함)과 버전 반영을 담는다. 대상은 **`lithent` 1.29.0 → 1.29.1, `lithent-concurrent` 0.3.1 → 0.3.2**이다. 두 코어가 같은 `src/types`를 쓰고 각자의 `h`(`src/wDom.ts`, `lithentConcurrent/src/wDom.ts`) 시그니처가 함께 바뀌므로 둘 다 올린다. 타입만 바뀌고 두 코어와 jsx-runtime의 JS 번들이 이전 빌드와 바이트 단위로 같아 패치 버전을 사용한다(1.25.10 / 0.2.7 선례). 변경 내용은 [CHANGELOG](./CHANGELOG.md#2026-12-16)의 2026-12-16 절에 기록한다.

- **호환성**: props 타입을 알 수 없는 태그(문자열 태그, props 타입 없는 컴포넌트, `as any`·`as never` 캐스트)는 이전처럼 아무 props나 받는다. `strictFunctionTypes`를 켠 프로젝트(`strict: true`, `create-lithent` 템플릿 포함)에서는 props 타입을 선언한 컴포넌트가 이전에 `h()`로 컴파일되지 않았으므로 새 타입 오류(누락·타입 불일치·미선언 props)가 이전에 컴파일되던 코드에서 나지 않는다. `src/tests/core-hPropTypes.test.ts`가 두 경우를 모두 고정한다. 단, `strictFunctionTypes`를 끈 프로젝트(`strict: false` 등)에서는 이전 `h()`가 이런 컴포넌트에 아무 props나 받았으므로, 잘못된 props를 넘기던 호출이 이제 같은 JSX처럼 타입 오류가 된다(발행 뒤 확인, 아래 발행 기록).
- **함께 들어가는 것**: `lithent/ssr` hydration 단위 테스트(#124). 테스트 전용이라 배포물은 바뀌지 않는다.
- **크기**: `lithent` base 4,859 / 4,900B, `lithent-concurrent` 6,997 / 9,000B(UMD brotli, 0B 변화).
- **템플릿**: `create-lithent` 템플릿의 `lithent` 범위(`^1.28.0`, widget `^1.25.12`)는 그대로 둔다. 새 설치는 발행 뒤 1.29.1을 받는다.

**발행 기록 (2026-12-16)**: PR [#199](https://github.com/superlucky84/lithent/pull/199)를 merge commit `143a336`으로 병합하고 push Validate run [49826948449](https://github.com/superlucky84/lithent/actions/runs/49826948449) 및 Deploy docs run [49826948556](https://github.com/superlucky84/lithent/actions/runs/49826948556) 통과 뒤, `main`에서 Validate run [49829702162](https://github.com/superlucky84/lithent/actions/runs/49829702162)를 수동 실행했다. 첫 시도에서 Quality·Chromium·Firefox·WebKit·CI·Publish가 통과해 `lithent@1.29.1`과 `lithent-concurrent@0.3.2`를 OIDC·provenance로 발행했다.

- **태그 기록 재실행**: 첫 시도의 Record release tags and dispatch docs job은 `lithent@1.29.1` 태그 생성과 docs dispatch(run [49834482600](https://github.com/superlucky84/lithent/actions/runs/49834482600), 통과) 뒤, 방금 만든 `lithent-concurrent@0.3.2` 태그를 다시 읽을 때 GitHub가 404를 돌려줘 `Release tag was not confirmed`로 실패했다. 태그는 실제로 `143a336`에 만들어져 있었다. 아래 **실행·실패 복구**에 따라 그 job만 재실행해 두 번째 시도에서 두 태그 모두 `existing`으로 확인했고, 다시 보낸 docs dispatch(run [49835692883](https://github.com/superlucky84/lithent/actions/runs/49835692883))도 통과했다. 이 뒤로 기록 job은 새 태그가 보이지 않아도 약 30초 동안 다시 읽은 뒤에 실패로 판단한다(아래 **실행·실패 복구**).
- **발행 확인**: npm `latest`는 `lithent` 1.29.1, `lithent-concurrent` 0.3.2이며 두 버전 모두 SLSA v1 provenance가 있다. 두 태그는 모두 `143a336`을 가리킨다. 새 프로젝트에 두 패키지를 설치해 TypeScript 5.9 `strict: true`로 `h(App, { title: 'Hello' })`가 컴파일되고 `h(App, {})`가 오류가 되는 것을 확인했다. 같은 확인에서 `strict: false`일 때 1.29.0은 잘못된 props를 모두 받고 1.29.1은 오류로 보고하는 것을 찾아 위 **호환성** 항목과 CHANGELOG에 반영했다.
- **GitHub Release**: [`lithent@1.29.1`](https://github.com/superlucky84/lithent/releases/tag/lithent%401.29.1)(latest)과 [`lithent-concurrent@0.3.2`](https://github.com/superlucky84/lithent/releases/tag/lithent-concurrent%400.3.2)를 게시했다.

## @lithent/router 0.5.0 릴리스

2026-12-13 [PR #194](https://github.com/superlucky84/lithent/pull/194)([docs/router-0.4-followup](./docs/router-0.4-followup/REQUIREMENTS.md))에서 `@lithent/router`만 `0.4.0`에서 `0.5.0`으로 올렸다. `@lithent/router/server`의 `createMemorySessionStorage`·`Session.id` 추가(`#172` 후속), `createLithent/{basic,express}` 템플릿의 `@lithent/router ^0.4.0` 상향(`DC-17`), `lithentDocs` 라우터 가이드(EN/KO)·에이전트 스킬 동기화를 포함한다.

**발행 기록 (2026-12-13)**: PR [#194](https://github.com/superlucky84/lithent/pull/194)를 merge commit `f52423c`로 병합하고 push Validate run [49092693366](https://github.com/superlucky84/lithent/actions/runs/49092693366) 및 Deploy docs run [49092693390](https://github.com/superlucky84/lithent/actions/runs/49092693390) 통과 뒤, `main`에서 수동 실행한 Validate run [49096406896](https://github.com/superlucky84/lithent/actions/runs/49096406896)으로 `@lithent/router@0.5.0` OIDC·provenance 발행, 태그 생성, [GitHub Release](https://github.com/superlucky84/lithent/releases/tag/%40lithent/router%400.5.0) 게시를 완료했다.

- **대상 패키지**: `@lithent/router` `0.4.0 → 0.5.0` 단독. `lithent`·`lithent-concurrent` 코어(`src/`, `lithentConcurrent/src/`)는 0B 무변경이며, `ROUTER_TYPICAL` 브로틀리 크기는 `9,489 / 9,500B`(+0B)를 유지한다.
- **템플릿 정책 (`DC-17`)**: `createLithent/{basic,express}`는 `@lithent/router ^0.4.0`으로 맞췄다. `0.5.0` 발행 뒤 2026-12-17 후속 PR에서 `^0.5.0`으로 상향했다.
- **검증 요약**: `pnpm test:router` 두 코어 각 32파일 332건, `session.ts` 변이 9/9(두 코어, 전체 70건 대상 이상 0건), CI 스크립트 테스트 54/54, `verify:release` 9개 패키지 ALL PASS(`@lithent/router@0.5.0`, 브라우저 런타임/타입 미노출 확인), `plan-release` + `verify-plan-consumers` PASS, `check-scaffold` 두 코어 및 PR/발행 CI의 Chromium·Firefox·WebKit E2E 통과.

## @lithent/router 0.4.0 릴리스

2026-12-13 [PR #192](https://github.com/superlucky84/lithent/pull/192)에서 `@lithent/router`만 0.3.0에서 0.4.0으로 올렸다. 리소스 라우트와 문서 헤더(#169), 타입 안전한 href(#170), 초기 로딩과 브라우저 훅(#171), 쿠키 세션과 개발 패널(#172)을 포함한다.

**발행 기록 (2026-12-13)**: PR [#192](https://github.com/superlucky84/lithent/pull/192)를 merge commit `b2673c8`로 병합하고 push Validate run [49076410313](https://github.com/superlucky84/lithent/actions/runs/49076410313) 통과 뒤, `main`에서 수동 실행한 Validate run [49077490189](https://github.com/superlucky84/lithent/actions/runs/49077490189)으로 `@lithent/router@0.4.0` OIDC·provenance 발행, 태그 생성, [GitHub Release](https://github.com/superlucky84/lithent/releases/tag/%40lithent/router%400.4.0) 게시를 완료했다.

- SSR 문서 요청에서 페이지가 HTML을 렌더링하려면 `Response.json()` 반환을 `data()`로 옮긴다. 적용 범위는 [변경 기록](./CHANGELOG.md)에 정리했다.
- 두 코어의 소스와 버전은 유지한다(`ROUTER_TYPICAL` brotli 9,489 / 9,500B). 검증 내역은 [라우터 공통 검증](./docs/router/MANUAL_TEST_CHECKLIST.md#release-checks)을 따른다.
- 후속 작업(`DC-17`): `createLithent`의 basic·express 템플릿 의존성을 `@lithent/router ^0.4.0`으로 상향한다.

## lithent 1.29.0 릴리스

2026-12-12 사용자 요청으로 Agent-Native 컴포넌트(`lithent/agent`)와 Generative UI 샌드박스 런타임(`lithent/live`, `lithent/live/runtime`)([docs/agent-ui](./docs/agent-ui/REQUIREMENTS.md))을 함께 배포한다(`DC-10` 2026-12-12 개정: 일괄 minor 출하). 대상은 **`lithent` 1.28.0 → 1.29.0 단독**이며, 변경 내용은 [CHANGELOG](./CHANGELOG.md#2026-12-12)의 2026-12-12 절에 기록한다.

- **새 공개 하위 경로 3개** (`exports["./agent"]`, `exports["./live"]`, `exports["./live/runtime"]`)를 추가하므로 minor를 올린다.
- **코어 무변경 (`RQ-9`)**: `src/`와 `lithentConcurrent/src/` diff는 0줄이다. `lithent-concurrent`(0.3.1)와 나머지 공개 패키지는 그대로 유지한다.
- **번들 크기 예산 (`RQ-10`, `DC-9`·`DC-16`·`DC-17`)**: `lithent` base 4,859 / 4,900B, `lithent/agent` 2,387 / 2,500B, `lithent/live` 호스트 5,207 / 5,500B, `lithent/live/runtime` 샌드박스 8,549 / 11,000B (UMD brotli).
- **함께 배포되는 자산**: `agent/dist`·`agent/README.md`, `live/dist`(호스트 ESM/CJS/UMD, Direct 청크, `sandboxRuntime.umd.js`, `runtime.{mjs,cjs}`)·`live/README.md`, 번들 스킬(`dist/skills/lithent/reference/{agent,live}.md`, `SKILL.md`), `lithent-agent-addon.md`, 문서 사이트 `/guide/agent-native`·`/guide/live`(EN/KO 및 양방향 플레이그라운드).
- **템플릿**: `create-lithent` 템플릿의 `lithent ^1.28.0` 범위는 그대로 둔다(새 설치는 1.29.0을 받으며 템플릿 자체는 `lithent/agent`·`lithent/live`를 쓰지 않는다).

**로컬 준비 검증 (2026-12-12, 깨끗한 작업 트리 기준)**:

- `origin/main`(`19acb7f`, `lithent 1.28.0`) 병합(`eaacc5d`) 후 전체 검증: `pnpm install --frozen-lockfile`, `pnpm clean:dist && pnpm build`, `pnpm size`, `test:core`·`test:concurrent`(단독 31/31 포함)·`test:satellites`·`test:satellites:concurrent`(agent 110×2, live 136×2)·`test:router`·`test:toolchain`, CI 스크립트 테스트 54/54, `verify:concurrent` ALL PASS, `verify:release`(9개 패키지, 15개 공개 경로) ALL PASS, `e2e/agent-ui.spec.ts` 32/32 PASS(Chromium).
- 1.29.0 버전 반영 커밋에서 `pnpm build` → `pnpm verify:release --output-dir artifacts/release` → `pnpm release:plan` → `node scripts/verify-plan-consumers.mjs` → `pnpm size` → `node scripts/ci-build-artifacts.mjs create --require-clean` 통과 확인(Node 22 환경 메모: `pnpm_config_runtime_on_fail=ignore`, `npm_config_force=true`; Node 24와 Firefox·WebKit은 PR CI에서 확인).

**발행 기록 (2026-12-12)**: PR [#190](https://github.com/superlucky84/lithent/pull/190)을 merge commit `0a4fc4e`로 병합하고 push Validate run [48966594006](https://github.com/superlucky84/lithent/actions/runs/48966594006) 및 Deploy docs run [48966593996](https://github.com/superlucky84/lithent/actions/runs/48966593996) 통과 뒤, `main`에서 수동 실행한 Validate run [48967719258](https://github.com/superlucky84/lithent/actions/runs/48967719258)이 첫 시도에 Quality·Chromium·Firefox·WebKit·CI·Publish·Record tags 전부를 통과했다. `lithent@1.29.0` OIDC·provenance 발행, 태그 생성, docs dispatch(run [48969217158](https://github.com/superlucky84/lithent/actions/runs/48969217158), 통과), [GitHub Release](https://github.com/superlucky84/lithent/releases/tag/lithent%401.29.0) 게시를 완료했다.

- **발행 확인**: 이 기록은 2026-12-16에 run·artifact·npm을 다시 확인해 작성했다. npm `lithent@1.29.0`에는 SLSA v1 provenance가 있고, 태그 `lithent@1.29.0`은 `0a4fc4e`를 가리킨다. 같은 run의 발행·기록 결과(`release-results.json`, `release-records.json`)에는 `lithent` 1.29.0 한 건만 있다(발행 `published`, 태그 `created`, docs dispatch `accepted`). `lithent-concurrent`(0.3.1)와 나머지 공개 패키지는 발행되지 않았다.

## @lithent/router 0.3.0 릴리스

2026-12-11 라우터 후속 이슈 4건(`#160`·`#161`·`#162`·`#163`)과 `<Scripts />` + CSP `nonce` 전파(Phase 21~28, PR [#164](https://github.com/superlucky84/lithent/pull/164)·[#165](https://github.com/superlucky84/lithent/pull/165))를 배포한다. 대상은 **`@lithent/router` 0.3.0 단독**이며(`lithent` 코어 및 위성 패키지는 0B 무변경), 변경 내용은 [CHANGELOG](./CHANGELOG.md#2026-12-11)의 2026-12-11 절에 기록한다.

**발행 기록 (2026-12-11)**: PR [#166](https://github.com/superlucky84/lithent/pull/166)을 merge commit `d6c51c7`로 병합하고 push Validate run [48788915806](https://github.com/superlucky84/lithent/actions/runs/48788915806) 통과 뒤, `main`에서 수동 실행한 Validate run [48802538043](https://github.com/superlucky84/lithent/actions/runs/48802538043)이 첫 시도에 Quality·Chromium·Firefox·WebKit·CI·Publish·Record tags 전부를 통과했다. `@lithent/router@0.3.0` OIDC·provenance 발행, 태그 생성, [GitHub Release](https://github.com/superlucky84/lithent/releases/tag/%40lithent/router%400.3.0) 게시 완료.

- **`@lithent/router` 0.2.0 → 0.3.0**: `useFetcher`/`useFetchers`(#160), `+types` 라우트 타입 자동 생성 및 `lithent-router typegen` CLI(#161), `shouldRevalidate`·`useBlocker`(#162), 서버/클라이언트 라우트 미들웨어와 타입 안전 `createContext`/`RouterContextProvider`·SSG `prerender`·`viewTransition`/`useViewTransitionState`·`createHashRouter`/`createHashHistory`(#163), 선언적 `<Scripts />`와 `<StaticRouterProvider nonce>` 전파(Phase 28), `lithentDocs` 라우터 가이드(EN/KO) 및 에이전트 스킬 동기화.
- **크기 예산**: `ROUTER_TYPICAL` brotli **9,199 / 9,500B**(301B 여유), `<Scripts />`·`useFetcher`·`useFetchers` 등 미사용 시 0B tree-shake, `lithent`·`lithent-concurrent` 코어 0B 무변경.
- **템플릿 상향(DC-17)**: 발행 확인 뒤 `createLithent/{express,basic}` 의존성을 `@lithent/router ^0.3.0`으로 상향하고, `express` 템플릿을 `<Meta />`·`<Links />`·`<Scripts />`·`context.headers`·`+types` 설정으로 갱신했다.

## lithent 1.28.0 / @lithent/router 0.2.0 릴리스

2026-12-07 사용자 요청으로 라우터 후속 이슈 7건(`#149`·`#150`·`#151`·`#152`·`#153`·`#154`·`#155`)을 함께 배포한다(라우터
[REQUIREMENTS](./docs/router/REQUIREMENTS.md)·[DESIGN](./docs/router/DESIGN.md) DC-28~DC-35·[IMPLEMENT](./docs/router/IMPLEMENT.md)
Phase 13~20). 대상은 **`lithent` 1.28.0**과 **`@lithent/router` 0.2.0** 두 패키지이며, 변경 내용은
[CHANGELOG](./CHANGELOG.md#2026-12-07)의 2026-12-07 절에 기록한다.

**발행 기록 (2026-12-07)**: PR [#158](https://github.com/superlucky84/lithent/pull/158)을 17:06 UTC에 merge commit
`0fba2c9`로 병합했다(이슈 `#149`·`#154`·`#155` 자동 닫힘). 병합 push Validate run
[47874774351](https://github.com/superlucky84/lithent/actions/runs/47874774351)과 Deploy docs run
[47874774344](https://github.com/superlucky84/lithent/actions/runs/47874774344) 통과 뒤, `main`에서 수동 실행한 Validate run
[47878248775](https://github.com/superlucky84/lithent/actions/runs/47878248775)(17:23 UTC)이 첫 시도에 Quality·Chromium·Firefox·
WebKit·CI·Publish·Record tags 전부를 통과했다.

- 발행 job이 `lithent` 1.28.0 → `@lithent/router` 0.2.0 순서로 OIDC·provenance 발행했고, 기록 job이 태그
  `lithent@1.28.0`·`@lithent/router@0.2.0`을 `0fba2c9`에 생성하고 문서 배포 run
  [47881906182](https://github.com/superlucky84/lithent/actions/runs/47881906182)(성공)를 실행했다.
- 발행 뒤 확인 (2026-12-07, npm에 올라간 패키지로):
  - `lithent@1.28.0`: `latest` 1.28.0, `dist.integrity` `sha512-BChF+a34…KDYihp0A==`, SLSA v1 provenance 확인.
  - `@lithent/router@0.2.0`: `latest` 0.2.0, `peerDependencies.lithent: "^1.28.0"`, `dist.integrity` `sha512-sUUeLrqb…VasfwhbO…`, SLSA v1 provenance 확인.
  - 빈 디렉터리에 `npm install lithent@1.28.0 @lithent/router@0.2.0` 설치 후 `npm audit signatures` 통과(서명 2건·attestation 2건 검증) 및 `lithent/helper` `ErrorBoundary`·`@lithent/router` (`Form`, `useSubmit`, `useActionData`, `Meta`, `Links`, `createRouterHooks`) ESM 로드 확인.
- 후속 PR에서 `createLithent/{express,basic}` 템플릿 의존성을 `@lithent/router ^0.2.0`·`lithent ^1.28.0`으로 상향한다(DC-17).

- **공동 릴리스 이유**: `@lithent/router` 0.2.0이 `lithent/helper` `<ErrorBoundary resetKeys>`(#155)에 의존하므로
  `packages/router/package.json`의 `peerDependencies.lithent`를 `^1.28.0`으로 올리고 `lithent` 1.28.0과 함께 발행한다.
  `lithent` 코어(`src/`, `lithentConcurrent/src/`)는 0B 무변경이며 `lithent/helper`에 `resetKeys`를 추가하는 minor(1.27.1 → 1.28.0)다.
  이전 릴리스에서 Unreleased에 남아 있던 `SKILL.md` 버전 치환 수정도 `lithent` 1.28.0에 함께 나간다.
- **`@lithent/router` 0.1.0 → 0.2.0**: 라우트 `action`·`clientAction`·`<Form>`·`useSubmit`·`useActionData`·`submit`·SSR POST·`?_data=` POST·`serverLoaders` `action` AST 분할(#149), 서버 전용 `loader`·`clientLoader`·`?_data=` 배치 요청(#151), `meta`/`links`·`<Meta />`/`<Links />`(#150), `validateSearch`·`staleTime`/`router.invalidate`·`preloadRoute`/`<Link preload>`(#152), `createRouterHooks`·`<RouterProvider isolated />`(#153), `@lithent/router/vite` `lithent/*` concurrent alias 전파(#154), `<ErrorBoundary resetKeys={[state.location]}>` 정리(#155). 대표 앱 묶음(`ROUTER_TYPICAL`) brotli **8,463 / 8,500B**(DC-28 예산 내 37B 여유, `<Form>`·`useSubmit`·`useActionData`·`submit`·`<Meta />`·`<Links />`·`createRouterHooks` 미사용 시 0B).
- **템플릿 분리(DC-17)**: `createLithent/{express,basic}`의 의존성은 발행 전까지 `@lithent/router ^0.1.0`·`lithent ^1.27.1`을 유지했고, 발행 확인 뒤 후속 PR에서 `^0.2.0`·`^1.28.0`으로 상향했다.

## @lithent/router 0.1.0 릴리스

2026-12-03 사용자 요청으로 새 패키지 `@lithent/router`를 처음 발행한다(라우터 [REQUIREMENTS](./docs/router/REQUIREMENTS.md)·
[DESIGN](./docs/router/DESIGN.md)·[IMPLEMENT](./docs/router/IMPLEMENT.md) Phase 12). 대상은 **`@lithent/router` 0.1.0 하나**이고,
변경 내용은 [CHANGELOG](./CHANGELOG.md#2026-12-03)의 2026-12-03 절에 기록한다.

**발행 기록 (2026-12-03)**: PR [#146](https://github.com/superlucky84/lithent/pull/146)을 13:18 UTC에 merge commit
`5cc05b1`로 병합했다(트리는 검증한 `6c4a1e3`과 같다). 병합 push run [47114261954](https://github.com/superlucky84/lithent/actions/runs/47114261954)은
검증만 했고(통과), 문서 배포 run [47114262097](https://github.com/superlucky84/lithent/actions/runs/47114262097)도 통과했다.
사용자가 Trusted Publisher를 설정한 뒤 Validate run [47115088549](https://github.com/superlucky84/lithent/actions/runs/47115088549)을
main에서 수동 실행했다(13:22 UTC, 첫 시도).

- Quality·Chromium·Firefox·WebKit E2E·CI 게이트가 모두 통과했다(이번에는 WebKit의 `parent-retention`도 첫 시도에 통과, #145).
  발행 job(13:38–13:42)이 `@lithent/router` 0.1.0을 OIDC·provenance로 올렸다(등록소 시각 13:41:45 UTC). 기록 job이 태그
  `@lithent/router@0.1.0`을 `5cc05b1`에 만들었다. 문서 배포 요청은 `lithent`가 발행될 때만 하므로 이번에는 없다.
- npm: `latest`가 0.1.0이고 버전은 `0.0.0-stage`·`0.0.0`(deprecated "Placeholder. Install 0.1.0 or later.")·`0.1.0`이다.
- GitHub Release: 사용자가 `@lithent/router@0.1.0`과 함께 아래 절의 네 패키지(`lithent@1.27.1`, `lithent-concurrent@0.3.1`,
  `@lithent/hmr-parser@0.3.0`, `@lithent/lithent-vite@0.5.0`)의 릴리스도 만들었다. "Latest"는 `lithent@1.27.1`이다.

발행 뒤 확인 (2026-12-03, npm에 올라간 패키지로, 라우터 브랜치에서):

- `npm pack @lithent/router@0.1.0`으로 받은 tarball(159,788B, 파일 83개)의 sha512·sha1이 등록소의 `dist.integrity`
  (`sha512-4FiwUOTa…44iGow==`)·`dist.shasum`과 같다. 풀어 보면 병합 전 `verify:release`가 검사한 묶음(`6c4a1e3`에서 pack)과
  83개 파일 내용이 모두 같다.
- 빈 디렉터리에 `@lithent/router@0.1.0`과 `lithent@1.27.1`을 npm으로 설치했다: `npm audit signatures`가 두 패키지의 등록소 서명과
  attestation을 확인했고, 진입점을 ESM·CommonJS로 불러온다(루트 export 26개, `node`의 `toRequest`·`sendResponse`). 선택 peer `vite`는
  설치하지 않으면 UNMET OPTIONAL로만 남는다.
- 템플릿으로 한 확인(라우터 브랜치 `b0b08af`의 express 템플릿을 사용자처럼 복사해 npm에서 설치, 라우터
  [manual-checks](./docs/router/manual-checks/README.md) `PUBLISHED=1`): `@lithent/router` 0.1.0·`lithent` 1.27.1·`lithent-concurrent` 0.3.1·
  `@lithent/lithent-vite` 0.5.0·`@lithent/hmr-parser` 0.3.0이 모두 registry에서 설치됐고(router integrity가 위와 같다), Vite 8.4.1로
  빌드·실행된다. M-5(라우트 청크, 개발 서버의 라우트 모듈 HMR) 15/15, M-1 13/13·M-2·M-3·M-9 29/29를 두 코어에서 통과했다.
  M-8 자체(`npx create-lithent`로 main의 템플릿)는 ③ 템플릿 PR 병합 뒤에 한다.

- 첫 버전이라 0.1.0이다. 자리 표시 `0.0.0`(deprecated)이 npm에 있고 정책 baseline이 `0.0.0`이라 릴리스 계획이 0.1.0을 고른다
  (아래 "새 패키지의 첫 발행", DESIGN DC-27).
- peer `lithent ^1.27.1` — 이동마다 루트 Layout을 다시 그리므로 1.27.1의 입력값 수정(DC-24)이 필요하다. 선택 peer `vite ^8`
  (`@lithent/router/vite`만 쓴다). 대표 앱 묶음 brotli 5,981 / 6,000B(DC-15, `pnpm size`가 검사).
- 들어간 것: `packages/router`, 설계 기록 `docs/router`·`experiments/`, 워크스페이스 연결(빌드·`test:dual`의 두 코어 라우터 테스트·
  CI의 9번째 pack 소비자·`ci-build-artifacts`·크기 예산), 정책 baseline `0.0.0`과 `scripts/npm-placeholder.mjs`, 계획 소비자 검사의
  수정 둘(후보 자신의 선택 peer 설치, 타입만 있는 진입점 건너뛰기), 에이전트 스킬의 Routing 절과 `reference/router.md`,
  `SKILL.md`의 버전 치환 수정(1.25.3부터 `{ { VERSION } }`이 그대로 나갔다 — 둘 다 다음 `lithent` 발행에 함께 나간다), 템플릿 셋의
  `@lithent/lithent-vite ^0.5.0`(`^0.4.1`이면 워크스페이스 0.5.0에 링크되지 않는다).
- 빠진 것(③ 템플릿 PR, 이 발행 뒤): basic·express 템플릿의 라우터 이전, 문서 사이트의 가이드 3개(템플릿 코드를 `?raw`로 보여
  준다), 템플릿 E2E·`check-scaffold`·Playwright 설정. `create-lithent`는 main의 템플릿을 내려받으므로, 템플릿이 발행 전의
  `@lithent/router`에 기대면 새 프로젝트의 설치가 실패한다(DESIGN DC-17). 그래서 라우터 README의 가이드 링크는 ③이 병합돼 문서가
  배포될 때까지 열리지 않는다.
- 라우터 브랜치(`claude/laughing-cray-axwyfr`)에서 만들었고, 위에서 뺀 것을 제외한 파일을 main `c2b77da`(4개 패키지 발행 커밋)에서
  만든 `feat/router`로 그대로 옮겼다.

**로컬 준비 검증 (2026-12-03, 후보 커밋 `e5b3dfa`, 깨끗한 작업 트리, `pnpm clean:dist`부터 CI Quality 순서)**:

- 순서와 결과: `pnpm install --frozen-lockfile` → `pnpm clean:dist` → `pnpm build` → `pnpm test:dual` → `pnpm test:fuzz` →
  `pnpm test:toolchain` → release 스크립트 테스트 54개 → 신뢰성 mutation 대조(36개 모두 검출) → `pnpm verify:concurrent` →
  `pnpm verify:release --output-dir artifacts/release` → `pnpm release:plan` → `verify-plan-consumers` → `pnpm size` →
  `pnpm test:e2e`(Chromium) → `ci-build-artifacts create --require-clean`. **모두 통과.**
- `test:dual`: base 628, concurrent 413 + helper 8, 위성(두 코어) helper 79, devHelper 12, ftags 10, ssr 52, element 86(+3 skip)/89·89,
  test 24(+1 skip)/25·25, **라우터 164(base)·164(concurrent)**. `test:fuzz` 4. `test:toolchain`: hmr-parser 41, MDX 6, lithent-vite 7,
  template-parser 194, template-vite 7.
- `verify:release`: **ALL PASS** — 9개 pack. 설치한 라우터가 진입점 6개를 ESM·CommonJS로 불러오고(같은 export), 설치된 `lithent`로
  서버 렌더와 `node:http`, Node16·NodeNext 타입 검사(`skipLibCheck: false`), README의 data mode 예시와 가상 라우트 타입이 컴파일된다.
  발행 없음.
- `release:plan`: 후보 **1개 `@lithent/router` 0.1.0** (`version-increased-and-unpublished`), 나머지 8개 already-published.
  `verify-plan-consumers`: `@lithent/router@0.1.0` PASS (선택 archive + registry 의존성 — `lithent` 1.27.1과 선택 peer `vite`를 npm에서).
- `pnpm size`: base 4,859 / 4,900B, Concurrent 6,997 / 9,000B, element 968 / 1,000B, **라우터 5,981 / 6,000B**.
- `test:e2e`(Chromium): 113 통과(main과 같은 수 — 템플릿 E2E는 ③에 들어간다). 로그의 "Transform failed"는 hmr-storm 시나리오가 일부러 만든 문법 오류다.
- `ci-build-artifacts create --require-clean`: 741개 파일을 `e5b3dfa`(dirty=false)에 묶음(`packages/router/dist` 포함).
- 환경 차이: Node 22.23.5라 `pnpm_config_runtime_on_fail=ignore`, npm을 쓰는 검사에 `npm_config_force=true`, mutation 대조는
  `--experimental-test-isolation=none`으로만 바꾼 임시 사본으로 돌렸다. Node 24.22.1과 Firefox·WebKit은 PR CI에서 확인한다.
- 라우터 브랜치에서 템플릿까지 넣고 한 확인: 수동 점검 M-1~M-7·M-9(라우터 [MANUAL](./docs/router/MANUAL_TEST_CHECKLIST.md)),
  템플릿 E2E와 `check:scaffold`(두 코어). M-8(발행된 패키지로)은 ③ 뒤에 한다.

**발행 순서 (사용자)**:

1. PR 검사가 통과하면, 병합 **직전에** npmjs.com의 `@lithent/router` → Settings → Trusted publishing에서 GitHub owner
   **superlucky84**, repository **lithent**, workflow **ci.yml**, environment **npm**으로 설정하고 직접 publish를 허용한다
   (아래 "새 패키지의 첫 발행" 4).
2. merge commit으로 병합하고 **2일 안에** main을 대상으로 Validate를 수동 실행한다. run의 head SHA가 병합 커밋인지 확인한다.
3. npm의 0.1.0·provenance·registry integrity, 태그 `@lithent/router@0.1.0`을 확인해야 발행 완료로 기록한다. 이 절은 배포 계획이며
   완료 기록이 아니다.

## lithent 1.27.1 / lithent-concurrent 0.3.1 / @lithent/hmr-parser 0.3.0 / @lithent/lithent-vite 0.5.0 릴리스

2026-12-03 사용자 요청으로 라우터 작업에서 나온 패키지 수정을 라우터보다 먼저 배포한다(라우터 [DESIGN](./docs/router/DESIGN.md)
DC-27, [IMPLEMENT](./docs/router/IMPLEMENT.md) Phase 12의 PR 나누기 A). 대상은 **4개**이고, 변경 내용은
[CHANGELOG](./CHANGELOG.md#2026-12-03)의 2026-12-03 두 항목에 기록한다.

**발행 기록 (2026-12-03)**: main `c2b77da`(PR #144 병합)에서 Validate run
[47070225544](https://github.com/superlucky84/lithent/actions/runs/47070225544)으로 발행했다. 실패한 job을 한 번 재실행했다.

- 1차 시도(08:50 UTC): Quality·Chromium·Firefox는 통과, WebKit E2E에서 `e2e/parent-retention.spec.ts`의 concurrent 경우 하나가
  실패했다(`requestGC` 두 번 뒤 살아 있는 이전 `span`·fragment가 기대 1개, 실제 3개). CI 게이트가 실패해 발행 job은 건너뛰었다
  (아무것도 올라가지 않음). 같은 테스트가 1.26.1 발행 run [45940178728](https://github.com/superlucky84/lithent/actions/runs/45940178728)
  (2026-11-27)에서도 WebKit에서 같은 식으로(4개) 실패해 재실행했다. 이 릴리스와 무관한 GC 시점 문제로 보이며, 이슈
  [#145](https://github.com/superlucky84/lithent/issues/145)로 등록했다.
- 2차 시도(실패 job 재실행, 09:03): WebKit 통과 → CI → 발행 job이 네 패키지를 OIDC·provenance로 순서대로 올렸다(등록소 시각
  `lithent` 1.27.1 09:12:24, `lithent-concurrent` 0.3.1 09:16:43, `@lithent/hmr-parser` 0.3.0 09:21:05, `@lithent/lithent-vite` 0.5.0
  09:26:28 UTC, 발행 job 18분). 기록 job이 태그 4개(`lithent@1.27.1`, `lithent-concurrent@0.3.1`, `@lithent/hmr-parser@0.3.0`,
  `@lithent/lithent-vite@0.5.0`)를 `c2b77da`에 만들고 문서 배포([47076155737](https://github.com/superlucky84/lithent/actions/runs/47076155737),
  성공)를 요청했다.
- npm `latest`가 네 패키지 모두 새 버전이다. 병합 push로 돈 run [47059991963](https://github.com/superlucky84/lithent/actions/runs/47059991963)은
  검증만 했다(통과).

발행 뒤 확인 (2026-12-03, npm에 올라간 패키지로, 라우터 브랜치에서):

- `npm pack`으로 받은 네 tarball의 sha512·sha1이 등록소의 `dist.integrity`·`dist.shasum`과 같다: `lithent` 1.27.1(958,758B, 파일 604개,
  `sha512-x6bUGkPa…84Jv/w==`), `lithent-concurrent` 0.3.1(244,281B, 92개), `@lithent/hmr-parser` 0.3.0(1,421,872B, 54개),
  `@lithent/lithent-vite` 0.5.0(17,912B, 21개). lithent-vite의 의존성은 `@lithent/hmr-parser` `0.3.0`(정확한 버전)이다.
- 빈 디렉터리에 1.27.1·0.3.1을 설치하고 jsdom에서 부모를 다시 그렸다(두 코어, ESM·CJS 각각): `value` 없는 입력란은 입력한 값,
  checkbox는 `"on"`, `value={0}`은 `"0"`을 지키고, 제어 입력은 사용자가 바꾼 값을 버리고 `value`로 돌아간다. 같은 스크립트를
  1.27.0·0.3.0으로 돌리면 앞의 셋이 모두 `""`가 된다(음성 대조).
- 설치된 `@lithent/lithent-vite` 0.5.0으로 Vite 8.4.1 개발 서버의 변환을 확인했다: 앱 파일은 HMR 코드를 받고, `node_modules` 안 파일과
  프로젝트 루트 밖 파일은 받지 않는다. `api.lithentHmr`로 `loader`를 맡는 플러그인을 두면 그 라우트 파일에서 `loader`가 export
  검사에서 빠지고(`["loader"].includes(name)`) 플러그인 코드가 붙는다. 0.4.2(+hmr-parser 0.2.6)는 `node_modules`·루트 밖 파일도
  변환하고 플러그인 API를 쓰지 않는다(음성 대조).
- 설치된 `dist/lithent.umd.js`·`dist/lithentConcurrent.umd.js`의 brotli는 4,859B·6,997B로 `pnpm size`와 같다. 설치된
  `lithent-agent-addon.md`와 `dist/skills/lithent/constraints/*.md`·`examples/*.md`는 `1.27.1`이다.
- 관찰(이 릴리스와 무관, 기존 문제): 설치된 `dist/skills/lithent/SKILL.md`의 머리말이 `version: { { VERSION } }` 그대로다.
  2026-10-26 `95d6faf`에서 원본의 `{{VERSION}}`이 `{ { VERSION } }`로 정리된 뒤 `scripts/build-skills.js`의 치환
  (`/{{VERSION}}/`)에 걸리지 않는다. 1.27.0과 1.26.2 패키지도 같다(1.25.3부터). `@lithent/router` 0.1.0 PR에서 고쳤다 — 두 형태를
  모두 바꾸고 남은 자리 표시자가 있으면 빌드가 실패한다. 다음 `lithent` 발행부터 나간다.

- `lithent` 1.27.0 → 1.27.1, `lithent-concurrent` 0.3.0 → 0.3.1: 다시 그릴 때 `value` prop이 없는 `<input>`을 비우던 문제를 두
  코어에서 고친다(라우터 DC-24). 공개 API가 같아 패치다. base brotli 4,845 → 4,859B(+14B, guard 4,900B), concurrent 6,974 → 6,997B(+23B).
- `@lithent/hmr-parser` 0.2.6 → 0.3.0, `@lithent/lithent-vite` 0.4.2 → 0.5.0: HMR 변환이 `node_modules`와 프로젝트 밖 파일을
  건드리지 않고(`include`로 더할 수 있음, 라우터 DC-23), 다른 플러그인이 `api.lithentHmr`로 모듈의 export를 맡을 수 있다
  (hmr-parser `ignoredExports`, 라우터 DC-25). 새 옵션과 기본값 변경이라 0.x minor다. lithent-vite는 `workspace:*`라 0.3.0에 고정된다.
- 라우터 브랜치(`claude/laughing-cray-axwyfr`)의 위 수정 코드·테스트·README 파일 13개를 main `6e16815`(1.27.0 발행 커밋)에서 만든
  `fix/input-value-and-route-module-hmr`로 그대로 옮겼다. 주석의 라우터 문서 참조도 그대로 두어, 나중에 라우터 브랜치에 main을
  합칠 때 같은 내용이 되게 했다.
- `@lithent/router`와 생성 템플릿은 이 릴리스에 없다. 다음 PR이 라우터(`lithent` peer `^1.27.1`)를, 그다음 PR이 템플릿을 옮긴다.
- 공식 벤치마크는 돌리지 않았다. 바뀐 경로는 `<input>` 갱신 한 곳의 조건 하나다.

**로컬 준비 검증 (2026-12-03, 후보 커밋 `4259c8a`, 깨끗한 작업 트리, `pnpm clean:dist`부터 CI Quality 순서)**:

- 순서와 결과: `pnpm install --frozen-lockfile` → `pnpm clean:dist` → `pnpm build` → `pnpm test:dual` → `pnpm test:fuzz` →
  `pnpm test:toolchain` → release 스크립트 테스트 50개 → 신뢰성 mutation 대조(36개 모두 검출) → `pnpm verify:concurrent` →
  `pnpm verify:release --output-dir artifacts/release` → `pnpm release:plan` → `verify-plan-consumers` → `pnpm size` →
  `pnpm test:e2e`(Chromium) → `ci-build-artifacts create --require-clean`. **모두 통과.**
- `test:dual`: base 628, concurrent 413 + helper 8, 위성 — base에서 helper 79, devHelper 12, ftags 10, ssr 52, element 86(+3 skip)/89,
  test 24(+1 skip)/25; concurrent에서 helper 79, devHelper 12, ftags 10, ssr 52, element 89, test 25. `test:fuzz` 4.
  `test:toolchain`: hmr-parser 41, MDX 6, lithent-vite 7, template-parser 194, template-vite 7.
- `verify:release`: **ALL PASS** — 8개 pack, 격리 설치 소비자가 공개 경로 12개를 ESM·CommonJS로 불러오고 엄격 타입 검사 통과. 발행 없음.
- `release:plan`: 후보 **4개** — `lithent` 1.27.1, `lithent-concurrent` 0.3.1, `@lithent/hmr-parser` 0.3.0, `@lithent/lithent-vite` 0.5.0
  (모두 `version-increased-and-unpublished`, 이 순서로 발행), 나머지 4개 already-published.
  `verify-plan-consumers`: 4개 모두 PASS (선택 archive + registry 의존성).
- `pnpm size`: base 4,859 / 4,900B, Concurrent 6,997 / 9,000B, element 968 / 1,000B.
- `test:e2e`(Chromium): 113 통과. 로그의 "Transform failed"는 hmr-storm 시나리오가 일부러 만든 문법 오류다.
- `ci-build-artifacts create --require-clean`: 677개 파일을 `4259c8a`(dirty=false)에 묶음.
- 환경 차이: Node 22.23.5라 `pnpm_config_runtime_on_fail=ignore`, npm을 쓰는 검사에 `npm_config_force=true`, mutation 대조는
  `--experimental-test-isolation=none`으로만 바꾼 임시 사본으로 돌렸다. Node 24.22.1과 Firefox·WebKit은 PR CI에서 확인한다.
- 라우터 브랜치에서 같은 코드로 한 확인: 두 코어의 input 회귀 테스트(고치기 전 7개 중 5개 실패), 개발 서버에서 라우트 모듈 수정이
  새로고침 없이 반영됨(라우터 MANUAL M-5), 저장소 안 템플릿 개발 서버의 hydration(DC-23).

PR 검사가 통과하면 merge commit으로 main에 병합하고, 아래 **CI 발행 절차**에 따라 main을 대상으로 Validate를 수동 실행한다.
네 패키지 모두 직전 버전을 이 절차(Trusted Publisher)로 발행했다. npm의 네 버전·registry integrity·동일 발행 SHA의 태그와 문서 배포를
확인해야 발행 완료로 기록한다. 위 발행 기록과 발행 뒤 확인이 그 기록이다.

## lithent 1.26.2 릴리스

2026-11-29 사용자 요청으로 base 코어의 컴포넌트 오류 뒤 회복([docs/render-error-recovery](./docs/render-error-recovery/REQUIREMENTS.md))을
배포한다. 대상은 **`lithent` 1.26.1 → 1.26.2 하나**다. 변경 내용은 [CHANGELOG](./CHANGELOG.md#2026-11-29)의 "lithent 1.26.2"에 기록한다.

**발행 기록 (2026-11-29)**: main `58db772`(PR #142 병합)에서 Validate run
[46255781562](https://github.com/superlucky84/lithent/actions/runs/46255781562)으로 발행했다. 첫 시도에서 모든 job이 통과했다.

- Quality → Browser(chromium·firefox·webkit) E2E → CI 게이트 → 발행 job이 `lithent` 1.26.2를 OIDC로 올렸다(등록소 시각 11:20:49 UTC).
  기록 job이 `lithent@1.26.2` 태그를 `58db772`에 만들고 문서 배포
  ([46256835028](https://github.com/superlucky84/lithent/actions/runs/46256835028), 성공)를 요청했다.
- npm `latest`가 1.26.2다. `lithent-concurrent`의 `latest`는 0.2.8 그대로다.
- 그 전의 수동 Validate run [46253810074](https://github.com/superlucky84/lithent/actions/runs/46253810074)(10:44)는 PR #142 병합(10:58)
  전이라 main `ead8b2e`에서 돌았다. 그 커밋의 `lithent` 1.26.1은 이미 발행돼 있어 올릴 버전이 없었다. 병합 push로 돈 run
  [46254894783](https://github.com/superlucky84/lithent/actions/runs/46254894783)은 push라서 검증만 하고 발행·태그 job을 건너뛴다.
  그래서 병합 뒤 다시 수동 실행했다(위 run). 아래 **CI 발행 절차**에 이 확인을 적었다.

발행 뒤 확인 (2026-11-29, npm에 올라간 패키지로):

- `npm pack lithent@1.26.2`로 받은 tarball(455,558B)의 sha512·sha1이 등록소의 `dist.integrity`(`sha512-tZW7oxWo…qDgAg==`)·
  `dist.shasum`(`517c29d0…f677`)과 같다. 파일 584개.
- 빈 디렉터리에 `npm install lithent@1.26.2`를 설치하고 V1~V4 재현 스크립트(`experiments/render-error-recovery/variants.mjs`,
  jsdom을 찾는 경로만 바꾼 사본)를 `dist/lithent.mjs`와 `dist/lithent.cjs`로 돌렸다: 네 경우 모두 오류가 한 번 보고되고
  원인을 없앤 뒤 갱신(`n=1`), 내부 `reading 'type'` 오류 없음, V4에서 화면에 남은 컴포넌트의 정리 미실행. 같은 스크립트를
  `lithent@1.26.1`로 돌리면 V2가 멈추고(`reading 'type'` 두 번, `n=0`) V4의 정리가 실행된다(음성 대조).
- 설치된 `dist/lithent.umd.js`를 Chromium(Playwright)에 올려 V2를 돌렸다: 1.26.2는 회복, 1.26.1은 위와 같이 멈춘다.
  그 파일의 brotli(quality 11)는 4,880B로 `pnpm size`와 같다.
- 설치된 `package.json` 설명이 "~4.9KB core", `dist/skills/lithent/SKILL.md`·`constraints/*.md`·`lithent-agent-addon.md`가
  `1.26.2`다. (정정 2026-12-03: `SKILL.md`의 머리말은 `version: { { VERSION } }` 그대로였다. 위 1.27.1 "발행 뒤 확인"의 관찰.)
- 문서 사이트(`https://superlucky84.github.io/lithent/`)가 "~4.9KB core"를 보여 준다.

- 공개 API와 정상 경로 동작이 같아 패치 버전이다. 부모 갱신 중 자식이 throw하면 앱이 영영 멈추던 문제와, 실패한 갱신이 화면에 남은
  컴포넌트를 정리하던 문제를 고친다. base brotli 4,774 → 4,880B, 크기 guard 4,800 → 4,900B, 문구 "~4.9KB"(DESIGN DC-4).
- `lithent-concurrent`는 0.2.8을 유지한다. 이미 오류 뒤 회복하고, 바뀐 공유 코드는 `src/types`의 선택 필드 하나다.
- 라우터 작업과 같은 브랜치(`claude/laughing-cray-axwyfr`)에서 진행했지만 코어 수정과 그 문서·측정 기록만 `fix/render-error-recovery`로
  옮겼다(DESIGN DC-3). 처음엔 main `72222f3`에서 만들었는데, main이 `ead8b2e`(PR #139·#140)로 나아가 있고 그 커밋에서 1.26.1이
  2026-11-27에 발행돼 있어(태그 `lithent@1.26.1`) 그 위로 rebase하고 1.26.2로 했다. #139·#140은 코어 수정 파일을 건드리지 않는다.
  CHANGELOG의 1.26.1 항목은 "Unreleased" 아래 남아 있어서 npm 발행일 `2026-11-27`로 옮겼다.
- 성능(Mac 공식 러너, 기준 `a52e545` — 코어는 main `ead8b2e`와 같다): 가중 전체 +0.07% [−0.98, +1.08], replace1k +0.17%, 가중 script +1.5%
  ([docs/benchmark/RENDER_ERROR_RECOVERY_OFFICIAL_RESULTS.md](./docs/benchmark/RENDER_ERROR_RECOVERY_OFFICIAL_RESULTS.md)).

**로컬 준비 검증 (2026-11-29, 후보 커밋 `98abec0`, 깨끗한 작업 트리, `pnpm clean:dist`부터 CI Quality 순서)**:

- 순서와 결과: `pnpm install --frozen-lockfile` → `pnpm clean:dist` → `pnpm build` → `pnpm test:dual` → `pnpm test:fuzz` →
  `pnpm test:toolchain` → release 스크립트 테스트 50개 → 신뢰성 mutation 대조(36개 모두 검출) → `pnpm verify:concurrent` →
  `pnpm verify:release --output-dir artifacts/release` → `pnpm release:plan` → `verify-plan-consumers` → `pnpm size` →
  `pnpm test:e2e`(Chromium) → `ci-build-artifacts create --require-clean`. **모두 통과.**
- `test:dual`: base 520, concurrent 398 + helper 8, 위성(두 코어) helper 51, devHelper 12, ftags 10, ssr 31, element 86(+3 skip)/89,
  test 24(+1 skip)/25. `test:fuzz` 4. `test:toolchain`: hmr-parser 38, MDX 6, lithent-vite 5, template-parser 126, template-vite 5.
- `verify:release`: **ALL PASS** — 8개 pack, 격리 설치 소비자가 공개 경로 12개를 불러오고 엄격 타입 검사 통과. 발행 없음.
- `release:plan`: 후보 **1개 `lithent` 1.26.2** (`version-increased-and-unpublished`), 나머지 7개 already-published.
  `verify-plan-consumers`: `lithent@1.26.2` PASS.
- `pnpm size`: base 4,880 / 4,900B, Concurrent 6,690 / 9,000B, element 968 / 1,000B.
- `test:e2e`(Chromium): 113 통과. 로그의 "Transform failed"는 hmr-storm 시나리오가 일부러 만든 문법 오류다.
- `ci-build-artifacts create --require-clean`: 657개 파일을 `98abec0`(dirty=false)에 묶음.
- 처음 실행(rebase 전 `c9f2397`, 1.26.1)에서 `release:plan`이 `lithent` 1.26.1을 already-published로 보여 main이 앞서 있음을 알았다.
  위의 rebase와 1.26.2가 그 결과다.
- 환경 차이: Node 22.23.5라 `pnpm_config_runtime_on_fail=ignore`, npm을 쓰는 검사에 `npm_config_force=true`, mutation 대조는
  `--experimental-test-isolation=none`과 저장소 절대 경로만 바꾼 임시 사본으로 돌렸다. Node 24.22.1과 Firefox·WebKit은 PR CI에서 확인한다.
- 수동 확인([render-error-recovery MANUAL](./docs/render-error-recovery/MANUAL_TEST_CHECKLIST.md)): M-1을 Chromium에서 빌드된 두 코어로
  확인했다(같은 결과, V2 회복, 내부 `reading 'type'` 오류 없음). Firefox·WebKit의 M-1과 M-2(템플릿 앱)는 하지 않은 채
  사용자가 발행을 정했다. 발행 run의 Firefox·WebKit E2E는 통과했지만 V1~V4 시나리오는 E2E에 없다.

PR 검사가 통과하면 merge commit으로 main에 병합하고, 아래 **CI 발행 절차**에 따라 main을 대상으로 Validate를 수동 실행한다.
npm의 1.26.2·registry integrity·동일 발행 SHA의 태그와 문서 배포를 확인해야 발행 완료로 기록한다. 위 발행 기록과 발행 뒤 확인이 그 기록이다.

## lithent 1.26.0 릴리스

2026-11-20 사용자 요청으로 컴포넌트 테스트 유틸 `lithent/test`([docs/test-utils](./docs/test-utils/REQUIREMENTS.md))를 배포한다.
대상은 **`lithent` 1.25.12 → 1.26.0 하나**다. 변경 내용은 [CHANGELOG](./CHANGELOG.md#2026-11-20)의 "lithent 1.26.0"에 기록한다.

**발행 기록 (2026-11-20)**: main `b54223a`(PR #134 병합)에서 Validate run
[44788187378](https://github.com/superlucky84/lithent/actions/runs/44788187378)으로 발행했다.

- 1차 시도: Browser (firefox)의 `playwright install --with-deps firefox`가 Ubuntu 패키지 미러가 느려 18분 걸렸고, 이어진
  E2E가 job 제한(20분)에 걸려 취소됐다. CI 게이트가 "browser: cancelled"로 실패해 발행 job은 건너뛰었다(아무것도 올라가지 않음).
  같은 날 PR #134의 WebKit job도 같은 원인(테스트 시작 전 패키지 내려받기)으로 취소됐다.
- 2차 시도: 실패 job 재실행. Firefox E2E 통과 뒤 발행 job이 `lithent` 1.26.0을 OIDC로 올렸다(등록소 시각 18:29:41 UTC).
  기록 job이 `lithent@1.26.0` 태그를 `b54223a`에 만들고 문서 배포
  ([44793398913](https://github.com/superlucky84/lithent/actions/runs/44793398913), 성공)를 요청했다.
- npm `latest`가 1.26.0이다. 15분 확인 창 안에 바로 보였다(1.25.12 때의 "Validating" 지연 없음).
- 후속 조치: 브라우저 job이 `--with-deps`가 받는 Ubuntu 패키지(.deb)를 `actions/cache`에 보관하고, apt가 그 디렉터리로
  내려받고 거기서 설치하도록 바꿨다(`Dir::Cache::Archives`). 캐시가 있는 실행은 없던 패키지만 받는다. 캐시 키는 runner
  이미지·브라우저·Playwright 버전이고, `apt-get autoclean`으로 더 이상 받을 수 없는 판은 버린다. 설치 단계에 25분, job에
  35분 제한을 둬 캐시가 없는 날 느린 미러에서도 테스트까지 갈 여유를 둔다. `scripts/tests/release-workflow.test.mjs`가
  복원→설치→저장→테스트 순서와 apt 설정을 확인한다.

발행 뒤 확인 (2026-11-20, npm에 올라간 패키지로):

- `npx create-lithent@0.5.0 m4-spa --template spa` → `lithent@1.26.0`, `@types/node ^22.12.0`(#133 템플릿). 문서의
  `npm install --save-dev vitest jsdom @testing-library/dom`이 충돌 없이 설치(vitest 5.1.1, jsdom 31.0.1). Testing 가이드의
  예시와 템플릿 `Counters` 테스트 3개 통과, `tsc --noEmit` 통과 — [test-utils MANUAL M-4](./docs/test-utils/MANUAL_TEST_CHECKLIST.md).
- 설치된 패키지의 `dist/skills/lithent/reference/test.md`가 `version: 1.26.0`, `SKILL.md`·`lithent-agent-addon.md`에
  `lithent/test` 안내가 있다.
- 문서 사이트에 Testing 가이드(`#/guide/testing`)가 올라가 있다.
- 템플릿의 `lithent ^1.25.12` 범위는 그대로 둔다. 새 설치는 1.26.0을 받고, 템플릿 자체는 `lithent/test`를 쓰지 않는다.

- 새 공개 하위 경로(`exports["./test"]`)를 더하므로 minor를 올린다. 코어 소스와 크기는 그대로다(base brotli 4,774B).
- `lithent-concurrent`는 0.2.8을 유지한다. sourcePaths(`src/`, `lithentConcurrent/`)가 바뀌지 않았고, `lithent/test`는
  bare `lithent`를 import하므로 `lithent`를 `lithent-concurrent`로 alias한 앱에서도 concurrent 스케줄러를 기다린다
  (`test:satellites:concurrent`로 확인).
- `create-lithent`는 발행하지 않는다. SPA·위젯 템플릿의 `@types/node`를 `^22.12.0`으로 올렸지만(#133) 템플릿은
  패키지에 들어가지 않고 main에서 내려받는다. release plan의 "Source paths changed" 안내는 이 때문이며 예상된 것이다.
- 패키지에 함께 들어가는 것: `test/dist`(ESM·CJS·`.d.ts`·`.d.cts`), `test/README.md`, 에이전트 스킬의 Testing 절과
  `reference/test.md`, `lithent-agent-addon.md`의 테스트 규칙.
- 생성 템플릿은 `lithent ^1.25.12`라 새 프로젝트는 발행 뒤 1.26.0을 받는다. 템플릿 범위는 올리지 않는다
  (템플릿 자체는 `lithent/test`를 쓰지 않는다).

**로컬 준비 검증 (2026-11-20, 후보 커밋 `ceac992`, 깨끗한 작업 트리, `pnpm clean:dist`부터 CI Quality 순서)**:

- 순서와 결과: `pnpm clean:dist` → `pnpm build` → `pnpm test:dual` → `pnpm test:toolchain` → release 스크립트 테스트 49개 →
  신뢰성 mutation 대조(Node 22용으로 `--experimental-test-isolation=none`만 바꾼 임시 사본, 모두 검출) →
  `pnpm verify:concurrent` → `pnpm verify:release --output-dir artifacts/release` → `pnpm release:plan` →
  `verify-plan-consumers` → `pnpm size` → `ci-build-artifacts create --require-clean`. **모두 통과.**
- `test:dual`: base 511, concurrent 390 + helper 8, 위성(두 코어) helper 51, devHelper 12, ftags 10, ssr 30,
  element 86(+3 skip)/89, **test 24(+1 skip)/25**. `test:toolchain`: hmr-parser 38, MDX 6, lithent-vite 5,
  template-parser 126, template-vite 5.
- `verify:release`: **ALL PASS** — 8개 pack, 격리 설치 소비자가 공개 경로 12개(`lithent/test` 포함)를 ESM·CommonJS로 불러오고,
  Bundler·Node16·NodeNext 엄격 타입 검사 통과. 발행 없음.
- `release:plan`: 후보 **1개 `lithent` 1.26.0** (`version-increased-and-unpublished`), 나머지 7개 already-published.
  1.25.12 발행 커밋 `ac690e9`를 비교 기준으로 준 실행에서 "create-lithent: Source paths changed but this version will not be
  published"(템플릿 4개 파일, #130·#133) — 위에 적은 대로 예상된 안내다.
- `verify-plan-consumers`: `lithent@1.26.0` PASS (선택 archive + registry 의존성).
- `pnpm size`: base 4,774 / 4,800B, Concurrent 6,690 / 9,000B, element 968 / 1,000B — 변화 없음.
- `ci-build-artifacts create --require-clean`: 649개 파일을 `ceac992`(dirty=false)에 묶음.
- 처음 실행에서 `verify:release`가 "Release output directory must be empty"로 멈췄다. 이전 릴리스 때의
  `artifacts/release`가 남아 있었기 때문이다(CI는 빈 디렉터리에서 시작한다). 비우고 뒤의 네 단계를 같은 빌드로 다시 돌렸다.
- 환경 차이: Node 22.23.5라 `pnpm_config_runtime_on_fail=ignore`, npm을 쓰는 검사에 `npm_config_force=true`.
  Node 24.22.1과 Firefox·WebKit은 PR #133 CI에서 같은 코드(버전 번호·문서 제외)로 통과했고, 이 PR의 CI에서 다시 확인한다.

PR 검사가 통과하면 merge commit으로 main에 병합하고, 아래 **CI 발행 절차**에 따라 main을 대상으로 Validate를 수동 실행한다.
npm의 1.26.0·registry integrity·동일 발행 SHA의 태그와 문서 배포를 확인해야 발행 완료로 기록한다. 이 절은 배포 계획이며 완료 기록이 아니다.

## lithent 1.25.12 / lithent-concurrent 0.2.8 / create-lithent 0.5.0 / @lithent/hmr-parser 0.2.6 / @lithent/lithent-vite 0.4.1 릴리스

2026-11-20 사용자 요청으로 개발 모드 HMR 수정 두 건과 `create-lithent`의 위젯 템플릿을 배포한다. 변경 내용은 [CHANGELOG](./CHANGELOG.md#2026-11-20)에 기록한다.

| 패키지                  | 이전 → 배포 버전  | 변경                                                                                     | 근거 문서                                                   |
| ----------------------- | ----------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `lithent`               | 1.25.11 → 1.25.12 | `<html>` 루트를 반복 교체해도 페이지가 남는다                                            | [hmr-root-remount](./docs/hmr-root-remount/REQUIREMENTS.md) |
| `lithent-concurrent`    | 0.2.7 → 0.2.8     | 같은 수정 (Concurrent 자체 `render.ts`)                                                  | 같음                                                        |
| `create-lithent`        | 0.4.1 → 0.5.0     | `widget` 템플릿, `--template ssr\|spa\|widget`, 패키지에서 SPA 템플릿 컴파일 산출물 제거 | [widget-template](./docs/widget-template/README.md)         |
| `@lithent/hmr-parser`   | 0.2.5 → 0.2.6     | 컴포넌트 없는 모듈의 수정이 importer로 전파된다                                          | [hmr-propagation](./docs/hmr-propagation/REQUIREMENTS.md)   |
| `@lithent/lithent-vite` | 0.4.0 → 0.4.1     | 코드 변경 없음. 새 hmr-parser를 의존한다                                                 | 같음                                                        |

- 코어와 플러그인은 공개 API가 같고 동작 수정이라 패치 버전이다(`create-lithent`는 아래).
- 두 코어는 각자의 `render.ts`를 고쳤으므로 함께 올린다. base brotli 4,774B(예산 4,800B), Concurrent 6,690B.
- `@lithent/lithent-vite`는 `@lithent/hmr-parser`를 `workspace:*`로 의존하고 pack에서 정확한 버전으로 고정된다
  (0.4.0은 `0.2.5`). hmr-parser만 올리면 기존 사용자에게 닿지 않아 함께 올린다. pack된 0.4.1은 `0.2.6`을 가리킨다.
- 생성 템플릿은 `lithent ^1.25.10`, `@lithent/lithent-vite ^0.4.0`이라 새 프로젝트는 발행 뒤 새 버전을 받는다.
  템플릿 범위는 발행 전에 올리지 않는다(main 병합 즉시 템플릿이 쓰이므로 발행 전 설치가 실패한다).
- `create-lithent`는 새 템플릿과 CLI 옵션을 더하므로 0.x 정책에서 minor를 올린다. 생성기는 템플릿을 main에서
  내려받으므로 위젯 템플릿은 병합 즉시 URL(`--template https://github.com/superlucky84/lithent/tree/main/createLithent/widget`)로
  모든 버전에서 쓸 수 있고, 선택지와 `--template widget`은 0.5.0부터다. 0.4.1을 CI로 발행했으므로 Trusted Publisher는
  설정돼 있다.

**발행 기록 (2026-11-20)**: main `ac690e9`(PR #129 병합)에서 Validate run
[44709005133](https://github.com/superlucky84/lithent/actions/runs/44709005133)으로 발행했다.

- 1차 시도: Browser (webkit)의 `e2e/parent-retention.spec.ts`(base, GC 뒤 `WeakRef` 회수 수)가 실패해 발행이 막혔다.
  1.25.10 때와 같은 테스트이며 실패 잡 재실행에서 통과했다. 새 HMR·위젯 스펙은 모든 브라우저 실행에서 통과했다.
- 2차 시도: `lithent` 1.25.12 업로드는 받아들여졌지만(`npm publish` 성공) npm이 이 버전을 "Validating" 상태로
  약 8분 30초 두었다. 5분 확인 창을 넘겨 `unconfirmed`로 멈췄고, 나머지 4개는 시도하지 않았다(`pending`).
  기록 job이 등록소에서 같은 integrity를 확인해 `recoveredUnconfirmed`로 `lithent@1.25.12` 태그를 만들고 문서 배포
  ([44712403484](https://github.com/superlucky84/lithent/actions/runs/44712403484), 성공)를 요청했다.
- 3차 시도: 실패 잡 재실행. `lithent`는 already-published-identical로 건너뛰고 `lithent-concurrent`(09:42),
  `create-lithent`(09:46), `@lithent/hmr-parser`(09:48), `@lithent/lithent-vite`(09:50, UTC, 등록소에 보인 시각)를
  발행했다. 다섯 버전의 integrity가 검증한 archive와 같고, 다섯 태그 모두 `ac690e9`에 있다. 다섯 패키지 모두 npm
  `latest`가 새 버전이다. `@lithent/lithent-vite` 0.4.1은 `@lithent/hmr-parser`를 `0.2.6`으로 고정한다.
- 후속 조치: 확인 창을 15분으로 늘리고 발행·기록 job 제한을 90분·30분으로 올렸다(아래 **CI 발행 절차**,
  `scripts/npm-registry.mjs`).

발행 뒤 후속 작업 (2026-11-20, 발행된 패키지로 확인):

- 세 템플릿을 `lithent ^1.25.12`, `@lithent/lithent-vite ^0.4.1`로 올리고 위젯 템플릿의 `include: /\.tsx$/` 우회를 뺐다
  ([hmr-propagation DESIGN DC-4](./docs/hmr-propagation/DESIGN.md)).
- `node scripts/check-templates-fresh.mjs`: 세 템플릿 모두 npm 새 설치(`lithent@1.25.12`)로 빌드 통과, SSR 응답 200/404 통과.
- `npx create-lithent@0.5.0 my-widget --template widget`: main의 위젯 템플릿을 받아 이름을 넣고, 설치·빌드(6.10KB
  brotli)·브라우저 20개 항목 통과. 우회를 뺀 설정에서 컴포넌트 수정은 새로고침 없이, `main.ts`·CSS 수정은 새로고침으로 반영.
- hmr-propagation M-4: 새 SPA에서 store 수정은 importer까지 새로고침 없이, 진입점 수정은 새로고침.
  hmr-root-remount M-3: 새 SSR에서 `src/layout.tsx` 3회 수정 후에도 본문 유지.

**로컬 준비 검증 (2026-11-20, 후보 커밋 `69b1311`, 깨끗한 작업 트리)**:

PR #129의 첫 CI는 Quality의 빌드에서 멈췄다. devHelper 빌드가 테스트를 타입 검사하는데 새 테스트가 아직 빌드되지 않은
`lithent/ssr`을 import했다(TS2307). 로컬에는 ssr dist가 남아 있어 드러나지 않았다. 테스트를 나눈 뒤(`dc80669`)
`pnpm clean:dist`로 모든 dist를 지우고 CI Quality 단계를 순서대로 다시 돌렸다: `pnpm build`, `pnpm test:dual`,
`pnpm test:toolchain`, release 스크립트 테스트 49개, 신뢰성 mutation 대조 44개(Node 22용으로
`--experimental-test-isolation=none`만 바꾼 임시 사본), `pnpm verify:concurrent`, `pnpm verify:release`,
`pnpm release:plan`(후보 5개), `verify-plan-consumers`(5개), `pnpm size`, `ci-build-artifacts create --require-clean`.
모두 통과했다. 아래는 그 전 `69b1311`의 기록이다.

- `pnpm build` 통과(`21d7d89`, 이후 `create-lithent` 버전만 바꾸고 CLI를 다시 빌드).
- `pnpm verify:release --output-dir artifacts/release`: **ALL PASS** (8개 pack, 격리 설치 ESM/CJS 소비자, Node16/NodeNext 엄격 타입,
  도구 5종, 생성기 바이너리). 발행 없음.
- `pnpm release:plan`: 후보 5개, 순서 `lithent → lithent-concurrent → create-lithent → @lithent/hmr-parser → @lithent/lithent-vite`.
  나머지 3개는 already-published. main을 비교 기준으로 준 실행에서 출처 경고 없음.
  (`create-lithent`를 넣기 전 `21d7d89`에서는 "create-lithent: Source paths changed but this version will not be published"가 났다.)
- `node scripts/verify-plan-consumers.mjs`: 후보 5개 모두 PASS (선택 archive + registry 의존성).
- pack된 `create-lithent` 0.5.0에는 CLI의 `dist/*.js`·`.d.ts`만 있고 `dist/basic/`이 없다.
- `pnpm size`, release 스크립트 테스트 49개 통과. 같은 코드에서 `pnpm test:dual`, `pnpm test:toolchain`,
  Chromium E2E 100개, E2E 음성 대조 6개, `pnpm verify:concurrent` 통과(각 문서 IMPLEMENT 참고).
- 환경 차이: 이 환경은 Node 22.23.5라 `pnpm_config_runtime_on_fail=ignore`, 그리고 npm을 쓰는 검사에
  `npm_config_force=true`를 주어 Node 24.22.1 엔진 검사만 넘겼다. Firefox·WebKit E2E는 돌리지 않았다.
  CI(Node 24.22.1, 세 브라우저)에서 다시 확인한다.

PR 검사가 통과하면 merge commit으로 main에 병합하고, 아래 **CI 발행 절차**에 따라 main을 대상으로 Validate를 수동 실행한다.
npm의 다섯 버전·registry integrity·동일 발행 SHA의 태그와 문서 배포를 확인해야 발행 완료로 기록한다. 이 절은 배포 계획이며 완료 기록이 아니다.

## lithent 1.25.11 릴리스

2026-11-13 사용자 요청으로 `lithent/ssr`의 hydration 불일치 수정을 `lithent` 패치로 배포한다.
대상은 **`lithent` 1.25.10 → 1.25.11 하나**이며 `lithent-concurrent`는 0.2.7을 유지한다.
바뀐 곳은 `ssr/src/hydration.ts`뿐이고 코어와 공개 API가 같아 패치 버전을 사용한다.
`lithent-concurrent`의 sourcePaths에는 `ssr/`가 없어 함께 올리지 않는다. 변경 내용은 [CHANGELOG](./CHANGELOG.md#2026-11-13)에 기록한다.
생성 템플릿은 `lithent ^1.25.10`을 요구하므로 새 프로젝트는 발행 뒤 1.25.11을 받는다.

PR 검사가 통과하면 merge commit으로 main에 병합하고, 아래 **CI 발행 절차**에 따라 main을 대상으로 Validate를 수동 실행한다.
npm의 1.25.11·registry integrity·동일 발행 SHA의 태그와 문서 배포를 확인해야 발행 완료로 기록한다. 이 절은 배포 계획이며 완료 기록이 아니다.

## lithent 1.25.10 / lithent-concurrent 0.2.7 릴리스

2026-11-13 사용자 요청(템플릿 후속 과제)으로 JSX 타입 수정([docs/jsx-types](./docs/jsx-types/REQUIREMENTS.md))을 배포한다.
대상은 **`lithent` 1.25.9 → 1.25.10, `lithent-concurrent` 0.2.6 → 0.2.7**이다.
두 코어가 같은 `declare global { namespace JSX }` 블록과 `src/types`를 쓰므로 함께 올린다.
타입만 넓어지고 런타임과 크기가 같아 패치 버전을 사용한다. 변경 내용은 [CHANGELOG](./CHANGELOG.md#2026-11-13)에 기록한다.
Concurrent에는 1.25.9 때 공유 모듈 정리(6,696 → 6,667B)도 함께 들어간다.

**발행 기록 (2026-11-13)**: main `24af1c4`에서 Validate run [43385051585](https://github.com/superlucky84/lithent/actions/runs/43385051585)로 발행했다.

- 1차 시도: Browser (webkit)의 `e2e/parent-retention.spec.ts`(concurrent, GC 뒤 `WeakRef` 회수 수)가 실패해 발행이 막혔다. 실패 잡 재실행에서 통과했다.
- 2차 시도: `lithent` 업로드 뒤 registry 확인 시간이 지나 unconfirmed로 끝났고, `lithent-concurrent` 전에 멈췄다. 기록 job이 `lithent@1.25.10` 태그를 복구했다.
- 3차 시도: 아래 복구 절차대로 실패 잡을 재실행하자 `lithent-concurrent` 0.2.7이 발행됐다.
- 결과: npm `lithent` 1.25.10, `lithent-concurrent` 0.2.7이 올라갔고, 두 태그 모두 `24af1c4`에 있다.

PR 검사가 통과하면 merge commit으로 main에 병합하고, 아래 **CI 발행 절차**에 따라 main을 대상으로 Validate를 수동 실행한다.
npm의 두 버전·registry integrity·동일 발행 SHA의 태그와 문서 배포를 확인해야 발행 완료로 기록한다. 이 절은 배포 계획이며 완료 기록이 아니다.

## create-lithent 0.4.1 릴리스

2026-11-13 사용자 요청으로 생성 템플릿 교체([docs/create-lithent-templates](./docs/create-lithent-templates/REQUIREMENTS.md))를
`create-lithent` 패치로 배포한다. 대상은 **`create-lithent` 0.4.0 → 0.4.1 하나**다.
CLI 코드는 그대로이고 패키지에는 README만 바뀌어 패치 버전을 사용한다. 변경 내용은 [CHANGELOG](./CHANGELOG.md#2026-11-13)에 기록한다.

**발행 기록 (2026-11-13)**: main `ce4392f`에서 Validate run [43377989485](https://github.com/superlucky84/lithent/actions/runs/43377989485)로 발행했다.
npm `create-lithent` 0.4.1, 태그 `create-lithent@0.4.1`(`ce4392f`)을 확인했다.

생성기는 템플릿을 `main`에서 내려받으므로 템플릿 변경은 이 PR([#116](https://github.com/superlucky84/lithent/pull/116))의
병합만으로 0.4.0 사용자에게도 반영된다. 이 릴리스는 npm 페이지의 README와 버전 기록을 맞추기 위한 것이다.
PR 검사가 통과하면 merge commit으로 main에 병합하고, 아래 **CI 발행 절차**에 따라 main을 대상으로 Validate를 수동 실행한다.
npm의 0.4.1·registry integrity·동일 발행 SHA의 태그를 확인해야 발행 완료로 기록한다. 이 절은 배포 계획이며 완료 기록이 아니다.

## 1.25.9 릴리스

2026-11-11 사용자 요청으로 base 코어 크기 축소([docs/bundle-size](./docs/bundle-size/REQUIREMENTS.md))를 `lithent` 패치로 배포한다.
대상은 **`lithent` 1.25.8 → 1.25.9 하나**이며 `lithent-concurrent`는 0.2.6을 유지한다.
동작과 공개 API가 같아 패치 버전을 사용한다. 변경 내용과 측정 한계는 [CHANGELOG](./CHANGELOG.md#2026-11-11)에 기록한다.

Concurrent는 자기 `wDom`·`diff`·`render`·`redraw`를 쓰지만 `src/utils`·`src/hook`의 공유 모듈은 같이 쓴다.
이번 정리 중 공유 모듈에 들어간 것(DESIGN의 DC-7)은 Concurrent를 다시 빌드하면 6,696 → 6,667B로 반영되고 동작은 같다.
사용자 요청이 코어 버전이므로 Concurrent는 올리지 않았다. 다음 Concurrent 릴리스에 함께 들어간다.
release plan은 이 경우 "Source paths changed but this version will not be published" 경고를 낸다.

`perf/core-size` 브랜치의 PR에 버전과 릴리스 기록을 넣었다. PR 검사가 통과하면 merge commit으로 main에 병합하고,
아래 **CI 발행 절차**에 따라 main을 대상으로 Validate를 수동 실행한다. npm의 1.25.9·registry integrity·동일 발행 SHA의
태그와 문서 배포를 확인해야 발행 완료로 기록한다. 이 절은 배포 계획이며 완료 기록이 아니다.

## 1.25.8 릴리스

2026-11-10 사용자 요청으로 DC-29의 코어 개선과 코드 정리를 `lithent` 패치로 배포한다.
대상은 **`lithent` 1.25.7 → 1.25.8 하나**이며 `lithent-concurrent`는 0.2.6을 유지한다.
새 공개 API가 없어 패치 버전을 사용한다. `memo`와 upstream 앱 교체는 보류한 상태다.
변경 내용과 측정 한계는 [CHANGELOG](./CHANGELOG.md#2026-11-10)에 기록한다.

기존 PR [#109](https://github.com/superlucky84/lithent/pull/109)에 버전과 릴리스 기록을 추가한다.
최종 후보를 빌드하고 tarball·선택 발행 계획·소비자를 검증한 뒤 PR 검사가 통과하면
merge commit으로 main에 병합한다. 그다음 아래 **CI 발행 절차**에 따라 main을 대상으로
Validate를 수동 실행한다. npm의 1.25.8·registry integrity·동일 발행 SHA의 태그와
문서 배포를 확인해야 발행 완료로 기록한다. 이 절은 현재 배포 계획이며 완료 기록이 아니다.

앞서 기록한 concurrent element cleanup 테스트 4개 실패는 현재 재현되지 않는다.
`08dc1f0`에서 전체 재빌드 후 `pnpm test:dual`이 1,206개 통과·3개 제외였고,
해당 커밋의 [Validate](https://github.com/superlucky84/lithent/actions/runs/42776662776)도
Quality와 세 브라우저를 모두 통과했다. 당시 로컬 실패 원인은 미확정이며,
릴리스 버전이 들어간 최종 후보는 새 CI에서 다시 검증한다.

## Vite 8 릴리스 준비

`chore/vite8-migration`은 최신 main `933400d`의 cleanup 수정과 공개 패키지
ESM/CJS 경로를 유지하면서 다음 **8개 패키지**를 다음 릴리스 후보로 올린다.
이 절은 배포 준비 기록이며 npm 발행 완료 기록이 아니다.

| 패키지                             | 현재 배포 버전 → 후보 | 변경                                   |
| ---------------------------------- | --------------------- | -------------------------------------- |
| `lithent`                          | 1.25.6 → 1.25.7       | Vite 8로 코어와 포함된 서브패스 재빌드 |
| `lithent-concurrent`               | 0.2.5 → 0.2.6         | Vite 8로 Concurrent 재빌드             |
| `@lithent/hmr-parser`              | 0.2.4 → 0.2.5         | 새 도구로 파서 재빌드                  |
| `@lithent/lithent-template-parser` | 0.1.2 → 0.1.3         | 새 도구로 파서 재빌드                  |
| `@lithent/lithent-template-vite`   | 0.1.2 → 0.2.0         | Vite 8 peer, Oxc 변환과 의존성 스캔    |
| `@lithent/lithent-vite`            | 0.3.5 → 0.4.0         | Vite 8 peer, 혼합 JSX/템플릿 지원      |
| `@lithent/lithent-mdx`             | 0.2.7 → 0.3.0         | Vite 8 peer와 빌드 전환                |
| `create-lithent`                   | 0.3.4 → 0.4.0         | Vite 8 템플릿과 Node 요건 갱신         |

코어 API는 그대로라 패치 버전을 사용한다. Vite 플러그인 3종은 Vite 5 지원을
중단하므로 현재 0.x 정책에서 minor를 올린다. 생성기도 기본 템플릿의 Vite/Node
요건이 바뀌므로 minor를 올린다. private workspace와 root에 포함되는 서브패스는
독립 발행하지 않는다. 기존 런타임 peer 범위는 그대로 호환된다.

두 생성 템플릿은 `lithent ^1.25.7`과 `@lithent/lithent-vite ^0.4.0`을 참조하며,
SSR은 `@lithent/lithent-mdx ^0.3.0`도 사용한다. 내부 `workspace:*` 참조는 pack에서
후보 버전으로 변환된다. release plan의 의존 순서를 따라 파서를 템플릿 플러그인보다,
템플릿 플러그인을 HMR 플러그인보다 먼저 발행한다.

생성기는 main의 템플릿을 내려받는다. 아래 CI 절차의 모든 후보가 registry에 보이는지
확인한 뒤 새 템플릿을 사용할 수 있다. `create-lithent`도 처음 자동 발행하는 후보에
포함되므로 이 패키지의 Trusted Publisher 구성을 배포 전에 확인한다. 이 준비 작업은
PR 생성까지이며, 병합·npm 발행·태그 생성은 수행하지 않는다.

검증과 크기 비교는 [Vite 8 보고서](./docs/benchmark/VITE8_MIGRATION_RESULTS.md),
공개 변경 사항은 [CHANGELOG](./CHANGELOG.md#unreleased--vite-8)에 기록한다.

## CI 발행 절차

사용자 U-17(2026-11-08)에 따라 버전업된 패키지는 **main을 대상으로 Validate를 수동 실행할 때만** 발행한다.
그 run의 Quality·세 브라우저·CI가 모두 성공해야 발행한다(U-10의 검증 조건 유지). main 병합(push)은 같은 검증만 하고 발행·태그 job을 건너뛴다.
같은 파일이 PR에서 이미 세 브라우저를 통과했으면 main push와 발행은 브라우저 테스트를 건너뛰고, 그 실행의 주소를 요약에 적는다(U-18, 설계 DC-33). 확인할 수 없으면 다시 돌린다.
발행하려면 Actions → **Validate** → **Run workflow** → Branch **main**을 실행한다.
릴리스 PR이 **병합된 뒤에** 실행하고, run의 head SHA가 그 병합 커밋인지 확인한다. 병합 전에 실행하면 이전 main에서 돌아 올릴 버전이 없다(1.26.2 때).
후보 계산·실제 tarball/소비자 검증·OIDC 발행 job·성공 태그·root 문서 dispatch를 구현했다.
아래 외부 초기 설정은 아직 적용하지 않았고 이 작업에서 실제 npm 발행도 수행하지 않았다.
정본은 [설계](./docs/reliability/DESIGN.md), 진행/근거는 [IMPLEMENT](./docs/reliability/IMPLEMENT.md)다.

배포할 독립 공개 패키지의 `package.json.version`만 작업자가 올린다.
helper·JSX·SSR·element 등 root 서브패스 변경은 `lithent`, 공유 코어 변경은 root와 Concurrent의 버전을 각각 검토한다.
private workspace와 새로 추가된 공개 패키지는 자동 발행 목록에 들어가지 않는다.
허용 목록과 도입 기준은 [.github/release-policy.json](./.github/release-policy.json)에 있다.
기준과 같은 버전은 도입만으로 발행하지 않고, 더 높은 stable 버전 중 npm에 없는 정확한 버전만 선택한다.
이미 발행된 버전은 제외하며 부분 실패 뒤에도 남은 버전을 찾는다. prerelease는 보류한다.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm verify:release --output-dir artifacts/release
pnpm release:plan
node scripts/verify-plan-consumers.mjs
```

모든 CI 검사도 통과해야 한다. 전체 명령은 [CONTRIBUTING](./CONTRIBUTING.md#pull-request-checks)에 있다.
pack 출력 디렉터리는 비어 있어야 한다. 기존 결과를 확인한 뒤 별도 위치로 옮기고 새로 실행한다.
plan의 선택/제외 사유·의존 순서·소스 소유 경고를 확인한다. 후보 소비자는 선택 archive와 실제 npm 의존성을 설치한다.
`--allow-dirty`는 로컬 후보 계산/소비자 검사에만 쓰며 dirty 결과로 발행할 수 없다.
CI는 같은 run/SHA의 archive·plan·proof를 hash로 묶어 브라우저 job에서 다시 확인한다.

npm Trusted Publishing 운영 준비(미완료):

- 저장소 관리자가 main의 필수 검사 **CI**를 ruleset/branch protection에 등록한다. 발행 CLI는 보호된 main ref를 요구한다.
- GitHub environment **npm**을 만들고 deployment branches를 **main만** 허용한다. 수동 실행 자체가 발행 결정이므로 environment 승인 대기는 추가하지 않는다.
- 발행할 패키지의 소유자가 npm Trusted Publisher를 설정한다: GitHub owner **superlucky84**, repository **lithent**, workflow filename **ci.yml**, environment **npm**. 값은 대소문자까지 일치시킨다.
- Node >=22.14.0, npm CLI >=11.5.1, GitHub-hosted runner를 사용한다. 현재 고정 Node 24.22.1의 npm 11.9.0은 버전 요건을 만족한다.
- 새 publisher에는 직접 `npm publish` action을 허용한다. repository 메타데이터와 provenance의 공개 저장소 주소도 대조한다.
- 신규 Trusted Publisher는 생성 후 2일 이내 첫 발행이 필요하다. 현재 후보 7개부터 설정하며 baseline으로 제외된 `create-lithent`는 실제 버전업/발행 직전에 설정한다. 만료된 연결은 npm에서 다시 등록한다.
- 새 패키지(npm에 아직 없음)는 아래 "새 패키지의 첫 발행"을 따른다. `@lithent/router`는 `0.0.0`을 발행하고 baseline을 내렸다(2026-12-03). 이어서 Trusted Publisher를 설정하고 0.1.0을 CI로 발행했다(2026-12-03, 맨 위 "@lithent/router 0.1.0 릴리스", 라우터 DESIGN DC-27).
- `id-token: write`는 실제 발행 job, 태그/문서에 필요한 쓰기 권한은 별도 후속 job으로 제한한다. 장기 npm 토큰은 추가하지 않는다.
- 발행·기록 job은 의존성 설치 script를 실행하지 않는다. GitHub 쓰기 토큰은 태그/dispatch step에서만 전달한다.
- read-only CI와 위 설정을 확인한 뒤 저장소 Actions variable **NPM_PUBLISH_ENABLED=true**로 최초 활성화한다. 변수가 없거나 false이면 발행/태그 job은 생략하고 검증은 그대로 수행한다. 비활성화하려면 이 값을 false로 바꾼다.
- 변수 활성화 자체는 workflow를 시작하지 않는다. main 대상으로 Validate를 수동 실행하면 모든 검증 뒤 발행한다. main push·PR/fork/다른 ref는 발행할 수 없다.
- 검증한 tarball을 그대로 발행하고 registry integrity로 성공을 확인한다. 실패했다고 이미 발행한 버전을 삭제하거나 덮어쓰지 않는다.
- 성공한 패키지만 해당 발행 SHA에 `<package-name>@<version>` 태그를 만든다. root의 기존 `lithent@<version>` 표기를 유지하며 scoped 이름도 포함한다. 기존 다른 SHA 태그는 덮어쓰지 않는다. GitHub Release는 자동 생성하지 않는다.
- root 성공 뒤 docs.yml을 해당 태그와 release_sha로 명시 dispatch한다. `GITHUB_TOKEN`의 tag push만으로 연쇄 실행되지 않는 제한을 처리한다. dispatch 접수와 실제 사이트 배포 성공은 별도로 확인한다. 기존 docs의 main/tag/수동 trigger는 유지한다.
  root `package.json`을 바꾼 main 병합은 발행 전에 docs.yml을 먼저 실행할 수 있다. 수동 발행 run의 root 성공 뒤 dispatch가 다시 배포한다.

실행·실패 복구:

- Quality·Chromium/Firefox/WebKit·CI가 모두 성공해야 publish를 시작한다. PR의 진행 중 검증은 새 커밋으로 취소할 수 있지만 main 발행은 자동 취소하지 않는다.
- 후보가 0개면 정상 종료한다. A 발행 확인 후 B가 실패하면 실패 상태와 A의 성공을 receipt에 저장하고, 후속 job은 A의 태그를 기록한다. 다음 실행은 registry에 있는 A를 다시 발행하지 않는다.
- GitHub Actions에서 **원래 main run의 실패 job을 재실행**하면 원래 Quality artifact output을 사용한다. run_attempt가 달라져도 올바른 build를 찾고, 같은 run/SHA의 이전 attempt receipt도 합쳐 성공 태그를 복구한다.
- npm은 업로드를 받은 뒤 몇 분이 지나서야 새 버전을 보여줄 수 있다(lithent 1.25.6은 약 75초, 1.25.12는 npm의 "Validating" 상태로 약 8분 30초). 발행·기록 job은 버전이 보이지 않으면 10초 간격으로 최대 15분 기다린다(2026-11-20 전에는 5분). 그래서 발행 job은 후보 5개가 모두 끝까지 기다려도 되도록 90분, 기록 job은 30분 제한을 둔다. registry 오류는 기다리지 않고 바로 실패로 처리한다.
- 업로드 시도 뒤 registry 확인이 오류/timeout/가시성 기한 소진으로 끝나면 패키지는 **unconfirmed**, 발행 job은 실패다. 후속 기록 job은 원래 run/clean SHA와 archive 이름·size·SHA-256·SRI가 같은 receipt를 registry에서 재확인한다. 일치하면 태그와 root 문서 요청을 복구하며 `recoveredUnconfirmed: true`를 기록한다. 계속 404/오류/다른 SRI이면 기록 job도 실패하므로 빈 성공으로 취급하지 않는다.
- 위 미확정 receipt가 남아 있으면 발행 job이 같은 버전을 skipped로 처리하거나, 같은 commit의 Quality 재실행에서 후보가 0개가 되어도 원래 run의 기록 job이 복구한다. 업로드 전 실패·pending·skipped·중단된 publishing 상태만으로는 과거 발행을 인수하지 않는다. 다른 run/SHA에 있는 발행도 자동 복구하지 않는다.
- GitHub도 방금 만든 태그를 잠시 404로 돌려줄 수 있다(`lithent-concurrent` 0.3.2). 기록 job은 태그 생성 요청 뒤(요청이 실패했을 때 포함) 태그가 보이지 않으면 3초 간격으로 최대 10번 읽고, 그래도 보이지 않거나 다른 SHA를 가리키면 실패로 처리한다.
- 태그/문서 기록만 실패했으면 원래 run의 **Record release tags and dispatch docs** job을 재실행한다. 기존 동일 SHA 태그는 유지하며 docs dispatch를 재시도한다.
- build·발행 receipt·발행/태그 기록은 30일 보관한다. 일반 Quality/브라우저 로그와 preview는 7일이다. 다른 main run에서 과거 버전을 찾았다는 이유로 새 SHA에 태그하지 않는다.
- receipt/원래 build가 만료·유실되거나 발행 직후 runner가 강제 종료되었다면 npm provenance·실제 버전/integrity·원래 발행 SHA를 확인해 수동 복구한다. 버전을 삭제/덮어쓰기하거나 새 main SHA로 과거 발행을 대신 기록하지 않는다.

GitHub required check `CI`의 ruleset 설정과 실제 PR/main 실행도 별도 미완료다.
자동화가 활성화되기 전 수동 발행은 아래 과거 절차의 **실제 발행할 버전/SHA**로 바꿔 수행한다.
이 작업에서는 push·npm 발행·태그·GitHub Release 생성·저장소 설정 변경을 수행하지 않았다.

### 새 패키지의 첫 발행

npm은 이미 있는 패키지에만 Trusted Publisher를 설정할 수 있다. 그래서 새 패키지는 내용 없는 `0.0.0`을 관리자가 한 번 손으로
발행하고, 실제 첫 버전은 다른 패키지처럼 CI가 검증·provenance와 함께 발행한다(라우터 DESIGN DC-27).

1. 패키지를 `.github/release-policy.json`에 baseline = 현재 버전으로 넣는다(`bootstrap-baseline`, 자동 발행 없음).
2. 관리자가 자리 표시 버전을 발행한다. 스크립트는 npm에 이미 있는 패키지나 정책 밖 패키지를 거절한다.

   ```sh
   node scripts/npm-placeholder.mjs <package> <빈 디렉터리>
   cd <빈 디렉터리>
   npm publish --access public
   npm deprecate <package>@0.0.0 "Placeholder. Install <첫 버전> or later."
   ```

3. `npm view <package> versions`로 `0.0.0`이 보인 뒤 baseline을 `0.0.0`으로 내린다. 그 전에 내리면 릴리스 계획이
   "Published baseline is missing"으로 멈춰 모든 PR·main CI가 실패한다.
4. 첫 버전을 담은 PR을 병합하기 직전에 npmjs.com의 패키지 Settings → Trusted publishing에서 위 값(superlucky84 / lithent /
   `ci.yml` / environment `npm`)으로 설정하고 **직접 publish를 허용**한다. 2026-09-03 뒤에 만든 설정은 기본이 staged publish다.
   CLI는 `npm trust github`(npm 11.15.0 이상, 계정 2FA 필요)로도 된다.
5. 설정 뒤 **2일 안에** main에서 Validate를 실행한다. 지나면 설정이 만료되므로 지우고 다시 만든다.

`npm publish`가 새 패키지를 만들 때 npm에 `0.0.0-stage`(설명 "Temporary package placeholder for staged publishing")가 함께 생길 수 있다(라우터에서 확인). prerelease라 릴리스 계획은 보지 않는다.

## 1.25.5 릴리스 준비 이력

아래 수치와 명령은 1.25.5 준비 당시의 이력이다. 현재 자동화 상태는 위 절차를 따른다.

이번 PR은 base 코어의 keyed 목록·캐시 경로 최적화와 릴리스 준비를 포함한다.
main에 merge commit으로 병합한 뒤 이 문서의 발행 절차를 실행한다.

| 패키지    | 이전 → 배포 버전 | 내용                                                                                                 |
| --------- | ---------------- | ---------------------------------------------------------------------------------------------------- |
| `lithent` | 1.25.4 → 1.25.5  | keyed 위치 매칭, 순서가 유지된 목록의 DOM 배치 생략, 동일 VDOM 조기 반환, 일반 태그 속성 처리 최적화 |

이번 npm 발행 대상은 **`lithent` 하나**다. Concurrent 런타임은 바뀌지 않아
`lithent-concurrent`는 0.2.4를 유지한다. 기존 peer 범위 `^1.25.0`은 1.25.5를 허용한다.
helper·devHelper·JSX runtime·SSR·tag·ftags·element는 root tarball에 포함된다.
private workspace와 HMR/parser/template/Vite/MDX 플러그인, `create-lithent`는 별도 발행하지 않는다.

## 1. main·버전·릴리스 기록 확인

```sh
git switch main
git pull --ff-only origin main
git status --short --branch
node -p "require('./package.json').version"
node -p "require('./lithentConcurrent/package.json').version"
```

root는 `1.25.5`, Concurrent는 `0.2.4`여야 한다. `CHANGELOG.md`의 2026-11-02 절에
성능 결과와 호환성 변경, base Brotli 4,925B를 기록했다.
기존 VDOM을 그대로 반환할 때 getter를 다시 읽지 않는 변경과, reconciliation 도중
기존 키를 직접 수정하는 사용법을 지원하지 않는다는 점을 확인한다.

Node는 `mise.toml`과 root `devEngines.runtime`의 24.22.1,
pnpm은 `packageManager`의 12.15.0을 사용한다. CI는 같은 버전을 담은 `.nvmrc`를 읽는다.

```sh
mise install
mise exec -- node --version
pnpm --version
```

Node 버전이 다르면 `devEngines.runtime.onFail: error` 정책에 따라 개발 도구의
실행이 실패한다. 프로젝트 디렉터리에서 mise가 선택한 Node를 사용한다.

## 2. 설치·빌드·검증

pnpm 12는 스크립트 실행 전에 의존성을 검증하고 필요하면 자동 설치한다.
설치는 네트워크에 접근할 수 있는 환경에서 먼저 완료한다. 제한된 환경에서 자동
설치가 실패하면 node_modules 구성이 중단될 수 있으므로, 같은 환경에서 재시도하지 않는다.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm test:dual
pnpm verify:concurrent
pnpm verify:release
pnpm size
pnpm exec playwright install chromium
pnpm test:e2e
```

`build`는 공개 하위 경로와 toolchain, examples, 문서 사이트도 준비한다.
`test:dual`은 두 코어와 양쪽 satellite 테스트를 실행한다. `verify:release`는 실제
tarball을 격리 설치해 ESM/CJS·Node16/NodeNext strict 타입 소비자를 검사한다.
이 검사에서 Concurrent와 `create-lithent` pack도 준비하지만 실제 발행 대상은 root뿐이다.

이번 버전의 manifest로 빌드·검증한 산출물을 사용한다. 이전 버전의 tarball이나
빌드 전 dist를 재사용하지 않는다. root 버전은 pnpm lockfile에 별도로 저장되지 않아
버전 변경만으로 `pnpm-lock.yaml`을 수정할 필요는 없다.

## 3. 최종 커밋·원격 동기화 확인

이 PR은 코드·검증 자료·릴리스 파일을 포함한다. 추가 수정 없이 병합했다면
같은 내용을 다시 커밋하지 않는다. 발행할 main이 원격과 동기화되고 작업 트리가
깨끗한지 확인한다.

```sh
git diff --check
git status --short --branch
git log -1 --oneline
```

병합은 merge commit을 사용해 벤치마크 문서가 인용하는 커밋을 유지한다.
PR 생성·병합과 npm 발행은 별도 단계다.

## 4. 로그인·발행 미리보기

```sh
npm whoami
pnpm publish --dry-run --access public --publish-branch main
```

필요하면 `npm login`으로 인증한다. pnpm은 작업 트리와 원격 동기화 상태를 검사한다.
미리보기의 패키지명·버전이 `lithent@1.25.5`인지, 공개 하위 경로와 선언 파일이
포함되는지 확인한다.

## 5. npm 발행

```sh
pnpm publish --access public --publish-branch main
npm view lithent@1.25.5 version
```

registry에서 `1.25.5`를 확인한 뒤 태그 단계로 진행한다. pnpm 11부터 publish는
npm CLI를 거치지 않으며, OTP가 필요하면 pnpm이 직접 묻는다.
인증은 기존 `~/.npmrc` 설정을 사용한다.

## 6. 태그·GitHub 릴리스·문서 사이트

npm 발행에 사용한 동일 커밋에 base 태그만 만든다.

```sh
git tag lithent@1.25.5
git push origin lithent@1.25.5
gh release create lithent@1.25.5 --title lithent@1.25.5 --notes-file <노트 파일>
gh run list --workflow docs.yml --limit 5
```

Concurrent 태그나 npm 발행은 이번 릴리스에 포함하지 않는다.
`.github/workflows/docs.yml`은 `lithent@*` 태그를 받아 전체 workspace를 빌드하고
`gh-pages`를 배포한다. root manifest 변경을 포함하는 main push도 문서 배포를 시작한다.
최종 사이트는 https://superlucky84.github.io/lithent/ 이다.

필요하면 발행 완료 후 수동으로 문서를 배포한다.

```sh
gh workflow run docs.yml --ref main
```

## 검증 근거와 현재 단계

- [코어 변경과 기존 검증](./docs/benchmark/POSITIONAL_KEYS_RESULTS.md).
- [Mac 공식 러너 9항목 양순서 측정](./docs/benchmark/POSITIONAL_KEYS_OFFICIAL_RESULTS.md):
  580표본, 중앙값 기준 가중 전체 −2.59%, JS −6.84%, 평균 기준 가중 전체 −1.88%.
- 배포 전 검토에서 전체 빌드, `test:dual` 1,176통과·3제외, E2E 78개,
  `verify:concurrent`, `verify:release`, 타입·린트·크기 검사를 통과했다.
- 갱신 도중 다른 행의 기존 키를 직접 수정하는 사례는 main과 관찰 차이가 있지만,
  사용자와 지원 범위를 확인해 배포 차단 회귀에서 제외했다. 일반적인 키 유지·변경
  계약과 구분하며, 공개 릴리스 노트에 이 사용법의 지원 범위를 명시했다.

이 기록은 검증과 릴리스 준비에 대한 것이다. npm 발행 완료 기록은 별도다.
