# MANUAL TEST CHECKLIST — 컴포넌트 오류 뒤 회복 (base 코어)

- 관련 문서: [REQUIREMENTS.md](./REQUIREMENTS.md) → [DESIGN.md](./DESIGN.md) → [IMPLEMENT.md](./IMPLEMENT.md)

| ID | 확인 | 통과 기준 | 시점 | 결과 |
|---|---|---|---|---|
| M-1 | 브라우저에서 V1~V4 | Chromium·Firefox·WebKit에서 빌드된 base UMD로 V1~V4를 실행하면, 오류가 콘솔에 보고되고 원인을 없앤 뒤 화면이 정상으로 갱신된다. V4에서 화면에 남은 컴포넌트의 정리 함수는 실행되지 않는다 | 병합 전 | 2026-11-29 Chromium(Playwright, 빌드된 UMD, 후보 `98abec0`): base와 concurrent가 같은 결과 — 오류는 `pageerror`로 보고되고, 원인을 없앤 뒤 n=1·n=2로 갱신, 내부 `reading 'type'` 오류 없음. V4 정리 미실행은 `src/tests/core-renderErrorRecovery.test.tsx`(두 코어)로 확인. **Chromium 통과, Firefox·WebKit 미확인** |
| M-2 | 실제 앱 | create-lithent express 템플릿 사본에서 페이지 컴포넌트 하나가 버튼으로 throw하게 만든 뒤, 원인을 되돌리는 버튼을 누르면 다른 링크 이동과 즐겨찾기가 계속 동작한다 | 병합 전 | |
