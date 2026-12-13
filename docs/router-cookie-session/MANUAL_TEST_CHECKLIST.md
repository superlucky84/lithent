# MANUAL TEST CHECKLIST — 쿠키와 세션 (#172)

[라우터 문서](../router/README.md) · [요구사항](./REQUIREMENTS.md) · [설계](./DESIGN.md) · [구현](./IMPLEMENT.md)

| ID | 확인 | 통과 기준 | 시점 | 결과 |
|---|---|---|---|---|
| M-27 | 쿠키와 세션 | middleware에서 이전 키 쿠키를 읽고 새 키로 저장한다. 잘못된 보안 속성 조합과 변조·이름 변경은 거부하며 flash는 재저장 후 사라지고 파기 시 만료된다. 4096바이트까지 허용하며 초과 시 실패한다 | 병합 전 | 통과(2026-12-12). 보안 속성·쿠키 위변조·이름 변경을 검증하고 ESM과 CommonJS에서 실제 middleware 응답의 새 키 서명을 확인했다. 모의 HTTPS에서 세션 저장·flash 소비·파기를 확인하고 4096바이트 경계는 자동 테스트로 검증했다 |

두 코어의 전체 테스트 수와 설치 결과는 [공통 검증 M-29](../router/MANUAL_TEST_CHECKLIST.md#release-checks)에서 확인한다.

## Phase 5 PR #192 후속 리뷰 보완

- 통과(2026-12-13, `e707a9b` → `b2673c8`). `expires`에 `null`, 문자열, 무효한 `Date`, `Date` 유사 객체를 전달할 때 `TypeError('Invalid cookie expiry')`가 발생하는지 단위 테스트(`cookie.test.ts`)와 설치한 ESM·CommonJS 패키지에서 확인했다.
