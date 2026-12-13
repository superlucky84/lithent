# MANUAL TEST CHECKLIST — 0.4.0 리소스 라우트·문서 헤더·타입 안전한 href (M-20~M-24)

[라우터 문서](../../README.md) · [요구사항](./REQUIREMENTS.md) · [설계](./DESIGN.md) · [구현](./IMPLEMENT.md)

- 공통 검증 색인은 [docs/router/MANUAL_TEST_CHECKLIST.md](../../MANUAL_TEST_CHECKLIST.md)에 있다.

| ID | 확인 | 통과 기준 | 시점 | 결과 |
|---|---|---|---|---|
| M-20 | #169 리소스와 헤더 | reloadDocument 링크로 파일을 내려받고 폼으로 POST한다. 본문·상태·헤더와 middleware 쿠키를 확인한다. 중첩 SSR 성공·오류 헤더와 redirect, ?_data=를 비교하고 serverLoaders 클라이언트 산출물에 전용 코드가 없으면 통과 | 병합 전 | 통과(2026-12-12). 양쪽 코어에서 headless Chromium과 로컬 Node 서버로 /report/a%20b CSV 파일명·바이트, POST 201 본문, 쿠키, 403 오류 헤더, 리다이렉트, ?_data= JSON 확인. resources·split-route·server-loaders에서 중첩 헤더·분할 확인 |
| M-21 | #170 href | Vite와 CLI로 타입을 생성한다. 중첩·선택·splat 호출이 올바른 URL을 만들고 경로 오타와 필수 값 누락이 tsc에서 실패하며 경로 삭제 후 선언이 갱신되면 통과 | 병합 전 | 통과(2026-12-12). 양쪽 코어의 href·typegen 테스트에서 strict tsc --noEmit 정상/오류 사례, Vite flatRoutes .ts 추가·삭제, CLI, 경로 보간·인코딩 확인. 설치한 ESM/CJS 패키지에서도 URL과 응답 확인 |
| M-22 | 서버 리뷰 회귀 | serverLoaders의 export * 차단과 명시적 재수출, 부모 오류 우선, POST 재검증, 쿠키와 캐시 분리, fetch 스트림, 404·lazy 헤더를 확인한다 | 병합 전 | 통과(2026-12-12). 두 코어의 resources·split-route 테스트에서 응답 우선순위, 스트림 취소, 오류 헤더와 서버 전용 분할을 확인했다. Chromium과 Node 서버에서도 fetch 본문과 쿠키, POST 202와 저장 쿠키, 403·404 헤더를 확인했다 |
| M-23 | 경로·폼 리뷰 회귀 | %2F 리터럴과 슬래시, splat의 빈 세그먼트 왕복 및 reloadDocument GET·POST 전용 계약과 SPA 메서드 호환을 확인한다 | 병합 전 | 통과(2026-12-12). href·resources·typegen에서 basename과 splat, 네이티브 DELETE의 타입·실행 오류와 SPA 허용을 확인했다. 경로 5,184건 왕복 및 두 코어 Chromium에서 /report/a%252Fb 다운로드·POST 본문의 a%2Fb 보존을 확인했다 |
| M-24 | PR #192 회귀 | 부모 redirect의 개별 쿠키, middleware의 반환·throw 및 SSG의 스트림 취소, namespace 분할을 두 코어에서 확인한다 | 병합 전 | 통과(2026-12-12). 두 코어에서 resources·prerender·split-route 테스트로 개별 쿠키 3개와 basename, 스트림 취소 3경로, 공개 namespace 보존 및 서버 전용 이름 제거를 확인했다 |
