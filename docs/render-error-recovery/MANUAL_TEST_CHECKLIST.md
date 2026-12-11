# MANUAL TEST CHECKLIST — 컴포넌트 오류 뒤 회복 (base 코어)

- 관련 문서: [REQUIREMENTS.md](./REQUIREMENTS.md) → [DESIGN.md](./DESIGN.md) → [IMPLEMENT.md](./IMPLEMENT.md)

| ID | 확인 | 통과 기준 | 시점 | 결과 |
|---|---|---|---|---|
| M-1 | 브라우저에서 V1~V4 | Chromium·Firefox·WebKit에서 빌드된 base UMD로 V1~V4를 실행하면, 오류가 콘솔에 보고되고 원인을 없앤 뒤 화면이 정상으로 갱신된다. V4에서 화면에 남은 컴포넌트의 정리 함수는 실행되지 않는다 | 병합 전 | 2026-11-29 Chromium(Playwright, 빌드된 UMD, 후보 `98abec0`): base와 concurrent가 같은 결과 — 오류는 `pageerror`로 보고되고, 원인을 없앤 뒤 n=1·n=2로 갱신, 내부 `reading 'type'` 오류 없음. V4 정리 미실행은 `src/tests/core-renderErrorRecovery.test.tsx`(두 코어)로 확인. 발행 뒤 npm의 1.26.2 UMD로 Chromium V2를 다시 확인(M-3). **Chromium 통과, Firefox·WebKit 미확인** — 사용자가 이 상태로 1.26.2 발행을 정했다 |
| M-2 | 실제 앱 | create-lithent express 템플릿 사본에서 페이지 컴포넌트 하나가 버튼으로 throw하게 만든 뒤, 원인을 되돌리는 버튼을 누르면 다른 링크 이동과 즐겨찾기가 계속 동작한다 | 병합 전 | 미확인 — 사용자가 확인 없이 1.26.2 발행을 정했다. 남은 확인 |
| M-3 | 발행 뒤 npm 패키지 | 빈 디렉터리에 `npm install lithent@1.26.2`: registry integrity가 받은 tarball과 같고, V1~V4 재현 스크립트가 `dist/lithent.mjs`·`dist/lithent.cjs`에서 회복하며, Chromium에 올린 `dist/lithent.umd.js`로 V2가 회복한다. 같은 확인을 1.26.1로 하면 V2가 멈춘다(음성 대조) | 발행 뒤 | 2026-11-29 통과 — sha512·sha1 일치(파일 584개), V1~V4 오류 한 번 보고 뒤 `n=1`, 내부 `reading 'type'` 없음, V4 정리 미실행. 1.26.1은 V2 `reading 'type'` 두 번·`n=0`, V4 정리 실행. 설명 "~4.9KB", 스킬 `1.26.2`. 기록은 [RELEASING](../../RELEASING.md) "발행 뒤 확인" |
