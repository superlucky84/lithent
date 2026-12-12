# REQUIREMENTS — 컴포넌트 오류 뒤 회복 (base 코어)

- 브랜치: `claude/laughing-cray-axwyfr` / 기준 커밋 `f2df612`
- 작성일: 2026-11-29
- 상태: **발행 완료 — `lithent` 1.26.2 (2026-11-29, main `58db772`)**. 남은 것: Phase 3 보강 테스트, MANUAL M-1 Firefox·WebKit·M-2.
  결정은 [DESIGN.md](./DESIGN.md) §4, 진행은 [IMPLEMENT.md](./IMPLEMENT.md), 발행 기록은 [RELEASING](../../RELEASING.md)
- 관련 문서: [DESIGN.md](./DESIGN.md) → [IMPLEMENT.md](./IMPLEMENT.md) → [MANUAL_TEST_CHECKLIST.md](./MANUAL_TEST_CHECKLIST.md)
- 출처: 공식 라우터 설계 중 발견(라우터 문서는 아직 main에 없다 — 브랜치 `claude/laughing-cray-axwyfr`의 `docs/router/DESIGN.md` §7·`REQUIREMENTS.md` §3).
  사용자 요청(2026-11-29): "일단 코어 문제부터 잡아보자"
- 문서 위치: `docs/render-error-recovery/` — 코어(`src/`)의 오류 처리 작업. 같은 주제의 이전 작업인 언마운트 정리 오류 격리는
  [../reliability/](../reliability/REQUIREMENTS.md)에 있고, 그 작업은 render·setup 오류를 다루지 않았다. 이 저장소는 관련 주제라도
  작업마다 폴더를 둔다(`hmr-storm`, `hmr-propagation` 등).
- 코드 범위: `src/diff.ts`, `src/wDom.ts`, `src/render.ts`, `src/utils/universalRef.ts`(두 코어 공유), `src/tests/`,
  크기 검사(`scripts/size-report.js`). concurrent 전용 파일(`lithentConcurrent/src/*`)은 이미 올바르게 동작해서 대상이 아니다.

## 1. 출발 상태 (2026-11-29 확인)

Node + jsdom과 Chromium(빌드된 UMD)에서 같은 결과. 재현 스크립트는 scratch에만 있다(저장소 밖) — Phase 1에서 `src/tests`로 옮긴다.

| 경우 | base | concurrent |
|---|---|---|
| V1. 오류를 낸 컴포넌트가 **스스로** 다시 그리다 throw | 오류 보고, 원인 제거 뒤 회복 | 같음 |
| V2. **부모가** 다시 그리는 중 자식 컴포넌트가 throw | **회복 안 됨**: 그 뒤 모든 갱신이 내부 오류 `Cannot read properties of undefined (reading 'type')`, 원인을 없애도 앱 전체가 멈춤 | 원인 제거 뒤 회복, 컴포넌트 상태 유지 |
| V3. 부모 자신의 render가 throw | 회복 | 같음 |
| V4. 같은 갱신에서 다른 컴포넌트가 교체되고 새 자식이 setup에서 throw | 회복하지만 **교체되려던 컴포넌트의 정리(cleanup)가 이미 실행됨** — DOM에는 남아 있는데 정리된 상태 | 정리 실행 안 됨 |
| 첫 `render()`에서 throw | `render()`가 오류를 던지고 아무것도 그리지 않음 | 같음 |

모든 경우 오류는 처리되지 않은 오류로 보고되고(조용히 사라지지 않음), 실패한 갱신의 DOM 변경은 반영되지 않는다.

## 2. 요구사항

| ID | 요구사항 | 검증 |
|---|---|---|
| RQ-1 | (D1) 조상의 갱신 도중 자손 컴포넌트가 throw해도, 원인이 사라진 뒤의 다음 갱신은 정상으로 그려지고 앱이 계속 동작한다. 컴포넌트 상태(setup 클로저)는 concurrent처럼 유지된다 | V2 테스트(두 코어) |
| RQ-2 | (D2) 화면에 남아 있는 컴포넌트의 언마운트 정리는 실행되지 않는다. 정리는 그 컴포넌트가 실제로 DOM에서 빠질 때만 실행된다 | V4 테스트 |
| RQ-3 | 실패한 갱신은 DOM을 바꾸지 않는다(지금과 같음). 오류는 지금처럼 보고된다(삼키지 않는다) | V1~V4 테스트 |
| RQ-4 | 정상 경로의 동작·공개 API·WDom 필드 계약을 바꾸지 않는다 | 두 코어 전체 테스트(`pnpm test:dual`), export 대조 |
| RQ-5 | 성능: 정상 경로에서 측정 가능한 하락이 없다. 큰 목록을 다시 그릴 때 이전 하위 트리를 놓는 시점(GC 정책, `src/diff.ts` 주석)이 바뀌면 heap도 확인한다 | 로컬 선별 + Mac 공식 러너(bundle-size DC-3과 같은 절차), heap 비교 |
| RQ-6 | 크기: base 4,800B guard 안. 넘으면 초과량을 공개하고 사용자가 정한다(bundle-size DC-4) | `pnpm size` |
| RQ-7 | V1~V4를 재현하는 회귀 테스트와, 고치기 전 코어에서 실패하는 음성 대조 | `src/tests`, 음성 대조 기록 |

## 3. 비목표

- render 오류 경계(대신 그릴 화면) — 별도 코어 기능(라우터 설계의 후속 과제, 브랜치 `claude/laughing-cray-axwyfr`의 `docs/router/REQUIREMENTS.md` §3)
- 첫 `render()` 오류의 의미 변경(지금처럼 `render()`가 던진다)
- 이벤트 핸들러·타이머 등 렌더 밖에서 난 오류
- concurrent 전용 파일 수정(이미 올바름). 공유 모듈을 바꾸면 concurrent도 테스트로 확인한다

## 4. 제약·가정

- 개발 환경: Node 22.23.5(저장소 요구 24.22.1), pnpm은 `pnpm_config_runtime_on_fail=ignore`. Mac 공식 러너는 사용자 환경이 필요할 수 있다.
- 릴리스: 고치면 `lithent` 패치 버전. 라우터 작업과 같은 브랜치에 있으므로 PR을 나눌지는 DESIGN DC-3.
